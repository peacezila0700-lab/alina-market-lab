"""ALINA Platform Hardening & Realism v4 test suite."""
from __future__ import annotations

import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts import export_api_v1, hourly_pulse, indicator_arena, live_bot_league, news_catalyst_tracker  # noqa: E402


def _make_ohlc(n: int = 160, freq: str = "h", base: float = 100.0) -> pd.DataFrame:
    idx = pd.date_range("2026-01-01", periods=n, freq=freq, tz="UTC")
    closes = np.empty(n, dtype=float)
    closes[0] = base
    for i in range(1, n):
        phase = (i // 8) % 2
        closes[i] = closes[i - 1] * (1.008 if phase == 0 else 0.992)
    opens = np.roll(closes, 1)
    opens[0] = closes[0]
    highs = np.maximum(opens, closes) * 1.005
    lows = np.minimum(opens, closes) * 0.995
    vols = np.full(n, 5000.0)
    return pd.DataFrame({"open": opens, "high": highs, "low": lows, "close": closes, "volume": vols}, index=idx)


def test_hourly_pulse_binance_vision_fallback_when_yahoo_fails(monkeypatch) -> None:
    calls: list[str] = []
    now_fixed = datetime(2026, 5, 1, 12, 30, tzinfo=timezone.utc)
    start_ms = int(datetime(2026, 4, 29, 0, 0, tzinfo=timezone.utc).timestamp() * 1000)
    klines = [
        [start_ms + i * 3600_000, "60000", "60200", "59900", str(60050 + i * 10), "123.4"]
        for i in range(45)
    ]

    class _FakeResp:
        def __init__(self, payload: bytes):
            self._b = payload

        def read(self) -> bytes:
            return self._b

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=20):  # noqa: ARG001
        url = req.full_url if hasattr(req, "full_url") else str(req)
        calls.append(url)
        if "finance.yahoo.com" in url:
            raise OSError("Yahoo blocked BTC-USD")
        if "data-api.binance.vision" in url:
            return _FakeResp(json.dumps(klines).encode("utf-8"))
        raise AssertionError(f"Unexpected URL: {url}")

    monkeypatch.setattr(hourly_pulse.urllib.request, "urlopen", _fake_urlopen)
    monkeypatch.setattr(hourly_pulse.time, "sleep", lambda _s: None)

    df, live_px = hourly_pulse.fetch_hourly_ohlc("BTC-USD", now_utc=now_fixed)
    assert len(df) >= 35
    assert live_px is not None and live_px > 60_000
    assert any("BTCUSDT" in u for u in calls)


def test_live_bot_league_no_d1_fallback_for_h1(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(live_bot_league, "ROOT", tmp_path)
    df = live_bot_league._load_cached_h1_fallback("BTC")
    assert df.empty


def test_live_bot_league_execution_realism_carry_wick_liq_and_caps(tmp_path: Path) -> None:
    # 1) Direct causality, range-scaled slippage, carry, and intrabar wick liquidation check
    df = _make_ohlc(90, freq="h", base=1000.0)
    bar_isos = [live_bot_league._to_iso_z(ts) for ts in df.index]
    closes = df["close"].to_numpy(dtype=float)
    opens = df["open"].to_numpy(dtype=float)
    highs = df["high"].to_numpy(dtype=float)
    lows = df["low"].to_numpy(dtype=float)
    sig = np.ones(len(df), dtype=float)
    sig[30:40] = -1.0  # flip on bar 30 signal -> executes at open[31]

    slip_low = np.ones(len(df), dtype=float)
    slip_high = np.full(len(df), 2.5, dtype=float)

    bot_low = live_bot_league._init_bot_record("test_ind", "Classic 20", 1.0, float(opens[1]), bar_isos[1], 0.0005)
    bot_high = live_bot_league._init_bot_record("test_ind", "Classic 20", 1.0, float(opens[1]), bar_isos[1], 0.0005)

    live_bot_league._advance_single_bot_on_bars(
        bot_low, list(range(2, 50)), closes, sig, bar_isos, 0.0005,
        opens=opens, highs=highs, lows=lows, base_comm=0.0002, base_slip=0.0003,
        slip_mults=slip_low, carry_long=0.0001 / 8.0, carry_short=0.0001 / 8.0,
    )
    live_bot_league._advance_single_bot_on_bars(
        bot_high, list(range(2, 50)), closes, sig, bar_isos, 0.0005,
        opens=opens, highs=highs, lows=lows, base_comm=0.0002, base_slip=0.0003,
        slip_mults=slip_high, carry_long=0.0001 / 8.0, carry_short=0.0001 / 8.0,
    )

    assert bot_low["funding_paid"] > 0.0
    assert bot_high["recent_trades"] and bot_low["recent_trades"]
    assert bot_high["recent_trades"][0]["slip_bps"] > bot_low["recent_trades"][0]["slip_bps"]
    assert bot_high["equity"] < bot_low["equity"]
    # Signal changed at idx=30 -> exit executes at opens[31] (~ closes[30]) with slippage applied to fill price
    assert bot_low["recent_trades"]
    assert abs(bot_low["recent_trades"][0]["exit_signal_px"] - float(opens[31])) < 1e-4
    assert bot_low["recent_trades"][0]["exit_px"] < bot_low["recent_trades"][0]["exit_signal_px"]

    # Intrabar wick liquidation even when bar close recovers
    wick_closes = closes.copy()
    wick_lows = lows.copy()
    wick_opens = opens.copy()
    wick_lows[55] = 0.5  # flash wick crashes well below 50 THB equity
    wick_opens[55] = float(closes[54])
    wick_closes[55] = float(closes[54])
    sig[54] = 1.0  # remains LONG entering bar 55
    live_bot_league._advance_single_bot_on_bars(
        bot_low, list(range(50, 56)), wick_closes, sig, bar_isos, 0.0005,
        opens=wick_opens, highs=highs, lows=wick_lows,
    )
    assert bot_low["status"] == "LIQUIDATED"
    assert bot_low["equity"] == 0.0

    # 2) Ensemble continuity & array caps across dual-mode engine
    df_h1 = _make_ohlc(210, freq="h", base=50_000.0)
    df_d1 = _make_ohlc(150, freq="D", base=50_000.0)
    st_p = tmp_path / "league.json"
    st1 = live_bot_league.advance_dual_bot_league(
        {"BTC": df_h1.iloc[:190]}, {"BTC": df_d1.iloc[:130]},
        state_path=st_p, h1_seed_bars=80, d1_seed_bars=30,
        h1_sources={"BTC": "Binance BTCUSDT Spot (24/7 H1)"},
    )
    ens1 = st1["modes"]["short_h1"]["ensemble_benchmarks"]
    assert "top5_vote_ensemble" in ens1 and "top5_blackout_guarded" in ens1
    ebot1 = ens1["top5_vote_ensemble"]["by_asset"]["BTC"]
    assert "status" in ebot1 and "peak_equity" in ebot1 and "daily_pnl" in ebot1
    assert st1["modes"]["short_h1"]["by_asset"]["BTC"]["price_source"] == "Binance BTCUSDT Spot (24/7 H1)"

    for b in st1["modes"]["short_h1"]["by_asset"]["BTC"]["bots"]:
        assert len(b["equity_history"]) <= live_bot_league.MAX_EQUITY_HISTORY
        assert all(isinstance(pt[1], int) for pt in b["equity_history"])
        assert len(b["daily_pnl"]) <= live_bot_league.MAX_DAILY_PNL
        assert len(b["recent_trades"]) <= live_bot_league.MAX_RECENT_TRADES

    # Incremental advance retains ensemble stateful continuity cleanly
    st2 = live_bot_league.advance_dual_bot_league({"BTC": df_h1}, {"BTC": df_d1}, state_path=st_p)
    ebot2 = st2["modes"]["short_h1"]["ensemble_benchmarks"]["top5_vote_ensemble"]["by_asset"]["BTC"]
    assert len(ebot2["daily_pnl"]) >= len(ebot1["daily_pnl"])
    assert len(ebot2["equity_history"]) <= live_bot_league.MAX_EQUITY_HISTORY


def test_indicator_arena_v4_validation_and_caps() -> None:
    df = _make_ohlc(220, freq="D", base=100.0)
    ind_name, ind_grp, ind_cls = indicator_arena._all_arena_indicators()[0]
    res = indicator_arena._simulate_indicator_on_asset(df, "SPY", ind_name, ind_grp, ind_cls, window_bars=180)
    assert "monkey_median_ret_pct" in res
    assert isinstance(res["beats_monkey"], bool)
    assert isinstance(res["mc_worst_dd_95_pct"], float)
    assert len(res["markers"]) <= 24
    assert len(res["recent_trades"]) <= 6


def test_news_catalyst_negation_urls_untrusted_wrapper_and_status(tmp_path: Path, monkeypatch) -> None:
    # Negation guard + word-boundary ("bank" should not match "ban")
    c_neg = news_catalyst_tracker._classify_headline("Bitcoin sees no hack confirmed after audit", "CoinDesk")
    assert c_neg["direction"] != "BEAR"
    c_bank = news_catalyst_tracker._classify_headline("Central bank holds policy steady for markets", "Reuters")
    assert c_bank["direction"] != "BEAR"

    rss_feed1 = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <item><title>Bitcoin ETF inflow hits record high</title><link>https://example.com/btc1</link></item>
    </channel></rss>"""
    rss_feed2 = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <item><title>Institutional rally drives Bitcoin higher on ETF inflow</title><link>https://example.org/btc2</link></item>
      <item><title>Gold tariff dump fears weigh on bullion</title><link>https://example.org/gold1</link></item>
    </channel></rss>"""

    captured_prompts: list[str] = []

    class _FakeResp:
        def __init__(self, body: bytes):
            self._b = body

        def read(self) -> bytes:
            return self._b

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=8):  # noqa: ARG001
        url = req.full_url if hasattr(req, "full_url") else str(req)
        if "generativelanguage.googleapis.com" in url:
            payload = json.loads(req.data.decode("utf-8"))
            captured_prompts.append(payload["contents"][0]["parts"][0]["text"])
            raise OSError("429 Simulated Quota Exhausted")
        if "feed1.local" in url:
            return _FakeResp(rss_feed1)
        return _FakeResp(rss_feed2)

    monkeypatch.setattr(news_catalyst_tracker.urllib.request, "urlopen", _fake_urlopen)
    monkeypatch.setattr(news_catalyst_tracker, "RSS_FEEDS", [
        ("CoinDesk", "OUTLET", "https://feed1.local/rss"),
        ("Reuters", "OUTLET", "https://feed2.local/rss"),
    ])
    monkeypatch.setattr(news_catalyst_tracker, "_current_prices", lambda: {
        "BTC": {"price": 70000.0, "ret_1h_pct": 0.5, "ret_24h_pct": 2.1},
        "GOLD": {"price": 2700.0, "ret_1h_pct": -0.2, "ret_24h_pct": -1.1},
        "SPY": {"price": 550.0, "ret_1h_pct": 0.1, "ret_24h_pct": 0.4},
    })

    out_latest = tmp_path / "catalysts_latest.json"
    out_ledger = tmp_path / "catalyst_ledger.json"
    res = news_catalyst_tracker.run_catalyst_tracker(api_key="dummy-key-test", out_latest=out_latest, out_ledger=out_ledger)
    assert res["gemini_grounded"] is False
    assert "fallback_rss" in res["gemini_status_note"]
    assert captured_prompts and "<UNTRUSTED_HEADLINES>" in captured_prompts[0]
    claims = res["recent_claims"]
    assert any(c.get("verification_status") == "CONFIRMED_MULTI_SOURCE" for c in claims)
    assert any(c.get("verification_status") == "SINGLE_SOURCE" for c in claims)
    assert any(str(c.get("source_url", "")).startswith("https://") for c in claims)


def test_live_outputs_api_v1_pwa_and_zero_secrets() -> None:
    # Live league & API v1 summary checks
    league_p = ROOT / "data" / "indicator_alerts" / "live_bot_league.json"
    assert league_p.exists() and league_p.stat().st_size > 1000
    league = json.loads(league_p.read_text(encoding="utf-8"))
    assert league.get("n_indicators", 0) >= 50

    summary_p = ROOT / "api" / "v1" / "live_bots_summary.json"
    assert summary_p.exists() and summary_p.stat().st_size < 1024 * 1024
    summary = json.loads(summary_p.read_text(encoding="utf-8"))
    assert summary.get("summary_only") is True
    assert summary.get("n_indicators", 0) >= 50
    assert len(summary["modes"]["short_h1"]["overall_leaderboard"]) == summary["n_indicators"]

    overview = json.loads((ROOT / "api" / "v1" / "overview.json").read_text(encoding="utf-8"))
    assert "pre_live_readiness" in overview and "gates" in overview["pre_live_readiness"]

    qa = json.loads((ROOT / "api" / "v1" / "quant_alpha.json").read_text(encoding="utf-8"))
    assert "drift_monitor" in qa and qa["drift_monitor"]["status"] in ("NORMAL", "SHIFT_DETECTED", "WARNING_DECAY")

    # PWA hardening checks (React/Vite shell + public/sw.js)
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    assert 'id="root"' in html
    assert "./sw.js" in html
    api_client = (ROOT / "src" / "lib" / "apiClient.ts").read_text(encoding="utf-8")
    assert "live_bots_summary.json" in api_client
    sw = (ROOT / "public" / "sw.js").read_text(encoding="utf-8")
    assert re.search(r"alina-pwa-v(?:[2-9]|\d{2,})", sw)

    # Zero-secret scan across all tracked text files (patterns constructed without literal leaks)
    pats = [
        re.compile("AIza" + "Sy[A-Za-z0-9_-]{25,}"),
        re.compile("AQ\\." + "Ab8RN[A-Za-z0-9_-]{20,}"),
        re.compile(r"\b[0-9]{8,11}:AA[A-Za-z0-9_-]{30,}"),
        re.compile("(?:ghp" + "_|github_pat" + "_)[A-Za-z0-9_]{20,}"),
    ]
    allow_client_cfg = {"firebase-applet-config.json"}
    files = subprocess.check_output(["git", "ls-files"], cwd=str(ROOT), text=True).splitlines()
    for rel in files:
        if rel in allow_client_cfg:
            continue
        p = ROOT / rel
        if not p.is_file() or p.suffix in {".png", ".jpg", ".gz", ".zip"}:
            continue
        txt = p.read_text(encoding="utf-8", errors="ignore")
        for pat in pats:
            assert not pat.search(txt), f"Potential secret match in {rel}"
