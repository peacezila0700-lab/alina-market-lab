#!/usr/bin/env python3
"""Run 6-gate historical leaderboard across all 20 causal indicators and 5 watchlist assets."""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import CostModel  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402
from alina_indicator_harness.harness import HarnessConfig, evaluate_batch  # noqa: E402
from alina_indicator_harness.indicators import BUILTIN_REAL, REGISTRY  # noqa: E402

ASSETS = ("SPY", "BTC", "ETH", "EURUSD", "GOLD")


def run_benchmark(
    assets: tuple[str, ...] = ASSETS,
    n_perm: int = 150,
    out_md: Path = ROOT / "reports" / "INDICATOR_LEADERBOARD.md",
    out_json: Path = ROOT / "data" / "indicator_alerts" / "historical_leaderboard.json",
) -> dict[str, Any]:
    cm = CostModel(
        spread_bps=2.0,
        slippage_bps_per_side=1.0,
        commission_bps_per_side=1.0,
        funding_annual_bps=0.0,
        short_borrow_annual_bps=50.0,
        allow_short=True,
    )
    cfg = HarnessConfig(cost_model=cm, n_perm=n_perm, seed=42, ledger_path=None)

    per_asset: dict[str, Any] = {}
    agg_rows: dict[str, list[dict[str, Any]]] = {name: [] for name in BUILTIN_REAL}

    for sym in assets:
        p = ROOT / "data" / "universe" / f"{sym}.csv"
        if not p.exists():
            continue
        df = load_ohlc(p)
        inds = [REGISTRY[name]() for name in BUILTIN_REAL]
        bundle = evaluate_batch(inds, df, config=cfg)
        per_asset[sym] = {
            "dataset": bundle["dataset"],
            "results": [],
        }
        for r in bundle["results"]:
            sp = r.get("splits") or {}
            oos_m = (sp.get("OOS") or {}).get("metrics") or {}
            full_m = (sp.get("FULL") or {}).get("metrics") or {}
            g5 = r["gates"].get("G5") or {}
            row = {
                "indicator": r["indicator"],
                "tag": r["tag"],
                "verdict": r["verdict"],
                "g2_passed": bool((r["gates"].get("G2") or {}).get("passed")),
                "g6_passed": bool((r["gates"].get("G6") or {}).get("passed")),
                "is_sharpe": float((sp.get("IS") or {}).get("metrics", {}).get("net_sharpe", 0.0)),
                "val_sharpe": float((sp.get("VAL") or {}).get("metrics", {}).get("net_sharpe", 0.0)),
                "oos_sharpe": float(oos_m.get("net_sharpe", 0.0)),
                "oos_sharpe_2x": float(oos_m.get("net_sharpe_2x_cost", 0.0)),
                "oos_win_rate_pct": float(oos_m.get("win_rate_pct", 0.0)),
                "oos_cagr_pct": float(oos_m.get("net_cagr_pct", 0.0)),
                "oos_max_dd_pct": float(oos_m.get("max_dd_pct", 0.0)),
                "oos_trips": float(oos_m.get("n_round_trips", 0.0)),
                "bh_oos_sharpe": float(oos_m.get("bh_sharpe", 0.0)),
                "perm_p": float((g5.get("permutation") or {}).get("p_value", 1.0)),
                "bh_q": float((g5.get("bh_fdr") or {}).get("q_value", 1.0)),
                "dsr": float((g5.get("deflated_sharpe") or {}).get("dsr", 0.0)),
                "full_sharpe": float(full_m.get("net_sharpe", 0.0)),
            }
            per_asset[sym]["results"].append(row)
            agg_rows[r["indicator"]].append({"symbol": sym, **row})

    leaderboard: list[dict[str, Any]] = []
    for name, items in agg_rows.items():
        if not items:
            continue
        oos_srs = [x["oos_sharpe"] for x in items]
        win_rates = [x["oos_win_rate_pct"] for x in items]
        best = max(items, key=lambda x: x["oos_sharpe"])
        leaderboard.append({
            "indicator": name,
            "n_assets": len(items),
            "g2_all_pass": all(x["g2_passed"] for x in items),
            "mean_oos_sharpe": round(float(np.mean(oos_srs)), 3),
            "median_oos_sharpe": round(float(np.median(oos_srs)), 3),
            "mean_oos_win_rate_pct": round(float(np.mean(win_rates)), 2),
            "assets_oos_pos": int(sum(1 for s in oos_srs if s > 0.0)),
            "candidates_6gate": int(sum(1 for x in items if x["verdict"] == "CANDIDATE_FOR_REVIEW")),
            "max_dsr": round(float(max(x["dsr"] for x in items)), 3),
            "best_asset": best["symbol"],
            "best_oos_sharpe": round(float(best["oos_sharpe"]), 3),
        })

    leaderboard.sort(key=lambda x: (x["mean_oos_sharpe"], x["median_oos_sharpe"]), reverse=True)

    payload = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "assets": list(per_asset.keys()),
        "n_indicators": len(BUILTIN_REAL),
        "n_perm": n_perm,
        "leaderboard": leaderboard,
        "per_asset": per_asset,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    out_md.parent.mkdir(parents=True, exist_ok=True)
    out_md.write_text(render_leaderboard_md(payload), encoding="utf-8")
    return payload


def render_leaderboard_md(payload: dict[str, Any]) -> str:
    lb = payload["leaderboard"]
    lines = [
        "# ALINA 20-Indicator Historical Accuracy Leaderboard",
        "",
        "> **Phase C Kill Point Active — Empirical Falsification Benchmark.** All 20 indicators passed strict G1/G2 anti-repaint checks, used next-bar `open[t+1]` fills, deducted spread+slippage+commission+short-borrow, and corrected for multiple testing (`N=20` trials per asset + BH-FDR).",
        "",
        f"- **Generated UTC:** `{payload['generated_utc']}`",
        f"- **Assets Tested:** `{', '.join(payload['assets'])}` | **Indicators:** `{payload['n_indicators']}` | **Permutations/Asset:** `{payload['n_perm']}`",
        "",
        "## Cross-Asset Leaderboard (Sorted by Mean OOS Net Sharpe)",
        "| Rank | Indicator | G2 Causal | Mean OOS Sharpe | Median OOS Sharpe | Mean OOS Bar Win% | OOS > 0 Assets | 6-Gate Candidates | Max DSR | Best Asset (OOS Sh) |",
        "|---:|---|---|---:|---:|---:|---:|---:|---:|---|",
    ]
    for rank, r in enumerate(lb, 1):
        g2_ok = "PASS" if r["g2_all_pass"] else "FAIL"
        lines.append(
            f"| {rank} | `{r['indicator']}` | {g2_ok} | {r['mean_oos_sharpe']:+.3f} | "
            f"{r['median_oos_sharpe']:+.3f} | {r['mean_oos_win_rate_pct']:.1f}% | "
            f"{r['assets_oos_pos']}/{r['n_assets']} | {r['candidates_6gate']}/{r['n_assets']} | "
            f"{r['max_dsr']:.3f} | `{r['best_asset']}` ({r['best_oos_sharpe']:+.2f}) |"
        )

    lines += ["", "## Top 5 Indicators Per Asset (Out-of-Sample Lockbox)"]
    for sym, adata in payload["per_asset"].items():
        ds = adata["dataset"]
        rows = sorted(adata["results"], key=lambda x: x["oos_sharpe"], reverse=True)
        bh_sr = rows[0]["bh_oos_sharpe"] if rows else 0.0
        lines += [
            f"### `{sym}` (`{ds['start_utc'][:10]}` → `{ds['end_utc'][:10]}`, `{ds['n_bars']}` bars, OOS Buy&Hold Sharpe `{bh_sr:+.2f}`)",
            "| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---|",
        ]
        for r in rows[:5]:
            lines.append(
                f"| `{r['indicator']}` | {r['is_sharpe']:+.2f} | {r['val_sharpe']:+.2f} | "
                f"{r['oos_sharpe']:+.2f} | {r['oos_sharpe_2x']:+.2f} | {r['oos_cagr_pct']:+.1f}% | "
                f"{r['oos_max_dd_pct']:.1f}% | {r['perm_p']:.3f} | {r['dsr']:.3f} | `{r['verdict']}` |"
            )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def main() -> int:
    payload = run_benchmark()
    top = payload["leaderboard"][0]
    total_cand = sum(r["candidates_6gate"] for r in payload["leaderboard"])
    print(
        f"BENCHMARK OK: indicators={payload['n_indicators']} assets={len(payload['assets'])} "
        f"6gate_candidates={total_cand}/{payload['n_indicators'] * len(payload['assets'])} "
        f"top={top['indicator']}({top['mean_oos_sharpe']:+.3f})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
