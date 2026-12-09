"""Built-in reference indicators + deliberately broken demos (used to prove the audit catches cheats).

Every class here follows the Indicator contract in core.py. To add someone else's indicator, copy
`template.py`, port the formula, and register it in REGISTRY at the bottom (or pass --module).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .core import Indicator, cross_events, crossover_state, hold_last_event


def wilder_rsi(close: pd.Series, n: int) -> pd.Series:
    d = close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    rs = up / dn.replace(0, np.nan)
    return (100 - 100 / (1 + rs)).where(dn != 0, 100.0).where(up.notna())


def cci_close(close: pd.Series, n: int) -> pd.Series:
    """CCI on PRICE_CLOSE with mean absolute deviation (matches alina_indicator_research_v1 adapter)."""
    mean = close.rolling(n).mean()
    mad = close.rolling(n).apply(lambda x: np.mean(np.abs(x - x.mean())), raw=True)
    return ((close - mean) / (0.015 * mad)).where(mad != 0, 0.0).where(mean.notna())


class SMACross(Indicator):
    name = "sma_cross"
    defaults = {"fast": 20, "slow": 100}
    neighbourhood = {"fast": [10, 15, 20, 30, 40], "slow": [50, 75, 100, 150, 200]}
    source = "textbook moving-average crossover (state, long/short)"

    def compute(self, df):
        f = df.close.rolling(int(self.params["fast"])).mean()
        s = df.close.rolling(int(self.params["slow"])).mean()
        return pd.DataFrame({"fast": f, "slow": s, "signal": crossover_state(f, s)}, index=df.index)


class RSI50(Indicator):
    name = "rsi50"
    defaults = {"n": 14}
    neighbourhood = {"n": [7, 10, 14, 21, 28]}
    source = "Wilder RSI, long above 50 / short below 50"

    def compute(self, df):
        r = wilder_rsi(df.close, int(self.params["n"]))
        sig = np.sign(r - 50).fillna(0.0)
        return pd.DataFrame({"rsi": r, "signal": sig}, index=df.index)


class CCIZeroCross(Indicator):
    name = "cci_zero"
    defaults = {"n": 14}
    neighbourhood = {"n": [10, 12, 14, 17, 20, 28]}
    source = ("EarnForex CCI Arrows 1.02 (Apache-2.0, commit 843dd19) PRICE_CLOSE adapter; arrows held "
              "as stop-and-reverse position")

    def compute(self, df):
        c = cci_close(df.close, int(self.params["n"]))
        ev = cross_events(c, 0.0)
        return pd.DataFrame({"cci": c, "arrow": ev, "signal": hold_last_event(ev)}, index=df.index)


class DonchianBreakout(Indicator):
    name = "donchian"
    defaults = {"n": 55, "exit_n": 20}
    neighbourhood = {"n": [20, 40, 55, 80, 100], "exit_n": [10, 20, 30]}
    source = "Turtle-style channel breakout (prior-bar channel, so no same-bar look-ahead)"

    def compute(self, df):
        n, m = int(self.params["n"]), int(self.params["exit_n"])
        hi = df.high.rolling(n).max().shift(1)
        lo = df.low.rolling(n).min().shift(1)
        xhi = df.high.rolling(m).max().shift(1)
        xlo = df.low.rolling(m).min().shift(1)
        pos = np.zeros(len(df))
        c = df.close.values
        for i in range(len(df)):
            p = pos[i - 1] if i else 0.0
            if np.isnan(hi.iat[i]) or np.isnan(xlo.iat[i]):
                pos[i] = 0.0
                continue
            if p == 1 and c[i] < xlo.iat[i]:
                p = 0.0
            elif p == -1 and c[i] > xhi.iat[i]:
                p = 0.0
            if c[i] > hi.iat[i]:
                p = 1.0
            elif c[i] < lo.iat[i]:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"upper": hi, "lower": lo, "signal": pos}, index=df.index)


class BollingerReversion(Indicator):
    name = "bb_revert"
    defaults = {"n": 20, "k": 2.0}
    neighbourhood = {"n": [10, 15, 20, 30, 40], "k": [1.5, 2.0, 2.5]}
    source = "Bollinger band fade: long below lower band until back to mid, short mirror"

    def compute(self, df):
        n, k = int(self.params["n"]), float(self.params["k"])
        mid = df.close.rolling(n).mean()
        sd = df.close.rolling(n).std()
        up, dn = mid + k * sd, mid - k * sd
        pos = np.zeros(len(df))
        c = df.close.values
        for i in range(len(df)):
            p = pos[i - 1] if i else 0.0
            if np.isnan(mid.iat[i]):
                pos[i] = 0.0
                continue
            if p == 1 and c[i] >= mid.iat[i]:
                p = 0.0
            elif p == -1 and c[i] <= mid.iat[i]:
                p = 0.0
            if c[i] < dn.iat[i]:
                p = 1.0
            elif c[i] > up.iat[i]:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"mid": mid, "upper": up, "lower": dn, "signal": pos}, index=df.index)


class MACDSignal(Indicator):
    name = "macd"
    defaults = {"fast": 12, "slow": 26, "sig": 9}
    neighbourhood = {"fast": [8, 12, 16], "slow": [21, 26, 34], "sig": [5, 9, 13]}
    source = "MACD line vs signal line (state)"

    def compute(self, df):
        f, s, g = (int(self.params[k]) for k in ("fast", "slow", "sig"))
        m = df.close.ewm(span=f, adjust=False, min_periods=f).mean() - \
            df.close.ewm(span=s, adjust=False, min_periods=s).mean()
        sl = m.ewm(span=g, adjust=False, min_periods=g).mean()
        return pd.DataFrame({"macd": m, "macd_signal": sl, "signal": crossover_state(m, sl)}, index=df.index)


# ------------------------------------------------------------------ deliberately broken (for audits)
class LookaheadDemo(Indicator):
    """CHEAT: peeks at tomorrow's close. Looks amazing in a naive backtest. G2 must reject it."""
    name = "demo_lookahead"
    defaults = {"n": 5}
    source = "intentional look-ahead bug (shift(-1)) - audit self-test"

    def compute(self, df):
        fut = df.close.shift(-1)
        sig = np.sign(fut - df.close).fillna(0.0)
        return pd.DataFrame({"peek": fut, "signal": sig}, index=df.index)


class RepaintZigZagDemo(Indicator):
    """CHEAT: centred fractal pivots (needs n future bars) written back onto the pivot bar,
    i.e. the classic ZigZag / 'non-lagging' repaint. G2 must reject it."""
    name = "demo_repaint_zigzag"
    defaults = {"n": 5}
    source = "intentional repaint (centred window) - audit self-test"

    def compute(self, df):
        n = int(self.params["n"])
        w = 2 * n + 1
        is_low = df.low == df.low.rolling(w, center=True, min_periods=1).min()
        is_high = df.high == df.high.rolling(w, center=True, min_periods=1).max()
        ev = pd.Series(np.where(is_low, 1.0, np.where(is_high, -1.0, 0.0)), index=df.index)
        return pd.DataFrame({"pivot": ev, "signal": hold_last_event(ev)}, index=df.index)


REGISTRY: dict[str, type[Indicator]] = {c.name: c for c in (
    SMACross, RSI50, CCIZeroCross, DonchianBreakout, BollingerReversion, MACDSignal,
    LookaheadDemo, RepaintZigZagDemo)}
BUILTIN_REAL = ["sma_cross", "rsi50", "cci_zero", "donchian", "bb_revert", "macd"]
