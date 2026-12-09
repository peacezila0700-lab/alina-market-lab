#!/usr/bin/env python3
"""Optional Google Drive (5TB) archive sync using rclone + base64-encoded RCLONE_CONF_B64 secret.

Skips cleanly with exit code 0 when RCLONE_CONF_B64 is not configured (or on --dry-run).
Never prints or commits rclone credentials.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE_DIRS = (
    "data/indicator_alerts",
    "data/collect",
    "data/risk_radar",
    "briefs",
    "reports",
)
FULL_ARCHIVE_DIRS = ARCHIVE_DIRS + (
    "data/cot",
    "data/macro",
    "data/microstructure",
    "data/intraday",
    "data/news",
    "data/equities",
    "research",
)


def build_archive_manifest(dirs: tuple[str, ...], root: Path = ROOT) -> dict:
    folder_stats = []
    total_files = 0
    total_bytes = 0
    h = hashlib.sha256()
    for rel in dirs:
        src = root / rel
        if not src.exists():
            continue
        f_cnt = 0
        b_cnt = 0
        for p in sorted(src.rglob("*")):
            if p.is_file():
                f_cnt += 1
                sz = p.stat().st_size
                b_cnt += sz
                h.update(f"{p.relative_to(root)}:{sz}".encode("utf-8"))
        total_files += f_cnt
        total_bytes += b_cnt
        folder_stats.append({"dir": rel, "files": f_cnt, "bytes": b_cnt})
    return {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "total_files": total_files,
        "total_mb": round(total_bytes / (1024 * 1024), 2),
        "inventory_sha16": h.hexdigest()[:16],
        "folders": folder_stats,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Optional Google Drive snapshot backup via rclone")
    ap.add_argument("--dry-run", action="store_true", help="Print planned sync paths without uploading")
    ap.add_argument("--full", action="store_true", help="Sync heavy research/COT/intraday/news archives too")
    ap.add_argument("--dest-root", default="gdrive:ALINA_Market_Lab/snapshots")
    args = ap.parse_args(argv)

    target_dirs = FULL_ARCHIVE_DIRS if args.full else ARCHIVE_DIRS
    manifest = build_archive_manifest(target_dirs)

    conf_b64 = os.environ.get("RCLONE_CONF_B64", "").strip()
    if args.dry_run or not conf_b64:
        print(
            "Google Drive rclone secret not configured — skipping cleanly "
            f"(mode={'FULL' if args.full else 'DAILY'}, {len(target_dirs)} folders, "
            f"{manifest['total_files']} files, {manifest['total_mb']} MB -> {args.dest_root})."
        )
        return 0

    rclone_bin = shutil.which("rclone")
    if not rclone_bin:
        print("WARN: rclone binary not installed — skipping Google Drive backup.")
        return 0

    try:
        conf_bytes = base64.b64decode(conf_b64, validate=True)
    except Exception as exc:  # noqa: BLE001
        print(f"WARN: invalid RCLONE_CONF_B64 ({type(exc).__name__}) — skipping.")
        return 0

    with tempfile.TemporaryDirectory() as td:
        conf_path = Path(td) / "rclone.conf"
        conf_path.write_bytes(conf_bytes)
        os.chmod(conf_path, 0o600)

        man_path = Path(td) / "backup_manifest.json"
        man_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

        synced = 0
        for rel in target_dirs:
            src = ROOT / rel
            if not src.exists():
                continue
            dst = f"{args.dest_root.rstrip('/')}/{rel}"
            cmd = [rclone_bin, "--config", str(conf_path), "copy", str(src), dst, "--fast-list"]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode == 0:
                synced += 1
            else:
                print(f"WARN: rclone failed for {rel}: {(res.stderr or res.stdout).strip()[:200]}")

        subprocess.run(
            [rclone_bin, "--config", str(conf_path), "copyto", str(man_path), f"{args.dest_root.rstrip('/')}/backup_manifest.json"],
            capture_output=True,
            text=True,
        )
        print(
            f"Google Drive archive sync finished ({'FULL' if args.full else 'DAILY'}): "
            f"{synced}/{len(target_dirs)} folders ({manifest['total_mb']} MB) -> {args.dest_root}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
