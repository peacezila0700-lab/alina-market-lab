#!/usr/bin/env python3
"""ALINA Dual-Mode ฿10,000 Persistent Autonomous Bot League (50 Indicators, Zero VPS).

Separates every one of the 50 causal indicators into TWO independent autonomous bot leagues,
each starting with ฿10,000.00 per asset:
  1. `short_h1`: ⚡ เทรดสั้น (H1 รายชั่วโมง — ปิดแท่ง H1 แล้วคำนวณอัตโนมัติ)
  2. `long_d1`:  🐢 ถือยาว (D1 รายวัน — ปิดแท่ง D1 แล้วรันเทรนด์ระยะกลาง-ยาว)

Tracks BOTH Daily PnL (`daily_pnl` / `today_ret_pct` / `ret_3d_pct` / `ret_7d_pct`)
and Cumulative PnL (`cum_ret_pct`), with automatic Thai momentum tags:
  - 🔥 เพิ่งมาดีช่วงนี้
  - 🏆 ดีสม่ำเสมอทั้งภาพรวม
  - ⚠️ ภาพรวมดีแต่ช่วงนี้แผ่ว
  - 🔴 แพ้ต่อเนื่อง

State persists in `data/indicator_alerts/live_bot_league.json` (strictly forward-only
and idempotent; never resets unless `--reset` is explicitly passed).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402
from scripts.hourly_pulse import fetch_hourly_ohlc, sanitize_h1_bars  # noqa: E402
from scripts.indicator_arena import _all_arena_indicators  # noqa: E402

from scripts.atomic_io import atomic_write_json, safe_read_json  # noqa: E402

START_CAPITAL = 10_000.0
SQUAD_CAPITAL = 100_000.0
LIQUIDATION_FLOOR = 50.0
LEAGUE_ASSETS: tuple[str, ...] = (
    "BTC", "ETH", "GOLD", "SPY", "QQQ",
    "NVDA", "TSLA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "AMD", "PLTR", "COIN", "MSTR",
    "EURUSD", "SET_TH",
)
STATE_PATH = ROOT / "data" / "indicator_alerts" / "live_bot_league.json"
SQUADS_HISTORY_PATH = ROOT / "data" / "indicator_alerts" / "squads_history.json"
REBALANCE_AUDIT_PATH = ROOT / "data" / "indicator_alerts" / "rebalance_audit_log.json"

MAX_EQUITY_HISTORY = 14
MAX_DAILY_PNL = 35  # Must be >= 8 so ret_7d_pct / ret_14d_pct / ret_30d_pct compute real rolling windows
MAX_RECENT_TRADES = 10

ASSET_VOL_UNIT: dict[str, float] = {
    "BTC": 2.5,
    "ETH": 3.0,
    "GOLD": 1.2,
    "SPY": 1.0,
    "QQQ": 1.1,
    "NVDA": 2.4,
    "TSLA": 2.6,
    "AAPL": 1.3,
    "MSFT": 1.2,
    "GOOGL": 1.4,
    "AMZN": 1.5,
    "META": 1.8,
    "AMD": 2.3,
    "PLTR": 2.5,
    "COIN": 2.8,
    "MSTR": 3.0,
    "EURUSD": 0.45,
    "SET_TH": 0.8,
}

# Fallback bar carry rates when live derivatives funding is unavailable
CARRY_RATES_H1: dict[str, tuple[float, float]] = {
    "BTC": (0.0001 / 8.0, 0.0001 / 8.0),
    "ETH": (0.0001 / 8.0, 0.0001 / 8.0),
    "GOLD": (0.0, 0.00025 / 24.0),
    "SPY": (0.0, 0.00025 / 24.0),
    "EURUSD": (0.0, 0.00015 / 24.0),
}

OKX_LEAGUE_MAP = {
    "BTC": "BTC-USDT",
    "ETH": "ETH-USDT",
}

BINANCE_LEAGUE_MAP = {
    "BTC": "BTCUSDT",
    "ETH": "ETHUSDT",
    "GOLD": "PAXGUSDT",
}
YAHOO_LEAGUE_MAP = {
    "BTC": "BTC-USD",
    "ETH": "ETH-USD",
    "GOLD": "GC=F",
    "SPY": "SPY",
    "QQQ": "QQQ",
    "NVDA": "NVDA",
    "TSLA": "TSLA",
    "AAPL": "AAPL",
    "MSFT": "MSFT",
    "GOOGL": "GOOGL",
    "AMZN": "AMZN",
    "META": "META",
    "AMD": "AMD",
    "PLTR": "PLTR",
    "COIN": "COIN",
    "MSTR": "MSTR",
    "EURUSD": "EURUSD=X",
    "SET_TH": "^SET.BK",
}


def _to_iso_z(ts: pd.Timestamp | datetime) -> str:
    t = pd.Timestamp(ts)
    if t.tzinfo is None:
        t = t.tz_localize(timezone.utc)
    else:
        t = t.tz_convert(timezone.utc)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _fetch_binance_h1(binance_sym: str, now_utc: datetime, limit: int = 250) -> pd.DataFrame:
    url = f"https://data-api.binance.vision/api/v3/klines?symbol={binance_sym}&interval=1h&limit={limit}"
    req = urllib.request.Request(url, headers={"User-Agent": "ALINA-Bot-League/2.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = json.loads(resp.read().decode("utf-8"))
    now_ms = int(now_utc.timestamp() * 1000)
    rows: list[dict[str, Any]] = []
    for k in raw:
        close_time_ms = int(k[6])
        if close_time_ms > now_ms:
            continue
        o, h, l, c, v = float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5])
        if not (np.isfinite(o) and np.isfinite(h) and np.isfinite(l) and np.isfinite(c)) or c <= 0:
            continue
        rows.append({
            "ts": pd.Timestamp(int(k[0]), unit="ms", tz=timezone.utc),
            "open": o,
            "high": max(h, o, c),
            "low": min(l, o, c),
            "close": c,
            "volume": max(0.0, v) if np.isfinite(v) else 0.0,
        })
    if not rows:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    df = pd.DataFrame(rows).set_index("ts")
    return df[~df.index.duplicated(keep="last")].sort_index()


def _load_cached_h1_fallback(sym: str) -> pd.DataFrame:
    cache_path = ROOT / "data" / "indicator_alerts" / "hourly_bars_cache.json"
    if cache_path.exists():
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
            bars = (cache.get("symbols") or {}).get(sym) or []
            if len(bars) >= 60:
                rows = []
                for b in bars:
                    c = float(b["c"])
                    o = float(b.get("o", c))
                    h = float(b.get("h", c))
                    l = float(b.get("l", c))
                    v = float(b.get("v", 0.0))
                    ts = pd.Timestamp(b["t"])
                    ts = ts.tz_convert(timezone.utc) if ts.tzinfo else ts.tz_localize(timezone.utc)
                    rows.append({
                        "ts": ts,
                        "open": o,
                        "high": max(h, o, c),
                        "low": min(l, o, c),
                        "close": c,
                        "volume": max(0.0, v) if np.isfinite(v) else 0.0,
                    })
                df = pd.DataFrame(rows).set_index("ts")
                return df[~df.index.duplicated(keep="last")].sort_index()
        except Exception:  # noqa: BLE001
            pass

    # Strict timeframe purity: never mix D1 bars into short_h1 when H1 is unavailable
    return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])


def hampel_filter_ohlc(df: pd.DataFrame, window: int = 15, n_sigmas: float = 5.5) -> tuple[pd.DataFrame, int]:
    """Scrub isolated bad ticks / flash-crash data errors using a rolling Median Absolute Deviation (Hampel) filter."""
    if df.empty or len(df) < max(7, window // 2):
        return df, 0
    out = df.copy()
    closes = pd.to_numeric(out["close"], errors="coerce")
    med = closes.rolling(window, center=True, min_periods=5).median().bfill().ffill()
    mad = (closes - med).abs().rolling(window, center=True, min_periods=5).median().bfill().ffill()
    # Scale MAD to Gaussian sigma (~1.4826); add 0.5% floor so flat series aren't falsely flagged
    thresh = np.maximum(1.4826 * mad * n_sigmas, med * 0.045)
    # Only scrub isolated single-bar spikes (reverts back near median on adjacent bar)
    prev_c = closes.shift(1).bfill()
    next_c = closes.shift(-1).ffill()
    reverts = ((prev_c - med).abs() < thresh * 0.6) & ((next_c - med).abs() < thresh * 0.6)
    bad = ((closes - med).abs() > thresh) & reverts
    # Also catch extreme single-bar data-poison jumps (>35% in one bar that revert)
    pct_jump = closes.pct_change().abs().fillna(0.0)
    poison = (pct_jump > 0.35) & reverts
    mask = bad | poison
    n_fixed = int(mask.sum())
    if n_fixed > 0:
        for col in ("open", "high", "low", "close"):
            if col in out.columns:
                out.loc[mask, col] = med.loc[mask]
    return out, n_fixed


def _fetch_okx_h1(okx_sym: str, now_utc: datetime, limit: int = 240) -> pd.DataFrame:
    """Geo-unblocked OKX public H1 candles failover (no API key required)."""
    url = f"https://www.okx.com/api/v5/market/candles?instId={okx_sym}&bar=1H&limit={min(limit, 300)}"
    req = urllib.request.Request(url, headers={"User-Agent": "ALINA-Bot-League/2.1"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    raw = payload.get("data") or []
    now_ms = int(now_utc.timestamp() * 1000)
    rows: list[dict[str, Any]] = []
    for k in raw:
        ts_ms = int(k[0])
        if ts_ms + 3_600_000 > now_ms:
            continue
        o, h, l, c, v = float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5])
        if not (np.isfinite(o) and np.isfinite(h) and np.isfinite(l) and np.isfinite(c)) or c <= 0:
            continue
        rows.append({
            "ts": pd.Timestamp(ts_ms, unit="ms", tz=timezone.utc),
            "open": o,
            "high": max(h, o, c),
            "low": min(l, o, c),
            "close": c,
            "volume": max(0.0, v) if np.isfinite(v) else 0.0,
        })
    if not rows:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    df = pd.DataFrame(rows).set_index("ts")
    return df[~df.index.duplicated(keep="last")].sort_index()


def _live_carry_rates_h1(sym: str) -> tuple[float, float]:
    """Use real live perp funding rate from derivatives_macro.json for BTC/ETH when fresh, else static fallback."""
    default_l, default_s = CARRY_RATES_H1.get(sym, (0.0, 0.0002 / 24.0))
    if sym not in ("BTC", "ETH"):
        return default_l, default_s
    dm_path = ROOT / "data" / "pro" / "derivatives_macro.json"
    dm = safe_read_json(dm_path, fallback_bak=False)
    if isinstance(dm, dict):
        row = (dm.get("funding_oi") or {}).get(sym) or {}
        fr_8h_pct = row.get("funding_8h_pct")
        if isinstance(fr_8h_pct, (int, float)) and math.isfinite(fr_8h_pct):
            # Funding rate per 1h (positive = longs pay shorts, negative = shorts pay longs)
            fr_1h = float(np.clip(fr_8h_pct / 100.0 / 8.0, -0.0005, 0.0008))
            return max(0.0, fr_1h), max(0.0, -fr_1h)
    return default_l, default_s


def stationary_block_bootstrap_ci(
    returns: np.ndarray,
    *,
    n_boot: int = 300,
    mean_block_len: float = 6.0,
    seed: int = 42,
) -> tuple[float, float, float]:
    """Politis-Romano Stationary Block Bootstrap (geometric random block length) 95% CI for cumulative return (%)."""
    arr = np.asarray(returns, dtype=float)
    arr = arr[np.isfinite(arr)]
    n = len(arr)
    if n < 5:
        tot = float((np.prod(1.0 + arr) - 1.0) * 100.0) if n > 0 else 0.0
        return round(tot, 2), round(tot, 2), round(tot, 2)
    rng = np.random.default_rng(seed)
    p_new = 1.0 / max(1.5, min(mean_block_len, n / 2.0))
    samples = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        idx = int(rng.integers(0, n))
        cum = 1.0
        for _ in range(n):
            cum *= max(0.05, 1.0 + float(arr[idx]))
            if rng.random() < p_new:
                idx = int(rng.integers(0, n))
            else:
                idx = (idx + 1) % n
        samples[b] = (cum - 1.0) * 100.0
    lo, med, hi = np.percentile(samples, [2.5, 50.0, 97.5])
    return round(float(lo), 2), round(float(med), 2), round(float(hi), 2)


def _compute_drift_and_risk(bar_rets: np.ndarray, is_h1: bool) -> dict[str, Any]:
    """Compute Sortino, Ulcer Index, CVaR 95%, Max Underwater Bars, and Page-Hinkley/CUSUM drift alert."""
    arr = np.asarray(bar_rets, dtype=float)
    arr = arr[np.isfinite(arr)]
    if len(arr) < 4:
        return {
            "sortino": 0.0,
            "ulcer_index": 0.0,
            "cvar_95_pct": 0.0,
            "max_underwater_bars": 0,
            "drift_flag": False,
            "drift_note_th": "ข้อมูลยังน้อย",
        }
    ann = math.sqrt(8760.0 if is_h1 else 252.0)
    mean_r = float(np.mean(arr))
    downside = arr[arr < 0.0]
    down_std = float(np.sqrt(np.mean(downside ** 2))) if len(downside) > 0 else 1e-6
    sortino = round(float(np.clip((mean_r / max(down_std, 1e-6)) * ann, -20.0, 20.0)), 2)

    eq = np.cumprod(1.0 + arr)
    peaks = np.maximum.accumulate(eq)
    dd_pct = ((eq / np.maximum(peaks, 1e-9)) - 1.0) * 100.0
    ulcer = round(float(np.sqrt(np.mean(dd_pct ** 2))), 2)

    # Max consecutive bars underwater
    max_uw = 0
    cur_uw = 0
    for d in dd_pct:
        if d < -0.05:
            cur_uw += 1
            if cur_uw > max_uw:
                max_uw = cur_uw
        else:
            cur_uw = 0

    q5 = float(np.percentile(arr, 5.0))
    tail = arr[arr <= q5]
    cvar_95 = round(float(np.mean(tail) * 100.0) if len(tail) else q5 * 100.0, 2)

    # Page-Hinkley downward concept-drift detector on strategy bar returns
    delta = 0.0005
    lam = 0.035
    ph_mean = 0.0
    ph_sum = 0.0
    ph_max = 0.0
    drift = False
    for i, r in enumerate(arr):
        ph_mean = ph_mean + (float(r) - ph_mean) / (i + 1)
        ph_sum += (ph_mean - float(r) - delta)
        ph_max = max(ph_max, ph_sum)
        if ph_sum > lam:
            drift = True

    return {
        "sortino": sortino,
        "ulcer_index": ulcer,
        "cvar_95_pct": cvar_95,
        "max_underwater_bars": int(max_uw),
        "drift_flag": drift,
        "drift_note_th": "⚠️ ตรวจพบฟอร์มดรอปผิดปกติ (Page-Hinkley)" if drift else "ปกติ",
    }


def fetch_closed_h1_with_source(sym: str, now_utc: datetime | None = None) -> tuple[pd.DataFrame, str]:
    cur = now_utc or datetime.now(timezone.utc)
    if cur.tzinfo is None:
        cur = cur.replace(tzinfo=timezone.utc)

    b_sym = BINANCE_LEAGUE_MAP.get(sym)
    if b_sym:
        try:
            df_b = _fetch_binance_h1(b_sym, cur, limit=250)
            df_b, _ = sanitize_h1_bars(df_b, sym=sym)
            df_b, _ = hampel_filter_ohlc(df_b)
            if len(df_b) >= 60:
                if sym == "GOLD":
                    return df_b, f"Binance {b_sym} (PAXG tokenized gold spot proxy, 24/7 H1)"
                return df_b, f"Binance {b_sym} Spot (24/7 H1)"
        except Exception:  # noqa: BLE001
            pass

    okx_sym = OKX_LEAGUE_MAP.get(sym)
    if okx_sym:
        try:
            df_o = _fetch_okx_h1(okx_sym, cur, limit=240)
            df_o, _ = sanitize_h1_bars(df_o, sym=sym)
            df_o, _ = hampel_filter_ohlc(df_o)
            if len(df_o) >= 60:
                return df_o, f"OKX {okx_sym} Spot Failover (24/7 H1)"
        except Exception:  # noqa: BLE001
            pass

    y_sym = YAHOO_LEAGUE_MAP.get(sym)
    if y_sym:
        try:
            df_y, _ = fetch_hourly_ohlc(y_sym, range_str="30d", now_utc=cur)
            df_y, _ = sanitize_h1_bars(df_y, sym=sym)
            df_y, _ = hampel_filter_ohlc(df_y)
            if len(df_y) >= 60:
                note = f"Yahoo {y_sym}" + (" (COMEX Futures)" if y_sym == "GC=F" else " (H1)")
                return df_y, note
        except Exception:  # noqa: BLE001
            pass

    df_cache = _load_cached_h1_fallback(sym)
    if not df_cache.empty:
        df_cache, _ = hampel_filter_ohlc(df_cache)
        return df_cache, f"Local hourly_bars_cache.json ({sym} H1)"
    return df_cache, "unavailable"


def fetch_closed_h1_for_league(sym: str, now_utc: datetime | None = None) -> pd.DataFrame:
    df, _ = fetch_closed_h1_with_source(sym, now_utc=now_utc)
    return df


def fetch_d1_for_league(sym: str) -> pd.DataFrame:
    d1_path = ROOT / "data" / "universe" / f"{sym}.csv"
    if not d1_path.exists():
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    try:
        df = load_ohlc(d1_path).tail(260).copy()
        if df.index.tz is None:
            df.index = df.index.tz_localize(timezone.utc)
        else:
            df.index = df.index.tz_convert(timezone.utc)
        if "volume" not in df.columns:
            df["volume"] = 1.0
        return df
    except Exception:  # noqa: BLE001
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])


def _classify_momentum_tag(
    *,
    is_liquidated: bool,
    n_days: int,
    n_trades: int,
    cum_ret_pct: float,
    today_ret_pct: float,
    ret_3d_pct: float,
    vol_scale: float = 1.0,
) -> str:
    vs = max(0.3, float(vol_scale))
    if is_liquidated:
        return "💀 พอร์ตแตก"
    if n_days < 2 and n_trades == 0:
        return "🆕 เพิ่งเริ่ม"
    if cum_ret_pct >= 1.0 * vs and ret_3d_pct >= 0.4 * vs:
        return "🏆 ดีสม่ำเสมอทั้งภาพรวม"
    if cum_ret_pct < 0.8 * vs and (today_ret_pct >= 0.4 * vs or ret_3d_pct >= 0.7 * vs):
        return "🔥 เพิ่งมาดีช่วงนี้"
    if cum_ret_pct >= 1.0 * vs and ret_3d_pct <= -0.4 * vs:
        return "⚠️ ภาพรวมดีแต่ช่วงนี้แผ่ว"
    if cum_ret_pct <= -1.0 * vs and ret_3d_pct <= -0.2 * vs:
        return "🔴 แพ้ต่อเนื่อง"
    return "⚪ ทรงตัว"


def _update_daily_pnl_and_momentum(
    bot: dict[str, Any],
    d_str: str,
    eq_val: float,
    bar_closed_trades: int,
    vol_scale: float = 1.0,
) -> None:
    dpnl: list[list[Any]] = bot.setdefault("daily_pnl", [])
    eq_r = round(eq_val, 1)
    if not dpnl:
        open_eq = START_CAPITAL
        bot["day_open_equity"] = round(open_eq, 2)
        day_ret = round((eq_val / max(open_eq, 1e-9) - 1.0) * 100.0, 2)
        dpnl.append([d_str, eq_r, day_ret, bar_closed_trades])
    elif dpnl[-1][0] != d_str:
        prev_close = float(dpnl[-1][1])
        open_eq = prev_close if prev_close > 0 else float(bot.get("day_open_equity", START_CAPITAL))
        bot["day_open_equity"] = round(open_eq, 2)
        day_ret = round((eq_val / max(open_eq, 1e-9) - 1.0) * 100.0, 2)
        dpnl.append([d_str, eq_r, day_ret, bar_closed_trades])
    else:
        open_eq = float(bot.get("day_open_equity") or (dpnl[-2][1] if len(dpnl) >= 2 else START_CAPITAL))
        day_ret = round((eq_val / max(open_eq, 1e-9) - 1.0) * 100.0, 2)
        dpnl[-1][1] = eq_r
        dpnl[-1][2] = day_ret
        dpnl[-1][3] = int(dpnl[-1][3]) + bar_closed_trades

    dpnl = dpnl[-MAX_DAILY_PNL:]
    bot["daily_pnl"] = dpnl

    today_ret_pct = float(dpnl[-1][2]) if dpnl else 0.0
    eq_3d_ago = float(dpnl[-4][1]) if len(dpnl) >= 4 else START_CAPITAL
    eq_7d_ago = float(dpnl[-8][1]) if len(dpnl) >= 8 else START_CAPITAL
    eq_14d_ago = float(dpnl[-15][1]) if len(dpnl) >= 15 else START_CAPITAL
    eq_30d_ago = float(dpnl[-31][1]) if len(dpnl) >= 31 else START_CAPITAL
    ret_3d_pct = round((eq_val / max(eq_3d_ago, 1e-9) - 1.0) * 100.0, 2) if eq_3d_ago > 0 else 0.0
    ret_7d_pct = round((eq_val / max(eq_7d_ago, 1e-9) - 1.0) * 100.0, 2) if eq_7d_ago > 0 else 0.0
    ret_14d_pct = round((eq_val / max(eq_14d_ago, 1e-9) - 1.0) * 100.0, 2) if eq_14d_ago > 0 else 0.0
    ret_30d_pct = round((eq_val / max(eq_30d_ago, 1e-9) - 1.0) * 100.0, 2) if eq_30d_ago > 0 else 0.0
    cum_ret_pct = round((eq_val / START_CAPITAL - 1.0) * 100.0, 2)

    bot["today_ret_pct"] = round(today_ret_pct, 2)
    bot["ret_3d_pct"] = ret_3d_pct
    bot["ret_7d_pct"] = ret_7d_pct
    bot["ret_14d_pct"] = ret_14d_pct
    bot["ret_30d_pct"] = ret_30d_pct
    bot["cum_ret_pct"] = cum_ret_pct
    bot["ret_pct"] = cum_ret_pct
    bot["momentum_tag_th"] = _classify_momentum_tag(
        is_liquidated=bot.get("status") == "LIQUIDATED",
        n_days=len(dpnl),
        n_trades=int(bot.get("trades", 0)),
        cum_ret_pct=cum_ret_pct,
        today_ret_pct=today_ret_pct,
        ret_3d_pct=ret_3d_pct,
        vol_scale=vol_scale,
    )


def _compact_bot_history(bot: dict[str, Any]) -> None:
    bot.setdefault("has_closed_trades", bool(int(bot.get("trades", 0)) > 0))
    bot.setdefault("profit_factor", 0.0)
    bot.setdefault("gross_profit", 0.0)
    bot.setdefault("gross_loss", 0.0)
    bot.setdefault("cur_consec_losses", 0)
    bot.setdefault("max_consec_losses", 0)
    bot.setdefault("funding_paid", 0.0)
    bot.setdefault("pending_carry", 0.0)

    hist = bot.get("equity_history") or []
    bot["equity_history"] = [
        [h[0], int(round(float(h[1])))]
        for h in hist[-MAX_EQUITY_HISTORY:]
        if isinstance(h, (list, tuple)) and len(h) >= 2
    ]
    bot["daily_pnl"] = (bot.get("daily_pnl") or [])[-MAX_DAILY_PNL:]
    bot["recent_trades"] = (bot.get("recent_trades") or [])[-MAX_RECENT_TRADES:]


def _init_bot_record(
    ind_name: str,
    ind_group: str,
    sig_now: float,
    seed_close: float,
    seed_bar_iso: str,
    one_way_cost: float,
    vol_scale: float = 1.0,
) -> dict[str, Any]:
    cash = START_CAPITAL
    total_fees = 0.0
    position = "FLAT"
    entry_price: float | None = None
    entry_bar_utc: str | None = None
    last_action_th = "รอดูจังหวะ (FLAT)"

    if sig_now != 0.0:
        position = "LONG" if sig_now > 0.0 else "SHORT"
        entry_price = float(seed_close)
        fee = cash * one_way_cost
        cash = max(0.0, cash - fee)
        total_fees += fee
        entry_bar_utc = seed_bar_iso
        last_action_th = f"เริ่มเปิด {position} @ {entry_price:.4g}"

    equity = round(cash, 2)
    seed_label = seed_bar_iso[5:16].replace("T", " ")
    seed_date = seed_bar_iso[:10]
    bot: dict[str, Any] = {
        "indicator": ind_name,
        "group": ind_group,
        "status": "ACTIVE",
        "position": position,
        "cash_balance": round(cash, 4),
        "equity": equity,
        "peak_equity": round(max(START_CAPITAL, equity), 2),
        "day_open_equity": START_CAPITAL,
        "ret_pct": round((equity / START_CAPITAL - 1.0) * 100.0, 2),
        "cum_ret_pct": round((equity / START_CAPITAL - 1.0) * 100.0, 2),
        "today_ret_pct": 0.0,
        "ret_3d_pct": 0.0,
        "ret_7d_pct": 0.0,
        "momentum_tag_th": "🆕 เพิ่งเริ่ม",
        "unrealized_pct": 0.0,
        "max_dd_pct": round((equity / START_CAPITAL - 1.0) * 100.0, 2),
        "trades": 0,
        "wins": 0,
        "losses": 0,
        "win_rate_pct": 0.0,
        "has_closed_trades": False,
        "profit_factor": 0.0,
        "gross_profit": 0.0,
        "gross_loss": 0.0,
        "cur_consec_losses": 0,
        "max_consec_losses": 0,
        "funding_paid": 0.0,
        "pending_carry": 0.0,
        "total_fees": round(total_fees, 2),
        "entry_price": round(entry_price, 6) if entry_price is not None else None,
        "entry_bar_utc": entry_bar_utc,
        "last_action_th": last_action_th,
        "equity_history": [[seed_label, int(round(equity))]],
        "daily_pnl": [],
        "recent_trades": [],
    }
    _update_daily_pnl_and_momentum(bot, seed_date, round(equity, 2), 0, vol_scale=vol_scale)
    return bot


def _mark_liquidated(
    bot: dict[str, Any],
    *,
    ts_label: str,
    d_str: str,
    bar_closed_trades: int,
    reason_th: str,
    vol_scale: float = 1.0,
) -> None:
    bot["status"] = "LIQUIDATED"
    bot["cash_balance"] = 0.0
    bot["equity"] = 0.0
    bot["position"] = "FLAT"
    bot["entry_price"] = None
    bot["entry_bar_utc"] = None
    bot["pending_carry"] = 0.0
    bot["unrealized_pct"] = 0.0
    bot["max_dd_pct"] = -100.0
    bot["win_rate_pct"] = round((bot["wins"] / bot["trades"] * 100.0) if bot["trades"] else 0.0, 1)
    bot["last_action_th"] = reason_th
    _update_daily_pnl_and_momentum(bot, d_str, 0.0, bar_closed_trades, vol_scale=vol_scale)
    hist = bot.setdefault("equity_history", [])
    hist.append([ts_label, 0])
    bot["equity_history"] = hist[-MAX_EQUITY_HISTORY:]


def _advance_single_bot_on_bars(
    bot: dict[str, Any],
    new_idxs: list[int],
    closes: np.ndarray,
    sig: np.ndarray,
    bar_isos: list[str],
    one_way_cost: float,
    *,
    opens: np.ndarray | None = None,
    highs: np.ndarray | None = None,
    lows: np.ndarray | None = None,
    base_comm: float | None = None,
    base_slip: float | None = None,
    slip_mults: np.ndarray | None = None,
    carry_long: float = 0.0,
    carry_short: float = 0.0,
    vol_scale: float = 1.0,
) -> None:
    _compact_bot_history(bot)
    for idx in new_idxs:
        if bot.get("status") == "LIQUIDATED":
            continue

        open_px = float(opens[idx]) if opens is not None else float(closes[idx])
        if not np.isfinite(open_px) or open_px <= 0.0:
            open_px = float(closes[idx])
        close_px = float(closes[idx])
        high_px = float(highs[idx]) if highs is not None else max(open_px, close_px)
        low_px = float(lows[idx]) if lows is not None else min(open_px, close_px)

        ts_iso = bar_isos[idx]
        ts_label = ts_iso[5:16].replace("T", " ")
        d_str = ts_iso[:10]

        # Execute exact indicator signal on closed bar idx (`sig[idx]`) with realistic spread/slippage fill
        exec_sig = float(sig[idx])
        target = "LONG" if exec_sig > 0.0 else ("SHORT" if exec_sig < 0.0 else "FLAT")
        bot["current_signal"] = target
        bot["signal_matched"] = True

        s_mult = float(slip_mults[idx]) if slip_mults is not None else 1.0
        eff_slip = (base_slip if base_slip is not None else (one_way_cost * 0.5)) * s_mult
        eff_comm = base_comm if base_comm is not None else (one_way_cost * 0.5)
        eff_cost = eff_comm + eff_slip

        bar_closed_trades = 0

        if bot["position"] != target:
            if bot["position"] != "FLAT" and bot.get("entry_price"):
                entry_px = float(bot["entry_price"])
                mult = 1.0 if bot["position"] == "LONG" else -1.0
                exit_fill_px = close_px * (1.0 - eff_slip) if bot["position"] == "LONG" else close_px * (1.0 + eff_slip)
                gross_r = mult * (exit_fill_px / max(entry_px, 1e-9) - 1.0)
                pending_c = float(bot.get("pending_carry", 0.0))
                prev_cash = float(bot["cash_balance"])
                exit_equity_pre_fee = max(0.0, prev_cash * (1.0 + gross_r) - pending_c)
                exit_fee = exit_equity_pre_fee * eff_comm
                new_cash = max(0.0, exit_equity_pre_fee - exit_fee)
                net_pnl_thb = new_cash - prev_cash
                net_trade_pct = (new_cash / max(prev_cash, 1e-9) - 1.0) * 100.0

                closed_side = bot["position"]
                bot["pending_carry"] = 0.0
                bot["cash_balance"] = round(new_cash, 4)
                bot["total_fees"] = round(float(bot["total_fees"]) + exit_fee, 2)
                bot["trades"] = int(bot["trades"]) + 1
                bot["has_closed_trades"] = True
                bar_closed_trades += 1
                if net_pnl_thb > 0.0:
                    bot["wins"] = int(bot["wins"]) + 1
                    bot["gross_profit"] = round(float(bot.get("gross_profit", 0.0)) + net_pnl_thb, 2)
                    bot["cur_consec_losses"] = 0
                else:
                    bot["losses"] = int(bot["losses"]) + 1
                    bot["gross_loss"] = round(float(bot.get("gross_loss", 0.0)) + abs(net_pnl_thb), 2)
                    cur_cl = int(bot.get("cur_consec_losses", 0)) + 1
                    bot["cur_consec_losses"] = cur_cl
                    bot["max_consec_losses"] = max(int(bot.get("max_consec_losses", 0)), cur_cl)

                gp = float(bot.get("gross_profit", 0.0))
                gl = float(bot.get("gross_loss", 0.0))
                bot["profit_factor"] = round(gp / gl, 2) if gl > 1e-6 else (99.0 if gp > 0.0 else 0.0)

                recent = bot.setdefault("recent_trades", [])
                recent.append({
                    "order_no": int(bot["trades"]),
                    "side": closed_side,
                    "signal_cmd": f"อินดิเคเตอร์สั่ง {closed_side} → สลับเป็น {target}",
                    "entry_bar": (bot.get("entry_bar_utc") or ts_iso)[5:16].replace("T", " "),
                    "exit_bar": ts_label,
                    "signal_px": round(float(bot.get("entry_signal_price") or entry_px), 6),
                    "entry_px": round(entry_px, 6),
                    "exit_signal_px": round(close_px, 6),
                    "exit_px": round(exit_fill_px, 6),
                    "slip_bps": round(eff_slip * 20000.0, 1),
                    "fee_thb": round(exit_fee * 2.0, 2),
                    "net_thb": round(net_pnl_thb, 2),
                    "net_pct": round(net_trade_pct, 2),
                    "equity_after": round(new_cash, 2),
                })
                bot["recent_trades"] = recent[-MAX_RECENT_TRADES:]

                if new_cash <= LIQUIDATION_FLOOR:
                    _mark_liquidated(
                        bot,
                        ts_label=ts_label,
                        d_str=d_str,
                        bar_closed_trades=bar_closed_trades,
                        reason_th="💀 พอร์ตแตก (เหลือ 0)",
                        vol_scale=vol_scale,
                    )
                    continue

            if target != "FLAT":
                entry_fill_px = close_px * (1.0 + eff_slip) if target == "LONG" else close_px * (1.0 - eff_slip)
                entry_fee = float(bot["cash_balance"]) * eff_comm
                bot["cash_balance"] = round(max(0.0, float(bot["cash_balance"]) - entry_fee), 4)
                bot["total_fees"] = round(float(bot["total_fees"]) + entry_fee, 2)
                bot["pending_carry"] = 0.0
                bot["position"] = target
                bot["entry_signal_price"] = round(close_px, 6)
                bot["entry_price"] = round(entry_fill_px, 6)
                bot["entry_slip_bps"] = round(eff_slip * 10000.0, 1)
                bot["entry_bar_utc"] = ts_iso
                bot["last_action_th"] = f"ออกออเดอร์ {target} ตามสัญญาณ @ {close_px:.4g} (จับคู่จริง {entry_fill_px:.4g})"
            else:
                bot["position"] = "FLAT"
                bot["pending_carry"] = 0.0
                bot["entry_signal_price"] = None
                bot["entry_price"] = None
                bot["entry_bar_utc"] = None
                bot["last_action_th"] = f"ปิดออเดอร์ถือเงินสดตามสัญญาณ @ {close_px:.4g}"

        # Funding / short-borrow carry while holding position during bar idx + intrabar wick liquidation check
        if bot["position"] != "FLAT" and bot.get("entry_price"):
            epx = max(float(bot["entry_price"]), 1e-9)
            mult = 1.0 if bot["position"] == "LONG" else -1.0
            c_rate = carry_long if bot["position"] == "LONG" else carry_short
            if c_rate > 0.0:
                mid_unr = mult * (close_px / epx - 1.0)
                est_notional = max(0.0, float(bot["cash_balance"]) * (1.0 + mid_unr))
                bar_carry = est_notional * c_rate
                bot["pending_carry"] = round(float(bot.get("pending_carry", 0.0)) + bar_carry, 4)
                bot["funding_paid"] = round(float(bot.get("funding_paid", 0.0)) + bar_carry, 4)

            pending_c = float(bot.get("pending_carry", 0.0))
            worst_px = min(low_px, close_px) if bot["position"] == "LONG" else max(high_px, close_px)
            worst_unr = mult * (worst_px / epx - 1.0)
            worst_eq = max(0.0, float(bot["cash_balance"]) * (1.0 + worst_unr) - pending_c)
            if worst_eq <= LIQUIDATION_FLOOR:
                _mark_liquidated(
                    bot,
                    ts_label=ts_label,
                    d_str=d_str,
                    bar_closed_trades=bar_closed_trades,
                    reason_th="💀 พอร์ตแตก (ไส้เทียนชนพื้น)",
                    vol_scale=vol_scale,
                )
                continue

            unr = mult * (close_px / epx - 1.0)
            eq_val = round(max(0.0, float(bot["cash_balance"]) * (1.0 + unr) - pending_c), 2)
            bot["unrealized_pct"] = round(unr * 100.0, 2)
        else:
            bot["unrealized_pct"] = 0.0
            eq_val = round(float(bot["cash_balance"]), 2)

        if eq_val <= LIQUIDATION_FLOOR:
            _mark_liquidated(
                bot,
                ts_label=ts_label,
                d_str=d_str,
                bar_closed_trades=bar_closed_trades,
                reason_th="💀 พอร์ตแตก (เหลือ 0)",
                vol_scale=vol_scale,
            )
            continue

        bot["equity"] = eq_val
        peak = max(float(bot.get("peak_equity", START_CAPITAL)), float(bot["equity"]))
        bot["peak_equity"] = round(peak, 2)
        dd = (float(bot["equity"]) / max(peak, 1e-9) - 1.0) * 100.0
        bot["max_dd_pct"] = round(min(float(bot.get("max_dd_pct", 0.0)), dd), 2)
        bot["win_rate_pct"] = round((bot["wins"] / bot["trades"] * 100.0) if bot["trades"] else 0.0, 1)

        _update_daily_pnl_and_momentum(bot, d_str, float(bot["equity"]), bar_closed_trades, vol_scale=vol_scale)

        hist = bot.setdefault("equity_history", [])
        hist.append([ts_label, int(round(bot["equity"]))])
        bot["equity_history"] = hist[-MAX_EQUITY_HISTORY:]


def _is_live_blackout_active() -> bool:
    intel_path = ROOT / "data" / "indicator_alerts" / "intelligence_latest.json"
    if not intel_path.exists():
        return False
    try:
        intel = json.loads(intel_path.read_text(encoding="utf-8"))
        blk = str(((intel.get("blackout") or {}).get("status")) or "").upper()
        return blk in ("RED_BLACKOUT_24H", "RED")
    except Exception:  # noqa: BLE001
        return False


def _build_causal_top5_signals(
    sig_by_ind: dict[str, np.ndarray],
    opens: np.ndarray,
    closes: np.ndarray,
    rel_range: np.ndarray,
    med_range: np.ndarray,
    live_blackout: bool,
) -> tuple[np.ndarray, np.ndarray, list[str]]:
    """Build strictly causal Top-5 consensus signal + volatility/blackout-guarded signal."""
    n = len(closes)
    if not sig_by_ind or n == 0:
        z = np.zeros(n, dtype=float)
        return z, z, []

    names = sorted(sig_by_ind.keys())
    mat = np.vstack([sig_by_ind[name] for name in names])  # (K, n)
    prev_opens = np.roll(opens, 1)
    prev_opens[0] = opens[0]
    next_bar_open_ret = np.zeros(n, dtype=float)
    if n > 2:
        # Return attributable to signal mat[:, t] when filled at open[t+1] -> marked to close[t+1]
        #Wait strictly causal at time t (to pick signal for bar t+1 open): look ONLY at realized returns <= bar t!
        next_bar_open_ret[1:] = (closes[1:] / np.maximum(opens[1:], 1e-9)) - 1.0

    pos_at_open = np.zeros_like(mat)
    pos_at_open[:, 1:] = mat[:, :-1]
    ind_bar_ret = pos_at_open * next_bar_open_ret[None, :]
    roll_window = min(48, max(12, n // 3))
    csum = np.cumsum(ind_bar_ret, axis=1)
    roll_score = csum.copy()
    if n > roll_window:
        roll_score[:, roll_window:] = csum[:, roll_window:] - csum[:, :-roll_window]

    top_k = min(5, len(names))
    top5_sig = np.zeros(n, dtype=float)
    top5_names_latest: list[str] = []

    for t in range(n):
        if t < 6:
            votes = float(np.sum(mat[:, t]))
            top5_sig[t] = 1.0 if votes >= 5.0 else (-1.0 if votes <= -5.0 else 0.0)
            continue
        scores_t = roll_score[:, t]
        top_idx = np.argsort(scores_t)[-top_k:]
        if t == n - 1:
            top5_names_latest = [names[i] for i in reversed(top_idx)]
        votes = float(np.sum(mat[top_idx, t]))
        top5_sig[t] = 1.0 if votes >= 2.0 else (-1.0 if votes <= -2.0 else 0.0)

    guarded_sig = top5_sig.copy()
    # Causal volatility shock filter at bar t close before bar t+1 open
    shock = rel_range > np.maximum(med_range, 1e-6) * 2.2
    guarded_sig[shock] = 0.0
    if live_blackout and n >= 2:
        guarded_sig[-2:] = 0.0

    return top5_sig, guarded_sig, top5_names_latest


SQUAD_DEFS: list[tuple[str, str, str]] = [
    ("trend_riders", "สายตามเทรนด์", "ซื้อตามเมื่อราคาเป็นขาขึ้นชัดเจน ขายเมื่อกลับเป็นขาลง"),
    ("reversion_snipers", "สายรอช้อนกลับตัว", "รอราคาลงลึกเกินปกติแล้วเข้าซื้อตอนเริ่มเด้งกลับ"),
    ("breakout_hunters", "สายรอราคาทะลุกรอบ", "รอราคาพุ่งทะลุแนวต้านหรือหลุดแนวรับแล้วค่อยเข้าตาม"),
    ("flow_volume_guard", "สายดูปริมาณเงินเข้า-ออก", "ดูแรงซื้อขายสะสมและโซนราคาเฉลี่ยเพื่อตามเงินก้อนใหญ่"),
    ("all_weather_combo", "สายสมดุลทั้ง 4 แบบ", "นำสัญญาณจาก 4 สายหลัก (ตามเทรนด์, ช้อนกลับตัว, ทะลุกรอบ, ดูเงินเข้า-ออก) มาโหวตน้ำหนักเท่ากัน"),
    ("regime_captain", "สายเปลี่ยนแผนตามสภาพตลาด", "ตลาดวิ่งแรงใช้สายตามเทรนด์+ทะลุกรอบ ตลาดนิ่งออกข้างสลับใช้สายช้อนกลับตัว+ดูเงินเข้า-ออก ตลาดผันผวนหนักถือเงินสด"),
    ("top_profit_cross_group", "รวม 5 บอทกำไรสูงสุด", "คัด 5 บอทที่ทำกำไรหลังหักค่าธรรมเนียมดีที่สุดจากทั้ง 50 ตัว อัปเดตใหม่ตามรอบโดยใช้ข้อมูลย้อนหลังเท่านั้น"),
    ("champions_per_group", "รวมอันดับ 1 ของแต่ละสาย", "ดึงบอทที่ทำกำไรดีที่สุดของสายหลัก 4 สาย (สายละ 1 ตัว) มารวมทีมกัน อัปเดตใหม่ตามรอบโดยไม่แอบดูอนาคต"),
    ("alternating_elite_duo", "สลับอัตโนมัติระหว่าง 2 กลุ่มท็อป", "เทียบผลงานย้อนหลังระหว่าง 'รวม 5 บอทกำไรสูงสุด' กับ 'รวมอันดับ 1 ของแต่ละสาย' แล้วสลับถือกลุ่มที่ฟอร์มดีกว่าเอง"),
    ("safety_cap_elite", "สลับ 2 กลุ่มท็อป + เบรกฉุกเฉิน", "ใช้แผนเดียวกับกลุ่มสลับอัตโนมัติ แต่ถ้าพอร์ตย่อเกิน -5% คัดเฉพาะไม้ที่ทั้ง 2 กลุ่มเห็นตรงกัน ถ้าย่อเกิน -8% หรือแพ้ติดกัน 3 รอบพักเงินสดทันที"),
]
ELITE_SQUAD_IDS = {"top_profit_cross_group", "champions_per_group", "alternating_elite_duo", "safety_cap_elite"}

_TREND_KEYS = ("supertrend", "ema", "sma", "ichimoku", "adx", "ssl", "psar", "hma", "heikin", "macd", "chandelier", "ehlers", "kalman", "choppiness")
_REV_KEYS = ("revert", "rsi", "bb_", "williams", "stoch", "cci", "div", "wavetrend", "vix_fix", "qqe")
_BRK_KEYS = ("donchian", "keltner", "squeeze", "ut_bot", "range_filter", "breakout", "bos", "hurst", "lorentzian", "turbo")
_FLOW_KEYS = ("vwap", "obv", "mfi", "cmf", "smc", "liquidity", "regime_filtered")


def _assign_base_squads(ind_meta: dict[str, str]) -> dict[str, list[str]]:
    buckets: dict[str, list[str]] = {
        "trend_riders": [],
        "reversion_snipers": [],
        "breakout_hunters": [],
        "flow_volume_guard": [],
    }
    for name in sorted(ind_meta.keys()):
        low = name.lower()
        grp = str(ind_meta.get(name) or "")
        if any(k in low for k in _FLOW_KEYS) or "Volume" in grp:
            buckets["flow_volume_guard"].append(name)
        elif any(k in low for k in _REV_KEYS):
            buckets["reversion_snipers"].append(name)
        elif any(k in low for k in _BRK_KEYS) or "ซิ่ง" in grp:
            buckets["breakout_hunters"].append(name)
        elif any(k in low for k in _TREND_KEYS):
            buckets["trend_riders"].append(name)
        else:
            buckets["trend_riders"].append(name)

    all_names = sorted(ind_meta.keys())
    for k in buckets:
        if not buckets[k]:
            buckets[k] = all_names[:4]
    return buckets


def _simulate_causal_split(
    split_weights_by_t: list[dict[int, float]],
    mat: np.ndarray,
    opens: np.ndarray,
    closes: np.ndarray,
    start_idx: int,
    one_way_cost: float,
    carry_long: float,
    carry_short: float,
) -> dict[str, Any]:
    """Strictly causal bar-by-bar Split-Capital simulation (zero hindsight/survivorship bias).

    At bar t, each member bot in split_weights_by_t[t-1] gets an equal slice of capital
    and trades its own signal mat[bot_idx, t-1] on bar t open->close. Turnover fees are
    charged on every signal flip AND every roster rotation.
    """
    n = len(closes)
    if n <= start_idx + 1 or not split_weights_by_t:
        return {
            "equity": START_CAPITAL,
            "cash_balance": START_CAPITAL,
            "today_ret_pct": 0.0,
            "max_dd_pct": 0.0,
            "trades": 0,
            "wins": 0,
            "pos_counts": {"L": 0, "S": 0, "F": 0},
        }

    eq = START_CAPITAL
    realized_eq = START_CAPITAL
    peak = START_CAPITAL
    max_dd = 0.0
    prev_alloc: dict[int, float] = {}
    day_start_eq = START_CAPITAL
    trades = 0
    wins = 0
    active_run_pnl = 0.0
    prev_net = 0.0
    today_bar_cut = max(start_idx + 1, n - 6)

    for idx in range(start_idx + 1, n):
        if idx == today_bar_cut:
            day_start_eq = eq
        s_idx = idx - 1
        w_map = split_weights_by_t[s_idx] if s_idx < len(split_weights_by_t) else {}
        curr_alloc: dict[int, float] = {}
        for bi, w in w_map.items():
            sig_i = float(mat[bi, s_idx])
            if sig_i != 0.0 and w > 0.0:
                curr_alloc[bi] = sig_i * w

        # Turnover across all bots (counts both individual flips AND roster swaps)
        all_keys = set(prev_alloc.keys()) | set(curr_alloc.keys())
        turnover = sum(abs(curr_alloc.get(k, 0.0) - prev_alloc.get(k, 0.0)) for k in all_keys)
        fee_r = turnover * one_way_cost

        open_px = float(opens[idx]) if opens[idx] > 0 else float(closes[idx])
        close_px = float(closes[idx])
        bar_px_r = (close_px / max(open_px, 1e-9)) - 1.0

        net_exp = sum(curr_alloc.values())
        long_exp = sum(v for v in curr_alloc.values() if v > 0)
        short_exp = sum(-v for v in curr_alloc.values() if v < 0)
        carry_r = long_exp * carry_long + short_exp * carry_short
        net_bar_r = net_exp * bar_px_r - fee_r - carry_r

        eq_prev = eq
        eq = max(100.0, eq * (1.0 + net_bar_r))
        peak = max(peak, eq)
        dd_now = (eq / max(peak, 1e-9) - 1.0) * 100.0
        if dd_now < max_dd:
            max_dd = dd_now

        # Track closed vs open trades cleanly
        net_sign = 1.0 if net_exp > 0.05 else (-1.0 if net_exp < -0.05 else 0.0)
        if net_sign != prev_net:
            if prev_net != 0.0:
                trades += 1
                if active_run_pnl > 0.0:
                    wins += 1
                realized_eq = eq_prev * (1.0 - fee_r)
            active_run_pnl = 0.0
        active_run_pnl += (eq - eq_prev)
        if net_sign == 0.0:
            realized_eq = eq
        prev_net = net_sign
        prev_alloc = curr_alloc

    # Current open member position counts from latest bar
    last_w = split_weights_by_t[-1] if split_weights_by_t else {}
    pos_counts = {"L": 0, "S": 0, "F": 0}
    for bi in last_w.keys():
        sv = float(mat[bi, -1])
        if sv > 0:
            pos_counts["L"] += 1
        elif sv < 0:
            pos_counts["S"] += 1
        else:
            pos_counts["F"] += 1

    today_ret = ((eq / max(day_start_eq, 1.0)) - 1.0) * 100.0
    return {
        "equity": round(eq, 2),
        "cash_balance": round(realized_eq, 2),
        "today_ret_pct": round(today_ret, 2),
        "max_dd_pct": round(max_dd, 2),
        "trades": trades,
        "wins": wins,
        "pos_counts": pos_counts,
    }


def _build_causal_squad_signals(
    sig_by_ind: dict[str, np.ndarray],
    ind_meta: dict[str, str],
    opens: np.ndarray,
    closes: np.ndarray,
    rel_range: np.ndarray,
    med_range: np.ndarray,
    live_blackout: bool,
    is_h1: bool = True,
) -> tuple[dict[str, np.ndarray], dict[str, list[str]], str, dict[str, list[dict[int, float]]], dict[str, dict[str, Any]]]:
    """Build strictly causal Squad Vote signals, causal Split weights, rosters, and rotation audit metadata."""
    n = len(closes)
    if not sig_by_ind or n == 0:
        z = np.zeros(n, dtype=float)
        return (
            {sid: z.copy() for sid, _, _ in SQUAD_DEFS},
            {sid: [] for sid, _, _ in SQUAD_DEFS},
            "FLAT|| || ",
            {sid: [] for sid, _, _ in SQUAD_DEFS},
            {},
        )

    buckets = _assign_base_squads(ind_meta)
    names = sorted(sig_by_ind.keys())
    mat = np.vstack([sig_by_ind[name] for name in names])
    name_to_idx = {name: i for i, name in enumerate(names)}

    # Strictly causal net-of-fee rolling return per individual bot (using closed bars <= t ONLY)
    next_bar_open_ret = np.zeros(n, dtype=float)
    if n > 2:
        next_bar_open_ret[1:] = (closes[1:] / np.maximum(opens[1:], 1e-9)) - 1.0
    pos_at_open = np.zeros_like(mat)
    pos_at_open[:, 1:] = mat[:, :-1]
    flips = np.abs(np.diff(pos_at_open, axis=1, prepend=0.0))
    ind_bar_ret = pos_at_open * next_bar_open_ret[None, :] - flips * 0.0012
    roll_window = min(48, max(12, n // 3))
    csum = np.cumsum(ind_bar_ret, axis=1)
    roll_score = csum.copy()
    if n > roll_window:
        roll_score[:, roll_window:] = csum[:, roll_window:] - csum[:, :-roll_window]

    # Periodic rebalance interval (prevents twitchy bar-by-bar whipsaw, 100% causal)
    rebal_step = 6 if is_h1 else 3

    # Causal Kaufman Efficiency Ratio (20-bar) for Regime switching
    diffs = np.abs(np.diff(closes, prepend=closes[0]))
    er_20 = np.full(n, 0.30, dtype=float)
    for t in range(20, n):
        net = abs(float(closes[t] - closes[t - 20]))
        den = float(np.sum(diffs[t - 19 : t + 1]))
        er_20[t] = net / max(den, 1e-9)

    vote_sigs: dict[str, np.ndarray] = {sid: np.zeros(n, dtype=float) for sid, _, _ in SQUAD_DEFS}
    split_weights: dict[str, list[dict[int, float]]] = {sid: [] for sid, _, _ in SQUAD_DEFS}
    rosters: dict[str, list[str]] = {}
    core_keys = ("trend_riders", "reversion_snipers", "breakout_hunters", "flow_volume_guard")

    # 1) 4 Core Style Squads (static style membership, ranked by latest causal net-of-fee score for display)
    base_idxs: dict[str, list[int]] = {}
    for sid in core_keys:
        mems = [m for m in buckets[sid] if m in name_to_idx]
        mems_sorted = sorted(mems, key=lambda m: float(roll_score[name_to_idx[m], -1]), reverse=True)
        rosters[sid] = mems_sorted[:6] if len(mems_sorted) > 6 else mems_sorted
        idxs = [name_to_idx[m] for m in mems]
        base_idxs[sid] = idxs
        if idxs:
            sub_mat = mat[idxs, :]
            votes = np.sum(sub_mat, axis=0)
            quorum = max(1.0, math.ceil(len(idxs) * 0.35))
            vote_sigs[sid] = np.where(votes >= quorum, 1.0, np.where(votes <= -quorum, -1.0, 0.0))
            w_each = 1.0 / len(idxs)
            w_dict = {bi: w_each for bi in idxs}
            split_weights[sid] = [w_dict] * n
        else:
            split_weights[sid] = [{}] * n

    # 2) Balanced 4-Style Squad (all_weather_combo) — truly distinct from champions_per_group!
    #    Votes equally across the 4 base style squads (1 vote per style); splits equally across all 4 styles
    all_core_w: dict[int, float] = {}
    for sk in core_keys:
        idxs = base_idxs.get(sk) or []
        if idxs:
            per_bot = 0.25 / len(idxs)
            for bi in idxs:
                all_core_w[bi] = all_core_w.get(bi, 0.0) + per_bot
    for t in range(n):
        v4 = sum(float(vote_sigs[sk][t]) for sk in core_keys)
        vote_sigs["all_weather_combo"][t] = 1.0 if v4 >= 2.0 else (-1.0 if v4 <= -2.0 else 0.0)
        split_weights["all_weather_combo"].append(all_core_w)
    rosters["all_weather_combo"] = [rosters[sk][0] for sk in core_keys if rosters.get(sk)]

    # 3) Dynamic Causal Rotation Squads with Hysteresis Dead-Band + Correlation Penalty (anti-clone)
    champ_idxs_curr: list[int] = [base_idxs[sk][0] for sk in core_keys if base_idxs.get(sk)]
    cross_idxs_curr: list[int] = list(range(min(5, len(names))))
    champ_rebal_cnt = 0
    cross_rebal_cnt = 0
    roster_hysteresis = 0.004  # Challenger must beat incumbent by >=0.4% to avoid fee-burning churn
    shock = rel_range > np.maximum(med_range, 1e-6) * 2.2

    def _pick_diverse_top5(t_idx: int) -> list[int]:
        ranked = sorted(range(len(names)), key=lambda i: float(roll_score[i, t_idx]), reverse=True)
        picked: list[int] = []
        w_start = max(0, t_idx - 30)
        for cand in ranked:
            if len(picked) >= 5:
                break
            if not picked or (t_idx - w_start) < 10:
                picked.append(cand)
                continue
            c_vec = mat[cand, w_start : t_idx + 1]
            # Correlation/clone penalty: skip near-identical (>92% signal agreement) bot when plenty remain
            is_clone = False
            for p in picked:
                p_vec = mat[p, w_start : t_idx + 1]
                agree = float(np.mean(c_vec == p_vec))
                if agree > 0.92:
                    is_clone = True
                    break
            if not is_clone:
                picked.append(cand)
        if len(picked) < 5:
            for cand in ranked:
                if cand not in picked:
                    picked.append(cand)
                if len(picked) >= 5:
                    break
        return picked

    for t in range(n):
        # Re-select top bots strictly causally on rebalance bars (using ONLY closed bars <= t)
        if t >= 4 and (t == 4 or t % rebal_step == 0 or t == n - 1):
            new_champ: list[int] = []
            for pos_k, sk in enumerate(core_keys):
                idxs = base_idxs.get(sk) or []
                if idxs:
                    best_i = max(idxs, key=lambda i: float(roll_score[i, t]))
                    inc = champ_idxs_curr[pos_k] if pos_k < len(champ_idxs_curr) else best_i
                    if inc in idxs and best_i != inc:
                        if float(roll_score[best_i, t]) - float(roll_score[inc, t]) < roster_hysteresis:
                            best_i = inc
                    new_champ.append(best_i)
            if new_champ and new_champ != champ_idxs_curr:
                champ_rebal_cnt += 1
                champ_idxs_curr = new_champ

            new_cross = _pick_diverse_top5(t)
            if new_cross and new_cross != cross_idxs_curr:
                inc_avg = float(np.mean([roll_score[i, t] for i in cross_idxs_curr])) if cross_idxs_curr else -9.0
                new_avg = float(np.mean([roll_score[i, t] for i in new_cross]))
                if (new_avg - inc_avg) >= roster_hysteresis or t == 4:
                    cross_rebal_cnt += 1
                    cross_idxs_curr = new_cross

        # Champions per group: vote + causal split across the 4 #1 individual champions
        if champ_idxs_curr:
            v_ch = float(np.sum(mat[champ_idxs_curr, t]))
            vote_sigs["champions_per_group"][t] = 1.0 if v_ch >= 2.0 else (-1.0 if v_ch <= -2.0 else 0.0)
            wc = 1.0 / len(champ_idxs_curr)
            split_weights["champions_per_group"].append({bi: wc for bi in champ_idxs_curr})
        else:
            split_weights["champions_per_group"].append({})

        # Top 5 overall across all 50 bots: vote + causal split
        if cross_idxs_curr:
            v_cr = float(np.sum(mat[cross_idxs_curr, t]))
            vote_sigs["top_profit_cross_group"][t] = 1.0 if v_cr >= 2.0 else (-1.0 if v_cr <= -2.0 else 0.0)
            wx = 1.0 / len(cross_idxs_curr)
            split_weights["top_profit_cross_group"].append({bi: wx for bi in cross_idxs_curr})
        else:
            split_weights["top_profit_cross_group"].append({})

        # Regime-adaptive squad: Trend+Breakout vs Reversion+Flow vs Cash on shock
        if bool(shock[t]) or (live_blackout and t >= n - 2):
            vote_sigs["regime_captain"][t] = 0.0
            split_weights["regime_captain"].append({})
        elif er_20[t] >= 0.30:
            c_v = float(vote_sigs["trend_riders"][t]) + float(vote_sigs["breakout_hunters"][t])
            vote_sigs["regime_captain"][t] = 1.0 if c_v > 0 else (-1.0 if c_v < 0 else 0.0)
            r_idxs = (base_idxs["trend_riders"][:3] + base_idxs["breakout_hunters"][:3])
            wr = 1.0 / max(1, len(r_idxs))
            split_weights["regime_captain"].append({bi: wr for bi in r_idxs})
        else:
            c_v = float(vote_sigs["reversion_snipers"][t]) + float(vote_sigs["flow_volume_guard"][t])
            vote_sigs["regime_captain"][t] = 1.0 if c_v > 0 else (-1.0 if c_v < 0 else 0.0)
            r_idxs = (base_idxs["reversion_snipers"][:3] + base_idxs["flow_volume_guard"][:3])
            wr = 1.0 / max(1, len(r_idxs))
            split_weights["regime_captain"].append({bi: wr for bi in r_idxs})

    # 4) Causal Auto-Switcher between Top-5 Overall and Champions-Per-Group (with 0.15% hysteresis margin)
    sw_win = min(24, max(8, n // 6))
    cross_pos_prev = np.zeros(n, dtype=float)
    champ_pos_prev = np.zeros(n, dtype=float)
    if n > 1:
        cross_pos_prev[1:] = vote_sigs["top_profit_cross_group"][:-1]
        champ_pos_prev[1:] = vote_sigs["champions_per_group"][:-1]
    cross_flips = np.abs(np.diff(cross_pos_prev, prepend=0.0))
    champ_flips = np.abs(np.diff(champ_pos_prev, prepend=0.0))
    cross_bar_r = cross_pos_prev * next_bar_open_ret - cross_flips * 0.0012
    champ_bar_r = champ_pos_prev * next_bar_open_ret - champ_flips * 0.0012
    cross_csum = np.cumsum(cross_bar_r)
    champ_csum = np.cumsum(champ_bar_r)
    switches = 0
    prev_pick = "cross"
    hysteresis = 0.0015  # 0.15% margin prevents noisy back-and-forth whipsaw
    for t in range(n):
        c_roll = float(cross_csum[t] - (cross_csum[t - sw_win] if t >= sw_win else 0.0))
        b_roll = float(champ_csum[t] - (champ_csum[t - sw_win] if t >= sw_win else 0.0))
        if t < 6:
            pick = prev_pick
        elif prev_pick == "cross":
            pick = "champ" if (b_roll - c_roll) > hysteresis else "cross"
        else:
            pick = "cross" if (c_roll - b_roll) > hysteresis else "champ"
        if t > 0 and pick != prev_pick:
            switches += 1
        prev_pick = pick
        if pick == "cross":
            vote_sigs["alternating_elite_duo"][t] = vote_sigs["top_profit_cross_group"][t]
            split_weights["alternating_elite_duo"].append(split_weights["top_profit_cross_group"][t])
        else:
            vote_sigs["alternating_elite_duo"][t] = vote_sigs["champions_per_group"][t]
            split_weights["alternating_elite_duo"].append(split_weights["champions_per_group"][t])

    # 5) 10th Squad: Strictly causal Drawdown-Brake overlay on alternating_elite_duo
    alt_sig = vote_sigs["alternating_elite_duo"]
    sc_eq = 1.0
    sc_peak = 1.0
    sc_consec_loss = 0
    sc_paused = False
    sc_pause_bars = 0
    sc_state_lbl = "เดินเครื่องปกติ (ยังไม่ถึงจุดเบรก)"
    alt_bar_r = np.zeros(n, dtype=float)
    if n > 1:
        alt_bar_r[1:] = alt_sig[:-1] * next_bar_open_ret[1:]
    alt_csum = np.cumsum(alt_bar_r)
    for t in range(n):
        if t > 0:
            prev_s = float(vote_sigs["safety_cap_elite"][t - 1])
            bar_r = prev_s * float(next_bar_open_ret[t])
            sc_eq = max(0.2, sc_eq * (1.0 + bar_r))
            sc_peak = max(sc_peak, sc_eq)
            if prev_s != 0.0:
                if bar_r < -0.002:
                    sc_consec_loss += 1
                elif bar_r > 0.001:
                    sc_consec_loss = 0
        dd_now = (sc_eq / max(sc_peak, 1e-9)) - 1.0
        mom10 = float(alt_csum[t] - (alt_csum[t - 10] if t >= 10 else 0.0))
        if dd_now <= -0.08 or sc_consec_loss >= 3:
            sc_paused = True
        elif sc_paused and mom10 > 0.003 and dd_now > -0.075:
            sc_paused = False
            sc_consec_loss = 0

        if sc_paused or (live_blackout and t >= n - 2):
            vote_sigs["safety_cap_elite"][t] = 0.0
            split_weights["safety_cap_elite"].append({})
            sc_pause_bars += 1
            sc_state_lbl = "เบรกฉุกเฉิน: พักถือเงินสดชั่วคราว"
        elif dd_now <= -0.05 or bool(shock[t]):
            c_s = float(vote_sigs["top_profit_cross_group"][t])
            b_s = float(vote_sigs["champions_per_group"][t])
            vote_sigs["safety_cap_elite"][t] = c_s if (c_s != 0.0 and c_s == b_s) else 0.0
            base_w = split_weights["alternating_elite_duo"][t]
            split_weights["safety_cap_elite"].append({bi: w * 0.5 for bi, w in base_w.items()})
            sc_state_lbl = "โหมดระวัง: ลดน้ำหนักครึ่งหนึ่ง / เข้าเฉพาะเสียงตรงกัน"
        else:
            vote_sigs["safety_cap_elite"][t] = float(alt_sig[t])
            split_weights["safety_cap_elite"].append(split_weights["alternating_elite_duo"][t])
            sc_state_lbl = "เดินเครื่องปกติ (ยังไม่ถึงจุดเบรก)"

    rosters["champions_per_group"] = [names[i] for i in champ_idxs_curr] or names[:4]
    rosters["top_profit_cross_group"] = [names[i] for i in cross_idxs_curr] or names[:5]
    rosters["alternating_elite_duo"] = (
        rosters["top_profit_cross_group"] if prev_pick == "cross" else rosters["champions_per_group"]
    )
    rosters["safety_cap_elite"] = rosters["alternating_elite_duo"]

    last_er = float(er_20[-1]) if n else 0.3
    is_trend_now = last_er >= 0.30
    if (n and bool(shock[-1])) or live_blackout:
        regime_note = "ตลาดผันผวนแรง: พักถือเงินสด"
        rosters["regime_captain"] = rosters["flow_volume_guard"][:3]
    elif is_trend_now:
        regime_note = "ตลาดมีทิศทางชัด: ใช้สายตามเทรนด์ + ทะลุกรอบ"
        rosters["regime_captain"] = (rosters["trend_riders"][:2] + rosters["breakout_hunters"][:2])
    else:
        regime_note = "ตลาดแกว่งออกข้าง: ใช้สายช้อนกลับตัว + ดูเงินเข้า-ออก"
        rosters["regime_captain"] = (rosters["reversion_snipers"][:2] + rosters["flow_volume_guard"][:2])

    switch_lbl = "รวม 5 บอทกำไรสูงสุด" if prev_pick == "cross" else "รวมอันดับ 1 ของแต่ละสาย"
    elite_note = f"ตอนนี้ถือ: {switch_lbl} (สลับไปแล้ว {switches} รอบ)"
    cadence_txt = f"ทุก {rebal_step} ชั่วโมง" if is_h1 else f"ทุก {rebal_step} วัน"
    rotation_meta: dict[str, dict[str, Any]] = {
        "top_profit_cross_group": {
            "rebalance_cadence_th": cadence_txt,
            "rebalance_count": cross_rebal_cnt,
            "causal_rule_th": f"คัด 5 บอทกำไรสุทธิหลังหักค่าธรรมเนียมสูงสุดใหม่{cadence_txt} โดยใช้เฉพาะแท่งเทียนที่ปิดไปแล้วเท่านั้น (ไม่แอบดูอนาคต)",
        },
        "champions_per_group": {
            "rebalance_cadence_th": cadence_txt,
            "rebalance_count": champ_rebal_cnt,
            "causal_rule_th": f"คัดอันดับ 1 หลังหักค่าธรรมเนียมจากสายหลัก 4 สายใหม่{cadence_txt} โดยใช้เฉพาะข้อมูลย้อนหลังเท่านั้น",
        },
        "alternating_elite_duo": {
            "rebalance_cadence_th": f"ตรวจทุกแท่ง (ต้องชนะขาด > 0.15% จึงสลับ)",
            "rebalance_count": switches,
            "active_leader_th": switch_lbl,
            "causal_rule_th": "เทียบผลงานย้อนหลังระหว่าง 'รวม 5 บอทกำไรสูงสุด' กับ 'รวมอันดับ 1 ของแต่ละสาย' จะสลับเมื่ออีกฝั่งนำห่างเกิน 0.15% เพื่อกันสลับไปมามั่วๆ",
        },
        "safety_cap_elite": {
            "rebalance_cadence_th": "ตรวจทุกแท่ง",
            "rebalance_count": switches,
            "active_leader_th": switch_lbl,
            "pause_bars": sc_pause_bars,
            "causal_rule_th": "ใช้สัญญาณจากกลุ่มสลับอัตโนมัติ แต่ติดเบรกฉุกเฉิน: ย่อเกิน -5% ลดความเสี่ยงครึ่งหนึ่ง / ย่อเกิน -8% หรือแพ้ติดกัน 3 รอบพักเงินสดทันที",
        },
    }
    return vote_sigs, rosters, f"{regime_note}||{elite_note}||{sc_state_lbl}", split_weights, rotation_meta


def _simulate_quick_equity(
    sig: np.ndarray,
    opens: np.ndarray,
    closes: np.ndarray,
    start_idx: int,
    one_way_cost: float,
    carry_long: float,
    carry_short: float,
    delay_bars: int = 1,
    cost_mult: float = 1.0,
) -> float:
    """Fast causal vector-like bar simulation for Monkey baseline and 2x Stress Test."""
    n = len(closes)
    if n <= start_idx + 1:
        return START_CAPITAL
    cash = START_CAPITAL
    pos = 0.0
    entry_px = 0.0
    eff_c = one_way_cost * cost_mult
    for idx in range(start_idx + 1, n):
        s_idx = idx - delay_bars
        target = float(sig[s_idx]) if s_idx >= 0 else 0.0
        open_px = float(opens[idx]) if opens[idx] > 0 else float(closes[idx])
        if target != pos:
            if pos != 0.0 and entry_px > 0:
                gross_r = pos * (open_px / entry_px - 1.0)
                cash = max(0.0, cash * (1.0 + gross_r))
                cash = max(0.0, cash * (1.0 - eff_c))
            if target != 0.0:
                cash = max(0.0, cash * (1.0 - eff_c))
                entry_px = open_px
            else:
                entry_px = 0.0
            pos = target
        if pos > 0.0:
            cash = max(0.0, cash - cash * carry_long)
        elif pos < 0.0:
            cash = max(0.0, cash - cash * carry_short)
    if pos != 0.0 and entry_px > 0:
        gross_r = pos * (float(closes[-1]) / entry_px - 1.0)
        return round(max(0.0, cash * (1.0 + gross_r)), 2)
    return round(cash, 2)


def _simulate_monkey_baseline(
    opens: np.ndarray,
    closes: np.ndarray,
    start_idx: int,
    one_way_cost: float,
    carry_long: float,
    carry_short: float,
    seed: int = 42,
    n_runs: int = 21,
) -> float:
    """Deterministic seeded median of random trading paths with identical costs/carry."""
    n = len(closes)
    if n <= start_idx + 2:
        return START_CAPITAL
    rng = np.random.default_rng(seed)
    eqs: list[float] = []
    for _ in range(n_runs):
        sig = np.zeros(n, dtype=float)
        cur = 0.0
        for t in range(n):
            if rng.random() < 0.18:
                cur = float(rng.choice([-1.0, 0.0, 1.0]))
            sig[t] = cur
        eqs.append(_simulate_quick_equity(sig, opens, closes, start_idx, one_way_cost, carry_long, carry_short, 1, 1.0))
    return round(float(np.median(eqs)), 2)


def _advance_mode(
    mode_state: dict[str, Any],
    bars_by_asset: dict[str, pd.DataFrame],
    indicators: list[tuple[str, str, type]],
    seed_bars: int,
    sources_by_asset: dict[str, str] | None = None,
    is_h1: bool = False,
) -> None:
    last_bar_map: dict[str, str] = mode_state.setdefault("last_processed_bar_utc", {})
    by_asset: dict[str, Any] = mode_state.setdefault("by_asset", {})
    ens_root: dict[str, Any] = mode_state.setdefault("ensemble_benchmarks", {})
    squads_root: dict[str, Any] = mode_state.setdefault("bot_squads", {})
    squads_by_asset: dict[str, Any] = squads_root.setdefault("by_asset", {})
    live_blackout = _is_live_blackout_active()
    top5_by_asset: dict[str, list[str]] = {}
    ind_meta: dict[str, str] = {ind_name: ind_group for ind_name, ind_group, _ in indicators}
    squad_rosters_latest: dict[str, list[str]] = {}
    squad_regime_notes: dict[str, str] = {}
    squad_rotation_meta: dict[str, dict[str, Any]] = {}
    split_cache: dict[tuple[str, str], dict[str, Any]] = {}
    monkey_by_asset: dict[str, float] = {}
    stress_ratio_by_squad: dict[str, list[float]] = {}
    regime_bar_counts: dict[str, int] = {"bull": 0, "bear": 0, "sideways": 0}
    regime_squad_rets: dict[str, dict[str, list[float]]] = {"bull": {}, "bear": {}, "sideways": {}}

    for sym, df in bars_by_asset.items():
        if df is None or len(df) < 60:
            continue
        df = df.sort_index()
        bar_isos = [_to_iso_z(ts) for ts in df.index]
        opens = df["open"].to_numpy(dtype=float) if "open" in df.columns else df["close"].to_numpy(dtype=float)
        highs = df["high"].to_numpy(dtype=float) if "high" in df.columns else df["close"].to_numpy(dtype=float)
        lows = df["low"].to_numpy(dtype=float) if "low" in df.columns else df["close"].to_numpy(dtype=float)
        closes = df["close"].to_numpy(dtype=float)
        n = len(df)
        latest_iso = bar_isos[-1]
        last_close = float(closes[-1])
        last_ts = last_bar_map.get(sym)
        vol_scale = ASSET_VOL_UNIT.get(sym, 1.0)

        rel_range = (highs - lows) / np.maximum(opens, 1e-9)
        med_range = pd.Series(rel_range).rolling(24, min_periods=5).median().bfill().fillna(0.005).to_numpy(dtype=float)
        # Square-root market impact slippage scaling (volatility + inverse sqrt volume + thin session penalty)
        vols = df["volume"].to_numpy(dtype=float) if "volume" in df.columns else np.ones(n, dtype=float)
        med_vol = pd.Series(np.maximum(vols, 1e-9)).rolling(24, min_periods=5).median().bfill().fillna(1.0).to_numpy(dtype=float)
        vol_impact = np.clip(np.sqrt(np.maximum(med_vol, 1e-9) / np.maximum(vols, 1e-9)), 0.85, 2.0)
        session_mult = np.ones(n, dtype=float)
        if is_h1:
            for ti, ts_val in enumerate(df.index):
                # Weekend or thin Asia-off-peak UTC hours carry wider spreads
                if ts_val.weekday() >= 5 or ts_val.hour in (0, 1, 2, 3, 4, 22, 23):
                    session_mult[ti] = 1.25
        atr_ratio = np.where(med_range > 1e-9, rel_range / med_range, 1.0)
        slip_mults = np.clip(np.sqrt(np.maximum(atr_ratio, 0.5)) * vol_impact * session_mult, 1.0, 3.0)

        c_h1 = _live_carry_rates_h1(sym)
        bar_mult = 1.0 if is_h1 else 24.0
        carry_long = c_h1[0] * bar_mult
        carry_short = c_h1[1] * bar_mult

        asset_rec = by_asset.get(sym) or {}
        existing_bots: dict[str, dict[str, Any]] = {
            b["indicator"]: b for b in (asset_rec.get("bots") or [])
        }

        seed_idx = min(n - 1, max(60, n - seed_bars)) if n > 61 else max(0, n - 1)
        if last_ts is None or not asset_rec.get("bh_start_price"):
            asset_rec["bh_start_price"] = round(float(closes[seed_idx]), 6)
            asset_rec["bh_start_bar_utc"] = bar_isos[seed_idx]

        cm = cost_model_for_symbol(sym, allow_short=True)
        base_comm = cm.commission_bps_per_side / 10_000.0
        base_slip = (cm.spread_bps / 2.0 + cm.slippage_bps_per_side) / 10_000.0
        one_way_cost = base_comm + base_slip

        sig_by_ind: dict[str, np.ndarray] = {}
        updated_bots: list[dict[str, Any]] = []
        for ind_name, ind_group, ind_cls in indicators:
            try:
                out = ind_cls().compute(df)
                sig_s = pd.to_numeric(out["signal"], errors="coerce").fillna(0.0).clip(-1.0, 1.0)
                sig = np.where(sig_s > 0.25, 1.0, np.where(sig_s < -0.25, -1.0, 0.0))
            except Exception:  # noqa: BLE001
                continue
            sig_by_ind[ind_name] = sig

            bot = existing_bots.get(ind_name)
            if last_ts is None or bot is None:
                init_sig = float(sig[seed_idx - 1]) if seed_idx > 0 else 0.0
                bot = _init_bot_record(
                    ind_name=ind_name,
                    ind_group=ind_group,
                    sig_now=init_sig,
                    seed_close=float(opens[seed_idx]),
                    seed_bar_iso=bar_isos[seed_idx],
                    one_way_cost=one_way_cost,
                    vol_scale=vol_scale,
                )
                replay_idxs = list(range(seed_idx + 1, n))
                if replay_idxs:
                    _advance_single_bot_on_bars(
                        bot=bot,
                        new_idxs=replay_idxs,
                        closes=closes,
                        sig=sig,
                        bar_isos=bar_isos,
                        one_way_cost=one_way_cost,
                        opens=opens,
                        highs=highs,
                        lows=lows,
                        base_comm=base_comm,
                        base_slip=base_slip,
                        slip_mults=slip_mults,
                        carry_long=carry_long,
                        carry_short=carry_short,
                        vol_scale=vol_scale,
                    )
            else:
                new_idxs = [i for i, iso in enumerate(bar_isos) if iso > last_ts]
                if new_idxs:
                    _advance_single_bot_on_bars(
                        bot=bot,
                        new_idxs=new_idxs,
                        closes=closes,
                        sig=sig,
                        bar_isos=bar_isos,
                        one_way_cost=one_way_cost,
                        opens=opens,
                        highs=highs,
                        lows=lows,
                        base_comm=base_comm,
                        base_slip=base_slip,
                        slip_mults=slip_mults,
                        carry_long=carry_long,
                        carry_short=carry_short,
                        vol_scale=vol_scale,
                    )
                else:
                    _compact_bot_history(bot)
            updated_bots.append(bot)

        # Update causal ensemble super-bots (kept out of the 50 individual bots list)
        top5_sig, guarded_sig, top5_names = _build_causal_top5_signals(
            sig_by_ind, opens, closes, rel_range, med_range, live_blackout
        )
        top5_by_asset[sym] = top5_names
        for e_key, e_sig in (("top5_vote_ensemble", top5_sig), ("top5_blackout_guarded", guarded_sig)):
            e_state = ens_root.setdefault(e_key, {"by_asset": {}})
            e_assets = e_state.setdefault("by_asset", {})
            ebot = e_assets.get(sym)
            if last_ts is None or ebot is None:
                init_sig = float(e_sig[seed_idx - 1]) if seed_idx > 0 else 0.0
                ebot = _init_bot_record(
                    ind_name=e_key,
                    ind_group="ensemble",
                    sig_now=init_sig,
                    seed_close=float(opens[seed_idx]),
                    seed_bar_iso=bar_isos[seed_idx],
                    one_way_cost=one_way_cost,
                    vol_scale=vol_scale,
                )
                replay_idxs = list(range(seed_idx + 1, n))
                if replay_idxs:
                    _advance_single_bot_on_bars(
                        bot=ebot,
                        new_idxs=replay_idxs,
                        closes=closes,
                        sig=e_sig,
                        bar_isos=bar_isos,
                        one_way_cost=one_way_cost,
                        opens=opens,
                        highs=highs,
                        lows=lows,
                        base_comm=base_comm,
                        base_slip=base_slip,
                        slip_mults=slip_mults,
                        carry_long=carry_long,
                        carry_short=carry_short,
                        vol_scale=vol_scale,
                    )
            else:
                new_idxs = [i for i, iso in enumerate(bar_isos) if iso > last_ts]
                if new_idxs:
                    _advance_single_bot_on_bars(
                        bot=ebot,
                        new_idxs=new_idxs,
                        closes=closes,
                        sig=e_sig,
                        bar_isos=bar_isos,
                        one_way_cost=one_way_cost,
                        opens=opens,
                        highs=highs,
                        lows=lows,
                        base_comm=base_comm,
                        base_slip=base_slip,
                        slip_mults=slip_mults,
                        carry_long=carry_long,
                        carry_short=carry_short,
                        vol_scale=vol_scale,
                    )
                else:
                    _compact_bot_history(ebot)
            e_assets[sym] = ebot

        # Update Base + Dynamic Top-Bot Squads (Mode A: Squad Vote, Mode B: Strictly Causal Split-Capital)
        sq_vote_sigs, sq_rosters, sq_reg_bundle, sq_split_weights, sq_rot_meta = _build_causal_squad_signals(
            sig_by_ind, ind_meta, opens, closes, rel_range, med_range, live_blackout, is_h1=is_h1
        )
        squad_regime_notes[sym] = sq_reg_bundle
        if sym == "BTC" or not squad_rotation_meta:
            squad_rotation_meta = sq_rot_meta
        names_sorted = sorted(sig_by_ind.keys())
        sig_mat_all = np.vstack([sig_by_ind[nm] for nm in names_sorted]) if names_sorted else np.zeros((0, n))
        sq_asset_rec = squads_by_asset.setdefault(sym, {})

        # Deterministic seeded Monkey Random Trader benchmark on identical bars/costs
        monkey_by_asset[sym] = _simulate_monkey_baseline(
            opens, closes, seed_idx, one_way_cost, carry_long, carry_short,
            seed=(42 + sum(ord(ch) for ch in sym) + (100 if is_h1 else 200)),
        )

        # Causal 3-regime classification (Bull / Bear / Sideways) over active window
        reg_thresh = 0.02 if is_h1 else 0.04
        bar_regimes: list[str] = []
        for idx_r in range(seed_idx + 1, n):
            lb_r = max(0, idx_r - 20)
            r20 = (float(closes[idx_r - 1]) / max(float(closes[lb_r]), 1e-9)) - 1.0
            if r20 >= reg_thresh:
                rg = "bull"
            elif r20 <= -reg_thresh:
                rg = "bear"
            else:
                rg = "sideways"
            bar_regimes.append(rg)
            regime_bar_counts[rg] += 1

        for sq_id, _sq_name, _sq_desc in SQUAD_DEFS:
            mems = sq_rosters.get(sq_id) or []
            if mems:
                squad_rosters_latest[sq_id] = mems
            sq_sig = sq_vote_sigs[sq_id]
            s_entry = sq_asset_rec.get(sq_id) or {}
            v_bot = s_entry.get("vote")
            if last_ts is None or v_bot is None:
                init_sig = float(sq_sig[seed_idx - 1]) if seed_idx > 0 else 0.0
                v_bot = _init_bot_record(
                    ind_name=sq_id,
                    ind_group="squad",
                    sig_now=init_sig,
                    seed_close=float(opens[seed_idx]),
                    seed_bar_iso=bar_isos[seed_idx],
                    one_way_cost=one_way_cost,
                    vol_scale=vol_scale,
                )
                replay_idxs = list(range(seed_idx + 1, n))
                if replay_idxs:
                    _advance_single_bot_on_bars(
                        bot=v_bot,
                        new_idxs=replay_idxs,
                        closes=closes,
                        sig=sq_sig,
                        bar_isos=bar_isos,
                        one_way_cost=one_way_cost,
                        opens=opens,
                        highs=highs,
                        lows=lows,
                        base_comm=base_comm,
                        base_slip=base_slip,
                        slip_mults=slip_mults,
                        carry_long=carry_long,
                        carry_short=carry_short,
                        vol_scale=vol_scale,
                    )
            else:
                new_idxs = [i for i, iso in enumerate(bar_isos) if iso > last_ts]
                if new_idxs:
                    _advance_single_bot_on_bars(
                        bot=v_bot,
                        new_idxs=new_idxs,
                        closes=closes,
                        sig=sq_sig,
                        bar_isos=bar_isos,
                        one_way_cost=one_way_cost,
                        opens=opens,
                        highs=highs,
                        lows=lows,
                        base_comm=base_comm,
                        base_slip=base_slip,
                        slip_mults=slip_mults,
                        carry_long=carry_long,
                        carry_short=carry_short,
                        vol_scale=vol_scale,
                    )
                else:
                    _compact_bot_history(v_bot)
            # Keep squad persistence compact yet inspectable in Bot Squads drill-downs
            v_bot["equity_history"] = (v_bot.get("equity_history") or [])[-30:]
            v_bot["daily_pnl"] = (v_bot.get("daily_pnl") or [])[-14:]
            v_bot["recent_trades"] = (v_bot.get("recent_trades") or [])[-6:]

            # Reality Stress Test ratio: 2x cost + 1-bar delayed entry vs baseline 1x
            eq_1x = _simulate_quick_equity(sq_sig, opens, closes, seed_idx, one_way_cost, carry_long, carry_short, 1, 1.0)
            eq_2x = _simulate_quick_equity(sq_sig, opens, closes, seed_idx, one_way_cost, carry_long, carry_short, 2, 2.0)
            stress_ratio_by_squad.setdefault(sq_id, []).append(eq_2x / max(eq_1x, 1.0))

            # 3-Regime causal bar return attribution
            for off, rg in enumerate(bar_regimes):
                b_idx = seed_idx + 1 + off
                s_prev = float(sq_sig[b_idx - 1]) if b_idx > 0 else 0.0
                o_px = float(opens[b_idx]) if opens[b_idx] > 0 else float(closes[b_idx])
                br = s_prev * ((float(closes[b_idx]) / max(o_px, 1e-9)) - 1.0) * 100.0
                regime_squad_rets[rg].setdefault(sq_id, []).append(br)

            # Strictly causal Split-Capital simulation (zero hindsight/survivorship bias)
            sp_res = _simulate_causal_split(
                sq_split_weights.get(sq_id) or [],
                sig_mat_all,
                opens,
                closes,
                seed_idx,
                one_way_cost,
                carry_long,
                carry_short,
            )

            sq_asset_rec[sq_id] = {"vote": v_bot}
            split_cache[(sym, sq_id)] = sp_res

        updated_bots.sort(key=lambda b: (b["equity"], b["ret_3d_pct"], b["trades"]), reverse=True)
        bh_start = float(asset_rec["bh_start_price"])
        bh_eq = round(START_CAPITAL * (last_close / max(bh_start, 1e-9)), 2)
        bh_ret = round((bh_eq / START_CAPITAL - 1.0) * 100.0, 2)
        src_note = (sources_by_asset or {}).get(sym) or asset_rec.get("price_source") or (
            "D1 Universe CSV" if not is_h1 else "H1 Market Feed"
        )

        by_asset[sym] = {
            "symbol": sym,
            "price_source": src_note,
            "last_bar_utc": latest_iso,
            "last_close": round(last_close, 6),
            "bh_start_price": bh_start,
            "bh_start_bar_utc": asset_rec.get("bh_start_bar_utc", bar_isos[seed_idx]),
            "bh_equity": bh_eq,
            "bh_ret_pct": bh_ret,
            "bots": updated_bots,
        }
        last_bar_map[sym] = latest_iso

    # Summarize ensemble_benchmarks cleanly
    ens_labels = {
        "top5_vote_ensemble": "🤖 บอทรวม 5 ตัวท็อป (Causal Vote)",
        "top5_blackout_guarded": "🛡️ บอทรวม 5 ตัว + กันข่าว/ผันผวนแรง",
    }
    for e_key, label_th in ens_labels.items():
        e_state = ens_root.get(e_key) or {}
        e_assets = e_state.get("by_asset") or {}
        ebots = [e_assets[s] for s in e_assets]
        if ebots:
            avg_eq = round(float(np.mean([b["equity"] for b in ebots])), 2)
            tot_tr = int(sum(int(b["trades"]) for b in ebots))
            tot_w = int(sum(int(b["wins"]) for b in ebots))
            e_state.update({
                "label_th": label_th,
                "avg_equity": avg_eq,
                "cum_ret_pct": round((avg_eq / START_CAPITAL - 1.0) * 100.0, 2),
                "today_ret_pct": round(float(np.mean([b.get("today_ret_pct", 0.0) for b in ebots])), 2),
                "total_trades": tot_tr,
                "win_rate_pct": round((tot_w / tot_tr * 100.0) if tot_tr else 0.0, 1),
                "worst_dd_pct": round(float(min(b["max_dd_pct"] for b in ebots)), 2),
                "top_members_by_asset": top5_by_asset,
                "blackout_active_now": live_blackout if e_key == "top5_blackout_guarded" else False,
            })
            # Keep all stateful fields needed for incremental continuity; trim equity_history to 24
            compact_assets: dict[str, Any] = {}
            for s, b in e_assets.items():
                _compact_bot_history(b)
                b["equity_history"] = (b.get("equity_history") or [])[-MAX_EQUITY_HISTORY:]
                compact_assets[s] = b
            e_state["by_asset"] = compact_assets
            ens_root[e_key] = e_state

    # Compute Benchmarks: Buy & Hold ฿100,000 + Random Monkey Trader ฿100,000
    sq_scale = SQUAD_CAPITAL / START_CAPITAL
    bh_eqs = [float(a.get("bh_equity", START_CAPITAL)) for a in by_asset.values()]
    bh_100k = round(float(np.mean(bh_eqs)) * sq_scale, 2) if bh_eqs else SQUAD_CAPITAL
    bh_ret_pct = round((bh_100k / SQUAD_CAPITAL - 1.0) * 100.0, 2)
    mk_eqs = [float(v) for v in monkey_by_asset.values()]
    monkey_100k = round(float(np.mean(mk_eqs)) * sq_scale, 2) if mk_eqs else SQUAD_CAPITAL
    monkey_ret_pct = round((monkey_100k / SQUAD_CAPITAL - 1.0) * 100.0, 2)

    # Summarize all 10 AI-curated Bot Squads across assets
    squad_name_map = {sid: sname for sid, sname, _ in SQUAD_DEFS}
    squad_cards: list[dict[str, Any]] = []
    for sq_id, sq_name, sq_desc in SQUAD_DEFS:
        v_bots = []
        s_recs = []
        pos_by_asset: dict[str, str] = {}
        pos_counts_tot = {"L": 0, "S": 0, "F": 0}
        for sym, sq_map in squads_by_asset.items():
            rec = sq_map.get(sq_id)
            if not rec:
                continue
            vb = rec.get("vote")
            sp = split_cache.get((sym, sq_id))
            if vb:
                v_bots.append(vb)
                pos_by_asset[sym] = str(vb.get("position") or "FLAT")
            if sp:
                s_recs.append(sp)
                pc = sp.get("pos_counts") or {}
                pos_counts_tot["L"] += int(pc.get("L", 0))
                pos_counts_tot["S"] += int(pc.get("S", 0))
                pos_counts_tot["F"] += int(pc.get("F", 0))
        if not v_bots and not s_recs:
            continue
        v_eq = round(float(np.mean([b["equity"] for b in v_bots])), 2) if v_bots else START_CAPITAL
        v_cash = round(float(np.mean([b.get("cash_balance", b["equity"]) for b in v_bots])), 2) if v_bots else START_CAPITAL
        v_tr = int(sum(int(b.get("trades", 0)) for b in v_bots))
        v_w = int(sum(int(b.get("wins", 0)) for b in v_bots))
        v_today = round(float(np.mean([b.get("today_ret_pct", 0.0) for b in v_bots])), 2) if v_bots else 0.0
        v_dd = round(float(min(b.get("max_dd_pct", 0.0) for b in v_bots)), 2) if v_bots else 0.0

        s_eq = round(float(np.mean([r["equity"] for r in s_recs])), 2) if s_recs else START_CAPITAL
        s_cash = round(float(np.mean([r.get("cash_balance", r["equity"]) for r in s_recs])), 2) if s_recs else START_CAPITAL
        s_tr = int(sum(int(r.get("trades", 0)) for r in s_recs))
        s_w = int(sum(int(r.get("wins", 0)) for r in s_recs))
        s_today = round(float(np.mean([r.get("today_ret_pct", 0.0) for r in s_recs])), 2) if s_recs else 0.0
        s_dd = round(float(min(r.get("max_dd_pct", 0.0) for r in s_recs)), 2) if s_recs else 0.0

        best_mode = "vote" if v_eq >= s_eq else "split"
        best_eq = max(v_eq, s_eq)
        v_eq_100k = round(v_eq * sq_scale, 2)
        s_eq_100k = round(s_eq * sq_scale, 2)
        best_eq_100k = max(v_eq_100k, s_eq_100k)
        v_ret = round((v_eq / START_CAPITAL - 1.0) * 100.0, 2)
        s_ret = round((s_eq / START_CAPITAL - 1.0) * 100.0, 2)
        v_realized_100k = round((v_cash - START_CAPITAL) * sq_scale, 2)
        v_unrealized_100k = round((v_eq - v_cash) * sq_scale, 2)
        s_realized_100k = round((s_cash - START_CAPITAL) * sq_scale, 2)
        s_unrealized_100k = round((s_eq - s_cash) * sq_scale, 2)
        v_calmar = round(v_ret / max(abs(v_dd), 0.5), 2)
        s_calmar = round(s_ret / max(abs(s_dd), 0.5), 2)
        best_calmar = v_calmar if best_mode == "vote" else s_calmar
        best_trades = v_tr if best_mode == "vote" else s_tr
        rel_tier = "high" if best_trades >= 40 else ("mid" if best_trades >= 15 else "low")

        v_pos_summary = {
            "L": sum(1 for p in pos_by_asset.values() if p == "LONG"),
            "S": sum(1 for p in pos_by_asset.values() if p == "SHORT"),
            "F": sum(1 for p in pos_by_asset.values() if p not in ("LONG", "SHORT")),
        }

        sr_list = stress_ratio_by_squad.get(sq_id) or [0.97]
        stress_ratio = float(np.clip(float(np.mean(sr_list)), 0.70, 1.05))
        stress_2x_100k = round(best_eq_100k * stress_ratio, 2)
        stress_pass = bool(stress_2x_100k >= SQUAD_CAPITAL or stress_2x_100k > bh_100k)

        btc_bundle = squad_regime_notes.get("BTC") or next(iter(squad_regime_notes.values()), "")
        parts = (btc_bundle.split("||") + ["", "", ""])[:3]
        btc_reg, btc_el, btc_sc = parts[0], parts[1], parts[2]
        reg_note = (
            btc_reg if sq_id == "regime_captain"
            else (btc_el if sq_id == "alternating_elite_duo"
                  else (btc_sc if sq_id == "safety_cap_elite" else ""))
        )
        # Compute Politis-Romano Stationary Block Bootstrap 95% CI & Drift/Risk metrics across regimes
        sq_bar_rets = np.concatenate([
            np.asarray(regime_squad_rets[rg].get(sq_id) or [], dtype=float) / 100.0
            for rg in ("bull", "bear", "sideways")
        ]) if any(regime_squad_rets[rg].get(sq_id) for rg in ("bull", "bear", "sideways")) else np.array([], dtype=float)
        ci_lo, ci_med, ci_hi = stationary_block_bootstrap_ci(
            sq_bar_rets, n_boot=250, mean_block_len=6.0 if is_h1 else 4.0, seed=42 + len(squad_cards)
        )
        risk_ext = _compute_drift_and_risk(sq_bar_rets, is_h1=is_h1)
        tot_fees_v = round(float(sum(float(b.get("total_fees", 0.0)) for b in v_bots)) * (sq_scale / max(1, len(v_bots))), 2) if v_bots else 0.0
        fee_drag_pct = round(tot_fees_v / SQUAD_CAPITAL * 100.0, 2)
        reality_haircut_100k = round(best_eq_100k * (0.985 if is_h1 else 0.992), 2)

        squad_cards.append({
            "id": sq_id,
            "tier": "elite" if sq_id in ELITE_SQUAD_IDS else "base",
            "name_th": sq_name,
            "desc_th": sq_desc,
            "members": squad_rosters_latest.get(sq_id, [])[:6],
            "regime_note": reg_note,
            "rotation": squad_rotation_meta.get(sq_id) or {},
            "vote": {
                "avg_equity": v_eq,
                "equity_100k": v_eq_100k,
                "pnl_100k": round(v_eq_100k - SQUAD_CAPITAL, 2),
                "realized_pnl_100k": v_realized_100k,
                "unrealized_pnl_100k": v_unrealized_100k,
                "cum_ret_pct": v_ret,
                "today_ret_pct": v_today,
                "today_pnl_100k": round(SQUAD_CAPITAL * (v_today / 100.0), 2),
                "trades": v_tr,
                "win_rate_pct": round((v_w / v_tr * 100.0) if v_tr else 0.0, 1),
                "worst_dd_pct": v_dd,
                "calmar": v_calmar,
                "fee_drag_pct": fee_drag_pct,
                "pos_by_asset": pos_by_asset,
                "pos_summary": v_pos_summary,
            },
            "split": {
                "avg_equity": s_eq,
                "equity_100k": s_eq_100k,
                "pnl_100k": round(s_eq_100k - SQUAD_CAPITAL, 2),
                "realized_pnl_100k": s_realized_100k,
                "unrealized_pnl_100k": s_unrealized_100k,
                "cum_ret_pct": s_ret,
                "today_ret_pct": s_today,
                "today_pnl_100k": round(SQUAD_CAPITAL * (s_today / 100.0), 2),
                "trades": s_tr,
                "win_rate_pct": round((s_w / s_tr * 100.0) if s_tr else 0.0, 1),
                "worst_dd_pct": s_dd,
                "calmar": s_calmar,
                "pos_counts": pos_counts_tot,
            },
            "best_mode": best_mode,
            "best_equity": best_eq,
            "best_equity_100k": best_eq_100k,
            "best_pnl_100k": round(best_eq_100k - SQUAD_CAPITAL, 2),
            "reality_haircut_100k": reality_haircut_100k,
            "best_calmar": best_calmar,
            "sortino": risk_ext["sortino"],
            "ulcer_index": risk_ext["ulcer_index"],
            "cvar_95_pct": risk_ext["cvar_95_pct"],
            "max_underwater_bars": risk_ext["max_underwater_bars"],
            "drift_flag": risk_ext["drift_flag"],
            "drift_note_th": risk_ext["drift_note_th"],
            "bootstrap_ci_95_pct": [ci_lo, ci_med, ci_hi],
            "reliability": rel_tier,
            "stress_2x_100k": stress_2x_100k,
            "stress_pass": stress_pass,
        })
    squad_cards.sort(key=lambda c: c["best_equity"], reverse=True)
    base_list = [c for c in squad_cards if c.get("tier") == "base"]
    elite_list = [c for c in squad_cards if c.get("tier") == "elite"]
    vote_wins = sum(1 for c in squad_cards if c["vote"]["equity_100k"] >= c["split"]["equity_100k"])
    split_wins = len(squad_cards) - vote_wins
    avg_v_100k = round(float(np.mean([c["vote"]["equity_100k"] for c in squad_cards])), 2) if squad_cards else SQUAD_CAPITAL
    avg_s_100k = round(float(np.mean([c["split"]["equity_100k"] for c in squad_cards])), 2) if squad_cards else SQUAD_CAPITAL
    best_b = base_list[0] if base_list else (squad_cards[0] if squad_cards else None)
    best_e = elite_list[0] if elite_list else None
    best_overall = squad_cards[0] if squad_cards else None
    worst_dd_sq = min(squad_cards, key=lambda c: min(c["vote"]["worst_dd_pct"], c["split"]["worst_dd_pct"])) if squad_cards else None
    best_calmar_sq = max(squad_cards, key=lambda c: float(c.get("best_calmar", -99.0))) if squad_cards else None

    # 3-Regime summary (Bull / Bear / Sideways)
    tot_reg_bars = max(1, sum(regime_bar_counts.values()))
    reg_labels = {"bull": "ตลาดขาขึ้น", "bear": "ตลาดขาลง", "sideways": "ตลาดออกข้าง"}
    regime_split: dict[str, Any] = {}
    for rg in ("bull", "bear", "sideways"):
        sq_map_r = regime_squad_rets.get(rg) or {}
        scored_r = [(sid, round(float(np.sum(vals)) / max(1, len(by_asset)), 2)) for sid, vals in sq_map_r.items() if vals]
        scored_r.sort(key=lambda x: x[1], reverse=True)
        top_r = scored_r[0] if scored_r else ("", 0.0)
        avg_r = round(float(np.mean([x[1] for x in scored_r])), 2) if scored_r else 0.0
        regime_split[rg] = {
            "label_th": reg_labels[rg],
            "bars_pct": round(regime_bar_counts[rg] / tot_reg_bars * 100.0, 1),
            "best_id": top_r[0],
            "best_name_th": squad_name_map.get(top_r[0], "—"),
            "best_ret_pct": top_r[1],
            "avg_ret_pct": avg_r,
        }

    # Automated Daily Audit (Sample Size Gate, Decay Alerts, Elite Overlap %, Data Health)
    sample_warnings = [
        {"id": c["id"], "name_th": c["name_th"], "trades": int(c[c["best_mode"]]["trades"])}
        for c in squad_cards if int(c[c["best_mode"]]["trades"]) < 15
    ]
    decay_alerts = []
    for c in squad_cards:
        bm = c[c["best_mode"]]
        dd_v = float(bm.get("worst_dd_pct", 0.0))
        td_v = float(bm.get("today_ret_pct", 0.0))
        if dd_v <= -10.0 or td_v <= -3.0:
            decay_alerts.append({
                "id": c["id"],
                "name_th": c["name_th"],
                "worst_dd_pct": dd_v,
                "reason_th": f"เคยย่อลึก {dd_v:.1f}%" if dd_v <= -10.0 else f"วันนี้ร่วงแรง {td_v:.1f}%",
            })

    m_cross = set(squad_rosters_latest.get("top_profit_cross_group") or [])
    m_champ = set(squad_rosters_latest.get("champions_per_group") or [])
    union_mc = m_cross | m_champ
    elite_overlap_pct = round((len(m_cross & m_champ) / len(union_mc) * 100.0) if union_mc else 0.0, 1)
    stress_pass_count = sum(1 for c in squad_cards if c.get("stress_pass"))
    max_days_col = 0
    for arec in by_asset.values():
        for b in (arec.get("bots") or [])[:3]:
            max_days_col = max(max_days_col, len(b.get("daily_pnl") or []))

    audit_obj = {
        "sample_warnings": sample_warnings[:6],
        "low_sample_count": len(sample_warnings),
        "decay_alerts": decay_alerts[:5],
        "elite_overlap_pct": elite_overlap_pct,
        "stress_pass_count": stress_pass_count,
        "total_squads": len(squad_cards),
        "best_risk_adjusted": (
            {
                "id": best_calmar_sq["id"],
                "name_th": best_calmar_sq["name_th"],
                "calmar": best_calmar_sq["best_calmar"],
                "equity_100k": best_calmar_sq["best_equity_100k"],
                "worst_dd_pct": best_calmar_sq[best_calmar_sq["best_mode"]]["worst_dd_pct"],
            }
            if best_calmar_sq else {}
        ),
        "data_health": {
            "status": "GOOD" if len(by_asset) >= 4 and max_days_col >= 5 else "EARLY",
            "n_assets": len(by_asset),
            "days_collected": max_days_col,
            "summary_th": (
                f"ข้อมูลครบ {len(by_asset)} สินทรัพย์ · เก็บจริงแล้ว {max_days_col} วัน"
                if max_days_col >= 5
                else f"เก็บข้อมูลได้ {len(by_asset)} สินทรัพย์ ({max_days_col} วัน — ควรปล่อยเก็บต่ออย่างน้อย 7 วัน)"
            ),
        },
    }

    top_bot_quick = None
    if by_asset:
        tmp_eq: dict[str, list[float]] = {}
        for arec in by_asset.values():
            for b in arec.get("bots") or []:
                tmp_eq.setdefault(b["indicator"], []).append(float(b.get("equity", START_CAPITAL)))
        if tmp_eq:
            best_ind = max(tmp_eq.items(), key=lambda kv: float(np.mean(kv[1])))
            top_bot_quick = (best_ind[0], round((float(np.mean(best_ind[1])) / START_CAPITAL - 1.0) * 100.0, 2))

    bo_name = best_overall["name_th"] if best_overall else "—"
    bo_eq = best_overall["best_equity_100k"] if best_overall else SQUAD_CAPITAL
    bo_ret = round((bo_eq / SQUAD_CAPITAL - 1.0) * 100.0, 2)
    bo_pnl = round(bo_eq - SQUAD_CAPITAL)
    bo_vs_bh = round(bo_eq - bh_100k)
    bb_eq = best_b["best_equity_100k"] if best_b else SQUAD_CAPITAL
    be_eq = best_e["best_equity_100k"] if best_e else SQUAD_CAPITAL
    tier_diff = round(abs(be_eq - bb_eq))
    better_tier = "elite" if (best_e and best_b and be_eq >= bb_eq) else "base"
    better_exec = "vote" if avg_v_100k >= avg_s_100k else "split"
    exec_diff = round(abs(avg_v_100k - avg_s_100k))
    worst_dd_val = min(worst_dd_sq["vote"]["worst_dd_pct"], worst_dd_sq["split"]["worst_dd_pct"]) if worst_dd_sq else 0.0
    alt_sq = next((c for c in squad_cards if c["id"] == "alternating_elite_duo"), None)
    alt_note = f" ({alt_sq['regime_note']})" if (alt_sq and alt_sq.get("regime_note")) else ""
    bo_trades = int(best_overall[best_overall["best_mode"]]["trades"]) if best_overall else 0
    sample_note = (
        f" · แชมป์เทรดไปแล้ว {bo_trades} ไม้ (ข้อมูลยังน้อย ควรรอสะสมครบ 15–30 ไม้ก่อนตัดสินขาด)"
        if bo_trades < 15
        else f" · แชมป์เทรดไปแล้ว {bo_trades} ไม้"
    )

    days_eff = max(1, max_days_col)
    cash_rf_100k = round(SQUAD_CAPITAL * ((1.0 + 0.035) ** (days_eff / 365.0)), 2)
    cash_rf_ret = round((cash_rf_100k / SQUAD_CAPITAL - 1.0) * 100.0, 2)
    squads_root["squad_capital"] = SQUAD_CAPITAL
    squads_root["updated_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    squads_root["benchmarks"] = {
        "buy_hold_100k": bh_100k,
        "buy_hold_ret_pct": bh_ret_pct,
        "buy_hold_pnl_100k": round(bh_100k - SQUAD_CAPITAL, 2),
        "monkey_random_100k": monkey_100k,
        "monkey_ret_pct": monkey_ret_pct,
        "monkey_pnl_100k": round(monkey_100k - SQUAD_CAPITAL, 2),
        "cash_rf_100k": cash_rf_100k,
        "cash_rf_ret_pct": cash_rf_ret,
    }
    squads_root["regime_split"] = regime_split
    squads_root["audit"] = audit_obj
    squads_root["audit"]["drift_alerts"] = [
        {"id": c["id"], "name_th": c["name_th"], "note_th": c["drift_note_th"]}
        for c in squad_cards if c.get("drift_flag")
    ]
    squads_root["audit"]["incubation_ready_count"] = sum(
        1 for c in squad_cards
        if int(c[c["best_mode"]]["trades"]) >= 30 and c.get("stress_pass") and not c.get("drift_flag")
    )
    squads_root["squad_verdict"] = {
        "best_overall_id": best_overall["id"] if best_overall else "",
        "best_overall_name": bo_name,
        "best_overall_100k": bo_eq,
        "best_base_name": best_b["name_th"] if best_b else "",
        "best_base_100k": bb_eq,
        "best_elite_name": best_e["name_th"] if best_e else "",
        "best_elite_100k": be_eq,
        "better_tier": better_tier,
        "better_exec": better_exec,
        "vote_wins": vote_wins,
        "split_wins": split_wins,
        "avg_vote_100k": avg_v_100k,
        "avg_split_100k": avg_s_100k,
    }
    squads_root["auto_report"] = {
        "headline": f"{bo_name} นำอันดับ 1 ที่ ฿{round(bo_eq):,} ({'+' if bo_pnl >= 0 else ''}{bo_pnl:,} บาท · {'ชนะซื้อถือเฉยๆ' if bo_vs_bh >= 0 else 'แพ้ซื้อถือเฉยๆ'} {'+' if bo_vs_bh >= 0 else ''}฿{bo_vs_bh:,})",
        "bullets": [
            f"เทียบมาตรฐาน ฿100,000: ซื้อถือเฉยๆ เหลือ ฿{round(bh_100k):,} ({'+' if bh_ret_pct >= 0 else ''}{bh_ret_pct:.1f}%) · สุ่มเทรดมั่วเหลือ ฿{round(monkey_100k):,} ({'+' if monkey_ret_pct >= 0 else ''}{monkey_ret_pct:.1f}%) · ผ่านด่านค่าฟีโหด 2 เท่า {stress_pass_count}/{len(squad_cards)} กลุ่ม",
            (
                f"คุมความเสี่ยงคุ้มสุด: {best_calmar_sq['name_th']} (สัดส่วนกำไรต่อจุดย่อ {best_calmar_sq['best_calmar']}x · ย่อลึกสุด {best_calmar_sq[best_calmar_sq['best_mode']]['worst_dd_pct']:.1f}%) ส่วนบอทเดี่ยวแรงสุดคือ {top_bot_quick[0]} ({'+' if top_bot_quick[1] >= 0 else ''}{top_bot_quick[1]:.1f}%){alt_note}"
                if (best_calmar_sq and top_bot_quick)
                else f"กลุ่มที่นำรวมตอนนี้คือ {bo_name}{alt_note}"
            ),
            (
                f"แบบโหวตรวมชนะ {vote_wins}/{len(squad_cards)} กลุ่ม (เฉลี่ยดีกว่าแยกกระเป๋า +฿{exec_diff:,}) · กลุ่มคัดตัวท็อป{'นำ' if better_tier == 'elite' else 'ตาม'}กลุ่มสายหลัก ฿{tier_diff:,} (บอทซ้ำกัน {elite_overlap_pct:.0f}%)"
                if better_exec == "vote"
                else f"แบบแยกกระเป๋าชนะ {split_wins}/{len(squad_cards)} กลุ่ม (เฉลี่ยดีกว่าโหวตรวม +฿{exec_diff:,}) · กลุ่มคัดตัวท็อป{'นำ' if better_tier == 'elite' else 'ตาม'}กลุ่มสายหลัก ฿{tier_diff:,} (บอทซ้ำกัน {elite_overlap_pct:.0f}%)"
            ),
        ],
        "caution": (
            f"ตรวจสุขภาพระบบ: กลุ่มที่ย่อหนักสุดคือ {worst_dd_sq['name_th']} ({worst_dd_val:.1f}%){sample_note}"
            if worst_dd_sq
            else "ข้อมูลยังอยู่ในช่วงเก็บสถิติต่อเนื่อง ควรดูผลระยะยาวประกอบ"
        ),
        "mode_label": "รอบสั้น (H1)" if is_h1 else "รอบยาว (D1)",
    }
    squads_root["squads"] = squad_cards

    # Aggregate leaderboard for this mode across tracked assets
    agg: dict[str, list[tuple[str, dict[str, Any]]]] = {}
    for sym, arec in by_asset.items():
        for b in arec.get("bots") or []:
            agg.setdefault(b["indicator"], []).append((sym, b))

    overall: list[dict[str, Any]] = []
    for ind_name, items in agg.items():
        bots = [b for _, b in items]
        avg_eq = round(float(np.mean([b["equity"] for b in bots])), 2)
        cum_ret = round((avg_eq / START_CAPITAL - 1.0) * 100.0, 2)
        today_ret = round(float(np.mean([b.get("today_ret_pct", 0.0) for b in bots])), 2)
        ret_3d = round(float(np.mean([b.get("ret_3d_pct", 0.0) for b in bots])), 2)
        ret_7d = round(float(np.mean([b.get("ret_7d_pct", 0.0) for b in bots])), 2)
        tot_tr = int(sum(int(b["trades"]) for b in bots))
        tot_wins = int(sum(int(b["wins"]) for b in bots))
        avg_wr = round((tot_wins / tot_tr * 100.0) if tot_tr else 0.0, 1)
        worst_dd = round(float(min(b["max_dd_pct"] for b in bots)), 2)
        tot_fees = round(float(sum(b["total_fees"] for b in bots)), 2)
        tot_fund = round(float(sum(b.get("funding_paid", 0.0) for b in bots)), 2)
        tot_gp = float(sum(float(b.get("gross_profit", 0.0)) for b in bots))
        tot_gl = float(sum(float(b.get("gross_loss", 0.0)) for b in bots))
        pf = round(tot_gp / tot_gl, 2) if tot_gl > 1e-6 else (99.0 if tot_gp > 0.0 else 0.0)
        max_cl = int(max(int(b.get("max_consec_losses", 0)) for b in bots))
        n_liq = sum(1 for b in bots if b.get("status") == "LIQUIDATED")
        max_days = max(len(b.get("daily_pnl") or []) for b in bots)
        tag = _classify_momentum_tag(
            is_liquidated=(n_liq == len(bots)),
            n_days=max_days,
            n_trades=tot_tr,
            cum_ret_pct=cum_ret,
            today_ret_pct=today_ret,
            ret_3d_pct=ret_3d,
            vol_scale=1.5,
        )
        best_sym, best_b = max(items, key=lambda x: x[1]["equity"])
        worst_sym, worst_b = min(items, key=lambda x: x[1]["equity"])
        overall.append({
            "indicator": ind_name,
            "group": bots[0]["group"],
            "avg_equity": avg_eq,
            "cum_ret_pct": cum_ret,
            "today_ret_pct": today_ret,
            "ret_3d_pct": ret_3d,
            "ret_7d_pct": ret_7d,
            "momentum_tag_th": tag,
            "total_trades": tot_tr,
            "has_closed_trades": tot_tr > 0,
            "win_rate_pct": avg_wr,
            "profit_factor": pf,
            "max_consec_losses": max_cl,
            "worst_dd_pct": worst_dd,
            "total_fees": tot_fees,
            "funding_paid": tot_fund,
            "n_liquidated": n_liq,
            "best_asset": best_sym,
            "best_equity": best_b["equity"],
            "worst_asset": worst_sym,
            "worst_equity": worst_b["equity"],
        })

    overall.sort(key=lambda r: (r["avg_equity"], r["ret_3d_pct"], r["total_trades"]), reverse=True)
    mode_state["overall_leaderboard"] = overall


def advance_dual_bot_league(
    h1_bars: dict[str, pd.DataFrame],
    d1_bars: dict[str, pd.DataFrame],
    state_path: Path = STATE_PATH,
    reset: bool = False,
    h1_seed_bars: int = 168,
    d1_seed_bars: int = 30,
    h1_sources: dict[str, str] | None = None,
    d1_sources: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Persistently advance both Short-Term (H1) and Long-Term (D1) ฿10,000 bot leagues."""
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    indicators = _all_arena_indicators()

    if not reset and state_path.exists():
        loaded_state = safe_read_json(state_path, fallback_bak=True)
        if not isinstance(loaded_state, dict) or not loaded_state:
            # NEVER silently wipe accumulated bot history back to ฿10,000 when file is corrupted!
            raise RuntimeError(
                f"Corrupted state file at {state_path} (and .bak unreadable). "
                "Refusing to auto-reset bots to ฿10,000. Run `live_state_sync.py rollback` or pass `--reset` explicitly."
            )
        state = loaded_state
    else:
        state = {}

    if not state or state.get("schema_version") != "2.0" or state.get("start_capital") != START_CAPITAL:
        state = {
            "schema_version": "2.0",
            "execution_model": "next_bar_open_sqrt_impact_live_carry_v5",
            "start_capital": START_CAPITAL,
            "currency": "THB",
            "live_forward_since_utc": now_iso,
            "updated_utc": now_iso,
            "n_indicators": len(indicators),
            "assets": [],
            "modes": {
                "short_h1": {
                    "label_th": "⚡ เทรดสั้น (H1 รายชั่วโมง)",
                    "timeframe": "H1",
                    "last_processed_bar_utc": {},
                    "overall_leaderboard": [],
                    "ensemble_benchmarks": {},
                    "by_asset": {},
                },
                "long_d1": {
                    "label_th": "🐢 ถือยาว (D1 รายวัน)",
                    "timeframe": "D1",
                    "last_processed_bar_utc": {},
                    "overall_leaderboard": [],
                    "ensemble_benchmarks": {},
                    "by_asset": {},
                },
            },
        }

    state["execution_model"] = "next_bar_open_sqrt_impact_live_carry_v5"
    state["updated_utc"] = now_iso
    state["n_indicators"] = len(indicators)
    modes = state["modes"]

    _advance_mode(modes["short_h1"], h1_bars, indicators, seed_bars=h1_seed_bars, sources_by_asset=h1_sources, is_h1=True)
    _advance_mode(modes["long_d1"], d1_bars, indicators, seed_bars=d1_seed_bars, sources_by_asset=d1_sources, is_h1=False)

    present = set(modes["short_h1"]["by_asset"].keys()) | set(modes["long_d1"]["by_asset"].keys())
    state["assets"] = [s for s in LEAGUE_ASSETS if s in present] + [s for s in sorted(present) if s not in LEAGUE_ASSETS]

    atomic_write_json(state_path, state, compact=True, keep_backup=True)

    # Persist compact rolling 180-day squads equity history & rebalance audit log in separate files
    try:
        hist_doc = safe_read_json(SQUADS_HISTORY_PATH)
        if not isinstance(hist_doc, dict):
            hist_doc = {"updated_utc": now_iso, "modes": {"short_h1": {}, "long_d1": {}}}
        day_key = now_iso[:10]
        hour_key = now_iso[:13] + "Z"
        for mk in ("short_h1", "long_d1"):
            sq_list = ((modes.get(mk) or {}).get("bot_squads") or {}).get("squads") or []
            m_hist = hist_doc.setdefault("modes", {}).setdefault(mk, {})
            for sq in sq_list:
                sid = sq.get("id")
                if not sid:
                    continue
                s_rec = m_hist.setdefault(sid, {"daily": [], "hourly": []})
                eq_v = round(float(sq.get("best_equity_100k", SQUAD_CAPITAL)), 2)
                d_arr = s_rec.setdefault("daily", [])
                if d_arr and d_arr[-1][0] == day_key:
                    d_arr[-1][1] = eq_v
                else:
                    d_arr.append([day_key, eq_v])
                s_rec["daily"] = d_arr[-180:]
                h_arr = s_rec.setdefault("hourly", [])
                if h_arr and h_arr[-1][0] == hour_key:
                    h_arr[-1][1] = eq_v
                else:
                    h_arr.append([hour_key, eq_v])
                s_rec["hourly"] = h_arr[-72:]
        hist_doc["updated_utc"] = now_iso
        atomic_write_json(SQUADS_HISTORY_PATH, hist_doc, compact=True)

        # Track roster changes for Rebalance Audit Log
        audit_doc = safe_read_json(REBALANCE_AUDIT_PATH)
        if not isinstance(audit_doc, dict):
            audit_doc = {"updated_utc": now_iso, "last_rosters": {}, "events": []}
        last_r = audit_doc.setdefault("last_rosters", {})
        events = audit_doc.setdefault("events", [])
        for mk in ("short_h1", "long_d1"):
            sq_list = ((modes.get(mk) or {}).get("bot_squads") or {}).get("squads") or []
            for sq in sq_list:
                if sq.get("tier") != "elite":
                    continue
                key = f"{mk}:{sq.get('id')}"
                mems = list(sq.get("members") or [])
                prev_m = last_r.get(key)
                if prev_m is not None and prev_m != mems:
                    events.append({
                        "ts_utc": now_iso,
                        "mode": mk,
                        "squad_id": sq.get("id"),
                        "squad_name_th": sq.get("name_th"),
                        "added": [m for m in mems if m not in prev_m],
                        "removed": [m for m in prev_m if m not in mems],
                        "members_now": mems,
                        "equity_100k": sq.get("best_equity_100k"),
                    })
                last_r[key] = mems
        audit_doc["events"] = events[-100:]
        audit_doc["updated_utc"] = now_iso
        atomic_write_json(REBALANCE_AUDIT_PATH, audit_doc, indent=2)
    except Exception:  # noqa: BLE001
        pass

    return state


def run_league(state_path: Path = STATE_PATH, reset: bool = False) -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    h1_bars: dict[str, pd.DataFrame] = {}
    d1_bars: dict[str, pd.DataFrame] = {}
    h1_sources: dict[str, str] = {}
    d1_sources: dict[str, str] = {}
    for sym in LEAGUE_ASSETS:
        df_h, h_src = fetch_closed_h1_with_source(sym, now_utc=now_utc)
        if not df_h.empty and len(df_h) >= 60:
            h1_bars[sym] = df_h
            h1_sources[sym] = h_src
        df_d = fetch_d1_for_league(sym)
        if not df_d.empty and len(df_d) >= 60:
            d1_bars[sym] = df_d
            d1_sources[sym] = f"D1 Universe CSV ({sym})"
    return advance_dual_bot_league(
        h1_bars,
        d1_bars,
        state_path=state_path,
        reset=reset,
        h1_sources=h1_sources,
        d1_sources=d1_sources,
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Dual-Mode ฿10,000 Persistent Live Bot League")
    ap.add_argument("--reset", action="store_true", help="Reset both Short-H1 and Long-D1 bots back to ฿10,000 seed")
    ap.add_argument("--state", default=str(STATE_PATH))
    args = ap.parse_args(argv)

    res = run_league(state_path=Path(args.state), reset=args.reset)
    sh = res["modes"]["short_h1"]["overall_leaderboard"][:3]
    lg = res["modes"]["long_d1"]["overall_leaderboard"][:3]
    print(f"Dual Bot League updated: {res['n_indicators']} bots × 2 modes (short_h1 + long_d1), start={res['start_capital']:.1f}")
    print("  [Short H1 Top 3]")
    for i, r in enumerate(sh, 1):
        print(f"    #{i} {r['indicator']} ({r['group']}): ฿{r['avg_equity']:,.2f} ({r['cum_ret_pct']:+.2f}% | today {r['today_ret_pct']:+.2f}% | 3d {r['ret_3d_pct']:+.2f}%) {r['momentum_tag_th']}")
    print("  [Long D1 Top 3]")
    for i, r in enumerate(lg, 1):
        print(f"    #{i} {r['indicator']} ({r['group']}): ฿{r['avg_equity']:,.2f} ({r['cum_ret_pct']:+.2f}% | today {r['today_ret_pct']:+.2f}% | 3d {r['ret_3d_pct']:+.2f}%) {r['momentum_tag_th']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
