"""Gate 5: Chronological splits, circular-shift permutation, Deflated Sharpe Ratio, BH-FDR, and Trial Ledger."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy.stats import kurtosis, norm, skew

from .backtest import CostModel, compute_returns_from_positions, sharpe_of

_EMC = 0.5772156649015329  # Euler-Mascheroni constant


def make_splits(
    index: pd.DatetimeIndex,
    is_frac: float = 0.60,
    val_frac: float = 0.20,
) -> dict[str, slice]:
    n = len(index)
    i1 = int(round(n * is_frac))
    i2 = int(round(n * (is_frac + val_frac)))
    i1 = max(1, min(i1, n - 2)) if n >= 3 else n
    i2 = max(i1 + 1, min(i2, n - 1)) if n >= 3 else n
    return {
        "IS": slice(0, i1),
        "VAL": slice(i1, i2),
        "OOS": slice(i2, n),
    }


def circular_shift_permutation(
    pos: pd.Series,
    open_ret: pd.Series,
    cost_model: CostModel,
    ppy: float,
    n_perm: int = 500,
    seed: int = 42,
) -> dict[str, Any]:
    """Compare observed net Sharpe against circularly shifted position schedules (preserving turnover structure)."""
    p = np.asarray(pos, dtype=float)
    r = np.asarray(open_ret, dtype=float)
    n = len(p)
    _, obs_net, _ = compute_returns_from_positions(p, r, cost_model, ppy)
    obs_sr = sharpe_of(obs_net, ppy)

    min_shift = max(1, min(20, n // 10))
    if n < 10 or min_shift >= n - min_shift:
        return {
            "obs_net_sharpe": round(obs_sr, 4),
            "p_value": 1.0,
            "perm_pct": 0.0,
            "null_median_sharpe": 0.0,
            "null_p95_sharpe": 0.0,
            "n_perm": 0,
        }

    rng = np.random.default_rng(seed)
    shifts = rng.integers(min_shift, n - min_shift, size=n_perm)
    null_srs = np.empty(n_perm, dtype=float)
    for idx, sh in enumerate(shifts):
        p_sh = np.roll(p, int(sh))
        _, sh_net, _ = compute_returns_from_positions(p_sh, r, cost_model, ppy)
        null_srs[idx] = sharpe_of(sh_net, ppy)

    p_val = float((1 + np.sum(null_srs >= obs_sr)) / (1 + n_perm))
    perm_pct = float(100.0 * (1.0 - p_val))
    return {
        "obs_net_sharpe": round(obs_sr, 4),
        "p_value": round(p_val, 6),
        "perm_pct": round(perm_pct, 2),
        "null_median_sharpe": round(float(np.median(null_srs)), 4),
        "null_p95_sharpe": round(float(np.percentile(null_srs, 95)), 4),
        "n_perm": int(n_perm),
    }


def deflated_sharpe_ratio(
    returns: pd.Series,
    n_trials: int = 1,
    trial_sr_std: float | None = None,
) -> dict[str, Any]:
    """Bailey & Lopez de Prado (2014) Deflated Sharpe Ratio in per-bar (non-annualized) Sharpe units."""
    r = np.asarray(pd.to_numeric(returns, errors="coerce").dropna(), dtype=float)
    t_obs = len(r)
    n_tr = max(1, int(n_trials))
    if t_obs < 10:
        return {"dsr": 0.0, "sr_bar": 0.0, "sr_star_bar": 0.0, "n_trials": n_tr}
    sd = float(np.std(r, ddof=1))
    if sd <= 1e-12:
        return {"dsr": 0.0, "sr_bar": 0.0, "sr_star_bar": 0.0, "n_trials": n_tr}

    sr_bar = float(np.mean(r) / sd)
    sk = float(skew(r, bias=False))
    ku = float(kurtosis(r, fisher=False, bias=False))  # Pearson kurtosis (Normal = 3.0)
    if not np.isfinite(sk):
        sk = 0.0
    if not np.isfinite(ku):
        ku = 3.0

    var_sr = max(1e-12, (1.0 - sk * sr_bar + ((ku - 1.0) / 4.0) * (sr_bar ** 2)) / (t_obs - 1))
    se_sr = math.sqrt(var_sr)

    if n_tr <= 1:
        sr_star = 0.0
    else:
        sigma_trials = float(trial_sr_std) if (trial_sr_std is not None and trial_sr_std > 0) else (
            1.0 / math.sqrt(t_obs - 1)
        )
        z1 = float(norm.ppf(1.0 - 1.0 / n_tr))
        z2 = float(norm.ppf(1.0 - 1.0 / (n_tr * math.e)))
        sr_star = sigma_trials * ((1.0 - _EMC) * z1 + _EMC * z2)

    dsr = float(norm.cdf((sr_bar - sr_star) / se_sr))
    return {
        "dsr": round(dsr, 6),
        "sr_bar": round(sr_bar, 6),
        "sr_star_bar": round(sr_star, 6),
        "n_trials": n_tr,
    }


def bh_fdr(pvalues: list[float], alpha: float = 0.05) -> list[dict[str, Any]]:
    """Benjamini-Hochberg step-up FDR control returning q-values in original input order."""
    m = len(pvalues)
    if m == 0:
        return []
    order = np.argsort(pvalues, kind="mergesort")
    sorted_p = np.asarray(pvalues, dtype=float)[order]
    ranks = np.arange(1, m + 1, dtype=float)
    raw_q = sorted_p * m / ranks
    adj_q = np.minimum.accumulate(raw_q[::-1])[::-1]
    adj_q = np.clip(adj_q, 0.0, 1.0)

    out: list[dict[str, Any]] = [{} for _ in range(m)]
    for pos_in_sorted, orig_idx in enumerate(order):
        q = float(adj_q[pos_in_sorted])
        p = float(pvalues[orig_idx])
        out[orig_idx] = {
            "p_value": round(p, 6),
            "q_value": round(q, 6),
            "rejected": bool(q <= alpha),
        }
    return out


class TrialLedger:
    """Append-only JSONL ledger counting total indicator trials run to keep DSR honest across sessions."""

    def __init__(self, path: str | Path | None = None) -> None:
        self.path = Path(path) if path is not None else None

    def count(self) -> int:
        if self.path is None or not self.path.exists():
            return 0
        with self.path.open("r", encoding="utf-8") as fh:
            return sum(1 for line in fh if line.strip())

    def record(self, entry: dict[str, Any]) -> None:
        if self.path is None:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, sort_keys=True) + "\n")
