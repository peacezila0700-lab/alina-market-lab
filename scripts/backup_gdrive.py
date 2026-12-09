#!/usr/bin/env python3
"""Optional Google Drive (5TB) archive sync using rclone + base64-encoded RCLONE_CONF_B64 secret.

Skips cleanly with exit code 0 when RCLONE_CONF_B64 is not configured (or on --dry-run).
Never prints or commits rclone credentials.
"""
from __future__ import annotations

import argparse
import base64
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE_DIRS = (
    "data/indicator_alerts",
    "data/collect",
    "data/risk_radar",
    "briefs",
    "reports",
)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Optional Google Drive snapshot backup via rclone")
    ap.add_argument("--dry-run", action="store_true", help="Print planned sync paths without uploading")
    ap.add_argument("--dest-root", default="gdrive:ALINA_Market_Lab/snapshots")
    args = ap.parse_args(argv)

    conf_b64 = os.environ.get("RCLONE_CONF_B64", "").strip()
    if args.dry_run or not conf_b64:
        print(
            "Google Drive rclone secret not configured — skipping cleanly "
            f"(would sync {len(ARCHIVE_DIRS)} folders to {args.dest_root})."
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

        synced = 0
        for rel in ARCHIVE_DIRS:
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
        print(f"Google Drive archive sync finished: {synced}/{len(ARCHIVE_DIRS)} folders -> {args.dest_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
