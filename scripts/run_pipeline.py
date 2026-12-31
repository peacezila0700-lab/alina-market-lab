#!/usr/bin/env python3
"""ALINA Resilient Pipeline Orchestrator (Critical vs Optional, Per-Script Sub-Timeouts).

Replaces shell `|| echo "WARN"` chains so:
- CRITICAL scripts fail loudly (non-zero exit code -> triggers Telegram failure alert).
- OPTIONAL scripts record structured warnings in `data/collect/last_errors.json` without
  blocking deployment of healthy core outputs.
- Every step has an isolated sub-timeout (default 120s) so one hanging external API cannot
  kill the entire GitHub Actions job.
- Emits `data/collect/system_health.json` with per-module GREEN/YELLOW/RED heartbeats.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, safe_read_json  # noqa: E402

ERRORS_PATH = ROOT / "data" / "collect" / "last_errors.json"
HEALTH_PATH = ROOT / "data" / "collect" / "system_health.json"
MAX_ERROR_LOG = 25


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _is_weekend_utc() -> bool:
    return datetime.now(timezone.utc).weekday() >= 5  # Sat=5, Sun=6


def _is_six_hour_slot() -> bool:
    return (datetime.now(timezone.utc).hour % 6) == 0


def _append_error(mode: str, step_name: str, cmd: list[str], rc: int, stderr_tail: str, critical: bool) -> None:
    existing = safe_read_json(ERRORS_PATH)
    items: list[dict[str, Any]] = existing.get("errors", []) if isinstance(existing, dict) else []
    items.append({
        "ts_utc": _now_iso(),
        "mode": mode,
        "step": step_name,
        "critical": critical,
        "returncode": rc,
        "cmd": " ".join(cmd),
        "error_tail": stderr_tail[-500:].strip(),
    })
    items = items[-MAX_ERROR_LOG:]
    atomic_write_json(ERRORS_PATH, {"updated_utc": _now_iso(), "count": len(items), "errors": items}, indent=2)


def _run_step(
    *,
    mode: str,
    name: str,
    script: str,
    args: list[str] | None = None,
    critical: bool = False,
    timeout_sec: int = 120,
    only_if_exists: bool = True,
) -> dict[str, Any]:
    script_path = ROOT / script
    if only_if_exists and not script_path.is_file():
        return {
            "name": name,
            "script": script,
            "status": "SKIPPED_MISSING",
            "critical": critical,
            "duration_sec": 0.0,
            "ts_utc": _now_iso(),
        }

    cmd = [sys.executable, str(script_path), *(args or [])]
    t0 = time.monotonic()
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            env=os.environ.copy(),
        )
        dur = round(time.monotonic() - t0, 2)
        if proc.stdout:
            print(f"[{name}] {proc.stdout.strip()[:600]}")
        if proc.returncode == 0:
            return {
                "name": name,
                "script": script,
                "status": "OK",
                "critical": critical,
                "duration_sec": dur,
                "ts_utc": _now_iso(),
            }
        err_msg = (proc.stderr or proc.stdout or f"exit code {proc.returncode}").strip()
        print(f"[{name}] FAILED (rc={proc.returncode}, {dur}s): {err_msg[-400:]}", file=sys.stderr)
        _append_error(mode, name, cmd, proc.returncode, err_msg, critical)
        return {
            "name": name,
            "script": script,
            "status": "FAIL" if critical else "WARN",
            "critical": critical,
            "returncode": proc.returncode,
            "duration_sec": dur,
            "error": err_msg[-240:],
            "ts_utc": _now_iso(),
        }
    except subprocess.TimeoutExpired:
        dur = round(time.monotonic() - t0, 2)
        msg = f"Timed out after {timeout_sec}s"
        print(f"[{name}] TIMEOUT ({timeout_sec}s)", file=sys.stderr)
        _append_error(mode, name, cmd, 124, msg, critical)
        return {
            "name": name,
            "script": script,
            "status": "FAIL" if critical else "WARN",
            "critical": critical,
            "returncode": 124,
            "duration_sec": dur,
            "error": msg,
            "ts_utc": _now_iso(),
        }


def _build_steps(mode: str, force_send: bool = False) -> list[dict[str, Any]]:
    if mode == "hourly":
        pulse_args = [] if force_send else ["--if-new-bar"]
        steps: list[dict[str, Any]] = [
            {"name": "hourly_pulse", "script": "scripts/hourly_pulse.py", "args": pulse_args, "critical": False, "timeout_sec": 90},
            {"name": "fetch_famous_stocks", "script": "scripts/fetch_famous_stocks.py", "critical": False, "timeout_sec": 75},
            {"name": "live_bot_league", "script": "scripts/live_bot_league.py", "critical": True, "timeout_sec": 120},
            {"name": "simulate_indicator_trades", "script": "scripts/simulate_indicator_trades.py", "critical": False, "timeout_sec": 90},
            {"name": "pro_derivatives_macro", "script": "scripts/pro_derivatives_macro.py", "critical": False, "timeout_sec": 90},
            {"name": "core_strategy_engine", "script": "scripts/core_strategy_engine.py", "critical": False, "timeout_sec": 90},
            {"name": "news_catalyst_tracker", "script": "scripts/news_catalyst_tracker.py", "critical": False, "timeout_sec": 90},
            {"name": "market_attribution", "script": "scripts/market_attribution.py", "critical": False, "timeout_sec": 90},
            {"name": "investment_hub_updater", "script": "scripts/investment_hub_updater.py", "critical": False, "timeout_sec": 90},
        ]
        # Avoid burning hourly budget on heavy D1-only models every 30 min; run every 6h or if missing
        if not (ROOT / "data" / "universe" / "BTC.csv").is_file() and not _is_weekend_utc():
            steps.append({"name": "fetch_universe", "script": "scripts/fetch_universe.py", "critical": False, "timeout_sec": 90})
        if _is_six_hour_slot() or not (ROOT / "data" / "pro" / "quant_alpha_v5.json").is_file():
            steps.append({"name": "pro_quant_alpha", "script": "scripts/pro_quant_alpha.py", "critical": False, "timeout_sec": 110})
        if _is_six_hour_slot() or not (ROOT / "data" / "pro" / "screener_structure.json").is_file():
            steps.append({"name": "pro_screener_and_alerts", "script": "scripts/pro_screener_and_alerts.py", "critical": False, "timeout_sec": 90})
        steps.extend([
            {"name": "daily_history_archive", "script": "scripts/daily_history_archive.py", "critical": False, "timeout_sec": 60},
            {"name": "export_api_v1", "script": "scripts/export_api_v1.py", "critical": True, "timeout_sec": 60},
            {"name": "institutional_quant_engine", "script": "scripts/institutional_quant_engine.py", "critical": False, "timeout_sec": 90},
        ])
        return steps

    if mode == "daily":
        return [
            {"name": "fetch_universe", "script": "scripts/fetch_universe.py", "critical": False, "timeout_sec": 120},
            {"name": "fetch_famous_stocks", "script": "scripts/fetch_famous_stocks.py", "critical": False, "timeout_sec": 90},
            {"name": "collect_daily", "script": "scripts/collect_daily.py", "critical": False, "timeout_sec": 120},
            {"name": "fetch_macro_rates_and_events", "script": "scripts/fetch_macro_rates_and_events.py", "critical": False, "timeout_sec": 90},
            {"name": "fetch_daily_incremental", "script": "scripts/fetch_daily_incremental.py", "critical": False, "timeout_sec": 90},
            {"name": "risk_radar", "script": "scripts/risk_radar.py", "critical": False, "timeout_sec": 90},
            {"name": "indicator_alerts", "script": "scripts/indicator_alerts.py", "critical": False, "timeout_sec": 120},
            {"name": "quant_intelligence", "script": "scripts/quant_intelligence.py", "critical": False, "timeout_sec": 120},
            {"name": "live_bot_league", "script": "scripts/live_bot_league.py", "critical": True, "timeout_sec": 150},
            {"name": "simulate_indicator_trades", "script": "scripts/simulate_indicator_trades.py", "critical": False, "timeout_sec": 90},
            {"name": "pro_derivatives_macro", "script": "scripts/pro_derivatives_macro.py", "critical": False, "timeout_sec": 110},
            {"name": "core_strategy_engine", "script": "scripts/core_strategy_engine.py", "critical": False, "timeout_sec": 90},
            {"name": "pro_quant_alpha", "script": "scripts/pro_quant_alpha.py", "critical": False, "timeout_sec": 150},
            {"name": "pro_screener_and_alerts", "script": "scripts/pro_screener_and_alerts.py", "critical": False, "timeout_sec": 110},
            {"name": "news_catalyst_tracker", "script": "scripts/news_catalyst_tracker.py", "critical": False, "timeout_sec": 90},
            {"name": "market_attribution", "script": "scripts/market_attribution.py", "critical": False, "timeout_sec": 90},
            {"name": "investment_hub_updater", "script": "scripts/investment_hub_updater.py", "critical": False, "timeout_sec": 90},
            {"name": "pipeline_health", "script": "scripts/pipeline_health.py", "critical": False, "timeout_sec": 60},
            {"name": "build_dashboard", "script": "scripts/build_dashboard.py", "critical": False, "timeout_sec": 60},
            {"name": "daily_history_archive", "script": "scripts/daily_history_archive.py", "critical": True, "timeout_sec": 90},
            {"name": "export_api_v1", "script": "scripts/export_api_v1.py", "critical": True, "timeout_sec": 60},
            {"name": "institutional_quant_engine", "script": "scripts/institutional_quant_engine.py", "critical": False, "timeout_sec": 90},
        ]

    if mode == "weekend":
        return [
            {"name": "fetch_universe", "script": "scripts/fetch_universe.py", "critical": False, "timeout_sec": 120},
            {"name": "indicator_alerts", "script": "scripts/indicator_alerts.py", "critical": False, "timeout_sec": 120},
            {"name": "live_bot_league", "script": "scripts/live_bot_league.py", "critical": True, "timeout_sec": 120},
            {"name": "simulate_indicator_trades", "script": "scripts/simulate_indicator_trades.py", "critical": False, "timeout_sec": 90},
            {"name": "pro_derivatives_macro", "script": "scripts/pro_derivatives_macro.py", "critical": False, "timeout_sec": 90},
            {"name": "core_strategy_engine", "script": "scripts/core_strategy_engine.py", "critical": False, "timeout_sec": 90},
            {"name": "market_attribution", "script": "scripts/market_attribution.py", "critical": False, "timeout_sec": 90},
            {"name": "investment_hub_updater", "script": "scripts/investment_hub_updater.py", "critical": False, "timeout_sec": 90},
            {"name": "pipeline_health", "script": "scripts/pipeline_health.py", "critical": False, "timeout_sec": 60},
            {"name": "build_dashboard", "script": "scripts/build_dashboard.py", "critical": False, "timeout_sec": 60},
            {"name": "daily_history_archive", "script": "scripts/daily_history_archive.py", "critical": False, "timeout_sec": 60},
            {"name": "export_api_v1", "script": "scripts/export_api_v1.py", "critical": True, "timeout_sec": 60},
            {"name": "institutional_quant_engine", "script": "scripts/institutional_quant_engine.py", "critical": False, "timeout_sec": 90},
        ]

    if mode == "weekly":
        return [
            {"name": "fetch_universe", "script": "scripts/fetch_universe.py", "critical": False, "timeout_sec": 120},
            {"name": "benchmark_indicators", "script": "scripts/benchmark_indicators.py", "critical": False, "timeout_sec": 180},
            {"name": "benchmark_famous_tv", "script": "scripts/benchmark_famous_tv.py", "critical": False, "timeout_sec": 120},
            {"name": "quant_intelligence", "script": "scripts/quant_intelligence.py", "critical": False, "timeout_sec": 120},
            {"name": "pro_quant_alpha", "script": "scripts/pro_quant_alpha.py", "critical": False, "timeout_sec": 150},
            {"name": "core_strategy_engine", "script": "scripts/core_strategy_engine.py", "critical": False, "timeout_sec": 90},
            {"name": "pipeline_health", "script": "scripts/pipeline_health.py", "critical": False, "timeout_sec": 60},
            {"name": "build_dashboard", "script": "scripts/build_dashboard.py", "critical": False, "timeout_sec": 60},
            {"name": "daily_history_archive", "script": "scripts/daily_history_archive.py", "critical": True, "timeout_sec": 90},
            {"name": "export_api_v1", "script": "scripts/export_api_v1.py", "critical": True, "timeout_sec": 60},
        ]

    raise ValueError(f"Unknown mode: {mode}")


def run_mode(mode: str, force_send: bool = False) -> int:
    started = _now_iso()
    t_all = time.monotonic()
    steps = _build_steps(mode, force_send=force_send)
    results: list[dict[str, Any]] = []
    critical_failures: list[str] = []
    warnings: list[str] = []

    for spec in steps:
        res = _run_step(mode=mode, **spec)
        results.append(res)
        if res["status"] == "FAIL":
            critical_failures.append(res["name"])
        elif res["status"] == "WARN":
            warnings.append(res["name"])

    overall_status = "RED" if critical_failures else ("YELLOW" if warnings else "GREEN")
    prev_health = safe_read_json(HEALTH_PATH)
    modules_map: dict[str, Any] = dict(prev_health.get("modules", {})) if isinstance(prev_health, dict) else {}
    for r in results:
        if r["status"] != "SKIPPED_MISSING":
            modules_map[r["name"]] = {
                "status": r["status"],
                "last_run_utc": r["ts_utc"],
                "duration_sec": r["duration_sec"],
                "critical": r["critical"],
                "error": r.get("error", ""),
            }

    health_doc = {
        "updated_utc": _now_iso(),
        "last_mode": mode,
        "started_utc": started,
        "total_duration_sec": round(time.monotonic() - t_all, 2),
        "overall_status": overall_status,
        "critical_failures": critical_failures,
        "warnings": warnings,
        "last_run_steps": results,
        "modules": modules_map,
    }
    atomic_write_json(HEALTH_PATH, health_doc, indent=2)
    print(f"[run_pipeline] mode={mode} status={overall_status} duration={health_doc['total_duration_sec']}s crit_fail={critical_failures} warn={warnings}")
    return 1 if critical_failures else 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Resilient Pipeline Orchestrator")
    ap.add_argument("--mode", choices=("hourly", "daily", "weekend", "weekly"), required=True)
    ap.add_argument("--force-send", action="store_true")
    args = ap.parse_args(argv)
    return run_mode(args.mode, force_send=args.force_send)


if __name__ == "__main__":
    raise SystemExit(main())
