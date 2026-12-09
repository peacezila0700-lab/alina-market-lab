"""Command-line interface for running the 6-gate Indicator Verification Harness."""
from __future__ import annotations

import argparse
import importlib.util
import inspect
import json
import sys
from pathlib import Path
from typing import Sequence

from .backtest import ASSET_COST_PRESETS, CostModel, cost_model_for_preset, cost_model_for_symbol
from .core import Indicator, load_ohlc
from .harness import HarnessConfig, evaluate_batch, render_markdown_report
from .indicators import BUILTIN_REAL, REGISTRY


def _load_indicators_from_module(path: Path) -> list[Indicator]:
    spec = importlib.util.spec_from_file_location(f"user_ind_{path.stem}", path)
    if spec is None or spec.loader is None:
        raise ImportError(f"Could not load module from {path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    found: list[Indicator] = []
    for _, obj in inspect.getmembers(mod, inspect.isclass):
        if issubclass(obj, Indicator) and obj is not Indicator and obj.__module__ == mod.__name__:
            found.append(obj())
    if not found:
        raise ValueError(f"{path}: no Indicator subclasses found")
    return found


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="ALINA 6-Gate Indicator Verification Harness")
    p.add_argument("--data", required=True, help="Path to OHLC CSV (e.g. data/universe/SPY.csv)")
    p.add_argument("--indicators", default="", help="Comma-separated built-in indicator names")
    p.add_argument("--all-builtin", action="store_true", help=f"Run all {len(BUILTIN_REAL)} real built-in indicators")
    p.add_argument("--include-demos", action="store_true", help="Include intentional repaint/look-ahead demos")
    p.add_argument("--module", action="append", default=[], help="Python file defining custom Indicator subclass(es)")
    p.add_argument("--ref-csv", default=None, help="Reference TradingView/MT5 CSV for Gate 3 equivalence audit")
    p.add_argument(
        "--asset-preset",
        choices=["auto", *sorted(ASSET_COST_PRESETS.keys())],
        default="default",
        help="Asset cost preset ('auto' infers from --data filename)",
    )
    p.add_argument("--spread-bps", type=float, default=None)
    p.add_argument("--slippage-bps", type=float, default=None)
    p.add_argument("--commission-bps", type=float, default=None)
    p.add_argument("--funding-annual-bps", type=float, default=None)
    p.add_argument("--short-borrow-bps", type=float, default=None)
    p.add_argument("--long-only", action="store_true")
    p.add_argument("--n-perm", type=int, default=500)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--ledger", default="data/indicator_harness/trial_ledger.jsonl")
    p.add_argument("--no-ledger", action="store_true", help="Do not read or append to the trial ledger")
    p.add_argument("--out-md", default=None, help="Write Markdown report to this path")
    p.add_argument("--out-json", default=None, help="Write full JSON output to this path")
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    df = load_ohlc(args.data)

    indicators: list[Indicator] = []
    if args.all_builtin:
        for name in BUILTIN_REAL:
            indicators.append(REGISTRY[name]())
    if args.include_demos:
        for name in ("demo_lookahead", "demo_repaint_zigzag"):
            indicators.append(REGISTRY[name]())
    if args.indicators:
        for raw_name in args.indicators.split(","):
            name = raw_name.strip()
            if not name:
                continue
            if name not in REGISTRY:
                raise SystemExit(f"Unknown built-in indicator '{name}'. Available: {sorted(REGISTRY)}")
            indicators.append(REGISTRY[name]())
    for mod_path in args.module:
        indicators.extend(_load_indicators_from_module(Path(mod_path)))

    if not indicators:
        for name in BUILTIN_REAL:
            indicators.append(REGISTRY[name]())

    if args.asset_preset == "auto":
        base_cm = cost_model_for_symbol(Path(args.data).stem, allow_short=not args.long_only)
    else:
        base_cm = cost_model_for_preset(args.asset_preset, allow_short=not args.long_only)

    cm = CostModel(
        spread_bps=base_cm.spread_bps if args.spread_bps is None else args.spread_bps,
        slippage_bps_per_side=base_cm.slippage_bps_per_side if args.slippage_bps is None else args.slippage_bps,
        commission_bps_per_side=base_cm.commission_bps_per_side if args.commission_bps is None else args.commission_bps,
        funding_annual_bps=base_cm.funding_annual_bps if args.funding_annual_bps is None else args.funding_annual_bps,
        short_borrow_annual_bps=base_cm.short_borrow_annual_bps if args.short_borrow_bps is None else args.short_borrow_bps,
        allow_short=not args.long_only,
    )
    cfg = HarnessConfig(
        cost_model=cm,
        n_perm=args.n_perm,
        seed=args.seed,
        ref_csv=args.ref_csv,
        ledger_path=None if args.no_ledger else args.ledger,
    )

    bundle = evaluate_batch(indicators, df, config=cfg)
    md = render_markdown_report(bundle)

    if args.out_md:
        out_md = Path(args.out_md)
        out_md.parent.mkdir(parents=True, exist_ok=True)
        out_md.write_text(md, encoding="utf-8")
    if args.out_json:
        out_json = Path(args.out_json)
        out_json.parent.mkdir(parents=True, exist_ok=True)
        out_json.write_text(json.dumps(bundle, indent=2), encoding="utf-8")

    print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
