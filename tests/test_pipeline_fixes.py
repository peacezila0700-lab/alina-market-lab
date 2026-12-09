"""Regression tests for ALINA pipeline fixes (Py3.11 syntax, zero-churn merge, RegSHO agg, Risk Radar)."""
from __future__ import annotations

import importlib.util
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]


def _load_script(name: str):
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"test_mod_{name}", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_python_syntax_all_fixed_and_harness_files() -> None:
    targets = [
        ROOT / "scripts" / "build_levels.py",
        ROOT / "scripts" / "collect_daily.py",
        ROOT / "scripts" / "event_pack.py",
        ROOT / "scripts" / "fetch_daily_incremental.py",
        ROOT / "scripts" / "fetch_macro_rates_and_events.py",
        ROOT / "scripts" / "build_event_db.py",
        ROOT / "scripts" / "risk_radar.py",
        ROOT / "scripts" / "verify_indicator.py",
        ROOT / "scripts" / "indicator_alerts.py",
        ROOT / "scripts" / "benchmark_indicators.py",
        ROOT / "scripts" / "backup_gdrive.py",
    ] + sorted((ROOT / "alina_indicator_harness").glob("*.py"))
    for p in targets:
        compile(p.read_text(encoding="utf-8"), str(p), "exec")


def test_backup_gdrive_dry_run_exits_cleanly() -> None:
    bg = _load_script("backup_gdrive")
    assert bg.main(["--dry-run"]) == 0


def test_collect_daily_stable_merge_is_idempotent_and_preserves_order() -> None:
    cd = _load_script("collect_daily")
    old = pd.DataFrame({
        "date": ["2026-11-18", "2026-11-19", "2026-11-20"],
        "val": [10.0, 20.0, 30.0],
        "collected": ["t0", "t0", "t0"],
        "_collected_utc": ["t0", "t0", "t0"],
    })
    # Identical payload re-run with new timestamp -> unchanged timestamps kept
    new_same = cd._roundtrip(pd.DataFrame({
        "date": ["2026-11-18", "2026-11-19", "2026-11-20"],
        "val": [10.0, 20.0, 30.0],
        "collected": ["t1", "t1", "t1"],
        "_collected_utc": ["t1", "t1", "t1"],
    }))
    m_replace = cd._stable_merge(old, new_same, ["date"], replace=True)
    assert m_replace.equals(old)
    m_append = cd._stable_merge(old, new_same, ["date"], replace=False)
    assert m_append.equals(old)

    # Revised middle row + new tail row -> unchanged keeps t0, revised & new get t1, order preserved
    new_upd = cd._roundtrip(pd.DataFrame({
        "date": ["2026-11-19", "2026-11-20", "2026-11-21"],
        "val": [21.5, 30.0, 40.0],
        "collected": ["t1", "t1", "t1"],
        "_collected_utc": ["t1", "t1", "t1"],
    }))
    m_upd = cd._stable_merge(old, new_upd, ["date"], replace=False)
    assert m_upd["date"].tolist() == ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"]
    assert m_upd["_collected_utc"].tolist() == ["t0", "t1", "t0", "t1"]
    assert m_upd["collected"].tolist() == ["t0", "t1", "t0", "t1"]


def test_regsho_aggregate_exact_calculation() -> None:
    inc = _load_script("fetch_daily_incremental")
    payload = (
        "Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n"
        "20261208|AAA|100|0|200|B,Q,N\n"
        "20261208|BBB|300|5|400|B,Q,N\n"
        "20261208|CCC|100|0|400|B,Q,N\n"
        "20261208||\n"
    ).encode("utf-8")
    agg = inc.regsho_aggregate(payload)
    assert agg is not None
    assert agg["n_symbols"] == 3
    assert agg["mkt_short_vol"] == 500.0
    assert agg["mkt_total_vol"] == 1000.0
    assert agg["mkt_short_ratio"] == 0.5
    # ratios: 0.50, 0.75, 0.25 -> median = 0.50
    assert agg["med_sym_short_ratio"] == 0.5


def test_risk_radar_ignores_fomc_strategy_for_rate_alert(monkeypatch, tmp_path: Path) -> None:
    rr = _load_script("risk_radar")

    class _FakeDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2027, 10, 24, 12, 0, tzinfo=tz or timezone.utc)

    monkeypatch.setattr(rr, "datetime", _FakeDateTime)
    monkeypatch.setattr(rr, "OUT_DIR", tmp_path)
    monkeypatch.setattr(rr, "OUT_JSON", tmp_path / "latest.json")
    monkeypatch.setattr(rr, "OUT_HIST", tmp_path / "history.jsonl")
    monkeypatch.setattr(rr, "OUT_MD", tmp_path / "RISK_RADAR_SPEC_AND_LATEST.md")
    monkeypatch.setattr(rr, "compute_calibrated_risk_meta", lambda: {})
    monkeypatch.setattr(rr, "compute_fx_execution_guard", lambda: {})
    monkeypatch.setattr(rr, "compute_crypto_trend_overlay", lambda: {})

    # 2027-10-27 is FOMC_STRATEGY in central_bank_2027_official.csv (no policy decision)
    payload = rr.build_risk_radar()
    cal = payload["panels"]["calendar_7d"]
    events = [e["event"] for e in cal["metrics"]["events"]]
    assert "FOMC_STRATEGY" in events
    assert cal["risk_classification"] == "MODERATE"
    assert not any(a["panel"] == "calendar_7d" for a in payload["active_alerts"])
