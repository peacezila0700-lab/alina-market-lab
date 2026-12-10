#!/usr/bin/env python3
"""ALINA Pro v5 Pillar 2: Institutional Quant, Regimes, HRP Portfolio, Super-Bots & Anti-Overfit Audits.

Strictly causal (zero look-ahead), deterministic offline math over local repo history,
preserving all legacy invariants (`BUILTIN_REAL=20`, `n_indicators=50`) by keeping
the 3 Institutional Super-Bots isolated in `data/pro/quant_alpha_v5.json` (< 120 KB).
"""
from __future__ import annotations

import itertools
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy.cluster.hierarchy import fcluster, leaves_list, linkage
from scipy.spatial.distance import squareform
from scipy.stats import kurtosis as scipy_kurtosis
from scipy.stats import norm, skew as scipy_skew

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402

OUT_PATH = ROOT / "data" / "pro" / "quant_alpha_v5.json"

CORE_ASSETS: tuple[str, ...] = ("BTC", "ETH", "GOLD", "SPY", "EURUSD")
PAIR_DEFS: list[tuple[str, str]] = [
    ("ETH", "BTC"),
    ("GOLD", "SILVER"),
    ("GOLD", "SPY"),
    ("NASDAQ100", "SP500"),
    ("TLT", "SPY"),
    ("COPPER", "GOLD"),
]


def _load_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        obj = json.loads(path.read_text(encoding="utf-8"))
        return obj if isinstance(obj, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def _load_asset_df(root: Path, sym: str, arena: dict[str, Any] | None = None) -> pd.DataFrame:
    p = root / "data" / "universe" / f"{sym}.csv"
    if p.exists():
        try:
            df = load_ohlc(p)
            if not df.empty:
                return df
        except Exception:  # noqa: BLE001
            pass
    if arena is None:
        arena = _load_json(root / "data" / "indicator_alerts" / "indicator_arena.json")
    blk = (arena.get("by_asset") or {}).get(sym) or {}
    dates = blk.get("dates") or []
    closes = blk.get("closes") or []
    if len(dates) >= 30 and len(dates) == len(closes):
        try:
            idx = pd.to_datetime(dates, utc=True)
            c = pd.Series(closes, index=idx, dtype=float)
            o = c.shift(1).bfill()
            h = np.maximum(o, c) * 1.005
            l = np.minimum(o, c) * 0.995
            return pd.DataFrame({"open": o, "high": h, "low": l, "close": c}, index=idx)
        except Exception:  # noqa: BLE001
            pass
    return pd.DataFrame()


def _wilder_atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    prev_c = df["close"].astype(float).shift(1)
    tr = pd.concat(
        [high - low, (high - prev_c).abs(), (low - prev_c).abs()],
        axis=1,
    ).max(axis=1)
    return tr.ewm(alpha=1.0 / n, min_periods=n, adjust=False).mean()


def _sharpe_ann(ret: np.ndarray, ppy: float = 252.0) -> float:
    if len(ret) < 5:
        return 0.0
    sd = float(np.std(ret, ddof=1))
    if sd <= 1e-12 or not math.isfinite(sd):
        return 0.0
    return float(np.mean(ret) / sd * math.sqrt(ppy))


def _max_dd_pct(eq: np.ndarray) -> float:
    if len(eq) < 2:
        return 0.0
    peak = np.maximum.accumulate(eq)
    dd = (eq / np.maximum(peak, 1e-12) - 1.0) * 100.0
    return float(np.min(dd))


# ---------------------------------------------------------------------------
# 1. DSR (N=50) & CSCV 6-slice PBO over Arena returns
# ---------------------------------------------------------------------------


def _compute_dsr_and_pbo(arena: dict[str, Any]) -> dict[str, Any]:
    by_asset = arena.get("by_asset") or {}
    overall = arena.get("overall_leaderboard") or []
    meta_map = {str(r.get("indicator")): r for r in overall}

    # Build (T, N) portfolio daily return matrix across the 5 core assets
    ind_curves: dict[str, list[np.ndarray]] = {}
    for sym in CORE_ASSETS:
        asset_blk = by_asset.get(sym) or {}
        for row in asset_blk.get("indicators") or []:
            name = str(row.get("indicator", ""))
            eq = np.asarray(row.get("equity_curve") or [], dtype=float)
            if name and len(eq) >= 30:
                r = eq[1:] / np.maximum(eq[:-1], 1e-9) - 1.0
                ind_curves.setdefault(name, []).append(r)

    names = sorted(ind_curves.keys())
    if not names:
        return {
            "n_trials": 50,
            "sr0_threshold_ann": 0.0,
            "n_stat_sig_dsr_95": 0,
            "pbo_cscv": {"n_slices": 6, "n_combos": 20, "pbo_pct": 50.0, "median_oos_rank_pct": 50.0, "verdict": "NO_DATA"},
            "dsr_leaderboard": [],
            "_all_dsr": {},
            "ret_matrix": np.zeros((0, 0)),
            "names": [],
        }

    min_t = min(min(len(arr) for arr in ind_curves[n]) for n in names)
    mat = np.zeros((min_t, len(names)), dtype=float)
    for j, name in enumerate(names):
        stacked = np.vstack([arr[-min_t:] for arr in ind_curves[name]])
        mat[:, j] = np.mean(stacked, axis=0)

    n_trials = max(50, len(names))
    # Asset-class-aware annualization: Crypto trades 365d/yr, TradFi (GOLD/SPY/EURUSD) trades 252d/yr
    crypto_syms = {"BTC", "ETH", "SOL", "BNB"}
    present_syms = [s for s in CORE_ASSETS if (by_asset.get(s) or {}).get("indicators")]
    ppy = float(np.mean([365.0 if s in crypto_syms else 252.0 for s in present_syms])) if present_syms else 297.2
    bar_srs = []
    ann_srs = []
    for j in range(len(names)):
        r = mat[:, j]
        sd = float(np.std(r, ddof=1))
        sr_b = float(np.mean(r) / sd) if sd > 1e-12 else 0.0
        bar_srs.append(sr_b)
        ann_srs.append(sr_b * math.sqrt(ppy))

    sr_var_bar = float(np.var(bar_srs, ddof=1)) if len(bar_srs) > 1 else 0.0
    emc = 0.5772156649
    z1 = float(norm.ppf(1.0 - 1.0 / n_trials))
    z2 = float(norm.ppf(1.0 - 1.0 / (n_trials * math.e)))
    sr0_bar = math.sqrt(max(sr_var_bar, 1e-9)) * ((1.0 - emc) * z1 + emc * z2)
    sr0_ann = sr0_bar * math.sqrt(ppy)

    dsr_rows: list[dict[str, Any]] = []
    for j, name in enumerate(names):
        r = mat[:, j]
        sr_b = bar_srs[j]
        sk = float(scipy_skew(r, bias=False)) if len(r) > 5 else 0.0
        ku_raw = float(scipy_kurtosis(r, fisher=False, bias=False)) if len(r) > 5 else 3.0
        denom_sq = max(1e-6, 1.0 - sk * sr_b + ((max(ku_raw, 1.0) - 1.0) / 4.0) * (sr_b ** 2))
        z_dsr = ((sr_b - sr0_bar) * math.sqrt(max(len(r) - 1, 1))) / math.sqrt(denom_sq)
        dsr_val = float(norm.cdf(z_dsr))
        m = meta_map.get(name, {})
        dsr_rows.append(
            {
                "indicator": name,
                "group": m.get("group", ""),
                "tier": m.get("tier", "C"),
                "elo": round(float(m.get("elo", 1000.0)), 1),
                "mean_net_ret_pct": round(float(m.get("mean_net_ret_pct", 0.0)), 2),
                "sr_ann": round(ann_srs[j], 3),
                "skew": round(sk, 2),
                "kurt_raw": round(ku_raw, 2),
                "dsr": round(dsr_val, 4),
                "dsr_pct": round(dsr_val * 100.0, 1),
                "prob_sig_95": bool(dsr_val >= 0.95),
            }
        )

    dsr_rows.sort(key=lambda x: (x["dsr"], x["sr_ann"]), reverse=True)
    for idx, r in enumerate(dsr_rows, start=1):
        r["dsr_rank"] = idx

    # CSCV 6-slice PBO
    n_slices = 6
    slice_len = min_t // n_slices
    pbo_pct = 50.0
    median_rank_pct = 50.0
    n_combos = 0
    if slice_len >= 10:
        slices = [mat[i * slice_len : (i + 1) * slice_len, :] for i in range(n_slices)]
        logits: list[float] = []
        oos_ranks_pct: list[float] = []
        overfit_hits = 0
        for is_idx in itertools.combinations(range(n_slices), n_slices // 2):
            oos_idx = [i for i in range(n_slices) if i not in is_idx]
            is_mat = np.vstack([slices[i] for i in is_idx])
            oos_mat = np.vstack([slices[i] for i in oos_idx])
            is_sr = np.mean(is_mat, axis=0) / np.maximum(np.std(is_mat, axis=0, ddof=1), 1e-9)
            oos_sr = np.mean(oos_mat, axis=0) / np.maximum(np.std(oos_mat, axis=0, ddof=1), 1e-9)
            winner = int(np.argmax(is_sr))
            order = np.argsort(oos_sr)
            rank_1based = int(np.where(order == winner)[0][0]) + 1
            omega = rank_1based / (len(names) + 1.0)
            omega_clamped = min(max(omega, 1e-4), 1.0 - 1e-4)
            logits.append(math.log(omega_clamped / (1.0 - omega_clamped)))
            oos_ranks_pct.append(omega * 100.0)
            if omega <= 0.5:
                overfit_hits += 1
            n_combos += 1
        if n_combos > 0:
            pbo_pct = round(100.0 * overfit_hits / n_combos, 1)
            median_rank_pct = round(float(np.median(oos_ranks_pct)), 1)

    pbo_verdict = (
        "ROBUST_LOW_OVERFIT" if pbo_pct < 25.0 else
        "MODERATE_CAUTION" if pbo_pct < 45.0 else
        "HIGH_OVERFIT_RISK"
    )
    return {
        "n_trials": n_trials,
        "sr0_threshold_ann": round(sr0_ann, 3),
        "n_stat_sig_dsr_95": sum(1 for r in dsr_rows if r["prob_sig_95"]),
        "pbo_cscv": {
            "n_slices": n_slices,
            "n_combos": n_combos,
            "pbo_pct": pbo_pct,
            "median_oos_rank_pct": median_rank_pct,
            "verdict": pbo_verdict,
        },
        "dsr_leaderboard": dsr_rows[:20],
        "_all_dsr": {r["indicator"]: r for r in dsr_rows},
        "ret_matrix": mat,
        "names": names,
    }


# ---------------------------------------------------------------------------
# 2. Triple-Barrier Labeling (+2xATR TP / -1.5xATR SL / 10d horizon)
# ---------------------------------------------------------------------------


def _compute_triple_barrier(frames: dict[str, pd.DataFrame]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    tp_m, sl_m, horizon = 2.0, 1.5, 10
    for sym, df in frames.items():
        if len(df) < 60:
            continue
        sub = df.tail(265).copy()
        atr = _wilder_atr(sub, 14)
        c = sub["close"].astype(float).values
        h = sub["high"].astype(float).values
        l = sub["low"].astype(float).values
        a = atr.values
        tp_cnt = sl_cnt = time_cnt = 0
        rets: list[float] = []
        for t in range(20, len(sub) - horizon):
            if not math.isfinite(a[t]) or a[t] <= 0 or c[t] <= 0:
                continue
            upper = c[t] + tp_m * a[t]
            lower = c[t] - sl_m * a[t]
            hit = 0
            ret = (c[t + horizon] - c[t]) / c[t]
            for k in range(1, horizon + 1):
                hit_sl = l[t + k] <= lower
                hit_tp = h[t + k] >= upper
                if hit_sl and hit_tp:
                    hit = -1
                    ret = (lower - c[t]) / c[t]
                    break
                if hit_sl:
                    hit = -1
                    ret = (lower - c[t]) / c[t]
                    break
                if hit_tp:
                    hit = 1
                    ret = (upper - c[t]) / c[t]
                    break
            if hit > 0:
                tp_cnt += 1
            elif hit < 0:
                sl_cnt += 1
            else:
                time_cnt += 1
            rets.append(ret * 100.0)
        tot = max(1, tp_cnt + sl_cnt + time_cnt)
        last_c = float(c[-1])
        last_a = float(a[-1]) if math.isfinite(a[-1]) and a[-1] > 0 else last_c * 0.02
        out[sym] = {
            "tp_atr_mult": tp_m,
            "sl_atr_mult": sl_m,
            "horizon_days": horizon,
            "n_samples": tp_cnt + sl_cnt + time_cnt,
            "tp_hit_pct": round(100.0 * tp_cnt / tot, 1),
            "sl_hit_pct": round(100.0 * sl_cnt / tot, 1),
            "time_exit_pct": round(100.0 * time_cnt / tot, 1),
            "avg_barrier_ret_pct": round(float(np.mean(rets)) if rets else 0.0, 2),
            "current_barriers": {
                "date": str(sub.index[-1])[:10],
                "close": round(last_c, 4),
                "atr14": round(last_a, 4),
                "tp_price": round(last_c + tp_m * last_a, 4),
                "sl_price": round(last_c - sl_m * last_a, 4),
                "tp_pct": round(100.0 * (tp_m * last_a) / max(last_c, 1e-9), 2),
                "sl_pct": round(-100.0 * (sl_m * last_a) / max(last_c, 1e-9), 2),
            },
        }
    return out


# ---------------------------------------------------------------------------
# 3. Parameter Stability Plateau, Regime Concentration & Cost Breakeven
# ---------------------------------------------------------------------------


def _eval_causal_pos_return(df: pd.DataFrame, pos_sig: np.ndarray, sym: str, cost_mult: float = 1.0) -> tuple[float, np.ndarray]:
    o = df["open"].astype(float).values
    if len(o) < 5:
        return 0.0, np.ones(len(o)) * 10000.0
    cm = cost_model_for_symbol(sym).scaled(cost_mult)
    one_way = cm.one_way_cost
    pos = np.clip(pos_sig.astype(float), -1.0, 1.0)
    # Causal next-bar-open: signal at bar t enters at open[t+1] -> holds bar return open[t+2]/open[t+1] - 1
    held = np.concatenate([[0.0], pos[:-1]])
    eq = np.ones(len(o), dtype=float) * 10000.0
    prev = 0.0
    for t in range(1, len(o)):
        turn = abs(held[t] - prev)
        bar_r = (o[t] / max(o[t - 1], 1e-12) - 1.0) * held[t]
        cost = turn * one_way
        if held[t] < 0 and cm.short_borrow_annual_bps > 0:
            cost += abs(held[t]) * (cm.short_borrow_annual_bps / 1e4) / 252.0
        eq[t] = eq[t - 1] * max(0.01, 1.0 + bar_r - cost)
        prev = held[t]
    return float((eq[-1] / eq[0] - 1.0) * 100.0), eq


def _compute_robustness_audit(
    frames: dict[str, pd.DataFrame],
    arena: dict[str, Any],
    dsr_by_ind: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    # 3A: Parameter Stability Plateau (EMA 10..14 / 22..30 & RSI 11..17)
    fast_grid = [10, 11, 12, 13, 14]
    slow_grid = [22, 24, 26, 28, 30]
    rsi_grid = [11, 13, 14, 15, 17]
    ema_rets: list[float] = []
    rsi_rets: list[float] = []
    per_asset_plateau: dict[str, Any] = {}

    for sym, df in frames.items():
        if len(df) < 220:
            continue
        sub = df.tail(220).copy()
        c = sub["close"].astype(float)
        a_ema: list[float] = []
        center_ema = 0.0
        for f in fast_grid:
            for s in slow_grid:
                ef = c.ewm(span=f, adjust=False).mean()
                es = c.ewm(span=s, adjust=False).mean()
                sig = np.where(ef > es, 1.0, -1.0)
                ret, _ = _eval_causal_pos_return(sub.iloc[-180:], sig[-180:], sym, 1.0)
                a_ema.append(ret)
                if f == 12 and s == 26:
                    center_ema = ret
        a_rsi: list[float] = []
        center_rsi = 0.0
        delta = c.diff()
        for p in rsi_grid:
            gain = delta.clip(lower=0.0).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
            loss = (-delta.clip(upper=0.0)).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
            rs = gain / loss.replace(0.0, np.nan)
            rsi = (100.0 - 100.0 / (1.0 + rs)).fillna(50.0)
            sig = np.where(rsi > 52.0, 1.0, np.where(rsi < 48.0, -1.0, 0.0))
            ret, _ = _eval_causal_pos_return(sub.iloc[-180:], sig[-180:], sym, 1.0)
            a_rsi.append(ret)
            if p == 14:
                center_rsi = ret
        pos_pct = 100.0 * sum(1 for x in a_ema if x > 0) / max(1, len(a_ema))
        ema_sd = float(np.std(a_ema))
        ema_mean = float(np.mean(a_ema))
        plateau_s = max(0.0, min(100.0, pos_pct * 0.7 + (30.0 - min(30.0, ema_sd * 0.8))))
        per_asset_plateau[sym] = {
            "ema_center_ret_pct": round(center_ema, 2),
            "ema_neighbor_mean_pct": round(ema_mean, 2),
            "ema_neighbor_min_pct": round(min(a_ema), 2),
            "ema_neighbor_max_pct": round(max(a_ema), 2),
            "ema_grid_positive_pct": round(pos_pct, 1),
            "rsi_center_ret_pct": round(center_rsi, 2),
            "rsi_neighbor_min_pct": round(min(a_rsi), 2),
            "rsi_neighbor_max_pct": round(max(a_rsi), 2),
            "plateau_score": round(plateau_s, 1),
        }
        ema_rets.extend(a_ema)
        rsi_rets.extend(a_rsi)

    ema_pos = 100.0 * sum(1 for x in ema_rets if x > 0) / max(1, len(ema_rets))
    rsi_pos = 100.0 * sum(1 for x in rsi_rets if x > 0) / max(1, len(rsi_rets))
    overall_plateau = round(float(np.mean([v["plateau_score"] for v in per_asset_plateau.values()])) if per_asset_plateau else 50.0, 1)

    # 3B: Regime Concentration Audit & Cost Breakeven Multiplier from Arena 50 indicators
    by_asset = arena.get("by_asset") or {}
    conc_map: dict[str, dict[str, Any]] = {}
    ind_acc: dict[str, dict[str, list[float]]] = {}
    for sym in CORE_ASSETS:
        for row in (by_asset.get(sym) or {}).get("indicators") or []:
            name = str(row.get("indicator", ""))
            eq = np.asarray(row.get("equity_curve") or [], dtype=float)
            if not name or len(eq) < 20:
                continue
            pnl_days = np.diff(eq)
            net_pnl = float(eq[-1] - eq[0])
            gross_ret = float(row.get("gross_ret_pct", row.get("net_ret_pct", 0.0)))
            drag = float(row.get("cost_drag_pct", 0.0))
            if net_pnl > 1.0:
                top5_pnl = float(np.sum(np.sort(pnl_days)[-5:]))
                top1_pnl = float(np.max(pnl_days))
                top5_share = min(200.0, max(0.0, 100.0 * top5_pnl / net_pnl))
                top1_share = min(150.0, max(0.0, 100.0 * top1_pnl / net_pnl))
                ex_top5_pct = ((net_pnl - top5_pnl) / max(eq[0], 1e-9)) * 100.0
            else:
                top5_share = 0.0
                top1_share = 0.0
                ex_top5_pct = float(row.get("net_ret_pct", 0.0))
            be_mult = min(10.0, max(0.0, gross_ret / drag)) if drag > 0.05 and gross_ret > 0 else (10.0 if gross_ret > 0 else 0.0)
            slot = ind_acc.setdefault(name, {"top5": [], "top1": [], "ex5": [], "net": [], "gross": [], "drag": [], "be": []})
            slot["top5"].append(top5_share)
            slot["top1"].append(top1_share)
            slot["ex5"].append(ex_top5_pct)
            slot["net"].append(float(row.get("net_ret_pct", 0.0)))
            slot["gross"].append(gross_ret)
            slot["drag"].append(drag)
            slot["be"].append(be_mult)

    conc_list: list[dict[str, Any]] = []
    cost_sweep_top: list[dict[str, Any]] = []
    n_lucky = 0
    for name, s in ind_acc.items():
        net_m = float(np.mean(s["net"]))
        gross_m = float(np.mean(s["gross"]))
        drag_m = float(np.mean(s["drag"]))
        top5_m = float(np.mean(s["top5"]))
        top1_m = float(np.mean(s["top1"]))
        ex5_m = float(np.mean(s["ex5"]))
        be_m = min(10.0, gross_m / drag_m) if drag_m > 0.05 and gross_m > 0 else (10.0 if gross_m > 0 else 0.0)
        lucky = bool(net_m > 0.0 and (top5_m >= 70.0 or ex5_m < 0.0))
        if lucky:
            n_lucky += 1
        entry = {
            "indicator": name,
            "mean_net_ret_pct": round(net_m, 2),
            "ex_top5_days_ret_pct": round(ex5_m, 2),
            "top5_days_profit_share_pct": round(top5_m, 1),
            "top1_day_profit_share_pct": round(top1_m, 1),
            "lucky_spike": lucky,
            "breakeven_cost_mult": round(be_m, 2),
        }
        conc_map[name] = entry
        conc_list.append(entry)

    conc_list.sort(key=lambda x: x["mean_net_ret_pct"], reverse=True)
    for row in conc_list[:15]:
        name = row["indicator"]
        s = ind_acc[name]
        g = float(np.mean(s["gross"]))
        d = float(np.mean(s["drag"]))
        cost_sweep_top.append(
            {
                "indicator": name,
                "breakeven_mult": row["breakeven_cost_mult"],
                "cost_drag_1x_pct": round(d, 2),
                "ret_by_mult": {
                    f"{m}x": round(g - m * d, 2) for m in (1, 2, 3, 4, 5)
                },
            }
        )

    return {
        "parameter_plateau": {
            "overall_plateau_score": overall_plateau,
            "ema_grid_positive_pct": round(ema_pos, 1),
            "rsi_grid_positive_pct": round(rsi_pos, 1),
            "by_asset": per_asset_plateau,
        },
        "regime_concentration": {
            "n_lucky_spike_flags": n_lucky,
            "top_indicators": conc_list[:20],
            "flagged_lucky_spikes": [r for r in conc_list if r["lucky_spike"]][:10],
            "_by_ind": conc_map,
        },
        "cost_breakeven": {
            "multipliers": ["1x", "2x", "3x", "4x", "5x"],
            "top_indicators": cost_sweep_top,
        },
    }


# ---------------------------------------------------------------------------
# 4. Causal 3-State HMM, Hurst Router, Kalman 1D, Pairs Cointegration
# ---------------------------------------------------------------------------


def _causal_hmm_3state(df: pd.DataFrame) -> dict[str, Any]:
    """Strictly causal Bayesian Forward Filter over 3 Gaussian states initialized on warmup window."""
    c = df["close"].astype(float)
    r1 = np.log(c / c.shift(1)).fillna(0.0)
    f_ret20 = c.pct_change(20).fillna(0.0) * 100.0
    f_vol10 = r1.rolling(10, min_periods=5).std().fillna(0.01) * math.sqrt(252.0) * 100.0
    f_ret5 = c.pct_change(5).fillna(0.0) * 100.0

    # Warm-up stats computed strictly on initial prefix before evaluation window (never uses last 180 bars for thresholds)
    n_tot = len(df)
    split = max(60, n_tot - 180)
    warm_r20 = f_ret20.iloc[:split].values
    warm_v10 = f_vol10.iloc[:split].values
    warm_r5 = f_ret5.iloc[:split].values

    v_med = float(np.nanmedian(warm_v10)) if len(warm_v10) else 20.0
    v_hi = float(np.nanpercentile(warm_v10, 82)) if len(warm_v10) >= 20 else max(v_med * 1.6, 35.0)
    v_sd = max(2.0, float(np.nanstd(warm_v10)))
    r20_p65 = float(np.nanpercentile(warm_r20, 65)) if len(warm_r20) >= 20 else 2.5
    r20_sd = max(1.5, float(np.nanstd(warm_r20)))
    r5_sd = max(1.0, float(np.nanstd(warm_r5)))

    # 3 states: BULL_CALM, SIDEWAYS_CHOP, HIGH_VOL_CRISIS
    means = np.array(
        [
            [max(1.5, r20_p65), max(1.0, v_med * 0.8), 0.8],
            [0.0, v_med, 0.0],
            [-max(2.0, r20_sd), max(v_hi, v_med * 1.45), -1.2],
        ],
        dtype=float,
    )
    scales = np.array(
        [
            [r20_sd * 0.9, v_sd * 0.8, r5_sd * 0.9],
            [r20_sd * 0.7, v_sd * 0.7, r5_sd * 0.7],
            [r20_sd * 1.4, v_sd * 1.3, r5_sd * 1.4],
        ],
        dtype=float,
    )
    trans = np.array(
        [
            [0.92, 0.06, 0.02],
            [0.05, 0.90, 0.05],
            [0.02, 0.07, 0.91],
        ],
        dtype=float,
    )
    p = np.array([0.34, 0.36, 0.30], dtype=float)
    state_names = ("BULL_CALM", "SIDEWAYS_CHOP", "HIGH_VOL_CRISIS")
    switches = 0
    prev_dom = int(np.argmax(p))
    probs_last = p.copy()

    obs = np.column_stack([f_ret20.values, f_vol10.values, f_ret5.values])
    start_idx = max(20, split - 60)
    for t in range(start_idx, n_tot):
        x = obs[t]
        p_pred = p @ trans
        log_lik = -0.5 * np.sum(((x - means) / scales) ** 2 + 2.0 * np.log(scales), axis=1)
        log_lik -= np.max(log_lik)
        lik = np.exp(log_lik)
        unnorm = p_pred * np.maximum(lik, 1e-12)
        s = float(np.sum(unnorm))
        p = unnorm / s if s > 0 else np.array([1 / 3, 1 / 3, 1 / 3])
        dom = int(np.argmax(p))
        if t >= max(start_idx + 1, n_tot - 180) and dom != prev_dom:
            switches += 1
        prev_dom = dom
        probs_last = p.copy()

    # Exact rounding sum to 1.000
    r_p = [round(float(probs_last[0]), 4), round(float(probs_last[1]), 4), round(float(probs_last[2]), 4)]
    r_p[int(np.argmax(r_p))] = round(1.0 - (sum(r_p) - r_p[int(np.argmax(r_p))]), 4)
    dom_idx = int(np.argmax(r_p))
    return {
        "BULL_CALM": r_p[0],
        "SIDEWAYS_CHOP": r_p[1],
        "HIGH_VOL_CRISIS": r_p[2],
        "dominant_state": state_names[dom_idx],
        "confidence_pct": round(r_p[dom_idx] * 100.0, 1),
        "recent_switches_180d": switches,
        "vol_10d_ann_pct": round(float(f_vol10.iloc[-1]), 2),
    }


def _hurst_exponent(series: np.ndarray) -> float:
    if len(series) < 40:
        return 0.5
    log_p = np.log(np.maximum(series[-100:], 1e-9))
    lags = [2, 4, 8, 12, 16, 20]
    taus = []
    valid_lags = []
    for lag in lags:
        if lag < len(log_p) - 2:
            diff = log_p[lag:] - log_p[:-lag]
            sd = float(np.std(diff))
            if sd > 1e-12:
                taus.append(math.log(sd))
                valid_lags.append(math.log(lag))
    if len(valid_lags) < 3:
        return 0.5
    slope = float(np.polyfit(valid_lags, taus, 1)[0])
    return max(0.05, min(0.95, slope))


def _causal_kalman_1d(close: np.ndarray) -> dict[str, Any]:
    if len(close) < 15:
        px = float(close[-1]) if len(close) else 0.0
        return {"kalman_level": px, "close": px, "slope_pct_per_day": 0.0, "innovation_z": 0.0, "trend_dir": "FLAT", "series_30d": []}
    sub = close[-180:]
    log_c = np.log(np.maximum(sub, 1e-9))
    ret_var = max(1e-6, float(np.var(np.diff(log_c[:40]))) if len(log_c) >= 40 else 1e-4)
    x = np.array([log_c[0], 0.0], dtype=float)
    P = np.eye(2) * 0.1
    F = np.array([[1.0, 1.0], [0.0, 1.0]])
    H = np.array([[1.0, 0.0]])
    Q = np.array([[ret_var * 0.08, 0.0], [0.0, ret_var * 0.004]])
    R = np.array([[ret_var * 1.2]])

    levels: list[float] = []
    last_inn_z = 0.0
    for obs in log_c:
        x_pred = F @ x
        P_pred = F @ P @ F.T + Q
        y_err = obs - float((H @ x_pred)[0])
        S = float((H @ P_pred @ H.T + R)[0, 0])
        last_inn_z = y_err / math.sqrt(max(S, 1e-12))
        K = (P_pred @ H.T) / max(S, 1e-12)
        x = x_pred + K.ravel() * y_err
        P = (np.eye(2) - K @ H) @ P_pred
        levels.append(float(math.exp(x[0])))
        # Adaptive noise estimate causally from past squared errors
        R[0, 0] = 0.95 * R[0, 0] + 0.05 * max(1e-6, y_err * y_err)

    slope_pct = float(x[1] * 100.0)
    t_dir = "UP" if slope_pct > 0.05 else "DOWN" if slope_pct < -0.05 else "FLAT"
    return {
        "kalman_level": round(levels[-1], 4),
        "close": round(float(sub[-1]), 4),
        "slope_pct_per_day": round(slope_pct, 3),
        "innovation_z": round(float(last_inn_z), 2),
        "trend_dir": t_dir,
        "series_30d": [round(v, 4) for v in levels[-30:]],
    }


def _compute_pairs_cointegration(root: Path, frames: dict[str, pd.DataFrame]) -> list[dict[str, Any]]:
    extra_syms = {s for pair in PAIR_DEFS for s in pair if s not in frames}
    all_df = dict(frames)
    for s in extra_syms:
        df_s = _load_asset_df(root, s)
        if not df_s.empty:
            all_df[s] = df_s

    results: list[dict[str, Any]] = []
    for sym_y, sym_x in PAIR_DEFS:
        dy = all_df.get(sym_y)
        dx = all_df.get(sym_x)
        if dy is None or dx is None or dy.empty or dx.empty:
            continue
        joined = pd.concat(
            [dy["close"].rename("y"), dx["close"].rename("x")],
            axis=1,
            join="inner",
        ).dropna().tail(220)
        if len(joined) < 90:
            continue
        ly = np.log(joined["y"].astype(float).values)
        lx = np.log(joined["x"].astype(float).values)
        # Causal regression on history up to t-1 applied cleanly; compute on last 180 window
        beta, alpha = np.polyfit(lx[:-1], ly[:-1], 1)
        spread = ly - (alpha + beta * lx)
        # Rolling 60-bar Z-score (strictly trailing stats on spread[:-1] vs latest)
        win = spread[-61:-1] if len(spread) > 61 else spread[:-1]
        mu = float(np.mean(win))
        sd = max(1e-6, float(np.std(win, ddof=1)))
        z_now = float((spread[-1] - mu) / sd)

        # Half-life & ADF-style t-stat on spread
        sp_lag = spread[:-1] - np.mean(spread[:-1])
        sp_diff = np.diff(spread)
        if len(sp_lag) >= 20 and float(np.var(sp_lag)) > 1e-12:
            gamma = float(np.dot(sp_lag, sp_diff) / np.dot(sp_lag, sp_lag))
            resid = sp_diff - gamma * sp_lag
            se_g = math.sqrt(float(np.var(resid, ddof=2)) / max(float(np.dot(sp_lag, sp_lag)), 1e-12))
            adf_t = gamma / max(se_g, 1e-9)
            hl = (-math.log(2.0) / math.log(max(1e-4, 1.0 + gamma))) if -0.99 < gamma < -1e-4 else 999.0
        else:
            adf_t = 0.0
            hl = 999.0

        z_s = (spread[-20:] - mu) / sd
        sig = (
            "LONG_SPREAD" if z_now <= -2.0 else
            "SHORT_SPREAD" if z_now >= 2.0 else
            "WATCH" if abs(z_now) >= 1.5 else
            "NEUTRAL"
        )
        results.append(
            {
                "pair": f"{sym_y}/{sym_x}",
                "asset_y": sym_y,
                "asset_x": sym_x,
                "n_obs": len(joined),
                "hedge_ratio": round(float(beta), 4),
                "z_score": round(z_now, 2),
                "half_life_days": round(min(999.0, float(hl)), 1),
                "adf_t_stat": round(float(adf_t), 2),
                "cointegrated": bool(adf_t < -2.6),
                "signal": sig,
                "spread_z_20d": [round(float(v), 2) for v in z_s],
            }
        )
    return results


# ---------------------------------------------------------------------------
# 5. HRP, EWMA Vol Target, Half-Kelly, 3 Super-Bots & Crash Simulator
# ---------------------------------------------------------------------------


def _hrp_weights_from_cov(cov: np.ndarray, corr: np.ndarray, syms: list[str]) -> dict[str, float]:
    n = len(syms)
    if n == 0:
        return {}
    if n == 1:
        return {syms[0]: 1.0}
    dist = np.sqrt(np.clip(0.5 * (1.0 - corr), 0.0, 1.0))
    np.fill_diagonal(dist, 0.0)
    dist = 0.5 * (dist + dist.T)
    cond = squareform(dist, checks=False)
    link = linkage(cond, method="single")
    sort_ix = list(leaves_list(link))

    weights = pd.Series(1.0, index=sort_ix, dtype=float)
    clusters: list[list[int]] = [sort_ix]
    while clusters:
        next_clusters: list[list[int]] = []
        for cl in clusters:
            if len(cl) <= 1:
                continue
            mid = len(cl) // 2
            left, right = cl[:mid], cl[mid:]
            next_clusters.extend([left, right])

            def _cluster_var(idx_list: list[int]) -> float:
                sub_cov = cov[np.ix_(idx_list, idx_list)]
                ivp = 1.0 / np.maximum(np.diag(sub_cov), 1e-12)
                ivp /= np.sum(ivp)
                return float(ivp @ sub_cov @ ivp)

            v_l = _cluster_var(left)
            v_r = _cluster_var(right)
            alpha = 1.0 - v_l / max(v_l + v_r, 1e-12)
            weights.loc[left] *= alpha
            weights.loc[right] *= (1.0 - alpha)
        clusters = next_clusters

    weights = weights / float(weights.sum())
    w_map = {syms[i]: round(float(weights.loc[i]), 4) for i in range(n)}
    # Force exact sum 1.0000
    diff = round(1.0 - sum(w_map.values()), 4)
    top_k = max(w_map, key=lambda k: w_map[k])
    w_map[top_k] = round(w_map[top_k] + diff, 4)
    return w_map


def _build_superbots_and_hrp(
    frames: dict[str, pd.DataFrame],
    arena: dict[str, Any],
    brief: dict[str, Any],
    hmm_by_asset: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    syms = [s for s in CORE_ASSETS if s in frames and not frames[s].empty]
    if not syms:
        return {
            "hrp_weights": {},
            "ewma_vol_ann_pct": {},
            "vol_target_15_scalar": {},
            "kelly_sizing": {},
            "superbots": {},
            "crash_simulator": {},
            "market_hmm": {"BULL_CALM": 0.34, "SIDEWAYS_CHOP": 0.33, "HIGH_VOL_CRISIS": 0.33, "dominant_state": "SIDEWAYS_CHOP"},
            "dynamic_cash_buffer_pct": 50.0,
        }
    closes = pd.concat({s: frames[s]["close"].astype(float) for s in syms}, axis=1, sort=True).ffill().dropna()
    opens = pd.concat({s: frames[s]["open"].astype(float) for s in syms}, axis=1, sort=True).ffill().reindex(closes.index).ffill()
    ret_df = closes.pct_change().dropna()

    # Latest HRP on trailing 180 common bars
    tail_r = ret_df.tail(180)
    cov_mat = tail_r.cov().values * 252.0
    corr_mat = tail_r.corr().values
    hrp_w = _hrp_weights_from_cov(cov_mat, corr_mat, syms)

    # EWMA Vol Target 15% & Half-Kelly
    ewma_vol: dict[str, float] = {}
    vol_scalar: dict[str, float] = {}
    kelly_map: dict[str, Any] = {}
    by_asset_arena = arena.get("by_asset") or {}

    for sym in syms:
        r_s = ret_df[sym].tail(180)
        ann_v = float(r_s.ewm(span=20, adjust=False).std().iloc[-1] * math.sqrt(252.0))
        ewma_vol[sym] = round(ann_v * 100.0, 2)
        vol_scalar[sym] = round(min(1.5, max(0.15, 0.15 / max(ann_v, 0.02))), 3)

        # Estimate empirical win-rate & payoff from Arena closed trades on that asset
        wins: list[float] = []
        losses: list[float] = []
        for ind in (by_asset_arena.get(sym) or {}).get("indicators") or []:
            for tr in ind.get("recent_trades") or []:
                npct = float(tr.get("net_pct", 0.0))
                if npct > 0:
                    wins.append(npct)
                elif npct < 0:
                    losses.append(abs(npct))
        wr = (len(wins) / max(1, len(wins) + len(losses))) if (wins or losses) else 0.45
        avg_w = float(np.mean(wins)) if wins else 5.0
        avg_l = float(np.mean(losses)) if losses else 4.0
        rr = avg_w / max(avg_l, 0.5)
        full_k = max(0.0, wr - (1.0 - wr) / max(rr, 0.2))
        half_k_pct = min(25.0, max(0.0, 0.5 * full_k * 100.0))
        rec_pct = min(25.0, hrp_w.get(sym, 0.2) * 100.0 * vol_scalar[sym], half_k_pct if half_k_pct > 2.0 else 10.0)
        kelly_map[sym] = {
            "win_rate_pct": round(wr * 100.0, 1),
            "payoff_rr": round(rr, 2),
            "full_kelly_pct": round(full_k * 100.0, 1),
            "half_kelly_pct": round(half_k_pct, 1),
            "ewma_ann_vol_pct": ewma_vol[sym],
            "vol_target_15_scalar": vol_scalar[sym],
            "hrp_weight_pct": round(hrp_w.get(sym, 0.0) * 100.0, 1),
            "recommended_pos_pct": round(rec_pct, 1),
        }

    # --- 3 Institutional Super-Bots on aligned 180-bar window ending today ---
    win_n = 180
    # Align dates to Arena BTC/asset window if possible, else last 180 common bars
    dates = [str(d)[:10] for d in closes.index[-win_n:]]
    btc_idx_start = max(0, len(closes) - win_n)
    r_open = (opens / opens.shift(1) - 1.0).fillna(0.0)

    def _cost_vec(sym_list: list[str]) -> np.ndarray:
        return np.array([cost_model_for_symbol(s).one_way_cost for s in sym_list], dtype=float)

    c_vec = _cost_vec(syms)

    # Super-Bot 1: HRP_VolTarget_Bot (weekly rebalanced causal HRP + 15% vol target + EMA50 trend gate)
    eq1 = np.ones(win_n, dtype=float) * 10000.0
    prev_w = np.zeros(len(syms), dtype=float)
    last_hrp = np.ones(len(syms), dtype=float) / max(1, len(syms))
    trades_1 = 0
    for k in range(1, win_n):
        t = btc_idx_start + k
        if (k == 1 or k % 5 == 0) and t >= 90:
            sub_r = ret_df.iloc[max(0, t - 120) : t]
            if len(sub_r) >= 40:
                hw = _hrp_weights_from_cov(sub_r.cov().values * 252.0, sub_r.corr().values, syms)
                last_hrp = np.array([hw[s] for s in syms], dtype=float)
        # Trend direction + EWMA vol scaling strictly causal up to t-1
        target_w = np.zeros(len(syms), dtype=float)
        for j, s in enumerate(syms):
            hist_c = closes[s].iloc[:t]
            ema20 = float(hist_c.ewm(span=20, adjust=False).mean().iloc[-1])
            ema50 = float(hist_c.ewm(span=50, adjust=False).mean().iloc[-1])
            sig = 1.0 if ema20 > ema50 else -0.5
            ann_v = float(ret_df[s].iloc[max(0, t - 40) : t].ewm(span=20, adjust=False).std().iloc[-1] * math.sqrt(252.0))
            v_sc = min(1.25, max(0.2, 0.15 / max(ann_v, 0.03)))
            target_w[j] = last_hrp[j] * sig * v_sc
        tot_gross = float(np.sum(np.abs(target_w)))
        if tot_gross > 1.0:
            target_w = target_w / tot_gross
        turn = np.abs(target_w - prev_w)
        if float(np.sum(turn)) > 0.05:
            trades_1 += 1
        bar_rets = r_open.iloc[t].values
        net_r = float(np.dot(prev_w, bar_rets) - np.dot(turn, c_vec))
        eq1[k] = eq1[k - 1] * max(0.05, 1.0 + net_r)
        prev_w = target_w

    # Super-Bot 2: EquityMA20_KillSwitch_Bot (Dual Momentum 5 assets, auto-cash when strategy Equity < MA20(Equity))
    eq2 = np.ones(win_n, dtype=float) * 10000.0
    prev_w2 = np.zeros(len(syms), dtype=float)
    kill_active_days = 0
    trades_2 = 0
    for k in range(1, win_n):
        t = btc_idx_start + k
        target_w2 = np.zeros(len(syms), dtype=float)
        for j, s in enumerate(syms):
            hist_c = closes[s].iloc[:t]
            ema12 = float(hist_c.ewm(span=12, adjust=False).mean().iloc[-1])
            ema26 = float(hist_c.ewm(span=26, adjust=False).mean().iloc[-1])
            sig = 1.0 if ema12 > ema26 else -1.0
            target_w2[j] = sig / max(1, len(syms))
        # Equity Curve Kill-Switch strictly using realized eq2[:k]
        if k >= 20:
            eq_ma20 = float(np.mean(eq2[k - 20 : k]))
            if eq2[k - 1] < eq_ma20:
                target_w2 *= 0.0  # full cash shield!
                kill_active_days += 1
        turn = np.abs(target_w2 - prev_w2)
        if float(np.sum(turn)) > 0.1:
            trades_2 += 1
        bar_rets = r_open.iloc[t].values
        net_r = float(np.dot(prev_w2, bar_rets) - np.dot(turn, c_vec))
        eq2[k] = eq2[k - 1] * max(0.05, 1.0 + net_r)
        prev_w2 = target_w2

    # Super-Bot 3: PartialTP_Chandelier_TimeStop_Bot (Causal Breakout + 50% @ +2xATR + Chandelier Trail + 15d Time-Stop)
    # Run across the 5 assets equal weight and average equity curves
    per_asset_eq3: list[np.ndarray] = []
    wins_3 = 0
    losses_3 = 0
    trades_3 = 0
    for s in syms:
        df_s = frames[s].tail(win_n + 40).copy()
        atr_s = _wilder_atr(df_s, 14).values
        c_s = df_s["close"].astype(float).values
        h_s = df_s["high"].astype(float).values
        l_s = df_s["low"].astype(float).values
        o_s = df_s["open"].astype(float).values
        offset = len(df_s) - win_n
        eq_s = np.ones(win_n, dtype=float) * 10000.0
        cost1 = cost_model_for_symbol(s).one_way_cost
        pos_sz = 0.0  # +1.0, +0.5, -1.0, -0.5, 0.0
        entry_px = 0.0
        bars_held = 0
        tp_done = False
        peak_h = 0.0
        trough_l = 1e18
        prev_pos = 0.0
        for k in range(1, win_n):
            i = offset + k
            bar_r = (o_s[i] / max(o_s[i - 1], 1e-12) - 1.0) * prev_pos
            turn = abs(pos_sz - prev_pos)
            eq_s[k] = eq_s[k - 1] * max(0.05, 1.0 + bar_r - turn * cost1)
            prev_pos = pos_sz
            if pos_sz != 0.0:
                bars_held += 1
            a_i = atr_s[i - 1] if math.isfinite(atr_s[i - 1]) else c_s[i - 1] * 0.02
            if i < 2:
                continue
            win_start = max(0, i - 21)
            hi20 = float(np.max(h_s[win_start : i - 1]))
            lo20 = float(np.min(l_s[win_start : i - 1]))
            # Manage open trade using closed bar i-1 -> sets next pos_sz
            if pos_sz > 0:
                peak_h = max(peak_h, h_s[i - 1])
                chand_stop = peak_h - 2.5 * a_i
                if not tp_done and c_s[i - 1] >= entry_px + 2.0 * a_i:
                    pos_sz = 0.5
                    tp_done = True
                elif c_s[i - 1] < chand_stop or bars_held >= 15:
                    pnl = (c_s[i - 1] - entry_px) / max(entry_px, 1e-9)
                    if pnl > 0:
                        wins_3 += 1
                    else:
                        losses_3 += 1
                    pos_sz = 0.0
                    bars_held = 0
            elif pos_sz < 0:
                trough_l = min(trough_l, l_s[i - 1])
                chand_stop = trough_l + 2.5 * a_i
                if not tp_done and c_s[i - 1] <= entry_px - 2.0 * a_i:
                    pos_sz = -0.5
                    tp_done = True
                elif c_s[i - 1] > chand_stop or bars_held >= 15:
                    pnl = (entry_px - c_s[i - 1]) / max(entry_px, 1e-9)
                    if pnl > 0:
                        wins_3 += 1
                    else:
                        losses_3 += 1
                    pos_sz = 0.0
                    bars_held = 0
            else:
                if c_s[i - 1] > hi20:
                    pos_sz = 1.0
                    entry_px = c_s[i - 1]
                    peak_h = h_s[i - 1]
                    bars_held = 0
                    tp_done = False
                    trades_3 += 1
                elif c_s[i - 1] < lo20:
                    pos_sz = -1.0
                    entry_px = c_s[i - 1]
                    trough_l = l_s[i - 1]
                    bars_held = 0
                    tp_done = False
                    trades_3 += 1
        per_asset_eq3.append(eq_s)
    eq3 = np.mean(np.vstack(per_asset_eq3), axis=0) if per_asset_eq3 else np.ones(win_n) * 10000.0

    def _summarize_bot(name: str, label_th: str, eq: np.ndarray, n_tr: int, wr_pct: float, pros: list[str], cons: list[str]) -> dict[str, Any]:
        r = eq[1:] / np.maximum(eq[:-1], 1e-9) - 1.0
        net_ret = (eq[-1] / eq[0] - 1.0) * 100.0
        mdd = _max_dd_pct(eq)
        sh = _sharpe_ann(r, 252.0)
        calmar = (net_ret / abs(mdd)) if abs(mdd) > 0.1 else net_ret
        est_drag = max(0.3, n_tr * 0.08)
        return {
            "name": name,
            "label_th": label_th,
            "start_thb": 10000.0,
            "equity_end_thb": round(float(eq[-1]), 1),
            "net_ret_pct": round(float(net_ret), 2),
            "max_dd_pct": round(float(mdd), 2),
            "sharpe": round(float(sh), 2),
            "calmar": round(float(calmar), 2),
            "win_rate_pct": round(float(wr_pct), 1),
            "n_trades": int(n_tr),
            "cost_sensitivity_1x_to_5x": {f"{m}x": round(net_ret - (m - 1) * est_drag, 2) for m in (1, 2, 3, 4, 5)},
            "dates": dates,
            "equity_curve": [round(float(v), 1) for v in eq],
            "pros_th": pros,
            "cons_th": cons,
        }

    wr1 = float(np.mean(np.diff(eq1) > 0) * 100.0)
    wr2 = float(np.mean(np.diff(eq2) > 0) * 100.0)
    wr3 = (100.0 * wins_3 / max(1, wins_3 + losses_3)) if (wins_3 + losses_3) else 48.0

    superbots = {
        "HRP_VolTarget_Bot": _summarize_bot(
            "HRP_VolTarget_Bot",
            "🏦 กระจายเสี่ยง HRP + คุมความผันผวน 15%",
            eq1, trades_1, wr1,
            ["ถ่วงน้ำหนักความเสี่ยงอัตโนมัติไม่กระจุกตัวในคริปโต", "ลดขนาดไม้ทันทีเมื่อความผันผวน (EWMA Vol) พุ่ง"],
            ["ช่วงตลาดซิ่งแรงอาจโตช้ากว่าถือเหรียญเดี่ยว 100%"],
        ),
        "EquityMA20_KillSwitch_Bot": _summarize_bot(
            "EquityMA20_KillSwitch_Bot",
            f"🛡️ ตัดสวิตช์เข้าเงินสดเมื่อพอร์ตหลุด MA20 (พักเงินสด {kill_active_days} วัน)",
            eq2, trades_2, wr2,
            ["หยุดเทรดอัตโนมัติเมื่อกลยุทธ์เริ่มแพ้ต่อเนื่อง (Equity < MA20)", "จำกัด Drawdown ช่วงตลาดผันผวนไร้ทิศทาง"],
            ["อาจพลาดจังหวะเด้ง V-Shape วันแรกก่อน equity กลับมาเหนือ MA20"],
        ),
        "PartialTP_Chandelier_TimeStop_Bot": _summarize_bot(
            "PartialTP_Chandelier_TimeStop_Bot",
            "✂️ ล็อกกำไรครึ่งไม้ +2xATR + ไล่ Stop + ตัดไม้ค้าง 15 วัน",
            eq3, trades_3, wr3,
            ["ล็อกกำไรครึ่งแรกที่ +2xATR ทำให้ไม่คืนกำไรหมดเวลาตลาดกลับตัว", "มี Time-Stop 15 วันกันเงินจมในตลาดไซด์เวย์"],
            ["ไม้ที่วิ่งไกล 50% ที่เหลือกำไรน้อยกว่าถือเต็ม 100%"],
        ),
    }

    # --- Historical Crash Simulator (2020 COVID & 2022 Rate-Hike/FTX) ---
    crash_sim: dict[str, Any] = {}
    for label, start_d, end_d in (
        ("2020_COVID", "2020-02-15", "2020-05-01"),
        ("2022_RATE_FTX", "2022-01-01", "2022-12-31"),
    ):
        mask = (closes.index >= pd.Timestamp(start_d, tz="UTC")) & (closes.index <= pd.Timestamp(end_d, tz="UTC"))
        sub_c = closes.loc[mask]
        if len(sub_c) < 15:
            continue
        # 5-asset equal weight B&H
        norm_p = sub_c / sub_c.iloc[0]
        bh_eq = norm_p.mean(axis=1).values * 10000.0
        # Algo Trend-Stop (EMA20/50 trend filter with 0.0 cash shield on bear filter)
        idx_locs = [closes.index.get_loc(ts) for ts in sub_c.index]
        algo_eq = np.ones(len(sub_c), dtype=float) * 10000.0
        vol_eq = np.ones(len(sub_c), dtype=float) * 10000.0
        for i_step in range(1, len(idx_locs)):
            t = idx_locs[i_step]
            r_bar = np.array([(closes[s].iloc[t] / max(closes[s].iloc[t - 1], 1e-9) - 1.0) for s in syms])
            w_trend = np.array(
                [1.0 / len(syms) if closes[s].iloc[:t].ewm(span=20, adjust=False).mean().iloc[-1] > closes[s].iloc[:t].ewm(span=50, adjust=False).mean().iloc[-1] else 0.0 for s in syms]
            )
            w_vt = np.array(
                [min(1.0, 0.12 / max(float(ret_df[s].iloc[max(0, t - 30) : t].std() * math.sqrt(252.0)), 0.03)) / len(syms) for s in syms]
            )
            algo_eq[i_step] = algo_eq[i_step - 1] * (1.0 + float(np.dot(w_trend, r_bar)))
            vol_eq[i_step] = vol_eq[i_step - 1] * (1.0 + float(np.dot(w_vt, r_bar)))
        bh_ret = (bh_eq[-1] / bh_eq[0] - 1.0) * 100.0
        bh_dd = _max_dd_pct(bh_eq)
        al_ret = (algo_eq[-1] / algo_eq[0] - 1.0) * 100.0
        al_dd = _max_dd_pct(algo_eq)
        vt_ret = (vol_eq[-1] / vol_eq[0] - 1.0) * 100.0
        vt_dd = _max_dd_pct(vol_eq)
        crash_sim[label] = {
            "window": f"{start_d}..{end_d}",
            "n_bars": len(sub_c),
            "bh_5asset_ew": {"ret_pct": round(float(bh_ret), 2), "max_dd_pct": round(float(bh_dd), 2)},
            "algo_trend_stop": {"ret_pct": round(float(al_ret), 2), "max_dd_pct": round(float(al_dd), 2), "dd_saved_pct": round(float(abs(bh_dd) - abs(al_dd)), 2)},
            "algo_vol_target": {"ret_pct": round(float(vt_ret), 2), "max_dd_pct": round(float(vt_dd), 2), "dd_saved_pct": round(float(abs(bh_dd) - abs(vt_dd)), 2)},
        }

    # --- Dynamic Cash Buffer & Market HMM ---
    st = brief.get("state") or {}
    vix_pct = float(st.get("vix_percentile_all_history") or 50.0)
    crisis_probs = [v["HIGH_VOL_CRISIS"] for v in hmm_by_asset.values()]
    bull_probs = [v["BULL_CALM"] for v in hmm_by_asset.values()]
    chop_probs = [v["SIDEWAYS_CHOP"] for v in hmm_by_asset.values()]
    m_bull = round(float(np.mean(bull_probs)) if bull_probs else 0.34, 4)
    m_chop = round(float(np.mean(chop_probs)) if chop_probs else 0.33, 4)
    m_cri = round(1.0 - m_bull - m_chop, 4)
    avg_vol = float(np.mean(list(ewma_vol.values()))) if ewma_vol else 20.0
    cash_buf = min(80.0, max(15.0, 15.0 + 45.0 * m_cri + 0.25 * max(0.0, vix_pct - 40.0) + 0.4 * max(0.0, avg_vol - 20.0)))

    return {
        "hrp_weights": hrp_w,
        "ewma_vol_ann_pct": ewma_vol,
        "vol_target_15_scalar": vol_scalar,
        "kelly_sizing": kelly_map,
        "superbots": superbots,
        "crash_simulator": crash_sim,
        "market_hmm": {
            "BULL_CALM": m_bull,
            "SIDEWAYS_CHOP": m_chop,
            "HIGH_VOL_CRISIS": m_cri,
            "dominant_state": "HIGH_VOL_CRISIS" if m_cri >= max(m_bull, m_chop) else ("BULL_CALM" if m_bull >= m_chop else "SIDEWAYS_CHOP"),
        },
        "dynamic_cash_buffer_pct": round(cash_buf, 1),
    }


# ---------------------------------------------------------------------------
# 6. Historical Analogs, MAE/MFE, Sessions, Seasonality, Risk-of-Ruin, Clusters, Divisions
# ---------------------------------------------------------------------------


def _historical_analogs(frames: dict[str, pd.DataFrame]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for sym in ("BTC", "SPY"):
        df = frames.get(sym)
        if df is None or len(df) < 120:
            continue
        c = df["close"].astype(float)
        r5 = c.pct_change(5)
        r20 = c.pct_change(20)
        r60 = c.pct_change(60)
        vol20 = c.pct_change().rolling(20).std()
        delta = c.diff()
        gain = delta.clip(lower=0.0).rolling(14).mean()
        loss = (-delta.clip(upper=0.0)).rolling(14).mean()
        rsi = (100.0 - 100.0 / (1.0 + gain / loss.replace(0.0, np.nan))).fillna(50.0) / 100.0
        atr_pct = _wilder_atr(df, 14) / c

        feat = pd.concat([r5, r20, r60, vol20, rsi, atr_pct], axis=1).dropna()
        if len(feat) < 80:
            continue
        X = feat.values
        mu = np.mean(X[:-25], axis=0)
        sd = np.maximum(np.std(X[:-25], axis=0), 1e-9)
        Z = (X - mu) / sd
        q = Z[-1]
        q_norm = max(float(np.linalg.norm(q)), 1e-9)

        matches: list[dict[str, Any]] = []
        # Require >= 30 bars prior to today so 21d forward return is fully known and distinct
        cand_end = len(Z) - 30
        sims = []
        for i in range(cand_end):
            v = Z[i]
            vn = max(float(np.linalg.norm(v)), 1e-9)
            cos = float(np.dot(q, v) / (q_norm * vn))
            sims.append((cos, i))
        sims.sort(key=lambda x: x[0], reverse=True)
        picked_idx: list[int] = []
        for cos, idx in sims:
            # enforce 20-bar minimum spacing between historical analogs
            if all(abs(idx - p) >= 20 for p in picked_idx):
                picked_idx.append(idx)
                ts = feat.index[idx]
                c_pos = df.index.get_loc(ts)
                px0 = float(df["close"].iloc[c_pos])
                fwd5 = float((df["close"].iloc[c_pos + 5] / px0 - 1.0) * 100.0)
                fwd21 = float((df["close"].iloc[c_pos + 21] / px0 - 1.0) * 100.0)
                matches.append(
                    {
                        "date": str(ts)[:10],
                        "similarity_pct": round(max(0.0, min(100.0, (cos + 1.0) * 50.0)), 1),
                        "cosine": round(cos, 3),
                        "fwd_5d_pct": round(fwd5, 2),
                        "fwd_21d_pct": round(fwd21, 2),
                    }
                )
            if len(matches) >= 3:
                break
        out[sym] = {
            "as_of": str(feat.index[-1])[:10],
            "top_3_analogs": matches,
            "avg_fwd_5d_pct": round(float(np.mean([m["fwd_5d_pct"] for m in matches])) if matches else 0.0, 2),
            "avg_fwd_21d_pct": round(float(np.mean([m["fwd_21d_pct"] for m in matches])) if matches else 0.0, 2),
        }
    return out


def _compute_mae_mfe(arena: dict[str, Any], frames: dict[str, pd.DataFrame]) -> dict[str, Any]:
    by_asset = arena.get("by_asset") or {}
    ind_stats: dict[str, dict[str, list[float]]] = {}
    all_mae: list[float] = []
    all_mfe: list[float] = []

    for sym, df in frames.items():
        asset_blk = by_asset.get(sym) or {}
        if df.empty or not asset_blk:
            continue
        date_to_idx = {str(d)[:10]: i for i, d in enumerate(df.index)}
        highs = df["high"].astype(float).values
        lows = df["low"].astype(float).values
        closes = df["close"].astype(float).values

        for ind in asset_blk.get("indicators") or []:
            name = str(ind.get("indicator", ""))
            for tr in ind.get("recent_trades") or []:
                ed = str(tr.get("entry_date", ""))
                xd = str(tr.get("exit_date", ""))
                if ed not in date_to_idx:
                    continue
                i0 = date_to_idx[ed]
                i1 = date_to_idx.get(xd, len(df) - 1)
                if i1 <= i0:
                    continue
                ep = float(tr.get("entry_px", closes[i0]))
                if ep <= 0:
                    continue
                side = str(tr.get("side", "LONG")).upper()
                h_slice = highs[i0 : i1 + 1]
                l_slice = lows[i0 : i1 + 1]
                if side == "LONG":
                    mae = min(0.0, float((np.min(l_slice) - ep) / ep * 100.0))
                    mfe = max(0.0, float((np.max(h_slice) - ep) / ep * 100.0))
                else:
                    mae = min(0.0, float((ep - np.max(h_slice)) / ep * 100.0))
                    mfe = max(0.0, float((ep - np.min(l_slice)) / ep * 100.0))
                all_mae.append(abs(mae))
                all_mfe.append(mfe)
                slot = ind_stats.setdefault(name, {"mae": [], "mfe": []})
                slot["mae"].append(abs(mae))
                slot["mfe"].append(mfe)

    top_rows = []
    for name, s in ind_stats.items():
        m_mae = float(np.mean(s["mae"]))
        m_mfe = float(np.mean(s["mfe"]))
        top_rows.append(
            {
                "indicator": name,
                "n_trades": len(s["mae"]),
                "avg_mae_pct": round(-m_mae, 2),
                "avg_mfe_pct": round(m_mfe, 2),
                "mfe_to_mae_ratio": round(m_mfe / max(m_mae, 0.1), 2),
            }
        )
    top_rows.sort(key=lambda x: x["mfe_to_mae_ratio"], reverse=True)
    avg_mae = float(np.mean(all_mae)) if all_mae else 0.0
    avg_mfe = float(np.mean(all_mfe)) if all_mfe else 0.0
    return {
        "n_trades_analyzed": len(all_mae),
        "avg_mae_pct": round(-avg_mae, 2),
        "avg_mfe_pct": round(avg_mfe, 2),
        "p90_mae_pct": round(-float(np.percentile(all_mae, 90)) if all_mae else 0.0, 2),
        "mfe_to_mae_ratio": round(avg_mfe / max(avg_mae, 0.1), 2),
        "top_by_efficiency": top_rows[:12],
    }


def _session_heatmap(root: Path) -> dict[str, Any]:
    cache = _load_json(root / "data" / "indicator_alerts" / "hourly_bars_cache.json")
    syms_cache = cache.get("symbols") or {}

    def _bucket(hr_utc: int) -> str:
        if 0 <= hr_utc <= 6:
            return "Asia"
        if 7 <= hr_utc <= 12:
            return "London"
        if 13 <= hr_utc <= 19:
            return "NY"
        return "Late"

    out: dict[str, Any] = {}
    for sym in ("BTC", "ETH", "GOLD", "SPY", "EURUSD", "NVDA"):
        bars = syms_cache.get(sym) or []
        if len(bars) < 5:
            continue
        buckets: dict[str, list[tuple[float, float]]] = {"Asia": [], "London": [], "NY": [], "Late": []}
        for b in bars:
            try:
                ts = datetime.fromisoformat(str(b["t"]).replace("Z", "+00:00"))
                o = float(b["o"])
                c = float(b["c"])
                h = float(b["h"])
                l = float(b["l"])
                if o <= 0:
                    continue
                ret_bps = (c - o) / o * 10_000.0
                rng_bps = (h - l) / o * 10_000.0
                buckets[_bucket(ts.hour)].append((ret_bps, rng_bps))
            except Exception:  # noqa: BLE001
                continue
        sym_res: dict[str, Any] = {}
        for sess in ("Asia", "London", "NY", "Late"):
            pts = buckets[sess]
            if pts:
                sym_res[sess] = {
                    "n_bars": len(pts),
                    "mean_ret_bps": round(float(np.mean([p[0] for p in pts])), 1),
                    "mean_range_bps": round(float(np.mean([p[1] for p in pts])), 1),
                    "win_pct": round(100.0 * sum(1 for p in pts if p[0] > 0) / len(pts), 1),
                }
            else:
                sym_res[sess] = {"n_bars": 0, "mean_ret_bps": None, "mean_range_bps": None, "win_pct": None}
        out[sym] = sym_res
    return out


def _seasonality_stats(frames: dict[str, pd.DataFrame]) -> dict[str, Any]:
    day_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    mon_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    out: dict[str, Any] = {}
    for sym in ("BTC", "ETH", "GOLD", "SPY", "EURUSD"):
        df = frames.get(sym)
        if df is None or len(df) < 120:
            continue
        r = (df["close"].astype(float).pct_change() * 100.0).dropna()
        wd_out = []
        for wd in range(7):
            sub = r[r.index.day_of_week == wd]
            if len(sub) >= 10:
                wd_out.append({"day": day_names[wd], "mean_ret_pct": round(float(sub.mean()), 3), "win_pct": round(float((sub > 0).mean() * 100.0), 1), "n": int(len(sub))})
        mo_out = []
        for m in range(1, 13):
            sub = r[r.index.month == m]
            if len(sub) >= 15:
                mo_out.append({"month": mon_names[m - 1], "mean_ret_pct": round(float(sub.mean()), 3), "win_pct": round(float((sub > 0).mean() * 100.0), 1), "n": int(len(sub))})
        out[sym] = {"weekday": wd_out, "monthly": mo_out}
    return out


def _risk_of_ruin_table() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for wr_pct in (35, 45, 55, 65):
        p = wr_pct / 100.0
        q = 1.0 - p
        for rr in (1.0, 1.5, 2.0, 2.5):
            # Normalized edge per unit risk
            edge = p * rr - q
            avg_step = math.sqrt(p * (rr ** 2) + q)
            eff_p = max(0.01, min(0.99, 0.5 + 0.5 * (edge / max(avg_step, 1e-6))))
            ratio = (1.0 - eff_p) / eff_p
            entry: dict[str, Any] = {"win_rate_pct": wr_pct, "payoff_rr": rr, "expectancy_r": round(edge, 2), "by_risk": {}}
            for r_pct in (1, 2, 5, 10):
                u30 = 30.0 / r_pct
                u50 = 50.0 / r_pct
                ror30 = 100.0 if edge <= 0 else min(100.0, (ratio ** u30) * 100.0)
                ror50 = 100.0 if edge <= 0 else min(100.0, (ratio ** u50) * 100.0)
                entry["by_risk"][f"{r_pct}pct"] = {"ror_30dd_pct": round(ror30, 2), "ror_50dd_pct": round(ror50, 2)}
            rows.append(entry)
    return rows


def _redundancy_clusters(mat: np.ndarray, names: list[str]) -> list[dict[str, Any]]:
    if mat.size == 0 or len(names) < 2:
        return []
    corr = np.corrcoef(mat.T)
    corr = np.nan_to_num(corr, nan=0.0)
    dist = np.sqrt(np.clip(0.5 * (1.0 - corr), 0.0, 1.0))
    np.fill_diagonal(dist, 0.0)
    dist = 0.5 * (dist + dist.T)
    # 0.80 correlation corresponds to distance sqrt(0.5 * 0.20) = 0.3162
    link = linkage(squareform(dist, checks=False), method="complete")
    labels = fcluster(link, t=math.sqrt(0.5 * 0.20), criterion="distance")
    grouped: dict[int, list[str]] = {}
    for idx, cid in enumerate(labels):
        grouped.setdefault(int(cid), []).append(names[idx])
    clusters = []
    for cid, members in grouped.items():
        if len(members) >= 2:
            sub_idx = [names.index(m) for m in members]
            sub_c = corr[np.ix_(sub_idx, sub_idx)]
            tri = sub_c[np.triu_indices(len(sub_idx), k=1)]
            clusters.append(
                {
                    "cluster_id": f"C{cid}",
                    "size": len(members),
                    "mean_corr": round(float(np.mean(tri)) if len(tri) else 1.0, 3),
                    "members": members,
                }
            )
    clusters.sort(key=lambda x: x["size"], reverse=True)
    return clusters


def _promotion_relegation_and_trust(
    arena: dict[str, Any],
    dsr_by_ind: dict[str, dict[str, Any]],
    conc_by_ind: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, Any]]:
    overall = arena.get("overall_leaderboard") or []
    ranked: list[dict[str, Any]] = []
    trust_counts = {"TRUST_HIGH": 0, "TRUST_MED": 0, "OVERFIT_RISK": 0}
    for idx, row in enumerate(overall, start=1):
        name = str(row.get("indicator", ""))
        d = dsr_by_ind.get(name, {})
        c = conc_by_ind.get(name, {})
        dsr_v = float(d.get("dsr", 0.0))
        top5_s = float(c.get("top5_days_profit_share_pct", 0.0))
        be_m = float(c.get("breakeven_cost_mult", 0.0))
        net_r = float(row.get("mean_net_ret_pct", 0.0))
        if dsr_v >= 0.90 and not c.get("lucky_spike", False) and be_m >= 2.5:
            trust = "TRUST_HIGH"
        elif net_r > 0.0 and (dsr_v >= 0.50 or be_m >= 2.0) and not c.get("lucky_spike", False):
            trust = "TRUST_MED"
        else:
            trust = "OVERFIT_RISK"
        trust_counts[trust] += 1
        div = "PREMIER" if idx <= 15 else ("DIV2" if idx <= 35 else "RELEGATION")
        ranked.append(
            {
                "rank": idx,
                "indicator": name,
                "group": row.get("group", ""),
                "tier": row.get("tier", "C"),
                "elo": round(float(row.get("elo", 1000.0)), 1),
                "mean_net_ret_pct": round(net_r, 2),
                "dsr": round(dsr_v, 3),
                "breakeven_mult": round(be_m, 2),
                "top5_share_pct": round(top5_s, 1),
                "division": div,
                "trust_badge": trust,
            }
        )
    divisions = {
        "PREMIER": [r for r in ranked if r["division"] == "PREMIER"],
        "DIV2": [r for r in ranked if r["division"] == "DIV2"],
        "RELEGATION": [r for r in ranked if r["division"] == "RELEGATION"],
    }
    trust_summary = {
        "counts": trust_counts,
        "all_50": ranked,
    }
    return divisions, trust_summary


def _research_to_live_parity(arena: dict[str, Any], league: dict[str, Any]) -> dict[str, Any]:
    res_top = (arena.get("overall_leaderboard") or [{}])[0]
    modes = league.get("modes") or {}
    d1_lb = (modes.get("long_d1") or {}).get("overall_leaderboard") or []
    h1_lb = (modes.get("short_h1") or {}).get("overall_leaderboard") or []
    d1_top = d1_lb[0] if d1_lb else {}
    h1_top = h1_lb[0] if h1_lb else {}
    res_ret = float(res_top.get("mean_net_ret_pct", 0.0))
    d1_ret = float(d1_top.get("mean_cum_ret_pct", 0.0))
    h1_ret = float(h1_top.get("mean_cum_ret_pct", 0.0))
    return {
        "arena_top_indicator": res_top.get("indicator"),
        "arena_top_ret_pct": round(res_ret, 2),
        "live_d1_top_bot": d1_top.get("indicator"),
        "live_d1_top_ret_pct": round(d1_ret, 2),
        "live_h1_top_bot": h1_top.get("indicator"),
        "live_h1_top_ret_pct": round(h1_ret, 2),
        "d1_vs_arena_gap_pct": round(d1_ret - res_ret, 2),
        "live_d1_bars_status": (modes.get("long_d1") or {}).get("last_processed_bar_utc", {}),
        "note": "Research 180d backtest vs Live Forward Persistent League (0 look-ahead + live slip/carry)",
    }


def run_pro_quant_alpha(root: Path = ROOT, out_path: Path | None = None) -> dict[str, Any]:
    target = out_path or (root / "data" / "pro" / "quant_alpha_v5.json")
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    arena = _load_json(root / "data" / "indicator_alerts" / "indicator_arena.json")
    league = _load_json(root / "data" / "indicator_alerts" / "live_bot_league.json")
    brief = _load_json(root / "briefs" / "latest.json")

    frames = {sym: _load_asset_df(root, sym, arena=arena) for sym in CORE_ASSETS}
    frames = {k: v for k, v in frames.items() if not v.empty}

    dsr_pbo_raw = _compute_dsr_and_pbo(arena)
    dsr_by_ind = dsr_pbo_raw.pop("_all_dsr")
    ret_matrix = dsr_pbo_raw.pop("ret_matrix")
    names = dsr_pbo_raw.pop("names")

    triple_barrier = _compute_triple_barrier(frames)
    robustness = _compute_robustness_audit(frames, arena, dsr_by_ind)
    conc_by_ind = robustness["regime_concentration"].pop("_by_ind")

    hmm_by_asset = {sym: _causal_hmm_3state(df) for sym, df in frames.items()}
    hurst_router = {}
    kalman_trend = {}
    for sym, df in frames.items():
        c_arr = df["close"].astype(float).values
        h_val = _hurst_exponent(c_arr)
        reg = "TREND" if h_val > 0.56 else ("MEAN_REVERT" if h_val < 0.44 else "RANDOM_NOISE")
        route = (
            "Trend-Following (Supertrend / Range Filter / EMA)" if reg == "TREND"
            else "Mean-Reversion (RSI / BB / Stoch)" if reg == "MEAN_REVERT"
            else "Reduce Size / Wait Breakout (TTM Squeeze)"
        )
        hurst_router[sym] = {"hurst": round(h_val, 3), "regime": reg, "recommended_family": route}
        kalman_trend[sym] = _causal_kalman_1d(c_arr)

    pairs_coint = _compute_pairs_cointegration(root, frames)
    port_super = _build_superbots_and_hrp(frames, arena, brief, hmm_by_asset)
    analogs = _historical_analogs(frames)
    mae_mfe = _compute_mae_mfe(arena, frames)
    sessions = _session_heatmap(root)
    seasonality = _seasonality_stats(frames)
    ror_table = _risk_of_ruin_table()
    clusters = _redundancy_clusters(ret_matrix, names)
    divisions, oos_trust = _promotion_relegation_and_trust(arena, dsr_by_ind, conc_by_ind)
    parity = _research_to_live_parity(arena, league)

    payload: dict[str, Any] = {
        "schema_version": "1.0",
        "generated_utc": now_iso,
        "disclaimer": "PAPER / QUANT RESEARCH ONLY — Zero look-ahead causal analytics",
        "dsr_pbo": dsr_pbo_raw,
        "triple_barrier": triple_barrier,
        "robustness_audit": robustness,
        "regimes_and_signals": {
            "market_hmm": port_super["market_hmm"],
            "hmm_by_asset": hmm_by_asset,
            "hurst_router": hurst_router,
            "kalman_trend": kalman_trend,
            "pairs_cointegration": pairs_coint,
        },
        "portfolio_and_superbots": {
            "hrp_weights": port_super["hrp_weights"],
            "ewma_vol_ann_pct": port_super["ewma_vol_ann_pct"],
            "vol_target_15_scalar": port_super["vol_target_15_scalar"],
            "kelly_sizing": port_super["kelly_sizing"],
            "dynamic_cash_buffer_pct": port_super["dynamic_cash_buffer_pct"],
            "superbots": port_super["superbots"],
            "crash_simulator": port_super["crash_simulator"],
            "research_to_live_parity": parity,
        },
        "history_and_league": {
            "historical_analogs": analogs,
            "mae_mfe": mae_mfe,
            "session_heatmap": sessions,
            "seasonality": seasonality,
            "risk_of_ruin_table": ror_table,
            "redundancy_clusters": clusters,
            "divisions": divisions,
            "oos_trust": oos_trust,
        },
    }

    target.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    target.write_text(text, encoding="utf-8")
    return payload


def main() -> int:
    res = run_pro_quant_alpha()
    sz_kb = OUT_PATH.stat().st_size / 1024.0
    pbo = res["dsr_pbo"]["pbo_cscv"]["pbo_pct"]
    sig = res["dsr_pbo"]["n_stat_sig_dsr_95"]
    sb = res["portfolio_and_superbots"]["superbots"]
    sb_s = " | ".join(f"{k}:{v['net_ret_pct']}%" for k, v in sb.items())
    print(f"Pro Quant Alpha v5 OK | size={sz_kb:.1f} KB | DSR>=0.95={sig} | PBO={pbo}% | {sb_s}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
