#!/usr/bin/env python3
"""One-command multi-asset auditor for external ported Indicators (Pine / MQL5 -> Python)."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.cli import _load_indicators_from_module  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402
from alina_indicator_harness.harness import HarnessConfig, evaluate_batch  # noqa: E402


def run_import_check(
    module_paths: list[str | Path],
    assets: tuple[str, ...] = ("SPY", "BTC", "ETH", "EURUSD", "GOLD"),
    ref_csv: str | Path | None = None,
    n_perm: int = 150,
    out_json: str | Path | None = None,
    data_dir: str | Path = ROOT / "data" / "universe",
) -> dict[str, Any]:
    indicators = []
    for mp in module_paths:
        indicators.extend(_load_indicators_from_module(Path(mp)))

    d_dir = Path(data_dir)
    report_rows: list[dict[str, Any]] = []
    for sym in assets:
        p = d_dir / f"{sym}.csv"
        if not p.exists():
            continue
        df = load_ohlc(p)
        for allow_short, mode in ((True, "LS"), (False, "LO")):
            cm = cost_model_for_symbol(sym, allow_short=allow_short)
            cfg = HarnessConfig(
                cost_model=cm,
                n_perm=n_perm,
                seed=42,
                ref_csv=ref_csv if (allow_short and len(assets) == 1) else None,
                ledger_path=None,
            )
            bundle = evaluate_batch(indicators, df, config=cfg)
            for r in bundle["results"]:
                sp = r.get("splits") or {}
                oos_m = (sp.get("OOS") or {}).get("metrics") or {}
                g2_ok = bool((r["gates"].get("G2") or {}).get("passed"))
                wf = ((r["gates"].get("G5") or {}).get("walk_forward") or {})
                report_rows.append({
                    "indicator": r["tag"],
                    "symbol": sym,
                    "mode": mode,
                    "verdict": r["verdict"],
                    "g1": bool((r["gates"].get("G1") or {}).get("passed")),
                    "g2_causal": g2_ok,
                    "oos_sharpe": oos_m.get("net_sharpe"),
                    "oos_2x": oos_m.get("net_sharpe_2x_cost"),
                    "wf_pos_pct": round(wf.get("frac_positive", 0.0) * 100.0, 1) if wf.get("n_folds") else None,
                    "perm_p": ((r["gates"].get("G5") or {}).get("permutation") or {}).get("p_value"),
                    "dsr": ((r["gates"].get("G5") or {}).get("deflated_sharpe") or {}).get("dsr"),
                    "g6_param": bool((r["gates"].get("G6") or {}).get("passed")) if "G6" in r["gates"] else False,
                    "reasons": r.get("reasons") or [],
                })

    payload = {
        "modules": [str(m) for m in module_paths],
        "assets": list(assets),
        "n_rows": len(report_rows),
        "all_g2_causal": bool(report_rows) and all(x["g2_causal"] for x in report_rows),
        "rows": report_rows,
    }
    if out_json:
        op = Path(out_json)
        op.parent.mkdir(parents=True, exist_ok=True)
        op.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Multi-Asset 6-Gate Ported Indicator Auditor")
    ap.add_argument("--module", action="append", required=True, help="Path to custom Indicator .py module")
    ap.add_argument("--assets", default="SPY,BTC,ETH,EURUSD,GOLD", help="Comma-separated universe symbols")
    ap.add_argument("--ref-csv", default=None, help="Optional TV/MT5 CSV (used when checking a single asset)")
    ap.add_argument("--n-perm", type=int, default=150)
    ap.add_argument("--out-json", default=None)
    args = ap.parse_args(argv)

    assets = tuple(s.strip().upper() for s in args.assets.split(",") if s.strip())
    res = run_import_check(
        module_paths=args.module,
        assets=assets,
        ref_csv=args.ref_csv,
        n_perm=args.n_perm,
        out_json=args.out_json,
    )
    print(
        f"IMPORT CHECK: rows={res['n_rows']} all_g2_causal={res['all_g2_causal']} "
        f"(PAPER / OBSERVATION ONLY)"
    )
    print(f"{'Indicator':34} {'Sym':7} {'Mode':4} {'G2':5} {'OOS Sh':>7} {'WF%':>5} {'DSR':>6}  Verdict")
    print("-" * 88)
    for r in res["rows"]:
        sh = f"{r['oos_sharpe']:+.2f}" if r["oos_sharpe"] is not None else "  —  "
        wf = f"{r['wf_pos_pct']:.0f}%" if r["wf_pos_pct"] is not None else " — "
        dsr = f"{r['dsr']:.3f}" if r["dsr"] is not None else "  —  "
        g2 = "PASS" if r["g2_causal"] else "FAIL"
        print(f"{r['indicator'][:34]:34} {r['symbol']:7} {r['mode']:4} {g2:5} {sh:>7} {wf:>5} {dsr:>6}  {r['verdict']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
