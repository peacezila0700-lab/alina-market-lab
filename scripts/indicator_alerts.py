#!/usr/bin/env python3
"""Run daily causal indicator watcher, append forward journal, grade past entries, and write reports."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.watcher import format_telegram_indicator_summary, run_watcher  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(description="ALINA Daily Indicator Watcher & Self-Audit")
    ap.add_argument("--config", default=str(ROOT / "configs" / "indicator_watch.json"))
    ap.add_argument("--data-dir", default=str(ROOT / "data" / "universe"))
    ap.add_argument("--out-dir", default=str(ROOT / "data" / "indicator_alerts"))
    ap.add_argument("--out-md", default=str(ROOT / "reports" / "INDICATOR_ALERTS_LATEST.md"))
    ap.add_argument("--print-telegram", action="store_true")
    args = ap.parse_args()

    snap = run_watcher(
        config_path=args.config,
        data_dir=args.data_dir,
        out_dir=args.out_dir,
        out_md=args.out_md,
    )
    sc = snap["scorecard"]
    print(
        f"INDICATOR ALERTS OK: symbols={len(snap['symbols'])} "
        f"approved={len(snap['approved_indicators'])} blocked={len(snap['blocked_indicators'])} "
        f"triggers={len(snap['triggers'])} new_journal={snap['new_journal_entries_count']} "
        f"newly_graded={len(snap['newly_graded'])} total_journal={sc['total_journal_entries']}"
    )
    if args.print_telegram:
        print()
        print(format_telegram_indicator_summary(snap))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
