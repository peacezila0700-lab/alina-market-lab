"""ALINA Advanced Quant & SMC Causal Indicators (10 additional strictly causal indicators).

Expands the indicator arena from 33 -> 43 indicators:
  - smc_fvg (Fair Value Gap)
  - smc_order_block (Impulse Order Block Retest)
  - liquidity_sweep (Stop-Hunt Swing Sweep Reversal)
  - choppiness_trend (Choppiness Index Filtered Trend)
  - hurst_adaptive (Hurst Exponent Regime Switcher)
  - kalman_trend (1D Kalman Filter Slope)
  - ehlers_supersmoother (2-Pole Ehlers SuperSmoother)
  - keltner_breakout (Keltner Channel Breakout)
  - anchored_vwap_weekly (Weekly Anchored VWAP Cross)
  - macd_divergence (Causal MACD Divergence)

All indicators strictly use causal operations (no future look-ahead / no centered windows).
"""
from __future__ import annotations

import math
import numpy as np
import pandas as pd

from alina_indicator_harness.core import Indicator
from alina_indicator_harness.indicators import hold_last_event, wilder_atr


class SMCFairValueGap(Indicator):
    name = "smc_fvg"
    defaults = {"hold_bars": 8}
    source = "SMC Fair Value Gap (causal 3-bar imbalance)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        h = df["high"].to_numpy(dtype=float)
        l = df["low"].to_numpy(dtype=float)
        c = df["close"].to_numpy(dtype=float)
        n = len(df)
        sig = np.zeros(n, dtype=float)
        hold = int(self.params["hold_bars"])
        last_dir = 0.0
        age = 999
        for t in range(2, n):
            bull_fvg = l[t] > h[t - 2] and c[t] > c[t - 1]
            bear_fvg = h[t] < l[t - 2] and c[t] < c[t - 1]
            if bull_fvg:
                last_dir = 1.0
                age = 0
            elif bear_fvg:
                last_dir = -1.0
                age = 0
            else:
                age += 1
            sig[t] = last_dir if age <= hold else 0.0
        return pd.DataFrame({"signal": sig}, index=df.index)


class SMCOrderBlock(Indicator):
    name = "smc_order_block"
    defaults = {"atr_mult": 1.6, "lookback": 14}
    source = "SMC Impulse Order Block (causal)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        atr = wilder_atr(df, int(self.params["lookback"])).to_numpy(dtype=float)
        o = df["open"].to_numpy(dtype=float)
        c = df["close"].to_numpy(dtype=float)
        h = df["high"].to_numpy(dtype=float)
        l = df["low"].to_numpy(dtype=float)
        mult = float(self.params["atr_mult"])
        n = len(df)
        sig = np.zeros(n, dtype=float)
        bull_ob_hi = np.nan
        bull_ob_lo = np.nan
        bear_ob_hi = np.nan
        bear_ob_lo = np.nan
        pos = 0.0
        for t in range(2, n):
            a = atr[t] if np.isfinite(atr[t]) and atr[t] > 0 else 1e-9
            # Bullish impulse after down candle
            if (c[t] - o[t]) > mult * a and c[t - 1] < o[t - 1]:
                bull_ob_hi, bull_ob_lo = h[t - 1], l[t - 1]
                pos = 1.0
            elif (o[t] - c[t]) > mult * a and c[t - 1] > o[t - 1]:
                bear_ob_hi, bear_ob_lo = h[t - 1], l[t - 1]
                pos = -1.0
            else:
                if np.isfinite(bull_ob_lo) and l[t] <= bull_ob_hi and c[t] >= bull_ob_lo:
                    pos = 1.0
                elif np.isfinite(bear_ob_hi) and h[t] >= bear_ob_lo and c[t] <= bear_ob_hi:
                    pos = -1.0
            sig[t] = pos
        return pd.DataFrame({"signal": sig}, index=df.index)


class LiquiditySweep(Indicator):
    name = "liquidity_sweep"
    defaults = {"lookback": 15, "hold_bars": 6}
    source = "Causal Liquidity Sweep / Stop-Hunt Reversal"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        lb = int(self.params["lookback"])
        hold = int(self.params["hold_bars"])
        prev_hi = df["high"].shift(1).rolling(lb, min_periods=lb).max().to_numpy(dtype=float)
        prev_lo = df["low"].shift(1).rolling(lb, min_periods=lb).min().to_numpy(dtype=float)
        h = df["high"].to_numpy(dtype=float)
        l = df["low"].to_numpy(dtype=float)
        c = df["close"].to_numpy(dtype=float)
        n = len(df)
        sig = np.zeros(n, dtype=float)
        cur = 0.0
        age = 999
        for t in range(lb, n):
            sweep_low = np.isfinite(prev_lo[t]) and l[t] < prev_lo[t] and c[t] > prev_lo[t]
            sweep_high = np.isfinite(prev_hi[t]) and h[t] > prev_hi[t] and c[t] < prev_hi[t]
            if sweep_low:
                cur = 1.0
                age = 0
            elif sweep_high:
                cur = -1.0
                age = 0
            else:
                age += 1
            sig[t] = cur if age <= hold else 0.0
        return pd.DataFrame({"signal": sig}, index=df.index)


class ChoppinessTrend(Indicator):
    name = "choppiness_trend"
    defaults = {"n": 14, "chop_max": 52.0, "ema_fast": 12, "ema_slow": 34}
    source = "Choppiness Index Filtered EMA Trend"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = int(self.params["n"])
        chop_max = float(self.params["chop_max"])
        tr = wilder_atr(df, 1)
        tr_sum = tr.rolling(n, min_periods=n).sum()
        hi_n = df["high"].rolling(n, min_periods=n).max()
        lo_n = df["low"].rolling(n, min_periods=n).min()
        rng = (hi_n - lo_n).replace(0.0, np.nan)
        chop = 100.0 * np.log10((tr_sum / rng).clip(lower=1e-6)) / math.log10(n)
        ef = df["close"].ewm(span=int(self.params["ema_fast"]), adjust=False).mean()
        es = df["close"].ewm(span=int(self.params["ema_slow"]), adjust=False).mean()
        raw = np.where(ef > es, 1.0, -1.0)
        sig = np.where(chop < chop_max, raw, 0.0)
        return pd.DataFrame({"chop": chop, "signal": sig}, index=df.index)


class HurstAdaptive(Indicator):
    name = "hurst_adaptive"
    defaults = {"win": 40, "trend_th": 0.54, "mr_th": 0.46}
    source = "Rolling Hurst Exponent Adaptive Regime Strategy"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        win = int(self.params["win"])
        c = df["close"].to_numpy(dtype=float)
        log_c = np.log(np.maximum(c, 1e-9))
        n = len(df)
        hurst = np.full(n, 0.5, dtype=float)
        for t in range(win, n):
            seg = log_c[t - win : t + 1]
            v1 = np.var(np.diff(seg))
            v4 = np.var(seg[4:] - seg[:-4])
            if v1 > 1e-12 and v4 > 1e-12:
                hurst[t] = max(0.1, min(0.9, 0.5 * math.log(v4 / (4.0 * v1)) / math.log(4.0) + 0.5))
        sma20 = df["close"].rolling(20, min_periods=20).mean().to_numpy(dtype=float)
        std20 = df["close"].rolling(20, min_periods=20).std().to_numpy(dtype=float)
        sig = np.zeros(n, dtype=float)
        t_th = float(self.params["trend_th"])
        m_th = float(self.params["mr_th"])
        for t in range(win, n):
            if not np.isfinite(sma20[t]) or not np.isfinite(std20[t]) or std20[t] <= 0:
                continue
            z = (c[t] - sma20[t]) / std20[t]
            if hurst[t] >= t_th:
                sig[t] = 1.0 if c[t] > sma20[t] else -1.0
            elif hurst[t] <= m_th:
                sig[t] = -1.0 if z > 1.2 else (1.0 if z < -1.2 else 0.0)
        return pd.DataFrame({"hurst": hurst, "signal": sig}, index=df.index)


class KalmanTrend(Indicator):
    name = "kalman_trend"
    defaults = {"q": 0.01, "r": 0.25}
    source = "1D Causal Kalman Filter Trend Slope"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        c = df["close"].to_numpy(dtype=float)
        q = float(self.params["q"])
        r = float(self.params["r"])
        n = len(df)
        kf = np.zeros(n, dtype=float)
        sig = np.zeros(n, dtype=float)
        x = c[0] if n else 0.0
        p = 1.0
        for t in range(n):
            p = p + q
            k = p / (p + r)
            x = x + k * (c[t] - x)
            p = (1.0 - k) * p
            kf[t] = x
            if t >= 3:
                sig[t] = 1.0 if kf[t] > kf[t - 1] and c[t] > kf[t] else (-1.0 if kf[t] < kf[t - 1] and c[t] < kf[t] else 0.0)
        return pd.DataFrame({"kalman": kf, "signal": sig}, index=df.index)


class EhlersSuperSmoother(Indicator):
    name = "ehlers_supersmoother"
    defaults = {"fast": 10, "slow": 28}
    source = "John Ehlers 2-Pole SuperSmoother Cross"

    @staticmethod
    def _ss(arr: np.ndarray, period: int) -> np.ndarray:
        n = len(arr)
        out = arr.copy()
        a1 = math.exp(-1.414 * math.pi / max(2, period))
        b1 = 2.0 * a1 * math.cos(1.414 * math.pi / max(2, period))
        c2 = b1
        c3 = -a1 * a1
        c1 = 1.0 - c2 - c3
        for t in range(2, n):
            out[t] = c1 * (arr[t] + arr[t - 1]) * 0.5 + c2 * out[t - 1] + c3 * out[t - 2]
        return out

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        c = df["close"].to_numpy(dtype=float)
        sf = self._ss(c, int(self.params["fast"]))
        ss = self._ss(c, int(self.params["slow"]))
        sig = np.where(sf > ss, 1.0, -1.0)
        sig[: int(self.params["slow"])] = 0.0
        return pd.DataFrame({"ss_fast": sf, "ss_slow": ss, "signal": sig}, index=df.index)


class KeltnerBreakout(Indicator):
    name = "keltner_breakout"
    defaults = {"ema_n": 20, "atr_n": 14, "mult": 1.8}
    source = "Keltner Channel ATR Breakout"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        ema = df["close"].ewm(span=int(self.params["ema_n"]), adjust=False).mean()
        atr = wilder_atr(df, int(self.params["atr_n"]))
        m = float(self.params["mult"])
        ev = pd.Series(
            np.where(df["close"] > ema + m * atr, 1.0, np.where(df["close"] < ema - m * atr, -1.0, 0.0)),
            index=df.index,
        )
        return pd.DataFrame({"signal": hold_last_event(ev)}, index=df.index)


class AnchoredVWAPWeekly(Indicator):
    name = "anchored_vwap_weekly"
    defaults = {"window": 5}
    source = "Rolling Weekly Anchored VWAP Cross"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        w = int(self.params["window"])
        tp = (df["high"] + df["low"] + df["close"]) / 3.0
        vol = (
            pd.to_numeric(df["volume"], errors="coerce").replace(0.0, np.nan).fillna(1.0)
            if "volume" in df.columns
            else pd.Series(1.0, index=df.index)
        )
        avwap = (tp * vol).rolling(w, min_periods=w).sum() / vol.rolling(w, min_periods=w).sum()
        sig = np.where(df["close"] > avwap, 1.0, np.where(df["close"] < avwap, -1.0, 0.0))
        sig[:w] = 0.0
        return pd.DataFrame({"avwap": avwap, "signal": sig}, index=df.index)


class CausalMACDDivergence(Indicator):
    name = "macd_divergence"
    defaults = {"lookback": 14, "hold_bars": 8}
    source = "Causal MACD Histogram Divergence"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        c = df["close"]
        macd = c.ewm(span=12, adjust=False).mean() - c.ewm(span=26, adjust=False).mean()
        hist = macd - macd.ewm(span=9, adjust=False).mean()
        lb = int(self.params["lookback"])
        hold = int(self.params["hold_bars"])
        c_arr = c.to_numpy(dtype=float)
        h_arr = hist.to_numpy(dtype=float)
        n = len(df)
        sig = np.zeros(n, dtype=float)
        cur = 0.0
        age = 999
        for t in range(max(30, lb), n):
            prev_c_min = np.min(c_arr[t - lb : t])
            prev_h_min = np.min(h_arr[t - lb : t])
            prev_c_max = np.max(c_arr[t - lb : t])
            prev_h_max = np.max(h_arr[t - lb : t])
            bull_div = c_arr[t] <= prev_c_min and h_arr[t] > prev_h_min and h_arr[t] > h_arr[t - 1]
            bear_div = c_arr[t] >= prev_c_max and h_arr[t] < prev_h_max and h_arr[t] < h_arr[t - 1]
            if bull_div:
                cur = 1.0
                age = 0
            elif bear_div:
                cur = -1.0
                age = 0
            else:
                age += 1
            sig[t] = cur if age <= hold else 0.0
        return pd.DataFrame({"macd_hist": h_arr, "signal": sig}, index=df.index)


ADVANCED_QUANT_CLASSES = (
    SMCFairValueGap,
    SMCOrderBlock,
    LiquiditySweep,
    ChoppinessTrend,
    HurstAdaptive,
    KalmanTrend,
    EhlersSuperSmoother,
    KeltnerBreakout,
    AnchoredVWAPWeekly,
    CausalMACDDivergence,
)

ADVANCED_QUANT_NAMES = [c.name for c in ADVANCED_QUANT_CLASSES]
