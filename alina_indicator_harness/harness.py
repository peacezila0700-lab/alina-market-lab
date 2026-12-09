"""Six-gate orchestrator, batch BH-FDR evaluator, and Markdown report generator."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from .audits import audit_causality, audit_contract, audit_equivalence
from .backtest import CostModel, run_backtest
from .core import Indicator, frame_hash, periods_per_year
from .robustness import parameter_stability, regime_breakdown
from .stats import (
    TrialLedger,
    bh_fdr,
    circular_shift_permutation,
    deflated_sharpe_ratio,
    make_splits,
    walk_forward_folds,
)


@dataclass
class HarnessConfig:
    cost_model: CostModel = field(default_factory=CostModel)
    is_frac: float = 0.60
    val_frac: float = 0.20
    n_perm: int = 500
    seed: int = 42
    min_oos_bars: int = 100
    min_oos_trades: float = 10.0
    oos_sharpe_min: float = 0.50
    perm_alpha: float = 0.05
    dsr_min: float = 0.95
    ref_csv: str | Path | None = None
    column_map: dict[str, str] | None = None
    ledger_path: str | Path | None = None
    n_trials_override: int | None = None
    g2_n_probes: int = 25


def _dataset_meta(df: pd.DataFrame, ppy: float) -> dict[str, Any]:
    return {
        "source": df.attrs.get("source", "in_memory"),
        "frame_hash": frame_hash(df),
        "n_bars": int(len(df)),
        "start_utc": str(df.index[0]) if len(df) else None,
        "end_utc": str(df.index[-1]) if len(df) else None,
        "periods_per_year": round(float(ppy), 2),
        "n_hl_repaired": int(df.attrs.get("n_hl_repaired", 0)),
    }


def evaluate(
    ind: Indicator,
    df: pd.DataFrame,
    config: HarnessConfig | None = None,
    preverified: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run Gates 1-6 on a single Indicator and return a structured verdict dict."""
    cfg = config or HarnessConfig()
    ppy = periods_per_year(df.index)
    ledger = TrialLedger(cfg.ledger_path) if cfg.ledger_path is not None else None
    n_trials = int(cfg.n_trials_override) if cfg.n_trials_override is not None else (
        (ledger.count() + 1) if ledger is not None else 1
    )

    result: dict[str, Any] = {
        "indicator": ind.name,
        "tag": ind.tag,
        "source": ind.source,
        "params": dict(ind.params),
        "evaluated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": _dataset_meta(df, ppy),
        "cost_model": asdict(cfg.cost_model),
        "gates": {},
        "splits": {},
        "verdict": "PENDING",
        "reasons": [],
    }

    # Gate 1: Contract
    g1 = preverified["G1"] if (preverified and "G1" in preverified) else audit_contract(ind, df)
    result["gates"]["G1"] = g1
    if not g1["passed"]:
        result["verdict"] = "REJECT_CONTRACT"
        result["reasons"] = list(g1["errors"])
        _record_ledger(ledger, result)
        return result

    # Gate 2: Causality / Repaint (hard fail)
    g2 = preverified["G2"] if (preverified and "G2" in preverified) else audit_causality(
        ind, df, n_probes=cfg.g2_n_probes, seed=cfg.seed
    )
    result["gates"]["G2"] = g2
    if not g2["passed"]:
        result["verdict"] = "REJECT_REPAINT"
        fv = g2.get("first_violation") or {}
        result["reasons"] = [
            f"Causality violation ({fv.get('type', 'unknown')}): "
            f"col={fv.get('column')} bar={fv.get('bar_index')} ts={fv.get('timestamp')}"
        ]
        _record_ledger(ledger, result)
        return result

    # Gate 3: Equivalence against exported platform CSV (optional; hard fail if supplied and fails)
    g3 = audit_equivalence(ind, df, ref_csv=cfg.ref_csv, column_map=cfg.column_map)
    result["gates"]["G3"] = g3
    if g3["passed"] is False:
        result["verdict"] = "REJECT_EQUIVALENCE"
        result["reasons"] = list(g3.get("errors") or ["Equivalence check failed"])
        _record_ledger(ledger, result)
        return result

    # Compute full causal signal once (G2 proved truncation invariance)
    full_out = preverified["full_out"] if (preverified and "full_out" in preverified) else ind.run(df.copy(deep=True))
    sig = full_out["signal"]

    # Gate 4: Chronological backtests with realistic friction costs
    splits = make_splits(df.index, is_frac=cfg.is_frac, val_frac=cfg.val_frac)
    bt_is = run_backtest(df.iloc[splits["IS"]], sig.iloc[splits["IS"]], cost_model=cfg.cost_model, ppy=ppy)
    bt_val = run_backtest(df.iloc[splits["VAL"]], sig.iloc[splits["VAL"]], cost_model=cfg.cost_model, ppy=ppy)
    bt_oos = run_backtest(df.iloc[splits["OOS"]], sig.iloc[splits["OOS"]], cost_model=cfg.cost_model, ppy=ppy)
    bt_full = run_backtest(df, sig, cost_model=cfg.cost_model, ppy=ppy)

    result["splits"] = {
        "IS": {
            "start": str(df.index[splits["IS"]].min()),
            "end": str(df.index[splits["IS"]].max()),
            "metrics": bt_is["metrics"],
        },
        "VAL": {
            "start": str(df.index[splits["VAL"]].min()),
            "end": str(df.index[splits["VAL"]].max()),
            "metrics": bt_val["metrics"],
        },
        "OOS": {
            "start": str(df.index[splits["OOS"]].min()),
            "end": str(df.index[splits["OOS"]].max()),
            "metrics": bt_oos["metrics"],
        },
        "FULL": {
            "start": str(df.index.min()),
            "end": str(df.index.max()),
            "metrics": bt_full["metrics"],
        },
    }

    oos_m = bt_oos["metrics"]
    g4_reasons: list[str] = []
    if oos_m["net_sharpe"] < cfg.oos_sharpe_min:
        g4_reasons.append(f"OOS net Sharpe {oos_m['net_sharpe']:.3f} < {cfg.oos_sharpe_min:.2f}")
    if oos_m["net_sharpe_2x_cost"] <= 0.0:
        g4_reasons.append(f"OOS net Sharpe at 2x cost {oos_m['net_sharpe_2x_cost']:.3f} <= 0")
    g4_passed = len(g4_reasons) == 0
    result["gates"]["G4"] = {
        "gate": "G4_COSTS",
        "passed": g4_passed,
        "oos_net_sharpe": oos_m["net_sharpe"],
        "oos_net_sharpe_2x_cost": oos_m["net_sharpe_2x_cost"],
        "oos_cost_coverage_ratio": oos_m["cost_coverage_ratio"],
        "reasons": g4_reasons,
    }

    # Gate 5: Sample sufficiency + Circular-shift permutation + Deflated Sharpe Ratio
    sample_reasons: list[str] = []
    if oos_m["n_bars"] < cfg.min_oos_bars:
        sample_reasons.append(f"OOS bars {oos_m['n_bars']} < {cfg.min_oos_bars}")
    if oos_m["n_round_trips"] < cfg.min_oos_trades:
        sample_reasons.append(f"OOS round trips {oos_m['n_round_trips']} < {cfg.min_oos_trades}")

    perm = circular_shift_permutation(
        bt_oos["pos"],
        bt_oos["open_ret"],
        cost_model=cfg.cost_model,
        ppy=ppy,
        n_perm=cfg.n_perm,
        seed=cfg.seed,
    )
    dsr = deflated_sharpe_ratio(bt_oos["net_ret"], n_trials=n_trials)

    if sample_reasons:
        g5_passed = False
        g5_status = "INSUFFICIENT_SAMPLE"
        g5_reasons = sample_reasons
    else:
        g5_reasons = []
        if perm["p_value"] > cfg.perm_alpha:
            g5_reasons.append(f"OOS perm p={perm['p_value']:.4f} > {cfg.perm_alpha:.2f}")
        if dsr["dsr"] < cfg.dsr_min:
            g5_reasons.append(f"OOS DSR={dsr['dsr']:.4f} < {cfg.dsr_min:.2f} (n_trials={n_trials})")
        g5_passed = len(g5_reasons) == 0
        g5_status = "PASS" if g5_passed else "FAIL"

    wf = walk_forward_folds(df, sig, cost_model=cfg.cost_model, ppy=ppy)

    result["gates"]["G5"] = {
        "gate": "G5_STATISTICS",
        "status": g5_status,
        "passed": g5_passed,
        "permutation": perm,
        "deflated_sharpe": dsr,
        "walk_forward": wf,
        "reasons": g5_reasons,
    }

    # Gate 6: Parameter stability (IS+VAL ONLY) + Causal Regime Split (FULL)
    df_is_val = df.iloc[: splits["OOS"].start]
    param_stab = parameter_stability(ind, df_is_val, cost_model=cfg.cost_model, ppy=ppy)
    regimes = regime_breakdown(df, bt_full["pos"], bt_full["net_ret"], ppy=ppy)
    g6_passed = bool(param_stab["passed"])
    g6_reasons = [] if g6_passed else [
        f"Parameter neighbourhood unstable on IS+VAL (frac_pos={param_stab.get('frac_positive')}, "
        f"median_sr={param_stab.get('median_sharpe')})"
    ]
    result["gates"]["G6"] = {
        "gate": "G6_ROBUSTNESS",
        "passed": g6_passed,
        "parameter_stability": param_stab,
        "regime_breakdown": regimes,
        "reasons": g6_reasons,
    }

    if sample_reasons:
        result["verdict"] = "INSUFFICIENT_SAMPLE"
        result["reasons"] = sample_reasons + g4_reasons
    elif g4_passed and g5_passed and g6_passed:
        result["verdict"] = "CANDIDATE_FOR_REVIEW"
        result["reasons"] = ["Passed all 6 falsification gates on this dataset (still NOT live-ready)"]
    else:
        result["verdict"] = "REJECT_NO_EDGE"
        result["reasons"] = g4_reasons + g5_reasons + g6_reasons

    _record_ledger(ledger, result)
    return result


def _record_ledger(ledger: TrialLedger | None, res: dict[str, Any]) -> None:
    if ledger is None:
        return
    g5 = res.get("gates", {}).get("G5") or {}
    dsr = g5.get("deflated_sharpe") or {}
    perm = g5.get("permutation") or {}
    oos_m = (res.get("splits") or {}).get("OOS", {}).get("metrics", {})
    ledger.record({
        "evaluated_utc": res.get("evaluated_utc"),
        "indicator": res.get("indicator"),
        "tag": res.get("tag"),
        "frame_hash": res.get("dataset", {}).get("frame_hash"),
        "verdict": res.get("verdict"),
        "oos_net_sharpe": oos_m.get("net_sharpe"),
        "perm_p": perm.get("p_value"),
        "dsr": dsr.get("dsr"),
    })


def evaluate_batch(
    indicators: list[Indicator],
    df: pd.DataFrame,
    config: HarnessConfig | None = None,
    preverified_by_tag: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Evaluate a batch of indicators jointly, applying TrialLedger + BH-FDR multiple-testing guard."""
    cfg = config or HarnessConfig()
    prior_trials = TrialLedger(cfg.ledger_path).count() if cfg.ledger_path is not None else 0
    n_trials = int(cfg.n_trials_override) if cfg.n_trials_override is not None else (
        prior_trials + max(1, len(indicators))
    )
    batch_cfg = replace(cfg, n_trials_override=n_trials)

    cache = preverified_by_tag or {}
    results = [evaluate(ind, df, config=batch_cfg, preverified=cache.get(ind.tag)) for ind in indicators]

    # Collect p-values across all non-repainting indicators that ran OOS permutation
    fdr_indices: list[int] = []
    fdr_pvals: list[float] = []
    for i, r in enumerate(results):
        g5 = r["gates"].get("G5")
        if g5 and g5.get("status") in ("PASS", "FAIL") and g5["permutation"].get("n_perm", 0) > 0:
            fdr_indices.append(i)
            fdr_pvals.append(float(g5["permutation"]["p_value"]))

    if fdr_pvals:
        fdr_out = bh_fdr(fdr_pvals, alpha=cfg.perm_alpha)
        for idx, bh_item in zip(fdr_indices, fdr_out):
            r = results[idx]
            r["gates"]["G5"]["bh_fdr"] = bh_item
            if r["verdict"] == "CANDIDATE_FOR_REVIEW" and not bh_item["rejected"]:
                r["verdict"] = "REJECT_FDR"
                r["gates"]["G5"]["passed"] = False
                msg = f"Failed BH-FDR across batch (q={bh_item['q_value']:.4f} > {cfg.perm_alpha:.2f})"
                r["gates"]["G5"]["reasons"].append(msg)
                r["reasons"] = [msg]

    ppy = periods_per_year(df.index)
    return {
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": _dataset_meta(df, ppy),
        "cost_model": asdict(cfg.cost_model),
        "n_indicators": len(indicators),
        "n_trials_effective": n_trials,
        "results": results,
    }


def _gate_badge(gate: dict[str, Any] | None) -> str:
    if not gate:
        return "—"
    if gate.get("status") == "SKIPPED":
        return "SKIP"
    if gate.get("status") == "INSUFFICIENT_SAMPLE":
        return "LOW_N"
    return "PASS" if gate.get("passed") else "FAIL"


def render_markdown_report(batch_or_single: dict[str, Any]) -> str:
    """Render either a single evaluate() dict or an evaluate_batch() dict to Markdown."""
    if "results" in batch_or_single:
        bundle = batch_or_single
        results = bundle["results"]
    else:
        results = [batch_or_single]
        bundle = {
            "generated_utc": batch_or_single["evaluated_utc"],
            "dataset": batch_or_single["dataset"],
            "cost_model": batch_or_single["cost_model"],
            "n_indicators": 1,
            "n_trials_effective": ((batch_or_single.get("gates", {}).get("G5") or {}).get("deflated_sharpe") or {}).get("n_trials", 1),
            "results": results,
        }

    ds = bundle["dataset"]
    cm = bundle["cost_model"]
    lines = [
        "# ALINA Indicator Verification Report",
        "",
        "> **PHASE C KILL POINT NOTICE — Research & Falsification Only.** A `CANDIDATE_FOR_REVIEW` verdict means the indicator survived these 6 statistical/causality gates on this sample; it is **not** live-trading ready.",
        "",
        "## Dataset & Execution Assumptions",
        f"- **Source:** `{ds['source']}` (`sha={ds['frame_hash']}`)",
        f"- **Range:** `{ds['start_utc']}` → `{ds['end_utc']}` (`{ds['n_bars']}` bars, `~{ds['periods_per_year']}` bars/yr, HL repaired: `{ds['n_hl_repaired']}`)",
        f"- **Fill Rule:** Close-bar `t` signal filled at NEXT bar `open[t+1]` (zero close-fill look-ahead)",
        (
            f"- **Cost Model:** spread `{cm['spread_bps']} bps` RT, slippage `{cm['slippage_bps_per_side']} bps`/side, "
            f"commission `{cm['commission_bps_per_side']} bps`/side, funding `{cm['funding_annual_bps']} bps`/yr, "
            f"short borrow `{cm['short_borrow_annual_bps']} bps`/yr, shorting=`{cm['allow_short']}`"
        ),
        f"- **Effective Multiple-Testing Trials (`N`):** `{bundle['n_trials_effective']}`",
        "",
        "## 6-Gate Scorecard",
        "| Indicator | G1 Contract | G2 Causality | G3 Equiv | G4 Costs (OOS) | G5 Stats | G6 Robust | Verdict |",
        "|---|---|---|---|---|---|---|---|",
    ]

    for r in results:
        gs = r["gates"]
        lines.append(
            f"| `{r['tag']}` | {_gate_badge(gs.get('G1'))} | {_gate_badge(gs.get('G2'))} | "
            f"{_gate_badge(gs.get('G3'))} | {_gate_badge(gs.get('G4'))} | {_gate_badge(gs.get('G5'))} | "
            f"{_gate_badge(gs.get('G6'))} | **`{r['verdict']}`** |"
        )

    lines += [
        "",
        "## Split Performance & Statistical Tests (Causal Indicators Only)",
        "| Indicator | IS Sharpe | VAL Sharpe | OOS Sharpe | OOS 2x-Cost | WF Pos | OOS Trips | OOS DD% | Perm p | BH q | DSR | Regime/Note |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|",
    ]

    for r in results:
        sp = r.get("splits") or {}
        if not sp:
            reason = "; ".join(r.get("reasons") or [])[:70]
            lines.append(f"| `{r['tag']}` | — | — | — | — | — | — | — | — | — | — | {r['verdict']}: {reason} |")
            continue
        is_m = sp["IS"]["metrics"]
        val_m = sp["VAL"]["metrics"]
        oos_m = sp["OOS"]["metrics"]
        g5 = r["gates"]["G5"]
        perm = g5["permutation"]
        dsr = g5["deflated_sharpe"]
        wf_g = g5.get("walk_forward") or {}
        wf_str = (
            f"{wf_g['frac_positive']*100:.0f}%({wf_g['n_folds']})"
            if wf_g.get("n_folds", 0) > 0
            else "—"
        )
        bh = g5.get("bh_fdr")
        bh_str = f"{bh['q_value']:.4f}" if bh else "—"
        hint = (r["gates"]["G6"]["regime_breakdown"].get("filter_hint") or "")[:65]
        if not hint:
            hint = "; ".join(r.get("reasons") or [])[:65]
        lines.append(
            f"| `{r['tag']}` | {is_m['net_sharpe']:+.2f} | {val_m['net_sharpe']:+.2f} | "
            f"{oos_m['net_sharpe']:+.2f} | {oos_m['net_sharpe_2x_cost']:+.2f} | {wf_str} | "
            f"{oos_m['n_round_trips']:.0f} | {oos_m['max_dd_pct']:.1f}% | "
            f"{perm['p_value']:.4f} | {bh_str} | {dsr['dsr']:.3f} | {hint} |"
        )

    lines += ["", "## Gate 6 Details (Parameter Plateau & Causal Regime Split)"]
    for r in results:
        if "G6" not in r["gates"]:
            continue
        g6 = r["gates"]["G6"]
        g5 = r["gates"].get("G5") or {}
        wf_g = g5.get("walk_forward") or {}
        ps = g6["parameter_stability"]
        rb = g6["regime_breakdown"]
        lines.append(f"### `{r['tag']}` — `{r['verdict']}`")
        if ps.get("status") == "SKIPPED":
            lines.append(f"- **Param Stability (IS+VAL):** SKIPPED ({ps.get('note')})")
        else:
            lines.append(
                f"- **Param Stability (IS+VAL only):** `{ps['status']}` — `{ps['n_configs']}` configs, "
                f"positive fraction `{ps['frac_positive']*100:.0f}%`, median Sharpe `{ps['median_sharpe']:+.3f}`"
            )
        if wf_g.get("n_folds", 0) > 0:
            lines.append(
                f"- **Rolling Walk-Forward ({wf_g['n_folds']} folds):** positive `{wf_g['frac_positive']*100:.0f}%`, "
                f"median Sharpe `{wf_g['median_sharpe']:+.3f}`, worst `{wf_g['worst_sharpe']:+.3f}`"
            )
        vol = rb.get("vol_regime") or {}
        tr = rb.get("trend_regime") or {}
        if vol and tr:
            lines.append(
                f"- **Causal Regimes (FULL):** HIGH_VOL `{vol['HIGH_VOL']['net_sharpe']:+.2f}` | "
                f"LOW_VOL `{vol['LOW_VOL']['net_sharpe']:+.2f}` | "
                f"UPTREND `{tr['UPTREND']['net_sharpe']:+.2f}` | "
                f"DOWNTREND `{tr['DOWNTREND']['net_sharpe']:+.2f}`"
            )
        if rb.get("filter_hint"):
            lines.append(f"- **Regime Hint:** {rb['filter_hint']}")
        if r.get("reasons"):
            lines.append(f"- **Verdict Reasons:** {'; '.join(r['reasons'])}")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"
