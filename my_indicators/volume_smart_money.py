"""Strictly causal Volume / Smart-Money Flow & Regime-Filtered Indicators (Items #12 & #14).

Every class inherits `Indicator`, uses row-by-row causal volume fallback (never inspects future
slices), and passes Gate 1 + Gate 2 anti-repaint checks across both Equity/Crypto (with volume)
and FX/Commodities (unit volume fallback).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from alina_indicator_harness.core import Indicator, crossover_state
from alina_indicator_harness.ensemble import VotingEnsembleIndicator
from alina_indicator_harness.pine_compat import ta_ema, ta_sma


def _causal_volume(df: pd.DataFrame) -> pd.Series:
    """Strictly causal bar-by-bar volume series (replaces missing/non-positive bars with 1.0)."""
    if "volume" not in df.columns:
        return pd.Series(1.0, index=df.index, dtype=float)
    v = pd.to_numeric(df["volume"], errors="coerce").astype(float)
    return v.where(np.isfinite(v) & (v > 0.0), 1.0)


class RollingVWAPCross(Indicator):
    """Rolling causal Volume-Weighted Average Price (VWAP) trend filter."""

    name = "rolling_vwap"
    defaults = {"n": 20}
    neighbourhood = {"n": [10, 20, 30, 50]}
    source = "ALINA Causal Rolling VWAP (TP*Vol / Vol)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = max(2, int(self.params["n"]))
        tp = (df["high"].astype(float) + df["low"].astype(float) + df["close"].astype(float)) / 3.0
        vol = _causal_volume(df)
        pv = (tp * vol).rolling(n, min_periods=n).sum()
        vs = vol.rolling(n, min_periods=n).sum().replace(0.0, np.nan)
        vwap = pv / vs
        sig = crossover_state(df["close"].astype(float), vwap)
        return pd.DataFrame({"vwap": vwap, "signal": sig}, index=df.index)


class OBVMomentum(Indicator):
    """Granville On-Balance Volume (OBV) fast/slow EMA trend."""

    name = "obv_trend"
    defaults = {"fast": 10, "slow": 30}
    neighbourhood = {"fast": [5, 10, 15], "slow": [20, 30, 50]}
    source = "Granville Causal On-Balance Volume EMA Crossover"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        fast = max(2, int(self.params["fast"]))
        slow = max(fast + 1, int(self.params["slow"]))
        c = df["close"].astype(float)
        vol = _causal_volume(df)
        dc = c.diff()
        step_v = pd.Series(
            np.where(dc > 0.0, vol, np.where(dc < 0.0, -vol, 0.0)),
            index=df.index,
            dtype=float,
        )
        obv = step_v.cumsum()
        ema_f = ta_ema(obv, fast)
        ema_s = ta_ema(obv, slow)
        sig = crossover_state(ema_f, ema_s)
        return pd.DataFrame({"obv": obv, "obv_fast": ema_f, "obv_slow": ema_s, "signal": sig}, index=df.index)


class MoneyFlowIndex(Indicator):
    """Quong & Soudack Money Flow Index (volume-weighted RSI) trend/pressure filter."""

    name = "mfi_trend"
    defaults = {"n": 14, "hi": 55.0, "lo": 45.0}
    neighbourhood = {"n": [10, 14, 21]}
    source = "Causal Money Flow Index (MFI 14)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = max(2, int(self.params["n"]))
        hi_th = float(self.params["hi"])
        lo_th = float(self.params["lo"])

        tp = (df["high"].astype(float) + df["low"].astype(float) + df["close"].astype(float)) / 3.0
        vol = _causal_volume(df)
        rmf = tp * vol
        dtp = tp.diff()

        pos_mf = rmf.where(dtp > 0.0, 0.0).rolling(n, min_periods=n).sum()
        neg_mf = rmf.where(dtp < 0.0, 0.0).rolling(n, min_periods=n).sum()

        ratio = pos_mf / neg_mf.replace(0.0, np.nan)
        mfi = 100.0 - 100.0 / (1.0 + ratio)
        # Edge case: neg_mf == 0 after warmup
        mfi = mfi.where(neg_mf > 1e-12, np.where(pos_mf > 0.0, 100.0, 50.0)).where(pos_mf.notna())

        valid = mfi.notna()
        sig = np.where(valid & (mfi >= hi_th), 1.0, np.where(valid & (mfi <= lo_th), -1.0, 0.0))
        return pd.DataFrame({"mfi": mfi, "signal": sig}, index=df.index)


class ChaikinMoneyFlow(Indicator):
    """Marc Chaikin Money Flow (buying vs selling bar close pressure * volume)."""

    name = "cmf_20"
    defaults = {"n": 20, "band": 0.05}
    neighbourhood = {"n": [14, 20, 30]}
    source = "Chaikin Money Flow (CMF 20)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = max(2, int(self.params["n"]))
        band = float(self.params["band"])
        h = df["high"].astype(float)
        l = df["low"].astype(float)
        c = df["close"].astype(float)
        vol = _causal_volume(df)

        rng = (h - l).replace(0.0, np.nan)
        mfm = (((c - l) - (h - c)) / rng).fillna(0.0)
        cmf = (mfm * vol).rolling(n, min_periods=n).sum() / vol.rolling(n, min_periods=n).sum().replace(0.0, np.nan)
        valid = cmf.notna()
        sig = np.where(valid & (cmf > band), 1.0, np.where(valid & (cmf < -band), -1.0, 0.0))
        return pd.DataFrame({"cmf": cmf, "signal": sig}, index=df.index)


class RegimeFilteredEnsemble(Indicator):
    """Top-5 Trend Ensemble gated by Kaufman Efficiency Ratio (silences sideways chop, Item #12)."""

    name = "regime_filtered_top5"
    defaults = {"er_len": 20, "er_min": 0.25, "min_agree": 0.60}
    neighbourhood = {"er_min": [0.15, 0.25, 0.35]}
    source = "ALINA Sideways-Chop Filter (Kaufman Efficiency Ratio x Top5 Consensus)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        er_len = max(5, int(self.params["er_len"]))
        er_min = float(self.params["er_min"])
        min_agree = float(self.params["min_agree"])

        c = df["close"].astype(float)
        net_move = (c - c.shift(er_len)).abs()
        path_len = c.diff().abs().rolling(er_len, min_periods=er_len).sum().replace(0.0, np.nan)
        er = (net_move / path_len).fillna(0.0)
        er = er.where(net_move.notna())

        ens = VotingEnsembleIndicator(params={
            "members": "ema_ribbon,ichimoku,causal_swing_bos,ttm_squeeze,donchian",
            "min_agree": min_agree,
            "vol_gate_pct": 0.0,
        })
        base_out = ens.compute(df)
        base_sig = pd.to_numeric(base_out["signal"], errors="coerce").fillna(0.0)
        trending = (er >= er_min).fillna(False)
        sig = np.where(trending, base_sig, 0.0)
        return pd.DataFrame({"efficiency_ratio": er, "raw_vote": base_out["vote"], "signal": sig}, index=df.index)


VOLUME_SMART_MONEY_CLASSES = (
    RollingVWAPCross,
    OBVMomentum,
    MoneyFlowIndex,
    ChaikinMoneyFlow,
    RegimeFilteredEnsemble,
)

VOLUME_SMART_MONEY_NAMES = [c.name for c in VOLUME_SMART_MONEY_CLASSES]
