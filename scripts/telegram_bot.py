#!/usr/bin/env python3
"""
scripts/telegram_bot.py — Two-way Telegram command, visual PNG charts, keypad menu & H1 control.

Commands handled locally (0 AI API key required, 100% deterministic from repo files):
  /menu            Interactive clickable inline button panel + Web Dashboard link
  /simple          Zero-jargon Plain-Thai summary for beginners (ELI5 + Traffic Light)
  /chart [SYM]     Send dark-mode Candlestick PNG chart (levels + EMA + volume)
  /gauge           Send Traffic-Light Market Safety Gauge PNG (0..100)
  /lbchart         Send Indicator Leaderboard comparison bar chart PNG
  /equity          Send 10,000 THB Paper Portfolio Equity Curve PNG
  /hourly          Latest closed-bar H1 update (10 assets + Smart Anomalies + Alerts)
  /h1audit         H1 Forward Self-Audit accuracy (1h / 4h / 24h)
  /status          Market regime (VIX, slope_3m, VVIX, DIX, GEX), active flags
  /risk            Daily Risk Radar summary (Freshness SLA + Macro + Crypto + Warnings)
  /indicators [SYM]  20-indicator signals & recent self-audit
  /scorecard       Forward self-audit accuracy across 1d / 5d / 21d
  /leaderboard     Historical 20-indicator ranking (Long/Short vs Long-Only + Ensemble)
  /famous          8 Famous Open-Source TradingView indicators 6-gate audit vs Built-in 20
  /consensus       3-family directional vote & divergence monitor per asset
  /paper           Position-to-Flip live/closed paper equity
  /size [SYM B R]  Safe THB Position Sizer (max 1% risk + 2x ATR stop)
  /corr            Cross-asset 60d correlation crowding check
  /stress          2020/2022/2023 Crash Stress-Test & 2x ATR trailing stop audit
  /alert SYM PX    Set hourly price target alert (/alerts to list, /delalert ID to remove)
  /note [SYM] TXT  Save personal trade diary observation (/notes to review)
  /recap [period]  Weekly/Monthly recap summary (/recap week, /recap month, /recap 2026-W50)
  /archive         List stored Weekly/Monthly Telegram Cloud Vault archives
  /get [key]       Retrieve archived .zip snapshot back into Telegram chat
  /health          Pipeline freshness & journal integrity audit
  /set             Thai SET64 Equal-Weight summary
  /levels SYMBOL   Measured support/resistance (close, pivot, R1/S1, PDH/PDL, VP POC, ATR14)
  /web             Open live ALINA Mobile Web Dashboard (GitHub Pages)
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
import ask  # noqa: E402
import chart_renderer  # noqa: E402
import hourly_pulse  # noqa: E402
import pipeline_health  # noqa: E402
import quant_alpha_v2  # noqa: E402
import quant_intelligence  # noqa: E402
import telegram_recap_vault  # noqa: E402
from alina_indicator_harness.watcher import (  # noqa: E402
    format_telegram_consensus,
    format_telegram_indicator_summary,
    format_telegram_leaderboard,
    format_telegram_paper,
    format_telegram_scorecard,
)

OFFSET_FILE = ROOT / "data" / "collect" / "telegram_offset.json"
ICT_TZ = timezone(timedelta(hours=7))

BOT_COMMANDS: list[dict[str, str]] = [
    {"command": "menu", "description": "เปิดแผงปุ่มกดคำสั่งลัดทั้งหมด"},
    {"command": "simple", "description": "สรุปภาษาคนเข้าใจง่าย + ไฟจราจรตลาด"},
    {"command": "debate", "description": "AI ฝ่าย Bull vs Bear เถียงกัน + Judge (เช่น /debate BTC)"},
    {"command": "prob", "description": "โอกาสถูกจริง % (Meta-Prob) + จับตลาดเพี้ยน DI"},
    {"command": "ood", "description": "เช็กความผิดปกติตลาด FreqAI DI OOD Guard"},
    {"command": "cone", "description": "ส่งกราฟกรอบราคา 80% Conformal Cone (เช่น /cone BTC)"},
    {"command": "chart", "description": "ส่งรูปกราฟแท่งเทียน PNG (เช่น /chart BTC)"},
    {"command": "gauge", "description": "ส่งรูปมิเตอร์ไฟจราจรความเสี่ยงตลาด PNG"},
    {"command": "equity", "description": "ส่งกราฟพอร์ตจำลอง 10,000 บาท PNG"},
    {"command": "lbchart", "description": "ส่งกราฟแท่งจัดอันดับอินดิเคเตอร์ PNG"},
    {"command": "hourly", "description": "สรุปรายชั่วโมง H1 10 สินทรัพย์ (ปิดแท่งแล้ว)"},
    {"command": "h1audit", "description": "ผลตรวจความแม่นยำกราฟ H1 1h/4h/24h"},
    {"command": "status", "description": "สภาวะตลาดวันนี้ VIX/DIX/GEX"},
    {"command": "consensus", "description": "ผลโหวต 3 สาย + Regime + Grade A/B/C"},
    {"command": "ind", "description": "ดูสัญญาณรายตัว (เช่น /ind BTC)"},
    {"command": "famous", "description": "8 อินดิเคเตอร์ TV ดัง เทียบ 20 ตัว"},
    {"command": "paper", "description": "พอร์ตจำลอง Position-to-Flip"},
    {"command": "size", "description": "คำนวณขนาดไม้ตามงบ+ATR (เช่น /size BTC 10000 1)"},
    {"command": "stress", "description": "ผลทดสอบวิกฤต 2020/2022 + Stop Loss 2xATR"},
    {"command": "corr", "description": "เช็กสินทรัพย์วิ่งซ้ำกัน (Correlation)"},
    {"command": "alert", "description": "ตั้งเตือนราคาถึงเป้า (เช่น /alert BTC 100000)"},
    {"command": "alerts", "description": "ดูรายการเตือนราคาที่ตั้งไว้ทั้งหมด"},
    {"command": "delalert", "description": "ลบการแจ้งเตือนราคา (เช่น /delalert A1)"},
    {"command": "note", "description": "จดบันทึกการเทรดส่วนตัว (เช่น /note GOLD รอย่อ)"},
    {"command": "notes", "description": "เปิดดูสมุดบันทึกเทรดย้อนหลัง"},
    {"command": "scorecard", "description": "ผลตรวจความแม่นยำ 1d / 5d / 21d"},
    {"command": "lb", "description": "อันดับ Historical 20 อินดิเคเตอร์"},
    {"command": "recap", "description": "สรุปรีแคปสัปดาห์/เดือน"},
    {"command": "archive", "description": "ดูคลังไฟล์สำรอง Telegram Vault"},
    {"command": "get", "description": "ดึงไฟล์ .zip สำรองล่าสุดคืนในแชต"},
    {"command": "risk", "description": "ตรวจ Daily Risk Radar"},
    {"command": "health", "description": "ตรวจสุขภาพระบบและข้อมูล"},
    {"command": "levels", "description": "แนวรับ-ต้านวัดจากสถิติ (เช่น /levels SPY)"},
    {"command": "pro", "description": "สรุป ALINA Pro v5 ครบชุด (Flow/Quant/Super-Bots/Alerts)"},
    {"command": "superbots", "description": "ผลงาน 3 Institutional Super-Bots พอร์ต ฿10,000"},
    {"command": "flow", "description": "Orderbook OBI/CVD, Funding/OI, Max Pain, ทองไทย 96.5%"},
    {"command": "structure", "description": "VPVR POC/VAH/VAL, Anchored VWAP, FVG, Squeeze Radar"},
    {"command": "web", "description": "ลิงก์เปิดเว็บกราฟมือถือ GitHub Pages"},
]

MAIN_REPLY_KEYBOARD: dict[str, Any] = {
    "keyboard": [
        ["🧸 อธิบายง่าย ๆ", "🕯️ กราฟ BTC", "🚦 มิเตอร์เสี่ยง"],
        ["⏱️ อัปเดต H1", "📊 สภาวะตลาด", "🧭 โหวต 20 ตัว"],
        ["📈 สัญญาณวันนี้", "🌟 8 ตัว TV ดัง", "💼 พอร์ตจำลอง"],
        ["💰 คำนวณเงินลง", "🎯 ผลแม่นยำ", "🌐 เปิดเว็บกราฟ"],
        ["🗂 รีแคปสัปดาห์", "📅 รีแคปเดือน", "🗄 ดึงไฟล์ .zip"],
    ],
    "resize_keyboard": True,
    "is_persistent": True,
    "input_field_placeholder": "แตะปุ่มด้านล่าง หรือพิมพ์ /debate BTC /prob /cone BTC /chart BTC ...",
}

BUTTON_TEXT_MAP: dict[str, str] = {
    "🧸 อธิบายง่าย ๆ": "/simple",
    "🕯️ กราฟ BTC": "/chart BTC",
    "🚦 มิเตอร์เสี่ยง": "/gauge",
    "💰 คำนวณเงินลง": "/size",
    "🌐 เปิดเว็บกราฟ": "/web",
    "⏱️ อัปเดต H1": "/hourly",
    "📊 สภาวะตลาด": "/status",
    "🧭 โหวต 20 ตัว": "/consensus",
    "📈 สัญญาณวันนี้": "/ind",
    "🌟 8 ตัว TV ดัง": "/famous",
    "💼 พอร์ตจำลอง": "/paper",
    "🎯 ผลแม่นยำ": "/scorecard",
    "🏆 อันดับ 20 ตัว": "/lb",
    "🛡️ Risk Radar": "/risk",
    "🗂 รีแคปสัปดาห์": "/recap week",
    "📅 รีแคปเดือน": "/recap month",
    "🗄 ดึงไฟล์ .zip": "/get latest",
    "⚔️ Bull vs Bear BTC": "/debate BTC",
    "🎲 โอกาสถูก % + OOD": "/prob",
    "📐 กรอบราคา BTC": "/cone BTC",
    "📋 เมนู": "/menu",
    "เมนู": "/menu",
}

MAIN_INLINE_MENU: dict[str, Any] = {
    "inline_keyboard": [
        [
            {"text": "🌐 เปิดเว็บกราฟมือถือ (Live)", "url": chart_renderer.WEB_DASHBOARD_URL},
        ],
        [
            {"text": "🧸 ภาษาคนเข้าใจง่าย", "callback_data": "cmd:/simple"},
            {"text": "🚦 รูปมิเตอร์เสี่ยง", "callback_data": "cmd:/gauge"},
        ],
        [
            {"text": "⚔️ Bull vs Bear BTC", "callback_data": "cmd:/debate BTC"},
            {"text": "🎲 โอกาสถูก % + OOD", "callback_data": "cmd:/prob"},
            {"text": "📐 กรอบราคา BTC", "callback_data": "cmd:/cone BTC"},
        ],
        [
            {"text": "🕯️ กราฟ BTC", "callback_data": "cmd:/chart BTC"},
            {"text": "🕯️ กราฟ GOLD", "callback_data": "cmd:/chart GOLD"},
            {"text": "🕯️ กราฟ SPY", "callback_data": "cmd:/chart SPY"},
        ],
        [
            {"text": "📈 พอร์ต 10k PNG", "callback_data": "cmd:/equity"},
            {"text": "🏆 กราฟอันดับ PNG", "callback_data": "cmd:/lbchart"},
        ],
        [
            {"text": "⏱️ เช็ก H1 (10 ตัว)", "callback_data": "cmd:/hourly"},
            {"text": "📊 ความแม่น H1", "callback_data": "cmd:/h1audit"},
        ],
        [
            {"text": "SPY", "callback_data": "cmd:/ind SPY"},
            {"text": "BTC", "callback_data": "cmd:/ind BTC"},
            {"text": "ETH", "callback_data": "cmd:/ind ETH"},
            {"text": "EURUSD", "callback_data": "cmd:/ind EURUSD"},
            {"text": "GOLD", "callback_data": "cmd:/ind GOLD"},
        ],
        [
            {"text": "🧭 โหวต 20 ตัว", "callback_data": "cmd:/consensus"},
            {"text": "🌟 8 ตัว TV ดัง", "callback_data": "cmd:/famous"},
            {"text": "🧪 Stress & Stop", "callback_data": "cmd:/stress"},
        ],
        [
            {"text": "💼 พอร์ตจำลอง", "callback_data": "cmd:/paper"},
            {"text": "🔔 เตือนราคา", "callback_data": "cmd:/alerts"},
            {"text": "📒 บันทึกเทรด", "callback_data": "cmd:/notes"},
        ],
        [
            {"text": "🗂 รีแคปสัปดาห์", "callback_data": "cmd:/recap week"},
            {"text": "📅 รีแคปเดือน", "callback_data": "cmd:/recap month"},
            {"text": "📦 โหลด .zip", "callback_data": "cmd:/get latest"},
        ],
        [
            {"text": "🛡️ Risk Radar", "callback_data": "cmd:/risk"},
            {"text": "💚 เช็กระบบ", "callback_data": "cmd:/health"},
        ],
    ]
}

QUICK_FOLLOWUP_INLINE: dict[str, Any] = {
    "inline_keyboard": [
        [
            {"text": "🧸 อธิบายง่าย ๆ", "callback_data": "cmd:/simple"},
            {"text": "🕯️ กราฟ BTC", "callback_data": "cmd:/chart BTC"},
            {"text": "🚦 มิเตอร์เสี่ยง", "callback_data": "cmd:/gauge"},
        ],
        [
            {"text": "⏱️ H1 ล่าสุด", "callback_data": "cmd:/hourly"},
            {"text": "📈 พอร์ต 10k", "callback_data": "cmd:/equity"},
            {"text": "📋 เมนูทั้งหมด", "callback_data": "cmd:/menu"},
        ],
    ]
}


def normalize_command(text: str) -> str:
    """Translate Thai button labels (and whitespace) into canonical slash commands."""
    t = text.strip()
    if t.startswith("cmd:"):
        t = t[4:].strip()
    return BUTTON_TEXT_MAP.get(t, t)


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


def cmd_menu() -> str:
    return (
        "📋 แผงปุ่มกดลัด ALINA Market Lab (0 บาท — ไม่ต้องใช้ AI Key)\n"
        "• แตะปุ่ม 🌐 เปิดเว็บกราฟมือถือ เพื่อดูกราฟเต็มจอ หรือกด /simple /chart BTC /gauge /equity เพื่อรับรูปในแชต\n"
        "• ระบบฟังคำสั่งต่อเนื่อง 4 นาทีในทุกรอบ 5 นาที (~ตอบทันที 1 วินาทีเมื่อรอบทำงานอยู่)"
    )


def cmd_hourly(root: Path = ROOT) -> str:
    hp_path = root / "data" / "indicator_alerts" / "hourly_snapshot.json"
    if not hp_path.exists():
        return "ยังไม่มีไฟล์ hourly_snapshot.json (รอ Workflow รายชั่วโมงรันรอบแรก หรือรัน scripts/hourly_pulse.py)"
    snap = json.loads(hp_path.read_text(encoding="utf-8"))
    return hourly_pulse.format_telegram_hourly(snap)


def cmd_help() -> str:
    return (
        "คำสั่ง ALINA Lab (โหมด 0 บาท — กดปุ่มล่างจอ หรือพิมพ์ /menu ได้ทันที):\n"
        "🖼️ รูปภาพ & ภาษาคนเข้าใจง่าย:\n"
        "/simple — สรุปภาษาคนเข้าใจง่าย + ไฟจราจรความปลอดภัยตลาด\n"
        "/chart [SYMBOL] — ส่งรูปกราฟแท่งเทียน PNG + เส้นรับ/ต้าน (เช่น /chart BTC)\n"
        "/gauge — ส่งรูปมิเตอร์ไฟจราจรความเสี่ยงตลาด 0–100\n"
        "/lbchart — ส่งกราฟแท่งจัดอันดับอินดิเคเตอร์\n"
        "/equity — ส่งกราฟพอร์ตจำลอง 10,000 บาท\n"
        "/web — ลิงก์เปิดเว็บกราฟมือถือ GitHub Pages\n\n"
        "⏱️ สัญญาณ H1 & เตือนราคา & สมุดเทรด:\n"
        "/hourly — สรุปรายชั่วโมง H1 10 สินทรัพย์ (ปิดแท่งแล้ว)\n"
        "/h1audit — ผลตรวจความแม่นยำกราฟ H1 (1h / 4h / 24h)\n"
        "/alert BTC 100000 — ตั้งเตือนราคา (/alerts ดู, /delalert A1 ลบ)\n"
        "/note [SYM] ข้อความ — จดบันทึกเทรดส่วนตัว (/notes ดูย้อนหลัง)\n\n"
        "🧮 บริหารความเสี่ยง & วิเคราะห์เชิงลึก:\n"
        "/size [SYM งบ ความเสี่ยง%] — คำนวณขนาดไม้+จุดหนี 2xATR (เช่น /size BTC 10000 1)\n"
        "/stress — ผลทดสอบวิกฤต 2020/2022 + Stop Loss 2xATR\n"
        "/corr — เช็กสินทรัพย์วิ่งซ้ำกัน (Correlation Crowding)\n"
        "/status — สภาวะตลาดวันนี้ VIX/DIX/GEX\n"
        "/risk — รายงาน Daily Risk Radar\n"
        "/indicators [SYMBOL] — สัญญาณ indicator ล่าสุด + ผลตรวจตัวเอง\n"
        "/scorecard — คะแนนความแม่นยำ 1d / 5d / 21d + MAE/MFE\n"
        "/leaderboard — อันดับ Historical 20 Indicators\n"
        "/famous — 8 อินดิเคเตอร์ดัง TradingView เทียบ 20 ตัว\n"
        "/consensus — ผลโหวต 3 สาย + Divergence\n"
        "/paper — พอร์ตจำลอง Position-to-Flip\n"
        "/recap [week|month|รหัส] — รีแคปสัปดาห์/เดือน\n"
        "/archive และ /get [latest] — คลังไฟล์สำรอง Telegram Vault (.zip)\n"
        "/health / /set / /levels SPY — ตรวจสุขภาพ, หุ้นไทย, แนวรับ-ต้าน"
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


def cmd_famous(root: Path = ROOT) -> str:
    return telegram_recap_vault.format_telegram_famous_tv(root=root)


def cmd_recap(arg: str = "", root: Path = ROOT) -> str:
    a = arg.strip()
    al = a.lower().lstrip("#")
    period = "weekly"
    pk: str | None = None
    if al in ("", "week", "weekly"):
        period = "weekly"
    elif al in ("month", "monthly"):
        period = "monthly"
    elif re.match(r"^(\d{4})-?w(\d{1,2})$", al):
        m = re.match(r"^(\d{4})-?w(\d{1,2})$", al)
        assert m is not None
        period = "weekly"
        pk = f"{int(m.group(1)):04d}-W{int(m.group(2)):02d}"
    elif re.match(r"^(\d{4})[-_](\d{1,2})$", al):
        m = re.match(r"^(\d{4})[-_](\d{1,2})$", al)
        assert m is not None
        period = "monthly"
        pk = f"{int(m.group(1)):04d}-{int(m.group(2)):02d}"
    else:
        hit = telegram_recap_vault.find_archive_entry(al, root=root)
        if not hit:
            return "ระบุรอบเช่น /recap week, /recap month, /recap 2026-W50 หรือ /recap 2026-12"
        period = str(hit["period"])
        pk = str(hit["key"])

    if pk is not None:
        saved_p = root / "data" / "recaps" / period / f"{pk}.json"
        if saved_p.exists():
            recap = json.loads(saved_p.read_text(encoding="utf-8"))
            return telegram_recap_vault.format_telegram_recap(recap)

    try:
        recap = telegram_recap_vault.build_recap(period, root=root, period_key=pk)
    except ValueError as exc:
        return f"รูปแบบรอบไม่ถูกต้อง: {exc}"
    return telegram_recap_vault.format_telegram_recap(recap)


def cmd_archive(root: Path = ROOT) -> str:
    return telegram_recap_vault.format_telegram_archive_list(root=root)


def cmd_get(arg: str = "", root: Path = ROOT) -> str:
    q = arg.strip() or "latest"
    entry = telegram_recap_vault.find_archive_entry(q, root=root)
    if not entry:
        return f"ไม่พบไฟล์ Archive ที่ตรงกับ '{q}' (พิมพ์ /archive เพื่อดูรหัสที่มีทั้งหมด)"
    kb = round(float(entry.get("zip_bytes", 0)) / 1024.0, 1)
    has_id = bool((entry.get("telegram") or {}).get("file_id"))
    mode_s = "พร้อมดึงจากคลาวด์ Telegram (file_id)" if has_id else "แพ็กใหม่จากไฟล์ใน repo พร้อมแนบส่ง"
    return (
        f"📦 พบชุดสำรอง {entry['period']} {entry['key']} ({entry['window_start']} → {entry['window_end']})\n"
        f"• ไฟล์: {entry['zip_filename']} ({kb:.1f} KB, {entry.get('n_files', 0)} ไฟล์, sha={entry.get('zip_sha16')})\n"
        f"• สถานะ: {mode_s}\n"
        f"• ดูสรุปข้อความรอบนี้: /recap {entry['key']}"
    )


def deliver_vault_archive(token: str, chat_id: str, text: str, root: Path = ROOT) -> bool:
    """When `/get` is invoked in live Telegram, send the matching `.zip` snapshot into chat."""
    parts = text.strip().split(maxsplit=1)
    q = parts[1] if len(parts) > 1 else "latest"
    entry = telegram_recap_vault.find_archive_entry(q, root=root)
    if not entry:
        return False

    caption = f"#vault {entry.get('hashtag', '')} — ALINA {entry['period']} {entry['key']}"
    file_id = (entry.get("telegram") or {}).get("file_id")
    if file_id:
        tg_call(token, "sendDocument", {
            "chat_id": chat_id,
            "document": file_id,
            "caption": caption[:950],
        })
        return True

    recap_p = root / str(entry.get("recap_json") or "")
    if recap_p.exists():
        recap = json.loads(recap_p.read_text(encoding="utf-8"))
    else:
        recap = telegram_recap_vault.build_recap(entry["period"], root=root, period_key=entry["key"])

    with tempfile.TemporaryDirectory() as td:
        zip_p = Path(td) / entry.get("zip_filename", f"alina_{entry['period']}_{entry['key']}.zip")
        zip_meta = telegram_recap_vault.pack_vault_zip(recap, zip_p, root=root)
        doc_res = telegram_recap_vault._tg_send_zip_multipart(
            token, chat_id, zip_p, upload_name=zip_meta["zip_filename"], caption=caption
        )
        doc_msg = doc_res.get("result") or {}
        doc_obj = doc_msg.get("document") or {}
        if doc_obj.get("file_id"):
            telegram_recap_vault.upsert_archive_index(
                recap,
                zip_meta,
                telegram_meta={
                    "sent_utc": telegram_recap_vault.datetime.now(
                        telegram_recap_vault.timezone.utc
                    ).isoformat(timespec="seconds"),
                    "doc_message_id": doc_msg.get("message_id"),
                    "file_id": doc_obj.get("file_id"),
                    "file_unique_id": doc_obj.get("file_unique_id"),
                    "pinned": False,
                },
                root=root,
            )
    return True


def _load_json_safe(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return {}


def cmd_simple(root: Path = ROOT) -> str:
    txt = chart_renderer.format_simple_thai_report(root=root)
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    extras: list[str] = []
    ood_blk = (intel.get("ood_dissimilarity") or {}).get("blocked_assets") or []
    if ood_blk:
        extras.append(f"⛔ OOD Guard เตือนตลาดเพี้ยน: {', '.join(ood_blk)} — อย่าเพิ่งเชื่อสัญญาณ")
    mp_a = (intel.get("meta_probability") or {}).get("assets") or {}
    best = [
        (s, m.get("win_prob_pct"), m.get("direction"))
        for s, m in mp_a.items()
        if isinstance(m.get("win_prob_pct"), (int, float))
    ]
    if best:
        top_s, top_p, top_d = max(best, key=lambda x: x[1])
        extras.append(f"🎲 Meta-Prob สูงสุด: {top_s} [{top_d}] โอกาสถูก ~{top_p:.1f}% (เช็กทุกตัวพิมพ์ /prob หรือ /debate {top_s})")
    if extras:
        return txt + "\n" + "\n".join(extras)
    return txt


def cmd_prob(arg: str = "", root: Path = ROOT) -> str:
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    if not intel or not intel.get("meta_probability"):
        return "ยังไม่มีข้อมูล Meta-Probability / OOD (รอ Daily Pipeline หรือรัน scripts/quant_intelligence.py)"
    return quant_alpha_v2.format_telegram_prob_and_ood(intel, sym=arg)


def cmd_ood(arg: str = "", root: Path = ROOT) -> str:
    return cmd_prob(arg=arg, root=root)


def cmd_cone(arg: str = "", root: Path = ROOT) -> str:
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    if not intel or not intel.get("price_cones"):
        return "ยังไม่มีข้อมูล Calibrated Price Cones (รัน scripts/quant_intelligence.py)"
    return quant_alpha_v2.format_telegram_cone(intel, sym=arg or "BTC")


def cmd_debate(arg: str = "", provider: str = "none", root: Path = ROOT) -> str:
    sym = (arg.strip().split()[0].upper() if arg.strip() else "BTC")
    res = quant_alpha_v2.run_bull_bear_debate(symbol=sym, provider=provider, root=root)
    return str(res["formatted_telegram"])


def cmd_web() -> str:
    return (
        "🌐 แดชบอร์ดกราฟมือถือ ALINA (อัปเดตล่าสุด · ดูบนมือถือได้เลย)\n"
        f"• เปิดเว็บ: {chart_renderer.WEB_DASHBOARD_URL}\n"
        "• มีกราฟ SVG, ไฟจราจรความเสี่ยง, ภาษาคนเข้าใจง่าย, ทดสอบวิกฤต 2020/2022, H1 10 สินทรัพย์\n"
        "• หรือพิมพ์ /chart BTC /gauge /equity เพื่อรับรูป PNG ในแชตนี้ทันที"
    )


def cmd_h1audit(root: Path = ROOT) -> str:
    return hourly_pulse.format_telegram_h1_audit(root=root)


def cmd_corr(root: Path = ROOT) -> str:
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    if not intel:
        return "ยังไม่มีไฟล์ intelligence_latest.json (รอ Daily Pipeline หรือรัน scripts/quant_intelligence.py)"
    return quant_intelligence.format_telegram_correlation(intel)


def cmd_stress(root: Path = ROOT) -> str:
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    if not intel:
        return "ยังไม่มีไฟล์ intelligence_latest.json (รอ Daily Pipeline หรือรัน scripts/quant_intelligence.py)"
    return quant_intelligence.format_telegram_stress_and_stops(intel)


def cmd_size(arg: str = "", root: Path = ROOT) -> str:
    parts = [x for x in arg.strip().split() if x]
    sym = "BTC"
    budget = 10000.0
    risk_pct = 1.0
    if parts:
        sym = parts[0].upper()
    try:
        if len(parts) >= 2:
            budget = float(parts[1].replace(",", ""))
        if len(parts) >= 3:
            risk_pct = float(parts[2].replace("%", ""))
    except ValueError:
        return "รูปแบบคำสั่ง: /size [SYMBOL] [งบบาท] [ความเสี่ยง%]\nตัวอย่าง: /size BTC 10000 1 หรือ /size GOLD 20000 1.5"
    if budget <= 0 or risk_pct <= 0 or risk_pct > 25:
        return "ระบุงบ > 0 บาท และความเสี่ยง 0.1–25% (ตัวอย่าง: /size BTC 10000 1)"
    try:
        res = quant_intelligence.compute_position_size(sym, budget, risk_pct=risk_pct, root=root)
    except ValueError as exc:
        return f"{exc} (ลอง BTC, ETH, SPY, EURUSD, GOLD)"
    return quant_intelligence.format_telegram_position_size(res)


def _alerts_path(root: Path = ROOT) -> Path:
    return root / "data" / "collect" / "price_alerts.json"


def _notes_path(root: Path = ROOT) -> Path:
    return root / "data" / "collect" / "trade_notes.jsonl"


def _current_asset_price(sym: str, root: Path = ROOT) -> float | None:
    hr = _load_json_safe(root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    hrow = (hr.get("symbols") or {}).get(sym)
    if hrow:
        px = hrow.get("live_price") or hrow.get("close")
        if px is not None:
            return float(px)
    dl = _load_json_safe(root / "data" / "indicator_alerts" / "latest_snapshot.json")
    drow = (dl.get("scan_by_symbol") or {}).get(sym)
    if drow and drow.get("close") is not None:
        return float(drow["close"])
    return None


def cmd_alert(arg: str = "", root: Path = ROOT) -> str:
    parts = [x for x in arg.strip().split() if x]
    if len(parts) < 2:
        return (
            "🔔 ตั้งเตือนราคาถึงเป้า (ตรวจทุกชั่วโมงตอนปิดแท่ง H1):\n"
            "• ตัวอย่าง: /alert BTC 100000  (ระบบเดาทิศทางอัตโนมัติเทียบราคาปัจจุบัน)\n"
            "• หรือระบุทิศทาง: /alert GOLD above 2750 หรือ /alert SPY below 580\n"
            "• ดูทั้งหมด: /alerts | ลบ: /delalert A1"
        )
    sym = parts[0].upper()
    dir_in: str | None = None
    price_tok = parts[1]
    if len(parts) >= 3:
        d_raw = parts[1].lower()
        if d_raw in ("above", "up", ">", ">=", "สูงกว่า"):
            dir_in = "above"
        elif d_raw in ("below", "down", "<", "<=", "ต่ำกว่า"):
            dir_in = "below"
        price_tok = parts[2]
    try:
        target = float(price_tok.replace(",", ""))
    except ValueError:
        return f"ราคาเป้าหมาย '{price_tok}' ไม่ใช่ตัวเลข (ตัวอย่าง: /alert BTC 100000)"
    if target <= 0:
        return "ราคาเป้าหมายต้องมากกว่า 0"

    cur_px = _current_asset_price(sym, root=root)
    if dir_in is None:
        dir_in = "above" if (cur_px is None or target >= cur_px) else "below"

    pa_path = _alerts_path(root=root)
    pa_path.parent.mkdir(parents=True, exist_ok=True)
    data = _load_json_safe(pa_path) or {"alerts": []}
    alerts = list(data.get("alerts") or [])
    max_num = 0
    for a in alerts:
        m = re.match(r"^A(\d+)$", str(a.get("id") or ""), re.IGNORECASE)
        if m:
            max_num = max(max_num, int(m.group(1)))
    aid = f"A{max_num + 1}"
    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    alerts.append({
        "id": aid,
        "symbol": sym,
        "direction": dir_in,
        "target_price": round(target, 6),
        "created_utc": now_iso,
        "triggered_utc": None,
    })
    pa_path.write_text(json.dumps({"updated_utc": now_iso, "alerts": alerts}, indent=2, ensure_ascii=False), encoding="utf-8")
    dir_th = "ทะลุขึ้น >=" if dir_in == "above" else "ร่วงลง <="
    cur_note = f" (ราคาล่าสุด ~{cur_px:,.4g})" if cur_px is not None else ""
    return f"🔔 บันทึกแจ้งเตือน [{aid}] {sym} {dir_th} {target:,.4g}{cur_note} เรียบร้อย (ลบ: /delalert {aid})"


def cmd_alerts(root: Path = ROOT) -> str:
    data = _load_json_safe(_alerts_path(root=root))
    alerts = data.get("alerts") or []
    if not alerts:
        return "🔔 ยังไม่มีรายการเตือนราคา (ตั้งใหม่เช่น /alert BTC 100000 หรือ /alert GOLD below 2550)"
    active = [a for a in alerts if not a.get("triggered_utc")]
    trig = [a for a in alerts if a.get("triggered_utc")]
    lines = [f"🔔 รายการแจ้งเตือนราคา (รอทำงาน {len(active)} · แจ้งไปแล้ว {len(trig)}):"]
    for a in active[-12:]:
        dir_th = "≥" if a.get("direction") == "above" else "≤"
        lines.append(f"• [{a['id']}] {a['symbol']} {dir_th} {a['target_price']:,.4g}")
    for a in trig[-4:]:
        lines.append(f"• ✅ [{a['id']}] {a['symbol']} ถึงเป้า {a.get('triggered_price', a['target_price']):,.4g} แล้ว")
    lines.append("• ลบรายการ: /delalert A1 หรือ /delalert all")
    return "\n".join(lines)


def cmd_delalert(arg: str = "", root: Path = ROOT) -> str:
    q = arg.strip()
    if not q:
        return "ระบุรหัสที่ต้องการลบ เช่น /delalert A1 หรือ /delalert all"
    pa_path = _alerts_path(root=root)
    data = _load_json_safe(pa_path)
    alerts = list(data.get("alerts") or [])
    if q.lower() == "all":
        pa_path.parent.mkdir(parents=True, exist_ok=True)
        pa_path.write_text(json.dumps({"updated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "alerts": []}, indent=2), encoding="utf-8")
        return f"🗑️ ลบการแจ้งเตือนราคาทั้งหมด ({len(alerts)} รายการ) แล้ว"
    kept = [a for a in alerts if str(a.get("id") or "").lower() != q.lower()]
    if len(kept) == len(alerts):
        return f"ไม่พบรหัสเตือนราคา '{q}' (ดูรายการด้วย /alerts)"
    pa_path.write_text(json.dumps({"updated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "alerts": kept}, indent=2, ensure_ascii=False), encoding="utf-8")
    return f"🗑️ ลบการแจ้งเตือนราคา [{q.upper()}] แล้ว (คงเหลือ {len(kept)} รายการ)"


def cmd_note(arg: str = "", root: Path = ROOT) -> str:
    txt = arg.strip()
    if not txt:
        return (
            "📒 บันทึกการเทรดส่วนตัว (Trade Diary):\n"
            "• ตัวอย่าง: /note BTC รอย่อแถว 95000 ค่อยดูจังหวะ\n"
            "• หรือจดทั่วไป: /note วันนี้ตลาดผันผวนสูงลดขนาดไม้เหลือ 50%\n"
            "• ดูย้อนหลัง: /notes"
        )
    parts = txt.split(maxsplit=1)
    known_syms = {"SPY", "BTC", "ETH", "EURUSD", "GOLD", "USDTHB", "NVDA", "AAPL", "TSLA", "SET_TH", "SET", "QQQ"}
    sym = "GENERAL"
    body = txt
    if len(parts) == 2 and parts[0].upper() in known_syms:
        sym = parts[0].upper()
        body = parts[1].strip()
    np_path = _notes_path(root=root)
    np_path.parent.mkdir(parents=True, exist_ok=True)
    existing = []
    if np_path.exists():
        existing = [ln for ln in np_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    nid = f"N{len(existing) + 1}"
    now_utc = datetime.now(timezone.utc)
    entry = {
        "id": nid,
        "ts_utc": now_utc.isoformat(timespec="seconds"),
        "ts_th": now_utc.astimezone(ICT_TZ).strftime("%d/%m %H:%M น."),
        "symbol": sym,
        "text": body,
    }
    with np_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return f"📒 บันทึกเข้าสมุด [{nid}] ({sym}) แล้ว: {body[:120]}\nดูทั้งหมดด้วย /notes (รวม {len(existing) + 1} บันทึก)"


def cmd_notes(arg: str = "", root: Path = ROOT) -> str:
    limit = 8
    if arg.strip().isdigit():
        limit = max(1, min(30, int(arg.strip())))
    np_path = _notes_path(root=root)
    if not np_path.exists():
        return "📒 ยังไม่มีบันทึกในสมุดเทรด (เริ่มจดได้ด้วย: /note BTC รอดูจังหวะหลัง FOMC)"
    rows = []
    for raw in np_path.read_text(encoding="utf-8").splitlines():
        s = raw.strip()
        if s:
            try:
                rows.append(json.loads(s))
            except Exception:                                    # noqa: BLE001
                continue
    if not rows:
        return "📒 ยังไม่มีบันทึกในสมุดเทรด"
    lines = [f"📒 สมุดบันทึกเทรดส่วนตัว (ล่าสุด {min(limit, len(rows))}/{len(rows)}):"]
    for r in reversed(rows[-limit:]):
        lines.append(f"• [{r.get('id', '?')}] {r.get('ts_th', '?')} · {r.get('symbol', 'GENERAL')}: {r.get('text', '')}")
    return "\n".join(lines)


def _load_chart_ohlc(sym: str, root: Path = ROOT) -> pd.DataFrame:
    sym_u = sym.upper()
    cache = _load_json_safe(root / "data" / "indicator_alerts" / "hourly_bars_cache.json")
    recs = (cache.get("symbols") or {}).get(sym_u) or []
    if recs:
        df = pd.DataFrame(recs)
        df["ts"] = pd.to_datetime(df["t"], utc=True)
        return df.rename(columns={"o": "open", "h": "high", "l": "low", "c": "close", "v": "volume"}).set_index("ts")[
            ["open", "high", "low", "close", "volume"]
        ]
    u_csv = root / "data" / "universe" / f"{sym_u}.csv"
    if u_csv.exists():
        df = pd.read_csv(u_csv)
        dcol = "date" if "date" in df.columns else df.columns[0]
        df["ts"] = pd.to_datetime(df[dcol], utc=True)
        df = df.set_index("ts")
        if "volume" not in df.columns:
            df["volume"] = 0.0
        return df[["open", "high", "low", "close", "volume"]].tail(80)
    return pd.DataFrame()


def _load_symbol_levels(sym: str, root: Path = ROOT) -> dict[str, Any] | None:
    lv_p = root / "data" / "levels" / "levels_latest.csv"
    if not lv_p.exists():
        return None
    try:
        df = pd.read_csv(lv_p)
        hit = df[df["instrument"].astype(str).str.upper() == sym.upper()]
        if hit.empty:
            return None
        r = hit.iloc[0]
        return {
            "pdh": float(r["pdh"]) if pd.notna(r.get("pdh")) else None,
            "pdl": float(r["pdl"]) if pd.notna(r.get("pdl")) else None,
            "pivot": float(r["pivot"]) if pd.notna(r.get("pivot")) else None,
            "pivot_r1": float(r["pivot_r1"]) if pd.notna(r.get("pivot_r1")) else None,
            "pivot_s1": float(r["pivot_s1"]) if pd.notna(r.get("pivot_s1")) else None,
        }
    except Exception:                                            # noqa: BLE001
        return None


def cmd_chart(arg: str = "", root: Path = ROOT) -> str:
    sym = (arg.strip().split()[0].upper() if arg.strip() else "BTC")
    df = _load_chart_ohlc(sym, root=root)
    if df.empty:
        return f"ไม่พบข้อมูลราคาสำหรับวาดกราฟ {sym} (ลอง BTC, ETH, SPY, EURUSD, GOLD, USDTHB, NVDA, AAPL, TSLA, SET_TH)"
    c_last = float(df["close"].iloc[-1])
    hr = _load_json_safe(root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    hrow = (hr.get("symbols") or {}).get(sym) or {}
    bias = hrow.get("bias", "?")
    nv = hrow.get("net_vote_pct")
    nv_s = f" ({nv:+.0f}%)" if isinstance(nv, (int, float)) else ""
    return (
        f"🕯️ กราฟแท่งเทียน {sym} @ {c_last:,.4g} | ทิศทาง H1: {bias}{nv_s}\n"
        f"⚠️ PAPER / OBSERVATION ONLY | ดูทุกตัวบนเว็บ: {chart_renderer.WEB_DASHBOARD_URL}"
    )


def cmd_gauge(root: Path = ROOT) -> str:
    brief = _load_json_safe(root / "briefs" / "latest.json")
    rr = _load_json_safe(root / "data" / "risk_radar" / "latest.json")
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    score, zone, _ = chart_renderer.compute_risk_score(brief, rr, intel)
    return (
        f"🚦 มิเตอร์ความปลอดภัยตลาด: {score}/100 ({zone})\n"
        f"• Overall Risk: {rr.get('overall_risk_classification', '?')} | VIX: {(brief.get('state') or {}).get('vix', '?')}\n"
        f"• PAPER / OBSERVATION ONLY"
    )


def cmd_lbchart(root: Path = ROOT) -> str:
    lb = _load_json_safe(root / "data" / "indicator_alerts" / "historical_leaderboard.json")
    if not lb:
        return "ยังไม่มีไฟล์ historical_leaderboard.json"
    top = (lb.get("leaderboard") or [])[:3]
    top_s = ", ".join(f"{r['indicator']}({r['mean_oos_sharpe']:+.2f})" for r in top)
    return f"🏆 กราฟอันดับ Indicator OOS Sharpe | Top3: {top_s}\n⚠️ PAPER / OBSERVATION ONLY"


def cmd_equity(root: Path = ROOT) -> str:
    pp = _load_json_safe(root / "data" / "indicator_alerts" / "paper_equity.json")
    intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    curve = (intel.get("oos_equity_curve_10k") or {}).get("strategy_thb") or []
    end_s = f" | Top5 10,000฿ OOS → {curve[-1]:,.0f}฿" if curve else ""
    return (
        f"📈 กราฟพอร์ตจำลอง 10,000 บาท (Closed Trades: {pp.get('n_closed_trades', 0)}, "
        f"Sum {pp.get('cum_closed_net_pct', 0.0):+.2f}%{end_s})\n⚠️ PAPER / OBSERVATION ONLY"
    )


def cmd_pro(root: Path = ROOT) -> str:
    dm = _load_json_safe(root / "data" / "pro" / "derivatives_macro.json")
    qa = _load_json_safe(root / "data" / "pro" / "quant_alpha_v5.json")
    sc = _load_json_safe(root / "data" / "pro" / "screener_structure.json")
    if not (dm or qa or sc):
        return "ยังไม่มีข้อมูล ALINA Pro v5 (รอ pipeline รันรอบถัดไป)"
    tg = dm.get("thai_gold_965") or {}
    hmm = (qa.get("regimes_and_signals") or {}).get("market_hmm") or {}
    hrp = (qa.get("portfolio_and_superbots") or {}).get("hrp_weights") or {}
    cash = (qa.get("portfolio_and_superbots") or {}).get("dynamic_cash_buffer_pct")
    sbs = (qa.get("portfolio_and_superbots") or {}).get("superbots") or {}
    al = (sc.get("smart_alerts") or [])[:4]
    lines = [
        "🚀 ALINA Pro v5 Executive Summary",
        f"• ทองแท่ง 96.5%: ≈ ฿{int(tg.get('fair_thb_per_baht') or 0):,}/บาท (XAU ${tg.get('xau_usd', '?')} · USDTHB {tg.get('usdthb', '?')})",
        f"• Market HMM: {hmm.get('dominant_state', '?')} (Bull {(hmm.get('BULL_CALM', 0)*100):.0f}% / Chop {(hmm.get('SIDEWAYS_CHOP', 0)*100):.0f}% / Crisis {(hmm.get('HIGH_VOL_CRISIS', 0)*100):.0f}%)",
        f"• Cash Buffer: {cash}% | HRP: " + ", ".join(f"{k} {v*100:.0f}%" for k, v in hrp.items()),
    ]
    if sbs:
        lines.append("• Super-Bots ฿10k:")
        for k, b in sbs.items():
            lines.append(f"  - {k}: ฿{b.get('equity_end_thb', 10000):,.0f} ({b.get('net_ret_pct', 0):+.2f}% | DD {b.get('max_dd_pct', 0):.1f}%)")
    if al:
        lines.append("• Smart Alerts:")
        for a in al:
            lines.append(f"  - [{a.get('priority')}] {a.get('asset')}: {a.get('msg')}")
    return "\n".join(lines)


def cmd_superbots(root: Path = ROOT) -> str:
    qa = _load_json_safe(root / "data" / "pro" / "quant_alpha_v5.json")
    sbs = ((qa.get("portfolio_and_superbots") or {}).get("superbots")) or {}
    if not sbs:
        return "ยังไม่มีข้อมูล Super-Bots (`data/pro/quant_alpha_v5.json`)"
    pbo = ((qa.get("dsr_pbo") or {}).get("pbo_cscv") or {})
    lines = [
        "🏦 Institutional Super-Bots (เริ่ม ฿10,000 · Causal Next-Bar-Open)",
        f"• CSCV PBO (ความเสี่ยง Overfit): {pbo.get('pbo_pct', '?')}% ({pbo.get('verdict', '')})",
    ]
    for name, b in sbs.items():
        lines.append(
            f"• {name}: ฿{b.get('equity_end_thb', 10000):,.0f} ({b.get('net_ret_pct', 0):+.2f}%)\n"
            f"  Sharpe {b.get('sharpe', 0):.2f} | Calmar {b.get('calmar', 0):.2f} | MaxDD {b.get('max_dd_pct', 0):.1f}% | Trades {b.get('n_trades', 0)}"
        )
    return "\n".join(lines)


def cmd_flow(root: Path = ROOT) -> str:
    dm = _load_json_safe(root / "data" / "pro" / "derivatives_macro.json")
    if not dm:
        return "ยังไม่มีข้อมูล Flow & Macro (`data/pro/derivatives_macro.json`)"
    obi = (dm.get("orderbook_imbalance") or {}).get("BTC") or {}
    cvd = (dm.get("taker_cvd") or {}).get("BTC") or {}
    btc_d = (dm.get("derivatives_by_asset") or {}).get("BTC") or {}
    opts = (dm.get("options") or {}).get("BTC") or {}
    liq = (dm.get("macro_liquidity") or {}).get("fed_net_liquidity") or {}
    tg = dm.get("thai_gold_965") or {}
    ok_cnt = sum(1 for v in (dm.get("feed_health") or {}).values() if v.get("status") == "OK")
    tot_cnt = len(dm.get("feed_health") or {})
    lines = [
        f"🌊 Derivatives & Macro Flow (Feeds {ok_cnt}/{tot_cnt} OK)",
        f"• ทองแท่ง 96.5%: ฿{int(tg.get('fair_thb_per_baht') or 0):,}/บาท (รับซื้อ ~฿{tg.get('bar_bid_approx_thb', '?'):,} / ขาย ~฿{tg.get('bar_ask_approx_thb', '?'):,})",
        f"• BTC Funding 8h: {btc_d.get('oi_weighted_funding_8h_pct', '?')}% (Ann {btc_d.get('funding_ann_pct', '?')}%) | OI ${btc_d.get('agg_oi_usd_m', '?')}M",
        f"• BTC OBI (Top-20): {obi.get('obi_pct', '?')}% ({obi.get('bias', '?')}) | CVD Net ${cvd.get('net_cvd_usd_m', '?')}M (Buy {cvd.get('taker_buy_pct', '?')}%)",
        f"• Deribit BTC Max Pain: ${opts.get('max_pain', '?')} (DVOL {opts.get('dvol', '?')} | PCR {opts.get('put_call_oi_ratio', '?')})",
        f"• Fed Net Liquidity: ${liq.get('net_liq_usd_bn', '?')}B ({liq.get('regime', '?')})",
    ]
    return "\n".join(lines)


def cmd_structure(arg: str = "", root: Path = ROOT) -> str:
    sc = _load_json_safe(root / "data" / "pro" / "screener_structure.json")
    if not sc:
        return "ยังไม่มีข้อมูล Screener & Structure (`data/pro/screener_structure.json`)"
    sym = (arg.strip().split()[0].upper() if arg.strip() else "BTC")
    st = (sc.get("structure") or {}).get(sym) or {}
    lines = [f"📐 Market Structure & Screener ({sym})"]
    if st:
        vp = st.get("vpvr") or {}
        av = st.get("anchored_vwap") or {}
        lines.extend([
            f"• Close: {st.get('close', '?')} | D1 RSI Div: {st.get('rsi_divergence_d1', 'NONE')} | Sweep: {st.get('last_bar_sweep', 'NONE')}",
            f"• VPVR: VAL {vp.get('val', '?')} | POC {vp.get('poc', '?')} | VAH {vp.get('vah', '?')}",
            f"• Anchored VWAP (SwingLo/Hi): {(av.get('swing_low') or {}).get('vwap', '?')} / {(av.get('swing_high') or {}).get('vwap', '?')}",
        ])
    sec = ((sc.get("sector_rotation") or {}).get("sector_ranking") or [])[:3]
    if sec:
        lines.append("• Top Sectors 20d: " + " | ".join(f"{r['sector']} ({r['avg_ret_20d_pct']:+.1f}%)" for r in sec))
    sq = [r["symbol"] for r in (sc.get("squeeze_radar") or []) if r.get("squeeze")][:4]
    if sq:
        lines.append("• Volatility Squeeze: " + ", ".join(sq))
    return "\n".join(lines)


def deliver_visual_photo(
    token: str,
    chat_id: str,
    norm_cmd: str,
    root: Path = ROOT,
    reply_markup: dict[str, Any] | None = None,
) -> bool:
    """Render and send PNG visual chart into live Telegram chat for /chart, /gauge, /lbchart, /equity."""
    parts = norm_cmd.strip().split(maxsplit=1)
    low_c = parts[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""

    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        if low_c.startswith("/chart"):
            sym = (arg.split()[0].upper() if arg else "BTC")
            df = _load_chart_ohlc(sym, root=root)
            if df.empty:
                return False
            hr = _load_json_safe(root / "data" / "indicator_alerts" / "hourly_snapshot.json")
            intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
            cone_entry = ((intel.get("price_cones") or {}).get("assets") or {}).get(sym)
            hrow = (hr.get("symbols") or {}).get(sym) or {}
            levels = _load_symbol_levels(sym, root=root)
            out_png = chart_renderer.render_candlestick_png(
                sym, df, td_path / f"chart_{sym}.png", levels=levels, flips=hrow.get("flips") or [], price_cone=cone_entry
            )
            chart_renderer.send_telegram_photo(
                token, chat_id, out_png, caption=cmd_chart(sym, root=root), reply_markup=reply_markup
            )
            return True

        if low_c.startswith("/cone"):
            sym = (arg.split()[0].upper() if arg else "BTC")
            df = _load_chart_ohlc(sym, root=root)
            if df.empty:
                return False
            intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
            cone_entry = ((intel.get("price_cones") or {}).get("assets") or {}).get(sym)
            meta_entry = ((intel.get("meta_probability") or {}).get("assets") or {}).get(sym)
            ood_entry = ((intel.get("ood_dissimilarity") or {}).get("assets") or {}).get(sym)
            out_png = chart_renderer.render_price_cone_png(
                sym, df, cone_entry, meta_entry, ood_entry, td_path / f"cone_{sym}.png"
            )
            chart_renderer.send_telegram_photo(
                token, chat_id, out_png, caption=cmd_cone(sym, root=root), reply_markup=reply_markup
            )
            return True

        if low_c.startswith("/gauge"):
            brief = _load_json_safe(root / "briefs" / "latest.json")
            rr = _load_json_safe(root / "data" / "risk_radar" / "latest.json")
            intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
            out_png = chart_renderer.render_risk_gauge_png(brief, rr, intel, td_path / "risk_gauge.png")
            chart_renderer.send_telegram_photo(
                token, chat_id, out_png, caption=cmd_gauge(root=root), reply_markup=reply_markup
            )
            return True

        if low_c.startswith("/lbchart"):
            lb = _load_json_safe(root / "data" / "indicator_alerts" / "historical_leaderboard.json")
            if not lb:
                return False
            fam = _load_json_safe(root / "data" / "indicator_alerts" / "famous_tv_benchmark.json") or None
            out_png = chart_renderer.render_leaderboard_png(lb, fam, td_path / "leaderboard.png")
            chart_renderer.send_telegram_photo(
                token, chat_id, out_png, caption=cmd_lbchart(root=root), reply_markup=reply_markup
            )
            return True

        if low_c.startswith("/equity"):
            pp = _load_json_safe(root / "data" / "indicator_alerts" / "paper_equity.json")
            intel = _load_json_safe(root / "data" / "indicator_alerts" / "intelligence_latest.json")
            if not pp and not intel:
                return False
            out_png = chart_renderer.render_paper_equity_png(pp, intel, td_path / "paper_equity.png")
            chart_renderer.send_telegram_photo(
                token, chat_id, out_png, caption=cmd_equity(root=root), reply_markup=reply_markup
            )
            return True

    return False


def handle_text(text: str, provider: str = "dry-run", root: Path = ROOT) -> str:
    t = normalize_command(text)
    low = t.lower()
    arg = t.split(maxsplit=1)[1] if len(t.split(maxsplit=1)) > 1 else ""
    if low.startswith("/menu"):
        return cmd_menu()
    if low.startswith("/simple") or low.startswith("/eli5"):
        return cmd_simple(root=root)
    if low.startswith("/debate"):
        return cmd_debate(arg, provider=provider, root=root)
    if low.startswith("/prob"):
        return cmd_prob(arg, root=root)
    if low.startswith("/ood"):
        return cmd_ood(arg, root=root)
    if low.startswith("/cone"):
        return cmd_cone(arg, root=root)
    if low.startswith("/web"):
        return cmd_web()
    if low.startswith("/chart"):
        return cmd_chart(arg, root=root)
    if low.startswith("/gauge"):
        return cmd_gauge(root=root)
    if low.startswith("/lbchart"):
        return cmd_lbchart(root=root)
    if low.startswith("/equity"):
        return cmd_equity(root=root)
    if low.startswith("/h1audit"):
        return cmd_h1audit(root=root)
    if low.startswith("/hourly") or low == "/h1":
        return cmd_hourly(root=root)
    if low.startswith("/size"):
        return cmd_size(arg, root=root)
    if low.startswith("/corr"):
        return cmd_corr(root=root)
    if low.startswith("/stress"):
        return cmd_stress(root=root)
    if low.startswith("/delalert"):
        return cmd_delalert(arg, root=root)
    if low.startswith("/alerts"):
        return cmd_alerts(root=root)
    if low.startswith("/alert"):
        return cmd_alert(arg, root=root)
    if low.startswith("/notes"):
        return cmd_notes(arg, root=root)
    if low.startswith("/note"):
        return cmd_note(arg, root=root)
    if low in ("/start", "/help", "help"):
        return cmd_help()
    if low.startswith("/status"):
        return cmd_status()
    if low.startswith("/risk"):
        return cmd_risk()
    if low.startswith("/indicators") or low.startswith("/ind") or low.startswith("/signals"):
        return cmd_indicators(arg)
    if low.startswith("/scorecard") or low.startswith("/audit"):
        return cmd_scorecard()
    if low.startswith("/leaderboard") or low.startswith("/lb"):
        return cmd_leaderboard()
    if low.startswith("/famous") or low.startswith("/tv") or low.startswith("/opensource"):
        return cmd_famous(root=root)
    if low.startswith("/consensus") or low.startswith("/vote"):
        return cmd_consensus()
    if low.startswith("/paper") or low.startswith("/pnl"):
        return cmd_paper()
    if low.startswith("/recap") or low.startswith("/summary"):
        return cmd_recap(arg, root=root)
    if low.startswith("/archive") or low.startswith("/vault") or low.startswith("/history"):
        return cmd_archive(root=root)
    if low.startswith("/get"):
        return cmd_get(arg or "latest", root=root)
    if low.startswith("/health") or low.startswith("/check"):
        return cmd_health()
    if low.startswith("/set"):
        return cmd_set()
    if low.startswith("/levels"):
        return cmd_levels(arg)
    if low.startswith("/pro"):
        return cmd_pro(root=root)
    if low.startswith("/superbots"):
        return cmd_superbots(root=root)
    if low.startswith("/flow"):
        return cmd_flow(root=root)
    if low.startswith("/structure"):
        return cmd_structure(arg, root=root)

    if provider == "none":
        return (
            "🤖 บอททำงานในโหมด 0 บาท (ไม่ใช้ AI API Key)\n"
            "แตะปุ่มด้านล่าง หรือพิมพ์ /simple /chart BTC /gauge /hourly /ind [SYMBOL] /size /alert /note /menu"
        )

    ctx = ask.build_context(with_catalog=False, max_pack_chars=18000)
    user_msg = f"{ctx}\n\n=== QUESTION ===\n{t}"
    if provider == "dry-run":
        return f"[dry-run AI] context={len(user_msg):,} chars | rules={len(ask.SYSTEM_RULES)} chars | q={t}"
    if provider == "gemini":
        key = _cfg("GEMINI_API_KEY", "gemini_key")
        if not key:
            return "ยังไม่ได้ตั้ง GEMINI_API_KEY (ใช้ /menu หรือปุ่มกดลัดฟรีทั้งหมดได้ทันที)"
        try:
            return ask.call_gemini_native(key, "gemini-flash-latest", ask.SYSTEM_RULES, user_msg)
        except urllib.error.HTTPError as exc:
            return f"⚠️ Gemini AI ติดคิวหนาแน่นชั่วคราว (HTTP {exc.code}) — ลองถามใหม่อีกครั้ง หรือกดปุ่มลัดด้านล่างใช้งานฟรี 0 บาทได้ทันที"
        except Exception as exc:                                    # noqa: BLE001
            return f"⚠️ Gemini AI ไม่ตอบสนองชั่วคราว ({type(exc).__name__}) — กดปุ่มลัดด้านล่างใช้งานได้ทันที"
    if provider == "groq":
        key = _cfg("GROQ_API_KEY", "groq_key")
        if not key:
            return "ยังไม่ได้ตั้ง GROQ_API_KEY (ใช้ /menu หรือปุ่มกดลัดฟรีทั้งหมดได้ทันที)"
        return ask.call_openai_compat(
            "https://api.groq.com/openai/v1/chat/completions",
            key, "llama-3.3-70b-versatile", ask.SYSTEM_RULES, user_msg,
        )
    return "Unsupported provider"


def tg_call(token: str, method: str, payload: dict | None = None) -> dict:
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    for attempt in range(1, 4):
        req = urllib.request.Request(url, data=data, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=35) as r:
                return json.loads(r.read().decode())
        except urllib.error.HTTPError:
            raise
        except (urllib.error.URLError, ConnectionResetError, TimeoutError, OSError):
            if attempt >= 3:
                raise
            time.sleep(0.8 * attempt)
    return {"ok": False}


def setup_bot_menu(token: str, chat_id: str | None = None) -> dict[str, Any]:
    """Register native Telegram slash Menu and push persistent Thai keypad + inline panel."""
    cmd_res = tg_call(token, "setMyCommands", {"commands": BOT_COMMANDS})
    sent_messages = 0
    if chat_id:
        tg_call(token, "sendMessage", {
            "chat_id": chat_id,
            "text": (
                "🔘 อัปเดตแผงปุ่มกดถาวร + กราฟรูปภาพ + โหมดภาษาคนแล้ว!\n"
                "• แตะปุ่มด้านล่าง หรือเปิดเว็บกราฟมือถือได้ที่เมนูด้านล่างนี้\n"
                "• โหมด GitHub Actions ตอบตามรอบคิว — อยากให้ตอบใน 1 วิ ตลอด 24 ชม. ใช้ Google Apps Script (Code.gs)"
            ),
            "reply_markup": {"remove_keyboard": True},
        })
        sent_messages += 1
        tg_call(token, "sendMessage", {
            "chat_id": chat_id,
            "text": cmd_menu(),
            "reply_markup": MAIN_INLINE_MENU,
        })
        sent_messages += 1
    return {"set_commands_ok": bool(cmd_res.get("ok", True)), "sent_messages": sent_messages}


def poll_once(
    token: str,
    allowed_chat: str,
    provider: str,
    root: Path = ROOT,
    poll_timeout: int = 5,
) -> int:
    offset = 0
    if OFFSET_FILE.exists():
        offset = int(json.loads(OFFSET_FILE.read_text()).get("offset", 0))
    res = tg_call(
        token,
        "getUpdates",
        {"offset": offset, "timeout": int(poll_timeout), "allowed_updates": ["message", "callback_query"]},
    )
    updates = res.get("result", [])
    handled = 0
    for u in updates:
        offset = max(offset, int(u["update_id"]) + 1)
        cb = u.get("callback_query")
        from_callback = False
        if cb:
            cb_id = str(cb.get("id", ""))
            cb_msg = cb.get("message") or {}
            chat_id = str((cb_msg.get("chat") or {}).get("id") or (cb.get("from") or {}).get("id") or "")
            raw_text = str(cb.get("data") or "")
            if not raw_text or (allowed_chat and chat_id != allowed_chat):
                continue
            if cb_id:
                try:
                    tg_call(token, "answerCallbackQuery", {"callback_query_id": cb_id})
                except Exception:                                # noqa: BLE001
                    pass
            from_callback = True
        else:
            msg = u.get("message") or {}
            chat_id = str((msg.get("chat") or {}).get("id", ""))
            raw_text = msg.get("text") or ""
            if not raw_text or (allowed_chat and chat_id != allowed_chat):
                continue

        norm = normalize_command(raw_text)
        reply = handle_text(norm, provider=provider, root=root)
        low_n = norm.lower()
        if low_n.startswith("/menu"):
            markup = MAIN_INLINE_MENU
        elif from_callback:
            markup = QUICK_FOLLOWUP_INLINE
        else:
            markup = {"remove_keyboard": True}

        is_photo_cmd = any(
            low_n.startswith(p) for p in ("/chart", "/cone", "/gauge", "/lbchart", "/equity")
        )
        photo_sent = False
        if is_photo_cmd:
            try:
                photo_sent = deliver_visual_photo(token, chat_id, norm, root=root, reply_markup=markup)
            except Exception as exc:                                # noqa: BLE001
                photo_sent = False
                reply = f"{reply}\n(แนบรูปไม่สำเร็จชั่วคราว: {type(exc).__name__})"

        if not photo_sent:
            chunks = _split_chunks(reply, limit=3900)
            for idx, chunk in enumerate(chunks):
                payload: dict[str, Any] = {"chat_id": chat_id, "text": chunk}
                if idx == len(chunks) - 1:
                    payload["reply_markup"] = markup
                tg_call(token, "sendMessage", payload)

        if low_n.startswith("/get"):
            try:
                deliver_vault_archive(token, chat_id, norm, root=root)
            except Exception as exc:                                # noqa: BLE001
                tg_call(token, "sendMessage", {
                    "chat_id": chat_id,
                    "text": f"⚠️ ดึงไฟล์ไม่สำเร็จชั่วคราว: {type(exc).__name__}",
                })
        handled += 1

    if updates or not OFFSET_FILE.exists():
        OFFSET_FILE.parent.mkdir(parents=True, exist_ok=True)
        OFFSET_FILE.write_text(json.dumps({"offset": offset}))
    return handled


def listen_loop(
    token: str,
    allowed_chat: str,
    provider: str,
    duration_sec: int = 240,
    root: Path = ROOT,
) -> int:
    """Hold Telegram long-polling open for `duration_sec` so button taps answer in ~1s."""
    deadline = time.monotonic() + max(1, int(duration_sec))
    total_handled = 0
    while True:
        remaining = int(deadline - time.monotonic())
        if remaining <= 0:
            break
        timeout_s = min(20, max(1, remaining))
        try:
            total_handled += poll_once(token, allowed_chat, provider, root=root, poll_timeout=timeout_s)
        except urllib.error.HTTPError as exc:
            if getattr(exc, "code", None) == 409:
                print("Telegram getUpdates 409 conflict (another poller/webhook active) — stopping cleanly.")
                break
            print("listen_loop HTTP error:", exc)
            time.sleep(2)
        except Exception as exc:                                    # noqa: BLE001
            print("listen_loop error:", exc)
            time.sleep(2)
    return total_handled


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--mock-text", default="/status")
    ap.add_argument("--provider", choices=["none", "dry-run", "gemini", "groq"], default="none")
    ap.add_argument("--setup-menu", action="store_true", help="Register Menu commands and push button keypad")
    ap.add_argument("--listen-seconds", type=int, default=0, help="Long-poll continuously for N seconds")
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

    if args.setup_menu:
        info = setup_bot_menu(token, chat_id or None)
        print(f"TELEGRAM MENU SETUP OK: {info}")
        return

    if args.listen_seconds > 0:
        n = listen_loop(token, chat_id, args.provider, duration_sec=args.listen_seconds)
        print(f"listen_loop finished: handled {n} message(s)")
        return

    if args.loop:
        while True:
            try:
                poll_once(token, chat_id, args.provider)
            except Exception as e:                                # noqa: BLE001
                print("poll error:", e)
            time.sleep(args.sleep)
    else:
        try:
            n = poll_once(token, chat_id, args.provider)
            print(f"handled {n} message(s)")
        except urllib.error.HTTPError as exc:
            if getattr(exc, "code", None) == 409:
                print("Telegram getUpdates 409 conflict (webhook active) — exiting cleanly.")
                return
            raise


if __name__ == "__main__":
    main()
