"""CI-isolated unit & integration tests for all 4 Quant Alpha v2 pillars."""
from __future__ import annotations

import importlib.util
import io
import json
import sys
import urllib.error
import urllib.request
from datetime import timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _load_script(name: str):
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"test_v2_{name}", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _make_synth_ohlcv(n: int = 450, seed: int = 77, freq: str = "B") -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2024-01-01", periods=n, freq=freq, tz=timezone.utc)
    rets = rng.normal(0.0004, 0.011, size=n)
    c = 100.0 * np.exp(np.cumsum(rets))
    o = np.concatenate([[100.0], c[:-1] * (1.0 + rng.normal(0.0, 0.002, size=n - 1))])
    h = np.maximum(o, c) * (1.0 + np.abs(rng.normal(0.004, 0.002, size=n)))
    l = np.minimum(o, c) * (1.0 - np.abs(rng.normal(0.004, 0.002, size=n)))
    vol = rng.uniform(5e4, 2e5, size=n)
    return pd.DataFrame({"open": o, "high": h, "low": l, "close": c, "volume": vol}, index=idx)


def _save_ohlc_csv(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    out = df.copy()
    out.index.name = "date"
    out.to_csv(path)


def test_python_syntax_all_v2_modules() -> None:
    for rel in (
        "scripts/quant_alpha_v2.py",
        "scripts/quant_intelligence.py",
        "scripts/chart_renderer.py",
        "scripts/telegram_bot.py",
        "scripts/ask.py",
        "scripts/build_dashboard.py",
    ):
        fp = ROOT / rel
        compile(fp.read_text(encoding="utf-8"), str(fp), "exec")


def test_meta_probability_strict_causality_and_metrics(tmp_path: Path) -> None:
    qa = _load_script("quant_alpha_v2")
    df = _make_synth_ohlcv(n=450, seed=77)
    r1 = qa.compute_asset_meta_probability_series(df, "BTC", horizon=5)

    t_cut = 300
    df_mut = df.copy()
    df_mut.iloc[t_cut + 1 :, df_mut.columns.get_loc("open")] *= 1.9
    df_mut.iloc[t_cut + 1 :, df_mut.columns.get_loc("high")] *= 2.1
    df_mut.iloc[t_cut + 1 :, df_mut.columns.get_loc("low")] *= 0.6
    df_mut.iloc[t_cut + 1 :, df_mut.columns.get_loc("close")] *= 1.85
    df_mut.iloc[t_cut + 1 :, df_mut.columns.get_loc("volume")] *= 6.0
    r2 = qa.compute_asset_meta_probability_series(df_mut, "BTC", horizon=5)

    assert np.allclose(r1["features"][: t_cut + 1], r2["features"][: t_cut + 1], equal_nan=True)
    p1 = np.nan_to_num(r1["preds"][: t_cut + 1], nan=-9.0)
    p2 = np.nan_to_num(r2["preds"][: t_cut + 1], nan=-9.0)
    assert np.array_equal(p1, p2), "Future bar mutation altered earlier OOS predictions!"

    _save_ohlc_csv(df, tmp_path / "BTC.csv")
    meta = qa.compute_walk_forward_meta_probability(root=tmp_path, data_dir=tmp_path, assets=("BTC",))
    s = meta["assets"]["BTC"]
    assert s["oos_n"] > 0
    assert 0.0 <= s["brier_score"] <= 1.0
    assert s["ece_pct"] >= 0.0
    if s["win_prob_pct"] is not None:
        assert 0.0 <= s["win_prob_pct"] <= 100.0


def test_dissimilarity_index_normal_vs_outlier_block() -> None:
    qa = _load_script("quant_alpha_v2")
    df = _make_synth_ohlcv(n=350, seed=19)
    res_ok = qa.compute_dissimilarity_index_for_df(df, "BTC", train_window=252, di_threshold=1.5)
    assert res_ok is not None
    assert res_ok["status"] == "NORMAL"
    assert res_ok["di"] < 1.5

    df_shock = df.copy()
    last_c = float(df_shock["close"].iloc[-2])
    df_shock.iloc[-1, df_shock.columns.get_loc("open")] = last_c
    df_shock.iloc[-1, df_shock.columns.get_loc("close")] = last_c * 1.48
    df_shock.iloc[-1, df_shock.columns.get_loc("high")] = last_c * 1.60
    df_shock.iloc[-1, df_shock.columns.get_loc("low")] = last_c * 0.85
    df_shock.iloc[-1, df_shock.columns.get_loc("volume")] *= 30.0
    res_bad = qa.compute_dissimilarity_index_for_df(df_shock, "BTC", train_window=252, di_threshold=1.5)
    assert res_bad is not None
    assert res_bad["status"] == "OUTLIER_BLOCK"
    assert res_bad["di"] >= 1.5


def test_conformal_price_cone_coverage_and_png_rendering(tmp_path: Path) -> None:
    qa = _load_script("quant_alpha_v2")
    cr = _load_script("chart_renderer")
    df = _make_synth_ohlcv(n=450, seed=42)

    cone = qa.compute_price_cone_for_df(df, "SPY", horizons=(1, 5), target_coverage=0.80)
    assert cone is not None
    for hk in ("1d", "5d"):
        h = cone["horizons"][hk]
        assert h["low"] < h["mid"] < h["high"]
        assert h["n_eval"] > 100
        assert 55.0 <= h["empirical_coverage_pct"] <= 95.0

    p_cone = cr.render_price_cone_png(
        "SPY",
        df,
        cone,
        {"direction": "BULL", "win_prob_pct": 61.5, "pass_filter": True, "baseline_hit_rate_pct": 53.0, "filtered_hit_rate_pct": 60.0, "ece_pct": 3.4},
        {"di": 0.42, "status": "NORMAL", "top_driver_th": "ความผันผวน ATR%"},
        tmp_path / "cone.png",
    )
    p_candle = cr.render_candlestick_png("SPY", df, tmp_path / "candle_cone.png", price_cone=cone)
    for p in (p_cone, p_candle):
        raw = p.read_bytes()
        assert raw.startswith(b"\x89PNG\r\n\x1a\n")
        assert len(raw) > 2048


def test_debate_and_telegram_alpha_v2_wiring(tmp_path: Path, monkeypatch) -> None:
    qa = _load_script("quant_alpha_v2")
    bot = _load_script("telegram_bot")

    for rel in ("data/indicator_alerts", "data/collect", "data/levels", "briefs"):
        (tmp_path / rel).mkdir(parents=True, exist_ok=True)

    df_h1 = _make_synth_ohlcv(n=80, seed=55, freq="1h")
    bars_payload = [
        {"t": str(idx)[:16], "o": float(r["open"]), "h": float(r["high"]), "l": float(r["low"]), "c": float(r["close"]), "v": float(r["volume"])}
        for idx, r in df_h1.iterrows()
    ]
    (tmp_path / "data" / "indicator_alerts" / "hourly_bars_cache.json").write_text(
        json.dumps({"symbols": {"BTC": bars_payload}}), encoding="utf-8"
    )
    (tmp_path / "data" / "indicator_alerts" / "hourly_snapshot.json").write_text(
        json.dumps({"symbols": {"BTC": {"close": 95000.0, "bias": "BULL", "net_vote_pct": 60.0, "flips": []}}}), encoding="utf-8"
    )
    (tmp_path / "data" / "indicator_alerts" / "latest_snapshot.json").write_text(
        json.dumps({"scan_by_symbol": {"BTC": {"close": 95000.0, "consensus_label": "BULL", "net_vote_pct": 60.0, "indicators": [{"indicator": "ema_ribbon", "signal": 1}]}}}), encoding="utf-8"
    )
    (tmp_path / "data" / "indicator_alerts" / "intelligence_latest.json").write_text(
        json.dumps({
            "blackout": {"status": "CLEAR", "headline_event": "None"},
            "confidence_grades": {"BTC": {"direction": "BULL", "grade": "A", "score": 82, "regime": "TRENDING"}},
            "meta_probability": {"assets": {"BTC": {"direction": "BULL", "win_prob_pct": 62.5, "pass_filter": True, "baseline_hit_rate_pct": 54.0, "filtered_hit_rate_pct": 61.0, "filtered_n": 120, "ece_pct": 3.8}}},
            "ood_dissimilarity": {"blocked_assets": [], "assets": {"BTC": {"di": 0.65, "status": "NORMAL", "top_driver_th": "ความผันผวน ATR%", "note_th": "🟢 สภาวะปกติ"}}},
            "price_cones": {"assets": {"BTC": {"close": 95000.0, "horizons": {
                "1d": {"low": 92000.0, "mid": 95100.0, "high": 98200.0, "low_pct": -3.16, "mid_pct": 0.11, "high_pct": 3.37, "empirical_coverage_pct": 80.2, "n_eval": 400},
                "5d": {"low": 88000.0, "mid": 95500.0, "high": 103000.0, "low_pct": -7.37, "mid_pct": 0.53, "high_pct": 8.42, "empirical_coverage_pct": 79.5, "n_eval": 395},
            }}}},
        }),
        encoding="utf-8",
    )

    # 1) Deterministic debate + BLOCK gate check on OUTLIER_BLOCK
    det = qa.run_bull_bear_debate("BTC", provider="none", root=tmp_path)
    assert det["mode"] == "deterministic_quant"
    assert det["risk_gate"] == "PASS"
    assert "ฝ่าย Bull" in det["formatted_telegram"]
    assert "ฝ่าย Bear" in det["formatted_telegram"]
    assert "Risk Judge" in det["formatted_telegram"]

    intel_blk = json.loads((tmp_path / "data" / "indicator_alerts" / "intelligence_latest.json").read_text(encoding="utf-8"))
    intel_blk["ood_dissimilarity"]["assets"]["BTC"]["status"] = "OUTLIER_BLOCK"
    intel_blk["ood_dissimilarity"]["blocked_assets"] = ["BTC"]
    (tmp_path / "data" / "indicator_alerts" / "intelligence_latest.json").write_text(json.dumps(intel_blk), encoding="utf-8")
    det_blk = qa.run_bull_bear_debate("BTC", provider="none", root=tmp_path)
    assert det_blk["risk_gate"] == "BLOCK"

    # 2) Mocked 3-agent Gemini debate with HTTP 503 fallback on call #1
    class _FakeResp:
        def __init__(self, txt: str) -> None:
            self._raw = json.dumps({"candidates": [{"content": {"parts": [{"text": txt}]}}]}).encode("utf-8")

        def read(self) -> bytes:
            return self._raw

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    calls: list[tuple[str, str]] = []
    replies = iter(["Bull 1-2-3", "Bear 1-2-3", "Judge BLOCK 1-2-3"])

    def _mock_gemini(req, timeout=60):
        hdrs = {k.lower(): v for k, v in req.header_items()}
        calls.append((req.full_url, hdrs.get("x-goog-api-key", "")))
        if len(calls) == 1:
            raise urllib.error.HTTPError(req.full_url, 503, "Unavailable", {}, io.BytesIO(b"{}"))
        return _FakeResp(next(replies))

    monkeypatch.setenv("GEMINI_API_KEY", "fake-v2-key")
    monkeypatch.setattr(urllib.request, "urlopen", _mock_gemini)
    g_res = qa.run_bull_bear_debate("BTC", provider="gemini", root=tmp_path)
    assert g_res["mode"] == "gemini_3agent"
    assert "Bull 1-2-3" in g_res["bull_case"]
    assert "Bear 1-2-3" in g_res["bear_case"]
    assert "Judge BLOCK 1-2-3" in g_res["judge_verdict"]
    assert len(calls) == 4  # 1st failed 503 -> fallback + 2 more agent calls
    assert all(k == "fake-v2-key" for _, k in calls)
    assert "gemini-2.5-flash:generateContent" in calls[1][0]

    # 3) Telegram bot command dispatch + /cone PNG delivery
    assert "Meta-Prob" in bot.handle_text("/prob", provider="none", root=tmp_path)
    assert "OUTLIER_BLOCK" in bot.handle_text("/ood BTC", provider="none", root=tmp_path)
    assert "Conformal Cone" in bot.handle_text("/cone BTC", provider="none", root=tmp_path)
    assert "Bull vs Bear Debate" in bot.handle_text("/debate BTC", provider="none", root=tmp_path)

    monkeypatch.setattr(bot, "OFFSET_FILE", tmp_path / "offset.json")
    photos: list[str] = []
    sent_msgs: list[str] = []
    monkeypatch.setattr(
        bot.chart_renderer,
        "send_telegram_photo",
        lambda tok, cid, img, caption="", reply_markup=None: photos.append(Path(img).name) or {"ok": True},
    )
    monkeypatch.setattr(
        bot,
        "tg_call",
        lambda tok, m, payload=None: (
            {"ok": True, "result": [
                {"update_id": 100, "message": {"chat": {"id": "777"}, "text": "/cone BTC"}},
                {"update_id": 101, "callback_query": {"id": "C1", "message": {"chat": {"id": "777"}}, "data": "cmd:/debate BTC"}},
            ]}
            if m == "getUpdates"
            else (sent_msgs.append((payload or {}).get("text", "")) if m == "sendMessage" else None) or {"ok": True}
        ),
    )
    assert bot.poll_once("TOK", "777", "none", root=tmp_path) == 2
    assert photos == ["cone_BTC.png"]
    assert any("Bull vs Bear Debate" in t for t in sent_msgs)


def test_tg_call_retries_transient_reset_but_raises_409_immediately(monkeypatch) -> None:
    import io

    import pytest

    bot = _load_script("telegram_bot")
    monkeypatch.setattr(bot.time, "sleep", lambda _s: None)

    class _FakeOk:
        def read(self) -> bytes:
            return b'{"ok": true, "result": []}'

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    calls_retry = 0

    def _mock_reset_then_ok(req, timeout=35):
        nonlocal calls_retry
        calls_retry += 1
        if calls_retry == 1:
            raise ConnectionResetError(104, "Connection reset by peer")
        return _FakeOk()

    monkeypatch.setattr(urllib.request, "urlopen", _mock_reset_then_ok)
    res = bot.tg_call("TOK", "getUpdates", {"timeout": 1})
    assert res["ok"] is True
    assert calls_retry == 2

    calls_409 = 0

    def _mock_409(req, timeout=35):
        nonlocal calls_409
        calls_409 += 1
        raise urllib.error.HTTPError(req.full_url, 409, "Conflict", {}, io.BytesIO(b"{}"))

    monkeypatch.setattr(urllib.request, "urlopen", _mock_409)
    with pytest.raises(urllib.error.HTTPError) as exc_info:
        bot.tg_call("TOK", "getUpdates", {"timeout": 1})
    assert exc_info.value.code == 409
    assert calls_409 == 1

