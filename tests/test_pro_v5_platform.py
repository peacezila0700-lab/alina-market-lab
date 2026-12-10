"""Tests for ALINA Pro v5 Platform (Pillars 1-5, API/Workflows, Telegram & PWA)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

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


def test_legacy_invariants_preserved() -> None:
    assert len(BUILTIN_REAL) == 20
    arena_path = ROOT / "data" / "indicator_alerts" / "indicator_arena.json"
    if arena_path.exists():
        arena = json.loads(arena_path.read_text(encoding="utf-8"))
        assert arena.get("n_indicators") == 50
    league_path = ROOT / "data" / "indicator_alerts" / "live_bot_league.json"
    if league_path.exists():
        assert league_path.stat().st_size < 900 * 1024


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
    out = tmp_path / "quant_alpha_v5.json"
    res = pro_quant_alpha.run_pro_quant_alpha(root=ROOT, out_path=out)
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


def test_pro_screener_structure_and_news_helpers(tmp_path: Path) -> None:
    out = tmp_path / "screener.json"
    res = pro_screener_and_alerts.run_pro_screener(root=ROOT, out_path=out, post_webhook=False)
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
    assert "pro_v5.js" in stage_pages_site.SINGLE_FILES

    st = stage_pages_site.stage_site(root=ROOT, out_dir=tmp_path / "_site_check")
    assert (tmp_path / "_site_check" / "pro_v5.js").exists()
    assert st["total_mb"] < 25.0


def test_pwa_pro_v5_files_and_contracts() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    js = (ROOT / "pro_v5.js").read_text(encoding="utf-8")
    sw = (ROOT / "sw.js").read_text(encoding="utf-8")
    spec = (ROOT / "AI_STUDIO_API_SPEC.md").read_text(encoding="utf-8")

    assert 'id="page-pro"' in html
    assert 'data-tab="pro"' in html
    assert './pro_v5.js' in html
    assert 'theme-light' in html and 'theme-cb' in html
    assert 'repeat(6, 1fr)' in html
    assert 'toggleProTheme' in js and 'toggleProCurrency' in js
    assert 'alina-pwa-v3' in sw and './pro_v5.js' in sw
    assert 'derivatives_macro.json' in spec and 'pro_alpha.json' in spec and 'screener_structure.json' in spec
