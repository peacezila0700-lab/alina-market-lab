#!/usr/bin/env python3
"""ALINA Famous Global Stocks & Tech Index Updater (H1 + D1).

Fetches live H1 & D1 bars from Yahoo Finance for famous global equities and indices:
  - Magnificent 7: NVDA, AAPL, TSLA, MSFT, GOOGL, AMZN, META
  - AI / Semiconductors / Crypto Proxies: AMD, PLTR, COIN, MSTR
  - Indices: QQQ (Nasdaq-100), SPY (S&P 500), SET_TH (^SET.BK Thai SET Index)

Updates:
  1. `data/indicator_alerts/hourly_snapshot.json` (merges H1 price, 1h/24h return, ATR14, 8-indicator consensus vote)
  2. `data/indicator_alerts/hourly_bars_cache.json` (merges last 65 closed H1 OHLCV bars for instant mobile charting)
  3. `data/universe/{SYM}.csv` (saves 1-year D1 OHLCV CSV so Pro Screener & Sector Rotation include all famous stocks)
"""
from __future__ import annotations

import json
import math
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, atomic_write_text, safe_read_json  # noqa: E402

HOURLY_SNAP_PATH = ROOT / "data" / "indicator_alerts" / "hourly_snapshot.json"
BARS_CACHE_PATH = ROOT / "data" / "indicator_alerts" / "hourly_bars_cache.json"
UNIVERSE_DIR = ROOT / "data" / "universe"

FAMOUS_STOCKS: tuple[tuple[str, str, str], ...] = (
    ("NVDA", "NVDA", "Nvidia (ชิป AI อันดับ 1)"),
    ("AAPL", "AAPL", "Apple (iPhone / Ecosystem)"),
    ("TSLA", "TSLA", "Tesla (EV / หุ่นยนต์ / AI)"),
    ("MSFT", "MSFT", "Microsoft (Cloud / OpenAI)"),
    ("GOOGL", "GOOGL", "Alphabet (Google / Gemini)"),
    ("AMZN", "AMZN", "Amazon (AWS / E-Commerce)"),
    ("META", "META", "Meta (Facebook / Llama AI)"),
    ("AMD", "AMD", "AMD (ชิป AI / Data Center)"),
    ("PLTR", "PLTR", "Palantir (ซอฟต์แวร์ AI ภาครัฐ/องค์กร)"),
    ("COIN", "COIN", "Coinbase (หุ้นกระดานเทรดคริปโต)"),
    ("MSTR", "MSTR", "Strategy / MicroStrategy (คลัง Bitcoin)"),
    ("QQQ", "QQQ", "Nasdaq-100 ETF (ดัชนีหุ้นเทคโนโลยีสหรัฐ)"),
    ("SET_TH", "^SET.BK", "ดัชนีหุ้นไทย (SET Index)"),
)


def _fetch_yahoo_chart(yahoo_ticker: str, interval: str = "1h", range_str: str = "10d", timeout: int = 8) -> list[dict[str, Any]]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(yahoo_ticker)}?range={range_str}&interval={interval}"
    req = urllib.request.Request(url, headers={"User-Agent": "ALINA-Market-Lab/5.2"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
        res0 = ((data.get("chart") or {}).get("result") or [None])[0] or {}
        ts_list = res0.get("timestamp") or []
        q0 = ((res0.get("indicators") or {}).get("quote") or [{}])[0] or {}
        opens = q0.get("open") or []
        highs = q0.get("high") or []
        lows = q0.get("low") or []
        closes = q0.get("close") or []
        vols = q0.get("volume") or []

        bars: list[dict[str, Any]] = []
        for i, ts in enumerate(ts_list):
            c = closes[i] if i < len(closes) else None
            if c is None or not isinstance(c, (int, float)) or c <= 0:
                continue
            o = opens[i] if (i < len(opens) and isinstance(opens[i], (int, float)) and opens[i] > 0) else c
            h = highs[i] if (i < len(highs) and isinstance(highs[i], (int, float)) and highs[i] > 0) else max(o, c)
            l = lows[i] if (i < len(lows) and isinstance(lows[i], (int, float)) and lows[i] > 0) else min(o, c)
            v = vols[i] if (i < len(vols) and isinstance(vols[i], (int, float)) and vols[i] >= 0) else 0.0
            dt = datetime.fromtimestamp(int(ts), tz=timezone.utc)
            bars.append({
                "ts": int(ts),
                "t": dt.strftime("%Y-%m-%dT%H:%M:%S"),
                "date": dt.strftime("%Y-%m-%d"),
                "o": round(float(o), 4),
                "h": round(float(h), 4),
                "l": round(float(l), 4),
                "c": round(float(c), 4),
                "v": float(v),
            })
        return bars
    except Exception:  # noqa: BLE001
        return []


def _ema(vals: list[float], period: int) -> list[float]:
    if not vals:
        return []
    k = 2.0 / (period + 1.0)
    out = [vals[0]]
    for v in vals[1:]:
        out.append(v * k + out[-1] * (1.0 - k))
    return out


def _rsi14(vals: list[float], period: int = 14) -> float:
    if len(vals) <= period:
        return 50.0
    gains = 0.0
    losses = 0.0
    for i in range(len(vals) - period, len(vals)):
        diff = vals[i] - vals[i - 1]
        if diff > 0:
            gains += diff
        else:
            losses -= diff
    if losses <= 1e-12:
        return 100.0
    rs = (gains / period) / (losses / period)
    return 100.0 - (100.0 / (1.0 + rs))


def _compute_h1_metrics(sym: str, bars: list[dict[str, Any]], now_utc: datetime) -> dict[str, Any] | None:
    if len(bars) < 15:
        return None
    closes = [b["c"] for b in bars]
    last = bars[-1]
    prev = bars[-2] if len(bars) >= 2 else last
    bar_24h = bars[-8] if len(bars) >= 8 else bars[0]  # ~7 US equity trading hours per session

    ret_1h = ((last["c"] / prev["c"]) - 1.0) * 100.0 if prev["c"] > 0 else 0.0
    ret_24h = ((last["c"] / bar_24h["c"]) - 1.0) * 100.0 if bar_24h["c"] > 0 else 0.0

    # ATR-14
    trs: list[float] = []
    start_idx = max(1, len(bars) - 14)
    for i in range(start_idx, len(bars)):
        b = bars[i]
        pc = bars[i - 1]["c"]
        trs.append(max(b["h"] - b["l"], abs(b["h"] - pc), abs(b["l"] - pc)))
    atr14 = sum(trs) / max(1, len(trs))

    # 8-Indicator Consensus Vote (matches browser computeClientH1Symbol)
    ema9 = _ema(closes, 9)[-1]
    ema21 = _ema(closes, 21)[-1]
    ema20 = _ema(closes, 20)[-1]
    ema50 = _ema(closes, 50)[-1]
    ema12_arr = _ema(closes, 12)
    ema26_arr = _ema(closes, 26)
    macd_line = [a - b for a, b in zip(ema12_arr, ema26_arr)]
    macd_sig = _ema(macd_line, 9)[-1]
    macd_hist = macd_line[-1] - macd_sig
    rsi = _rsi14(closes, 14)

    w20 = closes[-20:] if len(closes) >= 20 else closes
    m20 = sum(w20) / len(w20)
    sd20 = math.sqrt(sum((x - m20) ** 2 for x in w20) / max(1, len(w20)))
    bb_u = m20 + 2.0 * sd20
    bb_l = m20 - 2.0 * sd20
    bb_pos = (last["c"] - bb_l) / (bb_u - bb_l) if bb_u > bb_l else 0.5

    don_slice = bars[max(0, len(bars) - 21):-1] or bars
    don_mid = (max(b["h"] for b in don_slice) + min(b["l"] for b in don_slice)) / 2.0
    sma10 = sum(closes[-10:]) / min(10, len(closes))
    sma30 = sum(closes[-30:]) / min(30, len(closes))

    votes = [
        1 if ema9 > ema21 else (-1 if ema9 < ema21 else 0),
        1 if ema20 > ema50 else (-1 if ema20 < ema50 else 0),
        1 if last["c"] > ema20 else -1,
        1 if sma10 > sma30 else (-1 if sma10 < sma30 else 0),
        1 if rsi > 55 else (-1 if rsi < 45 else 0),
        1 if macd_hist > 0 else (-1 if macd_hist < 0 else 0),
        1 if bb_pos > 0.65 else (-1 if bb_pos < 0.35 else 0),
        1 if last["c"] > don_mid else (-1 if last["c"] < don_mid else 0),
    ]
    scale = 20 / len(votes)
    long_c = int(round(sum(1 for v in votes if v > 0) * scale))
    short_c = int(round(sum(1 for v in votes if v < 0) * scale))
    flat_c = max(0, 20 - long_c - short_c)
    net_pct = round(((long_c - short_c) / 20.0) * 100.0, 1)
    bias = "BULL" if net_pct >= 15.0 else ("BEAR" if net_pct <= -15.0 else "MIXED")

    last_dt = datetime.fromtimestamp(last["ts"], tz=timezone.utc)
    bkk_dt = last_dt.astimezone(timezone(timedelta(hours=7)))
    age_h = round(max(0.0, (now_utc - last_dt).total_seconds() / 3600.0), 1)

    return {
        "symbol": sym,
        "is_core": False,
        "closed_bar_utc": last_dt.strftime("%Y-%m-%dT%H:%M:%S+00:00"),
        "closed_bar_th": bkk_dt.strftime("%d/%m %H:%M น."),
        "bar_age_hours": age_h,
        "market_active": age_h <= 2.5,
        "n_closed_bars": len(bars),
        "close": round(last["c"], 4),
        "prev_close": round(prev["c"], 4),
        "atr14_h1": round(atr14, 4),
        "ret_1h_pct": round(ret_1h, 2),
        "ret_24h_pct": round(ret_24h, 2),
        "live_price": round(last["c"], 4),
        "sanity_warnings": [],
        "long_count": long_c,
        "short_count": short_c,
        "flat_count": flat_c,
        "net_vote_pct": net_pct,
        "bias": bias,
        "famous_bias": bias,
    }


def update_famous_stocks() -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    UNIVERSE_DIR.mkdir(parents=True, exist_ok=True)

    hourly_doc = safe_read_json(HOURLY_SNAP_PATH)
    if not isinstance(hourly_doc, dict):
        hourly_doc = {}
    symbols_map = hourly_doc.setdefault("symbols", {})

    cache_doc = safe_read_json(BARS_CACHE_PATH)
    if not isinstance(cache_doc, dict):
        cache_doc = {}
    cache_syms = cache_doc.setdefault("symbols", {})

    updated_h1: list[str] = []
    updated_d1: list[str] = []

    for sym, y_ticker, _desc in FAMOUS_STOCKS:
        # 1) Fetch H1 bars (10d window -> ~65 US equity H1 bars)
        h1_bars = _fetch_yahoo_chart(y_ticker, interval="1h", range_str="10d")
        if len(h1_bars) >= 15:
            row = _compute_h1_metrics(sym, h1_bars, now_utc)
            if row:
                symbols_map[sym] = row
                cache_syms[sym] = [
                    {"t": b["t"], "o": b["o"], "h": b["h"], "l": b["l"], "c": b["c"], "v": b["v"]}
                    for b in h1_bars[-65:]
                ]
                updated_h1.append(sym)

        # 2) Fetch D1 bars (1y window) if universe CSV is missing or older than 12 hours
        csv_path = UNIVERSE_DIR / f"{sym}.csv"
        need_d1 = not csv_path.exists()
        if not need_d1:
            age_sec = now_utc.timestamp() - csv_path.stat().st_mtime
            need_d1 = age_sec > 12 * 3600
        if need_d1:
            d1_bars = _fetch_yahoo_chart(y_ticker, interval="1d", range_str="1y")
            if len(d1_bars) >= 60:
                lines = ["date,open,high,low,close,volume"]
                seen_dates: set[str] = set()
                for b in d1_bars:
                    d_str = b["date"]
                    if d_str in seen_dates:
                        continue
                    seen_dates.add(d_str)
                    lines.append(f"{d_str},{b['o']},{b['h']},{b['l']},{b['c']},{b['v']:.0f}")
                atomic_write_text(csv_path, "\n".join(lines) + "\n")
                updated_d1.append(sym)

    if updated_h1:
        atomic_write_json(HOURLY_SNAP_PATH, hourly_doc, indent=2)
        cache_doc["updated_utc"] = now_iso
        atomic_write_json(BARS_CACHE_PATH, cache_doc, compact=True)

    return {"updated_h1": updated_h1, "updated_d1": updated_d1}


def main() -> int:
    res = update_famous_stocks()
    print(f"Famous stocks updated: H1={len(res['updated_h1'])} ({','.join(res['updated_h1'])}) | D1={len(res['updated_d1'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
