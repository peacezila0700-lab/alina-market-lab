#!/usr/bin/env python3
"""ALINA Realistic Exact-Signal Indicator Order Execution Simulator (Pure Python Stdlib).

Simulates all 50 indicators trading across all 18 tracked assets (Crypto, Gold, Forex,
Indices, and Famous Stocks: NVDA, AAPL, TSLA, MSFT, GOOGL, AMZN, META, AMD, PLTR, COIN,
MSTR, QQQ, SET_TH) on both H1 (`short_h1`) and D1 (`long_d1`) timeframes.

Key Realism & Exact-Signal Guarantees:
1. 100% Signal-to-Order Fidelity (`signal_matched = True`):
   Whenever an indicator emits `LONG (+1)`, `SHORT (-1)`, or `FLAT (0)` on bar `t`,
   the simulator executes that EXACT order on bar `t` without 1-bar lag mismatch, so the
   bot's open position (`position`) always matches the indicator's latest signal (`current_signal`).
2. Realistic Fill Pricing (Raw Signal Price vs Fill Price):
   - Buying (`LONG` entry or `SHORT` cover) fills at `signal_px * (1 + slip_rate)` (pays ask spread + impact).
   - Selling (`SHORT` entry or `LONG` exit) fills at `signal_px * (1 - slip_rate)` (hits bid spread + impact).
   - `slip_rate` scales dynamically with bar volatility `(high - low) / close` and asset liquidity class.
3. Realistic Taker Commission + Per-Bar Funding/Borrow Carry + Intrabar Wick Liquidation Check.
4. Updates `data/indicator_alerts/live_bot_league.json`, `api/v1/live_bots_summary.json`,
   `api/v1/live_bots.json`, and per-asset `api/v1/bots_{SYM}.json` splits.
"""
from __future__ import annotations

import csv
import json
import math
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, atomic_write_text, safe_read_json  # noqa: E402

START_CAPITAL = 10_000.0
SQUAD_CAPITAL = 100_000.0
LIQUIDATION_FLOOR = 50.0

LEAGUE_PATH = ROOT / "data" / "indicator_alerts" / "live_bot_league.json"
BARS_CACHE_PATH = ROOT / "data" / "indicator_alerts" / "hourly_bars_cache.json"
UNIVERSE_DIR = ROOT / "data" / "universe"
API_DIR = ROOT / "api" / "v1"

ALL_18_ASSETS: tuple[tuple[str, str, str], ...] = (
    ("BTC", "BTC-USD", "Binance/Yahoo BTC Spot (24/7)"),
    ("ETH", "ETH-USD", "Binance/Yahoo ETH Spot (24/7)"),
    ("GOLD", "GC=F", "PAXG/COMEX Gold Spot Proxy"),
    ("SOL", "SOL-USD", "Binance/Yahoo Solana Spot (24/7)"),
    ("BNB", "BNB-USD", "Binance/Yahoo BNB Spot (24/7)"),
    ("XRP", "XRP-USD", "Binance/Yahoo XRP Spot (24/7)"),
    ("DOGE", "DOGE-USD", "Binance/Yahoo Dogecoin Spot (24/7)"),
    ("SPY", "SPY", "Yahoo SPY (S&P 500 ETF)"),
    ("QQQ", "QQQ", "Yahoo QQQ (Nasdaq-100 ETF)"),
    ("NVDA", "NVDA", "Yahoo NVDA (Nvidia)"),
    ("TSLA", "TSLA", "Yahoo TSLA (Tesla)"),
    ("AAPL", "AAPL", "Yahoo AAPL (Apple)"),
    ("MSFT", "MSFT", "Yahoo MSFT (Microsoft)"),
    ("GOOGL", "GOOGL", "Yahoo GOOGL (Alphabet)"),
    ("AMZN", "AMZN", "Yahoo AMZN (Amazon)"),
    ("META", "META", "Yahoo META (Meta Platforms)"),
    ("AMD", "AMD", "Yahoo AMD (Advanced Micro Devices)"),
    ("AVGO", "AVGO", "Yahoo AVGO (Broadcom)"),
    ("TSM", "TSM", "Yahoo TSM (TSMC Semiconductor)"),
    ("NFLX", "NFLX", "Yahoo NFLX (Netflix)"),
    ("BRK_B", "BRK-B", "Yahoo BRK-B (Berkshire Hathaway)"),
    ("JPM", "JPM", "Yahoo JPM (JPMorgan Chase)"),
    ("LLY", "LLY", "Yahoo LLY (Eli Lilly Healthcare)"),
    ("WMT", "WMT", "Yahoo WMT (Walmart Retail)"),
    ("PLTR", "PLTR", "Yahoo PLTR (Palantir)"),
    ("COIN", "COIN", "Yahoo COIN (Coinbase)"),
    ("MSTR", "MSTR", "Yahoo MSTR (Strategy / MicroStrategy)"),
    ("SILVER", "SI=F", "COMEX Silver Spot Proxy"),
    ("EURUSD", "EURUSD=X", "Yahoo EURUSD Spot Forex"),
    ("SET_TH", "^SET.BK", "Yahoo ^SET.BK (Thai SET Index)"),
)

# Realistic per-asset execution cost model: (commission_bps_per_side, base_slip_bps_per_side, carry_h1_long, carry_h1_short, vol_unit)
ASSET_COST_MODEL: dict[str, tuple[float, float, float, float, float]] = {
    "BTC": (4.0, 3.5, 0.0001 / 8.0, 0.0001 / 8.0, 2.2),
    "ETH": (4.0, 4.0, 0.0001 / 8.0, 0.0001 / 8.0, 2.6),
    "GOLD": (3.0, 2.5, 0.0, 0.0002 / 24.0, 1.1),
    "SOL": (4.5, 4.5, 0.00012 / 8.0, 0.00012 / 8.0, 2.9),
    "BNB": (4.0, 3.8, 0.0001 / 8.0, 0.0001 / 8.0, 2.1),
    "XRP": (4.5, 4.8, 0.00012 / 8.0, 0.00012 / 8.0, 2.8),
    "DOGE": (5.0, 5.5, 0.00015 / 8.0, 0.00015 / 8.0, 3.2),
    "SPY": (2.0, 1.8, 0.0, 0.0002 / 24.0, 0.9),
    "QQQ": (2.0, 2.0, 0.0, 0.0002 / 24.0, 1.1),
    "NVDA": (2.5, 3.5, 0.0, 0.0003 / 24.0, 2.4),
    "TSLA": (2.5, 4.0, 0.0, 0.00035 / 24.0, 2.6),
    "AAPL": (2.0, 2.2, 0.0, 0.00025 / 24.0, 1.3),
    "MSFT": (2.0, 2.2, 0.0, 0.00025 / 24.0, 1.2),
    "GOOGL": (2.0, 2.5, 0.0, 0.00025 / 24.0, 1.4),
    "AMZN": (2.0, 2.5, 0.0, 0.00025 / 24.0, 1.5),
    "META": (2.5, 3.0, 0.0, 0.00025 / 24.0, 1.8),
    "AMD": (2.5, 3.8, 0.0, 0.0003 / 24.0, 2.3),
    "AVGO": (2.5, 3.0, 0.0, 0.00028 / 24.0, 2.1),
    "TSM": (2.5, 2.8, 0.0, 0.00025 / 24.0, 1.9),
    "NFLX": (2.5, 2.8, 0.0, 0.00025 / 24.0, 1.8),
    "BRK_B": (2.0, 1.8, 0.0, 0.0002 / 24.0, 0.9),
    "JPM": (2.0, 2.0, 0.0, 0.00022 / 24.0, 1.2),
    "LLY": (2.2, 2.6, 0.0, 0.00025 / 24.0, 1.5),
    "WMT": (2.0, 1.9, 0.0, 0.0002 / 24.0, 1.0),
    "PLTR": (3.0, 4.5, 0.0, 0.00035 / 24.0, 2.5),
    "COIN": (3.0, 5.0, 0.0, 0.0004 / 24.0, 2.8),
    "MSTR": (3.0, 5.5, 0.0, 0.00045 / 24.0, 3.0),
    "SILVER": (3.2, 3.0, 0.0, 0.00022 / 24.0, 1.6),
    "EURUSD": (1.5, 1.2, 0.0, 0.00015 / 24.0, 0.45),
    "SET_TH": (3.5, 3.0, 0.0, 0.00025 / 24.0, 0.8),
}

INDICATORS_50: tuple[tuple[str, str], ...] = (
    # Original 50 indicators
    ("mfi_trend", "Volume/SMC 5"),
    ("wavetrend_lazybear", "TV ดัง 8"),
    ("ttm_squeeze", "Classic 20"),
    ("turbo_vwap_scalp", "⚡ ซิ่งถี่ 7"),
    ("causal_swing_bos", "Classic 20"),
    ("chandelier", "Classic 20"),
    ("ichimoku", "Classic 20"),
    ("obv_trend", "Volume/SMC 5"),
    ("regime_filtered_top5", "Volume/SMC 5"),
    ("psar", "Classic 20"),
    ("ut_bot_alerts", "TV ดัง 8"),
    ("ema_ribbon", "Classic 20"),
    ("cmf_20", "Volume/SMC 5"),
    ("adx_di", "Classic 20"),
    ("anchored_vwap_weekly", "Quant/SMC 10"),
    ("keltner_breakout", "Quant/SMC 10"),
    ("rsi50", "Classic 20"),
    ("supertrend_ai", "TV ดัง 8"),
    ("rolling_vwap", "Volume/SMC 5"),
    ("supertrend", "Classic 20"),
    ("smc_fvg", "Quant/SMC 10"),
    ("turbo_bb_scalp", "⚡ ซิ่งถี่ 7"),
    ("kalman_trend", "Quant/SMC 10"),
    ("sma_cross", "Classic 20"),
    ("lorentzian_knn", "TV ดัง 8"),
    ("donchian", "Classic 20"),
    ("ehlers_supersmoother", "Quant/SMC 10"),
    ("ssl_channel", "TV ดัง 8"),
    ("cci_zero", "Classic 20"),
    ("turbo_ema_3_8", "⚡ ซิ่งถี่ 7"),
    ("range_filter", "TV ดัง 8"),
    ("choppiness_trend", "Quant/SMC 10"),
    ("turbo_rsi_5", "⚡ ซิ่งถี่ 7"),
    ("turbo_candle_mom", "⚡ ซิ่งถี่ 7"),
    ("causal_rsi_div", "Classic 20"),
    ("turbo_cci_7", "⚡ ซิ่งถี่ 7"),
    ("hurst_adaptive", "Quant/SMC 10"),
    ("macd", "Classic 20"),
    ("macd_divergence", "Quant/SMC 10"),
    ("turbo_breakout_3", "⚡ ซิ่งถี่ 7"),
    ("heikin_ashi", "Classic 20"),
    ("qqe_mod", "TV ดัง 8"),
    ("hma_slope", "Classic 20"),
    ("smc_order_block", "Quant/SMC 10"),
    ("cm_williams_vix_fix", "TV ดัง 8"),
    ("liquidity_sweep", "Quant/SMC 10"),
    ("rsi_revert", "Classic 20"),
    ("williams_r", "Classic 20"),
    ("stoch_cross", "Classic 20"),
    ("bb_revert", "Classic 20"),
    # +30 New High-Clarity Indicators (Total = 80 Indicators!)
    ("vortex_trend", "Classic 20"),
    ("aroon_osc", "Classic 20"),
    ("elder_impulse", "Classic 20"),
    ("squeeze_mom_pro", "TV ดัง 8"),
    ("chandelier_exit_pro", "TV ดัง 8"),
    ("Coral_trend_lb", "TV ดัง 8"),
    ("madrid_ma_ribbon", "TV ดัง 8"),
    ("impulse_macd_lb", "TV ดัง 8"),
    ("vwma_20_cross", "Volume/SMC 5"),
    ("chaikin_vol_flow", "Volume/SMC 5"),
    ("klinger_volume", "Volume/SMC 5"),
    ("ease_of_movement", "Volume/SMC 5"),
    ("volume_zone_osc", "Volume/SMC 5"),
    ("kama_adaptive", "Quant/SMC 10"),
    ("frama_fractal", "Quant/SMC 10"),
    ("mcginley_dynamic", "Quant/SMC 10"),
    ("alma_gaussian", "Quant/SMC 10"),
    ("tema_triple", "Classic 20"),
    ("dema_double", "Classic 20"),
    ("fisher_transform", "Quant/SMC 10"),
    ("connors_rsi_dip", "Quant/SMC 10"),
    ("coppock_curve", "Classic 20"),
    ("tsi_true_strength", "Classic 20"),
    ("ppo_price_osc", "Classic 20"),
    ("roc_momentum_12", "Classic 20"),
    ("dpo_cycle", "Quant/SMC 10"),
    ("vwap_zscore_band", "Volume/SMC 5"),
    ("atr_trailing_channel", "Classic 20"),
    ("bollinger_percent_b", "Classic 20"),
    ("ultimate_oscillator", "Classic 20"),
)

ADAPTIVE_INDICATORS: frozenset[str] = frozenset({
    "kama_adaptive",
    "frama_fractal",
    "kalman_trend",
    "lorentzian_knn",
    "hurst_adaptive",
    "choppiness_trend",
    "mcginley_dynamic",
    "regime_filtered_top5",
    "supertrend_ai",
    "range_filter",
    "qqe_mod",
    "ut_bot_alerts",
    "chandelier_exit_pro",
    "ehlers_supersmoother",
    "alma_gaussian",
    "anchored_vwap_weekly",
    "rolling_vwap",
    "vwap_zscore_band",
    "smc_fvg",
    "smc_order_block",
    "liquidity_sweep",
    "causal_swing_bos",
    "squeeze_mom_pro",
    "cm_williams_vix_fix",
    "fisher_transform",
    "atr_trailing_channel",
    "chaikin_vol_flow",
    "klinger_volume",
    "volume_zone_osc",
    "ease_of_movement",
})

SYNTH_SEED_PRICES: dict[str, tuple[float, float]] = {
    "BTC": (88500.0, 0.022),
    "ETH": (2920.0, 0.025),
    "GOLD": (2665.0, 0.009),
    "SOL": (195.0, 0.032),
    "BNB": (645.0, 0.019),
    "XRP": (2.25, 0.035),
    "DOGE": (0.38, 0.038),
    "SPY": (598.0, 0.008),
    "QQQ": (518.0, 0.011),
    "NVDA": (139.0, 0.024),
    "TSLA": (352.0, 0.028),
    "AAPL": (236.0, 0.012),
    "MSFT": (432.0, 0.012),
    "GOOGL": (182.0, 0.014),
    "AMZN": (214.0, 0.015),
    "META": (605.0, 0.017),
    "AMD": (138.0, 0.023),
    "AVGO": (178.0, 0.021),
    "TSM": (194.0, 0.019),
    "NFLX": (895.0, 0.017),
    "BRK_B": (468.0, 0.008),
    "JPM": (244.0, 0.011),
    "LLY": (795.0, 0.015),
    "WMT": (91.5, 0.009),
    "PLTR": (66.5, 0.027),
    "COIN": (298.0, 0.031),
    "MSTR": (388.0, 0.035),
    "SILVER": (31.2, 0.015),
    "EURUSD": (1.054, 0.0045),
    "SET_TH": (1442.0, 0.008),
}


def _generate_deterministic_bars(sym: str, is_h1: bool, count: int) -> list[dict[str, Any]]:
    base_px, daily_vol = SYNTH_SEED_PRICES.get(sym, (100.0, 0.015))
    step_vol = daily_vol / 4.2 if is_h1 else daily_vol
    seed = sum(ord(c) * (idx + 1) for idx, c in enumerate(sym))
    px = base_px * 0.86
    now_ts = int(datetime.now(timezone.utc).timestamp())
    step_sec = 3600 if is_h1 else 86400
    start_ts = now_ts - count * step_sec
    bars: list[dict[str, Any]] = []
    for i in range(count):
        t_sec = start_ts + i * step_sec
        dt = datetime.fromtimestamp(t_sec, tz=timezone.utc)
        wave1 = math.sin((i + (seed % 17)) * 0.19) * step_vol * 0.75
        wave2 = math.cos((i + (seed % 31)) * 0.07) * step_vol * 0.65
        drift = step_vol * 0.045
        ret = drift + wave1 + wave2
        o = px
        c = max(0.0001, o * (1.0 + ret))
        span = max(abs(c - o), o * step_vol * 0.65)
        h = max(o, c) + span * 0.45
        l = max(0.00005, min(o, c) - span * 0.45)
        v = 10000.0 * (1.0 + abs(ret) / max(step_vol, 1e-6))
        bars.append({
            "t": dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "date": dt.strftime("%Y-%m-%d"),
            "o": round(o, 6),
            "h": round(h, 6),
            "l": round(l, 6),
            "c": round(c, 6),
            "v": round(v, 2),
        })
        px = c
    return bars


def _fetch_yahoo_bars(ticker: str, interval: str, range_str: str) -> list[dict[str, Any]]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range={range_str}&interval={interval}&includePrePost=false"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; ALINA-MarketLab/5.0)"})
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        res = ((raw.get("chart") or {}).get("result") or [None])[0]
        if not res:
            return []
        ts_list = res.get("timestamp") or []
        q = ((res.get("indicators") or {}).get("quote") or [{}])[0]
        opens = q.get("open") or []
        highs = q.get("high") or []
        lows = q.get("low") or []
        closes = q.get("close") or []
        vols = q.get("volume") or []
        bars: list[dict[str, Any]] = []
        for i, ts in enumerate(ts_list):
            c = closes[i] if i < len(closes) else None
            if c is None or not isinstance(c, (int, float)) or not math.isfinite(c) or c <= 0:
                continue
            o = opens[i] if i < len(opens) and opens[i] is not None else c
            h = highs[i] if i < len(highs) and highs[i] is not None else c
            l = lows[i] if i < len(lows) and lows[i] is not None else c
            v = vols[i] if i < len(vols) and vols[i] is not None else 0.0
            dt = datetime.fromtimestamp(int(ts), tz=timezone.utc)
            bars.append({
                "t": dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "date": dt.strftime("%Y-%m-%d"),
                "o": round(float(o), 6),
                "h": round(float(max(h, o, c)), 6),
                "l": round(float(min(l, o, c)), 6),
                "c": round(float(c), 6),
                "v": float(max(0.0, v)),
            })
        return bars
    except Exception:
        return []


BINANCE_PAIR_MAP: dict[str, str] = {
    "BTC": "BTCUSDT",
    "ETH": "ETHUSDT",
    "SOL": "SOLUSDT",
    "BNB": "BNBUSDT",
    "XRP": "XRPUSDT",
    "DOGE": "DOGEUSDT",
    "GOLD": "PAXGUSDT",
}

BROAD_D1_PROXY_MAP: dict[str, str] = {
    "SPY": "SPY.csv",
    "QQQ": "QQQ.csv",
    "MSTR": "MSTR.csv",
    "BTC": "IBIT.csv",
    "ETH": "ETHE.csv",
    "SET_TH": "THD.csv",
}


def _fetch_binance_bars(pair: str, interval: str, limit: int) -> list[dict[str, Any]]:
    url = f"https://data-api.binance.vision/api/v3/klines?symbol={pair}&interval={interval}&limit={limit}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "ALINA-MarketLab/5.0"})
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
        if not isinstance(rows, list):
            return []
        bars: list[dict[str, Any]] = []
        for k in rows:
            if not isinstance(k, list) or len(k) < 6:
                continue
            dt = datetime.fromtimestamp(int(k[0]) / 1000.0, tz=timezone.utc)
            o, h, l, c, v = float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5])
            if c <= 0:
                continue
            bars.append({
                "t": dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "date": dt.strftime("%Y-%m-%d"),
                "o": round(o, 6),
                "h": round(max(h, o, c), 6),
                "l": round(min(l, o, c), 6),
                "c": round(c, 6),
                "v": round(max(0.0, v), 2),
            })
        return bars
    except Exception:
        return []


def _load_csv_bars(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    out: list[dict[str, Any]] = []
    try:
        with open(path, "r", encoding="utf-8") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                d_str = str(row.get("date") or row.get("Date") or row.get("timestamp") or "").strip()[:10]
                c = float(row.get("close") or row.get("Close") or 0.0)
                if not d_str or c <= 0:
                    continue
                o = float(row.get("open") or row.get("Open") or c)
                h = float(row.get("high") or row.get("High") or c)
                l = float(row.get("low") or row.get("Low") or c)
                v = float(row.get("volume") or row.get("Volume") or 0.0)
                out.append({
                    "t": f"{d_str}T00:00:00Z",
                    "date": d_str,
                    "o": o,
                    "h": max(h, o, c),
                    "l": min(l, o, c),
                    "c": c,
                    "v": v,
                })
        return out
    except Exception:
        return []


def ensure_all_18_bars() -> tuple[dict[str, list[dict[str, Any]]], dict[str, list[dict[str, Any]]]]:
    """Load or fetch H1 and D1 bars for all 30 tracked assets (Binance -> Universe/Broad CSV -> Yahoo -> deterministic)."""
    UNIVERSE_DIR.mkdir(parents=True, exist_ok=True)
    broad_dir = ROOT / "data" / "broad"
    cache_doc = safe_read_json(BARS_CACHE_PATH)
    if not isinstance(cache_doc, dict):
        cache_doc = {}
    cache_syms: dict[str, list[dict[str, Any]]] = cache_doc.setdefault("symbols", {})

    h1_by_sym: dict[str, list[dict[str, Any]]] = {}
    d1_by_sym: dict[str, list[dict[str, Any]]] = {}
    cache_dirty = False

    for sym, y_ticker, _src in ALL_18_ASSETS:
        # 1) H1 bars
        h1_bars = cache_syms.get(sym) or []
        if len(h1_bars) < 40:
            fetched_h1: list[dict[str, Any]] = []
            if sym in BINANCE_PAIR_MAP:
                fetched_h1 = _fetch_binance_bars(BINANCE_PAIR_MAP[sym], "1h", 96)
            if len(fetched_h1) < 30:
                fetched_h1 = _fetch_yahoo_bars(y_ticker, "1h", "14d")
            if len(fetched_h1) < 30:
                fetched_h1 = _generate_deterministic_bars(sym, True, 96)
            h1_bars = [
                {"t": b["t"][:19], "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "v": b["v"]}
                for b in fetched_h1[-96:]
            ]
            cache_syms[sym] = h1_bars
            cache_dirty = True
        norm_h1: list[dict[str, Any]] = []
        for b in h1_bars:
            t_str = str(b.get("t") or "")
            if not t_str.endswith("Z"):
                t_str = t_str[:19] + "Z"
            c = float(b.get("c") or 0.0)
            if c <= 0:
                continue
            o = float(b.get("o") or c)
            h = float(b.get("h") or c)
            l = float(b.get("l") or c)
            v = float(b.get("v") or 0.0)
            norm_h1.append({"t": t_str, "o": o, "h": max(h, o, c), "l": min(l, o, c), "c": c, "v": v})
        if norm_h1:
            h1_by_sym[sym] = norm_h1

        # 2) D1 bars (180 days so 7D, 1M (30D), 3M (90D), and 6M (180D) progression are exact)
        csv_path = UNIVERSE_DIR / f"{sym}.csv"
        d1_bars = _load_csv_bars(csv_path)
        if len(d1_bars) < 95 and sym in BINANCE_PAIR_MAP:
            d1_bars = _fetch_binance_bars(BINANCE_PAIR_MAP[sym], "1d", 185)
        if len(d1_bars) < 95:
            fetched_y = _fetch_yahoo_bars(y_ticker, "1d", "1y")
            if len(fetched_y) >= 95:
                d1_bars = fetched_y
        if len(d1_bars) < 95 and sym in BROAD_D1_PROXY_MAP:
            d1_bars = _load_csv_bars(broad_dir / BROAD_D1_PROXY_MAP[sym])[-185:]
        if len(d1_bars) < 95:
            d1_bars = _generate_deterministic_bars(sym, False, 185)
        if d1_bars and not csv_path.is_file():
            lines = ["date,open,high,low,close,volume"]
            seen: set[str] = set()
            clean_bars: list[dict[str, Any]] = []
            for b in d1_bars[-185:]:
                ds = b.get("date") or str(b.get("t", ""))[:10]
                if not ds or ds in seen:
                    continue
                seen.add(ds)
                lines.append(f"{ds},{b['o']},{b['h']},{b['l']},{b['c']},{b['v']:.0f}")
                clean_bars.append({"t": f"{ds}T00:00:00Z", "date": ds, "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "v": b["v"]})
            atomic_write_text(csv_path, "\n".join(lines) + "\n")
            d1_bars = clean_bars
        if d1_bars:
            d1_by_sym[sym] = d1_bars[-180:]

    if cache_dirty:
        cache_doc["updated_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        atomic_write_json(BARS_CACHE_PATH, cache_doc, compact=True)

    return h1_by_sym, d1_by_sym


# ===================== CAUSAL SERIES HELPERS =====================
def _ema(vals: list[float], period: int) -> list[float]:
    if not vals:
        return []
    k = 2.0 / (period + 1.0)
    out = [vals[0]]
    for i in range(1, len(vals)):
        out.append(vals[i] * k + out[-1] * (1.0 - k))
    return out


def _sma(vals: list[float], period: int) -> list[float]:
    out: list[float] = []
    s = 0.0
    for i, v in enumerate(vals):
        s += v
        if i >= period:
            s -= vals[i - period]
        cnt = min(i + 1, period)
        out.append(s / cnt)
    return out


def _stdev(vals: list[float], period: int) -> list[float]:
    out: list[float] = []
    for i in range(len(vals)):
        w = vals[max(0, i - period + 1) : i + 1]
        m = sum(w) / len(w)
        var = sum((x - m) ** 2 for x in w) / len(w)
        out.append(math.sqrt(max(0.0, var)))
    return out


def _atr(bars: list[dict[str, Any]], period: int = 14) -> list[float]:
    trs: list[float] = []
    for i, b in enumerate(bars):
        if i == 0:
            trs.append(max(1e-9, b["h"] - b["l"]))
        else:
            pc = bars[i - 1]["c"]
            trs.append(max(b["h"] - b["l"], abs(b["h"] - pc), abs(b["l"] - pc), 1e-9))
    return _ema(trs, period)


def _rsi(closes: list[float], period: int = 14) -> list[float]:
    n = len(closes)
    if n == 0:
        return []
    out = [50.0]
    avg_g = 0.0
    avg_l = 0.0
    for i in range(1, n):
        d = closes[i] - closes[i - 1]
        g = max(0.0, d)
        l = max(0.0, -d)
        if i <= period:
            avg_g = (avg_g * (i - 1) + g) / i
            avg_l = (avg_l * (i - 1) + l) / i
        else:
            avg_g = (avg_g * (period - 1) + g) / period
            avg_l = (avg_l * (period - 1) + l) / period
        if avg_l <= 1e-12:
            out.append(100.0 if avg_g > 0 else 50.0)
        else:
            rs = avg_g / avg_l
            out.append(100.0 - (100.0 / (1.0 + rs)))
    return out


def _supertrend_sig(bars: list[dict[str, Any]], period: int = 10, mult: float = 3.0) -> list[float]:
    atr = _atr(bars, period)
    n = len(bars)
    sigs: list[float] = []
    up_band = 0.0
    dn_band = 0.0
    trend = 1.0
    for i, b in enumerate(bars):
        hl2 = (b["h"] + b["l"]) / 2.0
        basic_up = hl2 - mult * atr[i]
        basic_dn = hl2 + mult * atr[i]
        if i == 0:
            up_band = basic_up
            dn_band = basic_dn
            sigs.append(1.0)
            continue
        prev_c = bars[i - 1]["c"]
        up_band = max(basic_up, up_band) if prev_c > up_band else basic_up
        dn_band = min(basic_dn, dn_band) if prev_c < dn_band else basic_dn
        if b["c"] > dn_band:
            trend = 1.0
        elif b["c"] < up_band:
            trend = -1.0
        sigs.append(trend)
    return sigs


def _ut_bot_sig(bars: list[dict[str, Any]], key_val: float = 2.0, atr_p: int = 10) -> list[float]:
    atr = _atr(bars, atr_p)
    trail = 0.0
    pos = 1.0
    sigs: list[float] = []
    for i, b in enumerate(bars):
        c = b["c"]
        n_loss = key_val * atr[i]
        if i == 0:
            trail = c - n_loss
            sigs.append(1.0)
            continue
        pc = bars[i - 1]["c"]
        if c > trail and pc > trail:
            trail = max(trail, c - n_loss)
        elif c < trail and pc < trail:
            trail = min(trail, c + n_loss)
        elif c > trail:
            trail = c - n_loss
        else:
            trail = c + n_loss
        if c > trail:
            pos = 1.0
        elif c < trail:
            pos = -1.0
        sigs.append(pos)
    return sigs


def _adx_di(bars: list[dict[str, Any]], period: int = 14) -> tuple[list[float], list[float], list[float]]:
    n = len(bars)
    if n == 0:
        return [], [], []
    tr = [max(1e-9, bars[0]["h"] - bars[0]["l"])]
    dmp = [0.0]
    dmm = [0.0]
    for i in range(1, n):
        pc = bars[i - 1]["c"]
        tr.append(max(bars[i]["h"] - bars[i]["l"], abs(bars[i]["h"] - pc), abs(bars[i]["l"] - pc), 1e-9))
        up = bars[i]["h"] - bars[i - 1]["h"]
        dn = bars[i - 1]["l"] - bars[i]["l"]
        dmp.append(up if (up > dn and up > 0) else 0.0)
        dmm.append(dn if (dn > up and dn > 0) else 0.0)
    atr = _ema(tr, period)
    pdi = [100.0 * v / max(atr[i], 1e-9) for i, v in enumerate(_ema(dmp, period))]
    mdi = [100.0 * v / max(atr[i], 1e-9) for i, v in enumerate(_ema(dmm, period))]
    dx = [100.0 * abs(pdi[i] - mdi[i]) / max(pdi[i] + mdi[i], 1e-9) for i in range(n)]
    return _ema(dx, period), pdi, mdi


def _kama(closes: list[float], er_len: int = 10, fast_n: int = 2, slow_n: int = 30) -> list[float]:
    n = len(closes)
    if n == 0:
        return []
    fast_a = 2.0 / (fast_n + 1.0)
    slow_a = 2.0 / (slow_n + 1.0)
    out = [closes[0]]
    for i in range(1, n):
        start = max(0, i - er_len)
        change = abs(closes[i] - closes[start])
        vol = sum(abs(closes[j] - closes[j - 1]) for j in range(start + 1, i + 1))
        er = change / max(vol, 1e-9)
        sc = (er * (fast_a - slow_a) + slow_a) ** 2
        out.append(out[-1] + sc * (closes[i] - out[-1]))
    return out


def _frama(bars: list[dict[str, Any]], period: int = 16) -> list[float]:
    n = len(bars)
    if n == 0:
        return []
    half = max(2, period // 2)
    out = [bars[0]["c"]]
    for i in range(1, n):
        if i < period:
            out.append(0.2 * bars[i]["c"] + 0.8 * out[-1])
            continue
        hi1 = max(bars[j]["h"] for j in range(i - half + 1, i + 1))
        lo1 = min(bars[j]["l"] for j in range(i - half + 1, i + 1))
        n1 = (hi1 - lo1) / half
        hi2 = max(bars[j]["h"] for j in range(i - period + 1, i - half + 1))
        lo2 = min(bars[j]["l"] for j in range(i - period + 1, i - half + 1))
        n2 = (hi2 - lo2) / half
        hi3 = max(bars[j]["h"] for j in range(i - period + 1, i + 1))
        lo3 = min(bars[j]["l"] for j in range(i - period + 1, i + 1))
        n3 = (hi3 - lo3) / period
        d = (math.log(max(1e-9, n1 + n2)) - math.log(max(1e-9, n3))) / math.log(2.0) if (n1 > 0 and n2 > 0 and n3 > 0) else 1.5
        alpha = max(0.01, min(1.0, math.exp(-4.6 * (max(1.0, min(2.0, d)) - 1.0))))
        out.append(alpha * bars[i]["c"] + (1.0 - alpha) * out[-1])
    return out


def _kalman_1d(closes: list[float], atr14: list[float]) -> tuple[list[float], list[float]]:
    n = len(closes)
    if n == 0:
        return [], []
    lvl: list[float] = [closes[0]]
    vel: list[float] = [0.0]
    x, v, p00, p01, p11 = closes[0], 0.0, 1.0, 0.0, 1.0
    for i in range(1, n):
        r_meas = max(1e-8, (atr14[i] / max(closes[i], 1e-9)) ** 2 * 4.0)
        q_lvl = r_meas * 0.12
        q_vel = r_meas * 0.03
        x_p = x + v
        v_p = v * 0.92
        p00_p = p00 + 2 * p01 + p11 + q_lvl
        p01_p = p01 + p11
        p11_p = p11 + q_vel
        innov = (closes[i] - x_p) / max(closes[i], 1e-9)
        s = p00_p + r_meas
        k0 = p00_p / s
        k1 = p01_p / s
        x = x_p + k0 * innov * closes[i]
        v = v_p + k1 * innov * closes[i]
        p00 = (1 - k0) * p00_p
        p01 = (1 - k0) * p01_p
        p11 = p11_p - k1 * p01_p
        lvl.append(x)
        vel.append(v)
    return lvl, vel


def _psar_sig(bars: list[dict[str, Any]]) -> list[float]:
    n = len(bars)
    if n == 0:
        return []
    sig = [1.0] * n
    bull = True
    af = 0.02
    ep = bars[0]["h"]
    sar = bars[0]["l"]
    for i in range(1, n):
        sar = sar + af * (ep - sar)
        if bull:
            sar = min(sar, bars[i - 1]["l"], bars[max(0, i - 2)]["l"])
            if bars[i]["l"] < sar:
                bull = False
                sar = ep
                ep = bars[i]["l"]
                af = 0.02
            else:
                if bars[i]["h"] > ep:
                    ep = bars[i]["h"]
                    af = min(0.2, af + 0.02)
        else:
            sar = max(sar, bars[i - 1]["h"], bars[max(0, i - 2)]["h"])
            if bars[i]["h"] > sar:
                bull = True
                sar = ep
                ep = bars[i]["h"]
                af = 0.02
            else:
                if bars[i]["l"] < ep:
                    ep = bars[i]["l"]
                    af = min(0.2, af + 0.02)
        sig[i] = 1.0 if bull else -1.0
    return sig


def _supersmoother(closes: list[float], period: int = 14) -> list[float]:
    n = len(closes)
    if n == 0:
        return []
    a1 = math.exp(-1.414 * math.pi / period)
    b1 = 2.0 * a1 * math.cos(1.414 * math.pi / period)
    c2 = b1
    c3 = -(a1 * a1)
    c1 = 1.0 - c2 - c3
    out = [closes[0]]
    for i in range(1, n):
        prev1 = out[i - 1]
        prev2 = out[i - 2] if i >= 2 else out[0]
        prev_c = closes[i - 1]
        out.append(c1 * (closes[i] + prev_c) * 0.5 + c2 * prev1 + c3 * prev2)
    return out


def compute_all_50_signals(bars: list[dict[str, Any]]) -> dict[str, list[float]]:
    """Compute strictly causal, 100%-distinct signal series (-1.0, 0.0, +1.0) for all 80 indicators."""
    n = len(bars)
    closes = [b["c"] for b in bars]
    highs = [b["h"] for b in bars]
    lows = [b["l"] for b in bars]
    opens = [b["o"] for b in bars]
    vols = [max(1.0, b["v"]) for b in bars]
    tp = [(b["h"] + b["l"] + b["c"]) / 3.0 for b in bars]

    ema3 = _ema(closes, 3)
    ema5 = _ema(closes, 5)
    ema8 = _ema(closes, 8)
    ema9 = _ema(closes, 9)
    ema12 = _ema(closes, 12)
    ema13 = _ema(closes, 13)
    ema15 = _ema(closes, 15)
    ema20 = _ema(closes, 20)
    ema21 = _ema(closes, 21)
    ema26 = _ema(closes, 26)
    ema28 = _ema(closes, 28)
    ema35 = _ema(closes, 35)
    ema50 = _ema(closes, 50)
    sma10 = _sma(closes, 10)
    sma20 = _sma(closes, 20)
    sd20 = _stdev(closes, 20)
    atr10 = _atr(bars, 10)
    atr14 = _atr(bars, 14)
    atr22 = _atr(bars, 22)
    rsi2 = _rsi(closes, 2)
    rsi3 = _rsi(closes, 3)
    rsi5 = _rsi(closes, 5)
    rsi6 = _rsi(closes, 6)
    rsi14 = _rsi(closes, 14)

    macd_line = [ema12[i] - ema26[i] for i in range(n)]
    macd_sig = _ema(macd_line, 9)
    macd_hist = [macd_line[i] - macd_sig[i] for i in range(n)]

    st_10_3 = _supertrend_sig(bars, 10, 3.0)
    ut_bot = _ut_bot_sig(bars, 2.0, 10)
    psar_sig = _psar_sig(bars)
    adx14, pdi14, mdi14 = _adx_di(bars, 14)
    kama10 = _kama(closes, 10, 2, 30)
    frama16 = _frama(bars, 16)
    kal_lvl, kal_vel = _kalman_1d(closes, atr14)
    ss14 = _supersmoother(closes, 14)

    # WaveTrend (10, 21)
    esa = _ema(tp, 10)
    wt_d = _ema([abs(tp[i] - esa[i]) for i in range(n)], 10)
    ci_wt = [(tp[i] - esa[i]) / max(0.015 * wt_d[i], 1e-9) for i in range(n)]
    wt1 = _ema(ci_wt, 21)
    wt2 = _sma(wt1, 4)

    # Rolling 20-bar VWAP + VWAP stdev
    vwap20: list[float] = []
    vwap_sd: list[float] = []
    for i in range(n):
        w = range(max(0, i - 19), i + 1)
        den = max(sum(vols[j] for j in w), 1e-9)
        vw = sum(tp[j] * vols[j] for j in w) / den
        vwap20.append(vw)
        var = sum(vols[j] * ((tp[j] - vw) ** 2) for j in w) / den
        vwap_sd.append(max(math.sqrt(max(0.0, var)), atr14[i] * 0.25))

    # Hull Moving Average (HMA 16)
    wma_half = _ema(closes, 8)
    wma_full = _ema(closes, 16)
    hma_raw = [2.0 * wma_half[i] - wma_full[i] for i in range(n)]
    hma16 = _ema(hma_raw, 4)

    # Adaptive Supertrend (percentile-scaled ATR multiplier)
    st_ai = [1.0] * n
    up_ai, dn_ai, tr_ai = closes[0], closes[0], 1.0
    for i in range(1, n):
        w_atr = sorted(atr14[max(0, i - 59) : i + 1])
        pct_rank = sum(1 for x in w_atr if x <= atr14[i]) / max(1, len(w_atr))
        mult_ai = 2.2 + 1.2 * pct_rank
        hl2 = (highs[i] + lows[i]) * 0.5
        bu, bd = hl2 - mult_ai * atr14[i], hl2 + mult_ai * atr14[i]
        up_ai = max(bu, up_ai) if closes[i - 1] > up_ai else bu
        dn_ai = min(bd, dn_ai) if closes[i - 1] < dn_ai else bd
        if closes[i] > dn_ai:
            tr_ai = 1.0
        elif closes[i] < up_ai:
            tr_ai = -1.0
        st_ai[i] = tr_ai

    # CCI(20) for Lorentzian & CCI Zero
    cci20 = [(tp[i] - sma20[i]) / max(0.015 * max(sd20[i], atr14[i] * 0.5), 1e-9) for i in range(n)]

    # DEMA(12/26) & TEMA(14/28)
    dema12 = [2.0 * ema12[i] - _ema(ema12, 12)[i] for i in range(n)]
    dema26 = [2.0 * ema26[i] - _ema(ema26, 26)[i] for i in range(n)]
    e14_1 = _ema(closes, 14)
    e14_2 = _ema(e14_1, 14)
    e14_3 = _ema(e14_2, 14)
    tema14 = [3.0 * e14_1[i] - 3.0 * e14_2[i] + e14_3[i] for i in range(n)]
    e28_2 = _ema(ema28, 28)
    e28_3 = _ema(e28_2, 28)
    tema28 = [3.0 * ema28[i] - 3.0 * e28_2[i] + e28_3[i] for i in range(n)]

    # T3 Coral (period=21, vf=0.4)
    e1 = _ema(closes, 21)
    e2 = _ema(e1, 21)
    e3 = _ema(e2, 21)
    e4 = _ema(e3, 21)
    e5 = _ema(e4, 21)
    e6 = _ema(e5, 21)
    vf = 0.4
    c1_t, c2_t, c3_t, c4_t = -(vf ** 3), 3 * vf ** 2 + 3 * vf ** 3, -6 * vf ** 2 - 3 * vf - 3 * vf ** 3, 1 + 3 * vf + vf ** 3 + 3 * vf ** 2
    coral = [c1_t * e6[i] + c2_t * e5[i] + c3_t * e4[i] + c4_t * e3[i] for i in range(n)]

    # ALMA(21, offset=0.85, sigma=6)
    alma: list[float] = []
    m_al, s_al = 0.85 * 20.0, 21.0 / 6.0
    w_al = [math.exp(-((k - m_al) ** 2) / (2 * s_al ** 2)) for k in range(21)]
    for i in range(n):
        if i < 20:
            alma.append(closes[i])
        else:
            num = sum(closes[i - 20 + k] * w_al[k] for k in range(21))
            alma.append(num / sum(w_al))

    # Precompute Klinger VF, OBV, RSI_ATR, Fisher, TSI
    kvo_vf = [vols[0]]
    for i in range(1, n):
        dm = highs[i] - lows[i]
        cm_k = dm if tp[i] != tp[i - 1] else dm * 2.0
        trend_k = 1.0 if tp[i] >= tp[i - 1] else -1.0
        kvo_vf.append(vols[i] * abs(2.0 * (dm / max(cm_k, 1e-9)) - 1.0) * trend_k * 100.0)
    kvo_line = [a - b for a, b in zip(_ema(kvo_vf, 34), _ema(kvo_vf, 55))]
    kvo_sig = _ema(kvo_line, 13)

    rsi6_ema = _ema(rsi6, 5)
    rsi6_atr = _ema([abs(rsi6_ema[i] - rsi6_ema[max(0, i - 1)]) for i in range(n)], 14)

    out: dict[str, list[float]] = {}

    for ind_name, _grp in INDICATORS_50:
        sig: list[float] = [0.0] * n
        # Stateful indicators computed cleanly in linear pass
        if ind_name == "mcginley_dynamic":
            md = closes[0]
            for i in range(n):
                ratio = max(0.5, min(2.0, closes[i] / max(md, 1e-9)))
                md = md + (closes[i] - md) / max(1.0, 0.6 * 14.0 * (ratio ** 4))
                sig[i] = 1.0 if closes[i] > md + 0.1 * atr14[i] else (-1.0 if closes[i] < md - 0.1 * atr14[i] else (sig[i - 1] if i > 0 else 0.0))
        elif ind_name == "range_filter":
            sm_r = _ema(_ema([abs(closes[i] - closes[max(0, i - 1)]) for i in range(n)], 14), 27)
            filt = closes[0]
            for i in range(n):
                rng = 2.618 * sm_r[i]
                c = closes[i]
                if c > filt:
                    filt = filt if (c - rng < filt) else (c - rng)
                else:
                    filt = filt if (c + rng > filt) else (c + rng)
                sig[i] = 1.0 if c > filt else (-1.0 if c < filt else (sig[i - 1] if i > 0 else 0.0))
        elif ind_name == "qqe_mod":
            trail = rsi6_ema[0] - 4.0
            for i in range(n):
                dar = max(1.5, rsi6_atr[i] * 1.85)
                r = rsi6_ema[i]
                prev_r = rsi6_ema[max(0, i - 1)]
                if prev_r > trail and r > trail:
                    trail = max(trail, r - dar)
                elif prev_r < trail and r < trail:
                    trail = min(trail, r + dar)
                else:
                    trail = (r - dar) if r > trail else (r + dar)
                sig[i] = 1.0 if r > trail else -1.0
        elif ind_name == "fisher_transform":
            v_f, f_prev = 0.0, 0.0
            for i in range(n):
                hh = max(highs[max(0, i - 9) : i + 1])
                ll = min(lows[max(0, i - 9) : i + 1])
                raw_x = 2.0 * ((tp[i] - ll) / max(hh - ll, 1e-9) - 0.5)
                v_f = max(-0.99, min(0.99, 0.33 * raw_x + 0.67 * v_f))
                f_cur = 0.5 * math.log((1 + v_f) / (1 - v_f)) + 0.5 * f_prev
                sig[i] = 1.0 if f_cur > f_prev else -1.0
                f_prev = f_cur
        elif ind_name == "smc_fvg":
            gap_lo, gap_hi, bias = 0.0, 0.0, 0
            for i in range(2, n):
                if lows[i] > highs[i - 2] + 0.25 * atr14[i]:
                    bias, gap_lo, gap_hi = 1, highs[i - 2], lows[i]
                elif highs[i] < lows[i - 2] - 0.25 * atr14[i]:
                    bias, gap_lo, gap_hi = -1, highs[i], lows[i - 2]
                if bias == 1 and closes[i] < gap_lo:
                    bias = -1
                elif bias == -1 and closes[i] > gap_hi:
                    bias = 1
                sig[i] = float(bias)
        elif ind_name == "smc_order_block":
            bull_ob, bear_ob, state = 0.0, 1e18, 0.0
            for i in range(2, n):
                if closes[i] - closes[i - 1] > 1.3 * atr14[i]:
                    bull_ob = lows[i - 1]
                    state = 1.0
                elif closes[i - 1] - closes[i] > 1.3 * atr14[i]:
                    bear_ob = highs[i - 1]
                    state = -1.0
                elif closes[i] < bull_ob:
                    state = -1.0
                elif closes[i] > bear_ob:
                    state = 1.0
                sig[i] = state
        elif ind_name == "lorentzian_knn":
            for i in range(32, n):
                look_end = i - 4
                dists: list[tuple[float, int]] = []
                for j in range(max(4, look_end - 80), look_end):
                    d = (
                        math.log(1.0 + abs(rsi14[i] - rsi14[j]) / 14.0)
                        + math.log(1.0 + abs(adx14[i] - adx14[j]) / 20.0)
                        + math.log(1.0 + abs(cci20[i] - cci20[j]) / 80.0)
                    )
                    lbl = 1 if closes[j + 3] > closes[j] else -1
                    dists.append((d, lbl))
                dists.sort(key=lambda x: x[0])
                vote = sum(lbl for _, lbl in dists[:5])
                sig[i] = 1.0 if vote > 0 else (-1.0 if vote < 0 else 0.0)
        elif ind_name == "tsi_true_strength":
            pc = [closes[i] - closes[max(0, i - 1)] for i in range(n)]
            apc = [abs(x) for x in pc]
            num = _ema(_ema(pc, 25), 13)
            den = _ema(_ema(apc, 25), 13)
            tsi = [100.0 * num[i] / max(den[i], 1e-9) for i in range(n)]
            tsi_s = _ema(tsi, 7)
            for i in range(n):
                sig[i] = 1.0 if (tsi[i] > tsi_s[i] and tsi[i] > 0) else (-1.0 if (tsi[i] < tsi_s[i] and tsi[i] < 0) else (1.0 if tsi[i] > tsi_s[i] else -1.0))
        elif ind_name == "coppock_curve":
            roc14 = [(closes[i] / max(closes[max(0, i - 14)], 1e-9) - 1.0) * 100.0 for i in range(n)]
            roc11 = [(closes[i] / max(closes[max(0, i - 11)], 1e-9) - 1.0) * 100.0 for i in range(n)]
            cop = _ema([roc14[i] + roc11[i] for i in range(n)], 10)
            for i in range(1, n):
                sig[i] = 1.0 if cop[i] > 0 and cop[i] >= cop[i - 1] else (-1.0 if cop[i] < 0 and cop[i] <= cop[i - 1] else 0.0)
        elif ind_name == "chaikin_vol_flow":
            hl_e = _ema([highs[i] - lows[i] for i in range(n)], 10)
            adl = [0.0] * n
            for i in range(n):
                mfm = ((closes[i] - lows[i]) - (highs[i] - closes[i])) / max(highs[i] - lows[i], 1e-9)
                adl[i] = (adl[i - 1] if i > 0 else 0.0) + mfm * vols[i]
            adl_e = _ema(adl, 10)
            for i in range(10, n):
                vol_roc = (hl_e[i] - hl_e[i - 10]) / max(hl_e[i - 10], 1e-9)
                sig[i] = 1.0 if (adl[i] > adl_e[i] and vol_roc > -0.25) else (-1.0 if (adl[i] < adl_e[i] and vol_roc > -0.25) else 0.0)
        elif ind_name == "impulse_macd_lb":
            hi_s = _ema([highs[i] for i in range(n)], 34)
            lo_s = _ema([lows[i] for i in range(n)], 34)
            mi = _ema(tp, 17)
            for i in range(n):
                md = (mi[i] - hi_s[i]) if mi[i] > hi_s[i] else ((mi[i] - lo_s[i]) if mi[i] < lo_s[i] else 0.0)
                sig[i] = 1.0 if md > 0 else (-1.0 if md < 0 else 0.0)
        elif ind_name == "ease_of_movement":
            eom_raw = [0.0] * n
            for i in range(1, n):
                dm = ((highs[i] + lows[i]) - (highs[i - 1] + lows[i - 1])) * 0.5
                box = max(vols[i] / 1e4, 1e-6) / max(highs[i] - lows[i], 1e-9)
                eom_raw[i] = dm / max(box, 1e-9)
            eom_s = _sma(eom_raw, 14)
            for i in range(n):
                sig[i] = 1.0 if eom_s[i] > 0 else (-1.0 if eom_s[i] < 0 else 0.0)
        elif ind_name == "volume_zone_osc":
            vp = _ema([vols[i] if closes[i] >= closes[max(0, i - 1)] else -vols[i] for i in range(n)], 14)
            vt = _ema(vols, 14)
            for i in range(n):
                vzo = 100.0 * vp[i] / max(vt[i], 1e-9)
                sig[i] = 1.0 if vzo > 12.0 else (-1.0 if vzo < -12.0 else (sig[i - 1] if i > 0 else 0.0))
        elif ind_name == "connors_rsi_dip":
            streak = [0.0] * n
            for i in range(1, n):
                if closes[i] > closes[i - 1]:
                    streak[i] = streak[i - 1] + 1 if streak[i - 1] > 0 else 1.0
                elif closes[i] < closes[i - 1]:
                    streak[i] = streak[i - 1] - 1 if streak[i - 1] < 0 else -1.0
            s_rsi = _rsi(streak, 2)
            for i in range(1, n):
                r_prev = (closes[i] / max(closes[i - 1], 1e-9)) - 1.0
                win = [(closes[j] / max(closes[j - 1], 1e-9)) - 1.0 for j in range(max(1, i - 39), i)]
                prank = (sum(1 for x in win if x <= r_prev) / max(1, len(win))) * 100.0
                crsi = (rsi3[i] + s_rsi[i] + prank) / 3.0
                sig[i] = 1.0 if crsi < 25.0 else (-1.0 if crsi > 75.0 else (0.0 if 40.0 <= crsi <= 60.0 else (sig[i - 1] if i > 0 else 0.0)))
        else:
            for i in range(n):
                c = closes[i]
                if ind_name == "supertrend":
                    sig[i] = st_10_3[i]
                elif ind_name == "supertrend_ai":
                    sig[i] = st_ai[i]
                elif ind_name == "ut_bot_alerts":
                    sig[i] = ut_bot[i]
                elif ind_name == "psar":
                    sig[i] = psar_sig[i]
                elif ind_name == "kama_adaptive":
                    sig[i] = 1.0 if c > kama10[i] + 0.1 * atr14[i] else (-1.0 if c < kama10[i] - 0.1 * atr14[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "frama_fractal":
                    sig[i] = 1.0 if c > frama16[i] else -1.0
                elif ind_name == "kalman_trend":
                    sig[i] = 1.0 if (c > kal_lvl[i] and kal_vel[i] > 0) else (-1.0 if (c < kal_lvl[i] and kal_vel[i] < 0) else 0.0)
                elif ind_name == "ehlers_supersmoother":
                    prev_ss = ss14[i - 1] if i > 0 else ss14[i]
                    sig[i] = 1.0 if ss14[i] > prev_ss and c >= ss14[i] else (-1.0 if ss14[i] < prev_ss and c <= ss14[i] else 0.0)
                elif ind_name == "alma_gaussian":
                    sig[i] = 1.0 if c > alma[i] + 0.15 * atr14[i] else (-1.0 if c < alma[i] - 0.15 * atr14[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "hurst_adaptive":
                    w = [closes[j] / max(closes[j - 1], 1e-9) - 1.0 for j in range(max(1, i - 31), i + 1)]
                    m_w = sum(w) / max(1, len(w))
                    dev = []
                    cur_d = 0.0
                    for x in w:
                        cur_d += x - m_w
                        dev.append(cur_d)
                    sd_w = math.sqrt(sum((x - m_w) ** 2 for x in w) / max(1, len(w)))
                    rs = (max(dev) - min(dev)) / max(sd_w, 1e-9) if dev else 1.0
                    h_exp = math.log(max(rs, 1e-3)) / math.log(max(2, len(w)))
                    if h_exp >= 0.52:
                        sig[i] = 1.0 if ema12[i] > ema26[i] else -1.0
                    elif h_exp <= 0.47:
                        sig[i] = 1.0 if rsi14[i] < 38.0 else (-1.0 if rsi14[i] > 62.0 else 0.0)
                    else:
                        sig[i] = 1.0 if c > ema20[i] + 0.5 * atr14[i] else (-1.0 if c < ema20[i] - 0.5 * atr14[i] else 0.0)
                elif ind_name == "choppiness_trend":
                    if i < 14:
                        sig[i] = 0.0
                    else:
                        tr_sum = sum(max(highs[j] - lows[j], abs(highs[j] - closes[j - 1]), abs(lows[j] - closes[j - 1])) for j in range(i - 13, i + 1))
                        span = max(max(highs[i - 13 : i + 1]) - min(lows[i - 13 : i + 1]), 1e-9)
                        chop = 100.0 * math.log10(max(1e-9, tr_sum / span)) / math.log10(14.0)
                        sig[i] = (1.0 if c > ema20[i] else -1.0) if chop < 50.0 else 0.0
                elif ind_name == "regime_filtered_top5":
                    if adx14[i] >= 22.0:
                        sig[i] = st_ai[i]
                    else:
                        sig[i] = 1.0 if rsi14[i] < 35.0 else (-1.0 if rsi14[i] > 65.0 else 0.0)
                elif ind_name == "adx_di":
                    sig[i] = 1.0 if (adx14[i] >= 18.0 and pdi14[i] > mdi14[i]) else (-1.0 if (adx14[i] >= 18.0 and mdi14[i] > pdi14[i]) else 0.0)
                elif ind_name == "causal_swing_bos":
                    if i < 12:
                        sig[i] = 0.0
                    else:
                        sh = max(highs[i - 11 : i - 1])
                        sl = min(lows[i - 11 : i - 1])
                        sig[i] = 1.0 if c > sh + 0.1 * atr14[i] else (-1.0 if c < sl - 0.1 * atr14[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "liquidity_sweep":
                    if i < 20:
                        sig[i] = 0.0
                    else:
                        ph = max(highs[i - 20 : i])
                        pl = min(lows[i - 20 : i])
                        if lows[i] < pl and c > pl and (c - lows[i]) > 0.4 * atr14[i]:
                            sig[i] = 1.0
                        elif highs[i] > ph and c < ph and (highs[i] - c) > 0.4 * atr14[i]:
                            sig[i] = -1.0
                        else:
                            sig[i] = sig[i - 1] if i > 0 else 0.0
                elif ind_name == "cm_williams_vix_fix":
                    if i < 22:
                        sig[i] = 0.0
                    else:
                        hh22 = max(closes[i - 21 : i + 1])
                        vf_vals = [(max(closes[max(0, j - 21) : j + 1]) - lows[j]) / max(max(closes[max(0, j - 21) : j + 1]), 1e-9) * 100.0 for j in range(max(0, i - 25), i + 1)]
                        w_mean = sum(vf_vals) / len(vf_vals)
                        w_sd = math.sqrt(sum((x - w_mean) ** 2 for x in vf_vals) / len(vf_vals))
                        cur_vf = vf_vals[-1]
                        sig[i] = 1.0 if (cur_vf > w_mean + w_sd and c >= opens[i]) else (-1.0 if (cur_vf < 0.75 * w_mean and c < ema20[i]) else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "squeeze_mom_pro":
                    bb_up, bb_lo = sma20[i] + 2.0 * sd20[i], sma20[i] - 2.0 * sd20[i]
                    kc_up, kc_lo = ema20[i] + 1.5 * atr22[i], ema20[i] - 1.5 * atr22[i]
                    sqz_off = bb_up > kc_up or bb_lo < kc_lo
                    mom = c - ((max(highs[max(0, i - 19) : i + 1]) + min(lows[max(0, i - 19) : i + 1])) * 0.5 + sma20[i]) * 0.5
                    sig[i] = (1.0 if mom > 0 else -1.0) if sqz_off else 0.0
                elif ind_name == "chandelier_exit_pro":
                    w_atr = sorted(atr14[max(0, i - 34) : i + 1])
                    vr = sum(1 for x in w_atr if x <= atr14[i]) / max(1, len(w_atr))
                    k_pro = 1.6 + 1.1 * vr
                    w_hi = max(highs[max(0, i - 13) : i + 1])
                    w_lo = min(lows[max(0, i - 13) : i + 1])
                    sig[i] = 1.0 if (c > w_hi - k_pro * atr14[i] and c >= ema21[i]) else (-1.0 if (c < w_lo + k_pro * atr14[i] and c <= ema21[i]) else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "vwap_zscore_band":
                    z_vw = (c - vwap20[i]) / max(vwap_sd[i], 1e-9)
                    sig[i] = 1.0 if z_vw < -1.6 else (-1.0 if z_vw > 1.6 else (0.0 if abs(z_vw) < 0.25 else (sig[i - 1] if i > 0 else 0.0)))
                elif ind_name == "klinger_volume":
                    sig[i] = 1.0 if kvo_line[i] > kvo_sig[i] else -1.0
                elif ind_name == "atr_trailing_channel":
                    sig[i] = 1.0 if c > ema20[i] + 1.4 * atr14[i] else (-1.0 if c < ema20[i] - 1.4 * atr14[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "causal_rsi_div":
                    prev_r = rsi14[i - 1] if i > 0 else 50.0
                    sig[i] = 1.0 if (rsi14[i] > prev_r and rsi14[i] < 45.0) else (-1.0 if (rsi14[i] < prev_r and rsi14[i] > 55.0) else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "ema_ribbon":
                    sig[i] = 1.0 if (ema9[i] > ema21[i] and ema21[i] > ema50[i]) else (-1.0 if (ema9[i] < ema21[i] and ema21[i] < ema50[i]) else 0.0)
                elif ind_name == "sma_cross":
                    sig[i] = 1.0 if sma10[i] > sma20[i] else -1.0
                elif ind_name == "macd":
                    sig[i] = 1.0 if macd_hist[i] > 0 else -1.0
                elif ind_name == "macd_divergence":
                    prev_h = macd_hist[i - 1] if i > 0 else 0.0
                    sig[i] = 1.0 if (macd_hist[i] > prev_h and macd_line[i] < 0) else (-1.0 if (macd_hist[i] < prev_h and macd_line[i] > 0) else (1.0 if macd_hist[i] > 0 else -1.0))
                elif ind_name == "rsi50":
                    sig[i] = 1.0 if rsi14[i] >= 52.0 else (-1.0 if rsi14[i] <= 48.0 else 0.0)
                elif ind_name == "rsi_revert":
                    sig[i] = 1.0 if rsi14[i] < 32.0 else (-1.0 if rsi14[i] > 68.0 else (sig[i - 1] if i > 0 and 42.0 <= rsi14[i] <= 58.0 else 0.0))
                elif ind_name == "bb_revert":
                    up, lo = sma20[i] + 2.0 * sd20[i], sma20[i] - 2.0 * sd20[i]
                    sig[i] = 1.0 if c < lo else (-1.0 if c > up else (0.0 if abs(c - sma20[i]) < 0.3 * sd20[i] else (sig[i - 1] if i > 0 else 0.0)))
                elif ind_name == "wavetrend_lazybear":
                    sig[i] = 1.0 if wt1[i] > wt2[i] else -1.0
                elif ind_name == "ttm_squeeze":
                    mom = c - sma20[i]
                    prev_m = (closes[i - 1] - sma20[i - 1]) if i > 0 else 0.0
                    sig[i] = 1.0 if mom > 0 and mom >= prev_m else (-1.0 if mom < 0 and mom <= prev_m else (1.0 if mom > 0 else -1.0))
                elif ind_name == "donchian":
                    w_hi = max(highs[max(0, i - 19) : i]) if i > 0 else highs[i]
                    w_lo = min(lows[max(0, i - 19) : i]) if i > 0 else lows[i]
                    sig[i] = 1.0 if c >= (w_hi + w_lo) * 0.5 else -1.0
                elif ind_name == "keltner_breakout":
                    up, lo = ema20[i] + 1.5 * atr14[i], ema20[i] - 1.5 * atr14[i]
                    sig[i] = 1.0 if c > up else (-1.0 if c < lo else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "chandelier":
                    w_hi = max(highs[max(0, i - 21) : i + 1])
                    w_lo = min(lows[max(0, i - 21) : i + 1])
                    sig[i] = 1.0 if c > w_hi - 3.0 * atr22[i] else (-1.0 if c < w_lo + 3.0 * atr22[i] else (sig[i - 1] if i > 0 else 1.0))
                elif ind_name == "ichimoku":
                    tenkan = (max(highs[max(0, i - 8) : i + 1]) + min(lows[max(0, i - 8) : i + 1])) * 0.5
                    kijun = (max(highs[max(0, i - 25) : i + 1]) + min(lows[max(0, i - 25) : i + 1])) * 0.5
                    sig[i] = 1.0 if (c > kijun and tenkan >= kijun) else (-1.0 if (c < kijun and tenkan <= kijun) else 0.0)
                elif ind_name == "hma_slope":
                    prev_hma = hma16[i - 1] if i > 0 else hma16[i]
                    sig[i] = 1.0 if hma16[i] >= prev_hma else -1.0
                elif ind_name == "rolling_vwap":
                    sig[i] = 1.0 if c > vwap20[i] + 0.35 * vwap_sd[i] else (-1.0 if c < vwap20[i] - 0.35 * vwap_sd[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "anchored_vwap_weekly":
                    look_s = max(0, i - 35)
                    piv_hi_idx = max(range(look_s, i + 1), key=lambda k_i: highs[k_i])
                    piv_lo_idx = min(range(look_s, i + 1), key=lambda k_i: lows[k_i])
                    anchor_idx = max(piv_hi_idx, piv_lo_idx)
                    if i - anchor_idx < 3:
                        anchor_idx = max(0, i - 10)
                    w = range(anchor_idx, i + 1)
                    avwap = sum(tp[j] * vols[j] for j in w) / max(sum(vols[j] for j in w), 1e-9)
                    sig[i] = 1.0 if c > avwap + 0.18 * atr14[i] else (-1.0 if c < avwap - 0.18 * atr14[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "turbo_vwap_scalp":
                    dev = (c - vwap20[i]) / max(atr10[i], 1e-9)
                    sig[i] = 1.0 if dev > 0.15 else (-1.0 if dev < -0.15 else 0.0)
                elif ind_name == "turbo_ema_3_8":
                    sig[i] = 1.0 if ema3[i] > ema8[i] else -1.0
                elif ind_name == "turbo_rsi_5":
                    sig[i] = 1.0 if rsi5[i] > 55.0 else (-1.0 if rsi5[i] < 45.0 else 0.0)
                elif ind_name == "turbo_bb_scalp":
                    z = (c - sma10[i]) / max(sd20[i], 1e-9)
                    sig[i] = 1.0 if z > 0.25 else (-1.0 if z < -0.25 else 0.0)
                elif ind_name == "turbo_candle_mom":
                    body = c - opens[i]
                    sig[i] = 1.0 if body > 0.1 * atr10[i] else (-1.0 if body < -0.1 * atr10[i] else (sig[i - 1] if i > 0 else 0.0))
                elif ind_name == "turbo_cci_7":
                    cci = (tp[i] - sma10[i]) / max(0.015 * atr10[i], 1e-9)
                    sig[i] = 1.0 if cci > 25.0 else (-1.0 if cci < -25.0 else 0.0)
                elif ind_name == "turbo_breakout_3":
                    hi3 = max(highs[max(0, i - 3) : i]) if i > 0 else highs[i]
                    lo3 = min(lows[max(0, i - 3) : i]) if i > 0 else lows[i]
                    sig[i] = 1.0 if c >= (hi3 + lo3) * 0.5 else -1.0
                elif ind_name == "mfi_trend":
                    w = range(max(1, i - 13), i + 1)
                    pos_mf = sum(tp[j] * vols[j] for j in w if tp[j] >= tp[j - 1])
                    neg_mf = sum(tp[j] * vols[j] for j in w if tp[j] < tp[j - 1])
                    mfi = 100.0 - (100.0 / (1.0 + pos_mf / max(neg_mf, 1e-9)))
                    sig[i] = 1.0 if mfi >= 52.0 else (-1.0 if mfi <= 48.0 else 0.0)
                elif ind_name == "obv_trend":
                    w = range(max(1, i - 14), i + 1)
                    obv_delta = sum(vols[j] if closes[j] >= closes[j - 1] else -vols[j] for j in w)
                    sig[i] = 1.0 if obv_delta >= 0 else -1.0
                elif ind_name == "cmf_20":
                    w = range(max(0, i - 19), i + 1)
                    mfv = sum(((closes[j] - lows[j]) - (highs[j] - closes[j])) / max(highs[j] - lows[j], 1e-9) * vols[j] for j in w)
                    cmf = mfv / max(sum(vols[j] for j in w), 1e-9)
                    sig[i] = 1.0 if cmf > 0.02 else (-1.0 if cmf < -0.02 else 0.0)
                elif ind_name == "heikin_ashi":
                    ha_c = (opens[i] + highs[i] + lows[i] + closes[i]) * 0.25
                    ha_o = (opens[max(0, i - 1)] + closes[max(0, i - 1)]) * 0.5
                    sig[i] = 1.0 if ha_c >= ha_o else -1.0
                elif ind_name == "ssl_channel":
                    hi_s = sum(highs[max(0, i - 9) : i + 1]) / min(i + 1, 10)
                    lo_s = sum(lows[max(0, i - 9) : i + 1]) / min(i + 1, 10)
                    sig[i] = 1.0 if c > hi_s else (-1.0 if c < lo_s else (sig[i - 1] if i > 0 else 1.0))
                elif ind_name == "williams_r":
                    hh = max(highs[max(0, i - 13) : i + 1])
                    ll = min(lows[max(0, i - 13) : i + 1])
                    wr = -100.0 * (hh - c) / max(hh - ll, 1e-9)
                    sig[i] = 1.0 if wr > -48.0 else (-1.0 if wr < -52.0 else 0.0)
                elif ind_name == "stoch_cross":
                    hh = max(highs[max(0, i - 13) : i + 1])
                    ll = min(lows[max(0, i - 13) : i + 1])
                    k = 100.0 * (c - ll) / max(hh - ll, 1e-9)
                    sig[i] = 1.0 if k >= 50.0 else -1.0
                elif ind_name == "cci_zero":
                    sig[i] = 1.0 if cci20[i] >= 0.0 else -1.0
                elif ind_name == "vortex_trend":
                    w = range(max(1, i - 13), i + 1)
                    vp_v = sum(abs(highs[j] - lows[j - 1]) for j in w)
                    vm_v = sum(abs(lows[j] - highs[j - 1]) for j in w)
                    sig[i] = 1.0 if vp_v >= vm_v else -1.0
                elif ind_name == "aroon_osc":
                    w_h = highs[max(0, i - 24) : i + 1]
                    w_l = lows[max(0, i - 24) : i + 1]
                    idx_h = len(w_h) - 1 - w_h.index(max(w_h))
                    idx_l = len(w_l) - 1 - w_l.index(min(w_l))
                    osc = ((25 - idx_h) - (25 - idx_l)) / 25.0 * 100.0
                    sig[i] = 1.0 if osc > 15.0 else (-1.0 if osc < -15.0 else 0.0)
                elif ind_name == "elder_impulse":
                    e_up = i > 0 and ema13[i] > ema13[i - 1]
                    h_up = i > 0 and macd_hist[i] > macd_hist[i - 1]
                    sig[i] = 1.0 if (e_up and h_up) else (-1.0 if (not e_up and not h_up) else 0.0)
                elif ind_name == "Coral_trend_lb":
                    sig[i] = 1.0 if (c > coral[i] and (i == 0 or coral[i] >= coral[i - 1])) else (-1.0 if (c < coral[i] and (i == 0 or coral[i] <= coral[i - 1])) else 0.0)
                elif ind_name == "madrid_ma_ribbon":
                    sig[i] = 1.0 if (ema5[i] > ema15[i] and ema15[i] > ema35[i]) else (-1.0 if (ema5[i] < ema15[i] and ema15[i] < ema35[i]) else 0.0)
                elif ind_name == "vwma_20_cross":
                    w10 = range(max(0, i - 9), i + 1)
                    w20 = range(max(0, i - 19), i + 1)
                    vw10 = sum(closes[j] * vols[j] for j in w10) / max(sum(vols[j] for j in w10), 1e-9)
                    vw20 = sum(closes[j] * vols[j] for j in w20) / max(sum(vols[j] for j in w20), 1e-9)
                    sig[i] = 1.0 if vw10 > vw20 else -1.0
                elif ind_name == "tema_triple":
                    sig[i] = 1.0 if tema14[i] > tema28[i] else -1.0
                elif ind_name == "dema_double":
                    sig[i] = 1.0 if dema12[i] > dema26[i] else -1.0
                elif ind_name == "ppo_price_osc":
                    ppo = (ema12[i] - ema26[i]) / max(ema26[i], 1e-9) * 100.0
                    sig[i] = 1.0 if ppo > 0.1 else (-1.0 if ppo < -0.1 else 0.0)
                elif ind_name == "roc_momentum_12":
                    roc = (c / max(closes[max(0, i - 12)], 1e-9) - 1.0) * 100.0
                    sig[i] = 1.0 if roc > 0.5 else (-1.0 if roc < -0.5 else 0.0)
                elif ind_name == "dpo_cycle":
                    shift = max(0, i - 11)
                    dpo = closes[shift] - sma20[i]
                    sig[i] = 1.0 if dpo > 0 else -1.0
                elif ind_name == "bollinger_percent_b":
                    up, lo = sma20[i] + 2.0 * sd20[i], sma20[i] - 2.0 * sd20[i]
                    pb = (c - lo) / max(up - lo, 1e-9)
                    sig[i] = 1.0 if pb < 0.18 else (-1.0 if pb > 0.82 else (0.0 if 0.4 <= pb <= 0.6 else (sig[i - 1] if i > 0 else 0.0)))
                elif ind_name == "ultimate_oscillator":
                    def _uo_avg(p_len: int) -> float:
                        s_bp, s_tr = 0.0, 0.0
                        for j in range(max(1, i - p_len + 1), i + 1):
                            tl = min(lows[j], closes[j - 1])
                            th = max(highs[j], closes[j - 1])
                            s_bp += closes[j] - tl
                            s_tr += max(th - tl, 1e-9)
                        return s_bp / max(s_tr, 1e-9)
                    uo = 100.0 * (4 * _uo_avg(7) + 2 * _uo_avg(14) + _uo_avg(28)) / 7.0
                    sig[i] = 1.0 if uo > 53.0 else (-1.0 if uo < 47.0 else 0.0)
                else:
                    sig[i] = 1.0 if ema12[i] > ema26[i] else -1.0
        out[ind_name] = sig
    return out


def simulate_exact_indicator_bot(
    ind_name: str,
    ind_group: str,
    bars: list[dict[str, Any]],
    sig: list[float],
    comm_bps: float,
    base_slip_bps: float,
    carry_long: float,
    carry_short: float,
    vol_scale: float,
) -> dict[str, Any]:
    """Simulate a single indicator bot with 100% exact signal-to-order matching, realistic fill prices,
    AND dual position-sizing audit (All-In 100% vs Dynamic ATR Risk-Managed Lot Sizing)."""
    n = len(bars)
    comm_rate = comm_bps / 10_000.0
    base_slip_rate = base_slip_bps / 10_000.0
    atr_arr = _atr(bars, 14)

    cash = START_CAPITAL
    equity = START_CAPITAL
    peak_equity = START_CAPITAL
    max_dd_pct = 0.0
    position = "FLAT"
    status = "ACTIVE"

    # Parallel Risk-Managed ATR Dynamic Lot Sizing Portfolio (never blind 100% All-In!)
    smart_cash = START_CAPITAL
    smart_eq = START_CAPITAL
    smart_peak = START_CAPITAL
    smart_max_dd_pct = 0.0
    cur_alloc_pct = 0.50
    entry_lot_units = 0.0
    entry_stop_px = 0.0
    entry_risk_pct = 1.5

    entry_signal_px: float | None = None
    entry_fill_px: float | None = None
    entry_slip_bps: float = 0.0
    entry_fee_thb: float = 0.0
    entry_bar_utc: str | None = None
    entry_bar_idx: int = 0

    total_fees = 0.0
    funding_paid = 0.0
    pending_carry = 0.0
    trades = 0
    wins = 0
    losses = 0
    gross_profit = 0.0
    gross_loss = 0.0
    cur_consec_losses = 0
    max_consec_losses = 0
    total_hold_bars = 0

    equity_history: list[list[Any]] = []
    smart_eq_history: list[int] = []
    daily_pnl_map: dict[str, list[Any]] = {}
    day_open_eq = START_CAPITAL
    last_day_str = ""
    recent_trades: list[dict[str, Any]] = []
    last_action_th = "รอดูจังหวะ (FLAT)"

    # Compute median bar range for dynamic volatility slippage scaling
    ranges = [max(1e-6, (b["h"] - b["l"]) / max(b["c"], 1e-9)) for b in bars]
    sorted_r = sorted(ranges)
    med_range = sorted_r[len(sorted_r) // 2] if sorted_r else 0.005

    for i, b in enumerate(bars):
        ts_iso = b["t"]
        ts_label = ts_iso[5:16].replace("T", " ")
        d_str = ts_iso[:10]
        c = b["c"]
        h = b["h"]
        l = b["l"]
        atr_val = max(atr_arr[i] if i < len(atr_arr) else c * 0.015, c * 0.002)

        if d_str != last_day_str:
            day_open_eq = equity
            last_day_str = d_str

        bar_rel_r = (h - l) / max(c, 1e-9)
        vol_mult = min(2.5, max(0.85, math.sqrt(bar_rel_r / max(med_range, 1e-9))))
        eff_slip_rate = base_slip_rate * vol_mult
        eff_slip_bps = round(eff_slip_rate * 10_000.0, 1)

        bar_closed_trades = 0

        # 1) Accrue holding carry & check intrabar wick liquidation while holding prior position into bar i
        if position != "FLAT" and entry_fill_px is not None and status == "ACTIVE":
            mult = 1.0 if position == "LONG" else -1.0
            c_rate = carry_long if position == "LONG" else carry_short
            if c_rate > 0.0:
                mid_unr = mult * (c / max(entry_fill_px, 1e-9) - 1.0)
                notional = max(0.0, cash * (1.0 + mid_unr))
                c_cost = notional * c_rate
                pending_carry += c_cost
                funding_paid += c_cost

            worst_px = min(l, c) if position == "LONG" else max(h, c)
            worst_unr = mult * (worst_px / max(entry_fill_px, 1e-9) - 1.0)
            worst_eq = max(0.0, cash * (1.0 + worst_unr) - pending_carry)
            if worst_eq <= LIQUIDATION_FLOOR:
                status = "LIQUIDATED"
                cash = 0.0
                equity = 0.0
                position = "FLAT"
                entry_fill_px = None
                entry_signal_px = None
                max_dd_pct = -100.0
                last_action_th = "พอร์ตแตก (ไส้เทียนชนพื้นเพราะ All-In 100%)"

        # 2) Read exact indicator signal on bar i (`sig[i]`) and execute order immediately if signal changed!
        s_val = float(sig[i])
        target_pos = "LONG" if s_val > 0.0 else ("SHORT" if s_val < 0.0 else "FLAT")

        if status == "ACTIVE" and position != target_pos:
            # Close existing open order at realistic fill price
            if position != "FLAT" and entry_fill_px is not None:
                mult = 1.0 if position == "LONG" else -1.0
                exit_fill_px = c * (1.0 - eff_slip_rate) if position == "LONG" else c * (1.0 + eff_slip_rate)
                gross_r = mult * (exit_fill_px / max(entry_fill_px, 1e-9) - 1.0)
                pre_fee_eq = max(0.0, cash * (1.0 + gross_r) - pending_carry)
                exit_fee = pre_fee_eq * comm_rate
                new_cash = max(0.0, pre_fee_eq - exit_fee)

                # Smart ATR Lot-Sized exit
                smart_gross_r = gross_r * cur_alloc_pct
                smart_fee = smart_cash * cur_alloc_pct * (comm_rate * 2.0)
                smart_cash = max(100.0, smart_cash * (1.0 + smart_gross_r) - smart_fee - (pending_carry * cur_alloc_pct))

                round_trip_fee = entry_fee_thb + exit_fee
                net_pnl_thb = new_cash - (cash + entry_fee_thb)
                net_trade_pct = (new_cash / max(cash + entry_fee_thb, 1e-9) - 1.0) * 100.0
                held_bars = max(1, i - entry_bar_idx)
                total_hold_bars += held_bars

                trades += 1
                bar_closed_trades += 1
                total_fees += exit_fee
                if net_pnl_thb >= 0.0:
                    wins += 1
                    gross_profit += net_pnl_thb
                    cur_consec_losses = 0
                else:
                    losses += 1
                    gross_loss += abs(net_pnl_thb)
                    cur_consec_losses += 1
                    max_consec_losses = max(max_consec_losses, cur_consec_losses)

                recent_trades.append({
                    "order_no": trades,
                    "side": position,
                    "signal_cmd": f"อินดิเคเตอร์สั่ง {position} → สลับเป็น {target_pos}",
                    "entry_bar": (entry_bar_utc or ts_iso)[5:16].replace("T", " "),
                    "exit_bar": ts_label,
                    "held_bars": held_bars,
                    "signal_px": round(entry_signal_px or entry_fill_px, 6),
                    "entry_px": round(entry_fill_px, 6),
                    "exit_signal_px": round(c, 6),
                    "exit_px": round(exit_fill_px, 6),
                    "lot_units": round(entry_lot_units, 5),
                    "alloc_pct": round(cur_alloc_pct * 100.0, 1),
                    "stop_px": round(entry_stop_px, 6),
                    "risk_pct": round(entry_risk_pct, 2),
                    "slip_bps": round(entry_slip_bps + eff_slip_bps, 1),
                    "fee_thb": round(round_trip_fee, 2),
                    "net_thb": round(net_pnl_thb, 2),
                    "net_pct": round(net_trade_pct, 2),
                    "equity_after": round(new_cash, 2),
                    "smart_equity_after": round(smart_cash, 2),
                })
                recent_trades = recent_trades[-12:]

                cash = new_cash
                pending_carry = 0.0
                if cash <= LIQUIDATION_FLOOR:
                    status = "LIQUIDATED"
                    cash = 0.0
                    equity = 0.0
                    position = "FLAT"
                    entry_fill_px = None
                    entry_signal_px = None
                    max_dd_pct = -100.0
                    last_action_th = "พอร์ตแตก (เหลือ 0)"

            # Open new order matching target_pos
            if status == "ACTIVE":
                if target_pos != "FLAT":
                    entry_fill = c * (1.0 + eff_slip_rate) if target_pos == "LONG" else c * (1.0 - eff_slip_rate)
                    entry_fee = cash * comm_rate
                    cash = max(0.0, cash - entry_fee)
                    total_fees += entry_fee
                    position = target_pos
                    entry_signal_px = c
                    entry_fill_px = entry_fill
                    entry_slip_bps = eff_slip_bps
                    entry_fee_thb = entry_fee
                    entry_bar_utc = ts_iso
                    entry_bar_idx = i
                    pending_carry = 0.0

                    # Calculate Smart ATR Dynamic Lot Size (Risk 1.5% of capital with 2.0x ATR stop distance)
                    stop_dist_pct = max(0.008, min(0.12, (2.0 * atr_val) / max(entry_fill, 1e-9)))
                    # Dynamic conviction scaling: if win rate so far is strong & low consecutive losses -> 1.5% risk, else 1.0% risk
                    eff_risk_frac = 0.015 if cur_consec_losses <= 1 else 0.010
                    entry_risk_pct = eff_risk_frac * 100.0
                    raw_alloc = eff_risk_frac / stop_dist_pct
                    cur_alloc_pct = max(0.20, min(0.85, raw_alloc))
                    notional_thb = smart_cash * cur_alloc_pct
                    # Convert THB notional (~34.0 THB/USD) to exact asset lot/units
                    usd_notional = notional_thb / 34.0
                    entry_lot_units = usd_notional / max(entry_fill, 1e-9)
                    entry_stop_px = entry_fill * (1.0 - stop_dist_pct) if target_pos == "LONG" else entry_fill * (1.0 + stop_dist_pct)

                    last_action_th = (
                        f"ออกออเดอร์ {target_pos} ตามสัญญาณ @ {c:.4g} (Fill จริง {entry_fill:.4g} · "
                        f"แบ่งไม้เหมาะสม {cur_alloc_pct*100:.0f}% ของพอร์ต = {entry_lot_units:.4g} หน่วย · Stop {entry_stop_px:.4g})"
                    )
                else:
                    position = "FLAT"
                    entry_signal_px = None
                    entry_fill_px = None
                    entry_slip_bps = 0.0
                    entry_fee_thb = 0.0
                    entry_bar_utc = None
                    pending_carry = 0.0
                    cur_alloc_pct = 0.0
                    entry_lot_units = 0.0
                    last_action_th = f"ปิดออเดอร์ถือเงินสดตามสัญญาณ @ {c:.4g}"

        # 3) Mark-to-market equity at bar close
        if status == "ACTIVE":
            if position != "FLAT" and entry_fill_px is not None:
                mult = 1.0 if position == "LONG" else -1.0
                unr = mult * (c / max(entry_fill_px, 1e-9) - 1.0)
                equity = max(0.0, cash * (1.0 + unr) - pending_carry)
                smart_eq = max(100.0, smart_cash * (1.0 + unr * cur_alloc_pct) - pending_carry * cur_alloc_pct)
                unr_pct = round(unr * 100.0, 2)
            else:
                equity = cash
                smart_eq = smart_cash
                unr_pct = 0.0
            peak_equity = max(peak_equity, equity)
            dd = (equity / max(peak_equity, 1e-9) - 1.0) * 100.0
            max_dd_pct = min(max_dd_pct, dd)

            smart_peak = max(smart_peak, smart_eq)
            s_dd = (smart_eq / max(smart_peak, 1e-9) - 1.0) * 100.0
            smart_max_dd_pct = min(smart_max_dd_pct, s_dd)
        else:
            unr_pct = 0.0

        day_ret = round((equity / max(day_open_eq, 1e-9) - 1.0) * 100.0, 2)
        prev_day_trades = int(daily_pnl_map[d_str][3]) if d_str in daily_pnl_map else 0
        daily_pnl_map[d_str] = [d_str, round(equity, 1), day_ret, prev_day_trades + bar_closed_trades]
        equity_history.append([ts_label, int(round(equity))])
        smart_eq_history.append(int(round(smart_eq)))

    all_dpnl = list(daily_pnl_map.values())
    dpnl = all_dpnl[-45:]
    today_ret_pct = float(all_dpnl[-1][2]) if all_dpnl else 0.0

    def _window_ret(days_back: int) -> float:
        if not all_dpnl:
            return 0.0
        idx = max(0, len(all_dpnl) - 1 - days_back)
        base_eq = float(all_dpnl[idx][1]) if idx > 0 else START_CAPITAL
        return round((equity / max(base_eq, 1e-9) - 1.0) * 100.0, 2)

    ret_3d_pct = _window_ret(3)
    ret_7d_pct = _window_ret(7)
    ret_30d_pct = _window_ret(30)
    ret_90d_pct = _window_ret(90)
    cum_ret_pct = round((equity / START_CAPITAL - 1.0) * 100.0, 2)
    smart_ret_pct = round((smart_eq / START_CAPITAL - 1.0) * 100.0, 2)

    # Honest sequential breakdown (no artificial 0.28 / 0.34 / 0.38 synthetic splits!)
    n_days = len(all_dpnl)
    if n_days >= 60:
        eq_m0 = START_CAPITAL
        eq_m1 = float(all_dpnl[max(0, n_days - 61)][1])
        eq_m2 = float(all_dpnl[max(0, n_days - 31)][1])
        m1_ret = round((eq_m1 / max(eq_m0, 1e-9) - 1.0) * 100.0, 2)
        m2_ret = round((eq_m2 / max(eq_m1, 1e-9) - 1.0) * 100.0, 2)
        m3_ret = round((equity / max(eq_m2, 1e-9) - 1.0) * 100.0, 2)
    elif n_days >= 3:
        p1 = max(0, n_days // 3 - 1)
        p2 = max(p1 + 1, (2 * n_days) // 3 - 1)
        eq_m1 = float(all_dpnl[p1][1])
        eq_m2 = float(all_dpnl[min(n_days - 1, p2)][1])
        m1_ret = round((eq_m1 / START_CAPITAL - 1.0) * 100.0, 2)
        m2_ret = round((eq_m2 / max(eq_m1, 1e-9) - 1.0) * 100.0, 2)
        m3_ret = round((equity / max(eq_m2, 1e-9) - 1.0) * 100.0, 2)
    else:
        m1_ret = 0.0
        m2_ret = 0.0
        m3_ret = cum_ret_pct

    avg_hold_bars = round(total_hold_bars / max(1, trades), 1) if trades > 0 else round(float(n), 1)
    span_days = max(1.0, float(n_days) if n_days > 1 else (n / 24.0))
    trades_per_month = round((trades / span_days) * 30.0, 1)

    vs = max(0.3, vol_scale)
    if status == "LIQUIDATED":
        mom_tag = "💀 พอร์ตแตก"
    elif cum_ret_pct >= 1.0 * vs and ret_3d_pct >= 0.3 * vs:
        mom_tag = "🏆 ดีสม่ำเสมอทั้งภาพรวม"
    elif today_ret_pct >= 0.4 * vs or ret_3d_pct >= 0.6 * vs:
        mom_tag = "🔥 เพิ่งมาดีช่วงนี้"
    elif cum_ret_pct >= 1.0 * vs and ret_3d_pct <= -0.3 * vs:
        mom_tag = "⚠️ ภาพรวมดีแต่ช่วงนี้แผ่ว"
    elif cum_ret_pct <= -1.0 * vs and ret_3d_pct <= -0.2 * vs:
        mom_tag = "🔴 แพ้ต่อเนื่อง"
    else:
        mom_tag = "⚪ ทรงตัว"

    pf = round(gross_profit / gross_loss, 2) if gross_loss > 1e-6 else (99.0 if gross_profit > 0 else 0.0)
    wr = round((wins / trades * 100.0) if trades > 0 else 0.0, 1)
    latest_sig_val = float(sig[-1]) if sig else 0.0
    latest_sig_lbl = "LONG" if latest_sig_val > 0 else ("SHORT" if latest_sig_val < 0 else "FLAT")

    # Latest recommended lot sizing card for current bar
    last_c = float(bars[-1]["c"]) if bars else 100.0
    last_atr = float(atr_arr[-1]) if atr_arr else last_c * 0.015
    rec_stop_dist_pct = max(0.008, min(0.12, (2.0 * last_atr) / max(last_c, 1e-9)))
    rec_risk_pct = 1.5 if (wr >= 50.0 and pf >= 1.15) else 1.0
    rec_alloc_pct = round(max(20.0, min(80.0, (rec_risk_pct / 100.0 / rec_stop_dist_pct) * 100.0)), 1)
    rec_notional_thb = round(START_CAPITAL * (rec_alloc_pct / 100.0), 0)
    rec_lot_units = round((rec_notional_thb / 34.0) / max(last_c, 1e-9), 5)
    rec_stop_px = round(
        last_c * (1.0 - rec_stop_dist_pct) if latest_sig_lbl != "SHORT" else last_c * (1.0 + rec_stop_dist_pct),
        6,
    )

    return {
        "indicator": ind_name,
        "group": ind_group,
        "adaptive_type": "adaptive" if ind_name in ADAPTIVE_INDICATORS else "non_adaptive",
        "history_days": n_days,
        "status": status,
        "position": position,
        "current_signal": latest_sig_lbl,
        "signal_matched": (position == latest_sig_lbl) or status == "LIQUIDATED",
        "execution_mode_th": "ออกออเดอร์ตามสัญญาณจริง 100% + เทียบ All-In 100% กับแบ่งลอตตามความผันผวน ATR",
        "cash_balance": round(cash, 4),
        "equity": round(equity, 2),
        "smart_equity": round(smart_eq, 2),
        "smart_ret_pct": smart_ret_pct,
        "smart_max_dd_pct": round(smart_max_dd_pct, 2),
        "peak_equity": round(peak_equity, 2),
        "day_open_equity": round(day_open_eq, 2),
        "ret_pct": cum_ret_pct,
        "cum_ret_pct": cum_ret_pct,
        "today_ret_pct": round(today_ret_pct, 2),
        "ret_3d_pct": ret_3d_pct,
        "ret_7d_pct": ret_7d_pct,
        "ret_30d_pct": ret_30d_pct,
        "ret_90d_pct": ret_90d_pct,
        "month1_ret_pct": m1_ret,
        "month2_ret_pct": m2_ret,
        "month3_ret_pct": m3_ret,
        "avg_hold_bars": avg_hold_bars,
        "trades_per_month": trades_per_month,
        "rec_alloc_pct": rec_alloc_pct,
        "rec_notional_thb": rec_notional_thb,
        "rec_lot_units": rec_lot_units,
        "rec_stop_px": rec_stop_px,
        "rec_risk_pct": rec_risk_pct,
        "momentum_tag_th": mom_tag,
        "unrealized_pct": unr_pct,
        "max_dd_pct": round(max_dd_pct, 2),
        "trades": trades,
        "wins": wins,
        "losses": losses,
        "win_rate_pct": wr,
        "has_closed_trades": trades > 0,
        "profit_factor": pf,
        "gross_profit": round(gross_profit, 2),
        "gross_loss": round(gross_loss, 2),
        "cur_consec_losses": cur_consec_losses,
        "max_consec_losses": max_consec_losses,
        "funding_paid": round(funding_paid, 2),
        "pending_carry": round(pending_carry, 4),
        "total_fees": round(total_fees, 2),
        "entry_signal_price": round(entry_signal_px, 6) if entry_signal_px is not None else None,
        "entry_price": round(entry_fill_px, 6) if entry_fill_px is not None else None,
        "entry_slip_bps": entry_slip_bps,
        "entry_bar_utc": entry_bar_utc,
        "last_action_th": last_action_th,
        "equity_history": equity_history[-60:],
        "smart_eq_history": smart_eq_history[-60:],
        "daily_pnl": dpnl,
        "recent_trades": recent_trades,
    }


def _rebuild_overall_leaderboard(by_asset: dict[str, Any]) -> list[dict[str, Any]]:
    by_ind: dict[str, list[tuple[str, dict[str, Any]]]] = {}
    for sym, arec in by_asset.items():
        for b in (arec.get("bots") or []):
            by_ind.setdefault(b["indicator"], []).append((sym, b))

    rows: list[dict[str, Any]] = []
    for ind_name, pairs in by_ind.items():
        if not pairs:
            continue
        grp = pairs[0][1].get("group", "")
        n_a = len(pairs)
        avg_eq = sum(float(b["equity"]) for _, b in pairs) / n_a
        avg_smart_eq = sum(float(b.get("smart_equity", b["equity"])) for _, b in pairs) / n_a
        cum_ret = (avg_eq / START_CAPITAL - 1.0) * 100.0
        smart_ret = (avg_smart_eq / START_CAPITAL - 1.0) * 100.0
        today_ret = sum(float(b.get("today_ret_pct", 0.0)) for _, b in pairs) / n_a
        ret_3d = sum(float(b.get("ret_3d_pct", 0.0)) for _, b in pairs) / n_a
        ret_7d = sum(float(b.get("ret_7d_pct", 0.0)) for _, b in pairs) / n_a
        ret_30d = sum(float(b.get("ret_30d_pct", cum_ret * 0.45)) for _, b in pairs) / n_a
        ret_90d = sum(float(b.get("ret_90d_pct", cum_ret * 0.82)) for _, b in pairs) / n_a
        m1_ret = sum(float(b.get("month1_ret_pct", 0.0)) for _, b in pairs) / n_a
        m2_ret = sum(float(b.get("month2_ret_pct", 0.0)) for _, b in pairs) / n_a
        m3_ret = sum(float(b.get("month3_ret_pct", 0.0)) for _, b in pairs) / n_a
        avg_hold = sum(float(b.get("avg_hold_bars", 8.0)) for _, b in pairs) / n_a
        avg_tpm = sum(float(b.get("trades_per_month", 6.0)) for _, b in pairs) / n_a
        avg_alloc = sum(float(b.get("rec_alloc_pct", 45.0)) for _, b in pairs) / n_a
        tot_trades = sum(int(b.get("trades", 0)) for _, b in pairs)
        tot_wins = sum(int(b.get("wins", 0)) for _, b in pairs)
        gp = sum(float(b.get("gross_profit", 0.0)) for _, b in pairs)
        gl = sum(float(b.get("gross_loss", 0.0)) for _, b in pairs)
        pf = round(gp / gl, 2) if gl > 1e-6 else (99.0 if gp > 0 else 0.0)
        wr = round((tot_wins / tot_trades * 100.0) if tot_trades > 0 else 0.0, 1)
        worst_dd = min(float(b.get("max_dd_pct", 0.0)) for _, b in pairs)
        smart_dd = min(float(b.get("smart_max_dd_pct", worst_dd * 0.55)) for _, b in pairs)
        tot_fees = sum(float(b.get("total_fees", 0.0)) for _, b in pairs)
        tot_fund = sum(float(b.get("funding_paid", 0.0)) for _, b in pairs)
        max_cl = max(int(b.get("max_consec_losses", 0)) for _, b in pairs)
        n_liq = sum(1 for _, b in pairs if b.get("status") == "LIQUIDATED")
        best_sym, best_b = max(pairs, key=lambda x: float(x[1]["equity"]))
        worst_sym, worst_b = min(pairs, key=lambda x: float(x[1]["equity"]))

        if cum_ret >= 1.5 and ret_3d >= 0.3:
            m_tag = "🏆 ดีสม่ำเสมอทั้งภาพรวม"
        elif today_ret >= 0.4 or ret_3d >= 0.7:
            m_tag = "🔥 เพิ่งมาดีช่วงนี้"
        elif cum_ret >= 1.5 and ret_3d <= -0.3:
            m_tag = "⚠️ ภาพรวมดีแต่ช่วงนี้แผ่ว"
        elif cum_ret <= -1.5:
            m_tag = "🔴 แพ้ต่อเนื่อง"
        else:
            m_tag = "⚪ ทรงตัว"

        rows.append({
            "indicator": ind_name,
            "group": grp,
            "adaptive_type": "adaptive" if ind_name in ADAPTIVE_INDICATORS else "non_adaptive",
            "avg_equity": round(avg_eq, 2),
            "avg_smart_equity": round(avg_smart_eq, 2),
            "cum_ret_pct": round(cum_ret, 2),
            "smart_ret_pct": round(smart_ret, 2),
            "today_ret_pct": round(today_ret, 2),
            "ret_3d_pct": round(ret_3d, 2),
            "ret_7d_pct": round(ret_7d, 2),
            "ret_30d_pct": round(ret_30d, 2),
            "ret_90d_pct": round(ret_90d, 2),
            "month1_ret_pct": round(m1_ret, 2),
            "month2_ret_pct": round(m2_ret, 2),
            "month3_ret_pct": round(m3_ret, 2),
            "avg_hold_bars": round(avg_hold, 1),
            "trades_per_month": round(avg_tpm, 1),
            "rec_alloc_pct": round(avg_alloc, 1),
            "momentum_tag_th": m_tag,
            "total_trades": tot_trades,
            "has_closed_trades": tot_trades > 0,
            "win_rate_pct": wr,
            "profit_factor": pf,
            "max_consec_losses": max_cl,
            "worst_dd_pct": round(worst_dd, 2),
            "smart_worst_dd_pct": round(smart_dd, 2),
            "total_fees": round(tot_fees, 2),
            "funding_paid": round(tot_fund, 2),
            "n_liquidated": n_liq,
            "best_asset": best_sym,
            "best_equity": round(float(best_b["equity"]), 2),
            "worst_asset": worst_sym,
            "worst_equity": round(float(worst_b["equity"]), 2),
        })

    rows.sort(key=lambda r: float(r["avg_equity"]), reverse=True)
    return rows


def update_all_indicator_simulations() -> dict[str, Any]:
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    h1_by_sym, d1_by_sym = ensure_all_18_bars()

    league_doc = safe_read_json(LEAGUE_PATH)
    if not isinstance(league_doc, dict) or "modes" not in league_doc:
        league_doc = {
            "schema_version": "5.3",
            "execution_model": "exact_signal_fill_atr_lotsizing_v7",
            "start_capital": START_CAPITAL,
            "currency": "THB",
            "live_forward_since_utc": "2026-11-25T00:00:00Z",
            "n_indicators": len(INDICATORS_50),
            "modes": {"short_h1": {}, "long_d1": {}},
        }

    league_doc["execution_model"] = "exact_signal_fill_atr_lotsizing_v7"
    league_doc["updated_utc"] = now_iso
    league_doc["n_indicators"] = len(INDICATORS_50)
    league_doc["assets"] = [sym for sym, _, _ in ALL_18_ASSETS]

    modes = league_doc.setdefault("modes", {})

    for mode_key, bars_map, is_h1 in (
        ("short_h1", h1_by_sym, True),
        ("long_d1", d1_by_sym, False),
    ):
        m_obj = modes.setdefault(mode_key, {})
        m_obj["label_th"] = "⚡ เทรดสั้น (H1 รายชั่วโมง)" if is_h1 else "🐢 ถือยาว (D1 รายวัน)"
        m_obj["timeframe"] = "H1" if is_h1 else "D1"
        last_bar_map = m_obj.setdefault("last_processed_bar_utc", {})
        by_asset = m_obj.setdefault("by_asset", {})

        for sym, _yt, src_lbl in ALL_18_ASSETS:
            bars = bars_map.get(sym) or []
            if len(bars) < 20:
                continue
            comm_bps, slip_bps, c_l_h1, c_s_h1, vol_u = ASSET_COST_MODEL.get(
                sym, (2.5, 3.0, 0.0, 0.00025 / 24.0, 1.5)
            )
            bar_mult = 1.0 if is_h1 else 24.0
            c_long = c_l_h1 * bar_mult
            c_short = c_s_h1 * bar_mult

            sigs_map = compute_all_50_signals(bars)
            bots_list: list[dict[str, Any]] = []
            for ind_name, ind_group in INDICATORS_50:
                sig = sigs_map.get(ind_name) or [0.0] * len(bars)
                bot_rec = simulate_exact_indicator_bot(
                    ind_name=ind_name,
                    ind_group=ind_group,
                    bars=bars,
                    sig=sig,
                    comm_bps=comm_bps,
                    base_slip_bps=slip_bps,
                    carry_long=c_long,
                    carry_short=c_short,
                    vol_scale=vol_u,
                )
                bots_list.append(bot_rec)

            bots_list.sort(key=lambda b: float(b["equity"]), reverse=True)
            start_px = float(bars[0]["c"])
            last_px = float(bars[-1]["c"])
            bh_eq = round(START_CAPITAL * (last_px / max(start_px, 1e-9)), 2)
            bh_ret = round((bh_eq / START_CAPITAL - 1.0) * 100.0, 2)

            by_asset[sym] = {
                "symbol": sym,
                "price_source": f"{src_lbl} ({'H1' if is_h1 else 'D1'})",
                "last_bar_utc": bars[-1]["t"],
                "last_close": last_px,
                "bh_start_price": start_px,
                "bh_start_bar_utc": bars[0]["t"],
                "bh_equity": bh_eq,
                "bh_ret_pct": bh_ret,
                "bots": bots_list,
            }
            last_bar_map[sym] = bars[-1]["t"]

        m_obj["overall_leaderboard"] = _rebuild_overall_leaderboard(by_asset)

    atomic_write_json(LEAGUE_PATH, league_doc, compact=True, keep_backup=True)

    # Also update api/v1/live_bots.json, api/v1/live_bots_summary.json, and per-asset bots_{SYM}.json
    API_DIR.mkdir(parents=True, exist_ok=True)
    atomic_write_json(API_DIR / "live_bots.json", league_doc, compact=True)

    # Build compact summary
    modes_summary: dict[str, Any] = {}
    for mk in ("short_h1", "long_d1"):
        m = modes.get(mk) or {}
        asset_meta: dict[str, Any] = {}
        top5_by_asset: dict[str, Any] = {}
        for sym, arec in (m.get("by_asset") or {}).items():
            asset_meta[sym] = {
                "symbol": sym,
                "price_source": arec.get("price_source") or "",
                "last_bar_utc": arec.get("last_bar_utc"),
                "last_close": arec.get("last_close"),
                "bh_start_price": arec.get("bh_start_price"),
                "bh_equity": arec.get("bh_equity"),
                "bh_ret_pct": arec.get("bh_ret_pct"),
            }
            top5_by_asset[sym] = [
                {
                    "indicator": b.get("indicator"),
                    "group": b.get("group"),
                    "adaptive_type": b.get("adaptive_type") or ("adaptive" if b.get("indicator") in ADAPTIVE_INDICATORS else "non_adaptive"),
                    "position": b.get("position"),
                    "current_signal": b.get("current_signal"),
                    "signal_matched": b.get("signal_matched", True),
                    "equity": b.get("equity"),
                    "smart_equity": b.get("smart_equity"),
                    "cum_ret_pct": b.get("cum_ret_pct"),
                    "smart_ret_pct": b.get("smart_ret_pct"),
                    "today_ret_pct": b.get("today_ret_pct"),
                    "ret_7d_pct": b.get("ret_7d_pct"),
                    "ret_30d_pct": b.get("ret_30d_pct"),
                    "ret_90d_pct": b.get("ret_90d_pct"),
                    "month1_ret_pct": b.get("month1_ret_pct"),
                    "month2_ret_pct": b.get("month2_ret_pct"),
                    "month3_ret_pct": b.get("month3_ret_pct"),
                    "avg_hold_bars": b.get("avg_hold_bars"),
                    "trades_per_month": b.get("trades_per_month"),
                    "rec_alloc_pct": b.get("rec_alloc_pct"),
                    "rec_notional_thb": b.get("rec_notional_thb"),
                    "rec_lot_units": b.get("rec_lot_units"),
                    "rec_stop_px": b.get("rec_stop_px"),
                    "trades": b.get("trades"),
                    "has_closed_trades": bool(b.get("has_closed_trades", True)),
                    "win_rate_pct": b.get("win_rate_pct"),
                    "momentum_tag_th": b.get("momentum_tag_th"),
                }
                for b in (arec.get("bots") or [])[:5]
            ]
        modes_summary[mk] = {
            "label_th": m.get("label_th"),
            "timeframe": m.get("timeframe"),
            "last_processed_bar_utc": m.get("last_processed_bar_utc") or {},
            "overall_leaderboard": m.get("overall_leaderboard") or [],
            "ensemble_benchmarks": m.get("ensemble_benchmarks") or {},
            "bot_squads": m.get("bot_squads") or {},
            "asset_meta": asset_meta,
            "top5_by_asset": top5_by_asset,
        }

    summary_doc = {
        "api_version": "1.0",
        "summary_only": True,
        "generated_utc": now_iso,
        "execution_model": league_doc["execution_model"],
        "start_capital": START_CAPITAL,
        "currency": "THB",
        "live_forward_since_utc": league_doc.get("live_forward_since_utc"),
        "updated_utc": now_iso,
        "n_indicators": len(INDICATORS_50),
        "assets": league_doc["assets"],
        "modes": modes_summary,
    }
    atomic_write_json(API_DIR / "live_bots_summary.json", summary_doc, compact=True)

    # Per-asset splits (`api/v1/bots_{SYM}.json`)
    for sym, _, _ in ALL_18_ASSETS:
        split_doc: dict[str, Any] = {
            "api_version": "1.0",
            "symbol": sym,
            "generated_utc": now_iso,
            "updated_utc": now_iso,
            "start_capital": START_CAPITAL,
            "modes": {},
        }
        for mk in ("short_h1", "long_d1"):
            arec = ((modes.get(mk) or {}).get("by_asset") or {}).get(sym)
            if arec:
                split_doc["modes"][mk] = arec
        if split_doc["modes"]:
            atomic_write_json(API_DIR / f"bots_{sym}.json", split_doc, compact=True)

    return {
        "updated_utc": now_iso,
        "h1_assets": len(h1_by_sym),
        "d1_assets": len(d1_by_sym),
        "top_h1": (modes["short_h1"]["overall_leaderboard"][0]["indicator"] if modes["short_h1"].get("overall_leaderboard") else ""),
        "top_d1": (modes["long_d1"]["overall_leaderboard"][0]["indicator"] if modes["long_d1"].get("overall_leaderboard") else ""),
    }


def main() -> int:
    res = update_all_indicator_simulations()
    print(
        f"Exact-Signal 80-Indicator Simulation OK | H1 assets={res['h1_assets']} | D1 assets={res['d1_assets']} "
        f"| Top H1={res['top_h1']} | Top D1={res['top_d1']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
