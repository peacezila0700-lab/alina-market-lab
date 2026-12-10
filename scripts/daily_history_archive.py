#!/usr/bin/env python3
"""ALINA Daily Time-Machine History Archive (`data/history/YYYY-MM.json`).

Stores one compact, permanent snapshot per day across monthly shards (`YYYY-MM.json`)
plus `data/history/index.json` so the mobile PWA and AI chat can inspect any past
date's price, chart context, drop/rally causes, news/VIP claims, and bot league results
without growing `.git` history.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json  # noqa: E402

UNIVERSE_ASSETS: tuple[str, ...] = ("BTC", "ETH", "GOLD", "SPY", "EURUSD")
ALL_TRACKED_ASSETS: tuple[str, ...] = ("BTC", "ETH", "GOLD", "SPY", "EURUSD", "USDTHB")


def _load_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def _round_px(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if not pd.notna(f) or f <= 0:
        return None
    if abs(f) >= 1000:
        return round(f, 2)
    if abs(f) >= 10:
        return round(f, 3)
    return round(f, 5)


def _compute_risk_summary(brief: dict[str, Any], rr: dict[str, Any], intel: dict[str, Any], overview: dict[str, Any]) -> dict[str, Any]:
    st = brief.get("state") or overview.get("macro_state") or {}
    score = 20.0
    vix_pct = st.get("vix_percentile_all_history")
    if isinstance(vix_pct, (int, float)):
        score += 0.25 * float(vix_pct)
    slope3m = st.get("vix_slope_3m")
    if isinstance(slope3m, (int, float)) and float(slope3m) > 1.0:
        score += 15.0
    orc = str(rr.get("overall_risk_classification") or overview.get("risk_classification") or "MODERATE").upper()
    if orc == "HIGH":
        score += 20.0
    elif orc == "ELEVATED":
        score += 10.0
    blk = intel.get("blackout") or overview.get("blackout") or {}
    blk_status = str(blk.get("status") or "CLEAR")
    if blk_status == "RED_BLACKOUT_24H":
        score += 10.0
    elif blk_status == "YELLOW_CAUTION_72H":
        score += 5.0
    score_int = max(0, min(100, int(round(score))))
    zone = "SAFE" if score_int < 35 else ("CAUTION" if score_int < 70 else "DANGER")
    fg = overview.get("fear_greed") or {}
    return {
        "risk_score": score_int,
        "risk_zone": f"{zone} ({orc})",
        "vix": round(float(st["vix"]), 2) if isinstance(st.get("vix"), (int, float)) else None,
        "dix": round(float(st["dix"]), 4) if isinstance(st.get("dix"), (int, float)) else None,
        "gex_usd_bn": round(float(st["gex_usd_bn"]), 2) if isinstance(st.get("gex_usd_bn"), (int, float)) else None,
        "fear_greed": fg.get("value") if isinstance(fg, dict) else None,
        "blackout_status": blk_status,
        "blackout_note_th": str(blk.get("thai_note") or "")[:180],
    }


def _compact_bot_row(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "indicator": r.get("indicator"),
        "group": r.get("group"),
        "avg_equity": round(float(r.get("avg_equity", 10_000.0)), 2),
        "cum_ret_pct": round(float(r.get("cum_ret_pct", 0.0)), 2),
        "today_ret_pct": round(float(r.get("today_ret_pct", 0.0)), 2),
        "ret_3d_pct": round(float(r.get("ret_3d_pct", 0.0)), 2),
        "momentum_tag_th": r.get("momentum_tag_th") or "",
    }


def _build_bots_snapshot(live_bots: dict[str, Any]) -> dict[str, Any]:
    modes = live_bots.get("modes") or {}
    out: dict[str, Any] = {}
    for mk in ("short_h1", "long_d1"):
        m = modes.get(mk) or {}
        lb = m.get("overall_leaderboard") or []
        if not lb:
            continue
        ens_raw = m.get("ensemble_benchmarks") or {}
        ens_compact: dict[str, Any] = {}
        for ek in ("top5_vote_ensemble", "top5_blackout_guarded"):
            ev = ens_raw.get(ek)
            if isinstance(ev, dict) and ev:
                ens_compact[ek] = {
                    "avg_equity": round(float(ev.get("avg_equity", 10_000.0)), 2),
                    "cum_ret_pct": round(float(ev.get("cum_ret_pct", 0.0)), 2),
                    "today_ret_pct": round(float(ev.get("today_ret_pct", 0.0)), 2),
                    "total_trades": int(ev.get("total_trades", 0)),
                }
        sq_root = m.get("bot_squads") or {}
        sq_list = sq_root.get("squads") or []
        squads_compact = [
            {
                "id": s.get("id"),
                "name_th": s.get("name_th"),
                "tier": s.get("tier"),
                "best_mode": s.get("best_mode"),
                "best_equity_100k": s.get("best_equity_100k"),
                "best_pnl_100k": s.get("best_pnl_100k"),
                "worst_dd_pct": (s.get(s.get("best_mode") or "vote") or {}).get("worst_dd_pct"),
            }
            for s in sq_list[:10]
            if isinstance(s, dict)
        ]
        mean_eq = round(sum(float(r.get("avg_equity", 10_000.0)) for r in lb) / len(lb), 2)
        mean_today = round(sum(float(r.get("today_ret_pct", 0.0)) for r in lb) / len(lb), 2)
        out[mk] = {
            "mean_equity": mean_eq,
            "mean_today_ret_pct": mean_today,
            "ensemble": ens_compact,
            "bot_squads": squads_compact,
            "benchmarks": sq_root.get("benchmarks") or {},
            "top5": [_compact_bot_row(r) for r in lb[:5]],
            "bottom3": [_compact_bot_row(r) for r in lb[-3:]],
        }
    return out


def _read_universe_ohlc(root: Path, backfill_days: int) -> dict[str, dict[str, dict[str, Any]]]:
    """Return {date_str: {sym: {open, high, low, close, ret_1d_pct}}} from universe CSVs."""
    by_date: dict[str, dict[str, dict[str, Any]]] = {}
    for sym in UNIVERSE_ASSETS:
        csv_p = root / "data" / "universe" / f"{sym}.csv"
        if not csv_p.exists():
            continue
        try:
            df = pd.read_csv(csv_p)
            if "date" not in df.columns or "close" not in df.columns or len(df) < 2:
                continue
            df = df.dropna(subset=["date", "close"]).copy()
            df["date_str"] = df["date"].astype(str).str.slice(0, 10)
            df = df.drop_duplicates(subset=["date_str"], keep="last").sort_values("date_str")
            df["ret_1d_pct"] = (pd.to_numeric(df["close"], errors="coerce").pct_change() * 100.0).fillna(0.0)
            tail_df = df.tail(max(2, int(backfill_days)))
            for _, row in tail_df.iterrows():
                d_str = str(row["date_str"])
                c_val = _round_px(row.get("close"))
                if c_val is None:
                    continue
                by_date.setdefault(d_str, {})[sym] = {
                    "open": _round_px(row.get("open")) or c_val,
                    "high": _round_px(row.get("high")) or c_val,
                    "low": _round_px(row.get("low")) or c_val,
                    "close": c_val,
                    "ret_1d_pct": round(float(row.get("ret_1d_pct") or 0.0), 2),
                }
        except Exception:  # noqa: BLE001
            continue
    return by_date


def _compact_claim(c: dict[str, Any]) -> dict[str, Any]:
    u = str(c.get("source_url") or "").strip()
    safe_u = u[:300] if (u.startswith("https://") or u.startswith("http://")) else ""
    return {
        "source_name": str(c.get("source_name") or "")[:60],
        "source_type": str(c.get("source_type") or "OUTLET"),
        "asset": str(c.get("asset") or ""),
        "direction": str(c.get("direction") or ""),
        "headline_th": str(c.get("headline_th") or "")[:160],
        "source_url": safe_u,
        "verification_status": str(c.get("verification_status") or "SINGLE_SOURCE"),
    }


def update_daily_history_archive(
    root: Path = ROOT,
    backfill_days: int = 60,
    today_str: str | None = None,
) -> dict[str, Any]:
    """Create or incrementally update `data/history/YYYY-MM.json` and `data/history/index.json`."""
    now_utc = datetime.now(timezone.utc)
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    today = today_str or now_utc.strftime("%Y-%m-%d")

    hist_dir = root / "data" / "history"
    hist_dir.mkdir(parents=True, exist_ok=True)

    # Load all existing monthly shards so past days are strictly preserved
    months_data: dict[str, dict[str, dict[str, Any]]] = {}
    existing_day_count = 0
    for mf in sorted(hist_dir.glob("????-??.json")):
        obj = _load_json(mf)
        days_map = obj.get("days")
        if isinstance(days_map, dict):
            ym = mf.stem
            months_data[ym] = {str(k): v for k, v in days_map.items() if isinstance(v, dict)}
            existing_day_count += len(months_data[ym])

    # Load daily OHLC context + ledgers for backfill and today enrichment
    universe_by_date = _read_universe_ohlc(root, backfill_days=backfill_days)
    cat_ledger = _load_json(root / "data" / "news" / "catalyst_ledger.json")
    claims_by_date: dict[str, list[dict[str, Any]]] = {}
    for cl in (cat_ledger.get("entries") or []):
        d_cl = str(cl.get("logged_utc") or "")[:10]
        if len(d_cl) == 10:
            claims_by_date.setdefault(d_cl, []).append(_compact_claim(cl))

    arena_ledger = _load_json(root / "data" / "indicator_alerts" / "arena_forward_ledger.json")
    arena_by_date: dict[str, dict[str, Any]] = {}
    for ad in (arena_ledger.get("days") or []):
        d_ad = str(ad.get("date_utc") or "")[:10]
        if len(d_ad) == 10:
            arena_by_date[d_ad] = ad

    # Non-destructive gap backfill for any missing dates in universe CSVs (never stops after 30 days!)
    for d_str, asset_map in sorted(universe_by_date.items()):
        if d_str == today:
            continue
        ym = d_str[:7]
        m_days = months_data.setdefault(ym, {})
        existing = m_days.get(d_str)
        if existing is None:
            entry: dict[str, Any] = {
                "date": d_str,
                "updated_utc": now_iso,
                "backfilled": True,
                "assets": asset_map,
            }
            if claims_by_date.get(d_str):
                entry["why_moved"] = {
                    "market_pulse_th": "ข้อมูลข่าวย้อนหลังจากคลังข่าว (Backfill)",
                    "dip_or_wait": {},
                    "claims": claims_by_date[d_str][-8:][::-1],
                    "headlines": [],
                }
            if arena_by_date.get(d_str):
                entry["arena_top5"] = arena_by_date[d_str].get("top5") or []
            m_days[d_str] = entry
        else:
            cur_assets = existing.setdefault("assets", {})
            for sym, a_val in asset_map.items():
                if sym not in cur_assets:
                    cur_assets[sym] = a_val
            if claims_by_date.get(d_str) and not ((existing.get("why_moved") or {}).get("claims")):
                wm = existing.setdefault("why_moved", {"market_pulse_th": "", "dip_or_wait": {}, "claims": [], "headlines": []})
                wm["claims"] = claims_by_date[d_str][-8:][::-1]

    # Build/update TODAY's rich snapshot
    brief = _load_json(root / "briefs" / "latest.json")
    rr = _load_json(root / "data" / "risk_radar" / "latest.json")
    hourly = _load_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    daily = _load_json(root / "data" / "indicator_alerts" / "latest_snapshot.json")
    intel = _load_json(root / "data" / "indicator_alerts" / "intelligence_latest.json")
    live_bots = _load_json(root / "data" / "indicator_alerts" / "live_bot_league.json")
    catalysts = _load_json(root / "data" / "news" / "catalysts_latest.json")
    overview = _load_json(root / "api" / "v1" / "overview.json")

    h_syms = hourly.get("symbols") or {}
    d_syms = daily.get("scan_by_symbol") or {}
    grades = intel.get("confidence_grades") or {}
    today_ohlc = universe_by_date.get(today) or {}
    # Find most recent universe bar per asset in case today is still mid-session or weekend
    latest_univ: dict[str, dict[str, Any]] = {}
    for d_u in sorted(universe_by_date.keys()):
        latest_univ.update(universe_by_date[d_u])

    today_assets: dict[str, Any] = {}
    for sym in ALL_TRACKED_ASSETS:
        hs = h_syms.get(sym) or {}
        ds = d_syms.get(sym) or {}
        gr = grades.get(sym) or {}
        has_today_d1 = sym in today_ohlc
        ohlc = today_ohlc.get(sym) or {}
        prev_u = latest_univ.get(sym) or {}
        close_px = _round_px(hs.get("close")) or _round_px(ds.get("close")) or _round_px(ohlc.get("close")) or _round_px(prev_u.get("close"))
        if close_px is None:
            continue
        if has_today_d1:
            open_px = _round_px(ohlc.get("open")) or close_px
            high_px = max(filter(None, [_round_px(ohlc.get("high")), open_px, close_px]))
            low_px = min(filter(None, [_round_px(ohlc.get("low")), open_px, close_px]))
        else:
            # Avoid contaminating yesterday's OHLC range with today's live price
            open_px = _round_px(prev_u.get("close")) or close_px
            high_px = max(open_px, close_px)
            low_px = min(open_px, close_px)
        ret_val = hs.get("ret_24h_pct")
        if not isinstance(ret_val, (int, float)):
            ret_val = ohlc.get("ret_1d_pct")
        if not isinstance(ret_val, (int, float)):
            ret_val = hs.get("ret_1h_pct") or 0.0
        rec: dict[str, Any] = {
            "open": open_px,
            "high": high_px,
            "low": low_px,
            "close": close_px,
            "intraday_live": not has_today_d1,
            "ret_1d_pct": round(float(ret_val), 2),
            "bias": gr.get("direction") or hs.get("bias") or ds.get("consensus_label") or "MIXED",
        }
        if gr.get("grade"):
            rec["grade"] = gr.get("grade")
        if isinstance(gr.get("score"), (int, float)):
            rec["score"] = gr.get("score")
        today_assets[sym] = rec

    dip_trim: dict[str, Any] = {}
    for sym, dv in (catalysts.get("dip_or_wait") or {}).items():
        if isinstance(dv, dict):
            dip_trim[sym] = {
                "action": dv.get("action"),
                "dip_score": dv.get("dip_score"),
                "ret_24h_pct": dv.get("ret_24h_pct"),
                "why_moved_th": str(dv.get("why_moved_th") or "")[:180],
                "catalyst_type": dv.get("catalyst_type"),
                "rumor_check_th": str(dv.get("rumor_check_th") or "")[:120],
            }

    today_claims = claims_by_date.get(today)
    if not today_claims:
        today_claims = [_compact_claim(c) for c in (catalysts.get("recent_claims") or [])[:8]]
    else:
        today_claims = today_claims[-8:][::-1]

    headlines = [
        {"tag_th": str(n.get("tag_th") or "ข่าว")[:24], "title": str(n.get("title") or "")[:140]}
        for n in (intel.get("news_digest_th") or [])[:5]
        if isinstance(n, dict) and n.get("title")
    ]

    today_entry: dict[str, Any] = {
        "date": today,
        "updated_utc": now_iso,
        "market_summary": _compute_risk_summary(brief, rr, intel, overview),
        "assets": today_assets,
        "why_moved": {
            "market_pulse_th": str(catalysts.get("market_pulse_th") or "")[:360],
            "dip_or_wait": dip_trim,
            "claims": today_claims,
            "headlines": headlines,
        },
        "bots_snapshot": _build_bots_snapshot(live_bots),
    }

    today_ym = today[:7]
    months_data.setdefault(today_ym, {})[today] = today_entry

    # Write all monthly files and build sorted index
    all_dates: list[str] = []
    for ym in sorted(months_data.keys()):
        sorted_days = dict(sorted(months_data[ym].items()))
        all_dates.extend(sorted_days.keys())
        month_payload = {
            "schema_version": "1.0",
            "month": ym,
            "updated_utc": now_iso,
            "days": sorted_days,
        }
        atomic_write_json(hist_dir / f"{ym}.json", month_payload, compact=True)

    dates_desc = sorted(set(all_dates), reverse=True)
    months_desc = sorted({d[:7] for d in dates_desc}, reverse=True)
    index_payload = {
        "schema_version": "1.1",
        "updated_utc": now_iso,
        "total_days": len(dates_desc),
        "months": months_desc,
        "dates": dates_desc,
    }
    atomic_write_json(hist_dir / "index.json", index_payload, compact=True)
    return index_payload


def main() -> int:
    res = update_daily_history_archive()
    print(f"Daily History Archive OK | total_days={res['total_days']} | months={res['months']} | latest={res['dates'][0] if res['dates'] else None}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
