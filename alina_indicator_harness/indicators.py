"""Built-in 20 causal leading indicators + 2 deliberately broken demos (audit self-tests).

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


def wilder_atr(df: pd.DataFrame, n: int) -> pd.Series:
    prev_c = df.close.shift(1)
    tr = pd.concat(
        [df.high - df.low, (df.high - prev_c).abs(), (df.low - prev_c).abs()],
        axis=1,
    ).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False, min_periods=n).mean()


def wma(series: pd.Series, n: int) -> pd.Series:
    n = max(1, int(n))
    weights = np.arange(1, n + 1, dtype=float)
    w_sum = float(weights.sum())
    return series.rolling(n).apply(lambda x: float(np.dot(x, weights) / w_sum), raw=True)


def cci_close(close: pd.Series, n: int) -> pd.Series:
    """CCI on PRICE_CLOSE with mean absolute deviation (matches alina_indicator_research_v1 adapter)."""
    mean = close.rolling(n).mean()
    mad = close.rolling(n).apply(lambda x: np.mean(np.abs(x - x.mean())), raw=True)
    return ((close - mean) / (0.015 * mad)).where(mad != 0, 0.0).where(mean.notna())


# ================================================================== Trend & Breakout Indicators
class SMACross(Indicator):
    name = "sma_cross"
    defaults = {"fast": 20, "slow": 100}
    neighbourhood = {"fast": [10, 15, 20, 30, 40], "slow": [50, 75, 100, 150, 200]}
    source = "textbook moving-average crossover (state, long/short)"

    def compute(self, df):
        f = df.close.rolling(int(self.params["fast"])).mean()
        s = df.close.rolling(int(self.params["slow"])).mean()
        return pd.DataFrame({"fast": f, "slow": s, "signal": crossover_state(f, s)}, index=df.index)


class EMARibbon(Indicator):
    name = "ema_ribbon"
    defaults = {"fast": 8, "mid": 21, "slow": 55}
    neighbourhood = {"fast": [5, 8, 12], "mid": [18, 21, 28], "slow": [45, 55, 75]}
    source = "Triple EMA ribbon (8/21/55 alignment)"

    def compute(self, df):
        f_n, m_n, s_n = (int(self.params[k]) for k in ("fast", "mid", "slow"))
        ef = df.close.ewm(span=f_n, adjust=False, min_periods=f_n).mean()
        em = df.close.ewm(span=m_n, adjust=False, min_periods=m_n).mean()
        es = df.close.ewm(span=s_n, adjust=False, min_periods=s_n).mean()
        valid = ef.notna() & em.notna() & es.notna()
        bull = valid & (ef > em) & (em > es)
        bear = valid & (ef < em) & (em < es)
        sig = np.where(bull, 1.0, np.where(bear, -1.0, 0.0))
        return pd.DataFrame({"ema_fast": ef, "ema_mid": em, "ema_slow": es, "signal": sig}, index=df.index)


class HullMASlope(Indicator):
    name = "hma_slope"
    defaults = {"n": 21}
    neighbourhood = {"n": [9, 14, 21, 34, 55]}
    source = "Alan Hull Moving Average (HMA) causal rising/falling slope"

    def compute(self, df):
        n = int(self.params["n"])
        half_n = max(1, n // 2)
        sqrt_n = max(2, int(np.sqrt(n)))
        raw_h = 2.0 * wma(df.close, half_n) - wma(df.close, n)
        hma = wma(raw_h, sqrt_n)
        diff = hma - hma.shift(1)
        sig = np.sign(diff).where(diff.notna(), 0.0).fillna(0.0)
        return pd.DataFrame({"hma": hma, "signal": sig}, index=df.index)


class Supertrend(Indicator):
    name = "supertrend"
    defaults = {"n": 10, "mult": 3.0}
    neighbourhood = {"n": [7, 10, 14, 20], "mult": [2.0, 2.5, 3.0, 3.5, 4.0]}
    source = "Olivier Seban Supertrend (ATR band-locking causal state machine)"

    def compute(self, df):
        n = int(self.params["n"])
        mult = float(self.params["mult"])
        atr = wilder_atr(df, n).to_numpy(dtype=float)
        h = df.high.to_numpy(dtype=float)
        l = df.low.to_numpy(dtype=float)
        c = df.close.to_numpy(dtype=float)
        hl2 = 0.5 * (h + l)
        bu = hl2 + mult * atr
        bl = hl2 - mult * atr

        m = len(df)
        fu = np.full(m, np.nan)
        fl = np.full(m, np.nan)
        st = np.full(m, np.nan)
        sig = np.zeros(m)
        trend = 0

        for i in range(m):
            if i < n or not np.isfinite(atr[i]):
                continue
            if trend == 0:
                fu[i] = bu[i]
                fl[i] = bl[i]
                trend = 1 if c[i] >= hl2[i] else -1
                st[i] = fl[i] if trend == 1 else fu[i]
                sig[i] = float(trend)
                continue
            fu[i] = bu[i] if (bu[i] < fu[i - 1] or c[i - 1] > fu[i - 1]) else fu[i - 1]
            fl[i] = bl[i] if (bl[i] > fl[i - 1] or c[i - 1] < fl[i - 1]) else fl[i - 1]
            if trend == 1 and c[i] < fl[i]:
                trend = -1
            elif trend == -1 and c[i] > fu[i]:
                trend = 1
            st[i] = fl[i] if trend == 1 else fu[i]
            sig[i] = float(trend)

        return pd.DataFrame({"supertrend": st, "signal": sig}, index=df.index)


class IchimokuCloud(Indicator):
    name = "ichimoku"
    defaults = {"tenkan": 9, "kijun": 26, "senkou_b": 52}
    neighbourhood = {"tenkan": [7, 9, 12], "kijun": [20, 26, 34], "senkou_b": [44, 52, 65]}
    source = "Strictly causal Ichimoku Kinko Hyo (forward-shifted cloud only, no Chikou lookahead)"

    def compute(self, df):
        t_n = int(self.params["tenkan"])
        k_n = int(self.params["kijun"])
        sb_n = int(self.params["senkou_b"])
        tenkan = 0.5 * (df.high.rolling(t_n).max() + df.low.rolling(t_n).min())
        kijun = 0.5 * (df.high.rolling(k_n).max() + df.low.rolling(k_n).min())
        # Shift forward by kijun so bar t compares price to the cloud projected from <= t - kijun
        span_a = (0.5 * (tenkan + kijun)).shift(k_n)
        span_b = (0.5 * (df.high.rolling(sb_n).max() + df.low.rolling(sb_n).min())).shift(k_n)
        c_top = np.maximum(span_a, span_b)
        c_bot = np.minimum(span_a, span_b)
        valid = tenkan.notna() & kijun.notna() & span_a.notna() & span_b.notna()
        bull = valid & (df.close > c_top) & (tenkan > kijun)
        bear = valid & (df.close < c_bot) & (tenkan < kijun)
        sig = np.where(bull, 1.0, np.where(bear, -1.0, 0.0))
        return pd.DataFrame(
            {"tenkan": tenkan, "kijun": kijun, "span_a": span_a, "span_b": span_b, "signal": sig},
            index=df.index,
        )


class ParabolicSAR(Indicator):
    name = "psar"
    defaults = {"af_step": 0.02, "af_max": 0.20}
    neighbourhood = {"af_step": [0.01, 0.02, 0.03], "af_max": [0.15, 0.20, 0.30]}
    source = "Wilder Parabolic Stop and Reverse (PSAR)"

    def compute(self, df):
        step = float(self.params["af_step"])
        af_max = float(self.params["af_max"])
        h = df.high.to_numpy(dtype=float)
        l = df.low.to_numpy(dtype=float)
        c = df.close.to_numpy(dtype=float)
        m = len(df)
        psar = np.full(m, np.nan)
        sig = np.zeros(m)
        if m <= 5:
            return pd.DataFrame({"psar": psar, "signal": sig}, index=df.index)

        trend = 1 if c[5] >= c[0] else -1
        ep = float(np.max(h[:6])) if trend == 1 else float(np.min(l[:6]))
        sar = float(np.min(l[:6])) if trend == 1 else float(np.max(h[:6]))
        af = step
        psar[5] = sar
        sig[5] = float(trend)

        for i in range(6, m):
            nxt = sar + af * (ep - sar)
            if trend == 1:
                nxt = min(nxt, l[i - 1], l[i - 2])
                if l[i] < nxt:
                    trend = -1
                    sar = ep
                    ep = l[i]
                    af = step
                else:
                    sar = nxt
                    if h[i] > ep:
                        ep = h[i]
                        af = min(af_max, af + step)
            else:
                nxt = max(nxt, h[i - 1], h[i - 2])
                if h[i] > nxt:
                    trend = 1
                    sar = ep
                    ep = h[i]
                    af = step
                else:
                    sar = nxt
                    if l[i] < ep:
                        ep = l[i]
                        af = min(af_max, af + step)
            psar[i] = sar
            sig[i] = float(trend)

        return pd.DataFrame({"psar": psar, "signal": sig}, index=df.index)


class ADXDirectional(Indicator):
    name = "adx_di"
    defaults = {"n": 14, "adx_min": 20.0}
    neighbourhood = {"n": [10, 14, 21], "adx_min": [15.0, 20.0, 25.0, 30.0]}
    source = "Wilder ADX + DI+/DI- directional trend strength filter"

    def compute(self, df):
        n = int(self.params["n"])
        adx_min = float(self.params["adx_min"])
        up_m = df.high.diff()
        dn_m = -df.low.diff()
        plus_dm = pd.Series(np.where((up_m > dn_m) & (up_m > 0), up_m, 0.0), index=df.index)
        minus_dm = pd.Series(np.where((dn_m > up_m) & (dn_m > 0), dn_m, 0.0), index=df.index)
        atr = wilder_atr(df, n).replace(0, np.nan)
        plus_di = 100.0 * plus_dm.ewm(alpha=1 / n, adjust=False, min_periods=n).mean() / atr
        minus_di = 100.0 * minus_dm.ewm(alpha=1 / n, adjust=False, min_periods=n).mean() / atr
        di_sum = (plus_di + minus_di).replace(0, np.nan)
        dx = 100.0 * (plus_di - minus_di).abs() / di_sum
        adx = dx.ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
        valid = adx.notna() & plus_di.notna() & minus_di.notna()
        bull = valid & (adx >= adx_min) & (plus_di > minus_di)
        bear = valid & (adx >= adx_min) & (minus_di > plus_di)
        sig = np.where(bull, 1.0, np.where(bear, -1.0, 0.0))
        return pd.DataFrame({"adx": adx, "plus_di": plus_di, "minus_di": minus_di, "signal": sig}, index=df.index)


class ChandelierExit(Indicator):
    name = "chandelier"
    defaults = {"n": 22, "mult": 3.0}
    neighbourhood = {"n": [14, 22, 30], "mult": [2.0, 3.0, 4.0]}
    source = "Chuck LeBeau Chandelier Exit (ratcheting ATR trailing stop)"

    def compute(self, df):
        n = int(self.params["n"])
        mult = float(self.params["mult"])
        atr = wilder_atr(df, n)
        raw_l = (df.high.rolling(n).max() - mult * atr).to_numpy(dtype=float)
        raw_s = (df.low.rolling(n).min() + mult * atr).to_numpy(dtype=float)
        c = df.close.to_numpy(dtype=float)
        m = len(df)
        ls = np.full(m, np.nan)
        ss = np.full(m, np.nan)
        sig = np.zeros(m)
        trend = 0

        for i in range(m):
            if not np.isfinite(raw_l[i]) or not np.isfinite(raw_s[i]):
                continue
            if trend == 0:
                ls[i] = raw_l[i]
                ss[i] = raw_s[i]
                trend = 1 if c[i] >= 0.5 * (raw_l[i] + raw_s[i]) else -1
                sig[i] = float(trend)
                continue
            ls[i] = max(raw_l[i], ls[i - 1]) if c[i - 1] > ls[i - 1] else raw_l[i]
            ss[i] = min(raw_s[i], ss[i - 1]) if c[i - 1] < ss[i - 1] else raw_s[i]
            if trend == 1 and c[i] < ls[i - 1]:
                trend = -1
            elif trend == -1 and c[i] > ss[i - 1]:
                trend = 1
            sig[i] = float(trend)

        return pd.DataFrame({"long_stop": ls, "short_stop": ss, "signal": sig}, index=df.index)


class DonchianBreakout(Indicator):
    name = "donchian"
    defaults = {"n": 55, "exit_n": 20}
    neighbourhood = {"n": [20, 40, 55, 80, 100], "exit_n": [10, 20, 30]}
    source = "Turtle-style channel breakout (prior-bar channel, so no same-bar look-ahead)"

    def compute(self, df):
        n, m = int(self.params["n"]), int(self.params["exit_n"])
        hi_s = df.high.rolling(n).max().shift(1)
        lo_s = df.low.rolling(n).min().shift(1)
        xhi_s = df.high.rolling(m).max().shift(1)
        xlo_s = df.low.rolling(m).min().shift(1)
        hi = hi_s.to_numpy(dtype=float)
        lo = lo_s.to_numpy(dtype=float)
        xhi = xhi_s.to_numpy(dtype=float)
        xlo = xlo_s.to_numpy(dtype=float)
        pos = np.zeros(len(df))
        c = df.close.to_numpy(dtype=float)
        for i in range(len(df)):
            p = pos[i - 1] if i else 0.0
            if np.isnan(hi[i]) or np.isnan(xlo[i]):
                pos[i] = 0.0
                continue
            if p == 1 and c[i] < xlo[i]:
                p = 0.0
            elif p == -1 and c[i] > xhi[i]:
                p = 0.0
            if c[i] > hi[i]:
                p = 1.0
            elif c[i] < lo[i]:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"upper": hi_s, "lower": lo_s, "signal": pos}, index=df.index)


# ================================================================== Momentum, Oscillators & Reversion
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


class RSI50(Indicator):
    name = "rsi50"
    defaults = {"n": 14}
    neighbourhood = {"n": [7, 10, 14, 21, 28]}
    source = "Wilder RSI, long above 50 / short below 50"

    def compute(self, df):
        r = wilder_rsi(df.close, int(self.params["n"]))
        sig = np.sign(r - 50).fillna(0.0)
        return pd.DataFrame({"rsi": r, "signal": sig}, index=df.index)


class RSIExtremeReversal(Indicator):
    name = "rsi_revert"
    defaults = {"n": 14, "low_th": 30.0, "high_th": 70.0, "exit_mid": 50.0}
    neighbourhood = {"n": [7, 10, 14, 21], "low_th": [25.0, 30.0, 35.0], "high_th": [65.0, 70.0, 75.0]}
    source = "Wilder RSI 30/70 mean-reversion (hold until 50)"

    def compute(self, df):
        n = int(self.params["n"])
        low_th = float(self.params["low_th"])
        high_th = float(self.params["high_th"])
        exit_mid = float(self.params["exit_mid"])
        r = wilder_rsi(df.close, n).to_numpy(dtype=float)
        pos = np.zeros(len(df))
        p = 0.0
        for i in range(len(df)):
            if not np.isfinite(r[i]):
                pos[i] = 0.0
                continue
            if p == 1.0 and r[i] >= exit_mid:
                p = 0.0
            elif p == -1.0 and r[i] <= exit_mid:
                p = 0.0
            if r[i] < low_th:
                p = 1.0
            elif r[i] > high_th:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"rsi": r, "signal": pos}, index=df.index)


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


class BollingerReversion(Indicator):
    name = "bb_revert"
    defaults = {"n": 20, "k": 2.0}
    neighbourhood = {"n": [10, 15, 20, 30, 40], "k": [1.5, 2.0, 2.5]}
    source = "Bollinger band fade: long below lower band until back to mid, short mirror"

    def compute(self, df):
        n, k = int(self.params["n"]), float(self.params["k"])
        mid_s = df.close.rolling(n).mean()
        sd_s = df.close.rolling(n).std()
        up_s, dn_s = mid_s + k * sd_s, mid_s - k * sd_s
        mid = mid_s.to_numpy(dtype=float)
        up = up_s.to_numpy(dtype=float)
        dn = dn_s.to_numpy(dtype=float)
        pos = np.zeros(len(df))
        c = df.close.to_numpy(dtype=float)
        for i in range(len(df)):
            p = pos[i - 1] if i else 0.0
            if np.isnan(mid[i]):
                pos[i] = 0.0
                continue
            if p == 1 and c[i] >= mid[i]:
                p = 0.0
            elif p == -1 and c[i] <= mid[i]:
                p = 0.0
            if c[i] < dn[i]:
                p = 1.0
            elif c[i] > up[i]:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"mid": mid_s, "upper": up_s, "lower": dn_s, "signal": pos}, index=df.index)


class StochasticOscillator(Indicator):
    name = "stoch_cross"
    defaults = {"k": 14, "d": 3, "oversold": 20.0, "overbought": 80.0}
    neighbourhood = {"k": [9, 14, 21], "oversold": [15.0, 20.0, 25.0], "overbought": [75.0, 80.0, 85.0]}
    source = "George Lane Stochastic %K/%D crossover in 20/80 extreme zones (exit at 50)"

    def compute(self, df):
        k_n = int(self.params["k"])
        d_n = int(self.params["d"])
        os_th = float(self.params["oversold"])
        ob_th = float(self.params["overbought"])
        lo = df.low.rolling(k_n).min()
        hi = df.high.rolling(k_n).max()
        rng = (hi - lo).replace(0, np.nan)
        pct_k = (100.0 * (df.close - lo) / rng).fillna(50.0).where(hi.notna())
        pct_d = pct_k.rolling(d_n).mean()

        kv = pct_k.to_numpy(dtype=float)
        dv = pct_d.to_numpy(dtype=float)
        pos = np.zeros(len(df))
        p = 0.0
        for i in range(1, len(df)):
            if not (np.isfinite(kv[i]) and np.isfinite(dv[i]) and np.isfinite(kv[i - 1]) and np.isfinite(dv[i - 1])):
                pos[i] = 0.0
                continue
            if p == 1.0 and dv[i] >= 50.0:
                p = 0.0
            elif p == -1.0 and dv[i] <= 50.0:
                p = 0.0
            if kv[i - 1] <= dv[i - 1] and kv[i] > dv[i] and dv[i] <= os_th + 10.0:
                p = 1.0
            elif kv[i - 1] >= dv[i - 1] and kv[i] < dv[i] and dv[i] >= ob_th - 10.0:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"pct_k": pct_k, "pct_d": pct_d, "signal": pos}, index=df.index)


class WilliamsR(Indicator):
    name = "williams_r"
    defaults = {"n": 14, "low_th": -80.0, "high_th": -20.0}
    neighbourhood = {"n": [7, 14, 21, 28], "low_th": [-85.0, -80.0, -75.0]}
    source = "Larry Williams %R threshold reversal (-80/+20 cross)"

    def compute(self, df):
        n = int(self.params["n"])
        low_th = float(self.params["low_th"])
        high_th = float(self.params["high_th"])
        hi = df.high.rolling(n).max()
        lo = df.low.rolling(n).min()
        rng = (hi - lo).replace(0, np.nan)
        wr = (-100.0 * (hi - df.close) / rng).where(hi.notna())
        prev = wr.shift(1)
        up = (prev <= low_th) & (wr > low_th)
        dn = (prev >= high_th) & (wr < high_th)
        ev = pd.Series(np.where(up, 1.0, np.where(dn, -1.0, 0.0)), index=df.index)
        return pd.DataFrame({"williams_r": wr, "signal": hold_last_event(ev)}, index=df.index)


class TTMSqueeze(Indicator):
    name = "ttm_squeeze"
    defaults = {"n": 20, "bb_mult": 2.0, "kc_mult": 1.5}
    neighbourhood = {"n": [14, 20, 28], "kc_mult": [1.25, 1.5, 2.0]}
    source = "John Carter TTM Squeeze (Bollinger inside Keltner squeeze release + momentum)"

    def compute(self, df):
        n = int(self.params["n"])
        bb_m = float(self.params["bb_mult"])
        kc_m = float(self.params["kc_mult"])
        mid = df.close.rolling(n).mean()
        sd = df.close.rolling(n).std()
        bb_up, bb_dn = mid + bb_m * sd, mid - bb_m * sd
        atr = wilder_atr(df, n)
        kc_up, kc_dn = mid + kc_m * atr, mid - kc_m * atr
        sqz_on = ((bb_up < kc_up) & (bb_dn > kc_dn)).fillna(False)
        donch_mid = 0.5 * (df.high.rolling(n).max() + df.low.rolling(n).min())
        mom = (df.close - 0.5 * (donch_mid + mid)).rolling(3).mean()

        sqz_recent = sqz_on.shift(1).rolling(5, min_periods=1).max().fillna(0.0) > 0
        sqz_fire = (sqz_recent & (~sqz_on)).to_numpy(dtype=bool)
        mom_v = mom.to_numpy(dtype=float)

        pos = np.zeros(len(df))
        p = 0.0
        for i in range(len(df)):
            if not np.isfinite(mom_v[i]):
                pos[i] = 0.0
                continue
            if p == 1.0 and mom_v[i] <= 0.0:
                p = 0.0
            elif p == -1.0 and mom_v[i] >= 0.0:
                p = 0.0
            if sqz_fire[i] and mom_v[i] > 0.0:
                p = 1.0
            elif sqz_fire[i] and mom_v[i] < 0.0:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"momentum": mom, "squeeze_on": sqz_on.astype(float), "signal": pos}, index=df.index)


# ================================================================== Price Action & Causal Structure
class HeikinAshiTrend(Indicator):
    name = "heikin_ashi"
    defaults = {"confirm": 2}
    neighbourhood = {"confirm": [1, 2, 3, 4]}
    source = "Heikin-Ashi candle color flip (signal from HA, execution on real open[t+1])"

    def compute(self, df):
        conf = max(1, int(self.params["confirm"]))
        o = df.open.to_numpy(dtype=float)
        h = df.high.to_numpy(dtype=float)
        l = df.low.to_numpy(dtype=float)
        c = df.close.to_numpy(dtype=float)
        m = len(df)
        ha_c = 0.25 * (o + h + l + c)
        ha_o = np.zeros(m)
        ha_o[0] = 0.5 * (o[0] + c[0])
        for i in range(1, m):
            ha_o[i] = 0.5 * (ha_o[i - 1] + ha_c[i - 1])

        pos = np.zeros(m)
        bull_run = 0
        bear_run = 0
        p = 0.0
        for i in range(m):
            if ha_c[i] > ha_o[i]:
                bull_run += 1
                bear_run = 0
            elif ha_c[i] < ha_o[i]:
                bear_run += 1
                bull_run = 0
            if bull_run >= conf:
                p = 1.0
            elif bear_run >= conf:
                p = -1.0
            pos[i] = p
        return pd.DataFrame({"ha_open": ha_o, "ha_close": ha_c, "signal": pos}, index=df.index)


class CausalRSIDivergence(Indicator):
    name = "causal_rsi_div"
    defaults = {"rsi_n": 14, "pivot_lr": 3, "hold_bars": 10}
    neighbourhood = {"pivot_lr": [2, 3, 5], "hold_bars": [5, 10, 15, 20]}
    source = "Zero-repaint RSI Divergence (confirmed right-side pivot only at bar t = pivot + lr)"

    def compute(self, df):
        rsi_n = int(self.params["rsi_n"])
        lr = max(1, int(self.params["pivot_lr"]))
        hold = max(1, int(self.params["hold_bars"]))
        r = wilder_rsi(df.close, rsi_n).to_numpy(dtype=float)
        h = df.high.to_numpy(dtype=float)
        l = df.low.to_numpy(dtype=float)
        m = len(df)

        pos = np.zeros(m)
        div_ev = np.zeros(m)
        prev_lo_p: int | None = None
        prev_hi_p: int | None = None
        cur_sig = 0.0
        rem = 0

        for t in range(2 * lr, m):
            p = t - lr
            bull_div = False
            bear_div = False
            if np.isfinite(r[p]):
                if l[p] <= np.min(l[p - lr : t + 1]):
                    if prev_lo_p is not None and (p - prev_lo_p) <= 60:
                        if l[p] < l[prev_lo_p] and r[p] > r[prev_lo_p]:
                            bull_div = True
                    prev_lo_p = p
                if h[p] >= np.max(h[p - lr : t + 1]):
                    if prev_hi_p is not None and (p - prev_hi_p) <= 60:
                        if h[p] > h[prev_hi_p] and r[p] < r[prev_hi_p]:
                            bear_div = True
                    prev_hi_p = p

            if bull_div and not bear_div:
                cur_sig = 1.0
                rem = hold
                div_ev[t] = 1.0
            elif bear_div and not bull_div:
                cur_sig = -1.0
                rem = hold
                div_ev[t] = -1.0

            if rem > 0:
                pos[t] = cur_sig
                rem -= 1
            else:
                pos[t] = 0.0
                cur_sig = 0.0

        return pd.DataFrame({"rsi": r, "div_event": div_ev, "signal": pos}, index=df.index)


class CausalSwingBOS(Indicator):
    name = "causal_swing_bos"
    defaults = {"pivot_lr": 5}
    neighbourhood = {"pivot_lr": [3, 5, 8, 10]}
    source = "Zero-repaint Break of Structure (BOS on confirmed swing high/low)"

    def compute(self, df):
        lr = max(1, int(self.params["pivot_lr"]))
        h = df.high.to_numpy(dtype=float)
        l = df.low.to_numpy(dtype=float)
        c = df.close.to_numpy(dtype=float)
        m = len(df)
        last_hi = np.full(m, np.nan)
        last_lo = np.full(m, np.nan)
        pos = np.zeros(m)
        hi_lvl: float | None = None
        lo_lvl: float | None = None
        p_state = 0.0

        for t in range(2 * lr, m):
            p = t - lr
            if h[p] >= np.max(h[p - lr : t + 1]):
                hi_lvl = h[p]
            if l[p] <= np.min(l[p - lr : t + 1]):
                lo_lvl = l[p]
            if hi_lvl is not None:
                last_hi[t] = hi_lvl
            if lo_lvl is not None:
                last_lo[t] = lo_lvl
            if hi_lvl is not None and c[t] > hi_lvl:
                p_state = 1.0
            elif lo_lvl is not None and c[t] < lo_lvl:
                p_state = -1.0
            pos[t] = p_state

        return pd.DataFrame({"swing_hi": last_hi, "swing_lo": last_lo, "signal": pos}, index=df.index)


# ================================================================== Deliberately Broken (for audits)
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


_REAL_CLASSES = (
    SMACross,
    EMARibbon,
    HullMASlope,
    Supertrend,
    IchimokuCloud,
    ParabolicSAR,
    ADXDirectional,
    ChandelierExit,
    DonchianBreakout,
    MACDSignal,
    RSI50,
    RSIExtremeReversal,
    CCIZeroCross,
    BollingerReversion,
    StochasticOscillator,
    WilliamsR,
    TTMSqueeze,
    HeikinAshiTrend,
    CausalRSIDivergence,
    CausalSwingBOS,
)

REGISTRY: dict[str, type[Indicator]] = {
    c.name: c for c in (*_REAL_CLASSES, LookaheadDemo, RepaintZigZagDemo)
}
BUILTIN_REAL = [c.name for c in _REAL_CLASSES]
