#!/usr/bin/env python3
"""ALINA Zero-Bloat Persistent State Sync via GitHub Release (`live-state`).

Replaces hourly/daily git commits on `main` by storing live mutable state and
daily Time-Machine history shards inside `alina_live_state.tar.gz` attached to a
GitHub Release (`--latest=false`), keeping `.git` growth at 0 MB/year.
"""
from __future__ import annotations

import argparse
import os
import posixpath
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSET_NAME = "alina_live_state.tar.gz"
DEFAULT_TAG = "live-state"

ALLOWLIST_FILES: tuple[str, ...] = (
    "data/indicator_alerts/live_bot_league.json",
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
    "data/news/catalysts_latest.json",
    "data/news/catalyst_ledger.json",
    "data/risk_radar/latest.json",
    "data/collect/pipeline_health.json",
    "data/collect/price_alerts.json",
    "data/levels/levels_latest.csv",
    "data/pro/derivatives_macro.json",
    "data/pro/quant_alpha_v5.json",
    "data/pro/screener_structure.json",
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
    return any(norm.startswith(pref) for pref in ALLOWLIST_PREFIXES)


def collect_state_files(root: Path = ROOT) -> list[Path]:
    """Gather all existing allowlisted live state files relative to `root`."""
    chosen: dict[str, Path] = {}
    for rel in ALLOWLIST_FILES:
        p = root / rel
        if p.is_file():
            chosen[rel] = p

    for pat_dir, glob_pats in (
        (root / "data" / "history", ("*.json",)),
        (root / "data" / "pro", ("*.json", "*.json.gz")),
        (root / "data" / "universe", ("*.csv", "*.json")),
        (root / "api" / "v1", ("*.json", "history/*.json")),
    ):
        if pat_dir.is_dir():
            for gp in glob_pats:
                for p in sorted(pat_dir.glob(gp)):
                    if p.is_file():
                        rel = p.relative_to(root).as_posix()
                        chosen[rel] = p

    return [chosen[k] for k in sorted(chosen.keys())]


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
    """Strictly validate every tar member before writing into `root` (blocks Tar Slip)."""
    root_resolved = root.resolve()
    extracted: list[str] = []

    with tarfile.open(archive_path, "r:gz") as tf:
        members = tf.getmembers()
        # First pass: validate EVERY member atomically before touching disk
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

        # Second pass: extract verified regular files
        for m, dest, clean in validated:
            dest.parent.mkdir(parents=True, exist_ok=True)
            src = tf.extractfile(m)
            if src is None:
                continue
            with src, dest.open("wb") as out_f:
                shutil.copyfileobj(src, out_f)
            extracted.append(clean)

    return extracted


def _run_gh(args: list[str], cwd: Path = ROOT) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["gh", *args],
        cwd=str(cwd),
        text=True,
        capture_output=True,
        env=os.environ.copy(),
    )


def pull_live_state(tag: str = DEFAULT_TAG, root: Path = ROOT) -> int:
    with tempfile.TemporaryDirectory() as tmpd:
        tmp_path = Path(tmpd)
        res = _run_gh(
            ["release", "download", tag, "-p", ASSET_NAME, "-D", str(tmp_path), "--clobber"],
            cwd=root,
        )
        if res.returncode != 0:
            err = (res.stderr or res.stdout or "").lower()
            if "release not found" in err or "not found" in err or "no assets" in err or "http 404" in err:
                print(f"[live_state_sync] Release '{tag}' not found yet — keeping repository seed files.")
                return 0
            print(f"[live_state_sync] WARN: gh release download failed ({res.returncode}): {res.stderr.strip()}", file=sys.stderr)
            return res.returncode
        tar_path = tmp_path / ASSET_NAME
        if not tar_path.exists():
            print(f"[live_state_sync] Archive {ASSET_NAME} missing after download — keeping seed files.")
            return 0
        files = safe_extract_live_state(tar_path, root)
        print(f"[live_state_sync] Pulled {len(files)} state files from Release '{tag}' ({tar_path.stat().st_size / 1024:.1f} KB)")
        return 0


PREV_ASSET_NAME = "alina_live_state.prev.tar.gz"


def push_live_state(tag: str = DEFAULT_TAG, root: Path = ROOT) -> int:
    with tempfile.TemporaryDirectory() as tmpd:
        tar_path = Path(tmpd) / ASSET_NAME
        packed = pack_live_state(root, tar_path)
        size_kb = tar_path.stat().st_size / 1024.0
        view = _run_gh(["release", "view", tag], cwd=root)
        if view.returncode == 0:
            # Save previous archive as rollback safety before overwriting
            prev_dir = Path(tmpd) / "prev"
            prev_dir.mkdir(exist_ok=True)
            prev_dl = _run_gh(["release", "download", tag, "-p", ASSET_NAME, "-D", str(prev_dir), "--clobber"], cwd=root)
            if prev_dl.returncode == 0 and (prev_dir / ASSET_NAME).is_file():
                prev_copy = prev_dir / PREV_ASSET_NAME
                shutil.copy2(prev_dir / ASSET_NAME, prev_copy)
                _run_gh(["release", "upload", tag, str(prev_copy), "--clobber"], cwd=root)

            up = _run_gh(["release", "upload", tag, str(tar_path), "--clobber"], cwd=root)
            if up.returncode != 0:
                print(f"[live_state_sync] ERROR uploading to '{tag}': {up.stderr.strip()}", file=sys.stderr)
                return up.returncode
            print(f"[live_state_sync] Updated Release '{tag}' with {len(packed)} files ({size_kb:.1f} KB)")
            return 0

        cr = _run_gh(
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
        print(f"[live_state_sync] Created Release '{tag}' with {len(packed)} files ({size_kb:.1f} KB)")
        return 0


def rollback_live_state(tag: str = DEFAULT_TAG, root: Path = ROOT) -> int:
    with tempfile.TemporaryDirectory() as tmpd:
        res = _run_gh(["release", "download", tag, "-p", PREV_ASSET_NAME, "-D", str(tmpd), "--clobber"], cwd=root)
        if res.returncode != 0:
            print(f"[live_state_sync] No previous snapshot '{PREV_ASSET_NAME}' available to rollback.", file=sys.stderr)
            return res.returncode or 1
        prev_tar = Path(tmpd) / PREV_ASSET_NAME
        files = safe_extract_live_state(prev_tar, root)
        print(f"[live_state_sync] Rolled back {len(files)} files from '{PREV_ASSET_NAME}'")
        return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Zero-Bloat Release State Sync")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("pull", "push", "rollback"):
        p = sub.add_parser(name)
        p.add_argument("--tag", default=DEFAULT_TAG)
    args = ap.parse_args(argv)
    if args.cmd == "pull":
        return pull_live_state(tag=args.tag)
    if args.cmd == "rollback":
        return rollback_live_state(tag=args.tag)
    return push_live_state(tag=args.tag)


if __name__ == "__main__":
    raise SystemExit(main())
