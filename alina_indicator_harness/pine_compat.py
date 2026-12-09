"""Strictly causal TradingView Pine Script v5 / MQL5 porting primitives (zero look-ahead)."""
from __future__ import annotations

from typing import Callable

import numpy as np
import pandas as pd


def ta_sma(series: pd.Series, length: int) -> pd.Series:
    n = max(1, int(length))
    return series.astype(float).rolling(n, min_periods=n).mean()


def ta_ema(series: pd.Series, length: int) -> pd.Series:
    n = max(1, int(length))
    return series.astype(float).ewm(span=n, adjust=False, min_periods=n).mean()


def ta_rma(series: pd.Series, length: int) -> pd.Series:
    """Wilder's Moving Average (Pine `ta.rma`, alpha = 1 / length)."""
    n = max(1, int(length))
    return series.astype(float).ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()


def ta_wma(series: pd.Series, length: int) -> pd.Series:
    n = max(1, int(length))
    weights = np.arange(1, n + 1, dtype=float)
    w_sum = float(weights.sum())
    return series.astype(float).rolling(n, min_periods=n).apply(
        lambda x: float(np.dot(x, weights) / w_sum), raw=True
    )


def ta_vwma(series: pd.Series, volume: pd.Series, length: int) -> pd.Series:
    n = max(1, int(length))
    pv = (series.astype(float) * volume.astype(float)).rolling(n, min_periods=n).sum()
    vs = volume.astype(float).rolling(n, min_periods=n).sum().replace(0.0, np.nan)
    return pv / vs


def ta_tr(df: pd.DataFrame) -> pd.Series:
    prev_c = df["close"].astype(float).shift(1)
    h = df["high"].astype(float)
    l = df["low"].astype(float)
    return pd.concat([(h - l), (h - prev_c).abs(), (l - prev_c).abs()], axis=1).max(axis=1)


def ta_atr(df: pd.DataFrame, length: int = 14) -> pd.Series:
    return ta_rma(ta_tr(df), length)


def ta_rsi(series: pd.Series, length: int = 14) -> pd.Series:
    d = series.astype(float).diff()
    up = ta_rma(d.clip(lower=0.0), length)
    dn = ta_rma((-d.clip(upper=0.0)), length)
    rs = up / dn.replace(0.0, np.nan)
    return (100.0 - 100.0 / (1.0 + rs)).where(dn != 0.0, 100.0).where(up.notna())


def ta_stdev(series: pd.Series, length: int, ddof: int = 0) -> pd.Series:
    n = max(1, int(length))
    return series.astype(float).rolling(n, min_periods=n).std(ddof=ddof)


def ta_highest(series: pd.Series, length: int) -> pd.Series:
    n = max(1, int(length))
    return series.astype(float).rolling(n, min_periods=n).max()


def ta_lowest(series: pd.Series, length: int) -> pd.Series:
    n = max(1, int(length))
    return series.astype(float).rolling(n, min_periods=n).min()


def ta_crossover(a: pd.Series, b: pd.Series | float) -> pd.Series:
    """True only on bar t where a[t-1] <= b[t-1] and a[t] > b[t] (strictly causal)."""
    b_s = b if isinstance(b, pd.Series) else pd.Series(float(b), index=a.index)
    res = (a.shift(1) <= b_s.shift(1)) & (a > b_s)
    return res.fillna(False)


def ta_crossunder(a: pd.Series, b: pd.Series | float) -> pd.Series:
    """True only on bar t where a[t-1] >= b[t-1] and a[t] < b[t] (strictly causal)."""
    b_s = b if isinstance(b, pd.Series) else pd.Series(float(b), index=a.index)
    res = (a.shift(1) >= b_s.shift(1)) & (a < b_s)
    return res.fillna(False)


def ta_barssince(cond: pd.Series) -> pd.Series:
    """Bars elapsed since last True occurrence (NaN before first True)."""
    arr = cond.fillna(False).to_numpy(dtype=bool)
    out = np.full(len(arr), np.nan, dtype=float)
    last = -1
    for i, flag in enumerate(arr):
        if flag:
            last = i
            out[i] = 0.0
        elif last >= 0:
            out[i] = float(i - last)
    return pd.Series(out, index=cond.index)


def ta_valuewhen(cond: pd.Series, source: pd.Series, occurrence: int = 0) -> pd.Series:
    """Causal Pine `ta.valuewhen(condition, source, occurrence)` (0 = most recent True)."""
    k = max(0, int(occurrence))
    c_arr = cond.fillna(False).to_numpy(dtype=bool)
    s_arr = pd.to_numeric(source, errors="coerce").to_numpy(dtype=float)
    out = np.full(len(c_arr), np.nan, dtype=float)
    history: list[float] = []
    for i in range(len(c_arr)):
        if c_arr[i]:
            history.append(float(s_arr[i]))
        if len(history) > k:
            out[i] = history[-1 - k]
    return pd.Series(out, index=source.index)


def causal_mtf_resample(
    df: pd.DataFrame,
    rule: str,
    compute_htf: Callable[[pd.DataFrame], pd.DataFrame | pd.Series],
) -> pd.DataFrame:
    """Compute higher-timeframe indicator without look-ahead: shifts HTF output by +1 closed HTF bar.

    In Pine Script, `request.security(syminfo.tickerid, tf, expr[1], lookahead=barmerge.lookahead_on)`
    or non-repainting closed-bar HTF logic only exposes a higher-timeframe bar AFTER it closes.
    Shifting the resampled right-labeled HTF output by 1 bar guarantees truncation & future-scramble
    invariance in Gate 2.
    """
    agg: dict[str, str] = {"open": "first", "high": "max", "low": "min", "close": "last"}
    if "volume" in df.columns:
        agg["volume"] = "sum"

    htf_df = df.resample(rule, closed="right", label="right").agg(agg).dropna(subset=["close"])
    if htf_df.empty:
        return pd.DataFrame(index=df.index)

    htf_res = compute_htf(htf_df)
    if isinstance(htf_res, pd.Series):
        htf_res = htf_res.to_frame(name=htf_res.name or "htf_val")

    # Shift by +1 HTF period so bar t on LTF only sees the PREVIOUS COMPLETED HTF bar.
    htf_closed = htf_res.shift(1)
    aligned = htf_closed.reindex(df.index, method="ffill")
    return aligned
