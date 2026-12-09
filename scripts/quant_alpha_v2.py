#!/usr/bin/env python3
"""
scripts/quant_alpha_v2.py — 4-Pillar Research-Backed Quant AI Engine for ALINA Market Lab.

Implements (using strictly causal walk-forward math with NumPy/SciPy/Pandas only — ฿0 runtime):
  1. Walk-Forward Meta-Labeling & Calibration (L2 Logistic Regression with purge gap + ECE / Brier)
  2. FreqAI-style Dissimilarity Index (DI) Out-of-Distribution Market Guard
  3. 3-Agent Bull vs Bear vs Risk Judge Debate (`/debate [SYM]`) with CGX Risk Gate
  4. Calibrated Split-Conformal Price Cones (1d / 5d 80% prediction bands + empirical coverage audit)
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import sys
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.spatial.distance import pdist

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

import ask  # noqa: E402
from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402
from alina_indicator_harness.indicators import REGISTRY  # noqa: E402

DEFAULT_ASSETS: tuple[str, ...] = ("SPY", "BTC", "ETH", "GOLD", "EURUSD")
TOP5_INDICATORS: tuple[str, ...] = ("ema_ribbon", "ichimoku", "causal_swing_bos", "ttm_squeeze", "donchian")

DI_FEATURE_NAMES_TH: tuple[str, ...] = (
    "ผลตอบแทนรายวัน (1d)",
    "โมเมนตัมระยะสั้น (5d)",
    "ความผันผวน ATR%",
    "ความกว้างแท่งเทียนเทียบ ATR",
    "ความชัดแนวโน้ม (ER)",
    "ปริมาณซื้อขาย/สัดส่วนแท่งผิดปกติ",
)


def _read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                                # noqa: BLE001
        return {}


def _causal_atr(df: pd.DataFrame, period: int = 14) -> np.ndarray:
    """Strictly causal ATR without backward-fill (bar t uses only bars <= t)."""
    h = pd.to_numeric(df["high"], errors="coerce").to_numpy(dtype=float)
    l = pd.to_numeric(df["low"], errors="coerce").to_numpy(dtype=float)
    c = pd.to_numeric(df["close"], errors="coerce").to_numpy(dtype=float)
    n = len(c)
    if n == 0:
        return np.zeros(0, dtype=float)
    prev_c = np.empty(n, dtype=float)
    prev_c[0] = c[0]
    prev_c[1:] = c[:-1]
    tr = np.maximum(h - l, np.maximum(np.abs(h - prev_c), np.abs(l - prev_c)))
    tr = np.where(np.isfinite(tr), tr, np.maximum(h - l, 0.0))
    tr_s = pd.Series(tr)
    atr = tr_s.ewm(alpha=1.0 / period, adjust=False, min_periods=1).mean().to_numpy(dtype=float)
    return np.maximum(atr, np.maximum(c * 1e-5, 1e-8))


def _causal_er(close: np.ndarray, window: int = 14) -> np.ndarray:
    """Strictly causal Kaufman Efficiency Ratio over trailing `window` bars."""
    n = len(close)
    out = np.zeros(n, dtype=float)
    if n <= 1:
        return out
    diffs = np.abs(np.diff(close, prepend=close[0]))
    diffs[0] = 0.0
    csum = np.cumsum(diffs)
    for t in range(window, n):
        net = abs(close[t] - close[t - window])
        tot = csum[t] - csum[t - window]
        if tot > 1e-12 and np.isfinite(net) and np.isfinite(tot):
            out[t] = min(1.0, max(0.0, net / tot))
    return out


def _build_meta_features_and_sides(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Build strictly causal 6-feature matrix X, primary votes, discrete sides, and causal ATR."""
    n = len(df)
    sig_cols: list[np.ndarray] = []
    for m_name in TOP5_INDICATORS:
        ind = REGISTRY[m_name]()
        s = pd.to_numeric(ind.run(df)["signal"], errors="coerce").fillna(0.0).to_numpy(dtype=float)
        sig_cols.append(s)
    vote = np.mean(np.vstack(sig_cols), axis=0)
    side = np.where(vote >= 0.4, 1, np.where(vote <= -0.4, -1, 0)).astype(int)

    close_s = pd.Series(pd.to_numeric(df["close"], errors="coerce").to_numpy(dtype=float))
    close = close_s.to_numpy(dtype=float)
    atr14 = _causal_atr(df, 14)
    atr_pct = atr14 / np.maximum(close, 1e-8)
    er14 = _causal_er(close, 14)

    if "volume" in df.columns:
        vol_raw = pd.to_numeric(df["volume"], errors="coerce").fillna(0.0)
        if float(vol_raw.std(ddof=0)) > 1e-9:
            v_mean = vol_raw.rolling(60, min_periods=10).mean()
            v_std = vol_raw.rolling(60, min_periods=10).std(ddof=0)
            vol_z = ((vol_raw - v_mean) / v_std.replace(0.0, np.nan)).fillna(0.0).clip(-3.0, 3.0).to_numpy(dtype=float)
        else:
            vol_z = np.zeros(n, dtype=float)
    else:
        vol_z = np.zeros(n, dtype=float)

    ret5 = (close_s / close_s.shift(5).replace(0.0, np.nan) - 1.0).fillna(0.0).to_numpy(dtype=float)
    ema50 = close_s.ewm(span=50, adjust=False, min_periods=1).mean().to_numpy(dtype=float)

    f0 = np.abs(vote)
    f1 = er14
    f2 = atr_pct
    f3 = vol_z
    f4 = np.clip(side * ret5 / np.maximum(atr_pct, 1e-4), -3.0, 3.0)
    f5 = np.clip(side * (close - ema50) / np.maximum(atr14, 1e-6), -4.0, 4.0)
    X = np.column_stack([f0, f1, f2, f3, f4, f5])
    X = np.nan_to_num(X, nan=0.0, posinf=0.0, neginf=0.0)
    return X, vote, side, atr14


def _triple_barrier_labels(
    df: pd.DataFrame,
    side: np.ndarray,
    atr14: np.ndarray,
    symbol: str,
    horizon: int = 5,
    atr_mult: float = 1.5,
) -> tuple[np.ndarray, np.ndarray]:
    """Compute exact next-open entry + triple-barrier binary win labels (1 = net > 0 after costs)."""
    n = len(df)
    o = pd.to_numeric(df["open"], errors="coerce").to_numpy(dtype=float)
    h = pd.to_numeric(df["high"], errors="coerce").to_numpy(dtype=float)
    l = pd.to_numeric(df["low"], errors="coerce").to_numpy(dtype=float)
    c = pd.to_numeric(df["close"], errors="coerce").to_numpy(dtype=float)
    cm = cost_model_for_symbol(symbol, allow_short=True)
    rt_cost = 2.0 * float(cm.one_way_cost)

    y = np.full(n, -1, dtype=int)
    resolved = np.zeros(n, dtype=bool)
    last_i = n - horizon - 1
    if last_i < 0:
        return y, resolved

    for i in range(last_i + 1):
        s_i = int(side[i])
        if s_i == 0:
            continue
        entry = float(o[i + 1])
        if not np.isfinite(entry) or entry <= 0.0:
            continue
        dist = atr_mult * float(atr14[i])
        if s_i > 0:
            tp = entry + dist
            sl = entry - dist
            net: float | None = None
            for k in range(i + 1, i + horizon + 1):
                if o[k] <= sl:
                    net = (o[k] / entry - 1.0) - rt_cost
                    break
                if o[k] >= tp:
                    net = (o[k] / entry - 1.0) - rt_cost
                    break
                if l[k] <= sl:
                    net = (sl / entry - 1.0) - rt_cost
                    break
                if h[k] >= tp:
                    net = (tp / entry - 1.0) - rt_cost
                    break
            if net is None:
                net = (c[i + horizon] / entry - 1.0) - rt_cost
        else:
            tp = entry - dist
            sl = entry + dist
            net = None
            for k in range(i + 1, i + horizon + 1):
                if o[k] >= sl:
                    net = (1.0 - o[k] / entry) - rt_cost
                    break
                if o[k] <= tp:
                    net = (1.0 - o[k] / entry) - rt_cost
                    break
                if h[k] >= sl:
                    net = (1.0 - sl / entry) - rt_cost
                    break
                if l[k] <= tp:
                    net = (1.0 - tp / entry) - rt_cost
                    break
            if net is None:
                net = (1.0 - c[i + horizon] / entry) - rt_cost

        y[i] = 1 if (np.isfinite(net) and net > 0.0) else 0
        resolved[i] = True
    return y, resolved


def _sigmoid(z: np.ndarray) -> np.ndarray:
    zc = np.clip(z, -30.0, 30.0)
    return 1.0 / (1.0 + np.exp(-zc))


def _fit_l2_logistic(X_tr: np.ndarray, y_tr: np.ndarray, l2: float = 3.0) -> tuple[np.ndarray, np.ndarray, np.ndarray, float]:
    """Fit L2-regularized logistic regression via SciPy L-BFGS-B (standardized strictly on X_tr)."""
    mu = np.mean(X_tr, axis=0)
    sd = np.maximum(np.std(X_tr, axis=0), 1e-6)
    Xs = np.clip((X_tr - mu) / sd, -6.0, 6.0)
    y_f = y_tr.astype(float)
    n_tr, d = Xs.shape

    pos_rate = float(np.mean(y_f))
    if pos_rate <= 0.01 or pos_rate >= 0.99:
        p0 = float(np.clip(pos_rate, 0.05, 0.95))
        return mu, sd, np.zeros(d, dtype=float), float(math.log(p0 / (1.0 - p0)))

    def _obj(params: np.ndarray) -> tuple[float, np.ndarray]:
        w = params[:d]
        b = params[d]
        z = Xs @ w + b
        p = _sigmoid(z)
        eps = 1e-12
        loss = -np.mean(y_f * np.log(p + eps) + (1.0 - y_f) * np.log(1.0 - p + eps))
        reg = 0.5 * (l2 / max(1, n_tr)) * float(np.sum(w * w))
        diff = (p - y_f) / max(1, n_tr)
        gw = Xs.T @ diff + (l2 / max(1, n_tr)) * w
        gb = float(np.sum(diff))
        grad = np.concatenate([gw, [gb]])
        return float(loss + reg), grad

    init_b = float(math.log(pos_rate / (1.0 - pos_rate)))
    x0 = np.zeros(d + 1, dtype=float)
    x0[d] = init_b
    res = minimize(_obj, x0, jac=True, method="L-BFGS-B", options={"maxiter": 80, "ftol": 1e-7})
    params = res.x
    return mu, sd, params[:d].astype(float), float(params[d])


def _predict_l2_logistic(X: np.ndarray, model: tuple[np.ndarray, np.ndarray, np.ndarray, float]) -> np.ndarray:
    mu, sd, w, b = model
    Xs = np.clip((X - mu) / sd, -6.0, 6.0)
    return np.clip(_sigmoid(Xs @ w + b), 0.05, 0.95)


def _compute_ece_pct(probs: np.ndarray, ys: np.ndarray, n_bins: int = 5) -> float:
    if len(probs) == 0:
        return 0.0
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(probs))
    for k in range(n_bins):
        lo, hi = edges[k], edges[k + 1]
        if k == n_bins - 1:
            mask = (probs >= lo) & (probs <= hi)
        else:
            mask = (probs >= lo) & (probs < hi)
        cnt = int(np.sum(mask))
        if cnt > 0:
            acc = float(np.mean(ys[mask]))
            conf = float(np.mean(probs[mask]))
            ece += (cnt / n) * abs(acc - conf)
    return round(100.0 * ece, 1)


def compute_asset_meta_probability_series(
    df: pd.DataFrame,
    symbol: str,
    horizon: int = 5,
    min_train: int = 60,
    max_train: int = 600,
    retrain_every: int = 40,
) -> dict[str, Any]:
    """Run strictly causal walk-forward Meta-Labeling on a single OHLCV DataFrame."""
    n = len(df)
    X, vote, side, atr14 = _build_meta_features_and_sides(df)
    y, resolved = _triple_barrier_labels(df, side=side, atr14=atr14, symbol=symbol, horizon=horizon)

    preds = np.full(n, np.nan, dtype=float)
    last_fit_t: int | None = None
    cur_model: tuple[np.ndarray, np.ndarray, np.ndarray, float] | None = None

    for t in range(min_train + horizon + 1, n):
        max_i = t - horizon - 1
        if max_i < 0:
            continue
        if cur_model is None or last_fit_t is None or (t - last_fit_t) >= retrain_every:
            elig_mask = resolved[: max_i + 1] & (y[: max_i + 1] >= 0)
            elig_idx = np.flatnonzero(elig_mask)
            if len(elig_idx) >= min_train:
                tr_idx = elig_idx[-max_train:]
                cur_model = _fit_l2_logistic(X[tr_idx], y[tr_idx], l2=3.0)
                last_fit_t = t
        if cur_model is not None and side[t] != 0:
            preds[t] = float(_predict_l2_logistic(X[t : t + 1], cur_model)[0])

    # Evaluate strictly resolved OOS predictions
    eval_mask = np.isfinite(preds) & resolved & (y >= 0)
    oos_p = preds[eval_mask]
    oos_y = y[eval_mask].astype(float)
    oos_n = int(len(oos_y))

    if oos_n > 0:
        base_rate = float(np.mean(oos_y))
        base_hit_pct = round(100.0 * base_rate, 1)
        filt_mask = oos_p >= 0.55
        filt_n = int(np.sum(filt_mask))
        filt_hit_pct = round(100.0 * float(np.mean(oos_y[filt_mask])), 1) if filt_n > 0 else None
        brier = float(np.mean((oos_p - oos_y) ** 2))
        base_brier = float(np.mean((base_rate - oos_y) ** 2))
        brier_skill = round(100.0 * (1.0 - brier / max(base_brier, 1e-9)), 1) if base_brier > 1e-9 else 0.0
        ece_pct = _compute_ece_pct(oos_p, oos_y, n_bins=5)
    else:
        base_hit_pct = 50.0
        filt_n = 0
        filt_hit_pct = None
        brier = 0.25
        base_brier = 0.25
        brier_skill = 0.0
        ece_pct = 0.0

    # Live bar T prediction
    live_side = int(side[-1])
    live_dir = "BULL" if live_side > 0 else ("BEAR" if live_side < 0 else "FLAT")
    if live_side == 0:
        win_prob_pct: float | None = None
        pass_filter = False
        verdict_th = "สัญญาณ 5 ตัวหลักยังไม่ไปทางเดียวกัน (FLAT) — รอจังหวะชัดก่อน"
    else:
        if cur_model is None:
            elig_idx = np.flatnonzero(resolved & (y >= 0))
            if len(elig_idx) >= 20:
                cur_model = _fit_l2_logistic(X[elig_idx[-max_train:]], y[elig_idx[-max_train:]], l2=3.0)
        if cur_model is not None:
            p_live = float(_predict_l2_logistic(X[-1:], cur_model)[0])
        elif oos_n > 0:
            p_live = float(np.clip(np.mean(oos_y), 0.05, 0.95))
        else:
            p_live = 0.50
        win_prob_pct = round(float(np.clip(p_live * 100.0, 5.0, 95.0)), 1)
        pass_filter = bool(win_prob_pct >= 55.0)
        if pass_filter:
            verdict_th = f"ผ่านเกณฑ์ Meta-Filter >=55% (โอกาสถูก {win_prob_pct:.1f}%)"
        else:
            verdict_th = f"ต่ำกว่าเกณฑ์ Meta-Filter 55% (โอกาสถูก {win_prob_pct:.1f}% — ระวังสัญญาณหลอก)"

    last_bar_date = str(df.index[-1])[:10] if len(df.index) else "?"
    return {
        "features": X,
        "preds": preds,
        "summary": {
            "symbol": symbol,
            "horizon_days": horizon,
            "last_bar_date": last_bar_date,
            "direction": live_dir,
            "primary_vote": round(float(vote[-1]), 2),
            "win_prob_pct": win_prob_pct,
            "pass_filter": pass_filter,
            "verdict_th": verdict_th,
            "oos_n": oos_n,
            "baseline_hit_rate_pct": base_hit_pct,
            "filtered_n": filt_n,
            "filtered_hit_rate_pct": filt_hit_pct,
            "brier_score": round(brier, 4),
            "baseline_brier": round(base_brier, 4),
            "brier_skill_pct": brier_skill,
            "ece_pct": ece_pct,
        },
    }


def compute_walk_forward_meta_probability(
    root: Path = ROOT,
    data_dir: Path | None = None,
    horizon: int = 5,
    assets: tuple[str, ...] = DEFAULT_ASSETS,
) -> dict[str, Any]:
    """Pillar 1: Walk-Forward Meta-Labeling & Calibration across core assets."""
    d_dir = data_dir or (root / "data" / "universe")
    assets_out: dict[str, Any] = {}
    for sym in assets:
        p = d_dir / f"{sym}.csv"
        if not p.exists():
            continue
        try:
            df = load_ohlc(p)
        except Exception:                                            # noqa: BLE001
            continue
        if len(df) < 160:
            continue
        res = compute_asset_meta_probability_series(df, symbol=sym, horizon=horizon)
        assets_out[sym] = res["summary"]

    return {
        "schema_version": "1.0",
        "method": "walk_forward_triple_barrier_l2_logistic",
        "horizon_days": horizon,
        "threshold_pct": 55.0,
        "assets": assets_out,
    }


def _build_di_features(df: pd.DataFrame) -> np.ndarray:
    """Strictly causal 6-feature market-state matrix for FreqAI Dissimilarity Index."""
    h = pd.to_numeric(df["high"], errors="coerce").to_numpy(dtype=float)
    l = pd.to_numeric(df["low"], errors="coerce").to_numpy(dtype=float)
    o = pd.to_numeric(df["open"], errors="coerce").to_numpy(dtype=float)
    c_s = pd.Series(pd.to_numeric(df["close"], errors="coerce").to_numpy(dtype=float))
    c = c_s.to_numpy(dtype=float)
    atr14 = _causal_atr(df, 14)

    ret1 = c_s.pct_change().fillna(0.0).to_numpy(dtype=float)
    ret5 = c_s.pct_change(5).fillna(0.0).to_numpy(dtype=float)
    atr_pct = atr14 / np.maximum(c, 1e-8)
    bar_range_atr = (h - l) / np.maximum(atr14, 1e-8)
    er14 = _causal_er(c, 14)

    if "volume" in df.columns:
        v_raw = pd.to_numeric(df["volume"], errors="coerce").fillna(0.0)
        if float(v_raw.std(ddof=0)) > 1e-9:
            lv = np.log1p(np.maximum(v_raw.to_numpy(dtype=float), 0.0))
            lv_s = pd.Series(lv)
            vol_shock = (lv_s - lv_s.rolling(20, min_periods=5).mean().fillna(lv_s)).to_numpy(dtype=float)
        else:
            vol_shock = np.abs(c - o) / np.maximum(h - l, 1e-8)
    else:
        vol_shock = np.abs(c - o) / np.maximum(h - l, 1e-8)

    F = np.column_stack([ret1, ret5, atr_pct, bar_range_atr, er14, vol_shock])
    return np.nan_to_num(F, nan=0.0, posinf=0.0, neginf=0.0)


def compute_dissimilarity_index_for_df(
    df: pd.DataFrame,
    symbol: str,
    train_window: int = 252,
    di_threshold: float = 1.5,
) -> dict[str, Any] | None:
    """Compute FreqAI-style Dissimilarity Index (DI) on a single OHLCV DataFrame."""
    if len(df) < 80:
        return None
    F = _build_di_features(df)
    w = min(train_window, len(F) - 1)
    ref = F[-w - 1 : -1]
    x_now = F[-1]
    if len(ref) < 20:
        return None

    mu = np.mean(ref, axis=0)
    sd = np.maximum(np.std(ref, axis=0), 1e-6)
    ref_s = (ref - mu) / sd
    x_s = (x_now - mu) / sd

    d_bar = float(np.mean(pdist(ref_s, metric="euclidean")))
    dists = np.linalg.norm(ref_s - x_s, axis=1)
    d_min = float(np.min(dists))
    di = d_min / max(d_bar, 1e-6)

    # Recent 60-bar leave-one-out DI percentile strictly within ref
    tail_n = min(60, len(ref_s))
    sub = ref_s[-tail_n:]
    # Euclidean distance matrix between sub (tail_n x d) and ref_s (w x d)
    diff_sq = np.sum((sub[:, None, :] - ref_s[None, :, :]) ** 2, axis=2)
    dist_mat = np.sqrt(np.maximum(diff_sq, 0.0))
    offset = len(ref_s) - tail_n
    for r_i in range(tail_n):
        dist_mat[r_i, offset + r_i] = np.inf
    hist_dis = np.min(dist_mat, axis=1) / max(d_bar, 1e-6)
    pct_60 = round(float(100.0 * np.mean(hist_dis <= di)), 1)

    top_idx = int(np.argmax(np.abs(x_s)))
    top_driver = DI_FEATURE_NAMES_TH[top_idx]

    if di >= di_threshold:
        status = "OUTLIER_BLOCK"
        note_th = f"⛔ ตลาดผิดปกติจากสถิติเดิม (DI={di:.2f} >= {di_threshold:.1f}, ตัวเร่ง: {top_driver}) — งดเชื่อสัญญาณชั่วคราว"
    elif di >= 1.0:
        status = "ELEVATED"
        note_th = f"🟡 ตลาดเริ่มแปลกกว่าปกติเล็กน้อย (DI={di:.2f}, ตัวเร่ง: {top_driver}) — ลดขนาดไม้ลง"
    else:
        status = "NORMAL"
        note_th = f"🟢 สภาวะตลาดอยู่ในกรอบสถิติปกติ (DI={di:.2f})"

    return {
        "symbol": symbol,
        "last_bar_date": str(df.index[-1])[:10],
        "di": round(di, 3),
        "di_threshold": round(di_threshold, 2),
        "di_pct_60d": pct_60,
        "status": status,
        "top_driver_th": top_driver,
        "note_th": note_th,
    }


def compute_dissimilarity_index(
    root: Path = ROOT,
    data_dir: Path | None = None,
    train_window: int = 252,
    di_threshold: float = 1.5,
    assets: tuple[str, ...] = DEFAULT_ASSETS,
) -> dict[str, Any]:
    """Pillar 2: FreqAI-style Dissimilarity Index (DI) Out-of-Distribution Guard."""
    d_dir = data_dir or (root / "data" / "universe")
    assets_out: dict[str, Any] = {}
    blocked: list[str] = []
    for sym in assets:
        p = d_dir / f"{sym}.csv"
        if not p.exists():
            continue
        try:
            df = load_ohlc(p)
        except Exception:                                            # noqa: BLE001
            continue
        row = compute_dissimilarity_index_for_df(df, symbol=sym, train_window=train_window, di_threshold=di_threshold)
        if row is not None:
            assets_out[sym] = row
            if row["status"] == "OUTLIER_BLOCK":
                blocked.append(sym)

    return {
        "schema_version": "1.0",
        "train_window": train_window,
        "di_threshold": di_threshold,
        "blocked_assets": blocked,
        "assets": assets_out,
    }


def compute_price_cone_for_df(
    df: pd.DataFrame,
    symbol: str,
    horizons: tuple[int, ...] = (1, 5),
    target_coverage: float = 0.80,
    cal_window: int = 250,
) -> dict[str, Any] | None:
    """Compute strictly causal split-conformal price cones (1d, 5d) for one OHLCV DataFrame."""
    n = len(df)
    if n < 80:
        return None
    close = pd.to_numeric(df["close"], errors="coerce").to_numpy(dtype=float)
    atr14 = _causal_atr(df, 14)
    sigma_base = np.maximum(atr14 / np.maximum(close, 1e-8), 1e-4)
    c_last = float(close[-1])
    if not np.isfinite(c_last) or c_last <= 0.0:
        return None

    alpha = 1.0 - float(target_coverage)
    out_h: dict[str, Any] = {}

    for h in horizons:
        if n <= h + 40:
            continue
        sigma_h = sigma_base * math.sqrt(float(h))
        n_res = n - h
        r_all = (close[h:] / np.maximum(close[:n_res], 1e-8) - 1.0) / np.maximum(sigma_h[:n_res], 1e-6)
        r_all = np.nan_to_num(r_all, nan=0.0, posinf=0.0, neginf=0.0)

        hits = 0
        widths: list[float] = []
        n_eval = 0

        start_t = 60 + h
        for t in range(start_t, n_res):
            end_i = t - h
            beg_i = max(0, end_i - cal_window + 1)
            r_past = r_all[beg_i : end_i + 1]
            n_cal = len(r_past)
            if n_cal < 60:
                continue
            lo_q = max(0.01, (alpha / 2.0) * (1.0 - 1.0 / (n_cal + 1.0)))
            hi_q = min(0.99, (1.0 - alpha / 2.0) * (1.0 + 1.0 / (n_cal + 1.0)))
            q_lo, q_hi = np.quantile(r_past, [lo_q, hi_q])
            if q_hi <= q_lo:
                q_lo -= 0.05
                q_hi += 0.05
            low_t = close[t] * (1.0 + q_lo * sigma_h[t])
            high_t = close[t] * (1.0 + q_hi * sigma_h[t])
            actual_t = close[t + h]
            if low_t <= actual_t <= high_t:
                hits += 1
            widths.append((high_t - low_t) / max(close[t], 1e-8) * 100.0)
            n_eval += 1

        # Live forecast from latest bar T using strictly resolved r_all
        r_live = r_all[-cal_window:]
        n_live = len(r_live)
        lo_q = max(0.01, (alpha / 2.0) * (1.0 - 1.0 / (n_live + 1.0)))
        hi_q = min(0.99, (1.0 - alpha / 2.0) * (1.0 + 1.0 / (n_live + 1.0)))
        q_lo, q_mid, q_hi = np.quantile(r_live, [lo_q, 0.50, hi_q])
        if not (q_lo < q_mid):
            q_lo = q_mid - max(0.1, abs(q_mid) * 0.1)
        if not (q_mid < q_hi):
            q_hi = q_mid + max(0.1, abs(q_mid) * 0.1)

        sig_now = float(sigma_h[-1])
        low_px = c_last * (1.0 + float(q_lo) * sig_now)
        mid_px = c_last * (1.0 + float(q_mid) * sig_now)
        high_px = c_last * (1.0 + float(q_hi) * sig_now)

        low_px = max(1e-6, low_px)
        mid_px = max(low_px * 1.0001, mid_px)
        high_px = max(mid_px * 1.0001, high_px)

        emp_cov = round(100.0 * hits / n_eval, 1) if n_eval > 0 else None
        avg_w = round(float(np.mean(widths)), 2) if widths else round((high_px - low_px) / c_last * 100.0, 2)

        out_h[f"{h}d"] = {
            "horizon_days": h,
            "close": round(c_last, 6),
            "low": round(low_px, 6),
            "mid": round(mid_px, 6),
            "high": round(high_px, 6),
            "low_pct": round((low_px / c_last - 1.0) * 100.0, 2),
            "mid_pct": round((mid_px / c_last - 1.0) * 100.0, 2),
            "high_pct": round((high_px / c_last - 1.0) * 100.0, 2),
            "target_coverage_pct": round(100.0 * float(target_coverage), 1),
            "empirical_coverage_pct": emp_cov,
            "n_eval": n_eval,
            "avg_band_width_pct": avg_w,
        }

    return {"symbol": symbol, "last_bar_date": str(df.index[-1])[:10], "close": round(c_last, 6), "horizons": out_h}


def compute_calibrated_price_cones(
    root: Path = ROOT,
    data_dir: Path | None = None,
    horizons: tuple[int, ...] = (1, 5),
    target_coverage: float = 0.80,
    assets: tuple[str, ...] = DEFAULT_ASSETS,
) -> dict[str, Any]:
    """Pillar 4: Calibrated Split-Conformal Price Cones across core assets."""
    d_dir = data_dir or (root / "data" / "universe")
    assets_out: dict[str, Any] = {}
    for sym in assets:
        p = d_dir / f"{sym}.csv"
        if not p.exists():
            continue
        try:
            df = load_ohlc(p)
        except Exception:                                            # noqa: BLE001
            continue
        res = compute_price_cone_for_df(df, symbol=sym, horizons=horizons, target_coverage=target_coverage)
        if res is not None:
            assets_out[sym] = res

    return {
        "schema_version": "1.0",
        "target_coverage_pct": round(100.0 * float(target_coverage), 1),
        "horizons": list(horizons),
        "assets": assets_out,
    }


def _load_levels_row(symbol: str, root: Path = ROOT) -> dict[str, Any]:
    lp = root / "data" / "levels" / "levels_latest.csv"
    if not lp.exists():
        return {}
    try:
        with lp.open(encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                if str(r.get("instrument", "")).strip().upper() == symbol.upper():
                    return dict(r)
    except Exception:                                                # noqa: BLE001
        pass
    return {}


def _fmt_px(px: Any) -> str:
    try:
        v = float(px)
    except Exception:                                                # noqa: BLE001
        return str(px)
    if v >= 1000:
        return f"{v:,.0f}"
    if v >= 20:
        return f"{v:,.2f}"
    return f"{v:.4f}"


def _build_symbol_packet(symbol: str, root: Path = ROOT) -> dict[str, Any]:
    sym = symbol.strip().upper() or "BTC"
    intel = _read_json(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    hr = _read_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    dl = _read_json(root / "data" / "indicator_alerts" / "latest_snapshot.json")

    hrow = (hr.get("symbols") or {}).get(sym) or {}
    drow = (dl.get("scan_by_symbol") or {}).get(sym) or {}
    grade = (intel.get("confidence_grades") or {}).get(sym) or {}
    meta = ((intel.get("meta_probability") or {}).get("assets") or {}).get(sym) or {}
    ood = ((intel.get("ood_dissimilarity") or {}).get("assets") or {}).get(sym) or {}
    cone = ((intel.get("price_cones") or {}).get("assets") or {}).get(sym) or {}
    blk = intel.get("blackout") or {}
    news = intel.get("news_digest_th") or []
    levels = _load_levels_row(sym, root=root)

    inds = drow.get("indicators") or hrow.get("indicators") or []
    longs = [x.get("indicator") for x in inds if int(x.get("signal", 0)) > 0][:5]
    shorts = [x.get("indicator") for x in inds if int(x.get("signal", 0)) < 0][:5]

    close_px = hrow.get("close") or drow.get("close") or cone.get("close") or levels.get("close") or "?"
    bias = grade.get("direction") or hrow.get("bias") or drow.get("consensus_label") or drow.get("bias") or "MIXED"
    nv = hrow.get("net_vote_pct") if hrow else drow.get("net_vote_pct")

    ood_status = str(ood.get("status") or "NORMAL")
    blk_status = str(blk.get("status") or "CLEAR")
    win_prob = meta.get("win_prob_pct")

    if ood_status == "OUTLIER_BLOCK" or blk_status == "RED_BLACKOUT_24H":
        risk_gate = "BLOCK"
        gate_th = "🔴 BLOCK (เบรกก่อน — ตลาดผิดปกติ/ข่าวใหญ่ 24 ชม.)"
    elif (
        ood_status == "ELEVATED"
        or blk_status in ("YELLOW_CAUTION_72H", "HEADS_UP_7D")
        or (win_prob is not None and float(win_prob) < 55.0)
        or str(bias).upper() in ("MIXED", "FLAT", "NEUTRAL")
    ):
        risk_gate = "CAUTION"
        gate_th = "🟡 CAUTION (ระวัง/ลดขนาดไม้ — สัญญาณยังไม่เฉียบขาด)"
    else:
        risk_gate = "PASS"
        gate_th = "🟢 PASS (ผ่านเกณฑ์ความเสี่ยงเบื้องต้น)"

    h5 = (cone.get("horizons") or {}).get("5d") or {}
    h1 = (cone.get("horizons") or {}).get("1d") or {}

    facts = [
        f"Symbol: {sym} | Close: {close_px}",
        f"Consensus Bias: {bias} (Net Vote: {nv}%) | Grade: {grade.get('grade', '?')} ({grade.get('score', '?')}/100) | Regime: {grade.get('regime', '?')}",
        f"Bull Indicators ({len(longs)} shown): {', '.join(longs) if longs else 'None'}",
        f"Bear Indicators ({len(shorts)} shown): {', '.join(shorts) if shorts else 'None'}",
        f"Meta-Labeling Win Prob (5d): {win_prob}% (OOS Baseline Hit={meta.get('baseline_hit_rate_pct', '?')}%, Filtered Hit={meta.get('filtered_hit_rate_pct', '?')}%, ECE={meta.get('ece_pct', '?')}%)",
        f"FreqAI DI OOD Guard: DI={ood.get('di', '?')} Status={ood_status} ({ood.get('top_driver_th', '-')})",
        f"Event Blackout: {blk_status} ({blk.get('headline_event', 'None')})",
        f"Hard Quant Gate: {risk_gate}",
    ]
    if h1:
        facts.append(f"Calibrated 1d Cone (80%): {h1.get('low')} .. {h1.get('high')} (Mid {h1.get('mid')}, Empirical Cov={h1.get('empirical_coverage_pct')}%)")
    if h5:
        facts.append(f"Calibrated 5d Cone (80%): {h5.get('low')} .. {h5.get('high')} (Mid {h5.get('mid')}, Empirical Cov={h5.get('empirical_coverage_pct')}%)")
    if levels:
        facts.append(f"Levels: PDH={levels.get('pdh', '?')}, PDL={levels.get('pdl', '?')}, R1={levels.get('pivot_r1', '?')}, S1={levels.get('pivot_s1', '?')}, ATR14={levels.get('atr14', '?')}")
    if news:
        facts.append("Recent News: " + " | ".join(str(x.get("title", ""))[:90] for x in news[:3]))

    return {
        "symbol": sym,
        "close": close_px,
        "bias": bias,
        "net_vote": nv,
        "grade": grade,
        "meta": meta,
        "ood": ood,
        "h1": h1,
        "h5": h5,
        "blk": blk,
        "longs": longs,
        "shorts": shorts,
        "levels": levels,
        "risk_gate": risk_gate,
        "gate_th": gate_th,
        "packet_text": "\n".join(facts),
    }


def _deterministic_debate(pkt: dict[str, Any], note: str = "") -> dict[str, str]:
    sym = pkt["symbol"]
    longs_s = ", ".join(pkt["longs"]) if pkt["longs"] else "ยังไม่มีตัวหลักหนุนขึ้นชัดเจน"
    shorts_s = ", ".join(pkt["shorts"]) if pkt["shorts"] else "ยังไม่มีตัวหลักกดลงชัดเจน"
    meta = pkt["meta"]
    ood = pkt["ood"]
    h1, h5 = pkt["h1"], pkt["h5"]
    blk = pkt["blk"]
    lv = pkt["levels"]

    bull_lines = [
        f"• ฝั่งหนุนขึ้น ({sym}): สัญญาณขาขึ้นตอนนี้มาจาก {longs_s} (โหวตรวม {pkt['bias']} {pkt['net_vote'] if pkt['net_vote'] is not None else '?'}%)",
        (
            f"• โอกาสชนะตามสถิติย้อนหลัง (Meta-Prob): {meta.get('win_prob_pct', 'รอสัญญาณชัด')}% "
            f"(OOS Baseline {meta.get('baseline_hit_rate_pct', '?')}%, เกรด {pkt['grade'].get('grade', '?')})"
        ),
        (
            f"• กรอบเป้าระยะสั้น: 1 วัน {_fmt_px(h1.get('mid', pkt['close']))} (บนถึง {_fmt_px(h1.get('high', '?'))}) | "
            f"แนวต้านวัดได้ PDH={_fmt_px(lv.get('pdh', '?'))}"
            if h1 else f"• แนวต้านวัดได้: PDH={_fmt_px(lv.get('pdh', '?'))}, R1={_fmt_px(lv.get('pivot_r1', '?'))}"
        ),
    ]
    bear_lines = [
        f"• ฝั่งค้าน/จุดระวัง: อินดิเคเตอร์ที่ชี้ลงหรือค้านอยู่คือ {shorts_s} | สภาพตลาด: {pkt['grade'].get('regime', '?')}",
        f"• ตัวจับตลาดเพี้ยน (FreqAI DI): {ood.get('di', '?')} [{ood.get('status', 'NORMAL')}] | อีเวนต์ข่าวใหญ่: {blk.get('status', 'CLEAR')} ({blk.get('headline_event', 'None')})",
        (
            f"• ความเสี่ยงกรอบล่าง (80% Conformal): 1 วันหลุดได้ถึง {_fmt_px(h1.get('low', '?'))} / 5 วัน {_fmt_px(h5.get('low', '?'))} "
            f"| แนวรับ PDL={_fmt_px(lv.get('pdl', '?'))}"
            if h5 else f"• แนวรับที่ต้องระวังหลุด: PDL={_fmt_px(lv.get('pdl', '?'))}, S1={_fmt_px(lv.get('pivot_s1', '?'))}"
        ),
    ]
    judge_lines = [
        f"• ประตูกฎเหล็ก (CGX Risk Gate): {pkt['gate_th']}",
        f"• สรุปคนทั่วไป: {( 'ยังไม่ควรผลีผลาม' if pkt['risk_gate'] != 'PASS' else 'สัญญาณฝั่งหลักยังประคองได้ แต่ต้องตั้ง Stop Loss 2×ATR เสมอ' )}",
        f"• กฎคุมเกม: PAPER / OBSERVATION ONLY — ตรวจความสอดคล้องของ Meta-Prob >=55% และอย่าเกินงบเสี่ยง 1%/ไม้" + (f" ({note})" if note else ""),
    ]
    return {
        "bull_case": "\n".join(bull_lines),
        "bear_case": "\n".join(bear_lines),
        "judge_verdict": "\n".join(judge_lines),
    }


def run_bull_bear_debate(
    symbol: str = "BTC",
    provider: str = "gemini",
    root: Path = ROOT,
    key: str | None = None,
) -> dict[str, Any]:
    """Pillar 3: 3-Agent Bull vs Bear vs Risk Judge Debate with CGX Risk Gate."""
    pkt = _build_symbol_packet(symbol, root=root)
    g_key = (key or "").strip() or os.environ.get("GEMINI_API_KEY", "").strip() or ask._load_key("GEMINI_API_KEY", "gemini_key")

    mode = "deterministic_quant"
    sections: dict[str, str] | None = None

    if provider == "gemini" and g_key:
        pkt_txt = pkt["packet_text"]
        try:
            bull_prompt = (
                f"ข้อมูลล่าสุดของ {pkt['symbol']}:\n{pkt_txt}\n\n"
                "หน้าที่ของคุณคือ **Bull Researcher (ฝ่ายมองบวก)** — เขียนเหตุผลสนับสนุนโอกาสขึ้นหรือจุดแข็งสั้น ๆ 3 ข้อภาษาไทย "
                "อ้างอิงเฉพาะตัวเลขที่มีด้านบน ห้ามแต่งตัวเลขใหม่ และห้ามแนะนำซื้อขาย"
            )
            bull_case = ask.call_gemini_native(g_key, "gemini-flash-latest", ask.SYSTEM_RULES, bull_prompt, timeout=30).strip()

            bear_prompt = (
                f"ข้อมูลล่าสุดของ {pkt['symbol']}:\n{pkt_txt}\n\n"
                f"ข้ออ้างฝั่ง Bull:\n{bull_case}\n\n"
                "หน้าที่ของคุณคือ **Bear Researcher / Devil's Advocate (ฝ่ายจับผิดจุดเสี่ยง)** — โจมตีข้ออ้าง Bull และชี้กับดัก "
                "(เช่น อินดิเคเตอร์ที่สวนทาง, Meta-Prob, DI OOD, Blackout, แนวรับล่าง) สั้น ๆ 3 ข้อภาษาไทย อ้างอิงเฉพาะข้อมูลที่มี"
            )
            bear_case = ask.call_gemini_native(g_key, "gemini-flash-latest", ask.SYSTEM_RULES, bear_prompt, timeout=30).strip()

            judge_prompt = (
                f"ข้อมูลล่าสุดของ {pkt['symbol']}:\n{pkt_txt}\n\n"
                f"Bull Case:\n{bull_case}\n\nBear Case:\n{bear_case}\n\n"
                f"คำตัดสินจากกฎเหล็ก (CGX Hard Gate): {pkt['gate_th']}\n\n"
                "หน้าที่ของคุณคือ **Risk Judge** — สรุปผลตัดสินให้คนทั่วไปเข้าใจง่ายใน 3 บรรทัดภาษาไทย: "
                "1) สถานะเกต (PASS/CAUTION/BLOCK สอดคล้องกับ CGX Hard Gate) "
                "2) เงื่อนไขที่ต้องระวัง/จุดเสียทรง (Invalidation) "
                "3) สรุปสั้น 1-2 ประโยคสำหรับมือใหม่ (เน้น Observation เท่านั้น)"
            )
            judge_verdict = ask.call_gemini_native(g_key, "gemini-flash-latest", ask.SYSTEM_RULES, judge_prompt, timeout=30).strip()
            sections = {"bull_case": bull_case, "bear_case": bear_case, "judge_verdict": judge_verdict}
            mode = "gemini_3agent"
        except urllib.error.HTTPError as exc:
            sections = _deterministic_debate(pkt, note=f"Gemini API คิวแน่น HTTP {exc.code} — สลับใช้ Quant Rules อัตโนมัติ")
        except Exception as exc:                                    # noqa: BLE001
            sections = _deterministic_debate(pkt, note=f"Gemini ชั่วคราว {type(exc).__name__} — สลับใช้ Quant Rules อัตโนมัติ")
    else:
        sections = _deterministic_debate(pkt)

    hdr_mode = "🤖 Gemini 3-Agent AI Debate" if mode == "gemini_3agent" else "🧮 Deterministic Quant Debate (฿0)"
    formatted = (
        f"⚔️ Bull vs Bear Debate — {pkt['symbol']} @ {_fmt_px(pkt['close'])}\n"
        f"โหมด: {hdr_mode} | Gate: {pkt['gate_th']}\n\n"
        f"🐂 ฝ่าย Bull (มองโอกาส):\n{sections['bull_case']}\n\n"
        f"🐻 ฝ่าย Bear (จับผิดความเสี่ยง):\n{sections['bear_case']}\n\n"
        f"⚖️ Risk Judge (ข้อสรุป):\n{sections['judge_verdict']}\n\n"
        "⚠️ PAPER / OBSERVATION ONLY (ไม่ใช่คำแนะนำลงทุน)"
    )
    return {
        "symbol": pkt["symbol"],
        "mode": mode,
        "risk_gate": pkt["risk_gate"],
        "bull_case": sections["bull_case"],
        "bear_case": sections["bear_case"],
        "judge_verdict": sections["judge_verdict"],
        "formatted_telegram": formatted,
    }


def format_telegram_prob_and_ood(intel: dict[str, Any], sym: str = "") -> str:
    """Format Pillar 1 (Walk-Forward Meta-Prob + ECE) & Pillar 2 (FreqAI DI OOD Guard) for Telegram."""
    mp = (intel.get("meta_probability") or {}).get("assets") or {}
    od = (intel.get("ood_dissimilarity") or {}).get("assets") or {}
    sym_u = sym.strip().upper()
    syms = [sym_u] if (sym_u and (sym_u in mp or sym_u in od)) else list(dict.fromkeys(list(mp.keys()) + list(od.keys())))
    if not syms:
        return "ยังไม่มีข้อมูล Meta-Probability / DI (รัน scripts/quant_intelligence.py ก่อน)"

    lines = [
        "🎲 โอกาสถูกจริง (Walk-Forward Meta-Prob) + 🛡️ จับตลาดเพี้ยน (FreqAI DI)",
        "⚠️ คำนวณแบบห้ามเห็นอนาคต + หักค่าธรรมเนียม (PAPER ONLY)",
        "",
    ]
    for s in syms:
        m = mp.get(s) or {}
        d = od.get(s) or {}
        wp = m.get("win_prob_pct")
        wp_s = f"{wp:.1f}%" if wp is not None else "FLAT"
        pass_tag = "✅" if m.get("pass_filter") else ("⚪" if m.get("direction") == "FLAT" else "⚠️<55%")
        di_val = d.get("di", "?")
        di_st = d.get("status", "NORMAL")
        di_ic = "⛔" if di_st == "OUTLIER_BLOCK" else ("🟡" if di_st == "ELEVATED" else "🟢")
        filt_hit = m.get("filtered_hit_rate_pct")
        filt_s = f"{filt_hit:.1f}% (n={m.get('filtered_n', 0)})" if filt_hit is not None else "n=0"
        lines.append(
            f"• {s} [{m.get('direction', '?')}]: โอกาสถูก {wp_s} {pass_tag} | "
            f"OOS แม่นเดิม {m.get('baseline_hit_rate_pct', '?')}% → คัดแล้ว {filt_s} (ECE {m.get('ece_pct', '?')}%) | "
            f"{di_ic} DI={di_val} ({di_st})"
        )
    if sym_u and sym_u in od:
        lines.append("")
        lines.append(f"🔍 รายละเอียด {sym_u}: {od[sym_u].get('note_th', '')}")
    return "\n".join(lines)


def format_telegram_cone(intel: dict[str, Any], sym: str = "BTC") -> str:
    """Format Pillar 4 Calibrated Split-Conformal Price Cones for Telegram."""
    sym_u = (sym.strip().split()[0].upper() if sym.strip() else "BTC")
    cones = (intel.get("price_cones") or {}).get("assets") or {}
    c_entry = cones.get(sym_u)
    if not c_entry:
        avail = ", ".join(cones.keys()) or "SPY, BTC, ETH, GOLD, EURUSD"
        return f"ยังไม่มีกรอบราคาคาดการณ์สำหรับ {sym_u} (ลอง: {avail})"
    hs = c_entry.get("horizons") or {}
    lines = [
        f"📐 กรอบราคาคาดการณ์ปรับเทียบสถิติ (80% Conformal Cone) — {sym_u} @ {_fmt_px(c_entry.get('close', '?'))}",
        "⚠️ กรอบความน่าจะเป็นจากสถิติย้อนหลัง 250 วัน — ไม่ใช่เป้าราคาตายตัว",
        "",
    ]
    for hk in ("1d", "5d"):
        h = hs.get(hk)
        if not h:
            continue
        cov = h.get("empirical_coverage_pct")
        cov_s = f"{cov:.1f}%" if cov is not None else "?"
        lines.append(
            f"• อีก {hk}: ล่าง {_fmt_px(h['low'])} ({h['low_pct']:+.2f}%) | กลาง {_fmt_px(h['mid'])} ({h['mid_pct']:+.2f}%) | "
            f"บน {_fmt_px(h['high'])} ({h['high_pct']:+.2f}%) [คุมจริงย้อนหลัง {cov_s}, n={h.get('n_eval', 0)}]"
        )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Quant Alpha v2 (4 Research Pillars)")
    ap.add_argument("--dry-run", action="store_true", help="Compute 4 pillars without writing files")
    ap.add_argument("--debate", default="", help="Run 3-agent Bull vs Bear debate for SYMBOL")
    ap.add_argument("--provider", choices=["gemini", "none"], default="none")
    args = ap.parse_args(argv)

    if args.debate:
        res = run_bull_bear_debate(symbol=args.debate, provider=args.provider, root=ROOT)
        print(res["formatted_telegram"])
        return 0

    meta = compute_walk_forward_meta_probability(root=ROOT)
    di = compute_dissimilarity_index(root=ROOT)
    cones = compute_calibrated_price_cones(root=ROOT)
    print(
        f"ALPHA V2 OK: meta_assets={len(meta['assets'])} "
        f"di_assets={len(di['assets'])} (blocked={di['blocked_assets']}) "
        f"cone_assets={len(cones['assets'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
