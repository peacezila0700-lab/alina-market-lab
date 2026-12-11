#!/usr/bin/env python3
"""ALINA Pro v5 Pillar 3: Sector rotation, squeeze radar, divergences, VPVR, anchored VWAP,
FVG / liquidity sweeps, countdowns and priority smart alerts. Output: data/pro/screener_structure.json(.gz)."""
from __future__ import annotations

import gzip
import json
import math
import os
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

from alina_indicator_harness.core import load_ohlc  # noqa: E402

OUT_PATH = ROOT / "data" / "pro" / "screener_structure.json"
SECTORS = {
    "Crypto": ["BTC", "ETH", "COIN", "MSTR"],
    "US Tech & AI Stocks": ["NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "AMD", "PLTR", "QQQ"],
    "Equity Indices": ["SP500", "NASDAQ100", "DAX", "FTSE", "NIKKEI", "HSI", "SET_TH"],
    "Metals": ["GOLD", "SILVER", "PLATINUM", "COPPER"],
    "Energy": ["WTI", "NATGAS"],
    "Bonds": ["TLT", "IEF"],
    "FX": ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "DXY"],
    "Agri": ["CORN", "WHEAT"],
}
FOCUS = ("BTC", "ETH", "GOLD", "SPY", "EURUSD", "NVDA", "TSLA", "AAPL", "MSFT", "GOOGL", "AMZN", "META")


def _load(root: Path, sym: str) -> pd.DataFrame:
    p = root / "data" / "universe" / f"{sym}.csv"
    if p.exists():
        try:
            df = load_ohlc(p)
            if not df.empty:
                return df
        except Exception:  # noqa: BLE001
            pass
    ap = root / "data" / "indicator_alerts" / "indicator_arena.json"
    if ap.exists():
        try:
            arena = json.loads(ap.read_text(encoding="utf-8"))
            blk = (arena.get("by_asset") or {}).get(sym) or {}
            dates = blk.get("dates") or []
            closes = blk.get("closes") or []
            if len(dates) >= 30 and len(dates) == len(closes):
                idx = pd.to_datetime(dates, utc=True)
                c = pd.Series(closes, index=idx, dtype=float)
                o = c.shift(1).bfill()
                df_close_only = pd.DataFrame({"open": o, "high": np.maximum(o, c), "low": np.minimum(o, c), "close": c}, index=idx)
                df_close_only.attrs["has_real_ohlc"] = False
                return df_close_only
        except Exception:  # noqa: BLE001
            pass
    return pd.DataFrame()


def _ret(c: pd.Series, n: int) -> float | None:
    if len(c) <= n:
        return None
    return float((c.iloc[-1] / c.iloc[-1 - n] - 1.0) * 100.0)


def sector_rotation(frames: dict[str, pd.DataFrame]) -> dict[str, Any]:
    spy = frames.get("SPY", pd.DataFrame())
    btc = frames.get("BTC", pd.DataFrame())
    rows = []
    for sec, syms in SECTORS.items():
        for s in syms:
            df = frames.get(s)
            if df is None or df.empty:
                continue
            c = df["close"].astype(float)
            r20, r60 = _ret(c, 20), _ret(c, 60)
            if r20 is None or r60 is None:
                continue
            rs_spy = rs_btc = None
            if not spy.empty and _ret(spy["close"], 20) is not None:
                rs_spy = round(r20 - _ret(spy["close"], 20), 2)
            if not btc.empty and _ret(btc["close"], 20) is not None:
                rs_btc = round(r20 - _ret(btc["close"], 20), 2)
            rows.append({"sector": sec, "symbol": s, "ret_20d_pct": round(r20, 2), "ret_60d_pct": round(r60, 2),
                         "rs_vs_spy_20d": rs_spy, "rs_vs_btc_20d": rs_btc})
    by_sec: dict[str, list[float]] = {}
    for r in rows:
        by_sec.setdefault(r["sector"], []).append(r["ret_20d_pct"])
    ranking = sorted(({"sector": k, "avg_ret_20d_pct": round(float(np.mean(v)), 2), "n": len(v)} for k, v in by_sec.items()),
                     key=lambda x: x["avg_ret_20d_pct"], reverse=True)
    return {"sector_ranking": ranking, "assets": rows}


def squeeze_radar(frames: dict[str, pd.DataFrame]) -> list[dict[str, Any]]:
    out = []
    for s, df in frames.items():
        if len(df) < 130:
            continue
        r = df["close"].astype(float).pct_change()
        v20 = float(r.tail(20).std() * math.sqrt(252) * 100)
        v60 = float(r.tail(60).std() * math.sqrt(252) * 100)
        hist = r.rolling(20).std().dropna().tail(250) * math.sqrt(252) * 100
        pct = float((hist < v20).mean() * 100) if len(hist) else 50.0
        out.append({"symbol": s, "vol_20d_pct": round(v20, 1), "vol_60d_pct": round(v60, 1),
                    "ratio": round(v20 / max(v60, 1e-9), 2), "vol_percentile_1y": round(pct, 1),
                    "squeeze": bool(pct <= 15.0 and v20 < v60)})
    out.sort(key=lambda x: x["vol_percentile_1y"])
    return out[:12]


def _rsi(c: pd.Series, n: int = 14) -> pd.Series:
    d = c.diff()
    g = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    l = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return (100 - 100 / (1 + g / l.replace(0, np.nan))).fillna(50)


def rsi_divergence(df: pd.DataFrame, look: int = 30, k: int = 3) -> str:
    """Confirmed swing pivots only (k bars each side) -> causal."""
    c = df["close"].astype(float).tail(look + k + 5).reset_index(drop=True)
    rsi = _rsi(df["close"].astype(float)).tail(len(c)).reset_index(drop=True)
    lows, highs = [], []
    for i in range(k, len(c) - k):
        w = c.iloc[i - k:i + k + 1]
        if c.iloc[i] == w.min():
            lows.append(i)
        if c.iloc[i] == w.max():
            highs.append(i)
    if len(lows) >= 2 and c[lows[-1]] < c[lows[-2]] and rsi[lows[-1]] > rsi[lows[-2]]:
        return "BULLISH"
    if len(highs) >= 2 and c[highs[-1]] > c[highs[-2]] and rsi[highs[-1]] < rsi[highs[-2]]:
        return "BEARISH"
    return "NONE"


def vpvr(df: pd.DataFrame, bins: int = 24, look: int = 120) -> dict[str, Any]:
    sub = df.tail(look)
    lo, hi = float(sub["low"].min()), float(sub["high"].max())
    if hi <= lo:
        return {}
    edges = np.linspace(lo, hi, bins + 1)
    vol = np.zeros(bins)
    has_v = "volume" in sub and float(sub["volume"].fillna(0).sum()) > 0
    for _, r in sub.iterrows():
        w = float(r["volume"]) if has_v and np.isfinite(r["volume"]) else 1.0
        a = int(np.clip(np.searchsorted(edges, r["low"], side="right") - 1, 0, bins - 1))
        b = int(np.clip(np.searchsorted(edges, r["high"], side="right") - 1, 0, bins - 1))
        vol[a:b + 1] += w / (b - a + 1)
    poc_i = int(np.argmax(vol))
    order, acc, tot = [poc_i], vol[poc_i], vol.sum()
    l, r_ = poc_i - 1, poc_i + 1
    while acc < 0.7 * tot and (l >= 0 or r_ < bins):
        lv = vol[l] if l >= 0 else -1
        rv = vol[r_] if r_ < bins else -1
        if lv >= rv:
            acc += lv; order.append(l); l -= 1
        else:
            acc += rv; order.append(r_); r_ += 1
    mid = lambda i: float((edges[i] + edges[i + 1]) / 2)  # noqa: E731
    val, vah = float(edges[min(order)]), float(edges[max(order) + 1])
    poc = mid(poc_i)
    val, vah = min(val, poc), max(vah, poc)
    return {"poc": round(poc, 4), "val": round(val, 4), "vah": round(vah, 4), "volume_weighted": bool(has_v),
            "profile": [round(float(v / vol.max()), 3) for v in vol]}


def anchored_vwaps(df: pd.DataFrame) -> dict[str, Any]:
    sub = df.tail(120)
    tp = (sub["high"] + sub["low"] + sub["close"]) / 3
    w = sub["volume"].fillna(0) if "volume" in sub and float(sub["volume"].fillna(0).sum()) > 0 else pd.Series(1.0, index=sub.index)
    now_utc = datetime.now(timezone.utc)
    q_month = ((now_utc.month - 1) // 3) * 3 + 1
    q_ts = pd.Timestamp(now_utc.replace(month=q_month, day=1, hour=0, minute=0, second=0, microsecond=0))
    q_match = sub.index[sub.index >= q_ts]
    anchors = {
        "swing_low": sub["low"].idxmin(),
        "swing_high": sub["high"].idxmax(),
        "quarter_start": q_match[0] if len(q_match) > 0 else sub.index[0],
    }
    out = {}
    for name, ts in anchors.items():
        m = sub.index >= ts
        out[name] = {"anchor": str(ts)[:10], "vwap": round(float((tp[m] * w[m]).sum() / max(float(w[m].sum()), 1e-9)), 4)}
    return out


def fvg_and_sweeps(df: pd.DataFrame, look: int = 60) -> dict[str, Any]:
    sub = df.tail(look).reset_index()
    h, l, c = sub["high"].values, sub["low"].values, sub["close"].values
    fvgs = []
    for i in range(2, len(sub)):
        if l[i] > h[i - 2]:
            fvgs.append({"type": "BULL", "date": str(sub.iloc[i - 1, 0])[:10], "lo": round(float(h[i - 2]), 4), "hi": round(float(l[i]), 4)})
        elif h[i] < l[i - 2]:
            fvgs.append({"type": "BEAR", "date": str(sub.iloc[i - 1, 0])[:10], "lo": round(float(h[i]), 4), "hi": round(float(l[i - 2]), 4)})
    open_f = [f for f in fvgs if not (f["lo"] <= c[-1] <= f["hi"]) and
              ((f["type"] == "BULL" and c[-1] > f["hi"]) or (f["type"] == "BEAR" and c[-1] < f["lo"]))]
    sweep = "NONE"
    if len(sub) > 22:
        pri_hi, pri_lo = h[-21:-1].max(), l[-21:-1].min()
        if h[-1] > pri_hi and c[-1] < pri_hi:
            sweep = "BUY_SIDE_SWEEP_BEARISH"
        elif l[-1] < pri_lo and c[-1] > pri_lo:
            sweep = "SELL_SIDE_SWEEP_BULLISH"
    return {"open_fvgs": open_f[-3:], "n_fvg_60d": len(fvgs), "last_bar_sweep": sweep}


def _macro_countdown(root: Path) -> list[dict[str, Any]]:
    try:
        brief = json.loads((root / "briefs" / "latest.json").read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return []
    now = datetime.now(timezone.utc).date()
    out = []
    for ev in brief.get("scheduled_events") or []:
        raw = str(ev.get("date") or ev.get("when") or "")[:10]
        try:
            d = datetime.strptime(raw, "%Y-%m-%d").date()
        except ValueError:
            continue
        days = (d - now).days
        if 0 <= days <= 14:
            out.append({"event": str(ev.get("event") or ev.get("name") or ev.get("title") or "event")[:80], "date": raw, "days": days})
    return sorted(out, key=lambda x: x["days"])[:8]


def run_pro_screener(root: Path = ROOT, out_path: Path | None = None, post_webhook: bool = False) -> dict[str, Any]:
    target = out_path or (root / "data" / "pro" / "screener_structure.json")
    syms = {s for v in SECTORS.values() for s in v} | set(FOCUS)
    frames = {s: _load(root, s) for s in syms}
    frames = {k: v for k, v in frames.items() if not v.empty}

    structure: dict[str, Any] = {}
    alerts: list[dict[str, str]] = []
    for s in FOCUS:
        df = frames.get(s)
        if df is None or len(df) < 130:
            continue
        has_real = bool(df.attrs.get("has_real_ohlc", True))
        div = rsi_divergence(df)
        px = float(df["close"].iloc[-1])
        if has_real:
            vp = vpvr(df)
            fs = fvg_and_sweeps(df)
            avwap = anchored_vwaps(df)
        else:
            vp = None
            fs = {"open_fvgs": [], "n_fvg_60d": 0, "last_bar_sweep": "NONE", "note_th": "ข้อมูล OHLC ไม่ครบ งดสร้างสัญญาณไส้เทียน"}
            avwap = {}
        structure[s] = {"close": round(px, 4), "has_real_ohlc": has_real, "rsi_divergence_d1": div, "vpvr": vp, "anchored_vwap": avwap, **fs}
        if has_real and fs["last_bar_sweep"] != "NONE":
            alerts.append({"priority": "P1_HIGH", "asset": s, "msg": f"Liquidity sweep: {fs['last_bar_sweep']}"})
        if div != "NONE":
            alerts.append({"priority": "P2_INFO", "asset": s, "msg": f"RSI divergence D1: {div}"})
        if vp and px > vp["vah"]:
            alerts.append({"priority": "P2_INFO", "asset": s, "msg": "Price above Value Area High"})
    squeeze = squeeze_radar(frames)
    for q in squeeze:
        if q["squeeze"]:
            alerts.append({"priority": "P1_HIGH", "asset": q["symbol"], "msg": "Volatility squeeze (vol pct<=15)"})
    cd = _macro_countdown(root)
    for e in cd:
        if e["days"] <= 1:
            alerts.append({"priority": "P0_CRITICAL", "asset": "MACRO", "msg": f"{e['event']} in {e['days']}d"})
    rank = {"P0_CRITICAL": 0, "P1_HIGH": 1, "P2_INFO": 2}
    alerts.sort(key=lambda a: rank[a["priority"]])

    payload = {"schema_version": "1.1", "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "sector_rotation": sector_rotation(frames), "squeeze_radar": squeeze, "structure": structure,
               "macro_countdown": cd, "smart_alerts": alerts[:20]}
    from scripts.atomic_io import atomic_write_json

    atomic_write_json(target, payload, compact=True)
    txt = target.read_text(encoding="utf-8")
    with gzip.open(str(target) + ".gz", "wb") as f:
        f.write(txt.encode("utf-8"))
    url = os.environ.get("WEBHOOK_URL", "").strip()
    if post_webhook and url.startswith("https://") and alerts:
        try:
            req = urllib.request.Request(url, data=json.dumps({"alerts": alerts[:10]}).encode(), headers={"Content-Type": "application/json"}, method="POST")
            urllib.request.urlopen(req, timeout=8).read()
        except Exception:  # noqa: BLE001
            pass
    return payload


def main() -> int:
    res = run_pro_screener(post_webhook=True)
    print(f"Pro Screener OK | alerts={len(res['smart_alerts'])} | assets={len(res['structure'])} | size={OUT_PATH.stat().st_size/1024:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
