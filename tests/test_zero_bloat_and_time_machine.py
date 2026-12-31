"""Tests for Zero-Bloat Release State Sync, GitHub Actions Pages staging, and Daily Time-Machine Archive."""
from __future__ import annotations

import io
import json
import sys
import tarfile
from pathlib import Path

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts import daily_history_archive, live_state_sync, stage_pages_site  # noqa: E402


def _write_csv(path: Path, dates: list[str], base: float) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = []
    px = base
    for i, d in enumerate(dates):
        o = px
        c = px * (1.01 if i % 2 == 0 else 0.992)
        h = max(o, c) * 1.004
        l = min(o, c) * 0.996
        rows.append({"date": d, "open": round(o, 2), "high": round(h, 2), "low": round(l, 2), "close": round(c, 2)})
        px = c
    pd.DataFrame(rows).to_csv(path, index=False)


def test_daily_history_archive_backfill_preservation_and_size(tmp_path: Path) -> None:
    dates = [f"2026-10-{d:02d}" for d in range(1, 21)] + [f"2026-11-{d:02d}" for d in range(1, 21)]
    _write_csv(tmp_path / "data" / "universe" / "BTC.csv", dates, 60000.0)
    _write_csv(tmp_path / "data" / "universe" / "SPY.csv", dates, 550.0)

    (tmp_path / "briefs").mkdir(parents=True, exist_ok=True)
    (tmp_path / "briefs" / "latest.json").write_text(json.dumps({"state": {"vix": 18.5, "vix_percentile_all_history": 45.0, "dix": 0.44, "gex_usd_bn": 2.1}}), encoding="utf-8")
    (tmp_path / "data" / "risk_radar").mkdir(parents=True, exist_ok=True)
    (tmp_path / "data" / "risk_radar" / "latest.json").write_text(json.dumps({"overall_risk_classification": "MODERATE"}), encoding="utf-8")
    (tmp_path / "data" / "indicator_alerts").mkdir(parents=True, exist_ok=True)
    (tmp_path / "data" / "indicator_alerts" / "hourly_snapshot.json").write_text(json.dumps({
        "symbols": {"BTC": {"close": 71234.5, "ret_24h_pct": -3.2, "bias": "BEAR"}}
    }), encoding="utf-8")
    (tmp_path / "data" / "indicator_alerts" / "intelligence_latest.json").write_text(json.dumps({
        "blackout": {"status": "CLEAR", "thai_note": "ไม่มีข่าวใหญ่"},
        "confidence_grades": {"BTC": {"direction": "BEAR", "grade": "B", "score": 68}},
        "news_digest_th": [{"tag_th": "คริปโต", "title": "Bitcoin tests support"}],
    }), encoding="utf-8")
    (tmp_path / "data" / "news").mkdir(parents=True, exist_ok=True)
    (tmp_path / "data" / "news" / "catalysts_latest.json").write_text(json.dumps({
        "market_pulse_th": "บิตคอยน์ย่อตัวจากแรงขาย ETF",
        "dip_or_wait": {"BTC": {"action": "WAIT", "dip_score": 55, "ret_24h_pct": -3.2, "why_moved_th": "แรงขาย ETF", "catalyst_type": "STRUCTURAL_MACRO", "rumor_check_th": "ยืนยันแล้ว"}},
        "recent_claims": [{"source_name": "CoinDesk", "source_type": "OUTLET", "asset": "BTC", "direction": "BEAR", "headline_th": "ETF outflow recorded", "source_url": "https://example.com/1", "verification_status": "CONFIRMED_MULTI_SOURCE"}],
    }), encoding="utf-8")
    (tmp_path / "data" / "news" / "catalyst_ledger.json").write_text(json.dumps({
        "entries": [{"logged_utc": "2026-10-15T10:00:00Z", "source_name": "Reuters", "source_type": "OUTLET", "asset": "SPY", "direction": "BULL", "headline_th": "Historic rally", "source_url": "https://example.com/r"}]
    }), encoding="utf-8")

    # Day 1: run for 2026-12-09 (triggers backfill + stores rich entry for 2026-12-09)
    idx1 = daily_history_archive.update_daily_history_archive(root=tmp_path, backfill_days=60, today_str="2026-12-09")
    assert idx1["total_days"] >= 40
    assert idx1["dates"][0] == "2026-12-09"
    assert idx1["dates"] == sorted(idx1["dates"], reverse=True)

    m_oct = json.loads((tmp_path / "data" / "history" / "2026-10.json").read_text(encoding="utf-8"))
    assert "2026-10-15" in m_oct["days"]
    assert m_oct["days"]["2026-10-15"]["why_moved"]["claims"][0]["source_name"] == "Reuters"

    m_dec_path = tmp_path / "data" / "history" / "2026-12.json"
    dec_bytes = m_dec_path.stat().st_size
    assert dec_bytes < 15 * 1024  # compact single-day JSON well below 15 KB

    # Day 2: advance to 2026-12-10 with different catalyst pulse -> 2026-12-09 must stay intact
    (tmp_path / "data" / "news" / "catalysts_latest.json").write_text(json.dumps({
        "market_pulse_th": "วันใหม่ตลาดรีบาวด์",
        "dip_or_wait": {},
        "recent_claims": [],
    }), encoding="utf-8")
    idx2 = daily_history_archive.update_daily_history_archive(root=tmp_path, backfill_days=60, today_str="2026-12-10")
    assert idx2["dates"][0] == "2026-12-10"
    m_dec = json.loads(m_dec_path.read_text(encoding="utf-8"))
    assert m_dec["days"]["2026-12-09"]["why_moved"]["market_pulse_th"] == "บิตคอยน์ย่อตัวจากแรงขาย ETF"
    assert m_dec["days"]["2026-12-10"]["why_moved"]["market_pulse_th"] == "วันใหม่ตลาดรีบาวด์"


def test_live_state_sync_roundtrip_and_tar_slip_protection(tmp_path: Path) -> None:
    src_root = tmp_path / "src"
    (src_root / "data" / "history").mkdir(parents=True)
    (src_root / "api" / "v1" / "history").mkdir(parents=True)
    (src_root / "scripts").mkdir(parents=True)

    (src_root / "data" / "history" / "index.json").write_text('{"dates":["2026-12-10"]}', encoding="utf-8")
    (src_root / "api" / "v1" / "overview.json").write_text('{"api_version":"1.0"}', encoding="utf-8")
    (src_root / "api" / "v1" / "history" / "2026-12.json").write_text('{"month":"2026-12"}', encoding="utf-8")
    # Disallowed code file should never be packed
    (src_root / "scripts" / "should_not_pack.py").write_text("print(1)", encoding="utf-8")

    tar_p = tmp_path / "alina_live_state.tar.gz"
    packed = live_state_sync.pack_live_state(src_root, tar_p)
    assert "data/history/index.json" in packed
    assert "api/v1/history/2026-12.json" in packed
    assert all("scripts/" not in p for p in packed)

    dst_root = tmp_path / "dst"
    dst_root.mkdir()
    extracted = live_state_sync.safe_extract_live_state(tar_p, dst_root)
    assert set(extracted) == set(packed)
    assert (dst_root / "data" / "history" / "index.json").exists()

    # Craft malicious archives testing Tar Slip / absolute / disallowed / symlink
    for bad_name, is_sym in (
        ("../escape.txt", False),
        ("/tmp/abs.txt", False),
        ("scripts/evil.py", False),
        ("data/history/link.json", True),
    ):
        bad_tar = tmp_path / "bad.tar.gz"
        with tarfile.open(bad_tar, "w:gz") as tf:
            ti = tarfile.TarInfo(bad_name)
            if is_sym:
                ti.type = tarfile.SYMTYPE
                ti.linkname = "/etc/passwd"
                tf.addfile(ti)
            else:
                payload = b"evil"
                ti.size = len(payload)
                tf.addfile(ti, io.BytesIO(payload))
        with pytest.raises(ValueError):
            live_state_sync.safe_extract_live_state(bad_tar, dst_root)
        assert not (tmp_path / "escape.txt").exists()


def test_stage_pages_site_excludes_heavy_corpora_and_keeps_web_assets(tmp_path: Path) -> None:
    fake_root = tmp_path / "repo"
    (fake_root / "api" / "v1" / "history").mkdir(parents=True)
    (fake_root / "data" / "history").mkdir(parents=True)
    (fake_root / "data" / "indicator_alerts").mkdir(parents=True)
    (fake_root / "data" / "ea_kb").mkdir(parents=True)
    (fake_root / "data" / "universe").mkdir(parents=True)

    (fake_root / "index.html").write_text("<html></html>", encoding="utf-8")
    (fake_root / "sw.js").write_text("// sw", encoding="utf-8")
    (fake_root / "api" / "v1" / "overview.json").write_text("{}", encoding="utf-8")
    (fake_root / "api" / "v1" / "history" / "index.json").write_text("{}", encoding="utf-8")
    (fake_root / "data" / "history" / "index.json").write_text("{}", encoding="utf-8")
    (fake_root / "data" / "indicator_alerts" / "live_bot_league.json").write_text("{}", encoding="utf-8")
    (fake_root / "data" / "ea_kb" / "huge.json").write_text("x" * 1024, encoding="utf-8")
    (fake_root / "data" / "universe" / "BTC.csv").write_text("date,close", encoding="utf-8")

    out_site = tmp_path / "_site"
    res = stage_pages_site.stage_site(root=fake_root, out_dir=out_site)
    assert res["files_copied"] >= 6
    assert (out_site / ".nojekyll").exists()
    assert (out_site / "index.html").exists()
    assert (out_site / "api" / "v1" / "history" / "index.json").exists()
    assert not (out_site / "data" / "ea_kb").exists()
    assert not (out_site / "data" / "universe").exists()
    assert "data/recaps/telegram_archive_index.json" in stage_pages_site.SINGLE_FILES

    # Check real repo staged size threshold (< 160 MB with 30 per-asset splits)
    real_site = tmp_path / "real_site"
    real_res = stage_pages_site.stage_site(root=ROOT, out_dir=real_site)
    assert real_res["total_mb"] < 160.0
    assert (real_site / "index.html").exists()

    # Verify dist/index.html takes precedence over raw root index.html when dist/ exists
    (fake_root / "dist").mkdir(parents=True, exist_ok=True)
    (fake_root / "dist" / "index.html").write_text("<html><script src='./assets/app.js'></script></html>", encoding="utf-8")
    dist_site = tmp_path / "_site_dist"
    stage_pages_site.stage_site(root=fake_root, out_dir=dist_site)
    assert "./assets/app.js" in (dist_site / "index.html").read_text(encoding="utf-8")


def test_workflows_zero_git_bloat_and_index_time_machine_wiring() -> None:
    import re
    wf_dir = ROOT / ".github" / "workflows"
    for name in (
        "hourly_pulse.yml",
        "daily_pipeline.yml",
        "crypto_weekend_watcher.yml",
        "weekly_benchmark.yml",
    ):
        txt = (wf_dir / name).read_text(encoding="utf-8")
        assert not re.search(r"^\s*(?:\|\s*)?git\s+(?:commit|push)\b", txt, re.M), f"{name} must not run git commit/push"
        assert "git commit -m" not in txt, f"{name} must not git commit to main"
        assert "live_state_sync.py pull" in txt, f"{name} missing live_state_sync.py pull"
        assert "live_state_sync.py push" in txt, f"{name} missing live_state_sync.py push"
        assert "npm run build" in txt, f"{name} missing npm run build"
        assert "actions/deploy-pages@v4" in txt, f"{name} missing deploy-pages@v4"

    deploy_wf = wf_dir / "deploy_pages.yml"
    assert deploy_wf.exists()
    deploy_txt = deploy_wf.read_text(encoding="utf-8")
    assert "actions/deploy-pages@v4" in deploy_txt
    assert "npm run build" in deploy_txt

    html = (ROOT / "index.html").read_text(encoding="utf-8")
    assert 'id="root"' in html
    assert (ROOT / "public" / "sw.js").exists()
    api_client = (ROOT / "src" / "lib" / "apiClient.ts").read_text(encoding="utf-8")
    assert "resolveStaticUrl" in api_client and "/api/v1/home_bootstrap.json" in api_client
