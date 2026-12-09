#!/usr/bin/env python3
"""Run 6-gate historical falsification & head-to-head audit for 8 Famous Open-Source TradingView indicators."""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.cli import _load_indicators_from_module  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402
from alina_indicator_harness.harness import HarnessConfig, evaluate_batch  # noqa: E402
from alina_indicator_harness.stats import signal_correlation_matrix  # noqa: E402

ASSETS = ("SPY", "BTC", "ETH", "EURUSD", "GOLD")
DEFAULT_MODULE = ROOT / "my_indicators" / "famous_open_source_tv.py"

FAMOUS_FAMILIES: dict[str, str] = {
    "ut_bot_alerts": "trend",
    "wavetrend_lazybear": "mean_reversion",
    "lorentzian_knn": "ml_knn",
    "supertrend_ai": "trend_ai",
    "qqe_mod": "momentum",
    "ssl_channel": "trend",
    "range_filter": "trend",
    "cm_williams_vix_fix": "volatility_reversion",
}

REPAINT_TRAPS_ELIMINATED: dict[str, str] = {
    "ut_bot_alerts": "Real OHLC closes only (Heikin Ashi fill cheat explicitly disabled)",
    "wavetrend_lazybear": "Causal LazyBear core only (VuManChu Cipher B `offset=-2` divergence removed)",
    "lorentzian_knn": "Strictly causal training labels (`j + horizon <= t` only; zero future leakage)",
    "supertrend_ai": "Causal t-1 return feedback + deterministic 1D K-Means clustering",
    "cm_williams_vix_fix": "Long-only panic-spike detector (never emits unhedged short legs)",
}


def _extract_row(r: dict[str, Any]) -> dict[str, Any]:
    sp = r.get("splits") or {}
    oos_m = (sp.get("OOS") or {}).get("metrics") or {}
    full_m = (sp.get("FULL") or {}).get("metrics") or {}
    g5 = r["gates"].get("G5") or {}
    wf = g5.get("walk_forward") or {}
    return {
        "indicator": r["indicator"],
        "family": FAMOUS_FAMILIES.get(r["indicator"], "custom"),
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
        "wf_frac_positive": float(wf.get("frac_positive", 0.0)),
        "wf_n_folds": int(wf.get("n_folds", 0)),
        "wf_median_sharpe": float(wf.get("median_sharpe", 0.0)),
        "full_sharpe": float(full_m.get("net_sharpe", 0.0)),
    }


def _aggregate_leaderboard(agg_rows: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    board: list[dict[str, Any]] = []
    for name, items in agg_rows.items():
        if not items:
            continue
        oos_srs = [x["oos_sharpe"] for x in items]
        win_rates = [x["oos_win_rate_pct"] for x in items]
        wf_fracs = [x["wf_frac_positive"] for x in items if x["wf_n_folds"] > 0]
        best = max(items, key=lambda x: x["oos_sharpe"])
        board.append({
            "indicator": name,
            "family": FAMOUS_FAMILIES.get(name, "custom"),
            "n_assets": len(items),
            "g2_all_pass": all(x["g2_passed"] for x in items),
            "mean_oos_sharpe": round(float(np.mean(oos_srs)), 3),
            "median_oos_sharpe": round(float(np.median(oos_srs)), 3),
            "mean_oos_win_rate_pct": round(float(np.mean(win_rates)), 2),
            "mean_wf_pos_pct": round(float(np.mean(wf_fracs) * 100.0), 1) if wf_fracs else 0.0,
            "assets_oos_pos": int(sum(1 for s in oos_srs if s > 0.0)),
            "candidates_6gate": int(sum(1 for x in items if x["verdict"] == "CANDIDATE_FOR_REVIEW")),
            "max_dsr": round(float(max(x["dsr"] for x in items)), 3),
            "best_asset": best["symbol"],
            "best_oos_sharpe": round(float(best["oos_sharpe"]), 3),
        })
    board.sort(key=lambda x: (x["mean_oos_sharpe"], x["median_oos_sharpe"]), reverse=True)
    return board


def _build_head_to_head(
    famous_lb: list[dict[str, Any]],
    builtin_lb: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    for r in famous_lb:
        merged.append({**r, "group": "famous_tv"})
    for r in builtin_lb:
        merged.append({**r, "group": "builtin_20"})
    merged.sort(key=lambda x: (x["mean_oos_sharpe"], x.get("median_oos_sharpe", 0.0)), reverse=True)
    for rank, item in enumerate(merged, 1):
        item["combined_rank"] = rank
    return merged


def render_famous_tv_md(payload: dict[str, Any]) -> str:
    lb = payload["leaderboard"]
    lb_lo = payload.get("leaderboard_long_only") or []
    corr = payload.get("correlation_audit") or {}
    h2h = payload.get("head_to_head_all") or []
    live = payload.get("live_signals") or {}

    lines = [
        "# ALINA Audit: 8 Famous Open-Source TradingView Indicators",
        "",
        "> **PAPER / OBSERVATION ONLY — Phase C Kill Point Active.** Every indicator was ported strictly causally (`open[t+1]` fills + asset-class costs + G1/G2 anti-repaint + Circular-Shift + DSR + WF + G6 parameter plateau).",
        "",
        f"- **Generated UTC:** `{payload['generated_utc']}` | **Cost Mode:** `{payload.get('cost_mode', 'asset_class_preset')}`",
        f"- **Assets Tested:** `{', '.join(payload['assets'])}` | **Indicators:** `{payload['n_indicators']}` | **G2 Anti-Repaint Pass:** `{sum(1 for r in lb if r['g2_all_pass'])}/{len(lb)}` | **Effective Independent Factors (`N_eff`):** `{corr.get('mean_n_eff', '?')}/{payload['n_indicators']}`",
        "",
        "## Repaint & Look-Ahead Traps Stripped Before Testing",
    ]
    for k, note in REPAINT_TRAPS_ELIMINATED.items():
        lines.append(f"- **`{k}`:** {note}")

    def _tbl(rows_in: list[dict[str, Any]]) -> list[str]:
        out = [
            "| Rank | Indicator | Family | G2 Causal | Mean OOS Sh | Median OOS Sh | Mean WF Pos | OOS > 0 | 6-Gate Pass | Max DSR | Best Asset |",
            "|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|",
        ]
        for rk, r in enumerate(rows_in, 1):
            out.append(
                f"| {rk} | `{r['indicator']}` | {r['family']} | {'PASS' if r['g2_all_pass'] else 'FAIL'} | "
                f"{r['mean_oos_sharpe']:+.3f} | {r['median_oos_sharpe']:+.3f} | {r['mean_wf_pos_pct']:.0f}% | "
                f"{r['assets_oos_pos']}/{r['n_assets']} | {r['candidates_6gate']}/{r['n_assets']} | "
                f"{r['max_dsr']:.3f} | `{r['best_asset']}` ({r['best_oos_sharpe']:+.2f}) |"
            )
        return out

    lines += ["", "## 1. Cross-Asset Ranking — Long / Short (Sorted by Mean OOS Net Sharpe)", *_tbl(lb)]
    if lb_lo:
        lines += ["", "## 2. Cross-Asset Ranking — Long-Only / Spot Only", *_tbl(lb_lo)]

    if h2h:
        lines += [
            "",
            "## 3. Head-to-Head Top 15: 8 Famous TV vs 20 Standard Built-in Indicators (LS Mean OOS Sharpe)",
            "| Combined Rank | Source Group | Indicator | Family | Mean OOS Sh | WF Pos | 6-Gate Pass | Best Asset |",
            "|---:|---|---|---|---:|---:|---:|---|",
        ]
        for h in h2h[:15]:
            lines.append(
                f"| {h['combined_rank']} | `{h['group']}` | `{h['indicator']}` | {h.get('family', '—')} | "
                f"{h['mean_oos_sharpe']:+.3f} | {h.get('mean_wf_pos_pct', 0.0):.0f}% | "
                f"{h['candidates_6gate']}/{h['n_assets']} | `{h['best_asset']}` ({h['best_oos_sharpe']:+.2f}) |"
            )

    if live:
        lines += [
            "",
            "## 4. Latest Snapshot Signals (Paper Observation Only)",
            "| Symbol | Bar Date | Close | " + " | ".join(f"`{r['indicator']}`" for r in lb) + " |",
            "|---|---|---:|" + "|".join(["---:" for _ in lb]) + "|",
        ]
        for sym, sdata in live.items():
            sigs = sdata.get("signals") or {}
            cells = " | ".join(f"{int(sigs.get(r['indicator'], 0)):+d}" for r in lb)
            lines.append(f"| `{sym}` | `{sdata.get('bar_date')}` | {sdata.get('close', 0.0):.4g} | {cells} |")

    return "\n".join(lines).rstrip() + "\n"


def run_famous_tv_benchmark(
    assets: tuple[str, ...] = ASSETS,
    n_perm: int = 150,
    data_dir: str | Path = ROOT / "data" / "universe",
    module_path: str | Path = DEFAULT_MODULE,
    builtin_lb_path: str | Path = ROOT / "data" / "indicator_alerts" / "historical_leaderboard.json",
    out_md: str | Path = ROOT / "reports" / "FAMOUS_TV_INDICATORS_AUDIT.md",
    out_json: str | Path = ROOT / "data" / "indicator_alerts" / "famous_tv_benchmark.json",
) -> dict[str, Any]:
    d_dir = Path(data_dir)
    mod_p = Path(module_path)
    template_inds = _load_indicators_from_module(mod_p)
    ind_names = [ind.name for ind in template_inds]

    per_asset_ls: dict[str, Any] = {}
    per_asset_lo: dict[str, Any] = {}
    agg_ls: dict[str, list[dict[str, Any]]] = {name: [] for name in ind_names}
    agg_lo: dict[str, list[dict[str, Any]]] = {name: [] for name in ind_names}
    corr_per_asset: dict[str, Any] = {}
    live_signals: dict[str, Any] = {}

    for sym in assets:
        p = d_dir / f"{sym}.csv"
        if not p.exists():
            continue
        df = load_ohlc(p)
        inds_ls = _load_indicators_from_module(mod_p)
        out_by_tag = {ind.tag: ind.run(df) for ind in inds_ls}

        last_sig: dict[str, int] = {}
        for ind in inds_ls:
            s_val = float(pd.to_numeric(out_by_tag[ind.tag]["signal"], errors="coerce").iloc[-1])
            last_sig[ind.name] = int(round(s_val)) if np.isfinite(s_val) else 0
        live_signals[sym] = {
            "bar_date": df.index[-1].strftime("%Y-%m-%d"),
            "close": round(float(df["close"].iloc[-1]), 6),
            "signals": last_sig,
        }

        cm_ls = cost_model_for_symbol(sym, allow_short=True)
        cfg_ls = HarnessConfig(cost_model=cm_ls, n_perm=n_perm, g2_n_probes=5, seed=42, ledger_path=None)
        bundle_ls = evaluate_batch(
            inds_ls,
            df,
            config=cfg_ls,
            preverified_by_tag={tag: {"full_out": out_df} for tag, out_df in out_by_tag.items()},
        )
        per_asset_ls[sym] = {
            "dataset": bundle_ls["dataset"],
            "cost_model": bundle_ls["cost_model"],
            "results": [],
        }
        pre_for_lo: dict[str, dict[str, Any]] = {}
        for r in bundle_ls["results"]:
            row = _extract_row(r)
            per_asset_ls[sym]["results"].append(row)
            agg_ls[r["indicator"]].append({"symbol": sym, **row})
            pre_for_lo[r["tag"]] = {
                "G1": r["gates"]["G1"],
                "G2": r["gates"]["G2"],
                "full_out": out_by_tag[r["tag"]],
            }

        cm_lo = cost_model_for_symbol(sym, allow_short=False)
        cfg_lo = HarnessConfig(cost_model=cm_lo, n_perm=n_perm, g2_n_probes=5, seed=42, ledger_path=None)
        inds_lo = _load_indicators_from_module(mod_p)
        bundle_lo = evaluate_batch(inds_lo, df, config=cfg_lo, preverified_by_tag=pre_for_lo)
        per_asset_lo[sym] = {
            "dataset": bundle_lo["dataset"],
            "cost_model": bundle_lo["cost_model"],
            "results": [],
        }
        for r in bundle_lo["results"]:
            row = _extract_row(r)
            per_asset_lo[sym]["results"].append(row)
            agg_lo[r["indicator"]].append({"symbol": sym, **row})

        sigs_for_corr = {
            ind.name: pd.to_numeric(out_by_tag[ind.tag]["signal"], errors="coerce").fillna(0.0)
            for ind in inds_ls
        }
        cinfo = signal_correlation_matrix(sigs_for_corr, redundant_threshold=0.80)
        corr_per_asset[sym] = {
            "n_indicators": cinfo["n_indicators"],
            "n_eff": cinfo["n_eff"],
            "n_redundant_pairs": len(cinfo["redundant_pairs"]),
            "top_redundant_pairs": cinfo["redundant_pairs"][:5],
        }

    leaderboard_ls = _aggregate_leaderboard(agg_ls)
    leaderboard_lo = _aggregate_leaderboard(agg_lo)

    builtin_lb: list[dict[str, Any]] = []
    builtin_lo: list[dict[str, Any]] = []
    bp = Path(builtin_lb_path)
    if bp.exists():
        b_raw = json.loads(bp.read_text(encoding="utf-8"))
        builtin_lb = b_raw.get("leaderboard") or []
        builtin_lo = b_raw.get("leaderboard_long_only") or []

    h2h_ls = _build_head_to_head(leaderboard_ls, builtin_lb)
    h2h_lo = _build_head_to_head(leaderboard_lo, builtin_lo)

    n_eff_vals = [v["n_eff"] for v in corr_per_asset.values()]
    correlation_audit = {
        "mean_n_eff": round(float(np.mean(n_eff_vals)), 2) if n_eff_vals else 0.0,
        "n_indicators": len(ind_names),
        "redundant_threshold": 0.80,
        "per_asset": corr_per_asset,
    }

    payload: dict[str, Any] = {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "assets": list(per_asset_ls.keys()),
        "n_indicators": len(ind_names),
        "n_perm": n_perm,
        "cost_mode": "asset_class_preset",
        "all_g2_pass": bool(leaderboard_ls) and all(r["g2_all_pass"] for r in leaderboard_ls),
        "leaderboard": leaderboard_ls,
        "leaderboard_long_only": leaderboard_lo,
        "head_to_head_top10": h2h_ls[:10],
        "head_to_head_all": h2h_ls,
        "head_to_head_long_only_top10": h2h_lo[:10],
        "per_asset": per_asset_ls,
        "per_asset_long_only": per_asset_lo,
        "correlation_audit": correlation_audit,
        "live_signals": live_signals,
    }

    oj = Path(out_json)
    oj.parent.mkdir(parents=True, exist_ok=True)
    oj.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    om = Path(out_md)
    om.parent.mkdir(parents=True, exist_ok=True)
    om.write_text(render_famous_tv_md(payload), encoding="utf-8")
    return payload


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA 8 Famous Open-Source TradingView Indicators Benchmark")
    ap.add_argument("--assets", default=",".join(ASSETS), help="Comma-separated asset symbols")
    ap.add_argument("--n-perm", type=int, default=150)
    args = ap.parse_args(argv)

    assets = tuple(s.strip().upper() for s in args.assets.split(",") if s.strip())
    payload = run_famous_tv_benchmark(assets=assets, n_perm=args.n_perm)
    top_ls = payload["leaderboard"][0]
    top_lo = payload["leaderboard_long_only"][0]
    print(
        f"FAMOUS TV BENCHMARK OK: indicators={payload['n_indicators']} assets={len(payload['assets'])} "
        f"all_g2_pass={payload['all_g2_pass']} n_eff={payload['correlation_audit']['mean_n_eff']} "
        f"top_ls={top_ls['indicator']}({top_ls['mean_oos_sharpe']:+.3f}) "
        f"top_lo={top_lo['indicator']}({top_lo['mean_oos_sharpe']:+.3f})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
