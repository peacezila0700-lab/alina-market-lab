"""Eight famous free/open-source TradingView indicators ported strictly causally (zero repaint).

Every indicator implements `alina_indicator_harness.core.Indicator`, uses real OHLC bars only
(never Heikin Ashi fill illusions, never centered windows, never negative offsets like `offset=-2`),
and is ready for 6-gate falsification via `scripts/benchmark_famous_tv.py` or `scripts/import_indicator_check.py`.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from alina_indicator_harness.core import Indicator, crossover_state
from alina_indicator_harness.pine_compat import (
    ta_atr,
    ta_ema,
    ta_highest,
    ta_rsi,
    ta_sma,
    ta_stdev,
)


def _fast_cci_close(close: pd.Series, length: int) -> pd.Series:
    """Fast strictly causal Commodity Channel Index on close (numpy sliding windows)."""
    n = max(1, int(length))
    c = close.to_numpy(dtype=float)
    out = np.full(len(c), np.nan, dtype=float)
    if len(c) >= n:
        win = np.lib.stride_tricks.sliding_window_view(c, n)
        means = win.mean(axis=1)
        mads = np.abs(win - means[:, None]).mean(axis=1)
        vals = np.where(mads > 1e-12, (win[:, -1] - means) / (0.015 * mads), 0.0)
        out[n - 1 :] = vals
    return pd.Series(out, index=close.index)


class UTBotAlerts(Indicator):
    """QuantNomad UT Bot Alerts (ATR trailing stop flip on real OHLC close; NO Heikin Ashi)."""

    name = "ut_bot_alerts"
    defaults = {"key_value": 2.0, "atr_len": 10}
    neighbourhood = {
        "key_value": [1.0, 1.5, 2.0, 3.0],
        "atr_len": [7, 10, 14, 21],
    }
    source = "QuantNomad UT Bot Alerts — Open-Source TradingView Pine (real OHLC causal port)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        key_val = float(self.params["key_value"])
        atr_len = max(1, int(self.params["atr_len"]))
        m = len(df)
        stop = np.full(m, np.nan, dtype=float)
        sig = np.zeros(m, dtype=float)
        if m == 0:
            return pd.DataFrame({"atr_stop": stop, "signal": sig}, index=df.index)

        c = df["close"].to_numpy(dtype=float)
        nloss = key_val * ta_atr(df, atr_len).to_numpy(dtype=float)

        prev_stop = np.nan
        pos = 0.0
        for t in range(m):
            nl = nloss[t]
            if not np.isfinite(nl):
                continue
            src = c[t]
            if not np.isfinite(prev_stop):
                prev_src = c[t - 1] if t > 0 else src
                cur_stop = src - nl if src >= prev_src else src + nl
                pos = 1.0 if src > cur_stop else (-1.0 if src < cur_stop else 0.0)
            else:
                prev_src = c[t - 1]
                if src > prev_stop and prev_src > prev_stop:
                    cur_stop = max(prev_stop, src - nl)
                elif src < prev_stop and prev_src < prev_stop:
                    cur_stop = min(prev_stop, src + nl)
                elif src > prev_stop:
                    cur_stop = src - nl
                else:
                    cur_stop = src + nl

                crossed_up = (prev_src <= prev_stop) and (src > cur_stop)
                crossed_dn = (prev_src >= prev_stop) and (src < cur_stop)
                if crossed_up or src > cur_stop:
                    pos = 1.0
                elif crossed_dn or src < cur_stop:
                    pos = -1.0

            stop[t] = cur_stop
            sig[t] = pos
            prev_stop = cur_stop

        return pd.DataFrame({"atr_stop": stop, "signal": sig}, index=df.index)


class WaveTrendLazyBear(Indicator):
    """LazyBear WaveTrend Oscillator (open-source core behind Market/VuManChu Cipher B, zero offset=-2)."""

    name = "wavetrend_lazybear"
    defaults = {"n1": 10, "n2": 21, "sig_len": 4}
    neighbourhood = {
        "n1": [8, 10, 14],
        "n2": [15, 21, 30],
        "sig_len": [3, 4, 6],
    }
    source = "LazyBear WaveTrend Oscillator — Open-Source Pine (causal, no offset=-2 divergence)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        n1 = max(1, int(self.params["n1"]))
        n2 = max(1, int(self.params["n2"]))
        sig_len = max(1, int(self.params["sig_len"]))

        ap = (df["high"].astype(float) + df["low"].astype(float) + df["close"].astype(float)) / 3.0
        esa = ta_ema(ap, n1)
        d = ta_ema((ap - esa).abs(), n1)
        ci = ((ap - esa) / (0.015 * d.replace(0.0, np.nan))).where(d > 1e-12, 0.0).where(d.notna())
        wt1 = ta_ema(ci, n2)
        wt2 = ta_sma(wt1, sig_len)
        sig = crossover_state(wt1, wt2)
        return pd.DataFrame({"wt1": wt1, "wt2": wt2, "signal": sig}, index=df.index)


class LorentzianClassification(Indicator):
    """jdehorty ML Lorentzian k-NN Classification (strictly causal label maturation: j + horizon <= t)."""

    name = "lorentzian_knn"
    defaults = {"k": 8, "horizon": 4, "max_bars_back": 400}
    neighbourhood = {
        "k": [5, 8, 12],
        "horizon": [3, 4, 6],
        "max_bars_back": [250, 400, 600],
    }
    source = "artificial-intelligence-edge Lorentzian Classification (MIT/MPL-2.0 causal numpy port)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        k = max(1, int(self.params["k"]))
        horizon = max(1, int(self.params["horizon"]))
        max_back = max(k * 4, int(self.params["max_bars_back"]))
        step = 4

        m = len(df)
        knn_pred = np.full(m, np.nan, dtype=float)
        sig = np.zeros(m, dtype=float)
        if m == 0:
            return pd.DataFrame({"knn_pred": knn_pred, "signal": sig}, index=df.index)

        close = df["close"].astype(float)
        high = df["high"].astype(float)
        low = df["low"].astype(float)
        ap = (high + low + close) / 3.0

        esa = ta_ema(ap, 10)
        d = ta_ema((ap - esa).abs(), 10)
        ci = ((ap - esa) / (0.015 * d.replace(0.0, np.nan))).where(d > 1e-12, 0.0).where(d.notna())
        wt1 = ta_ema(ci, 11)

        f1 = (ta_rsi(close, 14) / 100.0).to_numpy(dtype=float)
        f2 = np.clip(wt1.to_numpy(dtype=float) / 100.0, -1.0, 1.0)
        f3 = np.clip(_fast_cci_close(close, 20).to_numpy(dtype=float) / 200.0, -1.0, 1.0)
        f4 = (ta_rsi(close, 9) / 100.0).to_numpy(dtype=float)

        X = np.column_stack([f1, f2, f3, f4])
        valid = np.isfinite(X).all(axis=1)
        c = close.to_numpy(dtype=float)

        # Known future return sign at sample j ONLY read when j + horizon <= t (zero leakage).
        y_all = np.zeros(m, dtype=float)
        if m > horizon:
            y_all[: m - horizon] = np.sign(c[horizon:] - c[: m - horizon])

        state = 0.0
        for t in range(horizon, m):
            if not valid[t]:
                continue
            hi_j = t - horizon
            lo_j = max(0, t - max_back)
            if hi_j < lo_j:
                continue
            # Fixed grid `j % step == 0` depends ONLY on bar index j, never on array length N.
            first_j = ((lo_j + step - 1) // step) * step
            if first_j > hi_j:
                continue
            cand = np.arange(first_j, hi_j + 1, step, dtype=int)
            cand = cand[valid[cand]]
            if len(cand) < k:
                continue

            dists = np.log1p(np.abs(X[cand] - X[t])).sum(axis=1)
            nn = np.argsort(dists, kind="mergesort")[:k]
            pred = float(y_all[cand[nn]].sum())
            knn_pred[t] = pred
            if pred > 0.0:
                state = 1.0
            elif pred < 0.0:
                state = -1.0
            sig[t] = state

        return pd.DataFrame({"knn_pred": knn_pred, "signal": sig}, index=df.index)


def _kmeans_best_factor(factors_list: list[float], perfs_list: list[float]) -> float:
    """Fast deterministic 1D K-Means (K=3) returning mean factor of best cluster."""
    n = len(perfs_list)
    if n == 0:
        return 2.5
    p_min = min(perfs_list)
    p_max = max(perfs_list)
    if p_max - p_min <= 1e-12:
        return sum(factors_list) / n

    sp = sorted(perfs_list)

    def _q(frac: float) -> float:
        pos = frac * (n - 1)
        lo = int(pos)
        hi = lo + 1 if lo + 1 < n else lo
        return sp[lo] + (pos - lo) * (sp[hi] - sp[lo])

    c0, c1, c2 = _q(0.25), _q(0.50), _q(0.75)
    labels = [0] * n
    for _ in range(5):
        s0 = s1 = s2 = 0.0
        k0 = k1 = k2 = 0
        for j, val in enumerate(perfs_list):
            d0 = abs(val - c0)
            d1 = abs(val - c1)
            d2 = abs(val - c2)
            if d0 <= d1 and d0 <= d2:
                labels[j] = 0
                s0 += val
                k0 += 1
            elif d1 <= d2:
                labels[j] = 1
                s1 += val
                k1 += 1
            else:
                labels[j] = 2
                s2 += val
                k2 += 1
        nc0 = s0 / k0 if k0 else c0
        nc1 = s1 / k1 if k1 else c1
        nc2 = s2 / k2 if k2 else c2
        if abs(nc0 - c0) <= 1e-12 and abs(nc1 - c1) <= 1e-12 and abs(nc2 - c2) <= 1e-12:
            c0, c1, c2 = nc0, nc1, nc2
            break
        c0, c1, c2 = nc0, nc1, nc2

    if c0 >= c1 and c0 >= c2:
        best_cid = 0
    elif c1 >= c2:
        best_cid = 1
    else:
        best_cid = 2

    f_sum = 0.0
    f_cnt = 0
    for j, cid in enumerate(labels):
        if cid == best_cid:
            f_sum += factors_list[j]
            f_cnt += 1
    if f_cnt == 0:
        best_idx = max(range(n), key=lambda idx: perfs_list[idx])
        return factors_list[best_idx]
    return f_sum / f_cnt


class SuperTrendAIClustering(Indicator):
    """LuxAlgo SuperTrend AI (Clustering): causal K=3 performance clustering over SuperTrend factors."""

    name = "supertrend_ai"
    defaults = {"atr_len": 10, "perf_alpha": 10, "min_mult": 1.0, "max_mult": 4.0, "n_factors": 7}
    neighbourhood = {
        "atr_len": [7, 10, 14],
        "perf_alpha": [5, 10, 20],
    }
    source = "LuxAlgo SuperTrend AI (Clustering) — Free Open-Source Pine (causal port)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        atr_len = max(1, int(self.params["atr_len"]))
        perf_alpha = max(1.0, float(self.params["perf_alpha"]))
        min_mult = float(self.params["min_mult"])
        max_mult = float(self.params["max_mult"])
        n_fac = max(3, int(self.params["n_factors"]))

        m = len(df)
        best_mult_arr = np.full(m, np.nan, dtype=float)
        ai_band = np.full(m, np.nan, dtype=float)
        sig = np.zeros(m, dtype=float)
        if m == 0:
            return pd.DataFrame({"best_mult": best_mult_arr, "ai_band": ai_band, "signal": sig}, index=df.index)

        factors = np.linspace(min_mult, max_mult, n_fac, dtype=float)
        factors_list = factors.tolist()
        atr = ta_atr(df, atr_len).to_numpy(dtype=float)
        h = df["high"].to_numpy(dtype=float)
        l = df["low"].to_numpy(dtype=float)
        c = df["close"].to_numpy(dtype=float)
        hl2 = 0.5 * (h + l)

        alpha_p = 2.0 / (perf_alpha + 1.0)
        fu_m = [0.0] * n_fac
        fl_m = [0.0] * n_fac
        tr_m = [0] * n_fac
        perf = [0.0] * n_fac

        ai_fu = 0.0
        ai_fl = 0.0
        ai_tr = 0
        initialized = False
        mean_fac = sum(factors_list) / n_fac

        for t in range(m):
            a_t = float(atr[t])
            if t < atr_len or not np.isfinite(a_t):
                continue

            hl2_t = float(hl2[t])
            c_t = float(c[t])

            if not initialized:
                init_tr = 1 if c_t >= hl2_t else -1
                for j, fac in enumerate(factors_list):
                    fu_m[j] = hl2_t + fac * a_t
                    fl_m[j] = hl2_t - fac * a_t
                    tr_m[j] = init_tr
                ai_fu = hl2_t + mean_fac * a_t
                ai_fl = hl2_t - mean_fac * a_t
                ai_tr = init_tr
                best_mult_arr[t] = mean_fac
                ai_band[t] = ai_fl if ai_tr == 1 else ai_fu
                sig[t] = float(ai_tr)
                initialized = True
                continue

            c_prev = float(c[t - 1])
            diff_ret = c_t - c_prev
            for j, fac in enumerate(factors_list):
                perf[j] = perf[j] + alpha_p * (diff_ret * tr_m[j] - perf[j])
                buj = hl2_t + fac * a_t
                blj = hl2_t - fac * a_t
                fuj = buj if (buj < fu_m[j] or c_prev > fu_m[j]) else fu_m[j]
                flj = blj if (blj > fl_m[j] or c_prev < fl_m[j]) else fl_m[j]
                fu_m[j] = fuj
                fl_m[j] = flj
                if tr_m[j] == 1 and c_t < flj:
                    tr_m[j] = -1
                elif tr_m[j] == -1 and c_t > fuj:
                    tr_m[j] = 1

            bm = _kmeans_best_factor(factors_list, perf)
            ai_bu = hl2_t + bm * a_t
            ai_bl = hl2_t - bm * a_t
            ai_fu = ai_bu if (ai_bu < ai_fu or c_prev > ai_fu) else ai_fu
            ai_fl = ai_bl if (ai_bl > ai_fl or c_prev < ai_fl) else ai_fl
            if ai_tr == 1 and c_t < ai_fl:
                ai_tr = -1
            elif ai_tr == -1 and c_t > ai_fu:
                ai_tr = 1

            best_mult_arr[t] = bm
            ai_band[t] = ai_fl if ai_tr == 1 else ai_fu
            sig[t] = float(ai_tr)

        return pd.DataFrame({"best_mult": best_mult_arr, "ai_band": ai_band, "signal": sig}, index=df.index)


class QQEMOD(Indicator):
    """Mihkel00 QQE MOD: smoothed RSI trailing ATR line + dynamic Bollinger neutral filter."""

    name = "qqe_mod"
    defaults = {"rsi_len": 6, "smooth": 5, "qqe_factor": 3.0, "bb_len": 50, "bb_mult": 0.35}
    neighbourhood = {
        "rsi_len": [6, 10, 14],
        "smooth": [3, 5, 8],
        "qqe_factor": [2.0, 3.0, 4.236],
    }
    source = "Mihkel00 QQE MOD — Open-Source TradingView Pine Script"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        rsi_len = max(2, int(self.params["rsi_len"]))
        smooth = max(1, int(self.params["smooth"]))
        qqe_factor = float(self.params["qqe_factor"])
        bb_len = max(2, int(self.params["bb_len"]))
        bb_mult = float(self.params["bb_mult"])

        m = len(df)
        if m == 0:
            return pd.DataFrame(
                {"qqe_hist": np.array([]), "qqe_line": np.array([]), "signal": np.array([])},
                index=df.index,
            )

        rsi_ma = ta_ema(ta_rsi(df["close"], rsi_len), smooth)
        wilders = rsi_len * 2 - 1
        atr_rsi = (rsi_ma - rsi_ma.shift(1)).abs()
        dar = ta_ema(ta_ema(atr_rsi, wilders), wilders) * qqe_factor

        r_arr = rsi_ma.to_numpy(dtype=float)
        d_arr = dar.to_numpy(dtype=float)
        fast_atr = np.full(m, np.nan, dtype=float)

        lb = np.nan
        sb = np.nan
        trend = 1
        prev_r = np.nan
        for t in range(m):
            r = r_arr[t]
            dr = d_arr[t]
            if not (np.isfinite(r) and np.isfinite(dr)):
                continue
            new_lb = r - dr
            new_sb = r + dr
            if not np.isfinite(lb):
                lb = new_lb
                sb = new_sb
                trend = 1 if r >= 50.0 else -1
            else:
                lb = max(lb, new_lb) if (prev_r > lb and r > lb) else new_lb
                sb = min(sb, new_sb) if (prev_r < sb and r < sb) else new_sb
                if prev_r <= sb and r > sb:
                    trend = 1
                elif prev_r >= lb and r < lb:
                    trend = -1
            fast_atr[t] = lb if trend == 1 else sb
            prev_r = r

        qqe_line = pd.Series(fast_atr - 50.0, index=df.index)
        qqe_hist = rsi_ma - 50.0
        basis = ta_sma(qqe_line, bb_len)
        dev = bb_mult * ta_stdev(qqe_line, bb_len, ddof=0)
        upper = basis + dev
        lower = basis - dev

        valid = qqe_hist.notna() & upper.notna() & lower.notna()
        sig = np.where(valid & (qqe_hist > upper), 1.0, np.where(valid & (qqe_hist < lower), -1.0, 0.0))
        return pd.DataFrame({"qqe_hist": qqe_hist, "qqe_line": qqe_line, "signal": sig}, index=df.index)


class SSLChannel(Indicator):
    """ErwinBeckers / Mihkel00 SSL Channel (SMA High/Low state machine)."""

    name = "ssl_channel"
    defaults = {"length": 10}
    neighbourhood = {"length": [5, 10, 15, 20, 30]}
    source = "ErwinBeckers SSL Channel — Open-Source TradingView Pine Script"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        length = max(1, int(self.params["length"]))
        sma_hi = ta_sma(df["high"], length).to_numpy(dtype=float)
        sma_lo = ta_sma(df["low"], length).to_numpy(dtype=float)
        c = df["close"].to_numpy(dtype=float)

        m = len(df)
        hlv = np.zeros(m, dtype=float)
        ssl_up = np.full(m, np.nan, dtype=float)
        ssl_dn = np.full(m, np.nan, dtype=float)

        state = 0.0
        for t in range(m):
            hi = sma_hi[t]
            lo = sma_lo[t]
            if not (np.isfinite(hi) and np.isfinite(lo)):
                continue
            if c[t] > hi:
                state = 1.0
            elif c[t] < lo:
                state = -1.0
            elif state == 0.0:
                state = 1.0 if c[t] >= 0.5 * (hi + lo) else -1.0
            hlv[t] = state
            ssl_up[t] = lo if state < 0.0 else hi
            ssl_dn[t] = hi if state < 0.0 else lo

        return pd.DataFrame({"ssl_up": ssl_up, "ssl_down": ssl_dn, "signal": hlv}, index=df.index)


class RangeFilterDW(Indicator):
    """DonovanWall Range Filter: smooth ATR-like noise filter + directional breakout state."""

    name = "range_filter"
    defaults = {"period": 50, "mult": 3.0}
    neighbourhood = {
        "period": [25, 50, 100],
        "mult": [2.0, 3.0, 4.0],
    }
    source = "DonovanWall Range Filter — Open-Source TradingView Pine Script"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        period = max(2, int(self.params["period"]))
        mult = float(self.params["mult"])
        wper = period * 2 - 1

        close = df["close"].astype(float)
        avrng = ta_ema((close - close.shift(1)).abs(), period)
        smrng = ta_ema(avrng, wper) * mult

        c = close.to_numpy(dtype=float)
        r_arr = smrng.to_numpy(dtype=float)
        m = len(df)
        filt = np.full(m, np.nan, dtype=float)
        sig = np.zeros(m, dtype=float)

        prev_f = np.nan
        state = 0.0
        for t in range(m):
            r = r_arr[t]
            if not np.isfinite(r):
                continue
            x = c[t]
            if not np.isfinite(prev_f):
                prev_f = x
                filt[t] = x
                continue
            if x > prev_f:
                cur_f = prev_f if (x - r) < prev_f else (x - r)
            else:
                cur_f = prev_f if (x + r) > prev_f else (x + r)
            filt[t] = cur_f

            if x > cur_f and cur_f > prev_f:
                state = 1.0
            elif x < cur_f and cur_f < prev_f:
                state = -1.0
            sig[t] = state
            prev_f = cur_f

        return pd.DataFrame({"filt": filt, "smrng": smrng.to_numpy(dtype=float), "signal": sig}, index=df.index)


class CMWilliamsVixFix(Indicator):
    """ChrisMoody CM_Williams_Vix_Fix (Long-only panic-bottom mean-reversion spike detector)."""

    name = "cm_williams_vix_fix"
    defaults = {"pd_len": 22, "bb_len": 20, "bb_mult": 2.0, "lb": 50, "ph": 0.85, "hold_bars": 10}
    neighbourhood = {
        "pd_len": [14, 22, 30],
        "bb_mult": [1.5, 2.0, 2.5],
        "hold_bars": [5, 10, 20],
    }
    source = "ChrisMoody CM Williams Vix Fix — Open-Source TradingView Pine (Long-Only Spike Catcher)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        pd_len = max(2, int(self.params["pd_len"]))
        bb_len = max(2, int(self.params["bb_len"]))
        bb_mult = float(self.params["bb_mult"])
        lb = max(2, int(self.params["lb"]))
        ph = float(self.params["ph"])
        hold_bars = max(1, int(self.params["hold_bars"]))

        hc = ta_highest(df["close"], pd_len)
        wvf = ((hc - df["low"].astype(float)) / hc.replace(0.0, np.nan)) * 100.0
        mid = ta_sma(wvf, bb_len)
        upper = mid + bb_mult * ta_stdev(wvf, bb_len, ddof=0)
        range_hi = ta_highest(wvf, lb) * ph

        panic = ((wvf >= upper) | (wvf >= range_hi)).fillna(False).to_numpy(dtype=bool)
        wvf_arr = wvf.to_numpy(dtype=float)
        mid_arr = mid.to_numpy(dtype=float)
        up_arr = upper.to_numpy(dtype=float)

        m = len(df)
        sig = np.zeros(m, dtype=float)
        bars_held = 0
        for t in range(m):
            if not (np.isfinite(wvf_arr[t]) and np.isfinite(mid_arr[t]) and np.isfinite(up_arr[t])):
                continue
            if panic[t]:
                sig[t] = 1.0
                bars_held = 1
            elif 0 < bars_held < hold_bars:
                if wvf_arr[t] < mid_arr[t]:
                    sig[t] = 0.0
                    bars_held = 0
                else:
                    sig[t] = 1.0
                    bars_held += 1
            else:
                sig[t] = 0.0
                bars_held = 0

        return pd.DataFrame({"wvf": wvf_arr, "upper_band": up_arr, "signal": sig}, index=df.index)


FAMOUS_TV_CLASSES = (
    UTBotAlerts,
    WaveTrendLazyBear,
    LorentzianClassification,
    SuperTrendAIClustering,
    QQEMOD,
    SSLChannel,
    RangeFilterDW,
    CMWilliamsVixFix,
)

FAMOUS_TV_NAMES = [c.name for c in FAMOUS_TV_CLASSES]
