#!/usr/bin/env python3
"""Hourly H1 Closed-Bar Pulse & Telegram Updater for ALINA Market Lab (฿0, Zero Repaint).

Rules:
  - Strictly strips any forming or mid-hour partial candle (`bar_ts + 1h <= now_utc`) so every
    indicator runs ONLY on completed H1 bars.
  - Scans all 20 built-in causal indicators + 8 Famous Open-Source TV indicators across
    SPY, BTC, ETH, EURUSD, GOLD.
  - Supports `--quiet-night` to deliver messages silently (`disable_notification=True`)
    during Thai sleeping hours (23:00-06:59 ICT / UTC+7).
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

from alina_indicator_harness.ensemble import INDICATOR_FAMILIES  # noqa: E402
from alina_indicator_harness.indicators import BUILTIN_REAL, REGISTRY  # noqa: E402

try:
    from my_indicators.famous_open_source_tv import FAMOUS_TV_CLASSES  # noqa: E402
except Exception:                                                # noqa: BLE001
    FAMOUS_TV_CLASSES = ()

ICT_TZ = timezone(timedelta(hours=7))
UA = {"User-Agent": "Mozilla/5.0 (ALINA H1 Pulse)"}

HOURLY_ASSETS: tuple[tuple[str, str], ...] = (
    ("SPY", "SPY"),
    ("BTC", "BTC-USD"),
    ("ETH", "ETH-USD"),
    ("EURUSD", "EURUSD=X"),
    ("GOLD", "GC=F"),
)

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


def fetch_hourly_ohlc(
    yahoo_sym: str,
    range_str: str = "60d",
    now_utc: datetime | None = None,
) -> tuple[pd.DataFrame, float | None]:
    """Fetch 1h bars from Yahoo Finance and return `(closed_ohlc_df, live_price)`."""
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
    if raw_bytes is None:
        raise RuntimeError(f"Yahoo 1h fetch failed for {yahoo_sym}: {last_err}")

    payload = json.loads(raw_bytes.decode("utf-8"))
    res_list = (payload.get("chart") or {}).get("result") or []
    if not res_list:
        raise RuntimeError(f"Yahoo 1h empty chart result for {yahoo_sym}")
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

    if not rows:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"]), live_price

    df = pd.DataFrame(rows).set_index("ts")
    df = df[~df.index.duplicated(keep="last")].sort_index()
    closed_df = filter_closed_h1_bars(df, now_utc=now_utc)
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
    """Scan strictly closed H1 bars for one symbol with Built-in 20 + Famous 8 TV indicators."""
    cur_now = now_utc or datetime.now(timezone.utc)
    if cur_now.tzinfo is None:
        cur_now = cur_now.replace(tzinfo=timezone.utc)
    closed_df = filter_closed_h1_bars(df, now_utc=cur_now)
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

    builtin_inds = [REGISTRY[name]() for name in BUILTIN_REAL]
    b_res = _eval_indicator_group(builtin_inds, closed_df)

    famous_inds = [cls() for cls in FAMOUS_TV_CLASSES]
    f_res = _eval_indicator_group(famous_inds, closed_df) if famous_inds else None

    return {
        "symbol": sym,
        "closed_bar_utc": last_dt.isoformat(timespec="seconds"),
        "closed_bar_th": bkk_dt.strftime("%d/%m %H:%M น."),
        "bar_age_hours": age_hrs,
        "market_active": market_active,
        "n_closed_bars": int(len(closed_df)),
        "close": round(c_last, 6),
        "prev_close": round(c_prev, 6),
        "ret_1h_pct": ret_1h,
        "ret_24h_pct": ret_24h,
        "live_price": round(float(live_price), 6) if live_price is not None else None,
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


def _load_json_opt(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return None


def run_hourly_pulse(
    root: Path = ROOT,
    out_json: Path | None = None,
    fetch_fn: Callable[[str, datetime], tuple[pd.DataFrame, float | None]] | None = None,
    now_utc: datetime | None = None,
    assets: tuple[tuple[str, str], ...] = HOURLY_ASSETS,
) -> dict[str, Any]:
    """Fetch closed H1 bars across tracked symbols, scan 20+8 indicators, save JSON snapshot."""
    cur_now = now_utc or datetime.now(timezone.utc)
    if cur_now.tzinfo is None:
        cur_now = cur_now.replace(tzinfo=timezone.utc)
    bkk_now = cur_now.astimezone(ICT_TZ)

    target_json = out_json or (root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    prev_snap = _load_json_opt(target_json) or {}
    prev_syms = prev_snap.get("symbols") or {}

    symbols_out: dict[str, Any] = {}
    updated_symbols: list[str] = []
    warnings: list[str] = []

    for sym, ysym in assets:
        try:
            if fetch_fn is not None:
                df, lp = fetch_fn(ysym, cur_now)
            else:
                df, lp = fetch_hourly_ohlc(ysym, range_str="60d", now_utc=cur_now)
            row = scan_hourly_symbol(sym, df, live_price=lp, now_utc=cur_now)
            symbols_out[sym] = row
            prev_bar = (prev_syms.get(sym) or {}).get("closed_bar_utc")
            if row["closed_bar_utc"] != prev_bar:
                updated_symbols.append(sym)
        except Exception as exc:                                # noqa: BLE001
            warnings.append(f"{sym}: {exc}")

    if not symbols_out:
        raise RuntimeError(f"All {len(assets)} hourly symbols failed: {'; '.join(warnings)}")

    snapshot: dict[str, Any] = {
        "schema_version": "1.0",
        "generated_utc": cur_now.isoformat(timespec="seconds"),
        "generated_th": bkk_now.strftime("%Y-%m-%d %H:%M น."),
        "disclaimer": "PAPER / OBSERVATION ONLY — Closed H1 Bars Only",
        "quiet_night": is_thai_quiet_hours(cur_now),
        "updated_symbols": updated_symbols,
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
    """Format compact 1-screen Thai Hourly H1 Pulse message."""
    syms = snap.get("symbols") or {}
    upd = snap.get("updated_symbols") or []
    lines = [
        f"⏱️ ALINA Hourly H1 Pulse ({snap.get('generated_th', '?')})",
        "⚠️ PAPER / OBSERVATION ONLY (คำนวณจากแท่ง H1 ที่ปิดแล้วเท่านั้น)",
    ]
    if upd:
        lines.append(f"🆕 แท่ง H1 ใหม่เพิ่งปิด: {', '.join(upd)}")
    lines.append("")

    flip_lines: list[str] = []
    for sym, s in syms.items():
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

    if flip_lines:
        lines.append("")
        lines.append(f"🔔 พลิกฝั่งรอบ H1 ล่าสุด ({len(flip_lines)} ตัว):")
        lines.extend(flip_lines[:8])
        if len(flip_lines) > 8:
            lines.append(f"  ... และอีก {len(flip_lines) - 8} ตัว")
    else:
        lines.append("\n✅ ไม่มีตัวพลิกฝั่งในแท่ง H1 ล่าสุดของตลาดที่เปิดอยู่")

    warns = snap.get("warnings") or []
    if warns:
        lines.append(f"\n⚠️ ดึงไม่สำเร็จชั่วคราว: {'; '.join(warns[:2])}")
    lines.append("\n👆 กดปุ่มลัดด้านล่างเพื่อดูรายละเอียดเพิ่มได้เลย")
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
    silent = bool(quiet_night and is_thai_quiet_hours())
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
    ap = argparse.ArgumentParser(description="ALINA Hourly Closed-H1 Pulse & Telegram Updater")
    ap.add_argument("--send", action="store_true", help="Push hourly summary to Telegram")
    ap.add_argument("--dry-run", action="store_true", help="Build snapshot and print preview without Telegram push")
    ap.add_argument("--quiet-night", action="store_true", help="Mute notification chime 23:00-06:59 ICT")
    ap.add_argument("--if-new-bar", action="store_true", help="Send only if >=1 symbol closed a new H1 bar")
    ap.add_argument("--force-send", action="store_true", help="Send even if no new closed H1 bar")
    args = ap.parse_args(argv)

    snap = run_hourly_pulse(root=ROOT)
    upd = snap.get("updated_symbols") or []
    print(
        f"HOURLY PULSE OK: symbols={len(snap['symbols'])} updated={upd} "
        f"warnings={len(snap.get('warnings') or [])} th={snap['generated_th']}"
    )

    if args.dry_run or not args.send:
        if args.dry_run:
            print("\n=== HOURLY DRY RUN ===")
            print(format_telegram_hourly(snap))
        return 0

    if args.if_new_bar and not args.force_send and not upd:
        print("No new closed H1 bars since last snapshot — skipping Telegram push cleanly.")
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
