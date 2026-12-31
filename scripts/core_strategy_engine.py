#!/usr/bin/env python3
"""ALINA Phase 2 — Unified Core Strategy Engines (Engine A & Engine B).

Single source of truth used by BOTH backtest validation and live paper execution:
- Engine A (Directional Core):
    Trend Following (Dual-EMA + 20d/60d Momentum) + EWMA Volatility Targeting
    + Cross-Sectional Momentum Rotation + ATR(14) Trailing Stop + Drawdown Kill-Switch.
    Strictly causal: signals decided on bar close `t` execute on bar open `t+1`.
    Evaluates Stage 1 readiness gates honestly:
      * >= 2 years history
      * >= 100 trades
      * 2x cost stress survival (positive return & Sharpe > 0.30)
      * 5-fold chronological Walk-Forward OOS (>= 60% positive folds & mean Sharpe > 0.20)
      * 3x3 Parameter Stability Plateau (>= 70% profitable positive-Sharpe neighbors)
- Engine B (Market-Neutral Monitor):
    Funding Rate Carry Scanner reading `data/pro/derivatives_macro.json`
    (`derivatives_by_asset` primary, `funding_oi` fallback), computing net yield
    after 0.24% round-trip fee, break-even holding days, cross-venue dispersion,
    margin buffer, and actionable status.

Outputs:
    data/pro/core_engines.json (strict RFC 8259 JSON via atomic_write_json)
"""
from __future__ import annotations

import argparse
import math
import sys
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, safe_read_json

DEFAULT_UNIVERSE_DIR = ROOT / "data" / "universe"
DEFAULT_DERIVS_PATH = ROOT / "data" / "pro" / "derivatives_macro.json"
DEFAULT_OUT_PATH = ROOT / "data" / "pro" / "core_engines.json"

CORE_ASSETS: tuple[str, ...] = ("BTC", "ETH", "SOL", "GOLD", "SPY", "EURUSD")
CRYPTO_ASSETS: frozenset[str] = frozenset({"BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"})


@dataclass(frozen=True)
class EngineAParams:
    fast_ema: int = 20
    slow_ema: int = 60
    breakout_lookback: int = 20
    mom_lookback: int = 60
    atr_period: int = 14
    atr_stop_mult: float = 2.5
    tp_atr_mult: float = 4.0
    target_vol_ann: float = 0.15
    max_asset_weight: float = 0.25
    max_gross_exposure: float = 0.90
    top_k: int = 3
    dd_half_pct: float = 12.0
    dd_flat_pct: float = 18.0
    cooldown_bars: int = 2


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _clean_float(val: Any, digits: int = 4, default: float = 0.0) -> float:
    try:
        f = float(val)
    except (TypeError, ValueError):
        return default
    if math.isnan(f) or math.isinf(f):
        return default
    return round(f, digits)


def _clean_opt_float(val: Any, digits: int = 4) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, digits)


def _asset_costs(sym: str) -> tuple[float, float, float]:
    """Return (fee_bps_one_way, slippage_bps_one_way, annual_carry_bps_per_day_mult)."""
    if sym.upper() in CRYPTO_ASSETS:
        # 6 bps taker fee + 4 bps slippage = 10 bps one-way (20 bps round-trip)
        # plus ~0.008%/day modest net funding/borrow drag on spot/perp trend long
        return 6.0, 4.0, 0.00008
    # TradFi liquid ETF/FX/Gold: 2 bps fee + 2 bps slippage = 4 bps one-way
    return 2.0, 2.0, 0.00002


def _ann_factor(sym: str) -> float:
    return 365.0 if sym.upper() in CRYPTO_ASSETS else 252.0


def load_ohlcv_universe(
    universe_dir: Path = DEFAULT_UNIVERSE_DIR,
    assets: tuple[str, ...] = CORE_ASSETS,
) -> dict[str, pd.DataFrame]:
    """Load daily OHLCV CSVs with columns date,open,high,low,close sorted ascending."""
    out: dict[str, pd.DataFrame] = {}
    if not universe_dir.is_dir():
        return out
    for sym in assets:
        csv_path = universe_dir / f"{sym}.csv"
        if not csv_path.is_file():
            continue
        try:
            df = pd.read_csv(csv_path)
            cols = {c.lower().strip(): c for c in df.columns}
            req = ("date", "open", "high", "low", "close")
            if not all(k in cols for k in req):
                continue
            sub = pd.DataFrame(
                {
                    "date": pd.to_datetime(df[cols["date"]], errors="coerce"),
                    "open": pd.to_numeric(df[cols["open"]], errors="coerce"),
                    "high": pd.to_numeric(df[cols["high"]], errors="coerce"),
                    "low": pd.to_numeric(df[cols["low"]], errors="coerce"),
                    "close": pd.to_numeric(df[cols["close"]], errors="coerce"),
                }
            )
            sub = sub.dropna(subset=["date", "open", "high", "low", "close"])
            sub = sub[(sub["open"] > 0) & (sub["close"] > 0)]
            sub = sub.sort_values("date").drop_duplicates(subset=["date"], keep="last")
            if len(sub) < 120:
                continue
            sub["date"] = sub["date"].dt.strftime("%Y-%m-%d")
            out[sym] = sub.reset_index(drop=True)
        except Exception:
            continue
    return out


def _align_universe(ohlcv_map: dict[str, pd.DataFrame]) -> tuple[list[str], dict[str, pd.DataFrame]]:
    """Build a unified ascending calendar of dates with forward-filled closes & tradable flags."""
    all_dates = sorted({d for df in ohlcv_map.values() for d in df["date"].tolist()})
    idx = pd.Index(all_dates, name="date")
    aligned: dict[str, pd.DataFrame] = {}
    for sym, df in ohlcv_map.items():
        tmp = df.set_index("date").reindex(idx)
        tradable = tmp["open"].notna() & tmp["close"].notna()
        # Only forward-fill close/high/low/open AFTER the asset's first valid bar
        first_valid = tmp["close"].first_valid_index()
        if first_valid is None:
            continue
        tmp["close"] = tmp["close"].ffill()
        tmp["open"] = tmp["open"].fillna(tmp["close"])
        tmp["high"] = tmp["high"].fillna(tmp["close"])
        tmp["low"] = tmp["low"].fillna(tmp["close"])
        tmp["tradable"] = tradable
        aligned[sym] = tmp.reset_index()
    return all_dates, aligned


def _compute_asset_indicators(df: pd.DataFrame, sym: str, params: EngineAParams) -> dict[str, np.ndarray]:
    """Strictly causal per-asset indicator arrays using ONLY data <= index t."""
    close = df["close"].astype(float)
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    prev_close = close.shift(1)

    ema_fast = close.ewm(span=params.fast_ema, adjust=False, min_periods=params.fast_ema).mean()
    ema_slow = close.ewm(span=params.slow_ema, adjust=False, min_periods=params.slow_ema).mean()

    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    atr = tr.ewm(alpha=1.0 / params.atr_period, adjust=False, min_periods=params.atr_period).mean()

    ret_1d = close.pct_change()
    ann_f = _ann_factor(sym)
    ann_vol = ret_1d.ewm(span=20, adjust=False, min_periods=20).std() * math.sqrt(ann_f)
    ann_vol = ann_vol.clip(lower=0.05)

    ret_mom = close / close.shift(params.mom_lookback) - 1.0
    ret_short = close / close.shift(params.breakout_lookback) - 1.0
    high_60 = close.rolling(60, min_periods=20).max()
    dd_60 = (close / high_60) - 1.0
    vol_pct = ann_vol.rolling(252, min_periods=60).rank(pct=True)

    return {
        "open": df["open"].to_numpy(dtype=float),
        "high": df["high"].to_numpy(dtype=float),
        "low": df["low"].to_numpy(dtype=float),
        "close": df["close"].to_numpy(dtype=float),
        "tradable": df["tradable"].to_numpy(dtype=bool) if "tradable" in df.columns else np.ones(len(df), dtype=bool),
        "ema_fast": ema_fast.to_numpy(dtype=float),
        "ema_slow": ema_slow.to_numpy(dtype=float),
        "atr": atr.to_numpy(dtype=float),
        "ann_vol": ann_vol.to_numpy(dtype=float),
        "ret_mom": ret_mom.to_numpy(dtype=float),
        "ret_short": ret_short.to_numpy(dtype=float),
        "dd_60": dd_60.to_numpy(dtype=float),
        "vol_pct": vol_pct.to_numpy(dtype=float),
    }


def _classify_regime_at(ind_map: dict[str, dict[str, np.ndarray]], t: int) -> tuple[str, float]:
    """Causal market-level regime classification from BTC & SPY (fallback to available assets)."""
    anchors = [s for s in ("BTC", "SPY") if s in ind_map]
    if not anchors:
        anchors = sorted(ind_map.keys())[:2]

    vol_pcts: list[float] = []
    dds: list[float] = []
    bulls = 0
    total = 0
    for s in anchors:
        arr = ind_map[s]
        c = arr["close"][t]
        es = arr["ema_slow"][t]
        ef = arr["ema_fast"][t]
        vp = arr["vol_pct"][t]
        dd = arr["dd_60"][t]
        if np.isfinite(c) and np.isfinite(es) and np.isfinite(ef):
            total += 1
            if ef > es and c > es:
                bulls += 1
        if np.isfinite(vp):
            vol_pcts.append(float(vp))
        if np.isfinite(dd):
            dds.append(float(dd))

    max_vp = max(vol_pcts) if vol_pcts else 0.5
    min_dd = min(dds) if dds else 0.0

    if max_vp > 0.85 or min_dd < -0.10:
        return "HIGH_VOL_CRISIS", 0.5
    if total > 0 and bulls == total and max_vp < 0.80:
        return "BULL_CALM", 1.0
    if total > 0 and bulls >= 1 and max_vp < 0.80:
        return "BULL_CALM", 0.85
    return "SIDEWAYS_CHOP", 0.75


def compute_engine_a_signals(
    ohlcv_map: dict[str, pd.DataFrame],
    params: EngineAParams | None = None,
) -> dict[str, Any]:
    """Single-source-of-truth causal signal & volatility-target weight generator.

    Calling this on data[0..T] produces identical weights/scores/regimes for all
    indices t <= T regardless of any future bars added after T.
    """
    p = params or EngineAParams()
    if not ohlcv_map:
        return {
            "dates": [],
            "symbols": [],
            "aligned": {},
            "indicators": {},
            "target_weights": {},
            "scores": {},
            "regimes": [],
            "regime_scales": [],
        }

    dates, aligned = _align_universe(ohlcv_map)
    symbols = sorted(aligned.keys())
    n = len(dates)
    ind_map = {s: _compute_asset_indicators(aligned[s], s, p) for s in symbols}

    target_weights: dict[str, np.ndarray] = {s: np.zeros(n, dtype=float) for s in symbols}
    scores: dict[str, np.ndarray] = {s: np.full(n, np.nan, dtype=float) for s in symbols}
    regimes: list[str] = ["SIDEWAYS_CHOP"] * n
    regime_scales = np.ones(n, dtype=float)

    for t in range(n):
        regime, r_scale = _classify_regime_at(ind_map, t)
        regimes[t] = regime
        regime_scales[t] = r_scale

        candidates: list[tuple[float, str, float]] = []
        for s in symbols:
            arr = ind_map[s]
            c = arr["close"][t]
            ef = arr["ema_fast"][t]
            es = arr["ema_slow"][t]
            rm = arr["ret_mom"][t]
            rs = arr["ret_short"][t]
            av = arr["ann_vol"][t]
            if not (np.isfinite(c) and np.isfinite(ef) and np.isfinite(es) and np.isfinite(rm) and np.isfinite(rs) and np.isfinite(av)):
                continue
            if av <= 0:
                continue
            score = (0.6 * rm + 0.4 * rs) / av
            scores[s][t] = score
            trend_ok = (ef > es) and (rm > 0.0) and (rs > 0.0)
            if regime == "SIDEWAYS_CHOP":
                trend_ok = trend_ok and (score > 0.25)
            if trend_ok:
                candidates.append((score, s, float(av)))

        if not candidates:
            continue

        candidates.sort(key=lambda x: x[0], reverse=True)
        chosen = candidates[: p.top_k]

        raw_w: dict[str, float] = {}
        for _, s, av in chosen:
            w = min(p.max_asset_weight, (p.target_vol_ann / float(p.top_k)) / max(av, 0.05))
            raw_w[s] = max(0.0, w * r_scale)

        gross = sum(raw_w.values())
        if gross > p.max_gross_exposure and gross > 0:
            scale = p.max_gross_exposure / gross
            raw_w = {s: w * scale for s, w in raw_w.items()}

        for s, w in raw_w.items():
            target_weights[s][t] = w

    return {
        "dates": dates,
        "symbols": symbols,
        "aligned": aligned,
        "indicators": ind_map,
        "target_weights": target_weights,
        "scores": scores,
        "regimes": regimes,
        "regime_scales": regime_scales,
    }


def _compute_perf_stats(
    eq_curve: np.ndarray,
    dates: list[str],
    trades: list[dict[str, Any]],
    total_fees_frac: float,
    start_idx: int,
    end_idx: int,
) -> dict[str, Any]:
    if end_idx <= start_idx + 1:
        return {
            "total_ret_pct": 0.0,
            "cagr_pct": 0.0,
            "sharpe": 0.0,
            "sortino": 0.0,
            "calmar": 0.0,
            "max_dd_pct": 0.0,
            "win_rate_pct": 0.0,
            "profit_factor": 0.0,
            "n_trades": 0,
            "avg_hold_days": 0.0,
            "total_fees_pct": 0.0,
            "years_tested": 0.0,
            "date_start": "",
            "date_end": "",
        }
    seg = eq_curve[start_idx : end_idx + 1]
    seg_dates = dates[start_idx : end_idx + 1]
    init_eq = max(float(seg[0]), 1e-9)
    end_eq = float(seg[-1])
    total_ret = (end_eq / init_eq) - 1.0

    d0 = pd.to_datetime(seg_dates[0])
    d1 = pd.to_datetime(seg_dates[-1])
    days = max(1, (d1 - d0).days)
    years = days / 365.25
    cagr = ((end_eq / init_eq) ** (1.0 / max(years, 1.0 / 365.25)) - 1.0) if end_eq > 0 else -1.0

    rets = np.diff(seg) / np.maximum(seg[:-1], 1e-9)
    bars_per_year = max(1.0, len(rets) / max(years, 1e-6))
    mean_r = float(np.mean(rets)) if len(rets) else 0.0
    std_r = float(np.std(rets, ddof=1)) if len(rets) > 1 else 0.0
    sharpe = (mean_r / std_r * math.sqrt(bars_per_year)) if std_r > 1e-12 else 0.0

    down = rets[rets < 0]
    down_std = float(np.std(down, ddof=1)) if len(down) > 1 else 0.0
    sortino = (mean_r / down_std * math.sqrt(bars_per_year)) if down_std > 1e-12 else 0.0

    peaks = np.maximum.accumulate(seg)
    dd_arr = (seg / np.maximum(peaks, 1e-9)) - 1.0
    max_dd = float(abs(np.min(dd_arr))) if len(dd_arr) else 0.0
    calmar = (cagr / max_dd) if max_dd > 1e-6 else 0.0

    n_tr = len(trades)
    if n_tr > 0:
        pnls = [float(tr["net_ret_pct"]) for tr in trades]
        wins = [x for x in pnls if x > 0]
        losses = [abs(x) for x in pnls if x < 0]
        wr = len(wins) / n_tr * 100.0
        pf = (sum(wins) / sum(losses)) if sum(losses) > 1e-9 else (10.0 if wins else 0.0)
        avg_hold = float(np.mean([tr["hold_days"] for tr in trades]))
    else:
        wr = 0.0
        pf = 0.0
        avg_hold = 0.0

    return {
        "total_ret_pct": _clean_float(total_ret * 100.0, 2),
        "cagr_pct": _clean_float(cagr * 100.0, 2),
        "sharpe": _clean_float(sharpe, 3),
        "sortino": _clean_float(sortino, 3),
        "calmar": _clean_float(calmar, 3),
        "max_dd_pct": _clean_float(max_dd * 100.0, 2),
        "win_rate_pct": _clean_float(wr, 1),
        "profit_factor": _clean_float(min(pf, 99.0), 2),
        "n_trades": int(n_tr),
        "avg_hold_days": _clean_float(avg_hold, 1),
        "total_fees_pct": _clean_float(total_fees_frac * 100.0, 2),
        "years_tested": _clean_float(years, 2),
        "date_start": seg_dates[0],
        "date_end": seg_dates[-1],
    }


def run_engine_a_backtest(
    sig_bundle: dict[str, Any],
    params: EngineAParams | None = None,
    cost_mult: float = 1.0,
    start_idx: int | None = None,
    end_idx: int | None = None,
    include_curve: bool = False,
) -> dict[str, Any]:
    """Strictly causal portfolio backtest executing day-`t` decisions at day-`t+1` open."""
    p = params or EngineAParams()
    dates: list[str] = sig_bundle["dates"]
    symbols: list[str] = sig_bundle["symbols"]
    ind_map = sig_bundle["indicators"]
    tw_map = sig_bundle["target_weights"]
    n = len(dates)

    warmup = max(p.slow_ema, p.mom_lookback, p.breakout_lookback, 60) + 1
    s_idx = warmup if start_idx is None else max(1, start_idx)
    e_idx = (n - 1) if end_idx is None else min(n - 1, end_idx)

    if not symbols or e_idx <= s_idx + 1:
        return {
            **_compute_perf_stats(np.array([1.0]), dates[:1] or [""], [], 0.0, 0, 0),
            "equity_curve": [],
            "bh_total_ret_pct": 0.0,
            "bh_max_dd_pct": 0.0,
            "bh_sharpe": 0.0,
            "kill_switch_triggers": 0,
            "atr_stop_exits": 0,
        }

    eq = 1.0
    cash = 1.0
    peak_eq = 1.0
    kill_switch_triggers = 0
    atr_stop_exits = 0
    total_fees_frac = 0.0

    # pos[s] = {"qty": float, "entry_px": float, "entry_idx": int, "peak_close": float, "stop_px": float, "cost_bps": float}
    positions: dict[str, dict[str, Any]] = {}
    cooldown_until: dict[str, int] = {s: -1 for s in symbols}
    trades: list[dict[str, Any]] = []
    eq_curve = np.ones(n, dtype=float)
    eq_curve[:s_idx] = 1.0

    # Track buy-and-hold equal-weight benchmark over the same active window
    bh_rets: list[float] = []
    bh_eq = np.ones(e_idx - s_idx + 1, dtype=float)

    for t in range(s_idx, e_idx + 1):
        # 1) Mark-to-market at open[t] to measure portfolio DD before rebalancing
        prev_t = t - 1
        eq_open = cash
        for s, pos in positions.items():
            eq_open += pos["qty"] * float(ind_map[s]["open"][t])
        eq_open = max(eq_open, 1e-6)
        peak_eq = max(peak_eq, eq_open)
        dd_pct = ((peak_eq - eq_open) / peak_eq) * 100.0

        dd_scale = 1.0
        if dd_pct >= p.dd_flat_pct:
            dd_scale = 0.0
            kill_switch_triggers += 1
        elif dd_pct >= p.dd_half_pct:
            dd_scale = 0.5

        # 2) Execute day-`prev_t` target decisions at day-`t` open (strict causality)
        # First handle exits and ATR stop checks
        for s in list(positions.keys()):
            arr = ind_map[s]
            if not bool(arr["tradable"][t]):
                continue
            pos = positions[s]
            fee_bps, slip_bps, _ = _asset_costs(s)
            leg_rate = (fee_bps + slip_bps) * cost_mult / 10000.0
            op = float(arr["open"][t])
            lo = float(arr["low"][t])
            prev_atr = float(arr["atr"][prev_t]) if np.isfinite(arr["atr"][prev_t]) else 0.0
            target_w = float(tw_map[s][prev_t]) * dd_scale

            # Update trailing stop from prior bar close (causal)
            prev_close = float(arr["close"][prev_t])
            if prev_close > pos["peak_close"]:
                pos["peak_close"] = prev_close
                if prev_atr > 0:
                    pos["stop_px"] = max(pos["stop_px"], pos["peak_close"] - p.atr_stop_mult * prev_atr)

            hit_stop_open = op <= pos["stop_px"]
            hit_stop_intra = lo <= pos["stop_px"]
            should_exit = hit_stop_open or hit_stop_intra or target_w <= 1e-6

            if should_exit:
                raw_exit_px = min(op, pos["stop_px"]) if hit_stop_intra else op
                fill_exit = raw_exit_px * (1.0 - leg_rate)
                gross_val = pos["qty"] * fill_exit
                fee_amt = pos["qty"] * raw_exit_px * leg_rate
                total_fees_frac += fee_amt / max(peak_eq, 1.0)
                cash += gross_val
                net_ret = (fill_exit / pos["entry_px"]) - 1.0
                trades.append(
                    {
                        "symbol": s,
                        "entry_date": dates[pos["entry_idx"]],
                        "exit_date": dates[t],
                        "hold_days": int(t - pos["entry_idx"]),
                        "net_ret_pct": net_ret * 100.0,
                        "reason": "ATR_STOP" if (hit_stop_open or hit_stop_intra) else "SIGNAL_EXIT",
                    }
                )
                if hit_stop_open or hit_stop_intra:
                    atr_stop_exits += 1
                    cooldown_until[s] = t + p.cooldown_bars
                del positions[s]

        # Recompute equity after exits
        eq_after_exits = cash
        for s, pos in positions.items():
            eq_after_exits += pos["qty"] * float(ind_map[s]["open"][t])

        # Handle new entries & moderate rebalances on tradable assets
        for s in symbols:
            arr = ind_map[s]
            if not bool(arr["tradable"][t]):
                continue
            if t <= cooldown_until[s]:
                continue
            target_w = float(tw_map[s][prev_t]) * dd_scale
            if target_w <= 1e-6:
                continue
            op = float(arr["open"][t])
            if not np.isfinite(op) or op <= 0:
                continue
            fee_bps, slip_bps, _ = _asset_costs(s)
            leg_rate = (fee_bps + slip_bps) * cost_mult / 10000.0
            desired_val = eq_after_exits * target_w
            cur_val = positions[s]["qty"] * op if s in positions else 0.0
            delta_val = desired_val - cur_val

            if s not in positions and desired_val > eq_after_exits * 0.02 and cash > desired_val * (1.0 + leg_rate):
                fill_entry = op * (1.0 + leg_rate)
                qty = desired_val / fill_entry
                cash -= qty * fill_entry
                fee_amt = desired_val * leg_rate
                total_fees_frac += fee_amt / max(peak_eq, 1.0)
                prev_atr = float(arr["atr"][prev_t]) if np.isfinite(arr["atr"][prev_t]) else (op * 0.03)
                positions[s] = {
                    "qty": qty,
                    "entry_px": fill_entry,
                    "entry_idx": t,
                    "peak_close": op,
                    "stop_px": op - p.atr_stop_mult * prev_atr,
                }
            elif s in positions and abs(delta_val) > eq_after_exits * 0.05:
                if delta_val > 0 and cash > delta_val * (1.0 + leg_rate):
                    fill_buy = op * (1.0 + leg_rate)
                    add_qty = delta_val / fill_buy
                    old_q = positions[s]["qty"]
                    positions[s]["entry_px"] = (old_q * positions[s]["entry_px"] + add_qty * fill_buy) / (old_q + add_qty)
                    positions[s]["qty"] = old_q + add_qty
                    cash -= add_qty * fill_buy
                    total_fees_frac += (delta_val * leg_rate) / max(peak_eq, 1.0)
                elif delta_val < 0:
                    sell_qty = min(positions[s]["qty"] * 0.99, abs(delta_val) / op)
                    if sell_qty > 0:
                        fill_sell = op * (1.0 - leg_rate)
                        positions[s]["qty"] -= sell_qty
                        cash += sell_qty * fill_sell
                        total_fees_frac += (sell_qty * op * leg_rate) / max(peak_eq, 1.0)

        # 3) Apply modest daily funding/borrow carry drag & mark-to-market at close[t]
        eq_close = cash
        for s, pos in positions.items():
            _, _, carry_daily = _asset_costs(s)
            pos_val = pos["qty"] * float(ind_map[s]["close"][t])
            carry_fee = pos_val * carry_daily * cost_mult
            cash -= carry_fee
            total_fees_frac += carry_fee / max(peak_eq, 1.0)
            eq_close += pos_val - carry_fee
        eq = max(eq_close, 1e-6)
        peak_eq = max(peak_eq, eq)
        eq_curve[t] = eq

        # Equal-weight Buy & Hold daily return
        step_rets: list[float] = []
        for s in symbols:
            c0 = float(ind_map[s]["close"][prev_t])
            c1 = float(ind_map[s]["close"][t])
            if np.isfinite(c0) and np.isfinite(c1) and c0 > 0:
                step_rets.append((c1 / c0) - 1.0)
        r_bh = float(np.mean(step_rets)) if step_rets else 0.0
        bh_rets.append(r_bh)
        idx_bh = t - s_idx
        if idx_bh == 0:
            bh_eq[0] = 1.0 + r_bh
        else:
            bh_eq[idx_bh] = bh_eq[idx_bh - 1] * (1.0 + r_bh)

    # Mark open positions at final close as unrealized trades count? Keep strictly closed trades for honest WR/PF.
    stats = _compute_perf_stats(eq_curve, dates, trades, total_fees_frac, s_idx, e_idx)

    # Buy & Hold summary
    bh_total_ret = (float(bh_eq[-1]) - 1.0) * 100.0 if len(bh_eq) else 0.0
    bh_peaks = np.maximum.accumulate(bh_eq)
    bh_max_dd = float(abs(np.min((bh_eq / np.maximum(bh_peaks, 1e-9)) - 1.0))) * 100.0
    bh_arr = np.asarray(bh_rets, dtype=float)
    bh_years = max(float(stats["years_tested"]), 1e-6)
    bh_bpy = max(1.0, len(bh_arr) / bh_years)
    bh_sh = (float(np.mean(bh_arr)) / float(np.std(bh_arr, ddof=1)) * math.sqrt(bh_bpy)) if len(bh_arr) > 1 and float(np.std(bh_arr, ddof=1)) > 1e-12 else 0.0

    # Sample compact equity curve (max 160 points)
    curve_pts: list[dict[str, Any]] = []
    if include_curve:
        span = e_idx - s_idx + 1
        step = max(1, span // 140)
        idxs = list(range(s_idx, e_idx + 1, step))
        if idxs[-1] != e_idx:
            idxs.append(e_idx)
        for i in idxs:
            curve_pts.append(
                {
                    "date": dates[i],
                    "equity": _clean_float(eq_curve[i] * 100000.0, 0),
                    "bh_equity": _clean_float(bh_eq[i - s_idx] * 100000.0, 0),
                }
            )

    return {
        **stats,
        "bh_total_ret_pct": _clean_float(bh_total_ret, 2),
        "bh_max_dd_pct": _clean_float(bh_max_dd, 2),
        "bh_sharpe": _clean_float(bh_sh, 3),
        "kill_switch_triggers": int(kill_switch_triggers),
        "atr_stop_exits": int(atr_stop_exits),
        "equity_curve": curve_pts,
    }


def _build_walk_forward(sig_bundle: dict[str, Any], params: EngineAParams, n_folds: int = 5) -> dict[str, Any]:
    dates = sig_bundle["dates"]
    n = len(dates)
    warmup = max(params.slow_ema, params.mom_lookback, params.breakout_lookback, 60) + 1
    usable = n - warmup
    if usable < n_folds * 40:
        return {"n_folds": 0, "positive_fold_pct": 0.0, "mean_oos_sharpe": 0.0, "folds": []}

    fold_len = usable // n_folds
    folds: list[dict[str, Any]] = []
    for k in range(n_folds):
        f_start = warmup + k * fold_len
        f_end = (n - 1) if k == n_folds - 1 else (f_start + fold_len - 1)
        res = run_engine_a_backtest(sig_bundle, params, cost_mult=1.0, start_idx=f_start, end_idx=f_end, include_curve=False)
        folds.append(
            {
                "fold": k + 1,
                "date_start": dates[f_start],
                "date_end": dates[f_end],
                "total_ret_pct": res["total_ret_pct"],
                "sharpe": res["sharpe"],
                "max_dd_pct": res["max_dd_pct"],
                "n_trades": res["n_trades"],
                "positive": bool(res["total_ret_pct"] > 0),
            }
        )
    pos_pct = sum(1 for f in folds if f["positive"]) / len(folds) * 100.0
    mean_sh = float(np.mean([f["sharpe"] for f in folds]))
    return {
        "n_folds": len(folds),
        "positive_fold_pct": _clean_float(pos_pct, 1),
        "mean_oos_sharpe": _clean_float(mean_sh, 3),
        "folds": folds,
    }


def _build_parameter_plateau(ohlcv_map: dict[str, pd.DataFrame], base: EngineAParams) -> dict[str, Any]:
    fast_grid = [max(8, base.fast_ema - 5), base.fast_ema, base.fast_ema + 5]
    slow_grid = [max(25, base.slow_ema - 10), base.slow_ema, base.slow_ema + 15]
    cells: list[dict[str, Any]] = []
    for fe in fast_grid:
        for se in slow_grid:
            p = EngineAParams(
                fast_ema=fe,
                slow_ema=se,
                breakout_lookback=base.breakout_lookback,
                mom_lookback=base.mom_lookback,
                atr_period=base.atr_period,
                atr_stop_mult=base.atr_stop_mult,
                tp_atr_mult=base.tp_atr_mult,
                target_vol_ann=base.target_vol_ann,
                max_asset_weight=base.max_asset_weight,
                max_gross_exposure=base.max_gross_exposure,
                top_k=base.top_k,
                dd_half_pct=base.dd_half_pct,
                dd_flat_pct=base.dd_flat_pct,
                cooldown_bars=base.cooldown_bars,
            )
            sb = compute_engine_a_signals(ohlcv_map, p)
            bt = run_engine_a_backtest(sb, p, cost_mult=1.0, include_curve=False)
            ok = bool(bt["total_ret_pct"] > 0 and bt["sharpe"] > 0)
            cells.append(
                {
                    "fast_ema": fe,
                    "slow_ema": se,
                    "total_ret_pct": bt["total_ret_pct"],
                    "sharpe": bt["sharpe"],
                    "max_dd_pct": bt["max_dd_pct"],
                    "n_trades": bt["n_trades"],
                    "stable_positive": ok,
                }
            )
    sharpes = [float(c["sharpe"]) for c in cells]
    pos_ratio = sum(1 for c in cells if c["stable_positive"]) / max(len(cells), 1) * 100.0
    return {
        "grid_size": len(cells),
        "positive_ratio_pct": _clean_float(pos_ratio, 1),
        "min_neighbor_sharpe": _clean_float(min(sharpes) if sharpes else 0.0, 3),
        "max_neighbor_sharpe": _clean_float(max(sharpes) if sharpes else 0.0, 3),
        "grid": cells,
    }


def _extract_live_signals(sig_bundle: dict[str, Any], params: EngineAParams) -> dict[str, Any]:
    dates: list[str] = sig_bundle["dates"]
    symbols: list[str] = sig_bundle["symbols"]
    if not dates or not symbols:
        return {
            "as_of_date": None,
            "regime": "UNKNOWN",
            "kill_switch_scale": 1.0,
            "gross_target_weight": 0.0,
            "assets": {},
        }
    t = len(dates) - 1
    prev_t = max(0, t - 1)
    ind_map = sig_bundle["indicators"]
    tw_map = sig_bundle["target_weights"]
    sc_map = sig_bundle["scores"]
    regime = sig_bundle["regimes"][t]
    r_scale = float(sig_bundle["regime_scales"][t])

    assets_out: dict[str, Any] = {}
    gross_w = 0.0
    for s in symbols:
        arr = ind_map[s]
        close = float(arr["close"][t])
        ef = arr["ema_fast"][t]
        es = arr["ema_slow"][t]
        atr = arr["atr"][t]
        av = arr["ann_vol"][t]
        sc = sc_map[s][t]
        w = float(tw_map[s][t])
        prev_w = float(tw_map[s][prev_t])
        gross_w += w

        if w > 1e-6 and prev_w <= 1e-6:
            action = "BUY_TREND"
            reason_th = f"เทรนด์ขาขึ้นยืนยัน (EMA{params.fast_ema}>{params.slow_ema}, Mom Score {sc:.2f}) เปิดน้ำหนัก {w*100:.1f}%"
        elif w > 1e-6:
            action = "HOLD_TREND"
            reason_th = f"ถือตามเทรนด์ต่อ (EMA{params.fast_ema}>{params.slow_ema}, Mom Score {sc:.2f}) เป้าหมาย {w*100:.1f}%"
        else:
            action = "EXIT_FLAT"
            reason_th = f"ไม่มีสัญญาณเทรนด์ขาขึ้น/หลุดเกณฑ์ Momentum (Regime: {regime}) พักเงินสด"

        atr_val = float(atr) if np.isfinite(atr) and atr > 0 else close * 0.025
        sl_px = close - params.atr_stop_mult * atr_val
        tp_px = close + params.tp_atr_mult * atr_val

        assets_out[s] = {
            "close": _clean_float(close, 4),
            "action": action,
            "target_weight": _clean_float(w, 4),
            "target_weight_pct": _clean_float(w * 100.0, 2),
            "momentum_score": _clean_opt_float(sc, 3),
            "ema_fast": _clean_opt_float(ef, 4),
            "ema_slow": _clean_opt_float(es, 4),
            "atr_14": _clean_float(atr_val, 4),
            "stop_loss_px": _clean_float(sl_px, 4),
            "take_profit_px": _clean_float(tp_px, 4),
            "ann_vol_pct": _clean_opt_float(av * 100.0 if np.isfinite(av) else None, 2),
            "reason_th": reason_th,
        }

    return {
        "as_of_date": dates[t],
        "regime": regime,
        "regime_scale": _clean_float(r_scale, 2),
        "kill_switch_scale": 1.0,
        "gross_target_weight": _clean_float(gross_w, 4),
        "gross_target_weight_pct": _clean_float(gross_w * 100.0, 2),
        "assets": assets_out,
    }


def compute_engine_b_funding_carry(derivs_doc: dict[str, Any] | None) -> dict[str, Any]:
    """Engine B — Market-Neutral Funding Rate Carry Scanner."""
    doc = derivs_doc if isinstance(derivs_doc, dict) else {}
    round_trip_fee_pct = 0.24  # spot buy + perp short open & close (0.06% * 4)

    by_asset = doc.get("derivatives_by_asset")
    if not isinstance(by_asset, dict) or not by_asset:
        # Fallback to legacy `funding_oi` block if present
        legacy = doc.get("funding_oi")
        by_asset = legacy if isinstance(legacy, dict) else {}

    opportunities: list[dict[str, Any]] = []
    for sym in sorted(by_asset.keys()):
        row = by_asset.get(sym)
        if not isinstance(row, dict):
            continue
        f_oi = row.get("oi_weighted_funding_8h_pct")
        okx_f = row.get("okx_funding_8h_pct")
        hl_f = row.get("hyperliquid_funding_8h_pct")

        if isinstance(f_oi, (int, float)):
            f8 = float(f_oi)
        else:
            vals = [float(x) for x in (okx_f, hl_f) if isinstance(x, (int, float))]
            if not vals:
                continue
            f8 = sum(vals) / len(vals)

        daily_yield_pct = f8 * 3.0
        gross_ann_pct = daily_yield_pct * 365.0
        net_30d_pct = (daily_yield_pct * 30.0) - round_trip_fee_pct
        net_ann_30d_rebal_pct = gross_ann_pct - (round_trip_fee_pct * 12.0)
        net_ann_90d_rebal_pct = gross_ann_pct - (round_trip_fee_pct * 4.0)
        breakeven_days = (round_trip_fee_pct / daily_yield_pct) if daily_yield_pct > 0 else None

        venue_vals = [float(x) for x in (okx_f, hl_f) if isinstance(x, (int, float))]
        dispersion_8h_pct = (max(venue_vals) - min(venue_vals)) if len(venue_vals) >= 2 else 0.0
        flip_risk = "HIGH" if (f8 < 0.003 or dispersion_8h_pct > 0.008) else ("MEDIUM" if f8 < 0.01 else "LOW")

        if f8 <= 0:
            status = "NEGATIVE_FUNDING_AVOID"
            verdict_th = f"{sym}: Funding ติดลบ/ศูนย์ ({f8:+.4f}%/8h) — ไม่คุ้มทำ Spot+Short Perp"
        elif gross_ann_pct >= 12.0 and breakeven_days is not None and breakeven_days <= 7.0 and net_30d_pct > 0.5:
            status = "ACTIONABLE_CARRY"
            verdict_th = (
                f"{sym}: คุ้มค่า! Gross {gross_ann_pct:.2f}%/ปี · คืนทุนค่าฟี {round_trip_fee_pct:.2f}% ใน {breakeven_days:.1f} วัน "
                f"(สุทธิ 30 วัน {net_30d_pct:+.2f}%)"
            )
        elif gross_ann_pct >= 5.0 and net_30d_pct > 0:
            status = "WATCH_LOW_YIELD"
            verdict_th = (
                f"{sym}: เฝ้าดู Yield ปานกลาง {gross_ann_pct:.2f}%/ปี · คืนทุนค่าฟีใน {breakeven_days:.1f} วัน "
                f"(สุทธิ 30 วัน {net_30d_pct:+.2f}%)"
            )
        else:
            status = "FEE_DRAG_TOO_HIGH"
            be_txt = f"{breakeven_days:.1f} วัน" if breakeven_days is not None else "ไม่มีวันคืนทุน"
            verdict_th = (
                f"{sym}: ค่าฟี {round_trip_fee_pct:.2f}% กินกำไรหนัก (Gross {gross_ann_pct:.2f}%/ปี · คืนทุน {be_txt})"
            )

        opportunities.append(
            {
                "symbol": str(sym).upper(),
                "funding_8h_pct": _clean_float(f8, 5),
                "daily_yield_pct": _clean_float(daily_yield_pct, 4),
                "gross_ann_yield_pct": _clean_float(gross_ann_pct, 2),
                "round_trip_fee_pct": round_trip_fee_pct,
                "breakeven_days": _clean_opt_float(breakeven_days, 2),
                "net_30d_yield_pct": _clean_float(net_30d_pct, 3),
                "net_ann_yield_30d_rebal_pct": _clean_float(net_ann_30d_rebal_pct, 2),
                "net_ann_yield_90d_rebal_pct": _clean_float(net_ann_90d_rebal_pct, 2),
                "okx_funding_8h_pct": _clean_opt_float(okx_f, 5),
                "hyperliquid_funding_8h_pct": _clean_opt_float(hl_f, 5),
                "cross_venue_dispersion_8h_pct": _clean_float(dispersion_8h_pct, 5),
                "hl_basis_bps": _clean_opt_float(row.get("hl_basis_bps"), 2),
                "agg_oi_usd_m": _clean_opt_float(row.get("agg_oi_usd_m"), 1),
                "funding_flip_risk": flip_risk,
                "margin_buffer_1x_pct": 100.0,
                "margin_buffer_2x_warning_pct": 50.0,
                "perp_2x_est_liq_move_pct": 45.0,
                "status": status,
                "verdict_th": verdict_th,
            }
        )

    opportunities.sort(key=lambda r: float(r["gross_ann_yield_pct"]), reverse=True)
    n_actionable = sum(1 for r in opportunities if r["status"] == "ACTIONABLE_CARRY")
    best = opportunities[0] if opportunities else None

    if not opportunities:
        scanner_status = "NO_FUNDING_DATA"
        summary_th = "ยังไม่มีข้อมูล Funding Rate จาก derivatives_macro.json"
    elif n_actionable > 0 and best is not None:
        scanner_status = "ACTIONABLE"
        summary_th = (
            f"พบโอกาส Funding Carry {n_actionable} ตัว · เด่นสุด {best['symbol']} "
            f"(Gross {best['gross_ann_yield_pct']:.2f}%/ปี, คืนทุนค่าฟี {best['breakeven_days']} วัน)"
        )
    elif best is not None:
        scanner_status = "WAIT_FOR_HIGHER_YIELD"
        summary_th = (
            f"ยังไม่มีตัวผ่านเกณฑ์ 12%/ปี · สูงสุดตอนนี้ {best['symbol']} "
            f"({best['gross_ann_yield_pct']:.2f}%/ปี, คืนทุน {best['breakeven_days']} วัน)"
        )
    else:
        scanner_status = "WAIT"
        summary_th = "รอข้อมูล Funding Rate"

    return {
        "name": "Funding Rate Carry Scanner (Market-Neutral)",
        "mode": "MONITOR_ONLY_NO_AUTO_HEDGE",
        "round_trip_fee_pct": round_trip_fee_pct,
        "source_updated_utc": doc.get("generated_utc"),
        "scanner_status": scanner_status,
        "n_assets": len(opportunities),
        "n_actionable": n_actionable,
        "best_opportunity": best,
        "opportunities": opportunities,
        "summary_th": summary_th,
    }


def run_core_engines(
    universe_dir: Path = DEFAULT_UNIVERSE_DIR,
    derivs_path: Path = DEFAULT_DERIVS_PATH,
    out_path: Path = DEFAULT_OUT_PATH,
    params: EngineAParams | None = None,
) -> dict[str, Any]:
    """Compute Engine A (causal backtest + live signals) and Engine B (funding carry)."""
    p = params or EngineAParams()
    now_iso = _now_iso()
    ohlcv_map = load_ohlcv_universe(universe_dir=universe_dir)
    derivs_doc = safe_read_json(derivs_path, default={}) or {}

    if not ohlcv_map:
        engine_a: dict[str, Any] = {
            "name": "Trend Following + Volatility Targeting + Cross-Sectional Momentum",
            "status": "NO_UNIVERSE_DATA",
            "params": asdict(p),
            "universe": [],
            "backtest_1x": {},
            "backtest_2x": {},
            "walk_forward": {"n_folds": 0, "positive_fold_pct": 0.0, "mean_oos_sharpe": 0.0, "folds": []},
            "parameter_plateau": {"grid_size": 0, "positive_ratio_pct": 0.0, "min_neighbor_sharpe": 0.0, "max_neighbor_sharpe": 0.0, "grid": []},
            "stage1_gates": {
                "min_years_2": False,
                "min_trades_100": False,
                "cost_2x_positive": False,
                "wf_oos_positive": False,
                "plateau_stable": False,
                "stage1_passed": False,
                "passed_count": 0,
                "total_gates": 5,
                "verdict_th": "ไม่มีไฟล์ข้อมูล data/universe/*.csv ในเครื่องนี้ (จะคำนวณอัตโนมัติใน GitHub Actions)",
            },
            "live_signals": _extract_live_signals(
                {"dates": [], "symbols": [], "indicators": {}, "target_weights": {}, "scores": {}, "regimes": [], "regime_scales": []},
                p,
            ),
        }
    else:
        sig_bundle = compute_engine_a_signals(ohlcv_map, p)
        bt_1x = run_engine_a_backtest(sig_bundle, p, cost_mult=1.0, include_curve=True)
        bt_2x = run_engine_a_backtest(sig_bundle, p, cost_mult=2.0, include_curve=False)
        wf = _build_walk_forward(sig_bundle, p, n_folds=5)
        plateau = _build_parameter_plateau(ohlcv_map, p)
        live = _extract_live_signals(sig_bundle, p)

        g_years = bool(bt_1x["years_tested"] >= 2.0)
        g_trades = bool(bt_1x["n_trades"] >= 100)
        g_cost2x = bool(bt_2x["total_ret_pct"] > 0.0 and bt_2x["sharpe"] > 0.30)
        g_wf = bool(wf["n_folds"] >= 5 and wf["positive_fold_pct"] >= 60.0 and wf["mean_oos_sharpe"] > 0.20)
        g_plateau = bool(plateau["positive_ratio_pct"] >= 70.0)
        passed_count = sum(1 for x in (g_years, g_trades, g_cost2x, g_wf, g_plateau) if x)
        stage1_passed = passed_count == 5

        if stage1_passed:
            verdict_th = (
                f"✅ ผ่านเกณฑ์ Stage 1 ครบ 5/5 (1x Sharpe {bt_1x['sharpe']:.2f}, 2x Sharpe {bt_2x['sharpe']:.2f}, "
                f"WF {wf['positive_fold_pct']:.0f}% บวก, Plateau {plateau['positive_ratio_pct']:.0f}%)"
            )
        else:
            missing: list[str] = []
            if not g_years:
                missing.append(f"ข้อมูล<{2}ปี({bt_1x['years_tested']})")
            if not g_trades:
                missing.append(f"ไม้<100({bt_1x['n_trades']})")
            if not g_cost2x:
                missing.append(f"2xไม่ผ่าน(Ret {bt_2x['total_ret_pct']:+.1f}%/Sh {bt_2x['sharpe']:.2f})")
            if not g_wf:
                missing.append(f"WFไม่ผ่าน({wf['positive_fold_pct']:.0f}%/Sh {wf['mean_oos_sharpe']:.2f})")
            if not g_plateau:
                missing.append(f"Plateauต่ำ({plateau['positive_ratio_pct']:.0f}%)")
            verdict_th = f"⏳ ผ่าน Stage 1 {passed_count}/5 เกณฑ์ — ยังติด: {', '.join(missing)}"

        engine_a = {
            "name": "Trend Following + Volatility Targeting + Cross-Sectional Momentum",
            "status": "OK",
            "params": asdict(p),
            "universe": sig_bundle["symbols"],
            "backtest_1x": bt_1x,
            "backtest_2x": bt_2x,
            "walk_forward": wf,
            "parameter_plateau": plateau,
            "stage1_gates": {
                "min_years_2": g_years,
                "min_trades_100": g_trades,
                "cost_2x_positive": g_cost2x,
                "wf_oos_positive": g_wf,
                "plateau_stable": g_plateau,
                "stage1_passed": stage1_passed,
                "passed_count": passed_count,
                "total_gates": 5,
                "verdict_th": verdict_th,
            },
            "live_signals": live,
        }

    engine_b = compute_engine_b_funding_carry(derivs_doc)

    payload: dict[str, Any] = {
        "schema_version": "2.0",
        "generated_utc": now_iso,
        "engine_a": engine_a,
        "engine_b": engine_b,
        "readiness_snapshot": {
            "stage1_backtest_passed": bool(engine_a["stage1_gates"]["stage1_passed"]),
            "stage1_passed_count": int(engine_a["stage1_gates"]["passed_count"]),
            "stage1_total_gates": int(engine_a["stage1_gates"]["total_gates"]),
            "stage2_paper_engine": "core_engine_a_trend_vol",
            "engine_b_status": engine_b["scanner_status"],
        },
    }

    if out_path is not None:
        atomic_write_json(out_path, payload, compact=False, keep_backup=True)
    return payload


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Unified Core Strategy Engines (A & B)")
    ap.add_argument("--universe-dir", type=Path, default=DEFAULT_UNIVERSE_DIR)
    ap.add_argument("--derivs-path", type=Path, default=DEFAULT_DERIVS_PATH)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT_PATH)
    args = ap.parse_args(argv)

    res = run_core_engines(universe_dir=args.universe_dir, derivs_path=args.derivs_path, out_path=args.out)
    ea = res["engine_a"]
    eb = res["engine_b"]
    g = ea["stage1_gates"]
    bt1 = ea.get("backtest_1x") or {}
    bt2 = ea.get("backtest_2x") or {}
    print(
        f"[core_strategy_engine] status={ea['status']} universe={ea['universe']} "
        f"trades={bt1.get('n_trades', 0)} 1x={bt1.get('total_ret_pct', 0)}% (Sh {bt1.get('sharpe', 0)}) "
        f"2x={bt2.get('total_ret_pct', 0)}% (Sh {bt2.get('sharpe', 0)}) "
        f"stage1={g['passed_count']}/{g['total_gates']} ({'PASS' if g['stage1_passed'] else 'HOLD'}) | "
        f"engine_b={eb['scanner_status']} ({eb['n_actionable']}/{eb['n_assets']} actionable)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
