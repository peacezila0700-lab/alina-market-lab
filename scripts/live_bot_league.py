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

START_CAPITAL = 10_000.0
LIQUIDATION_FLOOR = 50.0
LEAGUE_ASSETS: tuple[str, ...] = ("BTC", "ETH", "GOLD", "SPY", "EURUSD")
STATE_PATH = ROOT / "data" / "indicator_alerts" / "live_bot_league.json"

MAX_EQUITY_HISTORY = 12
MAX_DAILY_PNL = 8
MAX_RECENT_TRADES = 3

ASSET_VOL_UNIT: dict[str, float] = {
    "BTC": 2.5,
    "ETH": 3.0,
    "GOLD": 1.2,
    "SPY": 1.0,
    "EURUSD": 0.45,
}

# Realistic bar carry rates (perp funding ~0.01% per 8h for crypto longs; annualized borrow on shorts)
CARRY_RATES_H1: dict[str, tuple[float, float]] = {
    "BTC": (0.0001 / 8.0, 0.0001 / 8.0),
    "ETH": (0.0001 / 8.0, 0.0001 / 8.0),
    "GOLD": (0.0, 0.00025 / 24.0),
    "SPY": (0.0, 0.00025 / 24.0),
    "EURUSD": (0.0, 0.00015 / 24.0),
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
    "EURUSD": "EURUSD=X",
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


def fetch_closed_h1_with_source(sym: str, now_utc: datetime | None = None) -> tuple[pd.DataFrame, str]:
    cur = now_utc or datetime.now(timezone.utc)
    if cur.tzinfo is None:
        cur = cur.replace(tzinfo=timezone.utc)

    b_sym = BINANCE_LEAGUE_MAP.get(sym)
    if b_sym:
        try:
            df_b = _fetch_binance_h1(b_sym, cur, limit=250)
            df_b, _ = sanitize_h1_bars(df_b, sym=sym)
            if len(df_b) >= 60:
                if sym == "GOLD":
                    return df_b, f"Binance {b_sym} (PAXG tokenized gold spot proxy, 24/7 H1)"
                return df_b, f"Binance {b_sym} Spot (24/7 H1)"
        except Exception:  # noqa: BLE001
            pass

    y_sym = YAHOO_LEAGUE_MAP.get(sym)
    if y_sym:
        try:
            df_y, _ = fetch_hourly_ohlc(y_sym, range_str="30d", now_utc=cur)
            df_y, _ = sanitize_h1_bars(df_y, sym=sym)
            if len(df_y) >= 60:
                note = f"Yahoo {y_sym}" + (" (COMEX Futures)" if y_sym == "GC=F" else " (H1)")
                return df_y, note
        except Exception:  # noqa: BLE001
            pass

    df_cache = _load_cached_h1_fallback(sym)
    if not df_cache.empty:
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
    ret_3d_pct = round((eq_val / max(eq_3d_ago, 1e-9) - 1.0) * 100.0, 2) if eq_3d_ago > 0 else 0.0
    ret_7d_pct = round((eq_val / max(eq_7d_ago, 1e-9) - 1.0) * 100.0, 2) if eq_7d_ago > 0 else 0.0
    cum_ret_pct = round((eq_val / START_CAPITAL - 1.0) * 100.0, 2)

    bot["today_ret_pct"] = round(today_ret_pct, 2)
    bot["ret_3d_pct"] = ret_3d_pct
    bot["ret_7d_pct"] = ret_7d_pct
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

        # Strictly causal next-bar-open signal execution: signal from bar idx-1 filled at open[idx]
        exec_sig = float(sig[idx - 1]) if idx > 0 else float(sig[idx])
        target = "LONG" if exec_sig > 0.0 else ("SHORT" if exec_sig < 0.0 else "FLAT")

        s_mult = float(slip_mults[idx]) if slip_mults is not None else 1.0
        if base_comm is not None and base_slip is not None:
            eff_cost = base_comm + base_slip * s_mult
        else:
            eff_cost = one_way_cost * s_mult

        bar_closed_trades = 0

        if bot["position"] != target:
            if bot["position"] != "FLAT" and bot.get("entry_price"):
                entry_px = float(bot["entry_price"])
                mult = 1.0 if bot["position"] == "LONG" else -1.0
                gross_r = mult * (open_px / max(entry_px, 1e-9) - 1.0)
                pending_c = float(bot.get("pending_carry", 0.0))
                prev_cash = float(bot["cash_balance"])
                exit_equity_pre_fee = max(0.0, prev_cash * (1.0 + gross_r) - pending_c)
                exit_fee = exit_equity_pre_fee * eff_cost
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
                    "side": closed_side,
                    "entry_bar": (bot.get("entry_bar_utc") or ts_iso)[5:16].replace("T", " "),
                    "exit_bar": ts_label,
                    "entry_px": round(entry_px, 6),
                    "exit_px": round(open_px, 6),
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
                entry_fee = float(bot["cash_balance"]) * eff_cost
                bot["cash_balance"] = round(max(0.0, float(bot["cash_balance"]) - entry_fee), 4)
                bot["total_fees"] = round(float(bot["total_fees"]) + entry_fee, 2)
                bot["pending_carry"] = 0.0
                bot["position"] = target
                bot["entry_price"] = round(open_px, 6)
                bot["entry_bar_utc"] = ts_iso
                bot["last_action_th"] = f"เปิด {target} @ {open_px:.4g}"
            else:
                bot["position"] = "FLAT"
                bot["pending_carry"] = 0.0
                bot["entry_price"] = None
                bot["entry_bar_utc"] = None
                bot["last_action_th"] = f"ปิดไม้ถือเงินสด @ {open_px:.4g}"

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
    live_blackout = _is_live_blackout_active()
    top5_by_asset: dict[str, list[str]] = {}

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
        slip_mults = np.clip(np.where(med_range > 1e-9, rel_range / med_range, 1.0), 1.0, 2.5)

        c_h1 = CARRY_RATES_H1.get(sym, (0.0, 0.0002 / 24.0))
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
        try:
            state = json.loads(state_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            state = {}
    else:
        state = {}

    if not state or state.get("schema_version") != "2.0" or state.get("start_capital") != START_CAPITAL:
        state = {
            "schema_version": "2.0",
            "execution_model": "next_bar_open_vol_slip_carry_v4",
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

    state["execution_model"] = "next_bar_open_vol_slip_carry_v4"
    state["updated_utc"] = now_iso
    state["n_indicators"] = len(indicators)
    modes = state["modes"]

    _advance_mode(modes["short_h1"], h1_bars, indicators, seed_bars=h1_seed_bars, sources_by_asset=h1_sources, is_h1=True)
    _advance_mode(modes["long_d1"], d1_bars, indicators, seed_bars=d1_seed_bars, sources_by_asset=d1_sources, is_h1=False)

    present = set(modes["short_h1"]["by_asset"].keys()) | set(modes["long_d1"]["by_asset"].keys())
    state["assets"] = [s for s in LEAGUE_ASSETS if s in present] + [s for s in sorted(present) if s not in LEAGUE_ASSETS]

    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(state, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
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
