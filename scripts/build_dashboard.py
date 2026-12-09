#!/usr/bin/env python3
"""
build_dashboard.py — self-contained HTML dashboard for phone offline & GitHub Pages (`index.html`).

Constraints that shaped it:
  * It must work **offline** and from a phone: every byte & SVG chart is inlined (no CDN, no fonts, no remote calls),
    so opening the file from Drive, Files app, or GitHub Pages renders completely.
  * It must not become a second source of truth: it reads `briefs/latest.json`, `packs/<date>.json`,
    `data/technicals/latest.csv`, `data/risk_radar/latest.json`, `data/indicator_alerts/*.json`,
    and `data/collect/pipeline_health.json`.
  * Phase C Kill Point active: Research & risk monitoring only, never financial advice.

Outputs: dashboard/alina_today.html AND root index.html (GitHub Pages Live)
"""
from __future__ import annotations

import csv
import html
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dashboard"
CSS = """
:root{--bg:#0b0f14;--card:#141b24;--fg:#e8eef6;--muted:#8fa2b8;--up:#2ecc71;--down:#ff5d5d;--accent:#4cc9f0;--warn:#f59e0b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);
font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans Thai",sans-serif;padding:12px;max-width:960px;margin-inline:auto}
h1{font-size:19px;margin:0 0 2px}h2{font-size:14px;margin:18px 0 8px;color:var(--accent);
text-transform:uppercase;letter-spacing:.06em}
.sub{color:var(--muted);font-size:12px;margin-bottom:10px}
.nav{position:sticky;top:0;z-index:20;background:rgba(11,15,20,.95);padding:6px 0 8px;margin-bottom:8px;
display:flex;gap:6px;overflow-x:auto;border-bottom:1px solid #1e2833}
.pill{white-space:nowrap;font-size:12px;padding:4px 10px;border-radius:999px;background:#1a2430;
color:var(--fg);text-decoration:none;border:1px solid #263445}
.card{background:var(--card);border-radius:12px;padding:12px 14px;margin-bottom:10px;overflow-x:auto}
.hero{display:flex;flex-wrap:wrap;gap:14px;align-items:center}
.grade{display:inline-block;padding:1px 7px;border-radius:6px;font-weight:700;font-size:11px}
.gA{background:#123824;color:#5ce696}.gB{background:#362912;color:#f59e0b}.gC{background:#232e3b;color:#9cb0c9}
.kv{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid #1e2833}
.kv:last-child{border-bottom:0}.k{color:var(--muted)}.v{font-variant-numeric:tabular-nums;text-align:right}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:5px 4px;text-align:right;
border-bottom:1px solid #1e2833}th{color:var(--muted);font-weight:500;font-size:11px;text-transform:uppercase}
td:first-child,th:first-child{text-align:left}
.up{color:var(--up)}.down{color:var(--down)}.warn{color:var(--warn)}
.hm-l{background:#123824;color:#5ce696;font-weight:700;text-align:center;border-radius:4px}
.hm-s{background:#3d171c;color:#ff7b89;font-weight:700;text-align:center;border-radius:4px}
.hm-f{background:#1a222d;color:#7a8da3;text-align:center;border-radius:4px}
.barwrap{display:flex;height:7px;border-radius:4px;overflow:hidden;background:#1d2733;margin:4px 0}
.bar-l{background:var(--up)}.bar-s{background:var(--down)}.bar-f{background:#4b5d73}
.tabs{display:flex;gap:6px;margin-bottom:8px}
.tbtn{background:#1b2532;color:var(--fg);border:1px solid #2b3a4d;border-radius:8px;padding:4px 10px;font-size:12px;cursor:pointer}
.tbtn.act{background:var(--accent);color:#061018;font-weight:700;border-color:var(--accent)}
details{background:var(--card);border-radius:12px;padding:10px 14px;margin-bottom:8px}
summary{cursor:pointer;font-weight:600}
.flag{background:#3a1d1d;border-left:3px solid #ff5d5d;padding:8px 10px;border-radius:6px;margin:6px 0;font-size:13px}
.ok{background:#16301f;border-left:3px solid #2ecc71;padding:8px 10px;border-radius:6px;margin:6px 0;font-size:13px}
.wbox{background:#362912;border-left:3px solid #f59e0b;padding:8px 10px;border-radius:6px;margin:6px 0;font-size:13px}
.foot{color:var(--muted);font-size:11px;margin-top:18px;line-height:1.5}
.hide{display:none}
"""


def esc(x) -> str:
    return html.escape(str(x))


def kv(k, v) -> str:
    return f'<div class="kv"><span class="k">{esc(k)}</span><span class="v">{esc(v)}</span></div>'


def pct_class(x) -> str:
    try:
        return "up" if float(x) >= 0 else "down"
    except Exception:                                            # noqa: BLE001
        return ""


def _load_json_opt(path: Path) -> dict | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return None


def _compute_risk_score_light(brief: dict | None, rr: dict | None, intel: dict | None) -> tuple[int, str, str]:
    st = (brief or {}).get("state") or {}
    rr_d = rr or {}
    score = 20.0
    vix_pct = st.get("vix_percentile_all_history")
    if isinstance(vix_pct, (int, float)):
        score += 0.30 * float(vix_pct)
    slope = st.get("vix_slope_3m")
    if isinstance(slope, (int, float)) and float(slope) > 1.0:
        score += 18.0
    orc = str(rr_d.get("overall_risk_classification") or "MODERATE").upper()
    if orc == "HIGH":
        score += 22.0
    elif orc == "ELEVATED":
        score += 12.0
    blk = ((intel or {}).get("blackout") or {}).get("status", "CLEAR")
    if blk == "RED_BLACKOUT_24H":
        score += 18.0
    elif blk == "YELLOW_CAUTION_72H":
        score += 8.0
    s_int = max(0, min(100, int(round(score))))
    if s_int < 35:
        return s_int, "SAFE (เขียว — ค่อนข้างสงบ)", "#2ecc71"
    if s_int < 70:
        return s_int, "CAUTION (เหลือง — ผันผวนปานกลาง)", "#f59e0b"
    return s_int, "DANGER (แดง — ความเสี่ยงสูง)", "#ff5d5d"


def _svg_risk_gauge(score: int, zone: str, col: str) -> str:
    theta = (1.0 - score / 100.0) * math.pi
    nx = 150.0 + 88.0 * math.cos(theta)
    ny = 140.0 - 88.0 * math.sin(theta)
    return (
        "<svg viewBox='0 0 300 172' width='260' height='150' aria-label='Market Safety Gauge'>"
        "<path d='M 40 140 A 110 110 0 0 1 105 39' fill='none' stroke='#2ecc71' stroke-width='18' stroke-linecap='round'/>"
        "<path d='M 109 37 A 110 110 0 0 1 191 37' fill='none' stroke='#f59e0b' stroke-width='18' stroke-linecap='round'/>"
        "<path d='M 195 39 A 110 110 0 0 1 260 140' fill='none' stroke='#ff5d5d' stroke-width='18' stroke-linecap='round'/>"
        f"<line x1='150' y1='140' x2='{nx:.1f}' y2='{ny:.1f}' stroke='#e8eef6' stroke-width='4' stroke-linecap='round'/>"
        f"<circle cx='150' cy='140' r='8' fill='#e8eef6' stroke='{col}' stroke-width='3'/>"
        f"<text x='150' y='112' text-anchor='middle' fill='{col}' font-size='26' font-weight='700'>{score}/100</text>"
        f"<text x='150' y='165' text-anchor='middle' fill='{col}' font-size='12' font-weight='700'>{esc(zone)}</text>"
        "</svg>"
    )


def _svg_sparkline(closes: list[float]) -> str:
    if len(closes) < 2:
        return "<span class='sub'>—</span>"
    lo, hi = min(closes), max(closes)
    span = max(1e-9, hi - lo)
    pts = []
    n = len(closes)
    for i, c in enumerate(closes):
        x = 2.0 + (i / max(1, n - 1)) * 96.0
        y = 24.0 - ((c - lo) / span) * 20.0
        pts.append(f"{x:.1f},{y:.1f}")
    col = "#2ecc71" if closes[-1] >= closes[0] else "#ff5d5d"
    return (
        f"<svg viewBox='0 0 100 26' width='90' height='24' style='vertical-align:middle'>"
        f"<polyline fill='none' stroke='{col}' stroke-width='2' points='{' '.join(pts)}'/></svg>"
    )


def _svg_bar(val: float, max_abs: float = 0.6) -> str:
    mag = min(1.0, abs(float(val)) / max(0.05, max_abs))
    w = max(2.0, mag * 38.0)
    if val >= 0:
        return (
            f"<svg viewBox='0 0 84 12' width='76' height='12'>"
            f"<line x1='42' y1='0' x2='42' y2='12' stroke='#334155' stroke-width='1'/>"
            f"<rect x='42' y='2' width='{w:.1f}' height='8' rx='2' fill='#2ecc71'/></svg>"
        )
    return (
        f"<svg viewBox='0 0 84 12' width='76' height='12'>"
        f"<line x1='42' y1='0' x2='42' y2='12' stroke='#334155' stroke-width='1'/>"
        f"<rect x='{42.0 - w:.1f}' y='2' width='{w:.1f}' height='8' rx='2' fill='#ff5d5d'/></svg>"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    brief = json.loads((ROOT / "briefs" / "latest.json").read_text())
    state = brief.get("state", {})
    d = brief.get("date") or brief.get("as_of") or ""
    pack_path = ROOT / "packs" / f"{d}.json"
    if not pack_path.exists():
        packs = sorted((ROOT / "packs").glob("*.json"))
        pack_path = packs[-1] if packs else pack_path
    pack = json.loads(pack_path.read_text()) if pack_path.exists() else {}
    tech = pd.read_csv(ROOT / "data" / "technicals" / "latest.csv")

    snap = _load_json_opt(ROOT / "data" / "indicator_alerts" / "latest_snapshot.json")
    paper_eq = _load_json_opt(ROOT / "data" / "indicator_alerts" / "paper_equity.json")
    lb_data = _load_json_opt(ROOT / "data" / "indicator_alerts" / "historical_leaderboard.json")
    famous_data = _load_json_opt(ROOT / "data" / "indicator_alerts" / "famous_tv_benchmark.json")
    archive_idx = _load_json_opt(ROOT / "data" / "recaps" / "telegram_archive_index.json")
    health_data = _load_json_opt(ROOT / "data" / "collect" / "pipeline_health.json")
    intel = _load_json_opt(ROOT / "data" / "indicator_alerts" / "intelligence_latest.json")
    hourly_snap = _load_json_opt(ROOT / "data" / "indicator_alerts" / "hourly_snapshot.json")
    hourly_cache = _load_json_opt(ROOT / "data" / "indicator_alerts" / "hourly_bars_cache.json")
    rr_path = ROOT / "data" / "risk_radar" / "latest.json"
    rr = _load_json_opt(rr_path)

    h = [
        "<!doctype html><html lang='th'><meta charset='utf-8'>",
        "<meta name='viewport' content='width=device-width,initial-scale=1,viewport-fit=cover'>",
        "<meta name='apple-mobile-web-app-capable' content='yes'>",
        "<meta name='apple-mobile-web-app-status-bar-style' content='black-translucent'>",
        "<meta name='apple-mobile-web-app-title' content='ALINA Lab'>",
        "<meta name='mobile-web-app-capable' content='yes'>",
        "<meta name='theme-color' content='#0b0f14'>",
        f"<title>ALINA — {esc(d)}</title><style>{CSS}</style>",
        f"<h1>ALINA Market Lab — {esc(d)}</h1>",
        f"<div class='sub'>PAPER / OBSERVATION ONLY · อัปเดต {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC · ใช้งานแบบออฟไลน์และบนมือถือได้ทันที</div>",
        "<nav class='nav'>"
        "<a class='pill' href='#sec-simple'>ภาษาคน/มิเตอร์</a>"
        "<a class='pill' href='#sec-h1'>H1 (10 ตัว)</a>"
        "<a class='pill' href='#sec-state'>ตลาด</a>"
        "<a class='pill' href='#sec-ind'>20 Indicators</a>"
        "<a class='pill' href='#sec-quant'>วิกฤต/Stop/Corr</a>"
        "<a class='pill' href='#sec-alpha2'>AI Quant v2</a>"
        "<a class='pill' href='#sec-audit'>Self-Audit</a>"
        "<a class='pill' href='#sec-lb'>Leaderboard</a>"
        "<a class='pill' href='#sec-famous'>Famous TV</a>"
        "<a class='pill' href='#sec-radar'>Risk Radar</a>"
        "<a class='pill' href='#sec-health'>Health</a>"
        "</nav>",
    ]

    # ---- Hero: Plain-Thai ELI5 Card + SVG Traffic-Light Gauge
    r_score, r_zone, r_col = _compute_risk_score_light(brief, rr, intel)
    blk = (intel or {}).get("blackout") or {}
    blk_stat = blk.get("status", "CLEAR")
    blk_cls = "flag" if blk_stat == "RED_BLACKOUT_24H" else ("wbox" if blk_stat == "YELLOW_CAUTION_72H" else "ok")
    h.append("<h2 id='sec-simple'>ภาพรวมเข้าใจง่าย (ภาษาคน + ไฟจราจรตลาด)</h2>")
    h.append("<div class='card'><div class='hero'>")
    h.append(f"<div>{_svg_risk_gauge(r_score, r_zone, r_col)}</div>")
    h.append("<div style='flex:1;min-width:240px'>")
    h.append(f"<div class='{blk_cls}'><b>{esc(blk_stat)}</b> · {esc(blk.get('thai_note') or 'ช่วง 7 วันนี้ยังไม่มีประชุมธนาคารกลางใหญ่')}</div>")
    grades = (intel or {}).get("confidence_grades") or {}
    ens_reg = (intel or {}).get("ensemble_and_regime") or {}
    if grades:
        h.append("<table><tr><th>Asset</th><th>Direction</th><th>Grade</th><th>Regime</th><th>VolFlow</th></tr>")
        for sym, g in grades.items():
            er_row = ens_reg.get(sym) or {}
            gc = "gA" if g.get("grade") == "A" else ("gB" if g.get("grade") == "B" else "gC")
            dc = "up" if g.get("direction") == "BULL" else ("down" if g.get("direction") == "BEAR" else "warn")
            h.append(
                f"<tr><td><b>{esc(sym)}</b></td>"
                f"<td class='{dc}'><b>{esc(g.get('direction', '?'))}</b></td>"
                f"<td><span class='grade {gc}'>{esc(g.get('grade', '?'))} ({g.get('score', '?')})</span></td>"
                f"<td>{esc(g.get('regime', '?'))}</td>"
                f"<td>{esc(er_row.get('volume_flow_bias', '—'))}</td></tr>"
            )
        h.append("</table>")
    h.append("</div></div>")
    news_th = (intel or {}).get("news_digest_th") or []
    if news_th:
        h.append("<div style='margin-top:8px'><div class='k' style='font-size:12px;margin-bottom:4px'>📰 ข่าวเด่นคัดสั้น 3 ข้อ (อ่านง่ายใน 15 วิ):</div>")
        for nitem in news_th[:3]:
            h.append(f"<div class='kv'><span>• <b>[{esc(nitem.get('tag_th', ''))}]</b> {esc(nitem.get('title', ''))}</span><span class='v sub'>{esc(nitem.get('why_th', ''))}</span></div>")
        h.append("</div>")
    h.append("</div>")

    # ---- Hourly H1 + Extended Watchlist + SVG Sparklines
    if hourly_snap and hourly_snap.get("symbols"):
        h_syms = hourly_snap["symbols"]
        cache_syms = (hourly_cache or {}).get("symbols") or {}
        h.append(f"<h2 id='sec-h1'>สัญญาณรายชั่วโมง H1 ({len(h_syms)} สินทรัพย์ · ปิดแท่งแล้ว)</h2><div class='card'>")
        h.append(f"<div class='sub'>อัปเดต: {esc(hourly_snap.get('generated_th', '?'))} · กราฟ Sparkline 72 ชม.</div>")
        h.append("<table><tr><th>Asset</th><th>Close</th><th>1h%</th><th>24h%</th><th>72h Trend</th><th>20-Ind</th><th>TV 8</th><th>Status</th></tr>")
        for sym, sr in h_syms.items():
            recs = cache_syms.get(sym) or []
            closes_sp = [float(x["c"]) for x in recs if x.get("c") is not None]
            r1 = sr.get("ret_1h_pct", 0.0)
            r24 = sr.get("ret_24h_pct")
            r24_s = f"{r24:+.2f}%" if r24 is not None else "—"
            bc = "up" if sr.get("bias") == "BULL" else ("down" if sr.get("bias") == "BEAR" else "warn")
            st_lbl = "OPEN" if sr.get("market_active") else "CLOSED"
            h.append(
                f"<tr><td><b>{esc(sym)}</b></td><td>{sr.get('close', 0):.4g}</td>"
                f"<td class='{pct_class(r1)}'>{r1:+.2f}%</td>"
                f"<td class='{pct_class(r24) if r24 is not None else ''}'>{r24_s}</td>"
                f"<td>{_svg_sparkline(closes_sp)}</td>"
                f"<td class='{bc}'>{esc(sr.get('bias', '?'))} ({sr.get('net_vote_pct', 0):+.0f}%)</td>"
                f"<td>{esc(sr.get('famous_bias', '—'))} ({sr.get('famous_net_vote_pct', 0):+.0f}%)</td>"
                f"<td class='sub'>{st_lbl}</td></tr>"
            )
        h.append("</table>")
        h1_sc = hourly_snap.get("h1_scorecard") or {}
        by_h1 = h1_sc.get("by_horizon") or {}
        if by_h1:
            parts_h1 = []
            for hk in ("1h", "4h", "24h"):
                st1 = by_h1.get(hk) or {}
                hr_s = f"{st1['hit_rate_pct']:.1f}%" if st1.get("hit_rate_pct") is not None else "pending"
                parts_h1.append(f"{hk}: {hr_s} (n={st1.get('n_graded', 0)}/{h1_sc.get('total_entries', 0)})")
            h.append(f"<div class='sub' style='margin-top:6px'>⏱️ H1 Self-Audit: {' · '.join(parts_h1)}</div>")
        h.append("</div>")

    # ---- Market State
    keys = [
        ("VIX", state.get("vix"), f"percentile {state.get('vix_percentile_all_history')}"),
        ("VIX/VIX3M", state.get("vix_slope_3m"), ">1 = inverted = stress now"),
        ("VIX9D/VIX", state.get("vix_slope_9d"), ">1 = front-end panic"),
        ("VVIX pct", state.get("vvix_percentile"), "vol-of-vol"),
        ("SKEW", state.get("skew"), ">145 = expensive tail"),
        ("DIX", state.get("dix"), f"pct {state.get('dix_percentile')}"),
        ("GEX (bn USD)", state.get("gex_usd_bn"), state.get("gex_regime", "")),
    ]
    h.append("<h2 id='sec-state'>สถานะตอนนี้</h2><div class='card'>")
    for k, v, note in keys:
        if v is None:
            continue
        h.append(kv(k, f"{v}  ({note})" if note else v))
    h.append("</div>")

    # ---- flags
    flags = brief.get("flags", [])
    if flags:
        h.append("<h2>ธงเตือน</h2>")
        for f in flags:
            h.append(f"<div class='flag'>{esc(f)}</div>")
    else:
        h.append("<div class='ok'>ไม่มีธงเตือนความเสี่ยงผิดปกติ</div>")

    # ---- Section A: 20-Indicator x 5-Asset Heatmap & Consensus
    if snap and snap.get("scan_by_symbol"):
        scan = snap["scan_by_symbol"]
        syms = list(scan.keys())
        n_app = len(snap.get("approved_indicators") or [])
        h.append(f"<h2 id='sec-ind'>20-Indicator Consensus &amp; Heatmap ({n_app} ตัว)</h2>")
        h.append("<div class='card'>")
        for sym in syms:
            s = scan[sym]
            tot = max(1, s["long_count"] + s["short_count"] + s["flat_count"])
            wl = round(100.0 * s["long_count"] / tot, 1)
            ws = round(100.0 * s["short_count"] / tot, 1)
            wf = max(0.0, round(100.0 - wl - ws, 1))
            cons = s.get("consensus_label") or s.get("bias", "?")
            nv = s.get("net_vote_pct", 0.0)
            reg = s.get("regime") or {}
            cls_nv = "up" if nv >= 20 else ("down" if nv <= -20 else "warn")
            h.append(
                f"<div style='margin-bottom:8px'>"
                f"<div class='kv'><span><b>{esc(sym)}</b> ({esc(s['bar_date'])} · {s['close']:.4g} · "
                f"{esc(reg.get('trend','?'))}/{esc(reg.get('vol','?'))})</span>"
                f"<span class='{cls_nv}'><b>{esc(cons)} ({nv:+.0f}%)</b> · L{s['long_count']}/S{s['short_count']}/F{s['flat_count']}</span></div>"
                f"<div class='barwrap'><div class='bar-l' style='width:{wl}%'></div>"
                f"<div class='bar-s' style='width:{ws}%'></div>"
                f"<div class='bar-f' style='width:{wf}%'></div></div>"
            )
            if s.get("divergence_note"):
                h.append(f"<div class='sub warn'>⚡ {esc(s['divergence_note'])}</div>")
            h.append("</div>")
        h.append("</div>")

        # Heatmap table across indicators x symbols
        ind_names = [r["indicator"] for r in scan[syms[0]]["indicators"]]
        h.append("<details open><summary>ตารางสัญญาณรายตัว (★ = เปลี่ยนฝั่งวันนี้)</summary>")
        h.append("<table><tr><th>Indicator</th>" + "".join(f"<th style='text-align:center'>{esc(sy)}</th>" for sy in syms) + "</tr>")
        ind_map_by_sym = {
            sy: {r["indicator"]: r for r in scan[sy]["indicators"]}
            for sy in syms
        }
        for iname in ind_names:
            row_cells = []
            for sy in syms:
                r = ind_map_by_sym[sy].get(iname)
                if not r:
                    row_cells.append("<td class='hm-f'>—</td>")
                    continue
                sg = int(r["signal"])
                star = "★" if r.get("changed") else ""
                if sg > 0:
                    row_cells.append(f"<td class='hm-l'>+1{star}</td>")
                elif sg < 0:
                    row_cells.append(f"<td class='hm-s'>-1{star}</td>")
                else:
                    row_cells.append(f"<td class='hm-f'>0{star}</td>")
            h.append(f"<tr><td>{esc(iname)}</td>{''.join(row_cells)}</tr>")
        h.append("</table>")
        blocked = snap.get("blocked_indicators") or []
        if blocked:
            b_names = ", ".join(f"{b['indicator']} ({b['reason']})" for b in blocked)
            h.append(f"<div class='flag'>⛔ ถูกบล็อก G1/G2: {esc(b_names)}</div>")
        h.append("</details>")

    # ---- Section B: Forward Self-Audit Scorecard & Paper Positions
    if snap and snap.get("scorecard"):
        sc = snap["scorecard"]
        pp = paper_eq or snap.get("paper_portfolio") or {}
        h.append("<h2 id='sec-audit'>Forward Self-Audit &amp; Paper Equity</h2><div class='card'>")
        h.append(kv("Journal Entries (Forward-Only)", f"{sc.get('total_journal_entries', 0)} สัญญาณ (New: {snap.get('new_journal_entries_count', 0)})"))
        if pp:
            op_u = pp.get("avg_open_unrealized_pct")
            op_s = f"{op_u:+.2f}%" if op_u is not None else "—"
            cl_wr = pp.get("closed_win_rate_pct")
            wr_s = f"{cl_wr:.1f}%" if cl_wr is not None else "—"
            h.append(kv("Paper Position-to-Flip (Open)", f"{pp.get('n_open_positions', 0)} ขา · Avg Net {op_s}"))
            h.append(kv("Paper Flips Closed", f"{pp.get('n_closed_trades', 0)} ขา · Win {wr_s} · Sum {pp.get('cum_closed_net_pct', 0.0):+.2f}%"))

        h.append("<table><tr><th>Horizon</th><th>Graded</th><th>Pending</th><th>Hit%</th><th>Avg Net%</th><th>Cum Net%</th><th>MAE%</th><th>MFE%</th></tr>")
        for hk, st in (sc.get("by_horizon") or {}).items():
            hr = f"{st['hit_rate_pct']:.1f}%" if st["hit_rate_pct"] is not None else "—"
            av = f"{st['avg_net_ret_pct']:+.2f}%" if st["avg_net_ret_pct"] is not None else "—"
            cm_r = f"{st['cum_net_ret_pct']:+.2f}%" if st["cum_net_ret_pct"] is not None else "—"
            mae_s = f"{st['avg_mae_pct']:+.2f}%" if st.get("avg_mae_pct") is not None else "—"
            mfe_s = f"{st['avg_mfe_pct']:+.2f}%" if st.get("avg_mfe_pct") is not None else "—"
            av_cls = pct_class(st["avg_net_ret_pct"]) if st["avg_net_ret_pct"] is not None else ""
            h.append(
                f"<tr><td>{esc(hk)}</td><td>{st['n_graded']}</td><td>{st['n_pending']}</td>"
                f"<td>{hr}</td><td class='{av_cls}'>{av}</td><td>{cm_r}</td><td>{mae_s}</td><td>{mfe_s}</td></tr>"
            )
        h.append("</table></div>")

    # ---- Section C: Historical 20-Indicator Leaderboard (LS / LO + Ensemble)
    if lb_data and lb_data.get("leaderboard"):
        corr_a = lb_data.get("correlation_audit") or {}
        ens_rows = lb_data.get("ensemble_benchmark") or []
        lb_ls = lb_data["leaderboard"]
        lb_lo = lb_data.get("leaderboard_long_only") or []
        h.append("<h2 id='sec-lb'>Historical 20-Indicator Leaderboard (6-Gate Backtest)</h2><div class='card'>")
        h.append(
            f"<div class='sub'>Assets: {esc(', '.join(lb_data.get('assets') or []))} · "
            f"Cost: {esc(lb_data.get('cost_mode', '?'))} · "
            f"N_eff (อิสระจริง): {corr_a.get('mean_n_eff', '?')}/{lb_data.get('n_indicators', 20)}</div>"
        )
        if lb_lo:
            h.append(
                "<div class='tabs'>"
                "<button id='btn-ls' class='tbtn act' onclick=\"switchLb('ls')\">Long / Short</button>"
                "<button id='btn-lo' class='tbtn' onclick=\"switchLb('lo')\">Long-Only (Spot)</button>"
                "</div>"
            )

        def _lb_table_html(rows_in: list, tid: str, hidden: bool) -> str:
            cls_h = " class='hide'" if hidden else ""
            out_s = [
                f"<table id='{tid}'{cls_h}><tr><th>#</th><th>Indicator</th><th>Visual</th><th>Mean Sh</th><th>WF%</th><th>OOS+</th><th>DSR</th><th>Best</th></tr>"
            ]
            max_a = max([0.4] + [abs(float(x.get("mean_oos_sharpe", 0))) for x in rows_in[:12]])
            for i, r in enumerate(rows_in[:12], 1):
                c_sh = pct_class(r["mean_oos_sharpe"])
                out_s.append(
                    f"<tr><td>{i}</td><td>{esc(r['indicator'])}</td>"
                    f"<td>{_svg_bar(r['mean_oos_sharpe'], max_abs=max_a)}</td>"
                    f"<td class='{c_sh}'>{r['mean_oos_sharpe']:+.3f}</td>"
                    f"<td>{r.get('mean_wf_pos_pct', 0.0):.0f}%</td>"
                    f"<td>{r['assets_oos_pos']}/{r['n_assets']}</td>"
                    f"<td>{r['max_dsr']:.2f}</td>"
                    f"<td>{esc(r['best_asset'])}({r['best_oos_sharpe']:+.2f})</td></tr>"
                )
            out_s.append("</table>")
            return "".join(out_s)

        h.append(_lb_table_html(lb_ls, "tbl-lb-ls", False))
        if lb_lo:
            h.append(_lb_table_html(lb_lo, "tbl-lb-lo", True))
            h.append(
                "<script>function switchLb(m){"
                "document.getElementById('tbl-lb-ls').classList.toggle('hide',m!=='ls');"
                "document.getElementById('tbl-lb-lo').classList.toggle('hide',m!=='lo');"
                "document.getElementById('btn-ls').classList.toggle('act',m==='ls');"
                "document.getElementById('btn-lo').classList.toggle('act',m==='lo');"
                "}</script>"
            )

        if ens_rows:
            h.append("<div class='sub' style='margin-top:10px'><b>Causal Ensemble vs Buy&amp;Hold (OOS):</b></div>")
            h.append("<table><tr><th>Sym</th><th>Ensemble</th><th>OOS Sh</th><th>B&amp;H Sh</th><th>OOS DD%</th><th>Verdict</th></tr>")
            for er in sorted(ens_rows, key=lambda x: x["oos_sharpe"], reverse=True)[:8]:
                c_sh = pct_class(er["oos_sharpe"])
                h.append(
                    f"<tr><td>{esc(er['symbol'])}</td><td>{esc(er['strategy'])}</td>"
                    f"<td class='{c_sh}'>{er['oos_sharpe']:+.2f}</td>"
                    f"<td>{er['bh_oos_sharpe']:+.2f}</td>"
                    f"<td>{er['oos_max_dd_pct']:.1f}%</td>"
                    f"<td>{esc(er['verdict'])}</td></tr>"
                )
            h.append("</table>")
        h.append("</div>")

    # ---- Section C1b: Quant Intelligence (Stress-Test, 2xATR Stop Loss, Auto-Demote, Correlation)
    if intel:
        h.append("<h2 id='sec-quant'>Quant Intelligence (ทดสอบวิกฤต · Stop 2×ATR · Correlation)</h2><div class='card'>")
        ad = intel.get("auto_demote") or {}
        demoted = ad.get("demoted_indicators") or []
        h.append(kv(
            "Auto-Demote Guard",
            f"ลดน้ำหนัก {len(demoted)} ตัว" + (f" ({', '.join(demoted[:4])})" if demoted else " (ยังไม่มีตัวถูกหักน้ำหนัก)"),
        ))
        corr_x = intel.get("cross_asset_correlation") or {}
        crowd = corr_x.get("crowded_pairs") or []
        if crowd:
            cr_s = ", ".join(f"{c['a']}×{c['b']} ({c['corr']:+.2f})" for c in crowd[:4])
            h.append(f"<div class='wbox'>⚠️ Correlation Crowding ({corr_x.get('window_days', 60)}d &gt;0.75): {esc(cr_s)} — ระวังนับไม้ซ้ำกลุ่ม</div>")

        curve10k = intel.get("oos_equity_curve_10k") or {}
        st_thb = curve10k.get("strategy_thb") or []
        bh_thb = curve10k.get("bh_thb") or []
        if st_thb:
            h.append(kv(
                f"Paper 10,000฿ OOS ({curve10k.get('symbol', 'SPY')})",
                f"Top5 = {st_thb[-1]:,.0f}฿  vs  Buy&Hold = {(bh_thb[-1] if bh_thb else 10000):,.0f}฿",
            ))

        st_ev = (intel.get("stress_test") or {}).get("events") or []
        if st_ev:
            h.append("<div class='sub' style='margin-top:8px'><b>1) Crash Stress-Test (Top5 Consensus vs Buy&amp;Hold):</b></div>")
            h.append("<table><tr><th>Event</th><th>Sym</th><th>Top5 Ret</th><th>Top5 DD</th><th>B&amp;H Ret</th><th>B&amp;H DD</th></tr>")
            for ev in st_ev[:10]:
                t5 = (ev.get("strategies") or {}).get("Top5_Consensus") or {}
                r_t5 = t5.get("net_ret_pct", 0.0)
                r_bh = ev.get("bh_ret_pct", 0.0)
                h.append(
                    f"<tr><td>{esc(ev.get('event'))}</td><td><b>{esc(ev.get('symbol'))}</b></td>"
                    f"<td class='{pct_class(r_t5)}'>{r_t5:+.1f}%</td>"
                    f"<td>{t5.get('max_dd_pct', 0.0):+.1f}%</td>"
                    f"<td class='{pct_class(r_bh)}'>{r_bh:+.1f}%</td>"
                    f"<td>-{abs(float(ev.get('bh_max_dd_pct', 0.0))):.1f}%</td></tr>"
                )
            h.append("</table>")

        sc_assets = (intel.get("stop_comparison") or {}).get("assets") or []
        if sc_assets:
            h.append("<div class='sub' style='margin-top:8px'><b>2) Causal 2×ATR Trailing Stop vs No-Stop (OOS Net):</b></div>")
            h.append("<table><tr><th>Sym</th><th>No-Stop DD</th><th>2×ATR Stop DD</th><th>DD Saved</th><th>Stop Ret</th></tr>")
            for sr in sc_assets:
                sav = float(sr.get("dd_saved_pct", 0.0))
                h.append(
                    f"<tr><td><b>{esc(sr['symbol'])}</b></td>"
                    f"<td class='down'>-{abs(float(sr['no_stop_max_dd_pct'])):.1f}%</td>"
                    f"<td>-{abs(float(sr['with_stop_max_dd_pct'])):.1f}%</td>"
                    f"<td class='{pct_class(sav)}'>{sav:+.1f}%</td>"
                    f"<td class='{pct_class(sr['with_stop_total_ret_pct'])}'>{sr['with_stop_total_ret_pct']:+.1f}%</td></tr>"
                )
            h.append("</table>")
        h.append("</div>")

    # ---- Section C1c: AI Quant v2 (Walk-Forward Meta-Prob, FreqAI DI OOD Guard, 80% Conformal Cones)
    if intel and (intel.get("meta_probability") or intel.get("ood_dissimilarity") or intel.get("price_cones")):
        mp_a = (intel.get("meta_probability") or {}).get("assets") or {}
        od_a = (intel.get("ood_dissimilarity") or {}).get("assets") or {}
        cn_a = (intel.get("price_cones") or {}).get("assets") or {}
        all_v2 = list(dict.fromkeys(list(mp_a.keys()) + list(od_a.keys()) + list(cn_a.keys())))
        h.append("<h2 id='sec-alpha2'>AI Quant v2: โอกาสถูก % (Meta-Prob) · จับตลาดเพี้ยน (DI) · กรอบราคา 80%</h2><div class='card'>")
        h.append(
            "<div class='sub'>Walk-Forward Logistic Meta-Labeling (Purge Gap + Friction Costs) · "
            "FreqAI Dissimilarity Index · Split-Conformal Price Cones (ห้ามเห็นอนาคต)</div>"
        )
        blk_list = (intel.get("ood_dissimilarity") or {}).get("blocked_assets") or []
        if blk_list:
            h.append(f"<div class='flag'>⛔ OOD Guard แจ้งเตือนตลาดผิดปกติจากสถิติเดิม: {esc(', '.join(blk_list))} — ชะลอการเชื่อสัญญาณ</div>")
        if all_v2:
            h.append(
                "<table><tr><th>Asset</th><th>Dir</th><th>Meta Win%</th><th>OOS Hit / ECE</th>"
                "<th>DI Guard</th><th>1d Cone (80%)</th><th>5d Cone (80%)</th><th>5d Cov%</th></tr>"
            )
            for sym in all_v2:
                m = mp_a.get(sym) or {}
                d = od_a.get(sym) or {}
                hs = (cn_a.get(sym) or {}).get("horizons") or {}
                h1 = hs.get("1d") or {}
                h5 = hs.get("5d") or {}
                wp = m.get("win_prob_pct")
                wp_cls = "up" if m.get("pass_filter") else ("sub" if wp is None else "warn")
                wp_s = f"{wp:.1f}%" if wp is not None else "FLAT"
                fh = m.get("filtered_hit_rate_pct")
                oos_s = f"Base {m.get('baseline_hit_rate_pct', '?')}% / Filt {fh:.1f}%" if fh is not None else f"Base {m.get('baseline_hit_rate_pct', '?')}%"
                di_st = str(d.get("status", "NORMAL"))
                di_cls = "down" if di_st == "OUTLIER_BLOCK" else ("warn" if di_st == "ELEVATED" else "up")
                _fp = lambda x: f"{x:,.0f}" if x >= 1000 else (f"{x:,.2f}" if x >= 20 else f"{x:.4f}")
                c1_s = f"{_fp(float(h1['low']))}..{_fp(float(h1['high']))}" if h1 else "—"
                c5_s = f"{_fp(float(h5['low']))}..{_fp(float(h5['high']))}" if h5 else "—"
                cov5 = f"{h5['empirical_coverage_pct']:.1f}%" if h5.get("empirical_coverage_pct") is not None else "—"
                h.append(
                    f"<tr><td><b>{esc(sym)}</b></td>"
                    f"<td>{esc(m.get('direction', '?'))}</td>"
                    f"<td class='{wp_cls}'><b>{wp_s}</b></td>"
                    f"<td class='sub'>{esc(oos_s)} · ECE {m.get('ece_pct', '?')}%</td>"
                    f"<td class='{di_cls}'>{d.get('di', '?')} ({esc(di_st)})</td>"
                    f"<td>{esc(c1_s)}</td>"
                    f"<td>{esc(c5_s)}</td>"
                    f"<td>{esc(cov5)}</td></tr>"
                )
            h.append("</table>")
        h.append("</div>")

    # ---- Section C2: 8 Famous Open-Source TV Indicators (6-Gate Audit vs Built-in 20)
    if famous_data and famous_data.get("leaderboard"):
        f_corr = famous_data.get("correlation_audit") or {}
        f_ls = famous_data["leaderboard"]
        h2h_map = {x["indicator"]: x.get("combined_rank") for x in (famous_data.get("head_to_head_all") or [])}
        lo_map = {x["indicator"]: x.get("mean_oos_sharpe") for x in (famous_data.get("leaderboard_long_only") or [])}
        h.append("<h2 id='sec-famous'>8 Famous Open-Source TV Indicators — 6-Gate Audit</h2><div class='card'>")
        h.append(
            f"<div class='sub'>Anti-Repaint G2 Pass: {'8/8' if famous_data.get('all_g2_pass') else 'CHECK'} · "
            f"N_eff: {f_corr.get('mean_n_eff', '?')}/{famous_data.get('n_indicators', 8)} · "
            f"Ported strictly causally (No Heikin-Ashi cheat / No offset=-2 / No future k-NN labels)</div>"
        )
        h.append("<table><tr><th>#</th><th>Indicator</th><th>G2</th><th>LS Sh</th><th>LO Sh</th><th>WF%</th><th>DSR</th><th>H2H</th><th>Best</th></tr>")
        for idx_f, fr in enumerate(f_ls, 1):
            c_ls = pct_class(fr["mean_oos_sharpe"])
            lo_v = lo_map.get(fr["indicator"])
            lo_s = f"{lo_v:+.3f}" if lo_v is not None else "—"
            c_lo = pct_class(lo_v) if lo_v is not None else ""
            rk_s = f"#{h2h_map[fr['indicator']]}" if h2h_map.get(fr["indicator"]) else "—"
            h.append(
                f"<tr><td>{idx_f}</td><td>{esc(fr['indicator'])}</td>"
                f"<td class='{'up' if fr.get('g2_all_pass') else 'down'}'>{'PASS' if fr.get('g2_all_pass') else 'FAIL'}</td>"
                f"<td class='{c_ls}'>{fr['mean_oos_sharpe']:+.3f}</td>"
                f"<td class='{c_lo}'>{lo_s}</td>"
                f"<td>{fr.get('mean_wf_pos_pct', 0.0):.0f}%</td>"
                f"<td>{fr['max_dsr']:.2f}</td>"
                f"<td>{rk_s}</td>"
                f"<td>{esc(fr['best_asset'])}({fr['best_oos_sharpe']:+.2f})</td></tr>"
            )
        h.append("</table>")
        if archive_idx and archive_idx.get("entries"):
            top_ar = archive_idx["entries"][0]
            h.append(
                f"<div class='sub' style='margin-top:8px'>💾 Telegram Cloud Archive: {len(archive_idx['entries'])} ชุด · "
                f"ล่าสุด [{esc(top_ar.get('period'))}] {esc(top_ar.get('key'))} · ใช้คำสั่ง /recap หรือ /get {esc(top_ar.get('key'))}</div>"
            )
        h.append("</div>")

    # ---- base rates & similar days
    br = pack.get("base_rates", {}).get("rows", [])
    if br:
        h.append(
            f"<h2>สถิติย้อนหลังตามสภาวะนี้</h2><div class='card'><div class='sub'>"
            f"{esc(pack['base_rates'].get('condition', ''))}</div><table>"
            "<tr><th>horizon</th><th>median %</th><th>%pos</th><th>n_eff</th></tr>"
        )
        for r in br:
            h.append(
                f"<tr><td>{int(r['horizon_d'])}d</td>"
                f"<td class='{pct_class(r['median_pct'])}'>{r['median_pct']:+.2f}</td>"
                f"<td>{r['pct_positive']:.0f}%</td><td>{int(r['n_eff'])}</td></tr>"
            )
        h.append("</table></div>")

    sd = pack.get("similar_days", {})
    if sd.get("fwd21_summary"):
        s = sd["fwd21_summary"]
        h.append(
            f"<h2>12 วันที่คล้ายวันนี้</h2><div class='card'>"
            + kv("median 21d", f"{s['median_pct']:+.2f}%")
            + kv("ช่วง", f"{s['min_pct']:+.1f}% ถึง {s['max_pct']:+.1f}%")
            + kv("บวกกี่วัน", f"{s['pct_positive']:.0f}% ของ {s['n']} วัน")
            + "<div class='sub' style='margin-top:8px'>ใช้เป็นภาพการกระจาย ไม่ใช่ค่าคาดหวัง (n น้อย อ่าน min–max)</div></div>"
        )

    # ---- movers
    t = tech.dropna(subset=["ret21d"]).copy()
    t = t[~t.symbol.str.contains("^SET_EW$", na=False)]
    rows = pd.concat([t.nlargest(6, "ret21d"), t.nsmallest(6, "ret21d")]).drop_duplicates("symbol")
    if len(rows):
        h.append(
            "<h2>แรงที่สุด / อ่อนที่สุด 21 วัน</h2><div class='card'><table>"
            "<tr><th>symbol</th><th>21d %</th><th>RSI</th><th>vs 52w high</th></tr>"
        )
        for _, r in rows.sort_values("ret21d", ascending=False).iterrows():
            h.append(
                f"<tr><td>{esc(r['symbol'])}</td>"
                f"<td class='{pct_class(r['ret21d'])}'>{r['ret21d']:+.1f}</td>"
                f"<td>{'' if pd.isna(r.get('rsi14')) else round(float(r['rsi14']))}</td>"
                f"<td class='{pct_class(r.get('dist_52w_high_pct'))}'>"
                f"{'' if pd.isna(r.get('dist_52w_high_pct')) else f'{r.dist_52w_high_pct:+.1f}%'}</td></tr>"
            )
        h.append("</table></div>")

    # ---- levels & calendar
    levels = pack.get("levels", {}).get("rows", [])
    if levels:
        h.append(
            "<h2>ระดับรับ/ต้าน (Measured Levels)</h2><div class='card'><table>"
            "<tr><th>inst</th><th>close</th><th>pivot</th><th>pdh</th><th>pdl</th><th>ATR</th></tr>"
        )
        for r in levels[:12]:
            h.append(
                f"<tr><td>{esc(r.get('instrument', ''))}</td><td>{r.get('close', '')}</td>"
                f"<td>{r.get('pivot', '')}</td><td>{r.get('pdh', '')}</td>"
                f"<td>{r.get('pdl', '')}</td><td>{r.get('atr14', '')}</td></tr>"
            )
        h.append("</table></div>")

    cal = pack.get("calendar", {}).get("events", [])
    if cal:
        h.append("<h2>ปฏิทินใกล้ ๆ</h2><div class='card'>")
        for e in cal[:10]:
            h.append(kv(e.get("date", ""), e.get("event", "")))
        h.append("</div>")

    # ---- Workstream D: Risk Radar SLA, Macro Rates, Crypto Basis & Warnings
    if rr:
        orc = rr.get("overall_risk_classification", "UNKNOWN")
        cls_name = "flag" if orc in ("ELEVATED", "HIGH") else "ok"
        h.append("<h2 id='sec-radar'>Risk Radar (Monitoring Only — Not a Signal)</h2>")
        h.append(
            f"<div class='{cls_name}'><b>Overall Risk: {esc(orc)}</b> · "
            f"Fresh Panels: {rr.get('fresh_panels', 0)}/{rr.get('total_panels', 0)} · "
            f"{esc(rr.get('disclaimer', ''))}</div>"
        )
        h.append("<div class='card'><table><tr><th>Panel</th><th>Updated</th><th>Freshness</th><th>Risk</th></tr>")
        for pname, pval in rr.get("panels", {}).items():
            h.append(
                f"<tr><td>{esc(pname)}</td><td>{esc(pval.get('last_updated', '?'))}</td>"
                f"<td>{esc(pval.get('freshness_status', '?'))}</td>"
                f"<td><b>{esc(pval.get('risk_classification', '?'))}</b></td></tr>"
            )
        h.append("</table>")
        for w in rr.get("missing_data_warnings", [])[:5]:
            h.append(f"<div class='sub'>⚠ {esc(w)}</div>")
        h.append("</div>")

        rmm = rr.get("risk_meta_model", {})
        if "calibrated_probabilities" in rmm:
            cp = rmm["calibrated_probabilities"]
            ds = rmm["defensive_sizing_reference"]
            sd_m = rmm["stationary_drivers"]
            h.append("<h2>Risk Meta-Labeling (Calibrated · Monitoring Only)</h2><div class='card'>")
            h.append(kv("P(VolOnset 21d) · HGBC+Platt", f"{cp['p_vol_onset_21d']*100:.1f}%  (WF AUC 0.688, ECE 0.061)"))
            h.append(kv("P(TailStress 21d) · HGBC+Platt", f"{cp['p_tail_stress_21d']*100:.1f}%  (WF AUC 0.697, ECE 0.037)"))
            h.append(kv("P(TB_NonDirStress 21d) · EXP-0030", f"{cp['p_tb_nondir_stress_21d']*100:.1f}%  (WF AUC 0.664)"))
            h.append(kv("Stationary State (z252)", f"OFR {sd_m['ofr_fsi_z252']:+.2f} · GPR {sd_m['gpr_z252']:+.2f} · dFed63 {sd_m['d_fed_63']:+.2f}"))
            h.append(kv("Defensive Ref (EXP-0031)", f"VT12% {ds['vol_target_12pct_exposure_pct']:.1f}% × {ds['meta_throttle_scalar']:.2f} = Equity {ds['meta_cash_equity_exposure_pct']:.1f}% / Cash {ds['cash_buffer_pct']:.1f}%"))
            h.append(f"<div class='sub'>{esc(ds['exp0031_note'])}</div></div>")

        fxg = rr.get("fx_execution_guard", {})
        if "latest_spread_pips" in fxg:
            h.append("<h2>FX Rollover & Liquidity Guard (EURGBP H1)</h2><div class='card'>")
            h.append(kv("Last H1 Bar (UTC)", f"{fxg['last_bar_utc'][:16]}  (hr {fxg['latest_hour_utc']} UTC)"))
            h.append(kv("Spread / z72", f"{fxg['latest_spread_pips']:.2f} pips  (z72={fxg['spread_z72']})"))
            h.append(kv("6h Rollover Hazard (16-23 UTC)", "YES — elevated spread risk" if fxg["last_bar_in_rollover_hazard"] else "NO — liquid window"))
            h.append(f"<div class='sub'>{esc(fxg['exp0030_gate_benchmark'])}</div></div>")

        cto = rr.get("crypto_trend_overlay", {})
        if "btc_close" in cto:
            h.append("<h2>Crypto Trend Regime & VolTarget25% (EXP-0041 · Monitor Only)</h2><div class='card'>")
            h.append(kv(f"BTC Close ({cto['as_of_date']}) / SMA50", f"${cto['btc_close']:,.0f} / ${cto['btc_sma50']:,.0f} ({'ABOVE' if cto['above_sma50'] else 'BELOW'})"))
            h.append(kv("TrendEns(20..120) Vote / RV21", f"{cto['trend_ens_vote_20_40_60_90_120']:.2f} / {cto['rv21_ann_pct']:.1f}% ann"))
            h.append(kv("Ref Sizing (Ens×VT25 / Cash)", f"BTC {cto['suggested_btc_ens_vt25_pct']:.1f}% / Cash {cto['suggested_cash_pct']:.1f}%"))
            h.append(f"<div class='sub'>{esc(cto['exp0041_note'])}</div></div>")

    # ---- Section D: Pipeline Health & Data Freshness
    if health_data:
        hst = health_data.get("status", "UNKNOWN")
        hcls = "ok" if hst == "HEALTHY" else ("wbox" if hst == "WARN" else "flag")
        ch = health_data.get("checks") or {}
        rr_h = ch.get("risk_radar") or {}
        nw_h = ch.get("news_feeds") or {}
        cot_h = ch.get("cftc_cot") or {}
        fx_h = ch.get("eurgbp_h1") or {}
        iw_h = ch.get("indicator_watcher") or {}
        h.append("<h2 id='sec-health'>Pipeline Health &amp; Integrity</h2>")
        h.append(f"<div class='{hcls}'><b>Status: {esc(hst)}</b> · Checked {esc(str(health_data.get('generated_utc','?'))[:16])} UTC</div>")
        h.append("<div class='card'>")
        h.append(kv("Risk Radar Freshness", f"{rr_h.get('fresh_panels','?')}/{rr_h.get('total_panels','?')} FRESH"))
        h.append(kv("News RSS Feeds", f"{nw_h.get('ok','?')}/{nw_h.get('total','?')} OK"))
        h.append(kv("CFTC COT Available", f"{cot_h.get('latest_available_from','?')} ({cot_h.get('age_days','?')}d, dups={cot_h.get('duplicates','?')})"))
        h.append(kv("EURGBP H1 Dukascopy", f"{str(fx_h.get('latest_ts_utc','?'))[:16]} ({fx_h.get('age_days','?')}d, crossed={fx_h.get('crossed_spreads','?')})"))
        h.append(kv("Watcher Forward Journal", f"{iw_h.get('journal_entries','?')} entries (dups={iw_h.get('journal_duplicate_ids','?')})"))
        for msg in (health_data.get("warnings") or []):
            h.append(f"<div class='sub warn'>⚠ {esc(msg)}</div>")
        for msg in (health_data.get("issues") or []):
            h.append(f"<div class='sub down'>🚨 {esc(msg)}</div>")
        h.append("</div>")

    exp_n, exp_pass = 0, 0
    exp_csv = ROOT / "research" / "EXPERIMENT_LOG.csv"
    if exp_csv.exists():
        rows_exp = list(csv.DictReader(exp_csv.open()))
        exp_n = len(rows_exp)
        exp_pass = sum(1 for r in rows_exp if "PASS" in (r.get("result_status") or "").upper())

    h.append(
        "<details><summary>สิ่งที่ไฟล์นี้ไม่บอก (อ่านก่อนใช้)</summary>"
        f"<div class='sub'>1) ไม่มีคำแนะนำซื้อขาย — {exp_n} การทดลองในโปรเจกต์นี้พบ {exp_pass} edge ที่ผ่านเกณฑ์ "
        "2) ตัวเลข base rate เป็นค่ากลางของการกระจายที่กว้าง อ่าน n_eff ก่อนเชื่อ "
        "3) ข้อมูลหน่วงตามแหล่ง (VIX ปิดวัน, GEX รายวัน, ข่าว real-time) "
        "4) ทั้งหมดมาจาก briefs/latest.json, packs/&lt;date&gt;.json, data/risk_radar/latest.json และ data/indicator_alerts/latest_snapshot.json"
        "</div></details>"
    )
    h.append(
        f"<div class='foot'>ALINA Market Lab · generated {datetime.now(timezone.utc):%Y-%m-%dT%H:%MZ} · "
        f"self-contained offline HTML (zero external network calls)</div>"
    )
    h.append("</html>")

    html_text = "\n".join(h)
    path = OUT / "alina_today.html"
    path.write_text(html_text, encoding="utf-8")
    live_idx = ROOT / "index.html"
    live_idx.write_text(html_text, encoding="utf-8")
    print(f"  dashboard -> {path} + {live_idx}  ({path.stat().st_size/1024:.0f} KB, self-contained)")
    print(
        f"    state keys {len(state)}, flags {len(flags)}, base-rate rows {len(br)}, "
        f"similar days {sd.get('fwd21_summary', {}).get('n', 0)}, movers {len(rows)}"
    )


if __name__ == "__main__":
    main()
