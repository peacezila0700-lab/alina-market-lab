"""ALINA High-Frequency "Turbo" Causal Indicators (7 fast-firing indicators).

Designed for rapid signal turnover in short-term H1 trading vs slow trend followers,
allowing real comparison of high-frequency fee drag vs quick momentum capture.
All 7 indicators are strictly causal (zero look-ahead / zero repaint).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from alina_indicator_harness.core import Indicator, hold_last_event
from alina_indicator_harness.indicators import cci_close, wilder_rsi


class TurboEMA38(Indicator):
    name = "turbo_ema_3_8"
    defaults = {"fast": 3, "slow": 8}
    source = "Turbo EMA(3/8) Fast Cross"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        f_n = int(self.params["fast"])
        s_n = int(self.params["slow"])
        ef = df["close"].ewm(span=f_n, adjust=False).mean()
        es = df["close"].ewm(span=s_n, adjust=False).mean()
        sig = np.where(ef > es, 1.0, np.where(ef < es, -1.0, 0.0))
        sig[:s_n] = 0.0
        return pd.DataFrame({"ema_fast": ef, "ema_slow": es, "signal": sig}, index=df.index)


class TurboRSI5(Indicator):
    name = "turbo_rsi_5"
    defaults = {"n": 5, "upper": 55.0, "lower": 45.0}
    source = "Turbo Wilder RSI(5) Fast Flip"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = int(self.params["n"])
        rsi = wilder_rsi(df["close"], n)
        ev = pd.Series(
            np.where(rsi > float(self.params["upper"]), 1.0, np.where(rsi < float(self.params["lower"]), -1.0, 0.0)),
            index=df.index,
        )
        sig = hold_last_event(ev)
        sig.iloc[:n] = 0.0
        return pd.DataFrame({"rsi5": rsi, "signal": sig}, index=df.index)


class TurboBreakout3(Indicator):
    name = "turbo_breakout_3"
    defaults = {"n": 3}
    source = "Turbo 3-Bar High/Low Breakout"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = int(self.params["n"])
        prev_hi = df["high"].shift(1).rolling(n, min_periods=n).max()
        prev_lo = df["low"].shift(1).rolling(n, min_periods=n).min()
        ev = pd.Series(
            np.where(df["close"] > prev_hi, 1.0, np.where(df["close"] < prev_lo, -1.0, 0.0)),
            index=df.index,
        )
        sig = hold_last_event(ev)
        sig.iloc[:n] = 0.0
        return pd.DataFrame({"signal": sig}, index=df.index)


class TurboVWAPScalp(Indicator):
    name = "turbo_vwap_scalp"
    defaults = {"window": 4}
    source = "Turbo 4-Bar Rolling Typical-Price VWAP Cross"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        w = int(self.params["window"])
        tp = (df["high"] + df["low"] + df["close"]) / 3.0
        vol = (
            pd.to_numeric(df["volume"], errors="coerce").replace(0.0, np.nan).fillna(1.0)
            if "volume" in df.columns
            else pd.Series(1.0, index=df.index)
        )
        vwap = (tp * vol).rolling(w, min_periods=w).sum() / vol.rolling(w, min_periods=w).sum()
        sig = np.where(df["close"] > vwap, 1.0, np.where(df["close"] < vwap, -1.0, 0.0))
        sig[:w] = 0.0
        return pd.DataFrame({"vwap4": vwap, "signal": sig}, index=df.index)


class TurboBBScalp(Indicator):
    name = "turbo_bb_scalp"
    defaults = {"window": 10, "num_std": 1.2}
    source = "Turbo Tight Bollinger Band(10, 1.2) Breakout"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        w = int(self.params["window"])
        k = float(self.params["num_std"])
        mid = df["close"].rolling(w, min_periods=w).mean()
        sd = df["close"].rolling(w, min_periods=w).std()
        up = mid + k * sd
        lo = mid - k * sd
        ev = pd.Series(
            np.where(df["close"] > up, 1.0, np.where(df["close"] < lo, -1.0, 0.0)),
            index=df.index,
        )
        sig = hold_last_event(ev)
        sig.iloc[:w] = 0.0
        return pd.DataFrame({"bb_up": up, "bb_lo": lo, "signal": sig}, index=df.index)


class TurboCandleMom(Indicator):
    name = "turbo_candle_mom"
    defaults = {}
    source = "Turbo 2-Bar Consecutive Close Momentum"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        c = df["close"].to_numpy(dtype=float)
        n = len(df)
        sig = np.zeros(n, dtype=float)
        for t in range(2, n):
            if c[t] > c[t - 1] and c[t - 1] > c[t - 2]:
                sig[t] = 1.0
            elif c[t] < c[t - 1] and c[t - 1] < c[t - 2]:
                sig[t] = -1.0
        return pd.DataFrame({"signal": sig}, index=df.index)


class TurboCCI7(Indicator):
    name = "turbo_cci_7"
    defaults = {"n": 7}
    source = "Turbo CCI(7) Zero-Line Cross"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n = int(self.params["n"])
        cci = cci_close(df["close"], n)
        sig = np.where(cci > 0.0, 1.0, np.where(cci < 0.0, -1.0, 0.0))
        sig[:n] = 0.0
        return pd.DataFrame({"cci7": cci, "signal": sig}, index=df.index)


TURBO_SCALP_CLASSES = (
    TurboEMA38,
    TurboRSI5,
    TurboBreakout3,
    TurboVWAPScalp,
    TurboBBScalp,
    TurboCandleMom,
    TurboCCI7,
)

TURBO_SCALP_NAMES = [c.name for c in TURBO_SCALP_CLASSES]
