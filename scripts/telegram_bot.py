#!/usr/bin/env python3
"""
scripts/telegram_bot.py — Two-way Telegram command & AI analyst bridge for phone-only control.

Commands handled locally (0 AI API key required, 100% deterministic from repo files):
  /help            List available commands
  /status          Market regime (VIX, slope_3m, VVIX, DIX, GEX), active flags, experiment tally
  /risk            Daily Risk Radar summary (Freshness SLA + Macro + Crypto + Warnings)
  /indicators [SYM]  20-indicator signals & recent self-audit
  /scorecard       Forward self-audit accuracy across 1d / 5d / 21d
  /leaderboard     Historical 20-indicator ranking (Long/Short vs Long-Only + Ensemble)
  /consensus       3-family directional vote & divergence monitor per asset
  /paper           Position-to-Flip live/closed paper equity
  /health          Pipeline freshness & journal integrity audit
  /set             Thai SET64 Equal-Weight summary
  /levels SYMBOL   Measured support/resistance (close, pivot, R1/S1, PDH/PDL, VP POC, ATR14)

Free-text messages:
  When --provider is 'gemini' or 'groq' (and key exists), routes to scripts/ask.py;
  when --provider is 'none', replies cleanly in 0-cost mode listing instant slash commands.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
import ask  # noqa: E402
import pipeline_health  # noqa: E402
from alina_indicator_harness.watcher import (  # noqa: E402
    format_telegram_consensus,
    format_telegram_indicator_summary,
    format_telegram_leaderboard,
    format_telegram_paper,
    format_telegram_scorecard,
)

OFFSET_FILE = ROOT / "data" / "collect" / "telegram_offset.json"


def _cfg(env_name: str, file_name: str) -> str:
    if os.environ.get(env_name):
        return os.environ[env_name].strip()
    p = Path.home() / ".alina" / file_name
    return p.read_text().strip() if p.exists() else ""


def _split_chunks(text: str, limit: int = 3900) -> list[str]:
    if len(text) <= limit:
        return [text]
    chunks: list[str] = []
    cur: list[str] = []
    cur_len = 0
    for line in text.splitlines():
        add_len = len(line) + (1 if cur else 0)
        if cur and cur_len + add_len > limit:
            chunks.append("\n".join(cur))
            cur = [line]
            cur_len = len(line)
        else:
            cur.append(line)
            cur_len += add_len
    if cur:
        chunks.append("\n".join(cur))
    return chunks


def cmd_help() -> str:
    return (
        "คำสั่ง ALINA Lab (โหมด 0 บาท — ไม่ต้องใช้ AI API Key):\n"
        "/status — สภาวะตลาดวันนี้ + ธงเตือน + ยอดทดลอง\n"
        "/risk — รายงาน Daily Risk Radar (Freshness SLA + Macro + Crypto + Warnings)\n"
        "/indicators [SYMBOL] — สัญญาณ indicator ล่าสุด + ผลตรวจย้อนหลังของตัวเอง (เช่น /ind BTC)\n"
        "/scorecard — สรุปคะแนนความแม่นยำย้อนหลัง 1d / 5d / 21d + MAE/MFE\n"
        "/leaderboard — อันดับ Historical 20 Indicators (Long/Short vs Long-Only + Ensemble)\n"
        "/consensus — สรุปผลโหวต 3 สาย (Trend/Momentum/Oscillator) + Divergence\n"
        "/paper — พอร์ตจำลอง Position-to-Flip (ขาเปิด/ขาปิดหักต้นทุนจริง)\n"
        "/health — ตรวจสุขภาพ Pipeline, COT, FX H1 และความสะอาด Journal\n"
        "/set — สถานะ SET64 Equal-Weight + หุ้นไทยขยับแรง\n"
        "/levels SPY — แนวรับ-แนวต้านวัดจากสถิติ (เช่น SPY, EURUSD, BTC, GOLD)"
    )


def cmd_risk() -> str:
    rr_path = ROOT / "data" / "risk_radar" / "latest.json"
    if not rr_path.exists():
        return "ยังไม่มีไฟล์ data/risk_radar/latest.json (รัน scripts/risk_radar.py ก่อน)"
    rr = json.loads(rr_path.read_text())
    lines = [
        f"ALINA Risk Radar ({rr.get('run_date', '?')}) — RISK MONITOR ONLY",
        f"• Overall Risk: {rr.get('overall_risk_classification', '?')} | Fresh: {rr.get('fresh_panels')}/{rr.get('total_panels')}",
    ]
    for a in rr.get("active_alerts", [])[:4]:
        lines.append(f"• ALERT [{a['severity']}] {a['panel']}: {a['msg']}")
    for w in rr.get("missing_data_warnings", [])[:3]:
        lines.append(f"• WARN: {w}")
    return "\n".join(lines)


def cmd_status() -> str:
    brief = json.loads((ROOT / "briefs" / "latest.json").read_text())
    st = brief.get("state", {})
    d = brief.get("date") or brief.get("as_of") or "?"
    flags = brief.get("flags", [])
    rows = list(csv.DictReader((ROOT / "research" / "EXPERIMENT_LOG.csv").open()))
    passed = sum(1 for r in rows if "PASS" in (r.get("result_status") or "").upper())
    lines = [
        f"สภาวะตลาด ณ {d}",
        f"• VIX: {st.get('vix', '?')} (pct {st.get('vix_percentile_all_history', '?')})",
        f"• VIX/VIX3M: {st.get('vix_slope_3m', '?')} | VIX9D/VIX: {st.get('vix_slope_9d', '?')}",
        f"• VVIX pct: {st.get('vvix_percentile', '?')} | SKEW: {st.get('skew', '?')}",
        f"• DIX: {st.get('dix', '?')} (pct {st.get('dix_percentile', '?')}) | GEX: {st.get('gex_usd_bn', '?')} bn",
        f"• ธงเตือน ({len(flags)}): " + (" / ".join(flags[:3]) if flags else "ไม่มี"),
        f"• ผลวิจัยรวม: {len(rows)} การทดลอง, {passed} validated edges",
    ]
    return "\n".join(lines)


def cmd_set() -> str:
    ew_path = ROOT / "data" / "thai" / "SET_EW.csv"
    if not ew_path.exists():
        return "ยังไม่มีไฟล์ data/thai/SET_EW.csv"
    ew = pd.read_csv(ew_path)
    col = "SET_EW" if "SET_EW" in ew.columns else "close"
    c_now = float(ew[col].iloc[-1])
    r21 = (c_now / float(ew[col].iloc[-22]) - 1.0) * 100.0
    r63 = (c_now / float(ew[col].iloc[-64]) - 1.0) * 100.0
    movers = []
    for p in sorted((ROOT / "data" / "thai").glob("*.csv")):
        if p.stem == "SET_EW":
            continue
        df = pd.read_csv(p)
        if len(df) >= 22:
            cn, c21 = float(df["close"].iloc[-1]), float(df["close"].iloc[-22])
            movers.append((p.stem, cn, (cn / c21 - 1.0) * 100.0))
    tdf = pd.DataFrame(movers, columns=["sym", "close", "r21"])
    top = tdf.nlargest(3, "r21")
    bot = tdf.nsmallest(3, "r21")
    lines = [
        f"ตลาดไทย SET64 EW (ณ {ew['date'].iloc[-1]}): {c_now:.2f} | 21d {r21:+.2f}% | 63d {r63:+.2f}%",
        "หมายเหตุ: price-only ไม่ใช่ SET50 และ EXP-0021 ไม่พบ edge หลังค่าธรรมเนียมไทย (27 bp/ข้าง)",
        "บวกแรง 21d: " + ", ".join(f"{r.sym} {r.r21:+.1f}%" for r in top.itertuples()),
        "ลงแรง 21d: " + ", ".join(f"{r.sym} {r.r21:+.1f}%" for r in bot.itertuples()),
    ]
    return "\n".join(lines)


def cmd_levels(sym: str) -> str:
    sym_u = sym.strip().upper()
    if not sym_u:
        return "ระบุชื่อด้วย เช่น /levels SPY หรือ /levels EURUSD"
    lv_path = ROOT / "data" / "levels" / "levels_latest.csv"
    if not lv_path.exists():
        return "ไม่พบ data/levels/levels_latest.csv"
    df = pd.read_csv(lv_path)
    hit = df[df["instrument"].astype(str).str.upper() == sym_u]
    if hit.empty:
        avail = ", ".join(df["instrument"].astype(str).tolist()[:15])
        return f"ไม่พบ {sym_u} ใน levels_latest.csv (ตัวอย่างที่มี: {avail})"
    r = hit.iloc[0]
    return (
        f"ระดับวัดผล {sym_u} (ณ {str(r.get('as_of', ''))[:10]})\n"
        f"• Close: {r['close']:.4g} | ATR14: {r['atr14']:.4g}\n"
        f"• Prior Day: PDH {r['pdh']:.4g} / PDL {r['pdl']:.4g}\n"
        f"• Pivot: P {r['pivot']:.4g} | R1 {r['pivot_r1']:.4g} | S1 {r['pivot_s1']:.4g}\n"
        f"• Volume Profile POC: {r['vp_poc']:.4g} | 52w: {r['y52_lo']:.4g}–{r['y52_hi']:.4g}"
    )


def _load_snapshot() -> dict | None:
    snap_path = ROOT / "data" / "indicator_alerts" / "latest_snapshot.json"
    if not snap_path.exists():
        return None
    return json.loads(snap_path.read_text(encoding="utf-8"))


def cmd_indicators(sym: str = "") -> str:
    snap = _load_snapshot()
    if snap is None:
        return "ยังไม่มีไฟล์ data/indicator_alerts/latest_snapshot.json (รัน scripts/indicator_alerts.py ก่อน)"
    return format_telegram_indicator_summary(snap, symbol_filter=sym.strip() or None)


def cmd_scorecard() -> str:
    snap = _load_snapshot()
    if snap is None:
        return "ยังไม่มีไฟล์ data/indicator_alerts/latest_snapshot.json (รัน scripts/indicator_alerts.py ก่อน)"
    return format_telegram_scorecard(snap)


def cmd_consensus() -> str:
    snap = _load_snapshot()
    if snap is None:
        return "ยังไม่มีไฟล์ data/indicator_alerts/latest_snapshot.json (รัน scripts/indicator_alerts.py ก่อน)"
    return format_telegram_consensus(snap)


def cmd_paper() -> str:
    snap = _load_snapshot()
    if snap is None:
        return "ยังไม่มีไฟล์ data/indicator_alerts/latest_snapshot.json (รัน scripts/indicator_alerts.py ก่อน)"
    return format_telegram_paper(snap)


def cmd_leaderboard() -> str:
    lb_path = ROOT / "data" / "indicator_alerts" / "historical_leaderboard.json"
    if not lb_path.exists():
        return "ยังไม่มีไฟล์ historical_leaderboard.json (รัน scripts/benchmark_indicators.py ก่อน)"
    lb = json.loads(lb_path.read_text(encoding="utf-8"))
    return format_telegram_leaderboard(lb)


def cmd_health() -> str:
    h_path = ROOT / "data" / "collect" / "pipeline_health.json"
    if h_path.exists():
        health = json.loads(h_path.read_text(encoding="utf-8"))
    else:
        health = pipeline_health.compute_health(write_json=False)
    return pipeline_health.format_telegram_health(health)


def handle_text(text: str, provider: str = "dry-run") -> str:
    t = text.strip()
    low = t.lower()
    if low in ("/start", "/help", "help"):
        return cmd_help()
    if low.startswith("/status"):
        return cmd_status()
    if low.startswith("/risk"):
        return cmd_risk()
    if low.startswith("/indicators") or low.startswith("/ind") or low.startswith("/signals"):
        arg = t.split(maxsplit=1)[1] if len(t.split(maxsplit=1)) > 1 else ""
        return cmd_indicators(arg)
    if low.startswith("/scorecard") or low.startswith("/audit"):
        return cmd_scorecard()
    if low.startswith("/leaderboard") or low.startswith("/lb"):
        return cmd_leaderboard()
    if low.startswith("/consensus") or low.startswith("/vote"):
        return cmd_consensus()
    if low.startswith("/paper") or low.startswith("/pnl"):
        return cmd_paper()
    if low.startswith("/health") or low.startswith("/check"):
        return cmd_health()
    if low.startswith("/set"):
        return cmd_set()
    if low.startswith("/levels"):
        arg = t.split(maxsplit=1)[1] if len(t.split(maxsplit=1)) > 1 else ""
        return cmd_levels(arg)

    if provider == "none":
        return (
            "🤖 บอททำงานในโหมด 0 บาท (ไม่ใช้ AI API Key)\n"
            "พิมพ์คำสั่งด้านล่างเพื่อดูข้อมูลจริงจาก repo ได้ทันที:\n"
            "/ind [SYMBOL] | /consensus | /scorecard | /paper | /leaderboard | /risk | /health | /levels SPY"
        )

    ctx = ask.build_context(with_catalog=False, max_pack_chars=18000)
    user_msg = f"{ctx}\n\n=== QUESTION ===\n{t}"
    if provider == "dry-run":
        return f"[dry-run AI] context={len(user_msg):,} chars | rules={len(ask.SYSTEM_RULES)} chars | q={t}"
    if provider == "gemini":
        key = _cfg("GEMINI_API_KEY", "gemini_key")
        if not key:
            return "ยังไม่ได้ตั้ง GEMINI_API_KEY (ใช้คำสั่ง /help เพื่อดูคำสั่งฟรีทั้งหมดได้ทันที)"
        return ask.call_openai_compat(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            key, "gemini-2.5-flash", ask.SYSTEM_RULES, user_msg,
        )
    if provider == "groq":
        key = _cfg("GROQ_API_KEY", "groq_key")
        if not key:
            return "ยังไม่ได้ตั้ง GROQ_API_KEY (ใช้คำสั่ง /help เพื่อดูคำสั่งฟรีทั้งหมดได้ทันที)"
        return ask.call_openai_compat(
            "https://api.groq.com/openai/v1/chat/completions",
            key, "llama-3.3-70b-versatile", ask.SYSTEM_RULES, user_msg,
        )
    return "Unsupported provider"


def tg_call(token: str, method: str, payload: dict | None = None) -> dict:
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=35) as r:
        return json.loads(r.read().decode())


def poll_once(token: str, allowed_chat: str, provider: str) -> int:
    offset = 0
    if OFFSET_FILE.exists():
        offset = int(json.loads(OFFSET_FILE.read_text()).get("offset", 0))
    res = tg_call(token, "getUpdates", {"offset": offset, "timeout": 5})
    updates = res.get("result", [])
    handled = 0
    for u in updates:
        offset = max(offset, int(u["update_id"]) + 1)
        msg = u.get("message") or {}
        chat_id = str((msg.get("chat") or {}).get("id", ""))
        text = msg.get("text") or ""
        if not text or (allowed_chat and chat_id != allowed_chat):
            continue
        reply = handle_text(text, provider=provider)
        for chunk in _split_chunks(reply, limit=3900):
            tg_call(token, "sendMessage", {"chat_id": chat_id, "text": chunk})
        handled += 1
    OFFSET_FILE.parent.mkdir(parents=True, exist_ok=True)
    OFFSET_FILE.write_text(json.dumps({"offset": offset}))
    return handled


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--mock-text", default="/status")
    ap.add_argument("--provider", choices=["none", "dry-run", "gemini", "groq"], default="none")
    ap.add_argument("--loop", action="store_true")
    ap.add_argument("--sleep", type=int, default=5)
    args = ap.parse_args()

    if args.dry_run:
        print(handle_text(args.mock_text, provider=args.provider))
        return

    token = _cfg("TELEGRAM_BOT_TOKEN", "telegram_token")
    chat_id = _cfg("TELEGRAM_CHAT_ID", "telegram_chat_id")
    if not token:
        print("Telegram bot token not configured — exiting cleanly.")
        return

    if args.loop:
        while True:
            try:
                poll_once(token, chat_id, args.provider)
            except Exception as e:                                # noqa: BLE001
                print("poll error:", e)
            time.sleep(args.sleep)
    else:
        n = poll_once(token, chat_id, args.provider)
        print(f"handled {n} message(s)")


if __name__ == "__main__":
    main()
