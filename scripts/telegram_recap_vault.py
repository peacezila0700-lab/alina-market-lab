#!/usr/bin/env python3
"""Telegram Weekly/Monthly Recap Engine & Cloud Archive Vault for ALINA Market Lab.

Features (฿0, stdlib + zero Google Drive / extra cloud setup required):
  - Generates structured Weekly (`YYYY-Www`) & Monthly (`YYYY-MM`) recaps from real repo files.
  - Compares against previous recap periods when prior recaps exist.
  - Packs compact, reproducible `.zip` snapshot vaults (<20 MB so Telegram Bot API can both send
    AND download back via `getFile` / `sendDocument` file_id replay).
  - Maintains `data/recaps/telegram_archive_index.json` linking each period key to its Telegram
    `file_id` and `message_id` for instant cloud retrieval via `/recap`, `/archive`, `/get`.
"""
from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import os
import re
import tempfile
import urllib.request
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]

ARCHIVE_SOURCE_FILES = (
    "data/indicator_alerts/journal.jsonl",
    "data/indicator_alerts/h1_journal.jsonl",
    "data/indicator_alerts/latest_snapshot.json",
    "data/indicator_alerts/hourly_snapshot.json",
    "data/indicator_alerts/intelligence_latest.json",
    "data/indicator_alerts/paper_equity.json",
    "data/indicator_alerts/historical_leaderboard.json",
    "data/indicator_alerts/famous_tv_benchmark.json",
    "data/risk_radar/latest.json",
    "data/collect/pipeline_health.json",
    "data/collect/price_alerts.json",
    "data/collect/trade_notes.jsonl",
    "briefs/latest.json",
    "dashboard/alina_today.html",
    "reports/INDICATOR_LEADERBOARD.md",
    "reports/FAMOUS_TV_INDICATORS_AUDIT.md",
    "reports/INDICATOR_ALERTS_LATEST.md",
)


def _cfg(env_name: str, file_name: str) -> str:
    if os.environ.get(env_name):
        return os.environ[env_name].strip()
    p = Path.home() / ".alina" / file_name
    return p.read_text(encoding="utf-8").strip() if p.exists() else ""


def _read_json(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return None


def _read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows: list[dict[str, Any]] = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except Exception:                                        # noqa: BLE001
            continue
    return rows


def period_window(
    period: str,
    as_of: date | None = None,
    target_prev_month: bool = False,
    period_key: str | None = None,
) -> tuple[str, date, date, str]:
    """Return `(canonical_key, start_date, end_date, telegram_hashtags)` with hyphen-free tags."""
    p = period.strip().lower()
    if p not in ("weekly", "monthly"):
        raise ValueError(f"Unsupported period '{period}' (must be 'weekly' or 'monthly')")

    today = as_of or datetime.now(timezone.utc).date()

    if p == "weekly":
        if period_key:
            m = re.match(r"^(\d{4})-?W(\d{1,2})$", period_key.strip(), re.IGNORECASE)
            if not m:
                raise ValueError(f"Invalid weekly period_key '{period_key}' (expected YYYY-Www)")
            yr, wk = int(m.group(1)), int(m.group(2))
        else:
            iso = today.isocalendar()
            yr, wk = int(iso.year), int(iso.week)
        start_d = date.fromisocalendar(yr, wk, 1)
        end_d = start_d + timedelta(days=6)
        key = f"{yr:04d}-W{wk:02d}"
        hashtag = f"#weekly #{yr:04d}W{wk:02d}"
        return key, start_d, end_d, hashtag

    if period_key:
        m = re.match(r"^(\d{4})[-_](\d{1,2})$", period_key.strip())
        if not m:
            raise ValueError(f"Invalid monthly period_key '{period_key}' (expected YYYY-MM)")
        yr, mo = int(m.group(1)), int(m.group(2))
        if not 1 <= mo <= 12:
            raise ValueError(f"Invalid month '{mo}' in period_key '{period_key}'")
    elif target_prev_month:
        prev_last = today.replace(day=1) - timedelta(days=1)
        yr, mo = prev_last.year, prev_last.month
    else:
        yr, mo = today.year, today.month

    last_day = calendar.monthrange(yr, mo)[1]
    start_d = date(yr, mo, 1)
    end_d = date(yr, mo, last_day)
    key = f"{yr:04d}-{mo:02d}"
    hashtag = f"#monthly #{yr:04d}_{mo:02d}"
    return key, start_d, end_d, hashtag


def _summarize_evals(ev_items: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(ev_items)
    if n == 0:
        return {
            "n_graded": 0,
            "hit_rate_pct": None,
            "avg_net_ret_pct": None,
            "cum_net_ret_pct": None,
            "avg_mae_pct": None,
            "avg_mfe_pct": None,
        }
    hits = [1.0 if item.get("hit") else 0.0 for item in ev_items]
    nets = [float(item.get("net_ret_pct", 0.0)) for item in ev_items]
    maes = [float(item["mae_pct"]) for item in ev_items if item.get("mae_pct") is not None]
    mfes = [float(item["mfe_pct"]) for item in ev_items if item.get("mfe_pct") is not None]
    return {
        "n_graded": n,
        "hit_rate_pct": round(float(100.0 * np.mean(hits)), 2),
        "avg_net_ret_pct": round(float(np.mean(nets)), 4),
        "cum_net_ret_pct": round(float(np.sum(nets)), 3),
        "avg_mae_pct": round(float(np.mean(maes)), 3) if maes else None,
        "avg_mfe_pct": round(float(np.mean(mfes)), 3) if mfes else None,
    }


def _extract_journal_stats(
    entries: list[dict[str, Any]],
    start_str: str,
    end_str: str,
) -> dict[str, Any]:
    win_entries = [
        e for e in entries
        if start_str <= str(e.get("signal_bar_date") or "")[:10] <= end_str
    ]
    by_event: dict[str, int] = {}
    by_sym: dict[str, int] = {}
    for e in win_entries:
        ev_t = str(e.get("event_type") or "SIGNAL")
        by_event[ev_t] = by_event.get(ev_t, 0) + 1
        sym = str(e.get("symbol") or "?")
        by_sym[sym] = by_sym.get(sym, 0) + 1

    horizons = ("1d", "5d", "21d")
    all_by_h: dict[str, list[dict[str, Any]]] = {h: [] for h in horizons}
    win_by_h: dict[str, list[dict[str, Any]]] = {h: [] for h in horizons}
    per_ind_all: dict[str, list[float]] = {}

    for e in entries:
        evals = e.get("evaluations") or {}
        ind_name = str(e.get("indicator") or "?")
        for hk, ev in evals.items():
            if hk not in all_by_h:
                all_by_h[hk] = []
                win_by_h[hk] = []
            all_by_h[hk].append(ev)
            ev_date = str(ev.get("exit_bar_date") or ev.get("graded_utc") or "")[:10]
            if start_str <= ev_date <= end_str:
                win_by_h[hk].append(ev)
            if hk == "1d" and ev.get("net_ret_pct") is not None:
                per_ind_all.setdefault(ind_name, []).append(float(ev["net_ret_pct"]))

    # Fall back to all horizons for indicator ranking if 1d is empty
    if not per_ind_all:
        for e in entries:
            ind_name = str(e.get("indicator") or "?")
            for ev in (e.get("evaluations") or {}).values():
                if ev.get("net_ret_pct") is not None:
                    per_ind_all.setdefault(ind_name, []).append(float(ev["net_ret_pct"]))

    ind_ranks = sorted(
        (
            {
                "indicator": k,
                "n_evals": len(vs),
                "avg_net_pct": round(float(np.mean(vs)), 3),
                "hit_rate_pct": round(float(100.0 * np.mean([1.0 if x > 0.0 else 0.0 for x in vs])), 1),
            }
            for k, vs in per_ind_all.items()
        ),
        key=lambda x: x["avg_net_pct"],
        reverse=True,
    )

    return {
        "total_entries": len(entries),
        "window_entries_count": len(win_entries),
        "window_by_event": by_event,
        "window_by_symbol": by_sym,
        "all_time_by_horizon": {h: _summarize_evals(v) for h, v in all_by_h.items()},
        "window_by_horizon": {h: _summarize_evals(v) for h, v in win_by_h.items()},
        "top_audited_indicators": ind_ranks[:3],
        "bottom_audited_indicators": list(reversed(ind_ranks[-3:])) if len(ind_ranks) > 3 else [],
    }


def _find_prev_recap(period: str, current_key: str, root: Path) -> dict[str, Any] | None:
    recap_dir = root / "data" / "recaps" / period
    if not recap_dir.exists():
        return None
    cands = sorted(p for p in recap_dir.glob("*.json") if p.stem < current_key)
    if not cands:
        return None
    return _read_json(cands[-1])


def build_recap(
    period: str,
    root: Path = ROOT,
    as_of: date | None = None,
    target_prev_month: bool = False,
    period_key: str | None = None,
) -> dict[str, Any]:
    """Compile a full structured weekly or monthly recap dict directly from real repo files."""
    p = period.strip().lower()
    key, start_d, end_d, hashtag = period_window(
        p, as_of=as_of, target_prev_month=target_prev_month, period_key=period_key
    )
    start_str, end_str = start_d.isoformat(), end_d.isoformat()

    journal_entries = _read_jsonl(root / "data" / "indicator_alerts" / "journal.jsonl")
    journal_stats = _extract_journal_stats(journal_entries, start_str, end_str)

    paper_raw = _read_json(root / "data" / "indicator_alerts" / "paper_equity.json") or {}
    recent_closed = paper_raw.get("recent_closed_trades") or []
    win_closed = [
        t for t in recent_closed
        if start_str <= str(t.get("exit_date") or "")[:10] <= end_str
    ]
    paper_summary = {
        "n_pairs_tracked": paper_raw.get("n_pairs_tracked", 0),
        "n_open_positions": paper_raw.get("n_open_positions", 0),
        "n_pending_next_open": paper_raw.get("n_pending_next_open", 0),
        "n_closed_trades": paper_raw.get("n_closed_trades", 0),
        "closed_win_rate_pct": paper_raw.get("closed_win_rate_pct"),
        "cum_closed_net_pct": paper_raw.get("cum_closed_net_pct", 0.0),
        "avg_open_unrealized_pct": paper_raw.get("avg_open_unrealized_pct"),
        "best_open": paper_raw.get("best_open"),
        "worst_open": paper_raw.get("worst_open"),
        "window_closed_count": len(win_closed),
        "window_closed_net_pct": round(float(sum(float(t.get("net_ret_pct", 0.0)) for t in win_closed)), 3),
    }

    snap = _read_json(root / "data" / "indicator_alerts" / "latest_snapshot.json") or {}
    consensus: dict[str, Any] = {}
    for sym, info in (snap.get("scan_by_symbol") or {}).items():
        consensus[sym] = {
            "bar_date": info.get("bar_date"),
            "close": info.get("close"),
            "bias": info.get("consensus_label") or info.get("bias"),
            "net_vote_pct": info.get("net_vote_pct"),
            "long": info.get("long_count"),
            "short": info.get("short_count"),
            "flat": info.get("flat_count"),
            "divergence_note": info.get("divergence_note"),
        }

    brief = _read_json(root / "briefs" / "latest.json") or {}
    st = brief.get("state") or {}
    rr = _read_json(root / "data" / "risk_radar" / "latest.json") or {}
    health = _read_json(root / "data" / "collect" / "pipeline_health.json") or {}

    market_risk = {
        "as_of": brief.get("as_of") or brief.get("date") or rr.get("run_date"),
        "vix": st.get("vix"),
        "vix_slope_3m": st.get("vix_slope_3m"),
        "dix": st.get("dix"),
        "gex_usd_bn": st.get("gex_usd_bn"),
        "risk_classification": rr.get("overall_risk_classification"),
        "fresh_panels": rr.get("fresh_panels"),
        "total_panels": rr.get("total_panels"),
        "active_alerts": len(rr.get("active_alerts") or []),
        "pipeline_health_status": health.get("status"),
    }

    lb_hist = _read_json(root / "data" / "indicator_alerts" / "historical_leaderboard.json") or {}
    lb_fam = _read_json(root / "data" / "indicator_alerts" / "famous_tv_benchmark.json") or {}
    benchmarks = {
        "builtin_top3_ls": [
            {
                "indicator": r["indicator"],
                "mean_oos_sharpe": r["mean_oos_sharpe"],
                "best_asset": r["best_asset"],
                "best_oos_sharpe": r["best_oos_sharpe"],
            }
            for r in (lb_hist.get("leaderboard") or [])[:3]
        ],
        "famous_tv_top3_ls": [
            {
                "indicator": r["indicator"],
                "mean_oos_sharpe": r["mean_oos_sharpe"],
                "best_asset": r["best_asset"],
                "best_oos_sharpe": r["best_oos_sharpe"],
            }
            for r in (lb_fam.get("leaderboard") or [])[:3]
        ],
    }

    prev = _find_prev_recap(p, key, root)
    delta_vs_prev: dict[str, Any] | None = None
    if prev:
        prev_vix = (prev.get("market_risk") or {}).get("vix")
        cur_vix = market_risk.get("vix")
        prev_cum = (prev.get("paper") or {}).get("cum_closed_net_pct")
        cur_cum = paper_summary.get("cum_closed_net_pct")
        prev_cnt = (prev.get("journal") or {}).get("total_entries")
        cur_cnt = journal_stats.get("total_entries")
        delta_vs_prev = {
            "prev_key": prev.get("key"),
            "vix_delta": round(float(cur_vix) - float(prev_vix), 2)
            if (cur_vix is not None and prev_vix is not None) else None,
            "paper_cum_net_delta": round(float(cur_cum) - float(prev_cum), 3)
            if (cur_cum is not None and prev_cum is not None) else None,
            "journal_total_delta": int(cur_cnt) - int(prev_cnt)
            if (cur_cnt is not None and prev_cnt is not None) else None,
        }

    notes_raw = _read_jsonl(root / "data" / "collect" / "trade_notes.jsonl")
    win_notes = [
        n for n in notes_raw
        if start_str <= str(n.get("ts_utc") or "")[:10] <= end_str
    ]
    trade_notes_summary = {
        "total": len(notes_raw),
        "window_count": len(win_notes),
        "recent": [
            {"id": n.get("id"), "ts_th": n.get("ts_th"), "symbol": n.get("symbol"), "text": str(n.get("text", ""))[:100]}
            for n in notes_raw[-3:]
        ],
    }

    return {
        "schema_version": "1.0",
        "period": p,
        "key": key,
        "hashtag": hashtag,
        "as_of_date": (as_of or datetime.now(timezone.utc).date()).isoformat(),
        "window_start": start_str,
        "window_end": end_str,
        "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "disclaimer": "PAPER / OBSERVATION ONLY — Phase C Kill Point Active",
        "market_risk": market_risk,
        "journal": journal_stats,
        "paper": paper_summary,
        "consensus": consensus,
        "benchmarks": benchmarks,
        "trade_notes": trade_notes_summary,
        "delta_vs_prev": delta_vs_prev,
    }


def render_recap_markdown(recap: dict[str, Any]) -> str:
    """Render readable Markdown report saved under `data/recaps/<period>/<key>.md`."""
    p_th = "รายสัปดาห์" if recap["period"] == "weekly" else "รายเดือน"
    mr = recap.get("market_risk") or {}
    jr = recap.get("journal") or {}
    pp = recap.get("paper") or {}
    bm = recap.get("benchmarks") or {}

    op_avg_md = pp.get("avg_open_unrealized_pct")
    op_md_s = f"{op_avg_md:+.2f}%" if op_avg_md is not None else "—"
    wr_md = pp.get("closed_win_rate_pct")
    wr_md_s = f"{wr_md:.1f}%" if wr_md is not None else "—"
    pend_md = int(pp.get("n_pending_next_open") or 0)
    pend_md_s = f", รอเปิดแท่งถัดไป `{pend_md}`" if pend_md > 0 else ""

    lines = [
        f"# ALINA {p_th} Recap — {recap['key']}",
        "",
        f"> **{recap['disclaimer']}** | Tags: `{recap['hashtag']}`",
        "",
        f"- **ช่วงเวลา:** `{recap['window_start']}` → `{recap['window_end']}` | **Generated UTC:** `{recap['generated_utc']}`",
        f"- **สภาวะตลาด:** Risk `{mr.get('risk_classification', '?')}` (Fresh `{mr.get('fresh_panels', '?')}/{mr.get('total_panels', '?')}`) · VIX `{mr.get('vix', '?')}` · DIX `{mr.get('dix', '?')}` · GEX `{mr.get('gex_usd_bn', '?')} bn` · Health `{mr.get('pipeline_health_status', '?')}`",
        f"- **Forward Journal:** รวมทั้งหมด `{jr.get('total_entries', 0)}` รายการ (เกิดในรอบนี้ `{jr.get('window_entries_count', 0)}` รายการ)",
        f"- **Paper Equity:** Open `{pp.get('n_open_positions', 0)}` (Avg Open `{op_md_s}`{pend_md_s}) · Closed `{pp.get('n_closed_trades', 0)}` (Win Rate `{wr_md_s}`, Sum `{pp.get('cum_closed_net_pct', 0.0):+.2f}%`)",
        "",
        "## 1. Self-Audit Accuracy (Next-Open + Friction Costs)",
        "| Horizon | Window Graded | Window Hit% | Window Avg% | All-Time Graded | All-Time Hit% | All-Time Avg% |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    w_map = jr.get("window_by_horizon") or {}
    a_map = jr.get("all_time_by_horizon") or {}
    for hk in ("1d", "5d", "21d"):
        w = w_map.get(hk) or {}
        a = a_map.get(hk) or {}
        w_hr = f"{w['hit_rate_pct']:.1f}%" if w.get("hit_rate_pct") is not None else "รอครบอายุ"
        w_av = f"{w['avg_net_ret_pct']:+.3f}%" if w.get("avg_net_ret_pct") is not None else "—"
        a_hr = f"{a['hit_rate_pct']:.1f}%" if a.get("hit_rate_pct") is not None else "รอครบอายุ"
        a_av = f"{a['avg_net_ret_pct']:+.3f}%" if a.get("avg_net_ret_pct") is not None else "—"
        lines.append(f"| `{hk}` | {w.get('n_graded', 0)} | {w_hr} | {w_av} | {a.get('n_graded', 0)} | {a_hr} | {a_av} |")

    lines += ["", "## 2. Consensus ล่าสุดรายสินทรัพย์"]
    for sym, c in (recap.get("consensus") or {}).items():
        div_s = f" — {c['divergence_note']}" if c.get("divergence_note") else ""
        lines.append(
            f"- **`{sym}`** ({c.get('bar_date')} @ {c.get('close')}): **{c.get('bias')}** "
            f"(`{c.get('net_vote_pct', 0):+.0f}%`, L{c.get('long', 0)}/S{c.get('short', 0)}/F{c.get('flat', 0)}){div_s}"
        )

    b_top = bm.get("builtin_top3_ls") or []
    f_top = bm.get("famous_tv_top3_ls") or []
    if b_top or f_top:
        lines += ["", "## 3. Historical Leaderboard Snapshot (Mean OOS Net Sharpe)"]
        if b_top:
            lines.append("- **Built-in 20 Top 3:** " + ", ".join(f"`{r['indicator']}` ({r['mean_oos_sharpe']:+.3f})" for r in b_top))
        if f_top:
            lines.append("- **8 Famous TV Top 3:** " + ", ".join(f"`{r['indicator']}` ({r['mean_oos_sharpe']:+.3f})" for r in f_top))

    dv = recap.get("delta_vs_prev")
    if dv:
        lines += [
            "",
            f"## 4. เทียบกับรอบก่อน (`{dv.get('prev_key')}`)",
            f"- Journal เพิ่ม: `{dv.get('journal_total_delta')}` | VIX เปลี่ยน: `{dv.get('vix_delta')}` | Closed Paper Net เปลี่ยน: `{dv.get('paper_cum_net_delta')}%`",
        ]

    return "\n".join(lines).rstrip() + "\n"


def format_telegram_recap(recap: dict[str, Any]) -> str:
    """Format concise, Thai-first Telegram recap message with searchable hashtags."""
    p_th = "รายสัปดาห์" if recap["period"] == "weekly" else "รายเดือน"
    mr = recap.get("market_risk") or {}
    jr = recap.get("journal") or {}
    pp = recap.get("paper") or {}
    bm = recap.get("benchmarks") or {}

    a_1d = (jr.get("all_time_by_horizon") or {}).get("1d") or {}
    w_1d = (jr.get("window_by_horizon") or {}).get("1d") or {}
    w_5d = (jr.get("window_by_horizon") or {}).get("5d") or {}

    lines = [
        f"{recap['hashtag']} #ALINA",
        f"🗂 สรุป{p_th} ALINA Lab — {recap['key']} ({recap['window_start']} → {recap['window_end']})",
        "⚠️ PAPER / OBSERVATION ONLY — ข้อมูลวิจัยและติดตามความเสี่ยง",
        "",
        f"• ตลาด/ความเสี่ยง: {mr.get('risk_classification', '?')} (Fresh {mr.get('fresh_panels', '?')}/{mr.get('total_panels', '?')}) | VIX {mr.get('vix', '?')} | GEX {mr.get('gex_usd_bn', '?')} bn | Health {mr.get('pipeline_health_status', '?')}",
        f"• Forward Journal: สะสม {jr.get('total_entries', 0)} รายการ (รอบนี้ +{jr.get('window_entries_count', 0)})",
    ]

    if w_1d.get("n_graded", 0) > 0 or a_1d.get("n_graded", 0) > 0:
        w_hr = f"{w_1d['hit_rate_pct']:.1f}%" if w_1d.get("hit_rate_pct") is not None else "—"
        a_hr = f"{a_1d['hit_rate_pct']:.1f}%" if a_1d.get("hit_rate_pct") is not None else "—"
        w5_hr = f"{w_5d['hit_rate_pct']:.1f}%" if w_5d.get("hit_rate_pct") is not None else "—"
        lines.append(
            f"• ผลตรวจย้อนหลัง: 1d รอบนี้ {w_hr} (n={w_1d.get('n_graded', 0)}) | "
            f"สะสม 1d {a_hr} (n={a_1d.get('n_graded', 0)}) | 5d {w5_hr}"
        )
    else:
        lines.append("• ผลตรวจย้อนหลัง 1d/5d/21d: ยังไม่ครบอายุประเมิน (จะอัปเดตอัตโนมัติเมื่อแท่งถัดไปปิดครบ)")

    op_avg = pp.get("avg_open_unrealized_pct")
    op_s = f"{op_avg:+.2f}%" if op_avg is not None else "—"
    wr = pp.get("closed_win_rate_pct")
    wr_s = f"{wr:.1f}%" if wr is not None else "—"
    pend_n = int(pp.get("n_pending_next_open") or 0)
    pend_note = f", รอเปิดแท่งถัดไป {pend_n}" if pend_n > 0 else ""
    lines.append(
        f"• พอร์ตจำลอง: Open {pp.get('n_open_positions', 0)} (avg {op_s}{pend_note}) | "
        f"Closed {pp.get('n_closed_trades', 0)} (WR {wr_s}, sum {pp.get('cum_closed_net_pct', 0.0):+.2f}%)"
    )

    cons = recap.get("consensus") or {}
    if cons:
        lines.append("")
        lines.append("📊 สรุปทิศทาง 20 Indicators ล่าสุด:")
        for sym, c in cons.items():
            lines.append(
                f"  - {sym}: {c.get('bias')} ({c.get('net_vote_pct', 0):+.0f}%) "
                f"[L{c.get('long', 0)}/S{c.get('short', 0)}/F{c.get('flat', 0)}]"
            )

    f_top = bm.get("famous_tv_top3_ls") or []
    b_top = bm.get("builtin_top3_ls") or []
    if f_top or b_top:
        lines.append("")
        if b_top:
            lines.append("🏆 Top Built-in: " + ", ".join(f"{r['indicator']}({r['mean_oos_sharpe']:+.2f})" for r in b_top))
        if f_top:
            lines.append("🌟 Top Famous TV: " + ", ".join(f"{r['indicator']}({r['mean_oos_sharpe']:+.2f})" for r in f_top))

    dv = recap.get("delta_vs_prev")
    if dv:
        lines.append(
            f"\n↕️ เทียบรอบก่อน ({dv.get('prev_key')}): Journal +{dv.get('journal_total_delta')}, "
            f"VIX Δ={dv.get('vix_delta')}, Paper Closed Δ={dv.get('paper_cum_net_delta')}%"
        )

    tn = recap.get("trade_notes") or {}
    if tn.get("total", 0) > 0:
        rec = (tn.get("recent") or [{}])[-1]
        snip = f" (ล่าสุด: {rec.get('symbol', '')} {rec.get('text', '')[:50]})" if rec.get("text") else ""
        lines.append(f"📒 บันทึกเทรดส่วนตัว: รอบนี้ +{tn.get('window_count', 0)} · สะสม {tn.get('total', 0)}{snip}")

    lines.append(f"\n💾 ดึงไฟล์สำรองรอบนี้คืนได้ทุกเมื่อด้วยคำสั่ง: /get {recap['key']}")
    return "\n".join(lines)


def save_recap_files(recap: dict[str, Any], root: Path = ROOT) -> tuple[Path, Path]:
    base = root / "data" / "recaps" / recap["period"]
    base.mkdir(parents=True, exist_ok=True)
    json_path = base / f"{recap['key']}.json"
    md_path = base / f"{recap['key']}.md"
    json_path.write_text(json.dumps(recap, indent=2, ensure_ascii=False), encoding="utf-8")
    md_path.write_text(render_recap_markdown(recap), encoding="utf-8")
    return json_path, md_path


def pack_vault_zip(recap: dict[str, Any], dest_zip: Path, root: Path = ROOT) -> dict[str, Any]:
    """Pack recap JSON/MD + key state artifacts into a compact zip (<20 MB Telegram API ceiling)."""
    dest_zip.parent.mkdir(parents=True, exist_ok=True)
    n_files = 0
    with zipfile.ZipFile(dest_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        zf.writestr(f"recap_{recap['key']}.json", json.dumps(recap, indent=2, ensure_ascii=False))
        zf.writestr(f"recap_{recap['key']}.md", render_recap_markdown(recap))
        n_files += 2
        for rel in ARCHIVE_SOURCE_FILES:
            fp = root / rel
            if fp.exists() and fp.is_file():
                zf.write(fp, arcname=rel)
                n_files += 1

    raw = dest_zip.read_bytes()
    return {
        "zip_filename": f"alina_{recap['period']}_{recap['key']}.zip",
        "zip_bytes": len(raw),
        "zip_sha16": hashlib.sha256(raw).hexdigest()[:16],
        "n_files": n_files,
    }


def load_archive_index(root: Path = ROOT) -> dict[str, Any]:
    idx_path = root / "data" / "recaps" / "telegram_archive_index.json"
    data = _read_json(idx_path)
    if data and isinstance(data.get("entries"), list):
        return data
    return {"schema_version": "1.0", "updated_utc": None, "entries": []}


def upsert_archive_index(
    recap: dict[str, Any],
    zip_meta: dict[str, Any],
    telegram_meta: dict[str, Any] | None = None,
    root: Path = ROOT,
) -> dict[str, Any]:
    """Idempotently store recap metadata & Telegram `file_id` in `telegram_archive_index.json`."""
    idx_path = root / "data" / "recaps" / "telegram_archive_index.json"
    idx_path.parent.mkdir(parents=True, exist_ok=True)
    index = load_archive_index(root)
    entries: list[dict[str, Any]] = index.get("entries") or []

    existing = next(
        (e for e in entries if e.get("period") == recap["period"] and e.get("key") == recap["key"]),
        None,
    )
    kept_tg = existing.get("telegram") if existing else None

    new_entry = {
        "period": recap["period"],
        "key": recap["key"],
        "hashtag": recap["hashtag"],
        "window_start": recap["window_start"],
        "window_end": recap["window_end"],
        "generated_utc": recap["generated_utc"],
        "recap_json": f"data/recaps/{recap['period']}/{recap['key']}.json",
        "recap_md": f"data/recaps/{recap['period']}/{recap['key']}.md",
        "zip_filename": zip_meta["zip_filename"],
        "zip_bytes": zip_meta["zip_bytes"],
        "zip_sha16": zip_meta["zip_sha16"],
        "n_files": zip_meta["n_files"],
        "telegram": telegram_meta if telegram_meta is not None else kept_tg,
    }

    filtered = [
        e for e in entries if not (e.get("period") == recap["period"] and e.get("key") == recap["key"])
    ]
    filtered.append(new_entry)
    filtered.sort(
        key=lambda e: (str(e.get("window_end") or ""), str(e.get("key") or ""), str(e.get("period") or "")),
        reverse=True,
    )

    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    out = {"schema_version": "1.0", "updated_utc": now_iso, "entries": filtered}
    idx_path.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    return out


def find_archive_entry(query: str = "latest", root: Path = ROOT) -> dict[str, Any] | None:
    index = load_archive_index(root)
    entries = index.get("entries") or []
    if not entries:
        return None
    q = (query or "latest").strip()
    ql = q.lower().lstrip("#")
    if ql in ("", "latest", "last"):
        return entries[0]
    if ql in ("week", "weekly"):
        return next((e for e in entries if e.get("period") == "weekly"), entries[0])
    if ql in ("month", "monthly"):
        return next((e for e in entries if e.get("period") == "monthly"), entries[0])

    norm_q = ql.replace("-", "").replace("_", "")
    for e in entries:
        k = str(e.get("key") or "").lower()
        if ql == k or norm_q == k.replace("-", "").replace("_", ""):
            return e
    return None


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


def _tg_json_call(token: str, method: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=35) as r:
        return json.loads(r.read().decode("utf-8"))


def _tg_send_zip_multipart(
    token: str,
    chat_id: str,
    zip_path: Path,
    upload_name: str,
    caption: str,
) -> dict[str, Any]:
    boundary = uuid.uuid4().hex
    parts = [
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"chat_id\"\r\n\r\n{chat_id}\r\n".encode("utf-8"),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"caption\"\r\n\r\n{caption[:950]}\r\n".encode("utf-8"),
        (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"document\"; filename=\"{upload_name}\"\r\n"
            f"Content-Type: application/zip\r\n\r\n"
        ).encode("utf-8")
        + zip_path.read_bytes()
        + f"\r\n--{boundary}--\r\n".encode("utf-8"),
    ]
    body = b"".join(parts)
    url = f"https://api.telegram.org/bot{token}/sendDocument"
    req = urllib.request.Request(url, data=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def send_recap_to_telegram(
    token: str,
    chat_id: str,
    recap: dict[str, Any],
    zip_path: Path,
    pin_message: bool = False,
) -> dict[str, Any]:
    """Push Thai recap summary + zip snapshot archive to Telegram and return saved `file_id` metadata."""
    msg = format_telegram_recap(recap)
    msg_id = None
    quick_markup: dict[str, Any] | None = None
    try:
        from scripts.telegram_bot import QUICK_FOLLOWUP_INLINE  # noqa: E402
        quick_markup = QUICK_FOLLOWUP_INLINE
    except Exception:                                            # noqa: BLE001
        quick_markup = None
    chunks = _split_chunks(msg, limit=3900)
    for idx, chunk in enumerate(chunks):
        payload: dict[str, Any] = {"chat_id": chat_id, "text": chunk}
        if quick_markup is not None and idx == len(chunks) - 1:
            payload["reply_markup"] = quick_markup
        res = _tg_json_call(token, "sendMessage", payload)
        if msg_id is None:
            msg_id = (res.get("result") or {}).get("message_id")

    upload_name = f"alina_{recap['period']}_{recap['key']}.zip"
    caption = f"#backup {recap['hashtag']} — ALINA Snapshot Vault ({recap['window_start']}..{recap['window_end']})"
    doc_res = _tg_send_zip_multipart(token, chat_id, zip_path, upload_name=upload_name, caption=caption)
    doc_msg = doc_res.get("result") or {}
    doc_obj = doc_msg.get("document") or {}

    if pin_message and msg_id is not None:
        try:
            _tg_json_call(token, "pinChatMessage", {
                "chat_id": chat_id,
                "message_id": msg_id,
                "disable_notification": True,
            })
        except Exception:                                        # noqa: BLE001
            pass

    return {
        "sent_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "message_id": msg_id,
        "doc_message_id": doc_msg.get("message_id"),
        "file_id": doc_obj.get("file_id"),
        "file_unique_id": doc_obj.get("file_unique_id"),
        "pinned": bool(pin_message),
    }


def resend_vault_file_by_id(token: str, chat_id: str, file_id: str, caption: str = "") -> dict[str, Any]:
    """Re-send a previously archived Telegram document instantaneously via `file_id`."""
    payload: dict[str, Any] = {"chat_id": chat_id, "document": file_id}
    if caption:
        payload["caption"] = caption[:950]
    return _tg_json_call(token, "sendDocument", payload)


def download_vault_file_by_id(token: str, file_id: str, dest_path: Path) -> Path:
    """Download an archived `.zip` back from Telegram cloud via `getFile` (<=20 MB)."""
    info = _tg_json_call(token, "getFile", {"file_id": file_id})
    file_path = (info.get("result") or {}).get("file_path")
    if not file_path:
        raise RuntimeError(f"Telegram getFile returned no file_path for {file_id}")
    dl_url = f"https://api.telegram.org/file/bot{token}/{file_path}"
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(dl_url, timeout=60) as r:
        dest_path.write_bytes(r.read())
    return dest_path


def format_telegram_archive_list(root: Path = ROOT) -> str:
    """Format stored Weekly/Monthly archive index for `/archive` command."""
    index = load_archive_index(root)
    entries = index.get("entries") or []
    if not entries:
        return "ยังไม่มีสารบัญ Archive (รัน scripts/telegram_recap_vault.py ก่อน)"
    lines = [
        f"🗄 ALINA Telegram Cloud Archive ({len(entries)} ชุด)",
        "พิมพ์ /get <รหัส> เช่น /get latest หรือ /get 2026-W50 เพื่อดึงไฟล์ .zip คืน:",
        "",
    ]
    for e in entries[:15]:
        kb = round(float(e.get("zip_bytes", 0)) / 1024.0, 1)
        has_tg = "✅ คลาวด์ Telegram พร้อม" if (e.get("telegram") or {}).get("file_id") else "📦 พร้อมแพ็กจาก repo"
        lines.append(
            f"• [{e['period']}] {e['key']} ({e['window_start']}..{e['window_end']}) | "
            f"{kb:.1f} KB, {e.get('n_files', 0)} ไฟล์ | {has_tg}"
        )
    return "\n".join(lines)


def format_telegram_famous_tv(root: Path = ROOT) -> str:
    """Format 8 Viral Open-Source TradingView Indicators audit vs Built-in 20 for `/famous`."""
    fam = _read_json(root / "data" / "indicator_alerts" / "famous_tv_benchmark.json")
    if not fam:
        return "ยังไม่มีผล Benchmark อินดิเคเตอร์ TradingView ดัง 8 ตัว (รัน scripts/benchmark_famous_tv.py ก่อน)"
    lb = fam.get("leaderboard") or []
    corr = fam.get("correlation_audit") or {}
    h2h = fam.get("head_to_head_top10") or []
    lines = [
        f"🌟 8 อินดิเคเตอร์ Open-Source TradingView ดัง — จับผิด 6 ด่าน ({fam.get('generated_utc', '?')[:10]})",
        f"• สินทรัพย์: {', '.join(fam.get('assets') or [])} | ผ่านกัน Repaint (G2): {sum(1 for r in lb if r.get('g2_all_pass'))}/{len(lb)} | N_eff: {corr.get('mean_n_eff', '?')}/{fam.get('n_indicators', 8)}",
        "",
        "อันดับ 8 ตัว (Long/Short OOS Net Sharpe):",
    ]
    for i, r in enumerate(lb, 1):
        lines.append(
            f"{i}. {r['indicator']} | Sh {r['mean_oos_sharpe']:+.3f} | WF {r.get('mean_wf_pos_pct', 0):.0f}% | "
            f"6-Gate {r['candidates_6gate']}/{r['n_assets']} | Best {r['best_asset']}({r['best_oos_sharpe']:+.2f})"
        )
    if h2h:
        lines.append("")
        lines.append("⚔️ เทียบรวม Top 5 กับ 20 ตัวมาตรฐาน:")
        for i, h in enumerate(h2h[:5], 1):
            tag_s = "TVดัง" if h.get("group") == "famous_tv" else "20เดิม"
            lines.append(f"{i}. [{tag_s}] {h['indicator']} (Sh {h['mean_oos_sharpe']:+.3f})")
    return "\n".join(lines)


def run_recap_cycle(
    period: str,
    root: Path = ROOT,
    send: bool = False,
    pin: bool = False,
    target_prev_month: bool = False,
    period_key: str | None = None,
    as_of: date | None = None,
) -> dict[str, Any]:
    periods = ("weekly", "monthly") if period == "both" else (period,)
    results: dict[str, Any] = {}
    token = _cfg("TELEGRAM_BOT_TOKEN", "telegram_token") if send else ""
    chat_id = _cfg("TELEGRAM_CHAT_ID", "telegram_chat_id") if send else ""

    for p in periods:
        recap = build_recap(
            p, root=root, as_of=as_of,
            target_prev_month=(target_prev_month and p == "monthly"),
            period_key=period_key if len(periods) == 1 else None,
        )
        json_p, md_p = save_recap_files(recap, root=root)
        with tempfile.TemporaryDirectory() as td:
            zip_p = Path(td) / f"alina_{p}_{recap['key']}.zip"
            zip_meta = pack_vault_zip(recap, zip_p, root=root)
            tg_meta: dict[str, Any] | None = None
            if send and token and chat_id:
                tg_meta = send_recap_to_telegram(
                    token, chat_id, recap, zip_p, pin_message=(pin and p == "monthly")
                )
            elif send:
                print(f"Telegram secrets not configured — saved local {p} recap without network push.")
        upsert_archive_index(recap, zip_meta, telegram_meta=tg_meta, root=root)
        results[p] = {
            "key": recap["key"],
            "recap": recap,
            "json_path": str(json_p),
            "md_path": str(md_p),
            "zip_meta": zip_meta,
            "telegram_meta": tg_meta,
        }
    return results


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Telegram Weekly/Monthly Recap & Archive Vault")
    ap.add_argument("--period", choices=["weekly", "monthly", "both"], default="weekly")
    ap.add_argument("--period-key", default=None, help="Explicit key like 2026-W50 or 2026-12")
    ap.add_argument("--target-prev-month", action="store_true", help="Target previous calendar month for monthly recap")
    ap.add_argument("--send", action="store_true", help="Send recap + .zip vault to Telegram if secrets are set")
    ap.add_argument("--pin", action="store_true", help="Pin monthly recap message in Telegram")
    ap.add_argument("--dry-run", action="store_true", help="Build locally without calling Telegram API")
    args = ap.parse_args(argv)

    res = run_recap_cycle(
        period=args.period,
        root=ROOT,
        send=(args.send and not args.dry_run),
        pin=args.pin,
        target_prev_month=args.target_prev_month,
        period_key=args.period_key,
    )
    for p, info in res.items():
        zm = info["zip_meta"]
        sent = "SENT" if info["telegram_meta"] else "LOCAL_ONLY"
        print(
            f"RECAP [{p.upper()} {info['key']}] {sent}: "
            f"{zm['n_files']} files, {zm['zip_bytes']/1024:.1f} KB (sha={zm['zip_sha16']})"
        )
        if args.dry_run:
            print("--- PREVIEW ---")
            print(format_telegram_recap(info["recap"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
