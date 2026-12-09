"""Causal Indicator Signal Watcher, Immutable Forward Journal & Self-Audit Engine."""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from .audits import audit_causality, audit_contract
from .backtest import CostModel
from .cli import _load_indicators_from_module
from .core import Indicator, load_ohlc, periods_per_year
from .indicators import REGISTRY

ROOT = Path(__file__).resolve().parents[1]


def load_watch_config(config_path: str | Path) -> dict[str, Any]:
    return json.loads(Path(config_path).read_text(encoding="utf-8"))


def _build_cost_model(cfg: dict[str, Any]) -> CostModel:
    cm_cfg = cfg.get("cost_model") or {}
    return CostModel(
        spread_bps=float(cm_cfg.get("spread_bps", 2.0)),
        slippage_bps_per_side=float(cm_cfg.get("slippage_bps_per_side", 1.0)),
        commission_bps_per_side=float(cm_cfg.get("commission_bps_per_side", 1.0)),
        funding_annual_bps=float(cm_cfg.get("funding_annual_bps", 0.0)),
        short_borrow_annual_bps=float(cm_cfg.get("short_borrow_annual_bps", 50.0)),
        allow_short=bool(cm_cfg.get("allow_short", True)),
    )


def load_watchlist_indicators(
    cfg: dict[str, Any],
    ref_df: pd.DataFrame | None = None,
    base_dir: Path | None = None,
) -> tuple[list[Indicator], list[dict[str, Any]]]:
    """Load configured indicators and enforce G1/G2 causality before emitting any signal."""
    candidates: list[Indicator] = []
    for name in cfg.get("indicators", []):
        if name not in REGISTRY:
            raise ValueError(f"Unknown built-in indicator '{name}' in watch config")
        candidates.append(REGISTRY[name]())

    root = base_dir or ROOT
    for raw_mod in cfg.get("custom_modules", []):
        p = Path(raw_mod)
        if not p.is_absolute() and not p.exists():
            p = root / p
        candidates.extend(_load_indicators_from_module(p))

    if not cfg.get("enforce_g2_causality", True) or ref_df is None or len(ref_df) < 40:
        return candidates, []

    audit_df = ref_df.tail(min(len(ref_df), 300)).copy()
    approved: list[Indicator] = []
    blocked: list[dict[str, Any]] = []
    for ind in candidates:
        g1 = audit_contract(ind, audit_df)
        if not g1["passed"]:
            blocked.append({
                "indicator": ind.name,
                "tag": ind.tag,
                "reason": "BLOCKED_CONTRACT",
                "detail": "; ".join(g1.get("errors") or [])[:160],
            })
            continue
        g2 = audit_causality(ind, audit_df, n_probes=10)
        if not g2["passed"]:
            fv = g2.get("first_violation") or {}
            blocked.append({
                "indicator": ind.name,
                "tag": ind.tag,
                "reason": "BLOCKED_REPAINT",
                "detail": (
                    f"{fv.get('type', 'unknown')} col={fv.get('column')} "
                    f"bar={fv.get('bar_index')}"
                ),
            })
            continue
        approved.append(ind)
    return approved, blocked


def _streak_bars(sig_arr: np.ndarray, current_sig: int) -> int:
    streak = 0
    for v in sig_arr[::-1]:
        if int(round(float(v))) == current_sig:
            streak += 1
        else:
            break
    return streak


def _bias_label(long_cnt: int, short_cnt: int) -> str:
    if long_cnt > short_cnt and long_cnt > 0:
        return "BULLISH"
    if short_cnt > long_cnt and short_cnt > 0:
        return "BEARISH"
    if long_cnt == 0 and short_cnt == 0:
        return "NEUTRAL"
    return "MIXED"


def scan_watchlist(
    dfs_by_symbol: dict[str, pd.DataFrame],
    indicators: list[Indicator],
) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Scan all loaded symbols across approved causal indicators on closed bars only."""
    per_symbol: dict[str, dict[str, Any]] = {}
    triggers: list[dict[str, Any]] = []

    for sym, df in dfs_by_symbol.items():
        bar_date = df.index[-1].strftime("%Y-%m-%d")
        close_px = round(float(df["close"].iloc[-1]), 6)
        ind_rows: list[dict[str, Any]] = []
        long_cnt = 0
        short_cnt = 0
        flat_cnt = 0

        for ind in indicators:
            out = ind.run(df)
            sig_arr = pd.to_numeric(out["signal"], errors="coerce").fillna(0.0).to_numpy(dtype=float)
            sig = int(round(float(sig_arr[-1])))
            prev_sig = int(round(float(sig_arr[-2]))) if len(sig_arr) >= 2 else 0
            changed = bool(sig != prev_sig)
            streak = _streak_bars(sig_arr, sig)

            metrics: dict[str, float] = {}
            for col in out.columns:
                if col == "signal" or not pd.api.types.is_numeric_dtype(out[col]):
                    continue
                val = pd.to_numeric(out[col], errors="coerce").iloc[-1]
                if np.isfinite(val):
                    metrics[col] = round(float(val), 4)
                if len(metrics) >= 3:
                    break

            if sig > 0:
                long_cnt += 1
            elif sig < 0:
                short_cnt += 1
            else:
                flat_cnt += 1

            rec = {
                "indicator": ind.name,
                "tag": ind.tag,
                "symbol": sym,
                "bar_date": bar_date,
                "close": close_px,
                "signal": sig,
                "prev_signal": prev_sig,
                "changed": changed,
                "streak_bars": streak,
                "metrics": metrics,
            }
            ind_rows.append(rec)
            if changed:
                triggers.append(rec)

        per_symbol[sym] = {
            "symbol": sym,
            "bar_date": bar_date,
            "close": close_px,
            "long_count": long_cnt,
            "short_count": short_cnt,
            "flat_count": flat_cnt,
            "bias": _bias_label(long_cnt, short_cnt),
            "indicators": ind_rows,
        }

    return per_symbol, triggers


def _load_journal(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    entries: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line_s = line.strip()
        if line_s:
            entries.append(json.loads(line_s))
    return entries


def _write_journal_atomic(path: Path, entries: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".jsonl.tmp")
    content = "".join(json.dumps(e, sort_keys=True) + "\n" for e in entries)
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)


def update_journal(
    journal_path: Path,
    scan_by_symbol: dict[str, dict[str, Any]],
    allow_short: bool = True,
    now_iso: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], bool]:
    """Append new TRIGGER or initial INIT_OBS directional signals without duplicating existing IDs."""
    entries = _load_journal(journal_path)
    existing_ids = {e["entry_id"] for e in entries}
    tracked_pairs = {(e["symbol"], e["tag"]) for e in entries}
    stamp = now_iso or datetime.now(timezone.utc).isoformat(timespec="seconds")

    new_entries: list[dict[str, Any]] = []
    for sym, sym_data in scan_by_symbol.items():
        for rec in sym_data["indicators"]:
            sig = int(rec["signal"])
            if sig not in (-1, 1):
                continue
            if not allow_short and sig < 0:
                continue

            pair = (sym, rec["tag"])
            is_first_for_pair = pair not in tracked_pairs
            if not rec["changed"] and not is_first_for_pair:
                continue

            event_type = "TRIGGER" if rec["changed"] else "INIT_OBS"
            entry_id = f"{rec['bar_date']}|{sym}|{rec['tag']}|{event_type}"
            if entry_id in existing_ids:
                tracked_pairs.add(pair)
                continue

            entry = {
                "entry_id": entry_id,
                "logged_utc": stamp,
                "signal_bar_date": rec["bar_date"],
                "symbol": sym,
                "indicator": rec["indicator"],
                "tag": rec["tag"],
                "signal": sig,
                "prev_signal": int(rec["prev_signal"]),
                "event_type": event_type,
                "signal_close": float(rec["close"]),
                "evaluations": {},
            }
            entries.append(entry)
            new_entries.append(entry)
            existing_ids.add(entry_id)
            tracked_pairs.add(pair)

    dirty = len(new_entries) > 0 or not journal_path.exists()
    return entries, new_entries, dirty


def grade_journal(
    entries: list[dict[str, Any]],
    dfs_by_symbol: dict[str, pd.DataFrame],
    horizons: list[int],
    cost_model: CostModel,
    now_iso: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], bool]:
    """Immutably evaluate ungraded forward horizons (1d/5d/21d) using strict next-bar-open fills."""
    stamp = now_iso or datetime.now(timezone.utc).isoformat(timespec="seconds")
    date_pos: dict[str, dict[str, int]] = {}
    ppy_map: dict[str, float] = {}
    for sym, df in dfs_by_symbol.items():
        date_strs = df.index.strftime("%Y-%m-%d").tolist()
        date_pos[sym] = {d: i for i, d in enumerate(date_strs)}
        ppy_map[sym] = periods_per_year(df.index)

    newly_graded: list[dict[str, Any]] = []
    dirty = False
    roundtrip_cost = 2.0 * cost_model.one_way_cost

    for entry in entries:
        sym = entry["symbol"]
        if sym not in dfs_by_symbol:
            continue
        t = date_pos[sym].get(entry["signal_bar_date"])
        if t is None:
            continue

        df = dfs_by_symbol[sym]
        ppy = ppy_map[sym]
        sig = float(entry["signal"])
        evals = entry.setdefault("evaluations", {})

        for h in horizons:
            hk = f"{int(h)}d"
            if hk in evals:
                continue
            if t + 1 + int(h) >= len(df):
                continue

            entry_open = float(df["open"].iloc[t + 1])
            exit_open = float(df["open"].iloc[t + 1 + int(h)])
            entry_date = df.index[t + 1].strftime("%Y-%m-%d")
            exit_date = df.index[t + 1 + int(h)].strftime("%Y-%m-%d")

            if not cost_model.allow_short and sig < 0:
                gross_ret = 0.0
                net_ret = 0.0
                hit = False
            else:
                gross_ret = sig * (exit_open / entry_open - 1.0)
                carry_cost = (
                    abs(sig) * cost_model.funding_annual_bps
                    + max(0.0, -sig) * cost_model.short_borrow_annual_bps
                ) / 1e4 * (int(h) / max(ppy, 1.0))
                net_ret = gross_ret - roundtrip_cost - carry_cost
                hit = bool(net_ret > 0.0)

            ev_obj = {
                "horizon_bars": int(h),
                "entry_date": entry_date,
                "entry_open": round(entry_open, 6),
                "exit_date": exit_date,
                "exit_open": round(exit_open, 6),
                "gross_ret_pct": round(gross_ret * 100.0, 4),
                "net_ret_pct": round(net_ret * 100.0, 4),
                "hit": hit,
                "graded_utc": stamp,
            }
            evals[hk] = ev_obj
            newly_graded.append({
                "entry_id": entry["entry_id"],
                "symbol": sym,
                "indicator": entry["indicator"],
                "tag": entry["tag"],
                "signal": int(entry["signal"]),
                "signal_bar_date": entry["signal_bar_date"],
                "horizon_key": hk,
                **ev_obj,
            })
            dirty = True

    return entries, newly_graded, dirty


def _summarize_ev_list(ev_items: list[dict[str, Any]], total_entries: int) -> dict[str, Any]:
    n_graded = len(ev_items)
    n_pending = max(0, total_entries - n_graded)
    if n_graded == 0:
        return {
            "n_entries": int(total_entries),
            "n_graded": 0,
            "n_pending": int(n_pending),
            "hit_rate_pct": None,
            "avg_net_ret_pct": None,
            "cum_net_ret_pct": None,
        }
    nets = [float(x["net_ret_pct"]) for x in ev_items]
    hits = [1.0 if x["hit"] else 0.0 for x in ev_items]
    return {
        "n_entries": int(total_entries),
        "n_graded": int(n_graded),
        "n_pending": int(n_pending),
        "hit_rate_pct": round(float(100.0 * np.mean(hits)), 2),
        "avg_net_ret_pct": round(float(np.mean(nets)), 4),
        "cum_net_ret_pct": round(float(np.sum(nets)), 4),
    }


def build_scorecard(entries: list[dict[str, Any]], horizons: list[int]) -> dict[str, Any]:
    """Compute overall, per-horizon, and per-indicator self-audit stats."""
    total = len(entries)
    by_horizon: dict[str, dict[str, Any]] = {}
    all_ev_items: list[dict[str, Any]] = []

    for h in horizons:
        hk = f"{int(h)}d"
        items = [e["evaluations"][hk] for e in entries if hk in (e.get("evaluations") or {})]
        by_horizon[hk] = _summarize_ev_list(items, total)
        all_ev_items.extend(items)

    primary_hk = f"{int(horizons[0])}d" if horizons else "1d"
    primary_items = [e["evaluations"][primary_hk] for e in entries if primary_hk in (e.get("evaluations") or {})]
    overall_primary = _summarize_ev_list(primary_items, total)
    overall_all_horizons = _summarize_ev_list(all_ev_items, total * max(1, len(horizons)))

    ind_groups: dict[str, list[dict[str, Any]]] = {}
    for e in entries:
        ind_groups.setdefault(e["tag"], []).append(e)

    by_indicator: dict[str, dict[str, Any]] = {}
    for tag, grp in sorted(ind_groups.items()):
        ind_h: dict[str, dict[str, Any]] = {}
        for h in horizons:
            hk = f"{int(h)}d"
            items = [e["evaluations"][hk] for e in grp if hk in (e.get("evaluations") or {})]
            ind_h[hk] = _summarize_ev_list(items, len(grp))
        by_indicator[tag] = {
            "n_entries": len(grp),
            "by_horizon": ind_h,
        }

    return {
        "total_journal_entries": int(total),
        "primary_horizon": primary_hk,
        "overall_primary": overall_primary,
        "overall_all_horizons": overall_all_horizons,
        "by_horizon": by_horizon,
        "by_indicator": by_indicator,
    }


def _sig_word(sig: int) -> str:
    if sig > 0:
        return "LONG(+1)"
    if sig < 0:
        return "SHORT(-1)"
    return "FLAT(0)"


def _fmt_px(val: float) -> str:
    av = abs(float(val))
    if av >= 100.0:
        return f"{val:,.2f}"
    if av >= 1.0:
        return f"{val:.4f}"
    return f"{val:.5f}"


def format_telegram_indicator_summary(
    snapshot: dict[str, Any],
    symbol_filter: str | None = None,
) -> str:
    """Format a concise Thai alert + forward self-audit summary suitable for Telegram."""
    scan = snapshot.get("scan_by_symbol") or {}
    if symbol_filter:
        sym_u = symbol_filter.strip().upper()
        if sym_u not in scan:
            avail = ", ".join(sorted(scan.keys()))
            return f"ไม่พบข้อมูล indicator สำหรับ {sym_u} (ที่มี: {avail})"
        target_syms = [sym_u]
    else:
        target_syms = list(scan.keys())

    n_ind = len(snapshot.get("approved_indicators") or [])
    lines: list[str] = [
        f"📡 ALINA Indicator Watcher ({snapshot.get('as_of_utc', '?')[:10]} | {n_ind} ตัว)",
        "⚠️ PAPER / OBSERVATION ONLY — ไม่ใช่คำแนะนำซื้อขาย (Phase C Kill Point)",
    ]

    triggers = [
        t for t in (snapshot.get("triggers") or [])
        if (not symbol_filter or t["symbol"].upper() == symbol_filter.strip().upper())
    ]
    if triggers:
        lines.append("")
        lines.append(f"🔔 สัญญาณเปลี่ยนฝั่งวันนี้ ({len(triggers)} รายการ):")
        for t in triggers[:10]:
            lines.append(
                f"• {t['symbol']} | {t['indicator']}: {_sig_word(t['prev_signal'])} → {_sig_word(t['signal'])} "
                f"@ {_fmt_px(t['close'])}"
            )
        if len(triggers) > 10:
            lines.append(f"  ...และอีก {len(triggers) - 10} รายการ (ดูทั้งหมดใน GitHub reports)")
    else:
        lines.append("")
        lines.append("🔔 สัญญาณเปลี่ยนฝั่งวันนี้: ไม่มี (คงสถานะเดิม)")

    lines.append("")
    lines.append("📊 สถานะล่าสุดรายสินทรัพย์:")
    for sym in target_syms:
        s = scan[sym]
        lines.append(
            f"• {sym} ({s['bar_date']} | {_fmt_px(s['close'])}) [{s['bias']}] "
            f"L{s['long_count']}/S{s['short_count']}/F{s['flat_count']}"
        )
        if symbol_filter:
            longs = [r["indicator"] for r in s["indicators"] if r["signal"] > 0]
            shorts = [r["indicator"] for r in s["indicators"] if r["signal"] < 0]
            flats = [r["indicator"] for r in s["indicators"] if r["signal"] == 0]
            lines.append("  LONG: " + (", ".join(longs) if longs else "—"))
            lines.append("  SHORT: " + (", ".join(shorts) if shorts else "—"))
            lines.append("  FLAT: " + (", ".join(flats) if flats else "—"))

    newly_graded = [
        g for g in (snapshot.get("newly_graded") or [])
        if (not symbol_filter or g["symbol"].upper() == symbol_filter.strip().upper())
    ]
    sc = snapshot.get("scorecard") or {}
    lines.append("")
    lines.append(f"🧾 Self-Audit ย้อนหลัง (บันทึกสะสม {sc.get('total_journal_entries', 0)} สัญญาณ):")
    if newly_graded:
        for g in newly_graded[:6]:
            mark = "✅" if g["hit"] else "❌"
            lines.append(
                f"• {mark} {g['symbol']} {g['indicator']} ({_sig_word(g['signal'])}) "
                f"[{g['horizon_key']}]: net {g['net_ret_pct']:+.2f}%"
            )
    else:
        lines.append("• ยังไม่มีรายการครบกำหนดประเมินใหม่วันนี้ (กำลังรอแท่งอนาคตปิด)")

    by_h = sc.get("by_horizon") or {}
    h_parts = []
    for hk, st in by_h.items():
        if st["n_graded"] > 0:
            h_parts.append(
                f"{hk}: {st['n_graded']}ผล Hit {st['hit_rate_pct']:.0f}% Avg {st['avg_net_ret_pct']:+.2f}%"
            )
        else:
            h_parts.append(f"{hk}: รอผล {st['n_pending']} รายการ")
    if h_parts:
        lines.append("• สรุปทุก Horizon: " + " | ".join(h_parts))

    blocked = snapshot.get("blocked_indicators") or []
    if blocked:
        lines.append("")
        b_txt = ", ".join(f"{b['indicator']}({b['reason']})" for b in blocked)
        lines.append(f"⛔ ถูกบล็อกไม่ให้แจ้งเตือน (ไม่ผ่าน G1/G2): {b_txt}")

    return "\n".join(lines)


def format_telegram_scorecard(snapshot: dict[str, Any]) -> str:
    """Format a dedicated Thai /scorecard summary of forward self-evaluation results."""
    sc = snapshot.get("scorecard") or {}
    total = sc.get("total_journal_entries", 0)
    by_ind = sc.get("by_indicator") or {}
    lines = [
        f"🧾 ALINA Indicator Self-Audit Scorecard ({snapshot.get('as_of_utc', '?')[:10]})",
        f"• ติดตาม {len(by_ind)} indicators | บันทึกสะสมทั้งหมด: {total} รายการ (หักต้นทุนจริงเมื่อครบกำหนดเท่านั้น)",
        "",
        "สรุปแยกตาม Horizon:",
    ]
    for hk, st in (sc.get("by_horizon") or {}).items():
        if st["n_graded"] > 0:
            lines.append(
                f"• {hk}: ตรวจแล้ว {st['n_graded']} (รอ {st['n_pending']}) | "
                f"Hit Rate {st['hit_rate_pct']:.1f}% | Avg {st['avg_net_ret_pct']:+.3f}% | "
                f"Sum {st['cum_net_ret_pct']:+.2f}%"
            )
        else:
            lines.append(f"• {hk}: ตรวจแล้ว 0 (กำลังรอครบกำหนด {st['n_pending']} รายการ)")

    if by_ind:
        p_hk = sc.get("primary_horizon", "1d")
        graded_rows: list[tuple[float, str, dict[str, Any], int]] = []
        pending_cnt = 0
        for tag, info in by_ind.items():
            st = (info.get("by_horizon") or {}).get(p_hk) or {}
            if st.get("n_graded", 0) > 0:
                graded_rows.append((float(st["avg_net_ret_pct"]), tag, st, int(info["n_entries"])))
            else:
                pending_cnt += 1

        lines.append("")
        if graded_rows:
            graded_rows.sort(key=lambda x: x[0], reverse=True)
            lines.append(f"อันดับผลตอบแทนสุทธิ ({p_hk}) — Top 5:")
            for _, tag, st, n_ent in graded_rows[:5]:
                lines.append(
                    f"• {tag}: n={st['n_graded']}/{n_ent} | Hit {st['hit_rate_pct']:.0f}% | "
                    f"Avg {st['avg_net_ret_pct']:+.2f}%"
                )
            if len(graded_rows) > 5:
                lines.append("")
                lines.append(f"Bottom 5 ({p_hk}):")
                for _, tag, st, n_ent in graded_rows[-5:]:
                    lines.append(
                        f"• {tag}: n={st['n_graded']}/{n_ent} | Hit {st['hit_rate_pct']:.0f}% | "
                        f"Avg {st['avg_net_ret_pct']:+.2f}%"
                    )
            if pending_cnt > 0:
                lines.append(f"• อีก {pending_cnt} ตัวกำลังรอผล {p_hk}")
        else:
            lines.append(f"• ทั้ง {len(by_ind)} indicators กำลังรอแท่งอนาคตปิดเพื่อประเมินรอบแรก ({p_hk})")
    return "\n".join(lines)


def render_alerts_markdown(snapshot: dict[str, Any]) -> str:
    """Render full Markdown report for reports/INDICATOR_ALERTS_LATEST.md."""
    sc = snapshot.get("scorecard") or {}
    lines = [
        "# ALINA Daily Indicator Alerts & Forward Self-Audit",
        "",
        "> **PAPER / OBSERVATION ONLY — Phase C Kill Point Active.** All entries are logged forward-only at bar close and graded strictly using next-bar-open fills + friction costs.",
        "",
        f"- **Generated UTC:** `{snapshot.get('as_of_utc')}`",
        f"- **Approved Causal Indicators:** `{len(snapshot.get('approved_indicators') or [])}` | **Blocked (G1/G2):** `{len(snapshot.get('blocked_indicators') or [])}`",
        f"- **Journal Entries Total:** `{sc.get('total_journal_entries', 0)}` (New today: `{snapshot.get('new_journal_entries_count', 0)}`, Newly graded today: `{len(snapshot.get('newly_graded') or [])}`)",
        "",
        "## 1. Blocked Indicators (Failed Causality / Contract)",
    ]
    blocked = snapshot.get("blocked_indicators") or []
    if blocked:
        for b in blocked:
            lines.append(f"- **`{b['tag']}`** — `{b['reason']}`: {b['detail']}")
    else:
        lines.append("- None.")

    lines += [
        "",
        "## 2. Latest Watchlist Signals",
        "| Symbol | Bar Date | Close | Bias (L/S/F) | Indicator Details |",
        "|---|---|---:|---|---|",
    ]
    for sym, s in (snapshot.get("scan_by_symbol") or {}).items():
        details = ", ".join(
            f"`{r['indicator']}`={_sig_word(r['signal'])}{'*' if r['changed'] else ''}(streak {r['streak_bars']})"
            for r in s["indicators"]
        )
        lines.append(
            f"| `{sym}` | `{s['bar_date']}` | {s['close']:.4g} | "
            f"**{s['bias']}** ({s['long_count']}/{s['short_count']}/{s['flat_count']}) | {details} |"
        )

    lines += [
        "",
        "## 3. Forward Self-Audit Scorecard",
        "| Horizon | Graded | Pending | Hit Rate % | Avg Net % | Cum Net % |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for hk, st in (sc.get("by_horizon") or {}).items():
        hr = f"{st['hit_rate_pct']:.1f}%" if st["hit_rate_pct"] is not None else "—"
        av = f"{st['avg_net_ret_pct']:+.4f}%" if st["avg_net_ret_pct"] is not None else "—"
        cm_r = f"{st['cum_net_ret_pct']:+.3f}%" if st["cum_net_ret_pct"] is not None else "—"
        lines.append(f"| `{hk}` | {st['n_graded']} | {st['n_pending']} | {hr} | {av} | {cm_r} |")

    newly_graded = snapshot.get("newly_graded") or []
    lines += ["", "## 4. Newly Graded Outcomes This Run"]
    if newly_graded:
        lines += [
            "| Signal Date | Symbol | Indicator | Side | Horizon | Entry Open | Exit Open | Net % | Result |",
            "|---|---|---|---:|---|---:|---:|---:|---|",
        ]
        for g in newly_graded[:30]:
            res = "HIT" if g["hit"] else "MISS"
            lines.append(
                f"| `{g['signal_bar_date']}` | `{g['symbol']}` | `{g['indicator']}` | "
                f"{_sig_word(g['signal'])} | `{g['horizon_key']}` | {g['entry_open']:.4g} | "
                f"{g['exit_open']:.4g} | {g['net_ret_pct']:+.3f}% | **{res}** |"
            )
    else:
        lines.append("- None matured on this run.")

    return "\n".join(lines).rstrip() + "\n"


def run_watcher(
    config_path: str | Path = ROOT / "configs" / "indicator_watch.json",
    data_dir: str | Path = ROOT / "data" / "universe",
    out_dir: str | Path = ROOT / "data" / "indicator_alerts",
    out_md: str | Path = ROOT / "reports" / "INDICATOR_ALERTS_LATEST.md",
    base_dir: Path | None = None,
) -> dict[str, Any]:
    """Execute watchlist causality gate, scan, journal logging, forward grading, and reports."""
    cfg = load_watch_config(config_path)
    cm = _build_cost_model(cfg)
    horizons = [int(h) for h in cfg.get("eval_horizons_bars", [1, 5, 21])]
    d_dir = Path(data_dir)
    o_dir = Path(out_dir)
    o_dir.mkdir(parents=True, exist_ok=True)
    journal_path = o_dir / "journal.jsonl"
    snap_path = o_dir / "latest_snapshot.json"
    md_path = Path(out_md)

    dfs_by_symbol: dict[str, pd.DataFrame] = {}
    warnings: list[str] = []
    for sym in cfg.get("symbols", []):
        csv_p = d_dir / f"{sym}.csv"
        if not csv_p.exists():
            warnings.append(f"Missing OHLC CSV for {sym}: {csv_p}")
            continue
        df = load_ohlc(csv_p)
        if len(df) < 60:
            warnings.append(f"Insufficient bars for {sym}: {len(df)} < 60")
            continue
        dfs_by_symbol[sym] = df

    if not dfs_by_symbol:
        raise RuntimeError(f"No valid symbol CSVs loaded from {d_dir}")

    ref_df = next(iter(dfs_by_symbol.values()))
    approved, blocked = load_watchlist_indicators(cfg, ref_df=ref_df, base_dir=base_dir or ROOT)
    scan_by_symbol, triggers = scan_watchlist(dfs_by_symbol, approved)

    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    entries, new_entries, dirty_new = update_journal(
        journal_path, scan_by_symbol, allow_short=cm.allow_short, now_iso=now_iso
    )
    entries, newly_graded, dirty_grade = grade_journal(
        entries, dfs_by_symbol, horizons=horizons, cost_model=cm, now_iso=now_iso
    )
    if dirty_new or dirty_grade:
        _write_journal_atomic(journal_path, entries)

    scorecard = build_scorecard(entries, horizons)
    snapshot: dict[str, Any] = {
        "as_of_utc": now_iso,
        "symbols": list(dfs_by_symbol.keys()),
        "approved_indicators": [ind.tag for ind in approved],
        "blocked_indicators": blocked,
        "warnings": warnings,
        "scan_by_symbol": scan_by_symbol,
        "triggers": triggers,
        "new_journal_entries_count": len(new_entries),
        "new_journal_entries": new_entries,
        "newly_graded": newly_graded,
        "scorecard": scorecard,
    }
    snap_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    md_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text(render_alerts_markdown(snapshot), encoding="utf-8")
    return snapshot
