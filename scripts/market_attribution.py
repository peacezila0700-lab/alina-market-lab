#!/usr/bin/env python3
"""ALINA Deterministic No-AI Market Attribution Engine ("Why did BTC/ETH/GOLD/SPY/EURUSD move?").

Operates 100% WITHOUT any LLM API key by fusing 5 verified data layers:
  1. Abnormal Move Detector (|ret_1h| >= 1.8x ATR or |ret_24h| >= asset threshold)
  2. Cross-Asset Beta & Residual Split (Exogenous macro/BTC beta vs Idiosyncratic residual)
  3. Derivatives & Microstructure Diagnostics (Funding, OI, Spot vs Perp CVD, Coinbase Premium, Depeg, Fear & Greed, ETF Flow)
  4. Free Economic Calendar Event-Window Matching (ForexFactory FairEconomy JSON cached 2h + briefs scheduled events)
  5. Technical Structure & Clustered News Claims (VAH/VAL/Sweep + multi-source headlines)

Classifies each asset into the 4-Quadrant Attribution Matrix:
  - Q1_SYSTEMIC_LIQUIDATION : Exogenous macro shock + Endogenous leverage liquidation
  - Q2_LEVERAGE_FLUSH       : Crypto-native / derivatives squeeze with no macro shock
  - Q3_ISOLATED_EVENT       : Asset-specific news, technical breakdown/breakout, or token/commodity factor
  - Q4_MACRO_BETA_ECHO      : Cleanly tracking global macro / USD / bond yield / equity beta
  - CALM_RANGE              : Normal noise within expected volatility range

Outputs `data/news/market_attribution.json` atomically.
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

from scripts.atomic_io import atomic_write_json, safe_read_json  # noqa: E402

OUT_PATH = ROOT / "data" / "news" / "market_attribution.json"
CAL_CACHE_PATH = ROOT / "data" / "news" / "econ_calendar_cache.json"
FF_CAL_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"

TRACKED_ASSETS = (
    "BTC", "ETH", "GOLD", "SPY", "QQQ", "EURUSD",
    "NVDA", "AAPL", "TSLA", "MSFT", "GOOGL", "AMZN", "META", "AMD", "PLTR", "COIN", "MSTR", "SET_TH",
)

QUADRANT_LABELS_TH = {
    "Q1_SYSTEMIC_LIQUIDATION": "🔴 มหภาคกดดัน + ล้างพอร์ตซ้ำเติม (Systemic Liquidation)",
    "Q2_LEVERAGE_FLUSH": "🟠 ล้างพอร์ตเลเวอเรจในตลาดเอง (Leverage Flush)",
    "Q3_ISOLATED_EVENT": "🟡 ข่าวเฉพาะตัว / แนวเทคนิคสำคัญ (Isolated Catalyst)",
    "Q4_MACRO_BETA_ECHO": "🔵 วิ่งตามกระแสตลาดโลก/ดอลลาร์ (Macro Beta Echo)",
    "CALM_RANGE": "⚪ แกว่งในกรอบปกติ (ยังไม่พบแรงกระแทกผิดปกติ)",
}


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _fetch_econ_calendar_cached(max_age_hours: float = 2.0) -> list[dict[str, Any]]:
    """Fetch ForexFactory weekly JSON economic calendar with >=2h local cache to respect Fair Economy rate limits."""
    now = _now_utc()
    cached = safe_read_json(CAL_CACHE_PATH, fallback_bak=False)
    if isinstance(cached, dict) and cached.get("fetched_utc"):
        try:
            ts = datetime.fromisoformat(str(cached["fetched_utc"]).replace("Z", "+00:00"))
            if (now - ts).total_seconds() < max_age_hours * 3600.0:
                return list(cached.get("events") or [])
        except Exception:  # noqa: BLE001
            pass

    events: list[dict[str, Any]] = []
    try:
        req = urllib.request.Request(FF_CAL_URL, headers={"User-Agent": "ALINA-Market-Lab/5.1"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
        if raw.lstrip().startswith("["):
            parsed = json.loads(raw)
            for ev in parsed:
                if not isinstance(ev, dict):
                    continue
                impact = str(ev.get("impact") or "").strip()
                if impact not in ("High", "Medium"):
                    continue
                events.append({
                    "title": str(ev.get("title") or "")[:100],
                    "country": str(ev.get("country") or "").upper(),
                    "date": str(ev.get("date") or ""),
                    "impact": impact,
                    "forecast": str(ev.get("forecast") or ""),
                    "previous": str(ev.get("previous") or ""),
                })
            atomic_write_json(
                CAL_CACHE_PATH,
                {"fetched_utc": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "events": events},
                compact=True,
            )
            return events
    except Exception:  # noqa: BLE001
        pass

    if isinstance(cached, dict):
        return list(cached.get("events") or [])
    return []


def _parse_iso_dt(s: str) -> datetime | None:
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:  # noqa: BLE001
        return None


def _match_calendar_windows(events: list[dict[str, Any]], now: datetime) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (recent_high_impact_within_6h, upcoming_high_impact_within_48h)."""
    recent: list[dict[str, Any]] = []
    upcoming: list[dict[str, Any]] = []
    for ev in events:
        if ev.get("impact") != "High":
            continue
        dt = _parse_iso_dt(str(ev.get("date") or ""))
        if dt is None:
            continue
        diff_h = (dt - now).total_seconds() / 3600.0
        row = {**ev, "hours_from_now": round(diff_h, 1)}
        if -6.0 <= diff_h <= 0.5:
            recent.append(row)
        elif 0.5 < diff_h <= 48.0:
            upcoming.append(row)
    recent.sort(key=lambda x: abs(x["hours_from_now"]))
    upcoming.sort(key=lambda x: x["hours_from_now"])
    return recent[:5], upcoming[:8]


def _get_bot_impact_th(sym: str, league: dict[str, Any]) -> str:
    """Summarize how our top squad is currently positioned on this asset."""
    sh = ((league.get("modes") or {}).get("short_h1") or {}).get("bot_squads") or {}
    squads = sh.get("squads") or []
    if not squads:
        return "บอทกำลังเก็บข้อมูลต่อเนื่อง"
    champ = squads[0]
    pos_map = (champ.get("vote") or {}).get("pos_by_asset") or {}
    pos = str(pos_map.get(sym) or "FLAT").upper()
    pos_th = {"LONG": "ถือฝั่งซื้อ (LONG)", "SHORT": "ถือฝั่งขาย (SHORT)", "FLAT": "ถือเงินสดรอดูจังหวะ"}.get(pos, pos)
    return f"กลุ่มนำอันดับ 1 ({champ.get('name_th', 'กลุ่มนำ')}) ตอนนี้: {pos_th}"


def build_market_attribution(root: Path = ROOT, out_path: Path = OUT_PATH, offline: bool = False) -> dict[str, Any]:
    now = _now_utc()
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    hourly = safe_read_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json") or {}
    daily = safe_read_json(root / "data" / "indicator_alerts" / "latest_snapshot.json") or {}
    derivs = safe_read_json(root / "data" / "pro" / "derivatives_macro.json") or {}
    screener = safe_read_json(root / "data" / "pro" / "screener_structure.json") or {}
    catalysts = safe_read_json(root / "data" / "news" / "catalysts_latest.json") or {}
    brief = safe_read_json(root / "briefs" / "latest.json") or {}
    league = safe_read_json(root / "data" / "indicator_alerts" / "live_bot_league.json") or {}

    h_syms = hourly.get("symbols") or {}
    d_syms = daily.get("scan_by_symbol") or {}
    brief_st = brief.get("state") or {}
    vix = brief_st.get("vix")
    depeg_alerts = derivs.get("stablecoin_depeg_alerts") or []
    fear_greed = derivs.get("fear_greed") or {}
    etf_flows = derivs.get("etf_flows") or {}
    cb_bps = (derivs.get("spot_exchange_premium_bps") or {}).get("coinbase_vs_binance_btc_bps")
    taker_cvd_btc = (derivs.get("taker_cvd") or {}).get("BTC") or {}

    cal_events = [] if offline else _fetch_econ_calendar_cached()
    recent_cal, upcoming_cal = _match_calendar_windows(cal_events, now)

    # Extract benchmark moves for cross-asset beta attribution
    btc_r24 = float((h_syms.get("BTC") or {}).get("ret_24h_pct") or 0.0)
    spy_r24 = float((h_syms.get("SPY") or {}).get("ret_24h_pct") or 0.0)
    dxy_r24 = float((h_syms.get("DXY") or d_syms.get("DXY") or {}).get("ret_24h_pct") or 0.0)

    # Index recent claims by asset
    claims_by_asset: dict[str, list[dict[str, Any]]] = {}
    for cl in (catalysts.get("recent_claims") or []):
        a = str(cl.get("asset") or "").upper()
        if a:
            claims_by_asset.setdefault(a, []).append(cl)

    by_asset: dict[str, Any] = {}
    abnormal_movers: list[dict[str, Any]] = []

    for sym in TRACKED_ASSETS:
        hs = h_syms.get(sym) or {}
        ds = d_syms.get(sym) or {}
        px = float(hs.get("close") or ds.get("close") or 0.0)
        r1h = float(hs.get("ret_1h_pct") or 0.0)
        r24 = float(hs.get("ret_24h_pct") or 0.0)
        atr_h1 = float(hs.get("atr14_h1") or 0.0)
        atr_pct = (atr_h1 / px * 100.0) if (px > 0 and atr_h1 > 0) else (0.8 if sym in ("BTC", "ETH") else 0.3)

        move_thresh_24h = 2.0 if sym in ("BTC", "ETH") else (0.9 if sym in ("GOLD", "SPY") else 0.5)
        is_abnormal_1h = abs(r1h) >= max(0.5, 1.8 * atr_pct)
        is_abnormal_24h = abs(r24) >= move_thresh_24h
        is_abnormal = is_abnormal_1h or is_abnormal_24h
        dir_th = "พุ่งขึ้น" if r24 > 0.25 else ("ร่วงลง" if r24 < -0.25 else "แกว่งทรงตัว")

        # Signals for Exogenous Macro vs Endogenous Structure
        exo_reasons: list[str] = []
        endo_reasons: list[str] = []
        tech_reasons: list[str] = []
        timeline: list[str] = []
        confidence = 45

        # 1) Economic calendar event window match
        rel_cal = [e for e in recent_cal if e["country"] in ("USD", "EUR" if sym == "EURUSD" else "USD")]
        if rel_cal:
            ev0 = rel_cal[0]
            exo_reasons.append(f"ตรงช่วงประกาศตัวเลขเศรษฐกิจสำคัญ {ev0['country']} {ev0['title']} ({abs(ev0['hours_from_now']):.1f} ชม.ก่อน)")
            timeline.append(f"ข่าวเศรษฐกิจ: {ev0['country']} {ev0['title']} (คาด {ev0.get('forecast') or '—'} / เดิม {ev0.get('previous') or '—'})")
            confidence = max(confidence, 85)

        # 2) Stablecoin depeg emergency (crypto)
        if sym in ("BTC", "ETH") and depeg_alerts:
            dp = depeg_alerts[0]
            endo_reasons.append(dp["note_th"])
            timeline.append(f"แจ้งเตือน Peg: {dp['symbol']} @ ${dp['price']}")
            confidence = max(confidence, 92)

        # 3) Cross-Asset Beta attribution
        if sym == "ETH" and abs(btc_r24) >= 1.8 and (r24 * btc_r24 > 0):
            ratio_diff = r24 - btc_r24
            if abs(ratio_diff) <= 1.2:
                exo_reasons.append(f"วิ่งตาม BTC (Beta: BTC {btc_r24:+.2f}% vs ETH {r24:+.2f}%) ไม่ใช่ปัจจัยเฉพาะตัว ETH")
                confidence = max(confidence, 75)
            else:
                endo_reasons.append(f"แรงกว่า/อ่อนกว่า BTC ชัดเจน (ส่วนต่าง {ratio_diff:+.2f}%) แสดงถึงแรงซื้อขายเฉพาะฝั่ง ETH")
                confidence = max(confidence, 70)
        elif sym in ("BTC", "ETH") and abs(spy_r24) >= 1.0 and (r24 * spy_r24 > 0):
            exo_reasons.append(f"วิ่งตามบรรยากาศสินทรัพย์เสี่ยงตลาดหุ้นสหรัฐ (SPY {spy_r24:+.2f}%)")
            confidence = max(confidence, 68)
        elif sym == "GOLD" and abs(dxy_r24) >= 0.4 and (r24 * dxy_r24 < 0):
            exo_reasons.append(f"ผกผันตามดอลลาร์สหรัฐ (DXY {dxy_r24:+.2f}%)")
            confidence = max(confidence, 72)
        elif sym == "EURUSD" and abs(dxy_r24) >= 0.35:
            exo_reasons.append(f"เคลื่อนไหวตามทิศทางดอลลาร์ DXY ({dxy_r24:+.2f}%)")
            confidence = max(confidence, 75)

        if isinstance(vix, (int, float)) and vix >= 24.0:
            exo_reasons.append(f"ตลาดโลกตึงเครียด (VIX สูงที่ {vix:.1f})")

        # 4) Derivatives & Flow diagnostics (crypto)
        if sym in ("BTC", "ETH"):
            d_row = (derivs.get("funding_oi") or {}).get(sym) or (derivs.get("derivatives_by_asset") or {}).get(sym) or {}
            fr = d_row.get("funding_8h_pct")
            if isinstance(fr, (int, float)):
                if fr >= 0.025 and r24 <= -1.5:
                    endo_reasons.append(f"Funding ฝั่งซื้อตึงจัด ({fr:+.4f}%/8h) เกิดแรงล้างพอร์ตฝั่ง Long (Long Squeeze)")
                    timeline.append(f"อนุพันธ์: Funding ตึง {fr:+.4f}% -> ถูกเทขายล้างพอร์ต")
                    confidence = max(confidence, 76)
                elif fr <= -0.015 and r24 >= 1.5:
                    endo_reasons.append(f"Funding ติดลบ ({fr:+.4f}%/8h) เกิด Short Squeeze ไล่ปิดฝั่งขาย")
                    timeline.append(f"อนุพันธ์: Funding ติดลบ {fr:+.4f}% -> บีบฝั่ง Short")
                    confidence = max(confidence, 76)
            if sym == "BTC" and isinstance(cb_bps, (int, float)) and abs(cb_bps) >= 6.0:
                side_cb = "แรงซื้อฝั่งสหรัฐหนุน" if cb_bps > 0 else "แรงเทขายฝั่งสหรัฐกดดัน"
                endo_reasons.append(f"Coinbase Premium {cb_bps:+.1f} bps ({side_cb})")
            if sym == "BTC" and isinstance(taker_cvd_btc, dict) and taker_cvd_btc.get("net_delta_usd"):
                cvd_m = float(taker_cvd_btc["net_delta_usd"]) / 1e6
                if abs(cvd_m) >= 5.0:
                    endo_reasons.append(f"Taker CVD สุทธิ {cvd_m:+.1f}M USD ({'แรงเคาะซื้อจริง' if cvd_m > 0 else 'แรงเทขายเคาะซ้ายจริง'})")
            etf_row = etf_flows.get(sym)
            if isinstance(etf_row, dict) and etf_row.get("totalNetInflow") is not None:
                net_m = float(etf_row["totalNetInflow"]) / 1e6
                exo_reasons.append(f"Spot ETF Flow ล่าสุด {net_m:+.1f}M USD")
                confidence = max(confidence, 78)

        # 5) Technical structure & clustered news
        st_row = (screener.get("structure") or {}).get(sym) or {}
        sweep = str(st_row.get("last_bar_sweep") or "NONE")
        if sweep != "NONE":
            tech_reasons.append(f"เกิดการกวาดสภาพคล่อง/Stop Hunt ({sweep})")
            timeline.append(f"เทคนิค: {sweep}")
            confidence = max(confidence, 64)
        vp = st_row.get("vpvr") or {}
        if vp and px > 0:
            if vp.get("val") and px < float(vp["val"]) and r24 < -1.0:
                tech_reasons.append(f"หลุดขอบล่างโซนมูลค่า VAL ({vp['val']})")
            elif vp.get("vah") and px > float(vp["vah"]) and r24 > 1.0:
                tech_reasons.append(f"ทะลุขอบบนโซนมูลค่า VAH ({vp['vah']})")

        a_claims = claims_by_asset.get(sym) or []
        if a_claims:
            top_cl = a_claims[0]
            conf_tag = "ยืนยันหลายสำนัก" if top_cl.get("verification_status") == "CONFIRMED_MULTI_SOURCE" else "แหล่งข่าวเดี่ยว"
            exo_reasons.append(f"ข่าวเด่น ({top_cl.get('source_name', 'ข่าว')} · {conf_tag}): {str(top_cl.get('headline_th') or '')[:90]}")
            timeline.append(f"ข่าว: {str(top_cl.get('headline_th') or '')[:80]}")
            if top_cl.get("verification_status") == "CONFIRMED_MULTI_SOURCE":
                confidence = max(confidence, 80)

        # Determine 4-Quadrant Attribution Classification
        has_exo = bool(exo_reasons)
        has_endo = bool(endo_reasons)
        if not is_abnormal and not has_exo and not has_endo:
            quadrant = "CALM_RANGE"
            confidence = 55
        elif has_exo and has_endo:
            quadrant = "Q1_SYSTEMIC_LIQUIDATION"
        elif has_endo and not has_exo:
            quadrant = "Q2_LEVERAGE_FLUSH"
        elif has_exo and not has_endo and (sym in ("GOLD", "SPY", "EURUSD") or any("Beta" in r or "ดอลลาร์" in r or "SPY" in r for r in exo_reasons)):
            quadrant = "Q4_MACRO_BETA_ECHO"
        else:
            quadrant = "Q3_ISOLATED_EVENT"

        all_reasons = exo_reasons + endo_reasons + tech_reasons
        if not all_reasons:
            why_th = "ยังไม่พบข่าวใหญ่หรือการล้างพอร์ตผิดปกติ — คาดว่าเป็นการแกว่งตัวตามสภาพคล่องปกติในรอบวัน"
            confidence = min(confidence, 45)
        else:
            why_th = " · ".join(all_reasons[:3])

        if not timeline:
            timeline.append(f"ล่าสุด: {sym} {dir_th} {r24:+.2f}% (1ชม. {r1h:+.2f}%)")

        px_str = f"{px:,.0f}" if abs(px) >= 1000 else (f"{px:,.2f}" if abs(px) >= 10 else f"{px:.4f}")
        what_th = f"{sym} {dir_th} {r24:+.2f}% ใน 24 ชม. (1 ชม. {r1h:+.2f}%) ราคา {px_str}"
        bot_impact_th = _get_bot_impact_th(sym, league)
        conf_int = int(min(95, max(35, confidence)))
        conf_lbl = "HIGH" if conf_int >= 75 else ("MEDIUM" if conf_int >= 55 else "LOW")

        row_out = {
            "symbol": sym,
            "price": round(px, 6),
            "ret_1h_pct": round(r1h, 2),
            "ret_24h_pct": round(r24, 2),
            "is_abnormal_move": is_abnormal,
            "quadrant": quadrant,
            "quadrant_th": QUADRANT_LABELS_TH[quadrant],
            "confidence_pct": conf_int,
            "confidence": conf_lbl,
            "what_happened_th": what_th,
            "why_th": why_th[:320],
            "bot_impact_th": bot_impact_th,
            "why_3lines_th": [what_th, why_th[:240], bot_impact_th],
            "exogenous_factors": exo_reasons[:3],
            "endogenous_factors": endo_reasons[:3],
            "technical_factors": tech_reasons[:2],
            "timeline_6h": timeline[:5],
        }
        by_asset[sym] = row_out
        if is_abnormal:
            abnormal_movers.append({
                "symbol": sym,
                "ret_24h_pct": round(r24, 2),
                "ret_1h_pct": round(r1h, 2),
                "quadrant": quadrant,
                "quadrant_th": QUADRANT_LABELS_TH[quadrant],
                "why_th": why_th[:200],
            })

    abnormal_movers.sort(key=lambda x: abs(x["ret_24h_pct"]), reverse=True)
    if abnormal_movers:
        m0 = abnormal_movers[0]
        pulse_th = f"จุดเด่นรอบนี้: {m0['symbol']} ขยับแรง {m0['ret_24h_pct']:+.2f}% ({m0['quadrant_th']}) — {m0['why_th']}"
    else:
        fg_txt = f" · อารมณ์ตลาดคริปโต {fear_greed.get('value')}/100 ({fear_greed.get('classification')})" if fear_greed.get("value") is not None else ""
        pulse_th = f"ตลาดโดยรวมยังแกว่งในกรอบปกติ ไม่พบแรงกระแทกผิดปกติระดับ ±2×ATR{fg_txt}"

    payload = {
        "schema_version": "1.0",
        "generated_utc": now_iso,
        "updated_utc": now_iso,
        "engine": "deterministic_4quadrant_no_ai_v1",
        "market_pulse_th": pulse_th[:380],
        "market_summary_th": pulse_th[:380],
        "fear_greed": fear_greed,
        "stablecoin_depeg_alerts": depeg_alerts,
        "recent_high_impact_events": recent_cal,
        "upcoming_high_impact_48h": upcoming_cal,
        "abnormal_movers": abnormal_movers,
        "by_asset": by_asset,
    }
    atomic_write_json(out_path, payload, indent=2)
    return payload


def main() -> int:
    res = build_market_attribution()
    print(
        f"Market Attribution OK (No-AI) | abnormal={len(res['abnormal_movers'])} | "
        f"upcoming_48h={len(res['upcoming_high_impact_48h'])} | depeg={len(res['stablecoin_depeg_alerts'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
