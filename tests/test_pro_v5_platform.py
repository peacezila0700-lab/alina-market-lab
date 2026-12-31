"""Tests for ALINA Pro v5 Platform (Pillars 1-5, API/Workflows, Telegram & PWA)."""
from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.indicators import BUILTIN_REAL  # noqa: E402
from scripts import (  # noqa: E402
    live_state_sync,
    news_catalyst_tracker,
    pro_derivatives_macro,
    pro_quant_alpha,
    pro_screener_and_alerts,
    stage_pages_site,
    telegram_bot,
)


def _seed_isolated_repo(base: Path) -> Path:
    """Create a self-contained test repo with copied arena/briefs + deterministic universe CSVs."""
    for rel in (
        "data/indicator_alerts/indicator_arena.json",
        "data/indicator_alerts/live_bot_league.json",
        "data/indicator_alerts/hourly_bars_cache.json",
        "briefs/latest.json",
    ):
        src = ROOT / rel
        if src.exists():
            dst = base / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)

    u_dir = base / "data" / "universe"
    u_dir.mkdir(parents=True, exist_ok=True)
    needed_syms = sorted(
        {s for syms in pro_screener_and_alerts.SECTORS.values() for s in syms}
        | {s for pair in pro_quant_alpha.PAIR_DEFS for s in pair}
        | set(pro_quant_alpha.CORE_ASSETS)
        | {"SPY"}
    )
    dates = pd.bdate_range("2025-11-01", periods=280)
    for idx, sym in enumerate(needed_syms):
        rng = np.random.default_rng(100 + idx)
        rets = rng.normal(0.0004, 0.015 if sym in ("BTC", "ETH") else 0.007, size=len(dates))
        c = (40000.0 if sym == "BTC" else 2500.0 if sym in ("ETH", "GOLD") else 100.0) * np.exp(np.cumsum(rets))
        o = np.concatenate([[c[0]], c[:-1]])
        h = np.maximum(o, c) * (1.0 + np.abs(rng.normal(0.004, 0.002, size=len(dates))))
        l = np.minimum(o, c) * (1.0 - np.abs(rng.normal(0.004, 0.002, size=len(dates))))
        df = pd.DataFrame({
            "date": dates.strftime("%Y-%m-%d"),
            "open": np.round(o, 4),
            "high": np.round(h, 4),
            "low": np.round(l, 4),
            "close": np.round(c, 4),
        })
        df.to_csv(u_dir / f"{sym}.csv", index=False)
    return base


def test_legacy_invariants_preserved() -> None:
    assert len(BUILTIN_REAL) == 20
    arena_path = ROOT / "data" / "indicator_alerts" / "indicator_arena.json"
    if arena_path.exists():
        arena = json.loads(arena_path.read_text(encoding="utf-8"))
        assert arena.get("n_indicators") == 50
    league_path = ROOT / "data" / "indicator_alerts" / "live_bot_league.json"
    if league_path.exists():
        league = json.loads(league_path.read_text(encoding="utf-8"))
        assert league.get("n_indicators") == 50


def test_pro_derivatives_macro_offline_and_thai_gold(tmp_path: Path) -> None:
    tg = pro_derivatives_macro.compute_thai_gold_965(2700.0, 34.0)
    assert tg is not None
    assert abs(tg["fair_thb_per_baht"] - round(2700.0 * 34.0 * (15.244 / 31.1035) * 0.965, 0)) < 1.0
    assert tg["conversion_factor"] == 0.47296

    out = tmp_path / "derivs.json"
    res = pro_derivatives_macro.run_derivatives_macro(root=ROOT, out_path=out, offline=True)
    assert out.exists() and out.stat().st_size < 150 * 1024
    assert res["offline"] is True
    assert "macro_liquidity" in res
    assert "thai_gold_965" in res


def test_pro_quant_alpha_v5_contracts_and_sums(tmp_path: Path) -> None:
    seeded = _seed_isolated_repo(tmp_path / "seeded")
    out = tmp_path / "quant_alpha_v5.json"
    res = pro_quant_alpha.run_pro_quant_alpha(root=seeded, out_path=out)
    assert out.exists() and out.stat().st_size < 120 * 1024

    dsr = res["dsr_pbo"]
    assert dsr["n_trials"] == 50
    assert 0.0 <= dsr["pbo_cscv"]["pbo_pct"] <= 100.0
    assert len(dsr["dsr_leaderboard"]) == 20

    reg = res["regimes_and_signals"]
    mh = reg["market_hmm"]
    assert abs((mh["BULL_CALM"] + mh["SIDEWAYS_CHOP"] + mh["HIGH_VOL_CRISIS"]) - 1.0) < 0.01
    for sym, hv in reg["hmm_by_asset"].items():
        assert abs((hv["BULL_CALM"] + hv["SIDEWAYS_CHOP"] + hv["HIGH_VOL_CRISIS"]) - 1.0) < 0.01, sym
    for sym, hr in reg["hurst_router"].items():
        assert 0.05 <= hr["hurst"] <= 0.95, sym
        assert hr["regime"] in ("TREND", "MEAN_REVERT", "RANDOM_NOISE")
    assert len(reg["pairs_cointegration"]) >= 5

    ps = res["portfolio_and_superbots"]
    hrp_sum = sum(ps["hrp_weights"].values())
    assert abs(hrp_sum - 1.0) < 0.005
    assert set(ps["superbots"].keys()) == {
        "HRP_VolTarget_Bot",
        "EquityMA20_KillSwitch_Bot",
        "PartialTP_Chandelier_TimeStop_Bot",
    }
    for name, sb in ps["superbots"].items():
        assert len(sb["equity_curve"]) >= 120, name

    hl = res["history_and_league"]
    div = hl["divisions"]
    assert len(div["PREMIER"]) == 15
    assert len(div["DIV2"]) == 20
    assert len(div["RELEGATION"]) == 15

    # Empty-directory resilience check (never crashes with ValueError: No objects to concatenate)
    empty_res = pro_quant_alpha.run_pro_quant_alpha(root=tmp_path / "empty_repo", out_path=tmp_path / "empty_q.json")
    assert empty_res["portfolio_and_superbots"]["hrp_weights"] == {}


def test_pro_screener_structure_and_news_helpers(tmp_path: Path) -> None:
    seeded = _seed_isolated_repo(tmp_path / "seeded_scr")
    out = tmp_path / "screener.json"
    res = pro_screener_and_alerts.run_pro_screener(root=seeded, out_path=out, post_webhook=False)
    assert out.exists() and out.stat().st_size < 80 * 1024
    assert (tmp_path / "screener.json.gz").exists()
    assert len(res["sector_rotation"]["sector_ranking"]) >= 6
    for sym, st in res["structure"].items():
        vp = st["vpvr"]
        assert vp["val"] <= vp["poc"] <= vp["vah"], sym

    # News novelty, CB tone, post-mortem helpers
    nov = news_catalyst_tracker._score_novelty([
        {"outlet": "Reuters", "title": "Fed signals rate pause amid cool inflation", "published": ""},
        {"outlet": "CNBC", "title": "Bitcoin ETF records record inflow surge", "published": ""},
    ])
    assert len(nov) == 2
    tone = news_catalyst_tracker._central_bank_tone([
        {"title": "Fed Chair Powell maintains hawkish stance and warn of tighten policy"}
    ])
    assert tone["tone"] == "HAWKISH"
    pm = news_catalyst_tracker._auto_post_mortem({"BTC": {"ret_24h_pct": 0.4}, "GOLD": {"ret_24h_pct": -1.1}}, {})
    assert len(pm) == 1 and pm[0]["asset"] == "GOLD"


def test_telegram_pro_commands_and_sync_staging(tmp_path: Path) -> None:
    cmds = {c["command"] for c in telegram_bot.BOT_COMMANDS}
    assert {"pro", "superbots", "flow", "structure"}.issubset(cmds)

    assert "ALINA Pro v5" in telegram_bot.handle_text("/pro", provider="none", root=ROOT)
    assert "Super-Bots" in telegram_bot.handle_text("/superbots", provider="none", root=ROOT)
    assert "Funding 8h" in telegram_bot.handle_text("/flow", provider="none", root=ROOT)
    assert "VPVR" in telegram_bot.handle_text("/structure BTC", provider="none", root=ROOT)

    assert "data/pro/" in live_state_sync.ALLOWLIST_PREFIXES
    assert "data/universe/" in live_state_sync.ALLOWLIST_PREFIXES
    assert "index.html" in stage_pages_site.SINGLE_FILES

    st = stage_pages_site.stage_site(root=ROOT, out_dir=tmp_path / "_site_check")
    assert (tmp_path / "_site_check" / "index.html").exists()
    assert (tmp_path / "_site_check" / "api" / "v1" / "overview.json").exists()
    assert st["total_mb"] < 160.0


def test_pwa_pro_v5_files_and_contracts() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    vite_cfg = (ROOT / "vite.config.ts").read_text(encoding="utf-8")
    api_client = (ROOT / "src" / "lib" / "apiClient.ts").read_text(encoding="utf-8")
    sw = (ROOT / "public" / "sw.js").read_text(encoding="utf-8")
    manifest = (ROOT / "public" / "manifest.json").read_text(encoding="utf-8")
    spec = (ROOT / "AI_STUDIO_API_SPEC.md").read_text(encoding="utf-8")

    assert 'id="root"' in html
    assert "./manifest.json" in html and "./sw.js" in html
    assert "base: './'" in vite_cfg
    assert "resolveStaticUrl" in api_client
    assert "fetchDerivativesMacro" in api_client and "fetchScreenerStructure" in api_client
    assert re.search(r"alina-pwa-v(?:[3-9]|\d{2,})", sw)
    assert "ALINA" in manifest
    assert "derivatives_macro.json" in spec and "pro_alpha.json" in spec and "screener_structure.json" in spec
