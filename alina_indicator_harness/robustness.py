"""Gate 6: Parameter-neighbourhood stability (IS+VAL only) and causal market-regime breakdown."""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from .backtest import CostModel, run_backtest, sharpe_of
from .core import Indicator


def parameter_stability(
    ind: Indicator,
    df_is_val: pd.DataFrame,
    cost_model: CostModel,
    ppy: float,
) -> dict[str, Any]:
    """Scan parameter neighbourhood on IS+VAL ONLY (never OOS) to detect fragile knife-edge peaks."""
    if not ind.neighbourhood:
        return {
            "gate": "G6_PARAM_STABILITY",
            "status": "SKIPPED",
            "passed": True,
            "note": "No tunable neighbourhood defined",
            "grid": [],
        }

    base_out = ind.run(df_is_val)
    base_bt = run_backtest(df_is_val, base_out["signal"], cost_model=cost_model, ppy=ppy)
    base_sr = float(base_bt["metrics"]["net_sharpe"])

    grid: list[dict[str, Any]] = [
        {
            "params": dict(ind.params),
            "is_base": True,
            "net_sharpe": round(base_sr, 4),
            "n_round_trips": base_bt["metrics"]["n_round_trips"],
        }
    ]
    seen_keys = {tuple(sorted(ind.params.items()))}
    for param_name, values in ind.neighbourhood.items():
        for val in values:
            cand_params = dict(ind.params)
            cand_params[param_name] = val
            key = tuple(sorted(cand_params.items()))
            if key in seen_keys:
                continue
            seen_keys.add(key)
            cand = ind.with_params(**{param_name: val})
            cand_out = cand.run(df_is_val)
            cand_bt = run_backtest(df_is_val, cand_out["signal"], cost_model=cost_model, ppy=ppy)
            grid.append({
                "params": cand_params,
                "is_base": False,
                "net_sharpe": round(float(cand_bt["metrics"]["net_sharpe"]), 4),
                "n_round_trips": cand_bt["metrics"]["n_round_trips"],
            })

    sharpes = np.array([g["net_sharpe"] for g in grid], dtype=float)
    frac_pos = float(np.mean(sharpes > 0.0))
    med_sr = float(np.median(sharpes))
    passed = (base_sr > 0.0) and (frac_pos >= 0.60) and (med_sr > 0.0)

    return {
        "gate": "G6_PARAM_STABILITY",
        "status": "PASS" if passed else "FAIL",
        "passed": bool(passed),
        "n_configs": int(len(grid)),
        "base_is_val_sharpe": round(base_sr, 4),
        "median_sharpe": round(med_sr, 4),
        "frac_positive": round(frac_pos, 4),
        "grid": grid,
    }


def _regime_metrics(
    mask: pd.Series,
    pos: pd.Series,
    net_ret: pd.Series,
    ppy: float,
) -> dict[str, Any]:
    idx = mask[mask].index
    if len(idx) == 0:
        return {"n_bars": 0, "net_sharpe": 0.0, "ann_ret_pct": 0.0, "exposure_pct": 0.0}
    r = net_ret.loc[idx].to_numpy(dtype=float)
    p = pos.loc[idx].to_numpy(dtype=float)
    return {
        "n_bars": int(len(idx)),
        "net_sharpe": round(sharpe_of(r, ppy), 4),
        "ann_ret_pct": round(float(np.mean(r) * ppy * 100.0), 2),
        "exposure_pct": round(float(100.0 * np.mean(p != 0.0)), 2),
    }


def regime_breakdown(
    df: pd.DataFrame,
    pos: pd.Series,
    net_ret: pd.Series,
    ppy: float,
) -> dict[str, Any]:
    """Classify bars strictly causally (shift(1) only) into vol and trend regimes."""
    idx = net_ret.index
    if len(idx) < 30:
        return {
            "vol_regime": {},
            "trend_regime": {},
            "filter_hint": None,
        }

    close_ret = df["close"].pct_change()
    rv20 = close_ret.rolling(20).std().shift(1)
    rv_med = rv20.expanding(min_periods=20).median()
    high_vol = (rv20 >= rv_med).reindex(idx).fillna(False)
    low_vol = (rv20 < rv_med).reindex(idx).fillna(False)

    ma50 = df["close"].rolling(50).mean().shift(1)
    prev_close = df["close"].shift(1)
    uptrend = (prev_close >= ma50).reindex(idx).fillna(False)
    downtrend = (prev_close < ma50).reindex(idx).fillna(False)

    vol_res = {
        "HIGH_VOL": _regime_metrics(high_vol, pos, net_ret, ppy),
        "LOW_VOL": _regime_metrics(low_vol, pos, net_ret, ppy),
    }
    trend_res = {
        "UPTREND": _regime_metrics(uptrend, pos, net_ret, ppy),
        "DOWNTREND": _regime_metrics(downtrend, pos, net_ret, ppy),
    }

    hints: list[str] = []
    for label, pair in (("volatility", vol_res), ("trend", trend_res)):
        keys = list(pair.keys())
        s0, s1 = pair[keys[0]]["net_sharpe"], pair[keys[1]]["net_sharpe"]
        if s0 > 0.5 and s1 < -0.2:
            hints.append(f"Strong {keys[0]} ({s0:+.2f}) vs weak {keys[1]} ({s1:+.2f}) — acts like a {label} filter")
        elif s1 > 0.5 and s0 < -0.2:
            hints.append(f"Strong {keys[1]} ({s1:+.2f}) vs weak {keys[0]} ({s0:+.2f}) — acts like a {label} filter")

    return {
        "vol_regime": vol_res,
        "trend_regime": trend_res,
        "filter_hint": "; ".join(hints) if hints else None,
    }
