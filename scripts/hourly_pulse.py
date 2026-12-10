#!/usr/bin/env python3
"""Hourly H1 Closed-Bar Pulse, Data Sanity Guard, Smart Anomalies, Price Alerts & H1 Self-Audit.

Features:
  - Strictly strips any forming/open H1 candle (`bar_ts + 1h <= now_utc`) -> zero repaint.
  - Data Sanity Guard (#22): quarantines non-finite/<=0/extreme single-bar jump glitches before
    running any indicator.
  - Extended Watchlist (#21): 5 Core (SPY, BTC, ETH, EURUSD, GOLD) + 5 Extended (USDTHB, NVDA,
    AAPL, TSLA, SET_TH).
  - Smart Anomaly Alerts (#7): >2x ATR price shocks & >40% consensus surges.
  - Price Alerts Engine (#8): checks user target alerts in `data/collect/price_alerts.json`.
  - Forward H1 Self-Audit Journal (#23): appends closed H1 consensus entries and grades matured
    1h / 4h / 24h outcomes against next-bar open + friction costs + MAE/MFE.
  - Saves compact 72-bar OHLC cache (`data/indicator_alerts/hourly_bars_cache.json`) for instant
    `/chart <SYM>` PNG rendering and GitHub Pages SVG sparklines.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.ensemble import INDICATOR_FAMILIES  # noqa: E402
from alina_indicator_harness.indicators import BUILTIN_REAL, REGISTRY, wilder_atr  # noqa: E402

try:
    from my_indicators.famous_open_source_tv import FAMOUS_TV_CLASSES  # noqa: E402
except Exception:                                                # noqa: BLE001
    FAMOUS_TV_CLASSES = ()

ICT_TZ = timezone(timedelta(hours=7))
UA = {"User-Agent": "Mozilla/5.0 (ALINA H1 Pulse)"}

CORE_HOURLY_ASSETS: tuple[tuple[str, str], ...] = (
    ("SPY", "SPY"),
    ("BTC", "BTC-USD"),
    ("ETH", "ETH-USD"),
    ("EURUSD", "EURUSD=X"),
    ("GOLD", "GC=F"),
)

EXTENDED_HOURLY_ASSETS: tuple[tuple[str, str], ...] = (
    ("USDTHB", "THB=X"),
    ("NVDA", "NVDA"),
    ("AAPL", "AAPL"),
    ("TSLA", "TSLA"),
    ("SET_TH", "^SET.BK"),
)

HOURLY_ASSETS: tuple[tuple[str, str], ...] = CORE_HOURLY_ASSETS + EXTENDED_HOURLY_ASSETS
CORE_SYMBOLS = {s for s, _ in CORE_HOURLY_ASSETS}

HOURLY_JSON_PATH = ROOT / "data" / "indicator_alerts" / "hourly_snapshot.json"


def _cfg(env_name: str, file_name: str) -> str:
    if os.environ.get(env_name):
        return os.environ[env_name].strip()
    p = Path.home() / ".alina" / file_name
    return p.read_text(encoding="utf-8").strip() if p.exists() else ""


def is_thai_quiet_hours(now_utc: datetime | None = None) -> bool:
    """Return True between 23:00 and 06:59 Bangkok time (UTC+7)."""
    cur = now_utc or datetime.now(timezone.utc)
    if cur.tzinfo is None:
        cur = cur.replace(tzinfo=timezone.utc)
    bkk = cur.astimezone(ICT_TZ)
    return bkk.hour >= 23 or bkk.hour < 7


def filter_closed_h1_bars(df: pd.DataFrame, now_utc: datetime | None = None) -> pd.DataFrame:
    """Keep ONLY completed H1 bars (`bar_ts + 1 hour <= now_utc`) to guarantee zero repaint."""
    if df.empty:
        return df.copy()
    cur = now_utc or datetime.now(timezone.utc)
    if cur.tzinfo is None:
        cur = cur.replace(tzinfo=timezone.utc)
    idx = df.index
    if idx.tz is None:
        df = df.copy()
        df.index = idx.tz_localize(timezone.utc)
    cutoff = pd.Timestamp(cur - timedelta(hours=1))
    return df[df.index <= cutoff].copy()


def sanitize_h1_bars(df: pd.DataFrame, sym: str = "") -> tuple[pd.DataFrame, list[str]]:
    """Data Sanity Guard (#22): strip non-finite/non-positive prices and extreme glitch spikes."""
    warns: list[str] = []
    if df.empty:
        return df.copy(), warns

    out = df.copy()
    cols = ["open", "high", "low", "close"]
    for c in cols:
        out[c] = pd.to_numeric(out[c], errors="coerce")
    good = np.isfinite(out[cols]).all(axis=1) & (out[cols] > 0.0).all(axis=1)
    n_bad_px = int((~good).sum())
    if n_bad_px:
        warns.append(f"{sym}: dropped {n_bad_px} non-finite/<=0 H1 bars")
        out = out[good].copy()
    if len(out) < 2:
        return out, warns

    out["high"] = np.maximum(out["high"], np.maximum(out["open"], out["close"]))
    out["low"] = np.minimum(out["low"], np.minimum(out["open"], out["close"]))

    max_jump = 0.40 if sym.upper() in ("BTC", "ETH") else 0.25
    c_vals = out["close"].to_numpy(dtype=float)
    keep = np.ones(len(out), dtype=bool)
    last_good = c_vals[0]
    n_len = len(c_vals)
    for i in range(1, n_len):
        jump = abs(c_vals[i] / last_good - 1.0)
        reverted = (i + 1 < n_len) and (abs(c_vals[i + 1] / last_good - 1.0) <= 0.12)
        extreme_tail = (i == n_len - 1) and (jump > 0.45)
        if jump > max_jump and (reverted or extreme_tail):
            keep[i] = False
        else:
            last_good = c_vals[i]
    n_glitches = int((~keep).sum())
    if n_glitches:
        warns.append(f"{sym}: quarantined {n_glitches} outlier H1 glitch bar(s) (> {max_jump*100:.0f}% spike)")
        out = out[keep].copy()
    return out, warns


_BINANCE_H1_FALLBACK_MAP: dict[str, str] = {
    "BTC-USD": "BTCUSDT",
    "ETH-USD": "ETHUSDT",
    "GC=F": "PAXGUSDT",
}


def _fetch_binance_vision_h1(
    yahoo_sym: str,
    now_utc: datetime | None = None,
) -> tuple[pd.DataFrame, float | None]:
    """Fallback 1h OHLCV loader via Binance Vision public klines for key assets."""
    pair = _BINANCE_H1_FALLBACK_MAP.get(yahoo_sym)
    if not pair:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"]), None
    url = f"https://data-api.binance.vision/api/v3/klines?symbol={pair}&interval=1h&limit=1000"
    raw_bytes: bytes | None = None
    for attempt in range(2):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=15) as r:
                raw_bytes = r.read()
            break
        except Exception:                                           # noqa: BLE001
            if attempt == 0:
                time.sleep(0.5)
    if raw_bytes is None:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"]), None
    try:
        klines = json.loads(raw_bytes.decode("utf-8"))
    except Exception:                                               # noqa: BLE001
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"]), None
    if not isinstance(klines, list) or not klines:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"]), None

    rows = []
    live_price: float | None = None
    for k in klines:
        if not isinstance(k, list) or len(k) < 6:
            continue
        try:
            ts_ms = int(k[0])
            o_f, h_f, l_f, c_f, v_f = float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5])
        except (TypeError, ValueError):
            continue
        if not (np.isfinite(o_f) and np.isfinite(h_f) and np.isfinite(l_f) and np.isfinite(c_f)) or c_f <= 0:
            continue
        live_price = c_f
        rows.append({
            "ts": pd.Timestamp(ts_ms, unit="ms", tz=timezone.utc),
            "open": o_f,
            "high": max(h_f, o_f, c_f),
            "low": min(l_f, o_f, c_f),
            "close": c_f,
            "volume": float(v_f) if np.isfinite(v_f) else 0.0,
        })
    if not rows:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"]), live_price
    df = pd.DataFrame(rows).set_index("ts")
    df = df[~df.index.duplicated(keep="last")].sort_index()
    closed_df = filter_closed_h1_bars(df, now_utc=now_utc)
    return closed_df, live_price


def fetch_hourly_ohlc(
    yahoo_sym: str,
    range_str: str = "60d",
    now_utc: datetime | None = None,
) -> tuple[pd.DataFrame, float | None]:
    """Fetch 1h bars from Yahoo Finance (with Binance Vision fallback) and return `(closed_ohlc_df, live_price)`."""
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{yahoo_sym}?range={range_str}&interval=1h"
    raw_bytes: bytes | None = None
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=20) as r:
                raw_bytes = r.read()
            break
        except Exception as exc:                                    # noqa: BLE001
            last_err = exc
            if attempt < 2:
                time.sleep(0.8 * (attempt + 1))

    closed_df = pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    live_price: float | None = None
    yahoo_ok = False

    if raw_bytes is not None:
        payload = json.loads(raw_bytes.decode("utf-8"))
        res_list = (payload.get("chart") or {}).get("result") or []
        if res_list:
            yahoo_ok = True
            res0 = res_list[0]
            meta = res0.get("meta") or {}
            live_raw = meta.get("regularMarketPrice")
            live_price = float(live_raw) if live_raw is not None and np.isfinite(float(live_raw)) else None

            ts_list = res0.get("timestamp") or []
            quote = ((res0.get("indicators") or {}).get("quote") or [{}])[0]
            opens = quote.get("open") or []
            highs = quote.get("high") or []
            lows = quote.get("low") or []
            closes = quote.get("close") or []
            vols = quote.get("volume") or []

            rows = []
            for i, ts_val in enumerate(ts_list):
                o = opens[i] if i < len(opens) else None
                h = highs[i] if i < len(highs) else None
                l = lows[i] if i < len(lows) else None
                c = closes[i] if i < len(closes) else None
                v = vols[i] if i < len(vols) else 0.0
                if None in (o, h, l, c):
                    continue
                o_f, h_f, l_f, c_f = float(o), float(h), float(l), float(c)
                if not (np.isfinite(o_f) and np.isfinite(h_f) and np.isfinite(l_f) and np.isfinite(c_f)) or c_f <= 0:
                    continue
                rows.append({
                    "ts": pd.Timestamp(int(ts_val), unit="s", tz=timezone.utc),
                    "open": o_f,
                    "high": max(h_f, o_f, c_f),
                    "low": min(l_f, o_f, c_f),
                    "close": c_f,
                    "volume": float(v) if (v is not None and np.isfinite(float(v))) else 0.0,
                })

            if rows:
                df = pd.DataFrame(rows).set_index("ts")
                df = df[~df.index.duplicated(keep="last")].sort_index()
                closed_df = filter_closed_h1_bars(df, now_utc=now_utc)

    if len(closed_df) < 30 and yahoo_sym in _BINANCE_H1_FALLBACK_MAP:
        b_df, b_live = _fetch_binance_vision_h1(yahoo_sym, now_utc=now_utc)
        if len(b_df) > len(closed_df):
            return b_df, (live_price if live_price is not None else b_live)

    if not yahoo_ok:
        if raw_bytes is None:
            raise RuntimeError(f"Yahoo 1h fetch failed for {yahoo_sym}: {last_err}")
        raise RuntimeError(f"Yahoo 1h empty chart result for {yahoo_sym}")

    return closed_df, live_price


def _bias_label(net_vote_pct: float) -> str:
    if net_vote_pct >= 20.0:
        return "BULL"
    if net_vote_pct <= -20.0:
        return "BEAR"
    return "MIXED"


def _eval_indicator_group(indicators: list[Any], df: pd.DataFrame) -> dict[str, Any]:
    long_c = 0
    short_c = 0
    flat_c = 0
    flips: list[dict[str, Any]] = []
    fam_votes: dict[str, dict[str, int]] = {
        "trend": {"long": 0, "short": 0, "flat": 0},
        "momentum": {"long": 0, "short": 0, "flat": 0},
        "mean_reversion": {"long": 0, "short": 0, "flat": 0},
    }
    signals: dict[str, int] = {}

    for ind in indicators:
        out = ind.run(df)
        s = pd.to_numeric(out["signal"], errors="coerce").fillna(0.0)
        cur = int(round(float(s.iloc[-1]))) if len(s) >= 1 else 0
        prev = int(round(float(s.iloc[-2]))) if len(s) >= 2 else 0
        signals[ind.name] = cur
        if cur > 0:
            long_c += 1
        elif cur < 0:
            short_c += 1
        else:
            flat_c += 1

        fam = INDICATOR_FAMILIES.get(ind.name)
        if fam in fam_votes:
            if cur > 0:
                fam_votes[fam]["long"] += 1
            elif cur < 0:
                fam_votes[fam]["short"] += 1
            else:
                fam_votes[fam]["flat"] += 1

        if len(s) >= 2 and cur != prev:
            flips.append({"indicator": ind.name, "prev": prev, "signal": cur})

    total = max(1, long_c + short_c + flat_c)
    net_pct = round(100.0 * (long_c - short_c) / total, 1)
    return {
        "long_count": long_c,
        "short_count": short_c,
        "flat_count": flat_c,
        "net_vote_pct": net_pct,
        "bias": _bias_label(net_pct),
        "family_votes": fam_votes,
        "flips": flips,
        "signals": signals,
    }


def scan_hourly_symbol(
    sym: str,
    df: pd.DataFrame,
    live_price: float | None = None,
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    """Scan strictly closed, sanity-checked H1 bars with Built-in 20 + Famous 8 TV indicators."""
    cur_now = now_utc or datetime.now(timezone.utc)
    if cur_now.tzinfo is None:
        cur_now = cur_now.replace(tzinfo=timezone.utc)
    closed_df = filter_closed_h1_bars(df, now_utc=cur_now)
    closed_df, sanity_warns = sanitize_h1_bars(closed_df, sym=sym)
    if len(closed_df) < 2:
        raise ValueError(f"{sym}: insufficient closed H1 bars ({len(closed_df)})")

    last_ts = closed_df.index[-1]
    last_dt = last_ts.to_pydatetime()
    if last_dt.tzinfo is None:
        last_dt = last_dt.replace(tzinfo=timezone.utc)
    bkk_dt = last_dt.astimezone(ICT_TZ)
    age_hrs = round(max(0.0, (cur_now - last_dt).total_seconds() / 3600.0), 1)
    market_active = age_hrs <= 2.5

    c_last = float(closed_df["close"].iloc[-1])
    c_prev = float(closed_df["close"].iloc[-2])
    ret_1h = round((c_last / c_prev - 1.0) * 100.0, 2) if c_prev > 0 else 0.0
    ret_24h: float | None = None
    if len(closed_df) >= 25:
        c24 = float(closed_df["close"].iloc[-25])
        if c24 > 0:
            ret_24h = round((c_last / c24 - 1.0) * 100.0, 2)

    atr_s = wilder_atr(closed_df, 14)
    atr_val = float(atr_s.iloc[-1]) if (len(atr_s) and np.isfinite(float(atr_s.iloc[-1]))) else abs(c_last - c_prev)

    builtin_inds = [REGISTRY[name]() for name in BUILTIN_REAL]
    b_res = _eval_indicator_group(builtin_inds, closed_df)

    famous_inds = [cls() for cls in FAMOUS_TV_CLASSES]
    f_res = _eval_indicator_group(famous_inds, closed_df) if famous_inds else None

    return {
        "symbol": sym,
        "is_core": sym in CORE_SYMBOLS,
        "closed_bar_utc": last_dt.isoformat(timespec="seconds"),
        "closed_bar_th": bkk_dt.strftime("%d/%m %H:%M น."),
        "bar_age_hours": age_hrs,
        "market_active": market_active,
        "n_closed_bars": int(len(closed_df)),
        "close": round(c_last, 6),
        "prev_close": round(c_prev, 6),
        "atr14_h1": round(atr_val, 6),
        "ret_1h_pct": ret_1h,
        "ret_24h_pct": ret_24h,
        "live_price": round(float(live_price), 6) if live_price is not None else None,
        "sanity_warnings": sanity_warns,
        "long_count": b_res["long_count"],
        "short_count": b_res["short_count"],
        "flat_count": b_res["flat_count"],
        "net_vote_pct": b_res["net_vote_pct"],
        "bias": b_res["bias"],
        "family_votes": b_res["family_votes"],
        "flips": b_res["flips"],
        "famous_long": f_res["long_count"] if f_res else 0,
        "famous_short": f_res["short_count"] if f_res else 0,
        "famous_flat": f_res["flat_count"] if f_res else 0,
        "famous_net_vote_pct": f_res["net_vote_pct"] if f_res else 0.0,
        "famous_bias": f_res["bias"] if f_res else "—",
        "famous_flips": f_res["flips"] if f_res else [],
    }


def detect_hourly_anomalies(
    symbols_out: dict[str, Any],
    prev_syms: dict[str, Any],
) -> list[dict[str, Any]]:
    """Smart Anomaly Detector (#7): >2x H1 ATR price shocks or >=40% consensus surges."""
    anomalies: list[dict[str, Any]] = []
    for sym, s in symbols_out.items():
        if not s.get("market_active"):
            continue
        atr = float(s.get("atr14_h1") or 0.0)
        move = abs(float(s["close"]) - float(s["prev_close"]))
        if atr > 0.0 and move >= 2.0 * atr:
            anomalies.append({
                "type": "PRICE_SHOCK",
                "symbol": sym,
                "mult_atr": round(move / atr, 2),
                "ret_1h_pct": s["ret_1h_pct"],
                "msg_th": f"⚡ {sym} ขยับแรง {s['ret_1h_pct']:+.2f}% ({move/atr:.1f}× ATR ใน 1 ชม.)",
            })
        prev_s = prev_syms.get(sym) or {}
        if prev_s and s.get("closed_bar_utc") != prev_s.get("closed_bar_utc"):
            delta_v = abs(float(s["net_vote_pct"]) - float(prev_s.get("net_vote_pct") or 0.0))
            if delta_v >= 40.0 or abs(float(s["net_vote_pct"])) >= 75.0:
                anomalies.append({
                    "type": "CONSENSUS_SURGE",
                    "symbol": sym,
                    "net_vote_pct": s["net_vote_pct"],
                    "msg_th": f"🚨 {sym} อินดิเคเตอร์เทคะแนน {s['bias']} แรง ({s['net_vote_pct']:+.0f}%)",
                })
    return anomalies


def check_price_alerts(
    symbols_out: dict[str, Any],
    cur_now: datetime,
    root: Path = ROOT,
) -> list[dict[str, Any]]:
    """Evaluate active price targets in `data/collect/price_alerts.json` (Item #8)."""
    pa_path = root / "data" / "collect" / "price_alerts.json"
    if not pa_path.exists():
        return []
    try:
        data = json.loads(pa_path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return []
    alerts = data.get("alerts") or []
    triggered_now: list[dict[str, Any]] = []
    dirty = False
    now_iso = cur_now.isoformat(timespec="seconds")

    for al in alerts:
        if al.get("triggered_utc"):
            continue
        sym = str(al.get("symbol") or "").upper()
        srow = symbols_out.get(sym)
        if not srow:
            continue
        px = float(srow.get("live_price") or srow["close"])
        target = float(al["target_price"])
        direction = str(al.get("direction") or "above").lower()
        hit = (px >= target) if direction == "above" else (px <= target)
        if hit:
            al["triggered_utc"] = now_iso
            al["triggered_price"] = round(px, 6)
            triggered_now.append(dict(al))
            dirty = True

    if dirty:
        data["updated_utc"] = now_iso
        pa_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return triggered_now


def _load_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        s = raw.strip()
        if not s:
            continue
        try:
            rows.append(json.loads(s))
        except Exception:                                        # noqa: BLE001
            continue
    return rows


def update_and_grade_h1_journal(
    root: Path,
    symbols_out: dict[str, Any],
    bars_by_sym: dict[str, pd.DataFrame],
    cur_now: datetime,
) -> dict[str, Any]:
    """Append forward H1 consensus records & grade 1h/4h/24h outcomes (Item #23)."""
    j_path = root / "data" / "indicator_alerts" / "h1_journal.jsonl"
    j_path.parent.mkdir(parents=True, exist_ok=True)
    entries = _load_jsonl(j_path)
    seen_ids = {str(e.get("entry_id")) for e in entries}

    # Latest bias tracked per symbol to avoid duplicate logs when bias stayed unchanged
    last_bias: dict[str, str] = {}
    for e in entries:
        last_bias[str(e.get("symbol"))] = str(e.get("bias"))

    now_iso = cur_now.isoformat(timespec="seconds")
    new_cnt = 0
    dirty = False

    for sym, s in symbols_out.items():
        if not s.get("is_core") or not s.get("market_active"):
            continue
        bias = str(s.get("bias") or "MIXED")
        if bias not in ("BULL", "BEAR"):
            continue
        if last_bias.get(sym) == bias:
            continue
        ev_type = "INIT_H1" if sym not in last_bias else "H1_FLIP"
        eid = f"{s['closed_bar_utc']}|{sym}|{bias}"
        if eid in seen_ids:
            continue
        entries.append({
            "entry_id": eid,
            "event_type": ev_type,
            "symbol": sym,
            "indicator": f"h1_{bias.lower()}",
            "bias": bias,
            "signal": 1 if bias == "BULL" else -1,
            "signal_bar_utc": s["closed_bar_utc"],
            "signal_close": float(s["close"]),
            "logged_utc": now_iso,
            "evaluations": {},
        })
        seen_ids.add(eid)
        last_bias[sym] = bias
        new_cnt += 1
        dirty = True

    horizons = (1, 4, 24)
    newly_graded = 0
    for e in entries:
        sym = str(e.get("symbol") or "")
        df = bars_by_sym.get(sym)
        if df is None or df.empty:
            continue
        ts_list = [t.isoformat(timespec="seconds") for t in df.index.to_pydatetime()]
        ts_pos = {ts: i for i, ts in enumerate(ts_list)}
        t = ts_pos.get(str(e.get("signal_bar_utc")))
        if t is None or (t + 1) >= len(df):
            continue
        entry_open = float(df["open"].iloc[t + 1])
        if entry_open <= 0:
            continue
        cm = cost_model_for_symbol(sym, allow_short=True)
        rt_cost = 2.0 * cm.one_way_cost
        sig = float(e["signal"])
        evals = e.setdefault("evaluations", {})

        for hb in horizons:
            hk = f"{hb}h"
            if hk in evals:
                continue
            exit_idx = t + 1 + hb
            if exit_idx >= len(df):
                continue
            exit_open = float(df["open"].iloc[exit_idx])
            win = df.iloc[t + 1 : exit_idx]
            hi_w = float(win["high"].max()) if len(win) else entry_open
            lo_w = float(win["low"].min()) if len(win) else entry_open
            if sig > 0:
                mae = (lo_w / entry_open - 1.0) * 100.0
                mfe = (hi_w / entry_open - 1.0) * 100.0
            else:
                mae = (1.0 - hi_w / entry_open) * 100.0
                mfe = (1.0 - lo_w / entry_open) * 100.0

            gross_ret = sig * (exit_open / entry_open - 1.0)
            net_ret = gross_ret - rt_cost
            evals[hk] = {
                "exit_bar_utc": ts_list[exit_idx],
                "entry_open": round(entry_open, 6),
                "exit_open": round(exit_open, 6),
                "net_ret_pct": round(net_ret * 100.0, 4),
                "mae_pct": round(min(0.0, mae), 3),
                "mfe_pct": round(max(0.0, mfe), 3),
                "hit": bool(net_ret > 0.0),
                "graded_utc": now_iso,
            }
            newly_graded += 1
            dirty = True

    if dirty:
        tmp = j_path.with_suffix(".jsonl.tmp")
        tmp.write_text(
            "\n".join(json.dumps(x, ensure_ascii=False) for x in entries) + ("\n" if entries else ""),
            encoding="utf-8",
        )
        tmp.replace(j_path)

    by_h: dict[str, Any] = {}
    for hb in horizons:
        hk = f"{hb}h"
        evs = [e["evaluations"][hk] for e in entries if hk in (e.get("evaluations") or {})]
        if evs:
            by_h[hk] = {
                "n_graded": len(evs),
                "n_pending": max(0, len(entries) - len(evs)),
                "hit_rate_pct": round(float(100.0 * np.mean([1.0 if x["hit"] else 0.0 for x in evs])), 1),
                "avg_net_ret_pct": round(float(np.mean([float(x["net_ret_pct"]) for x in evs])), 3),
            }
        else:
            by_h[hk] = {"n_graded": 0, "n_pending": len(entries), "hit_rate_pct": None, "avg_net_ret_pct": None}

    return {
        "total_entries": len(entries),
        "new_entries": new_cnt,
        "newly_graded": newly_graded,
        "by_horizon": by_h,
    }


def format_telegram_h1_audit(root: Path = ROOT) -> str:
    """Format H1 Forward Self-Audit 1h/4h/24h scorecard (#23)."""
    snap = _load_json_opt(root / "data" / "indicator_alerts" / "hourly_snapshot.json") or {}
    sc = snap.get("h1_scorecard") or {}
    lines = [
        f"⏱️ ผลตรวจความแม่นยำกราฟ H1 (1h / 4h / 24h) ({snap.get('generated_th', '?')})",
        "⚠️ PAPER / OBSERVATION ONLY — บันทึกตอนปิดแท่ง H1 และตรวจที่ราคาเปิดแท่งถัดไป + หักค่าธรรมเนียม",
        f"• รอบที่บันทึกสะสม: {sc.get('total_entries', 0)} สัญญาณ (ใหม่รอบนี้ +{sc.get('new_entries', 0)})",
        "",
    ]
    by_h = sc.get("by_horizon") or {}
    for hk in ("1h", "4h", "24h"):
        st = by_h.get(hk) or {}
        hr = f"{st['hit_rate_pct']:.1f}%" if st.get("hit_rate_pct") is not None else "รอครบชั่วโมง"
        av = f"{st['avg_net_ret_pct']:+.3f}%" if st.get("avg_net_ret_pct") is not None else "—"
        lines.append(f"• ระยะ {hk}: ตรวจแล้ว {st.get('n_graded', 0)} (รอ {st.get('n_pending', 0)}) | แม่น {hr} | เฉลี่ย {av}")
    return "\n".join(lines)


def _load_json_opt(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return None


def _df_to_cache_records(df: pd.DataFrame, max_bars: int = 72) -> list[dict[str, Any]]:
    tail = df.tail(max_bars)
    out = []
    for ts, r in tail.iterrows():
        dt_s = ts.to_pydatetime()
        if dt_s.tzinfo is None:
            dt_s = dt_s.replace(tzinfo=timezone.utc)
        out.append({
            "t": dt_s.isoformat(timespec="seconds"),
            "o": round(float(r["open"]), 6),
            "h": round(float(r["high"]), 6),
            "l": round(float(r["low"]), 6),
            "c": round(float(r["close"]), 6),
            "v": round(float(r["volume"]), 2) if "volume" in tail and np.isfinite(float(r["volume"])) else 0.0,
        })
    return out


def run_hourly_pulse(
    root: Path = ROOT,
    out_json: Path | None = None,
    fetch_fn: Callable[[str, datetime], tuple[pd.DataFrame, float | None]] | None = None,
    now_utc: datetime | None = None,
    assets: tuple[tuple[str, str], ...] = HOURLY_ASSETS,
) -> dict[str, Any]:
    """Fetch closed H1 bars across Core+Extended assets, scan 20+8, check alerts, grade H1 journal."""
    cur_now = now_utc or datetime.now(timezone.utc)
    if cur_now.tzinfo is None:
        cur_now = cur_now.replace(tzinfo=timezone.utc)
    bkk_now = cur_now.astimezone(ICT_TZ)

    target_json = out_json or (root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    prev_snap = _load_json_opt(target_json) or {}
    prev_syms = prev_snap.get("symbols") or {}

    symbols_out: dict[str, Any] = {}
    bars_by_sym: dict[str, pd.DataFrame] = {}
    cache_payload: dict[str, list[dict[str, Any]]] = {}
    updated_symbols: list[str] = []
    warnings: list[str] = []

    for sym, ysym in assets:
        try:
            if fetch_fn is not None:
                df, lp = fetch_fn(ysym, cur_now)
            else:
                df, lp = fetch_hourly_ohlc(ysym, range_str="60d", now_utc=cur_now)
            closed_clean = filter_closed_h1_bars(df, now_utc=cur_now)
            closed_clean, sw = sanitize_h1_bars(closed_clean, sym=sym)
            warnings.extend(sw)
            row = scan_hourly_symbol(sym, closed_clean, live_price=lp, now_utc=cur_now)
            symbols_out[sym] = row
            bars_by_sym[sym] = closed_clean
            cache_payload[sym] = _df_to_cache_records(closed_clean, max_bars=72)
            prev_bar = (prev_syms.get(sym) or {}).get("closed_bar_utc")
            if row["closed_bar_utc"] != prev_bar:
                updated_symbols.append(sym)
        except Exception as exc:                                # noqa: BLE001
            warnings.append(f"{sym}: {exc}")

    if not symbols_out:
        raise RuntimeError(f"All {len(assets)} hourly symbols failed: {'; '.join(warnings)}")

    anomalies = detect_hourly_anomalies(symbols_out, prev_syms)
    triggered_alerts = check_price_alerts(symbols_out, cur_now, root=root)
    h1_scorecard = update_and_grade_h1_journal(root, symbols_out, bars_by_sym, cur_now)

    cache_path = target_json.parent / "hourly_bars_cache.json"
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(
        json.dumps({"updated_utc": cur_now.isoformat(timespec="seconds"), "symbols": cache_payload}, ensure_ascii=False),
        encoding="utf-8",
    )

    snapshot: dict[str, Any] = {
        "schema_version": "1.1",
        "generated_utc": cur_now.isoformat(timespec="seconds"),
        "generated_th": bkk_now.strftime("%Y-%m-%d %H:%M น."),
        "disclaimer": "PAPER / OBSERVATION ONLY — Closed H1 Bars Only",
        "quiet_night": is_thai_quiet_hours(cur_now),
        "updated_symbols": updated_symbols,
        "anomalies": anomalies,
        "triggered_alerts": triggered_alerts,
        "h1_scorecard": h1_scorecard,
        "warnings": warnings,
        "symbols": symbols_out,
    }
    target_json.parent.mkdir(parents=True, exist_ok=True)
    target_json.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")
    return snapshot


def _fmt_px(px: float) -> str:
    if px >= 1000:
        return f"{px:,.0f}"
    if px >= 10:
        return f"{px:,.2f}"
    return f"{px:.4f}"


def _bias_emoji(bias: str) -> str:
    if bias == "BULL":
        return "🟢BULL"
    if bias == "BEAR":
        return "🔴BEAR"
    return "⚪MIXED"


def _side_th(sig: int) -> str:
    if sig > 0:
        return "LONG"
    if sig < 0:
        return "SHORT"
    return "FLAT"


def format_telegram_hourly(snap: dict[str, Any]) -> str:
    """Format compact mobile-friendly Thai Hourly H1 Pulse message."""
    syms = snap.get("symbols") or {}
    upd = snap.get("updated_symbols") or []
    trig = snap.get("triggered_alerts") or []
    anom = snap.get("anomalies") or []
    lines = [
        f"⏱️ ALINA Hourly H1 Pulse ({snap.get('generated_th', '?')})",
        "⚠️ PAPER / OBSERVATION ONLY (คำนวณจากแท่ง H1 ที่ปิดแล้วเท่านั้น)",
    ]
    if trig:
        lines.append("")
        for al in trig:
            lines.append(
                f"🎯 แจ้งเตือนราคาถึงเป้า! {al['symbol']} @ {_fmt_px(al.get('triggered_price', al['target_price']))} "
                f"(เป้า {al['direction']} {_fmt_px(al['target_price'])})"
            )
    if anom:
        for an in anom[:3]:
            lines.append(an["msg_th"])

    if upd:
        lines.append(f"🆕 แท่ง H1 ใหม่เพิ่งปิด: {', '.join(upd[:8])}")
    lines.append("")

    flip_lines: list[str] = []
    ext_parts: list[str] = []
    for sym, s in syms.items():
        if not s.get("is_core", True) and sym not in CORE_SYMBOLS:
            ext_parts.append(f"{sym} {_fmt_px(s['close'])} ({s['ret_1h_pct']:+.2f}% · {s['bias']})")
            continue
        status_note = s.get("closed_bar_th", "?") if s.get("market_active") else f"ตลาดปิด ({s.get('closed_bar_th', '?')})"
        r24 = f", 24h {s['ret_24h_pct']:+.2f}%" if s.get("ret_24h_pct") is not None else ""
        lines.append(
            f"• {sym} @ {_fmt_px(s['close'])} ({s['ret_1h_pct']:+.2f}%{r24})\n"
            f"  20ตัว: {_bias_emoji(s['bias'])} ({s['net_vote_pct']:+.0f}% · L{s['long_count']}/S{s['short_count']}/F{s['flat_count']}) | "
            f"TVดัง: {s.get('famous_bias', '—')} ({s.get('famous_net_vote_pct', 0):+.0f}%) | {status_note}"
        )
        if s.get("market_active"):
            for fl in (s.get("flips") or []):
                flip_lines.append(f"  - {sym} · {fl['indicator']}: {_side_th(fl['prev'])} → {_side_th(fl['signal'])}")
            for fl in (s.get("famous_flips") or []):
                flip_lines.append(f"  - {sym} · [TV] {fl['indicator']}: {_side_th(fl['prev'])} → {_side_th(fl['signal'])}")

    if ext_parts:
        lines.append("")
        lines.append("🌏 สินทรัพย์เสริม (ไทย/หุ้นเทค): " + " | ".join(ext_parts))

    if flip_lines:
        lines.append("")
        lines.append(f"🔔 พลิกฝั่งรอบ H1 ล่าสุด ({len(flip_lines)} ตัว):")
        lines.extend(flip_lines[:6])
        if len(flip_lines) > 6:
            lines.append(f"  ... และอีก {len(flip_lines) - 6} ตัว")
    else:
        lines.append("\n✅ ไม่มีตัวพลิกฝั่งในแท่ง H1 ล่าสุดของตลาดหลักที่เปิดอยู่")

    warns = snap.get("warnings") or []
    if warns:
        lines.append(f"\n⚠️ หมายเหตุ: {'; '.join(warns[:2])}")
    lines.append("\n👆 แตะ /simple (ภาษาคน) หรือ /chart BTC (รูปกราฟ) ด้านล่างได้เลย")
    return "\n".join(lines)


def send_hourly_telegram(
    token: str,
    chat_id: str,
    snap: dict[str, Any],
    quiet_night: bool = True,
) -> dict[str, Any]:
    """Push Thai Hourly Pulse message to Telegram with compact follow-up inline buttons."""
    reply_markup: dict[str, Any] | None = None
    try:
        from scripts.telegram_bot import QUICK_FOLLOWUP_INLINE  # noqa: E402
        reply_markup = QUICK_FOLLOWUP_INLINE
    except Exception:                                            # noqa: BLE001
        reply_markup = None

    text = format_telegram_hourly(snap)
    silent = bool(quiet_night and is_thai_quiet_hours() and not snap.get("triggered_alerts"))
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "text": text[:4000],
        "disable_notification": silent,
    }
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Hourly Closed-H1 Pulse & Self-Audit")
    ap.add_argument("--send", action="store_true", help="Push hourly summary to Telegram")
    ap.add_argument("--dry-run", action="store_true", help="Build snapshot and print preview without Telegram push")
    ap.add_argument("--quiet-night", action="store_true", help="Mute notification chime 23:00-06:59 ICT")
    ap.add_argument("--if-new-bar", action="store_true", help="Send only if >=1 symbol closed a new H1 bar or alert fired")
    ap.add_argument("--force-send", action="store_true", help="Send even if no new closed H1 bar")
    args = ap.parse_args(argv)

    snap = run_hourly_pulse(root=ROOT)
    upd = snap.get("updated_symbols") or []
    trig = snap.get("triggered_alerts") or []
    anom = snap.get("anomalies") or []
    print(
        f"HOURLY PULSE OK: symbols={len(snap['symbols'])} updated={len(upd)} "
        f"triggered_alerts={len(trig)} anomalies={len(anom)} warnings={len(snap.get('warnings') or [])} "
        f"th={snap['generated_th']}"
    )

    if args.dry_run or not args.send:
        if args.dry_run:
            print("\n=== HOURLY DRY RUN ===")
            print(format_telegram_hourly(snap))
        return 0

    if args.if_new_bar and not args.force_send and not upd and not trig and not anom:
        print("No new closed H1 bars or alerts — skipping Telegram push cleanly.")
        return 0

    token = _cfg("TELEGRAM_BOT_TOKEN", "telegram_token")
    chat_id = _cfg("TELEGRAM_CHAT_ID", "telegram_chat_id")
    if not token or not chat_id:
        print("Telegram secrets not configured — skipping push cleanly.")
        return 0

    send_hourly_telegram(token, chat_id, snap, quiet_night=args.quiet_night)
    print(f"Telegram hourly pulse sent (quiet_night={args.quiet_night and is_thai_quiet_hours()}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
