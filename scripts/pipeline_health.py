#!/usr/bin/env python3
"""Pipeline health monitor & SLA freshness/integrity validator (Zero AI keys required)."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]


def _age_days(date_str: str | None, now: datetime) -> int | None:
    if not date_str:
        return None
    dt = pd.to_datetime(date_str, utc=True, errors="coerce")
    if pd.isna(dt):
        return None
    return int(max(0, (now - dt.to_pydatetime()).days))


def compute_health(root: Path = ROOT, write_json: bool = True) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    issues: list[str] = []
    warnings: list[str] = []
    checks: dict[str, Any] = {}

    # 1. Risk Radar
    rr_p = root / "data" / "risk_radar" / "latest.json"
    if rr_p.exists():
        rr = json.loads(rr_p.read_text(encoding="utf-8"))
        fresh = int(rr.get("fresh_panels", 0))
        tot = int(rr.get("total_panels", 0))
        age = _age_days(rr.get("run_date"), now)
        checks["risk_radar"] = {
            "fresh_panels": fresh,
            "total_panels": tot,
            "overall_risk": rr.get("overall_risk_classification", "?"),
            "run_date": rr.get("run_date"),
            "age_days": age,
        }
        if fresh < tot:
            warnings.append(f"Risk Radar fresh {fresh}/{tot}")
        if age is not None and age > 4:
            warnings.append(f"Risk Radar stale ({age}d)")
    else:
        issues.append("Missing data/risk_radar/latest.json")
        checks["risk_radar"] = {"status": "MISSING"}

    # 2. News feeds
    fs_p = root / "data" / "news" / "feed_status.json"
    if fs_p.exists():
        fs = json.loads(fs_p.read_text(encoding="utf-8"))
        feeds = fs.get("feeds") or {}
        ok_cnt = sum(1 for v in feeds.values() if str(v).startswith("OK"))
        checks["news_feeds"] = {"ok": ok_cnt, "total": len(feeds), "stamp": fs.get("stamp")}
        if ok_cnt < len(feeds):
            warnings.append(f"News RSS {ok_cnt}/{len(feeds)} OK")
    else:
        warnings.append("Missing feed_status.json")
        checks["news_feeds"] = {"status": "MISSING"}

    # 3. CFTC COT
    cot_p = root / "data" / "cot" / "cot_features.csv"
    if cot_p.exists():
        cot = pd.read_csv(cot_p, usecols=["instrument", "report_date", "available_from"])
        dups = int(cot.duplicated(["instrument", "report_date"]).sum())
        max_av = str(cot["available_from"].max())
        age = _age_days(max_av, now)
        checks["cftc_cot"] = {
            "latest_available_from": max_av,
            "latest_report_date": str(cot["report_date"].max()),
            "age_days": age,
            "duplicates": dups,
            "rows": int(len(cot)),
        }
        if dups > 0:
            issues.append(f"COT duplicates={dups}")
        if age is not None and age > 16:
            warnings.append(f"COT lagging ({age}d)")
    else:
        warnings.append("Missing cot_features.csv")

    # 4. EURGBP H1 Bid/Ask
    eg_p = root / "data" / "intraday" / "EURGBP_H1_bidask.csv.gz"
    if eg_p.exists():
        eg = pd.read_csv(eg_p, usecols=["ts_utc", "spread_close_pips"])
        crossed = int((pd.to_numeric(eg["spread_close_pips"], errors="coerce") < 0).sum())
        last_ts = str(eg["ts_utc"].max())
        age = _age_days(last_ts, now)
        checks["eurgbp_h1"] = {
            "latest_ts_utc": last_ts,
            "age_days": age,
            "crossed_spreads": crossed,
            "rows": int(len(eg)),
        }
        if crossed > 0:
            issues.append(f"EURGBP H1 crossed_spreads={crossed}")
        if age is not None and age > 6:
            warnings.append(f"EURGBP H1 stale ({age}d)")
    else:
        warnings.append("Missing EURGBP_H1_bidask.csv.gz")

    # 5. Indicator Watcher & Journal Integrity
    j_p = root / "data" / "indicator_alerts" / "journal.jsonl"
    s_p = root / "data" / "indicator_alerts" / "latest_snapshot.json"
    if j_p.exists() and s_p.exists():
        lines = [json.loads(x) for x in j_p.read_text(encoding="utf-8").splitlines() if x.strip()]
        ids = [x.get("entry_id") for x in lines]
        dup_ids = len(ids) - len(set(ids))
        snap = json.loads(s_p.read_text(encoding="utf-8"))
        sc = snap.get("scorecard") or {}
        age = _age_days(snap.get("as_of_utc"), now)
        checks["indicator_watcher"] = {
            "approved_indicators": len(snap.get("approved_indicators") or []),
            "blocked_indicators": len(snap.get("blocked_indicators") or []),
            "journal_entries": len(lines),
            "journal_duplicate_ids": int(dup_ids),
            "graded_1d": int(((sc.get("by_horizon") or {}).get("1d") or {}).get("n_graded", 0)),
            "as_of_utc": snap.get("as_of_utc"),
            "age_days": age,
        }
        if dup_ids > 0:
            issues.append(f"Journal duplicate entry_ids={dup_ids}")
        if snap.get("blocked_indicators"):
            warnings.append(f"{len(snap['blocked_indicators'])} indicator(s) blocked by G1/G2")
    else:
        warnings.append("Missing indicator_alerts journal or snapshot")

    # 6. Historical Leaderboard
    lb_p = root / "data" / "indicator_alerts" / "historical_leaderboard.json"
    if lb_p.exists():
        lb = json.loads(lb_p.read_text(encoding="utf-8"))
        checks["historical_leaderboard"] = {
            "generated_utc": lb.get("generated_utc"),
            "assets": len(lb.get("assets") or []),
            "indicators": int(lb.get("n_indicators", 0)),
            "n_eff": ((lb.get("correlation_audit") or {}).get("mean_n_eff")),
        }

    # 7. Last collector_log batch
    cl_p = root / "data" / "collect" / "collector_log.jsonl"
    if cl_p.exists():
        c_rows = [json.loads(x) for x in cl_p.read_text(encoding="utf-8").splitlines() if x.strip()]
        recent = c_rows[-27:]
        ok_r = sum(1 for x in recent if int(x.get("added_rows", -1)) >= 0)
        checks["collector_last_batch"] = {"ok": ok_r, "total": len(recent)}
        if ok_r < len(recent):
            warnings.append(f"Last collector batch {ok_r}/{len(recent)} ok")

    status = "DEGRADED" if issues else ("WARN" if warnings else "HEALTHY")
    payload: dict[str, Any] = {
        "generated_utc": now.isoformat(timespec="seconds"),
        "status": status,
        "issues": issues,
        "warnings": warnings,
        "checks": checks,
    }
    if write_json:
        out_p = root / "data" / "collect" / "pipeline_health.json"
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def format_telegram_health(health: dict[str, Any]) -> str:
    st = health.get("status", "UNKNOWN")
    icon = "✅" if st == "HEALTHY" else ("⚠️" if st == "WARN" else "🚨")
    ch = health.get("checks") or {}
    rr = ch.get("risk_radar") or {}
    nw = ch.get("news_feeds") or {}
    cot = ch.get("cftc_cot") or {}
    fx = ch.get("eurgbp_h1") or {}
    iw = ch.get("indicator_watcher") or {}
    lines = [
        f"{icon} ALINA Pipeline Health: {st} ({str(health.get('generated_utc', '?'))[:16]} UTC)",
        f"• Risk Radar: {rr.get('fresh_panels', '?')}/{rr.get('total_panels', '?')} FRESH | {rr.get('run_date', '?')}",
        f"• News RSS: {nw.get('ok', '?')}/{nw.get('total', '?')} OK",
        f"• CFTC COT: {cot.get('latest_available_from', '?')} ({cot.get('age_days', '?')}d | dups={cot.get('duplicates', '?')})",
        f"• EURGBP H1 Duka: {str(fx.get('latest_ts_utc', '?'))[:13]} ({fx.get('age_days', '?')}d | crossed={fx.get('crossed_spreads', '?')})",
        f"• Watcher & Journal: {iw.get('approved_indicators', '?')} ind | {iw.get('journal_entries', '?')} entries (1d graded={iw.get('graded_1d', 0)}, dups={iw.get('journal_duplicate_ids', '?')})",
    ]
    for msg in health.get("issues") or []:
        lines.append(f"🚨 ISSUE: {msg}")
    for msg in health.get("warnings") or []:
        lines.append(f"⚠️ WARN: {msg}")
    return "\n".join(lines)


def main() -> int:
    payload = compute_health(write_json=True)
    print(
        f"PIPELINE HEALTH {payload['status']}: issues={len(payload['issues'])} "
        f"warnings={len(payload['warnings'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
