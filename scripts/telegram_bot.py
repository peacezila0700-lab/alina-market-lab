#!/usr/bin/env python3
"""
scripts/telegram_bot.py — Two-way Telegram command, clickable button menu & Hourly H1 control.

Commands handled locally (0 AI API key required, 100% deterministic from repo files):
  /menu            Interactive clickable inline button panel (1-tap commands + 5 assets)
  /hourly          Latest closed-bar H1 update (20 Built-in + 8 Famous TV across 5 assets)
  /help            List available commands
  /status          Market regime (VIX, slope_3m, VVIX, DIX, GEX), active flags, experiment tally
  /risk            Daily Risk Radar summary (Freshness SLA + Macro + Crypto + Warnings)
  /indicators [SYM]  20-indicator signals & recent self-audit
  /scorecard       Forward self-audit accuracy across 1d / 5d / 21d
  /leaderboard     Historical 20-indicator ranking (Long/Short vs Long-Only + Ensemble)
  /famous          8 Famous Open-Source TradingView indicators 6-gate audit vs Built-in 20
  /consensus       3-family directional vote & divergence monitor per asset
  /paper           Position-to-Flip live/closed paper equity
  /recap [period]  Weekly/Monthly recap summary (/recap week, /recap month, /recap 2026-W50)
  /archive         List stored Weekly/Monthly Telegram Cloud Vault archives
  /get [key]       Retrieve archived .zip snapshot back into Telegram chat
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
import re
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Any

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
import ask  # noqa: E402
import hourly_pulse  # noqa: E402
import pipeline_health  # noqa: E402
import telegram_recap_vault  # noqa: E402
from alina_indicator_harness.watcher import (  # noqa: E402
    format_telegram_consensus,
    format_telegram_indicator_summary,
    format_telegram_leaderboard,
    format_telegram_paper,
    format_telegram_scorecard,
)

OFFSET_FILE = ROOT / "data" / "collect" / "telegram_offset.json"

BOT_COMMANDS: list[dict[str, str]] = [
    {"command": "menu", "description": "เปิดแผงปุ่มกดคำสั่งลัดทั้งหมด"},
    {"command": "hourly", "description": "สรุปรายชั่วโมง H1 (เฉพาะแท่งปิดแล้ว)"},
    {"command": "status", "description": "สภาวะตลาดวันนี้ VIX/DIX/GEX"},
    {"command": "consensus", "description": "ผลโหวต 3 สาย 20 อินดิเคเตอร์"},
    {"command": "ind", "description": "ดูสัญญาณรายตัว (เช่น /ind BTC)"},
    {"command": "famous", "description": "8 อินดิเคเตอร์ TV ดัง เทียบ 20 ตัว"},
    {"command": "paper", "description": "พอร์ตจำลอง Position-to-Flip"},
    {"command": "scorecard", "description": "ผลตรวจความแม่นยำ 1d / 5d / 21d"},
    {"command": "lb", "description": "อันดับ Historical 20 อินดิเคเตอร์"},
    {"command": "recap", "description": "สรุปรีแคปสัปดาห์/เดือน"},
    {"command": "archive", "description": "ดูคลังไฟล์สำรอง Telegram Vault"},
    {"command": "get", "description": "ดึงไฟล์ .zip สำรองล่าสุดคืนในแชต"},
    {"command": "risk", "description": "ตรวจ Daily Risk Radar"},
    {"command": "health", "description": "ตรวจสุขภาพระบบและข้อมูล"},
    {"command": "levels", "description": "แนวรับ-ต้านวัดจากสถิติ (เช่น /levels SPY)"},
]

MAIN_REPLY_KEYBOARD: dict[str, Any] = {
    "keyboard": [
        ["⏱️ อัปเดต H1", "📊 สภาวะตลาด", "🧭 โหวต 20 ตัว"],
        ["📈 สัญญาณวันนี้", "🌟 8 ตัว TV ดัง", "💼 พอร์ตจำลอง"],
        ["🎯 ผลแม่นยำ", "🏆 อันดับ 20 ตัว", "🛡️ Risk Radar"],
        ["🗂 รีแคปสัปดาห์", "📅 รีแคปเดือน", "🗄 ดึงไฟล์ .zip"],
    ],
    "resize_keyboard": True,
    "is_persistent": True,
    "input_field_placeholder": "แตะปุ่มด้านล่าง หรือพิมพ์คำสั่ง...",
}

BUTTON_TEXT_MAP: dict[str, str] = {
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
    "📋 เมนู": "/menu",
    "เมนู": "/menu",
}

MAIN_INLINE_MENU: dict[str, Any] = {
    "inline_keyboard": [
        [
            {"text": "⏱️ เช็ก H1 ล่าสุด", "callback_data": "cmd:/hourly"},
            {"text": "🧭 โหวต 20 ตัว", "callback_data": "cmd:/consensus"},
        ],
        [
            {"text": "SPY", "callback_data": "cmd:/ind SPY"},
            {"text": "BTC", "callback_data": "cmd:/ind BTC"},
            {"text": "ETH", "callback_data": "cmd:/ind ETH"},
            {"text": "EURUSD", "callback_data": "cmd:/ind EURUSD"},
            {"text": "GOLD", "callback_data": "cmd:/ind GOLD"},
        ],
        [
            {"text": "🌟 8 ตัว TV ดัง", "callback_data": "cmd:/famous"},
            {"text": "💼 พอร์ตจำลอง", "callback_data": "cmd:/paper"},
            {"text": "🎯 ผลแม่นยำ", "callback_data": "cmd:/scorecard"},
        ],
        [
            {"text": "🗂 รีแคปสัปดาห์", "callback_data": "cmd:/recap week"},
            {"text": "📅 รีแคปเดือน", "callback_data": "cmd:/recap month"},
        ],
        [
            {"text": "🗄 คลัง Archive", "callback_data": "cmd:/archive"},
            {"text": "📦 โหลด .zip ล่าสุด", "callback_data": "cmd:/get latest"},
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
            {"text": "⏱️ H1 ล่าสุด", "callback_data": "cmd:/hourly"},
            {"text": "🧭 โหวต 20 ตัว", "callback_data": "cmd:/consensus"},
            {"text": "🌟 8 ตัว TV", "callback_data": "cmd:/famous"},
        ],
        [
            {"text": "💼 พอร์ตจำลอง", "callback_data": "cmd:/paper"},
            {"text": "📦 โหลด .zip", "callback_data": "cmd:/get latest"},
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
        "• แตะปุ่มด้านล่างข้อความนี้เพื่อดูรายชั่วโมง / รายตัว 5 สินทรัพย์ได้เลย\n"
        "• แผงปุ่มคีย์บอร์ดด้านล่างจอจะค้างไว้ให้กดซ้ำได้ตลอดเวลา (รอบตอบอัตโนมัติ ~5 นาที)"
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
        "/menu — เปิดแผงปุ่มกดคำสั่งลัดทั้งหมด\n"
        "/hourly — สรุปรายชั่วโมง H1 (เฉพาะแท่งปิดแล้ว 20+8 ตัว)\n"
        "/status — สภาวะตลาดวันนี้ + ธงเตือน + ยอดทดลอง\n"
        "/risk — รายงาน Daily Risk Radar (Freshness SLA + Macro + Crypto + Warnings)\n"
        "/indicators [SYMBOL] — สัญญาณ indicator ล่าสุด + ผลตรวจย้อนหลังของตัวเอง (เช่น /ind BTC)\n"
        "/scorecard — สรุปคะแนนความแม่นยำย้อนหลัง 1d / 5d / 21d + MAE/MFE\n"
        "/leaderboard — อันดับ Historical 20 Indicators (Long/Short vs Long-Only + Ensemble)\n"
        "/famous — ผลจับผิด 6 ด่าน 8 อินดิเคเตอร์ดัง TradingView เทียบ 20 ตัวเดิม\n"
        "/consensus — สรุปผลโหวต 3 สาย (Trend/Momentum/Oscillator) + Divergence\n"
        "/paper — พอร์ตจำลอง Position-to-Flip (ขาเปิด/ขาปิดหักต้นทุนจริง)\n"
        "/recap [week|month|รหัส] — สรุปรีแคปรายสัปดาห์ / รายเดือน\n"
        "/archive — ดูรายชื่อชุดไฟล์สำรองใน Telegram Cloud Vault\n"
        "/get [latest|รหัส] — ดึงไฟล์สำรอง .zip เก่ากลับมาส่งในแชตทันที\n"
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


def handle_text(text: str, provider: str = "dry-run", root: Path = ROOT) -> str:
    t = normalize_command(text)
    low = t.lower()
    if low.startswith("/menu"):
        return cmd_menu()
    if low.startswith("/hourly") or low == "/h1":
        return cmd_hourly(root=root)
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
    if low.startswith("/famous") or low.startswith("/tv") or low.startswith("/opensource"):
        return cmd_famous(root=root)
    if low.startswith("/consensus") or low.startswith("/vote"):
        return cmd_consensus()
    if low.startswith("/paper") or low.startswith("/pnl"):
        return cmd_paper()
    if low.startswith("/recap") or low.startswith("/summary"):
        arg = t.split(maxsplit=1)[1] if len(t.split(maxsplit=1)) > 1 else ""
        return cmd_recap(arg, root=root)
    if low.startswith("/archive") or low.startswith("/vault") or low.startswith("/history"):
        return cmd_archive(root=root)
    if low.startswith("/get"):
        arg = t.split(maxsplit=1)[1] if len(t.split(maxsplit=1)) > 1 else "latest"
        return cmd_get(arg, root=root)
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
            "แตะปุ่มด้านล่าง หรือพิมพ์ /menu /hourly /ind [SYMBOL] /famous /recap /get /consensus /paper"
        )

    ctx = ask.build_context(with_catalog=False, max_pack_chars=18000)
    user_msg = f"{ctx}\n\n=== QUESTION ===\n{t}"
    if provider == "dry-run":
        return f"[dry-run AI] context={len(user_msg):,} chars | rules={len(ask.SYSTEM_RULES)} chars | q={t}"
    if provider == "gemini":
        key = _cfg("GEMINI_API_KEY", "gemini_key")
        if not key:
            return "ยังไม่ได้ตั้ง GEMINI_API_KEY (ใช้ /menu หรือปุ่มกดลัดฟรีทั้งหมดได้ทันที)"
        return ask.call_openai_compat(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            key, "gemini-2.5-flash", ask.SYSTEM_RULES, user_msg,
        )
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
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=35) as r:
        return json.loads(r.read().decode())


def setup_bot_menu(token: str, chat_id: str | None = None) -> dict[str, Any]:
    """Register native Telegram slash Menu and push persistent Thai keypad + inline panel."""
    cmd_res = tg_call(token, "setMyCommands", {"commands": BOT_COMMANDS})
    sent_messages = 0
    if chat_id:
        tg_call(token, "sendMessage", {
            "chat_id": chat_id,
            "text": (
                "🔘 เปิดใช้งานแผงปุ่มกดถาวรแล้ว! แตะปุ่มลัดด้านล่างจอได้ทันที "
                "(และอัปเดต H1 รายชั่วโมงอัตโนมัติทุกชั่วโมง :05 น. — งดเสียง 23:00–06:59 น.)"
            ),
            "reply_markup": MAIN_REPLY_KEYBOARD,
        })
        sent_messages += 1
        tg_call(token, "sendMessage", {
            "chat_id": chat_id,
            "text": cmd_menu(),
            "reply_markup": MAIN_INLINE_MENU,
        })
        sent_messages += 1
    return {"set_commands_ok": bool(cmd_res.get("ok", True)), "sent_messages": sent_messages}


def poll_once(token: str, allowed_chat: str, provider: str, root: Path = ROOT) -> int:
    offset = 0
    if OFFSET_FILE.exists():
        offset = int(json.loads(OFFSET_FILE.read_text()).get("offset", 0))
    res = tg_call(
        token,
        "getUpdates",
        {"offset": offset, "timeout": 5, "allowed_updates": ["message", "callback_query"]},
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
            markup = MAIN_REPLY_KEYBOARD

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
    OFFSET_FILE.parent.mkdir(parents=True, exist_ok=True)
    OFFSET_FILE.write_text(json.dumps({"offset": offset}))
    return handled


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--mock-text", default="/status")
    ap.add_argument("--provider", choices=["none", "dry-run", "gemini", "groq"], default="none")
    ap.add_argument("--setup-menu", action="store_true", help="Register Menu commands and push button keypad")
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
