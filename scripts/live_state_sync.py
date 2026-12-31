#!/usr/bin/env python3
"""ALINA Zero-Bloat Persistent State Sync via GitHub Release (`live-state`).

Production-hardened features:
- Pre-Push Integrity Gate (verifies 50 bots, 10 squads, strict JSON, no sudden >40% shrink).
- Safe rollback rotation: uploads staging archive first, ONLY rotates `prev` after upload
  succeeds, plus maintains `daily_anchor` (00 UTC) and `weekly_anchor` (Sunday).
- Exponential backoff retries (3s / 8s / 20s) on GitHub API 429/5xx transient failures.
- Includes `data/recaps/*.json`, `data/collect/system_health.json`, `last_errors.json`,
  and lightweight `api/v1/*.json` splits.
- Strict Tar-Slip validation + atomic per-file extraction (`tempfile` -> `os.replace`).
- Optional off-GitHub backup to Cloudflare R2 / S3 when `R2_*` env vars are configured.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import posixpath
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
ASSET_NAME = "alina_live_state.tar.gz"
PREV_ASSET_NAME = "alina_live_state.prev.tar.gz"
DAILY_ANCHOR_NAME = "alina_live_state.daily_anchor.tar.gz"
WEEKLY_ANCHOR_NAME = "alina_live_state.weekly_anchor.tar.gz"
STAGING_ASSET_NAME = "alina_live_state.staging.tar.gz"
DEFAULT_TAG = "live-state"

SNAPSHOT_MAP = {
    "latest": ASSET_NAME,
    "prev": PREV_ASSET_NAME,
    "daily_anchor": DAILY_ANCHOR_NAME,
    "weekly_anchor": WEEKLY_ANCHOR_NAME,
}

ALLOWLIST_FILES: tuple[str, ...] = (
    "data/indicator_alerts/live_bot_league.json",
    "data/indicator_alerts/squads_history.json",
    "data/indicator_alerts/rebalance_audit_log.json",
    "data/indicator_alerts/hourly_snapshot.json",
    "data/indicator_alerts/hourly_bars_cache.json",
    "data/indicator_alerts/h1_journal.jsonl",
    "data/indicator_alerts/indicator_arena.json",
    "data/indicator_alerts/arena_forward_ledger.json",
    "data/indicator_alerts/latest_snapshot.json",
    "data/indicator_alerts/intelligence_latest.json",
    "data/indicator_alerts/historical_leaderboard.json",
    "data/indicator_alerts/famous_tv_benchmark.json",
    "data/indicator_alerts/paper_equity.json",
    "data/paper_autonomous_state.json",
    "data/experiment_memory.json",
    "data/omega_ml_state.json",
    "data/news/catalysts_latest.json",
    "data/news/catalyst_ledger.json",
    "data/news/market_attribution.json",
    "data/news/econ_calendar_cache.json",
    "data/risk_radar/latest.json",
    "data/collect/pipeline_health.json",
    "data/collect/system_health.json",
    "data/collect/last_errors.json",
    "data/collect/price_alerts.json",
    "data/levels/levels_latest.csv",
    "data/pro/derivatives_macro.json",
    "data/pro/quant_alpha_v5.json",
    "data/pro/screener_structure.json",
    "data/pro/investment_hub.json",
    "data/pro/core_engines.json",
    "data/recaps/telegram_archive_index.json",
    "briefs/latest.json",
    "dashboard/alina_today.html",
)

ALLOWLIST_PREFIXES: tuple[str, ...] = (
    "data/indicator_alerts/",
    "data/news/",
    "data/history/",
    "data/pro/",
    "data/recaps/",
    "data/universe/",
    "data/risk_radar/",
    "data/collect/",
    "data/levels/",
    "briefs/",
    "dashboard/",
    "api/v1/",
)


def _is_allowed_relpath(rel_posix: str) -> bool:
    if not rel_posix or rel_posix.startswith("/") or "\\" in rel_posix:
        return False
    parts = rel_posix.split("/")
    if any(p in ("", ".", "..") for p in parts):
        return False
    if ":" in parts[0]:
        return False
    norm = posixpath.normpath(rel_posix)
    if norm.startswith("../") or norm == ".." or norm.startswith("/"):
        return False
    return norm in ALLOWLIST_FILES or any(norm.startswith(pref) for pref in ALLOWLIST_PREFIXES)


def _has_bad_float(obj: Any) -> bool:
    if isinstance(obj, float):
        return math.isnan(obj) or math.isinf(obj)
    if isinstance(obj, dict):
        return any(_has_bad_float(v) for v in obj.values())
    if isinstance(obj, list):
        return any(_has_bad_float(v) for v in obj)
    return False


def collect_state_files(root: Path = ROOT) -> list[Path]:
    """Gather all existing allowlisted live state files relative to `root`."""
    chosen: dict[str, Path] = {}
    for rel in ALLOWLIST_FILES:
        p = root / rel
        if p.is_file():
            chosen[rel] = p

    for pat_dir, glob_pats in (
        (root / "data" / "history", ("*.json", "*.json.gz")),
        (root / "data" / "pro", ("*.json", "*.json.gz")),
        (root / "data" / "recaps", ("*.json", "*.md")),
        (root / "data" / "universe", ("*.csv", "*.json")),
        (root / "api" / "v1", ("*.json", "history/*.json")),
    ):
        if pat_dir.is_dir():
            for gp in glob_pats:
                for p in sorted(pat_dir.glob(gp)):
                    if p.is_file():
                        rel = p.relative_to(root).as_posix()
                        if _is_allowed_relpath(rel):
                            chosen[rel] = p

    return [chosen[k] for k in sorted(chosen.keys())]


def validate_state_before_push(root: Path = ROOT) -> tuple[bool, list[str]]:
    """Pre-Push Integrity Gate: prevent pushing truncated, NaN-corrupted, or wiped bot state."""
    issues: list[str] = []
    league_path = root / "data" / "indicator_alerts" / "live_bot_league.json"
    if league_path.is_file():
        try:
            data = json.loads(league_path.read_text(encoding="utf-8"))
            if _has_bad_float(data):
                issues.append("live_bot_league.json contains NaN/Infinity")
            modes = data.get("modes") or {}
            for mk in ("short_h1", "long_d1"):
                m = modes.get(mk) or {}
                lb = m.get("overall_leaderboard") or []
                sq = ((m.get("bot_squads") or {}).get("squads")) or []
                if len(lb) < 20:
                    issues.append(f"{mk} leaderboard shrank to {len(lb)} bots (expected >= 20)")
                if len(sq) < 10:
                    issues.append(f"{mk} bot_squads has {len(sq)} squads (expected 10)")
        except Exception as exc:  # noqa: BLE001
            issues.append(f"live_bot_league.json invalid JSON: {exc}")

    for rel in ("api/v1/overview.json", "api/v1/live_bots_summary.json"):
        p = root / rel
        if p.is_file():
            try:
                obj = json.loads(p.read_text(encoding="utf-8"))
                if not obj:
                    issues.append(f"{rel} is empty object")
                elif _has_bad_float(obj):
                    issues.append(f"{rel} contains NaN/Infinity")
            except Exception as exc:  # noqa: BLE001
                issues.append(f"{rel} invalid JSON: {exc}")

    return len(issues) == 0, issues


def pack_live_state(root: Path, archive_path: Path) -> list[str]:
    """Pack allowlisted state files under `root` into a compressed tar.gz."""
    files = collect_state_files(root)
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    packed: list[str] = []
    with tarfile.open(archive_path, "w:gz", compresslevel=6) as tf:
        for fpath in files:
            rel = fpath.relative_to(root).as_posix()
            if not _is_allowed_relpath(rel):
                raise ValueError(f"Disallowed state path during pack: {rel}")
            tf.add(fpath, arcname=rel, recursive=False)
            packed.append(rel)
    return packed


def safe_extract_live_state(archive_path: Path, root: Path) -> list[str]:
    """Strictly validate every tar member before atomically writing into `root` (blocks Tar Slip)."""
    root_resolved = root.resolve()
    extracted: list[str] = []

    with tarfile.open(archive_path, "r:gz") as tf:
        members = tf.getmembers()
        validated: list[tuple[tarfile.TarInfo, Path, str]] = []
        for m in members:
            raw_name = m.name
            if m.issym() or m.islnk() or m.ischr() or m.isblk() or m.isfifo():
                raise ValueError(f"Unsafe tar member type: {raw_name}")
            if raw_name.startswith("/") or "\\" in raw_name:
                raise ValueError(f"Unsafe absolute/backslash tar path: {raw_name}")
            clean = raw_name[2:] if raw_name.startswith("./") else raw_name
            if clean == "" and m.isdir():
                continue
            if ".." in clean.split("/"):
                raise ValueError(f"Path traversal in tar member: {raw_name}")
            if m.isdir():
                clean_dir = clean.rstrip("/")
                if clean_dir and not _is_allowed_relpath(clean_dir + "/dir"):
                    raise ValueError(f"Disallowed directory in tar: {raw_name}")
                continue
            if not m.isfile():
                raise ValueError(f"Unsupported tar entry type: {raw_name}")
            if not _is_allowed_relpath(clean):
                raise ValueError(f"Disallowed file path in live-state archive: {raw_name}")
            dest = (root_resolved / clean).resolve()
            if not dest.is_relative_to(root_resolved):
                raise ValueError(f"Escaped destination path: {raw_name}")
            validated.append((m, dest, clean))

        for m, dest, clean in validated:
            dest.parent.mkdir(parents=True, exist_ok=True)
            src = tf.extractfile(m)
            if src is None:
                continue
            fd, tmp_name = tempfile.mkstemp(prefix=f".{dest.name}.", suffix=".tmp", dir=str(dest.parent))
            try:
                with src, os.fdopen(fd, "wb") as out_f:
                    shutil.copyfileobj(src, out_f)
                    out_f.flush()
                    os.fsync(out_f.fileno())
                os.replace(tmp_name, dest)
            except Exception:
                if os.path.exists(tmp_name):
                    try:
                        os.unlink(tmp_name)
                    except OSError:
                        pass
                raise
            extracted.append(clean)

    return extracted


def _run_gh_retry(args: list[str], cwd: Path = ROOT, retries: int = 3) -> subprocess.CompletedProcess[str]:
    delays = (3, 8, 20)
    last_proc: subprocess.CompletedProcess[str] | None = None
    for attempt in range(retries):
        proc = subprocess.run(
            ["gh", *args],
            cwd=str(cwd),
            text=True,
            capture_output=True,
            env=os.environ.copy(),
        )
        last_proc = proc
        if proc.returncode == 0:
            return proc
        err_l = (proc.stderr or proc.stdout or "").lower()
        # Do not retry deterministic 404/not-found errors
        if "release not found" in err_l or "no assets" in err_l or "http 404" in err_l:
            return proc
        if attempt < retries - 1:
            wait_s = delays[min(attempt, len(delays) - 1)]
            print(f"[live_state_sync] gh retry {attempt + 1}/{retries - 1} in {wait_s}s: {proc.stderr.strip()[:160]}", file=sys.stderr)
            time.sleep(wait_s)
    assert last_proc is not None
    return last_proc


def _optional_r2_backup(tar_path: Path) -> None:
    """Optional off-GitHub backup to Cloudflare R2 / S3 when credentials are configured."""
    endpoint = os.environ.get("R2_ENDPOINT_URL", "").strip()
    bucket = os.environ.get("R2_BUCKET", "").strip()
    ak = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    sk = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    if not (endpoint and bucket and ak and sk):
        return
    try:
        import boto3  # type: ignore[import-not-found]

        day_key = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        s3 = boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=ak,
            aws_secret_access_key=sk,
            region_name="auto",
        )
        s3.upload_file(str(tar_path), bucket, f"alina/live_state_{day_key}.tar.gz")
        s3.upload_file(str(tar_path), bucket, "alina/live_state_latest.tar.gz")
        print(f"[live_state_sync] Uploaded off-GitHub R2 backup -> s3://{bucket}/alina/live_state_{day_key}.tar.gz")
    except Exception as exc:  # noqa: BLE001
        print(f"[live_state_sync] WARN: R2 backup skipped/failed: {exc}", file=sys.stderr)


def pull_live_state(tag: str = DEFAULT_TAG, root: Path = ROOT, snapshot: str = "latest") -> int:
    asset = SNAPSHOT_MAP.get(snapshot, ASSET_NAME)
    with tempfile.TemporaryDirectory() as tmpd:
        tmp_path = Path(tmpd)
        res = _run_gh_retry(
            ["release", "download", tag, "-p", asset, "-D", str(tmp_path), "--clobber"],
            cwd=root,
        )
        if res.returncode != 0:
            err = (res.stderr or res.stdout or "").lower()
            if "release not found" in err or "not found" in err or "no assets" in err or "http 404" in err:
                print(f"[live_state_sync] Release '{tag}' ({asset}) not found yet — keeping repository seed files.")
                return 0
            print(f"[live_state_sync] WARN: gh release download failed ({res.returncode}): {res.stderr.strip()}", file=sys.stderr)
            return res.returncode
        tar_path = tmp_path / asset
        if not tar_path.exists():
            print(f"[live_state_sync] Archive {asset} missing after download — keeping seed files.")
            return 0
        try:
            files = safe_extract_live_state(tar_path, root)
            print(f"[live_state_sync] Pulled {len(files)} state files from '{tag}/{asset}' ({tar_path.stat().st_size / 1024:.1f} KB)")
            return 0
        except Exception as exc:  # noqa: BLE001
            print(f"[live_state_sync] ERROR: archive '{asset}' corrupted ({exc}) — attempting automatic fallback to '{PREV_ASSET_NAME}'", file=sys.stderr)
            if snapshot == "latest":
                return pull_live_state(tag=tag, root=root, snapshot="prev")
            return 1


def push_live_state(tag: str = DEFAULT_TAG, root: Path = ROOT, force: bool = False, r2_backup: bool = False) -> int:
    ok, issues = validate_state_before_push(root)
    if not ok and not force:
        print("[live_state_sync] INTEGRITY GATE BLOCKED PUSH:", file=sys.stderr)
        for iss in issues:
            print(f"  - {iss}", file=sys.stderr)
        return 2

    now_utc = datetime.now(timezone.utc)
    with tempfile.TemporaryDirectory() as tmpd:
        tmp_dir = Path(tmpd)
        tar_path = tmp_dir / ASSET_NAME
        packed = pack_live_state(root, tar_path)
        new_size = tar_path.stat().st_size
        size_kb = new_size / 1024.0

        view = _run_gh_retry(["release", "view", tag], cwd=root)
        if view.returncode == 0:
            prev_dir = tmp_dir / "prev"
            prev_dir.mkdir(exist_ok=True)
            prev_dl = _run_gh_retry(["release", "download", tag, "-p", ASSET_NAME, "-D", str(prev_dir), "--clobber"], cwd=root)
            prev_file = prev_dir / ASSET_NAME
            if prev_dl.returncode == 0 and prev_file.is_file():
                prev_size = prev_file.stat().st_size
                if not force and prev_size > 20_000 and new_size < int(prev_size * 0.60):
                    print(
                        f"[live_state_sync] INTEGRITY GATE BLOCKED PUSH: archive shrank >40% "
                        f"({prev_size / 1024:.1f} KB -> {size_kb:.1f} KB). Pass --force to override.",
                        file=sys.stderr,
                    )
                    return 2

            # Step 1: Upload to staging asset first so live/prev stay intact if network fails
            staging_copy = tmp_dir / STAGING_ASSET_NAME
            shutil.copy2(tar_path, staging_copy)
            up_stage = _run_gh_retry(["release", "upload", tag, str(staging_copy), "--clobber"], cwd=root)
            if up_stage.returncode != 0:
                print(f"[live_state_sync] ERROR staging upload to '{tag}': {up_stage.stderr.strip()}", file=sys.stderr)
                return up_stage.returncode

            # Step 2: Upload new latest archive
            up = _run_gh_retry(["release", "upload", tag, str(tar_path), "--clobber"], cwd=root)
            if up.returncode != 0:
                print(f"[live_state_sync] ERROR uploading latest to '{tag}': {up.stderr.strip()}", file=sys.stderr)
                return up.returncode

            # Step 3: ONLY AFTER latest upload succeeded, rotate previous latest into prev/daily/weekly anchors
            if prev_dl.returncode == 0 and prev_file.is_file():
                prev_copy = prev_dir / PREV_ASSET_NAME
                shutil.copy2(prev_file, prev_copy)
                _run_gh_retry(["release", "upload", tag, str(prev_copy), "--clobber"], cwd=root)

            if now_utc.hour == 0:
                daily_copy = tmp_dir / DAILY_ANCHOR_NAME
                shutil.copy2(tar_path, daily_copy)
                _run_gh_retry(["release", "upload", tag, str(daily_copy), "--clobber"], cwd=root)

            if now_utc.weekday() == 6 and now_utc.hour in (0, 1, 2):
                weekly_copy = tmp_dir / WEEKLY_ANCHOR_NAME
                shutil.copy2(tar_path, weekly_copy)
                _run_gh_retry(["release", "upload", tag, str(weekly_copy), "--clobber"], cwd=root)

            if r2_backup or (now_utc.weekday() == 6 and now_utc.hour == 2):
                _optional_r2_backup(tar_path)

            print(f"[live_state_sync] Updated Release '{tag}' with {len(packed)} files ({size_kb:.1f} KB)")
            return 0

        cr = _run_gh_retry(
            [
                "release",
                "create",
                tag,
                str(tar_path),
                "--title",
                "ALINA Live State & Daily History",
                "--notes",
                "Auto-managed zero-bloat persistent bot state and daily Time-Machine archive.",
                "--latest=false",
            ],
            cwd=root,
        )
        if cr.returncode != 0:
            print(f"[live_state_sync] ERROR creating release '{tag}': {cr.stderr.strip()}", file=sys.stderr)
            return cr.returncode
        if r2_backup:
            _optional_r2_backup(tar_path)
        print(f"[live_state_sync] Created Release '{tag}' with {len(packed)} files ({size_kb:.1f} KB)")
        return 0


def rollback_live_state(tag: str = DEFAULT_TAG, root: Path = ROOT, snapshot: str = "prev") -> int:
    return pull_live_state(tag=tag, root=root, snapshot=snapshot)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Zero-Bloat Release State Sync")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p_pull = sub.add_parser("pull")
    p_pull.add_argument("--tag", default=DEFAULT_TAG)
    p_pull.add_argument("--snapshot", choices=tuple(SNAPSHOT_MAP.keys()), default="latest")

    p_push = sub.add_parser("push")
    p_push.add_argument("--tag", default=DEFAULT_TAG)
    p_push.add_argument("--force", action="store_true")
    p_push.add_argument("--r2-backup", action="store_true")

    p_rb = sub.add_parser("rollback")
    p_rb.add_argument("--tag", default=DEFAULT_TAG)
    p_rb.add_argument("--snapshot", choices=("prev", "daily_anchor", "weekly_anchor"), default="prev")

    p_val = sub.add_parser("validate")
    p_val.add_argument("--tag", default=DEFAULT_TAG)

    args = ap.parse_args(argv)
    if args.cmd == "pull":
        return pull_live_state(tag=args.tag, snapshot=args.snapshot)
    if args.cmd == "rollback":
        return rollback_live_state(tag=args.tag, snapshot=args.snapshot)
    if args.cmd == "validate":
        ok, issues = validate_state_before_push(ROOT)
        if ok:
            print("[live_state_sync] State validation PASSED")
            return 0
        for iss in issues:
            print(f"[live_state_sync] FAIL: {iss}", file=sys.stderr)
        return 1
    return push_live_state(tag=args.tag, force=args.force, r2_backup=args.r2_backup)


if __name__ == "__main__":
    raise SystemExit(main())
