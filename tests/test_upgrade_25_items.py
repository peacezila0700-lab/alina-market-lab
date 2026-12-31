"""CI-isolated unit & integration tests covering all 25 upgraded features (synthetic data & mocks only)."""
from __future__ import annotations

import importlib.util
import json
import sys
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.audits import audit_causality, audit_contract  # noqa: E402
from alina_indicator_harness.indicators import BUILTIN_REAL  # noqa: E402
from my_indicators.volume_smart_money import VOLUME_SMART_MONEY_CLASSES  # noqa: E402


def _load_script(name: str):
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"test_mod_{name}", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _make_synth_ohlcv(n: int = 320, seed: int = 123, with_volume: bool = True, freq: str = "B") -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2025-01-01", periods=n, freq=freq, tz=timezone.utc)
    rets = rng.normal(0.0005, 0.012, size=n)
    c = 100.0 * np.exp(np.cumsum(rets))
    o = np.concatenate([[100.0], c[:-1] * (1.0 + rng.normal(0.0, 0.002, size=n - 1))])
    h = np.maximum(o, c) * (1.0 + np.abs(rng.normal(0.004, 0.002, size=n)))
    l = np.minimum(o, c) * (1.0 - np.abs(rng.normal(0.004, 0.002, size=n)))
    data = {"open": o, "high": h, "low": l, "close": c}
    if with_volume:
        data["volume"] = rng.uniform(5e4, 2e5, size=n)
    return pd.DataFrame(data, index=idx)


def test_python311_syntax_and_builtin_invariant() -> None:
    assert len(BUILTIN_REAL) == 20
    for fp in (
        ROOT / "my_indicators" / "volume_smart_money.py",
        ROOT / "scripts" / "chart_renderer.py",
        ROOT / "scripts" / "quant_intelligence.py",
        ROOT / "scripts" / "hourly_pulse.py",
        ROOT / "scripts" / "telegram_bot.py",
        ROOT / "scripts" / "notify_telegram.py",
        ROOT / "scripts" / "telegram_recap_vault.py",
        ROOT / "scripts" / "build_dashboard.py",
    ):
        compile(fp.read_text(encoding="utf-8"), str(fp), "exec")


def test_volume_and_regime_indicators_pass_g1_g2_with_and_without_volume() -> None:
    df_vol = _make_synth_ohlcv(n=260, seed=7, with_volume=True)
    df_novol = _make_synth_ohlcv(n=260, seed=7, with_volume=False)
    assert len(VOLUME_SMART_MONEY_CLASSES) == 5

    for cls in VOLUME_SMART_MONEY_CLASSES:
        for label, df in (("with_vol", df_vol), ("no_vol", df_novol)):
            ind = cls()
            g1 = audit_contract(ind, df)
            assert g1["passed"] is True, f"{cls.name} ({label}) failed G1: {g1}"
            g2 = audit_causality(ind, df, n_probes=6, seed=21)
            assert g2["passed"] is True, f"{cls.name} ({label}) failed G2: {g2}"
            assert g2["truncation_mismatches"] == 0
            assert g2["future_scramble_mismatches"] == 0


def test_pillow_png_chart_renderers_produce_valid_pngs(tmp_path: Path) -> None:
    cr = _load_script("chart_renderer")
    df = _make_synth_ohlcv(n=60, seed=99, with_volume=True, freq="1h")
    lv = {"pdh": 108.0, "pdl": 94.0, "pivot": 101.0}

    p1 = cr.render_candlestick_png("BTC", df, tmp_path / "candle.png", levels=lv, flips=[])
    p2 = cr.render_risk_gauge_png(
        {"as_of": "2026-12-09", "state": {"vix": 22.5, "vix_percentile_all_history": 65.0, "vix_slope_3m": 1.05}},
        {"run_date": "2026-12-09", "overall_risk_classification": "HIGH", "fresh_panels": 5, "total_panels": 6, "active_alerts": [1]},
        {"blackout": {"status": "RED_BLACKOUT_24H", "headline_event": "FOMC"}},
        tmp_path / "gauge.png",
    )
    p3 = cr.render_leaderboard_png(
        {"leaderboard": [{"indicator": "ema_ribbon", "mean_oos_sharpe": 0.42, "best_asset": "BTC"}]},
        {"leaderboard": [{"indicator": "range_filter", "mean_oos_sharpe": 0.51, "best_asset": "ETH"}]},
        tmp_path / "lb.png",
    )
    p4 = cr.render_paper_equity_png(
        {"n_open_positions": 2, "n_pending_next_open": 0, "n_closed_trades": 4, "cum_closed_net_pct": 3.5},
        {"oos_equity_curve_10k": {"symbol": "SPY", "dates": ["2024-01", "2025-01"], "strategy_thb": [10000.0, 11450.0], "bh_thb": [10000.0, 10800.0]}},
        tmp_path / "eq.png",
    )

    for p in (p1, p2, p3, p4):
        raw = p.read_bytes()
        assert raw.startswith(b"\x89PNG\r\n\x1a\n")
        assert len(raw) > 2048


def test_quant_intelligence_features_isolated(tmp_path: Path) -> None:
    qi = _load_script("quant_intelligence")

    # 1. Event Blackout Guard (RED <=24h, YELLOW <=72h, CLEAR >7d)
    (tmp_path / "data" / "events").mkdir(parents=True)
    (tmp_path / "data" / "news").mkdir(parents=True)
    (tmp_path / "data" / "indicator_alerts").mkdir(parents=True)
    (tmp_path / "data" / "levels").mkdir(parents=True)
    (tmp_path / "briefs").mkdir(parents=True)

    (tmp_path / "data" / "events" / "fomc_dates.csv").write_text("iso_date,source\n2026-12-09,test\n", encoding="utf-8")
    (tmp_path / "data" / "events" / "event_calendar_full.csv").write_text(
        "date,event,detail,date_confidence,known_in_advance,n_high_impact\n2026-12-12,CPI,us cpi,HIGH,true,1\n",
        encoding="utf-8",
    )
    b_red = qi.check_event_blackout(root=tmp_path, now_utc=datetime(2026, 12, 9, 10, 0, tzinfo=timezone.utc))
    assert b_red["status"] == "RED_BLACKOUT_24H"
    b_yel = qi.check_event_blackout(root=tmp_path, now_utc=datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc))
    assert b_yel["status"] == "YELLOW_CAUTION_72H"
    b_clr = qi.check_event_blackout(root=tmp_path, now_utc=datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc))
    assert b_clr["status"] == "CLEAR"

    # 2. Thai News Digest
    (tmp_path / "data" / "news" / "headlines.csv").write_text(
        "source,published,title,summary\nDesk,2026-12-09,Fed holds rate steady while Bitcoin surges,\n",
        encoding="utf-8",
    )
    digest = qi.build_thai_news_digest(root=tmp_path, max_items=3)
    assert len(digest) == 1
    assert "ดอกเบี้ย" in digest[0]["tag_th"]

    # 3. Auto-Demote Weights from negative journal outcomes
    j_rows = [
        {"indicator": "bad_ind", "evaluations": {"1d": {"hit": False, "net_ret_pct": -1.2}}}
        for _ in range(6)
    ] + [
        {"indicator": "good_ind", "evaluations": {"1d": {"hit": True, "net_ret_pct": 1.1}}}
        for _ in range(6)
    ]
    (tmp_path / "data" / "indicator_alerts" / "journal.jsonl").write_text(
        "\n".join(json.dumps(r) for r in j_rows) + "\n", encoding="utf-8"
    )
    dem = qi.compute_auto_demote_weights(root=tmp_path)
    assert "bad_ind" in dem["demoted_indicators"]
    assert dem["weights"]["bad_ind"]["weight"] == 0.25
    assert dem["weights"]["good_ind"]["weight"] == 1.0

    # 4. Safe Position Sizing calculator (1% risk rule + 2xATR stop)
    (tmp_path / "data" / "levels" / "levels_latest.csv").write_text(
        "instrument,as_of,close,atr14\nBTC,2026-12-09,100000,2000\n", encoding="utf-8"
    )
    sz = qi.compute_position_size("BTC", budget_thb=10000.0, risk_pct=1.0, atr_mult=2.0, root=tmp_path)
    assert sz["max_risk_thb"] if "max_risk_thb" in sz else sz["max_loss_thb"] == 100.0
    assert sz["stop_distance_pct"] == 4.0
    assert sz["recommended_position_thb"] == 2500.0
    assert sz["stop_long"] == 96000.0

    # 5. Synthetic daily universe for Correlation, Stress-Test & 2xATR Stop comparison
    uni = tmp_path / "uni"
    uni.mkdir()
    rng = np.random.default_rng(77)
    idx = pd.date_range("2020-01-01", periods=950, freq="B", tz="UTC")
    base_ret = rng.normal(0.0005, 0.012, size=len(idx))
    for sym, mult, drift in (("SPY", 1.0, 0.0), ("BTC", 0.95, 0.001), ("ETH", 0.95, 0.001), ("GOLD", -0.2, 0.0), ("EURUSD", 0.1, 0.0)):
        c = 100.0 * np.exp(np.cumsum(base_ret * mult + drift + rng.normal(0, 0.002, size=len(idx))))
        o = np.concatenate([[100.0], c[:-1]])
        h = np.maximum(o, c) * 1.01
        l = np.minimum(o, c) * 0.99
        pd.DataFrame({"date": idx.strftime("%Y-%m-%d"), "open": o, "high": h, "low": l, "close": c, "volume": 1e5}).to_csv(
            uni / f"{sym}.csv", index=False
        )

    corr = qi.compute_cross_asset_correlation(root=tmp_path, window=60, data_dir=uni)
    assert any({p["a"], p["b"]} == {"BTC", "ETH"} and p["corr"] > 0.75 for p in corr["crowded_pairs"])
    stops = qi.simulate_paper_stop_comparison(root=tmp_path, data_dir=uni, atr_mult=2.0)
    assert len(stops["assets"]) == 5
    stress = qi.run_crash_stress_test(root=tmp_path, data_dir=uni)
    assert len(stress["oos_equity_curve_10k"]["strategy_thb"]) >= 10


def test_hourly_sanity_guard_anomalies_alerts_and_h1_journal(tmp_path: Path) -> None:
    hp = _load_script("hourly_pulse")
    now1 = datetime(2026, 12, 9, 10, 15, tzinfo=timezone.utc)

    # Seed a synthetic DF with 1 spike-and-revert glitch bar AND legitimate step gap
    df = _make_synth_ohlcv(n=220, seed=44, freq="1h")
    df.index = pd.date_range(end=datetime(2026, 12, 9, 9, 0, tzinfo=timezone.utc), periods=220, freq="1h", tz=timezone.utc)
    # Inject extreme +60% glitch spike at index -20 that immediately reverts at -19
    df_glitch = df.copy()
    df_glitch.iloc[-20, df_glitch.columns.get_loc("close")] *= 1.65
    df_glitch.iloc[-20, df_glitch.columns.get_loc("high")] = df_glitch.iloc[-20]["close"] * 1.01

    cleaned, warns = hp.sanitize_h1_bars(df_glitch, sym="NVDA")
    assert len(cleaned) == len(df_glitch) - 1
    assert any("quarantined 1 outlier H1 glitch" in w for w in warns)

    # Seed active price alert that should trigger cleanly
    (tmp_path / "data" / "collect").mkdir(parents=True)
    cur_close = float(df["close"].iloc[-1])
    (tmp_path / "data" / "collect" / "price_alerts.json").write_text(
        json.dumps({
            "alerts": [
                {"id": "A1", "symbol": "BTC", "direction": "below", "target_price": cur_close + 50.0, "triggered_utc": None}
            ]
        }),
        encoding="utf-8",
    )

    snap = hp.run_hourly_pulse(
        root=tmp_path,
        out_json=tmp_path / "data" / "indicator_alerts" / "hourly_snapshot.json",
        fetch_fn=lambda y, n: (df, cur_close),
        now_utc=now1,
        assets=(("BTC", "BTC-USD"),),
    )
    assert len(snap["triggered_alerts"]) == 1
    assert snap["triggered_alerts"][0]["id"] == "A1"
    assert (tmp_path / "data" / "indicator_alerts" / "hourly_bars_cache.json").exists()
    assert len(snap["h1_scorecard"]["by_horizon"]) == 3


def test_new_telegram_commands_photo_delivery_and_listen_loop(tmp_path: Path, monkeypatch) -> None:
    bot = _load_script("telegram_bot")
    hp = _load_script("hourly_pulse")
    qi = _load_script("quant_intelligence")

    for rel in ("data/indicator_alerts", "data/collect", "data/risk_radar", "data/levels", "data/events", "data/news", "briefs"):
        (tmp_path / rel).mkdir(parents=True, exist_ok=True)

    df = _make_synth_ohlcv(n=220, seed=17, freq="1h")
    df.index = pd.date_range(end=datetime(2026, 12, 9, 9, 0, tzinfo=timezone.utc), periods=220, freq="1h", tz=timezone.utc)
    hp.run_hourly_pulse(
        root=tmp_path,
        out_json=tmp_path / "data" / "indicator_alerts" / "hourly_snapshot.json",
        fetch_fn=lambda y, n: (df, float(df["close"].iloc[-1])),
        now_utc=datetime(2026, 12, 9, 10, 10, tzinfo=timezone.utc),
        assets=(("BTC", "BTC-USD"),),
    )
    (tmp_path / "briefs" / "latest.json").write_text(json.dumps({"as_of": "2026-12-09", "state": {"vix": 18.0, "vix_percentile_all_history": 40.0}}))
    (tmp_path / "data" / "risk_radar" / "latest.json").write_text(json.dumps({"run_date": "2026-12-09", "overall_risk_classification": "MODERATE", "fresh_panels": 6, "total_panels": 6, "active_alerts": []}))
    (tmp_path / "data" / "levels" / "levels_latest.csv").write_text("instrument,as_of,close,atr14,pdh,pdl,pivot\nBTC,2026-12-09,100000,2000,101000,98000,99500\n")
    qi.build_quant_intelligence(root=tmp_path, write_outputs=True)

    # All buttons on MAIN_REPLY_KEYBOARD must map into BUTTON_TEXT_MAP
    for row in bot.MAIN_REPLY_KEYBOARD["keyboard"]:
        for lbl in row:
            assert lbl in bot.BUTTON_TEXT_MAP

    assert "สรุปภาษาคน" in bot.handle_text("/simple", provider="none", root=tmp_path)
    assert "github.io" in bot.handle_text("/web", provider="none", root=tmp_path)
    assert "2,500" in bot.handle_text("/size BTC 10000 1", provider="none", root=tmp_path)
    assert "A1" in bot.handle_text("/alert BTC 120000", provider="none", root=tmp_path)
    assert "A1" in bot.handle_text("/alerts", provider="none", root=tmp_path)
    assert "ลบการแจ้งเตือนราคา" in bot.handle_text("/delalert A1", provider="none", root=tmp_path)
    assert "N1" in bot.handle_text("/note BTC รอย่อค่อยดู", provider="none", root=tmp_path)
    assert "รอย่อค่อยดู" in bot.handle_text("/notes", provider="none", root=tmp_path)
    assert "Correlation" in bot.handle_text("/corr", provider="none", root=tmp_path) or "ความสัมพันธ์" in bot.handle_text("/corr", provider="none", root=tmp_path)
    assert "Stop" in bot.handle_text("/stress", provider="none", root=tmp_path)
    assert "H1" in bot.handle_text("/h1audit", provider="none", root=tmp_path)
    assert "กราฟแท่งเทียน BTC" in bot.handle_text("/chart BTC", provider="none", root=tmp_path)
    assert "มิเตอร์" in bot.handle_text("/gauge", provider="none", root=tmp_path)

    # Test mocked sendPhoto delivery in poll_once for /chart BTC & /gauge
    monkeypatch.setattr(bot, "OFFSET_FILE", tmp_path / "offset.json")
    photos: list[str] = []
    monkeypatch.setattr(
        bot.chart_renderer,
        "send_telegram_photo",
        lambda token, cid, img, caption="", reply_markup=None: photos.append(Path(img).name) or {"ok": True},
    )
    monkeypatch.setattr(
        bot,
        "tg_call",
        lambda tok, m, payload=None: (
            {"ok": True, "result": [
                {"update_id": 10, "message": {"chat": {"id": "777"}, "text": "🕯️ กราฟ BTC"}},
                {"update_id": 11, "callback_query": {"id": "CB9", "message": {"chat": {"id": "777"}}, "data": "cmd:/gauge"}},
            ]}
            if m == "getUpdates" else {"ok": True}
        ),
    )
    n_h = bot.poll_once("TOK", "777", "none", root=tmp_path)
    assert n_h == 2
    assert photos == ["chart_BTC.png", "risk_gauge.png"]

    # listen_loop must exit cleanly when Telegram returns HTTP 409 conflict
    def _raise_409(*args, **kwargs):
        raise urllib.error.HTTPError("https://api.telegram.org", 409, "Conflict", None, None)

    monkeypatch.setattr(bot, "poll_once", _raise_409)
    assert bot.listen_loop("TOK", "777", "none", duration_sec=5, root=tmp_path) == 0


def test_dashboard_and_index_html_have_inline_svg_and_offline_invariants() -> None:
    offline_p = ROOT / "dashboard" / "alina_today.html"
    assert offline_p.exists(), f"Missing {offline_p}"
    txt = offline_p.read_text(encoding="utf-8")
    assert "<svg" in txt
    assert "Market Safety Gauge" in txt
    assert "<script src=\"http" not in txt.lower()
    assert "fetch(" not in txt.lower()
    assert "20-Indicator Consensus" in txt
    assert "Forward Self-Audit" in txt
    assert "Historical 20-Indicator Leaderboard" in txt
    assert "Pipeline Health" in txt

    pwa_p = ROOT / "index.html"
    assert pwa_p.exists(), f"Missing {pwa_p}"
    pwa = pwa_p.read_text(encoding="utf-8")
    assert "./manifest.json" in pwa
    assert "./sw.js" in pwa
    assert "/src/main.tsx" in pwa or "assets/" in pwa
    hub = (ROOT / "src" / "lib" / "liveDataHub.ts").read_text(encoding="utf-8")
    brain = (ROOT / "src" / "lib" / "geminiBrain.ts").read_text(encoding="utf-8")
    assert "AQ.Ab8RN" not in pwa and "AAFDhz_" not in pwa
    assert "AQ.Ab8RN" not in brain and "AAFDhz_" not in brain
    assert "data-api.binance.vision" in hub or "binance" in hub.lower()
    for asset in ("manifest.json", "sw.js", "app-icon.svg"):
        assert (ROOT / "public" / asset).exists(), f"Missing PWA asset public/{asset}"


def test_gemini_native_endpoint_header_and_fallback(monkeypatch, tmp_path: Path) -> None:
    import io
    import urllib.request

    ask = _load_script("ask")
    bot = _load_script("telegram_bot")

    for rel in ("briefs", "data/indicator_alerts"):
        (tmp_path / rel).mkdir(parents=True, exist_ok=True)
    (tmp_path / "briefs" / "latest.json").write_text(json.dumps({"as_of": "2026-12-09", "state": {"vix": 18.0}}))

    class _FakeResp:
        def __init__(self, data: dict) -> None:
            self._raw = json.dumps(data, ensure_ascii=False).encode("utf-8")

        def read(self) -> bytes:
            return self._raw

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    seen: list[tuple[str, dict[str, str]]] = []

    def _mock_urlopen_fallback(req, timeout=60):
        headers_low = {k.lower(): v for k, v in req.header_items()}
        seen.append((req.full_url, headers_low))
        if len(seen) == 1:
            raise urllib.error.HTTPError(req.full_url, 503, "Service Unavailable", {}, io.BytesIO(b'{"error":{"code":503}}'))
        return _FakeResp({"candidates": [{"content": {"parts": [{"text": "ตลาด BTC แนวโน้มดีครับ"}]}}]})

    monkeypatch.setattr(urllib.request, "urlopen", _mock_urlopen_fallback)
    reply = ask.call_gemini_native("fake-gemini-key", user_msg="สรุปวันนี้ให้หน่อย")
    assert reply == "ตลาด BTC แนวโน้มดีครับ"
    assert len(seen) == 2
    assert seen[0][0] == "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent"
    assert seen[1][0] == "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    assert seen[0][1].get("x-goog-api-key") == "fake-gemini-key"
    assert seen[1][1].get("x-goog-api-key") == "fake-gemini-key"

    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")

    def _mock_urlopen_ok(req, timeout=60):
        return _FakeResp({"candidates": [{"content": {"parts": [{"text": "สรุปตลาดวันนี้ปกติดีครับ"}]}}]})

    monkeypatch.setattr(urllib.request, "urlopen", _mock_urlopen_ok)
    tg_ok = bot.handle_text("สรุปวันนี้ให้หน่อย", provider="gemini", root=tmp_path)
    assert "สรุปตลาดวันนี้" in tg_ok

    def _mock_urlopen_429(req, timeout=60):
        raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {}, io.BytesIO(b'{"error":{"code":429}}'))

    monkeypatch.setattr(urllib.request, "urlopen", _mock_urlopen_429)
    tg_429 = bot.handle_text("สรุปวันนี้ให้หน่อย", provider="gemini", root=tmp_path)
    assert isinstance(tg_429, str) and len(tg_429) > 0

