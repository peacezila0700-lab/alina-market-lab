"""Isolated CI tests for 8 Famous Open-Source TV indicators & Telegram Recap/Vault."""
from __future__ import annotations

import importlib.util
import io
import json
import sys
import zipfile
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.audits import audit_causality, audit_contract  # noqa: E402
from alina_indicator_harness.cli import _load_indicators_from_module  # noqa: E402
from alina_indicator_harness.indicators import BUILTIN_REAL  # noqa: E402


def _load_script(name: str):
    path = ROOT / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"test_mod_{name}", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _make_synth_ohlc(n: int = 450, seed: int = 11) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2022-01-03", periods=n, freq="B", tz="UTC")
    rets = rng.normal(0.0004, 0.013, size=n)
    c = 100.0 * np.exp(np.cumsum(rets))
    o = np.concatenate([[100.0], c[:-1] * (1.0 + rng.normal(0.0, 0.002, size=n - 1))])
    hi = np.maximum(o, c) * (1.0 + np.abs(rng.normal(0.004, 0.003, size=n)))
    lo = np.minimum(o, c) * (1.0 - np.abs(rng.normal(0.004, 0.003, size=n)))
    vol = rng.uniform(1e5, 5e5, size=n)
    return pd.DataFrame({"open": o, "high": hi, "low": lo, "close": c, "volume": vol}, index=idx)


def test_builtin20_invariant_and_syntax() -> None:
    assert len(BUILTIN_REAL) == 20
    for fp in (
        ROOT / "my_indicators" / "famous_open_source_tv.py",
        ROOT / "scripts" / "benchmark_famous_tv.py",
        ROOT / "scripts" / "telegram_recap_vault.py",
        ROOT / "scripts" / "telegram_bot.py",
        ROOT / "scripts" / "build_dashboard.py",
    ):
        compile(fp.read_text(encoding="utf-8"), str(fp), "exec")


def test_famous_tv_indicators_pass_g1_and_g2_causality() -> None:
    mod_path = ROOT / "my_indicators" / "famous_open_source_tv.py"
    inds = _load_indicators_from_module(mod_path)
    assert len(inds) == 8
    assert len({ind.name for ind in inds}) == 8

    df = _make_synth_ohlc(n=450, seed=19)
    for ind in inds:
        g1 = audit_contract(ind, df)
        assert g1["passed"] is True, f"{ind.name} failed G1: {g1}"
        g2 = audit_causality(ind, df, n_probes=8, seed=42)
        assert g2["passed"] is True, f"{ind.name} failed G2: {g2}"
        assert g2["truncation_mismatches"] == 0
        assert g2["future_scramble_mismatches"] == 0


def test_lorentzian_strict_future_label_isolation() -> None:
    from my_indicators.famous_open_source_tv import LorentzianClassification

    df = _make_synth_ohlc(n=320, seed=55)
    ind = LorentzianClassification(params={"k": 5, "horizon": 4, "max_bars_back": 200})
    out_orig = ind.run(df)

    split = 240
    df_mut = df.copy(deep=True)
    df_mut.iloc[split + 1 :, df_mut.columns.get_loc("close")] *= 1.85
    df_mut.iloc[split + 1 :, df_mut.columns.get_loc("high")] *= 1.95
    df_mut.iloc[split + 1 :, df_mut.columns.get_loc("low")] *= 0.45
    out_mut = ind.run(df_mut)

    assert np.allclose(
        out_orig["knn_pred"].iloc[: split + 1].to_numpy(dtype=float),
        out_mut["knn_pred"].iloc[: split + 1].to_numpy(dtype=float),
        equal_nan=True,
    )
    assert out_orig["signal"].iloc[: split + 1].equals(out_mut["signal"].iloc[: split + 1])


def test_benchmark_famous_tv_synthetic_and_head_to_head(tmp_path: Path) -> None:
    bft = _load_script("benchmark_famous_tv")
    uni = tmp_path / "universe"
    uni.mkdir()
    for sym, sd in (("AAA", 10), ("BBB", 20)):
        df = _make_synth_ohlc(n=420, seed=sd)
        out_csv = pd.DataFrame({
            "date": df.index.strftime("%Y-%m-%d"),
            "open": df["open"].to_numpy(),
            "high": df["high"].to_numpy(),
            "low": df["low"].to_numpy(),
            "close": df["close"].to_numpy(),
            "volume": df["volume"].to_numpy(),
        })
        out_csv.to_csv(uni / f"{sym}.csv", index=False)

    builtin_p = tmp_path / "historical_leaderboard.json"
    builtin_p.write_text(json.dumps({
        "leaderboard": [{
            "indicator": "ema_ribbon",
            "family": "trend",
            "n_assets": 2,
            "g2_all_pass": True,
            "mean_oos_sharpe": 0.42,
            "median_oos_sharpe": 0.42,
            "mean_wf_pos_pct": 60.0,
            "assets_oos_pos": 2,
            "candidates_6gate": 0,
            "max_dsr": 0.50,
            "best_asset": "AAA",
            "best_oos_sharpe": 0.55,
        }],
        "leaderboard_long_only": [],
    }), encoding="utf-8")

    out_md = tmp_path / "FAMOUS_TV_AUDIT.md"
    out_json = tmp_path / "famous_tv.json"
    res = bft.run_famous_tv_benchmark(
        assets=("AAA", "BBB"),
        n_perm=10,
        data_dir=uni,
        builtin_lb_path=builtin_p,
        out_md=out_md,
        out_json=out_json,
    )
    assert res["n_indicators"] == 8
    assert res["all_g2_pass"] is True
    assert len(res["leaderboard"]) == 8
    assert len(res["leaderboard_long_only"]) == 8
    assert len(res["head_to_head_all"]) == 9
    assert [x["combined_rank"] for x in res["head_to_head_all"]] == list(range(1, 10))
    assert out_md.exists() and "8 Famous Open-Source TradingView Indicators" in out_md.read_text(encoding="utf-8")
    assert out_json.exists()


def _seed_fake_repo(tmp_path: Path) -> None:
    (tmp_path / "data" / "indicator_alerts").mkdir(parents=True)
    (tmp_path / "data" / "risk_radar").mkdir(parents=True)
    (tmp_path / "data" / "collect").mkdir(parents=True)
    (tmp_path / "data" / "recaps" / "weekly").mkdir(parents=True)
    (tmp_path / "data" / "recaps" / "monthly").mkdir(parents=True)
    (tmp_path / "briefs").mkdir(parents=True)
    (tmp_path / "dashboard").mkdir(parents=True)
    (tmp_path / "reports").mkdir(parents=True)

    # Prior week recap so delta_vs_prev computes deterministically
    (tmp_path / "data" / "recaps" / "weekly" / "2026-W49.json").write_text(json.dumps({
        "key": "2026-W49",
        "market_risk": {"vix": 18.0},
        "paper": {"cum_closed_net_pct": 1.25},
        "journal": {"total_entries": 1},
    }), encoding="utf-8")

    j_rows = [
        {
            "entry_id": "2026-12-08|SPY|ema_ribbon|INIT_OBS",
            "event_type": "INIT_OBS",
            "symbol": "SPY",
            "indicator": "ema_ribbon",
            "signal": 1,
            "signal_bar_date": "2026-12-08",
            "evaluations": {
                "1d": {
                    "exit_bar_date": "2026-12-09",
                    "net_ret_pct": 0.85,
                    "mae_pct": -0.20,
                    "mfe_pct": 1.10,
                    "hit": True,
                }
            },
        },
        {
            "entry_id": "2026-12-09|BTC|range_filter|FLIP",
            "event_type": "FLIP",
            "symbol": "BTC",
            "indicator": "range_filter",
            "signal": -1,
            "signal_bar_date": "2026-12-09",
            "evaluations": {},
        },
    ]
    (tmp_path / "data" / "indicator_alerts" / "journal.jsonl").write_text(
        "\n".join(json.dumps(r) for r in j_rows) + "\n", encoding="utf-8"
    )
    (tmp_path / "data" / "indicator_alerts" / "paper_equity.json").write_text(json.dumps({
        "n_pairs_tracked": 2,
        "n_open_positions": 1,
        "n_pending_next_open": 1,
        "n_closed_trades": 1,
        "closed_win_rate_pct": 100.0,
        "cum_closed_net_pct": 2.50,
        "avg_open_unrealized_pct": 0.45,
        "recent_closed_trades": [{"symbol": "SPY", "exit_date": "2026-12-09", "net_ret_pct": 2.50}],
    }), encoding="utf-8")
    (tmp_path / "data" / "indicator_alerts" / "latest_snapshot.json").write_text(json.dumps({
        "scan_by_symbol": {
            "SPY": {
                "bar_date": "2026-12-08",
                "close": 724.3,
                "consensus_label": "BULL",
                "net_vote_pct": 35.0,
                "long_count": 12,
                "short_count": 5,
                "flat_count": 3,
            }
        }
    }), encoding="utf-8")
    (tmp_path / "data" / "indicator_alerts" / "historical_leaderboard.json").write_text(json.dumps({
        "leaderboard": [{"indicator": "ema_ribbon", "mean_oos_sharpe": 0.679, "best_asset": "ETH", "best_oos_sharpe": 1.45}]
    }), encoding="utf-8")
    (tmp_path / "data" / "indicator_alerts" / "famous_tv_benchmark.json").write_text(json.dumps({
        "generated_utc": "2026-12-09T10:00:00+00:00",
        "assets": ["SPY", "BTC"],
        "n_indicators": 8,
        "all_g2_pass": True,
        "correlation_audit": {"mean_n_eff": 3.5},
        "leaderboard": [{
            "indicator": "range_filter",
            "g2_all_pass": True,
            "mean_oos_sharpe": 0.247,
            "mean_wf_pos_pct": 52.0,
            "candidates_6gate": 0,
            "n_assets": 2,
            "best_asset": "BTC",
            "best_oos_sharpe": 0.54,
        }],
        "head_to_head_top10": [
            {"combined_rank": 1, "group": "builtin_20", "indicator": "ema_ribbon", "mean_oos_sharpe": 0.679},
            {"combined_rank": 2, "group": "famous_tv", "indicator": "range_filter", "mean_oos_sharpe": 0.247},
        ],
    }), encoding="utf-8")
    (tmp_path / "briefs" / "latest.json").write_text(json.dumps({
        "as_of": "2026-12-08",
        "state": {"vix": 21.5, "vix_slope_3m": 0.98, "dix": 0.44, "gex_usd_bn": 2.1},
    }), encoding="utf-8")
    (tmp_path / "data" / "risk_radar" / "latest.json").write_text(json.dumps({
        "overall_risk_classification": "ELEVATED",
        "fresh_panels": 9,
        "total_panels": 9,
        "active_alerts": [],
    }), encoding="utf-8")
    (tmp_path / "data" / "collect" / "pipeline_health.json").write_text(json.dumps({"status": "HEALTHY"}), encoding="utf-8")
    (tmp_path / "dashboard" / "alina_today.html").write_text("<html></html>", encoding="utf-8")


def test_recap_vault_windows_zip_and_mocked_telegram(tmp_path: Path, monkeypatch) -> None:
    vault = _load_script("telegram_recap_vault")
    _seed_fake_repo(tmp_path)

    k_w, s_w, e_w, tag_w = vault.period_window("weekly", as_of=date(2026, 12, 9))
    assert k_w == "2026-W50"
    assert tag_w == "#weekly #2026W50"
    assert s_w.isoformat() == "2026-12-07" and e_w.isoformat() == "2026-12-13"

    k_m, s_m, e_m, tag_m = vault.period_window("monthly", as_of=date(2027, 1, 1), target_prev_month=True)
    assert k_m == "2026-12"
    assert tag_m == "#monthly #2026_12"
    assert s_m.isoformat() == "2026-12-01" and e_m.isoformat() == "2026-12-31"

    recap = vault.build_recap("weekly", root=tmp_path, as_of=date(2026, 12, 9))
    assert recap["journal"]["total_entries"] == 2
    assert recap["journal"]["window_by_horizon"]["1d"]["n_graded"] == 1
    assert recap["journal"]["window_by_horizon"]["1d"]["hit_rate_pct"] == 100.0
    assert recap["delta_vs_prev"]["prev_key"] == "2026-W49"
    assert recap["delta_vs_prev"]["vix_delta"] == 3.5

    txt = vault.format_telegram_recap(recap)
    assert "#weekly #2026W50" in txt
    assert "100.0%" in txt

    zip_p = tmp_path / "out.zip"
    zm = vault.pack_vault_zip(recap, zip_p, root=tmp_path)
    assert zm["n_files"] >= 4
    assert 100 < zm["zip_bytes"] < 20 * 1024 * 1024
    with zipfile.ZipFile(zip_p, "r") as zf:
        assert "recap_2026-W50.json" in zf.namelist()

    calls: list[tuple[str, str]] = []

    class _FakeResp:
        def __init__(self, payload: bytes) -> None:
            self._buf = io.BytesIO(payload)

        def read(self) -> bytes:
            return self._buf.getvalue()

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=30):
        url = req if isinstance(req, str) else req.full_url
        if url.endswith("/sendMessage"):
            calls.append(("sendMessage", url))
            return _FakeResp(json.dumps({"ok": True, "result": {"message_id": 101}}).encode())
        if url.endswith("/sendDocument"):
            calls.append(("sendDocument", url))
            return _FakeResp(json.dumps({
                "ok": True,
                "result": {"message_id": 102, "document": {"file_id": "FILE_W50_ABC", "file_unique_id": "UNIQ_1"}},
            }).encode())
        if url.endswith("/pinChatMessage"):
            calls.append(("pinChatMessage", url))
            return _FakeResp(json.dumps({"ok": True, "result": True}).encode())
        if url.endswith("/getFile"):
            calls.append(("getFile", url))
            return _FakeResp(json.dumps({"ok": True, "result": {"file_path": "documents/w50.zip"}}).encode())
        if "/file/bot" in url:
            calls.append(("download", url))
            return _FakeResp(zip_p.read_bytes())
        raise AssertionError(f"Unexpected URL: {url}")

    monkeypatch.setattr(vault.urllib.request, "urlopen", _fake_urlopen)

    tg_meta = vault.send_recap_to_telegram("TOK", "999", recap, zip_p, pin_message=True)
    assert tg_meta["file_id"] == "FILE_W50_ABC"
    assert [c[0] for c in calls] == ["sendMessage", "sendDocument", "pinChatMessage"]

    vault.upsert_archive_index(recap, zm, telegram_meta=tg_meta, root=tmp_path)
    # Subsequent dry-run (telegram_meta=None) MUST preserve existing Telegram file_id!
    vault.upsert_archive_index(recap, zm, telegram_meta=None, root=tmp_path)
    hit = vault.find_archive_entry("2026-W50", root=tmp_path)
    assert hit is not None and hit["telegram"]["file_id"] == "FILE_W50_ABC"

    vault.resend_vault_file_by_id("TOK", "999", "FILE_W50_ABC", caption="test")
    dl_p = tmp_path / "restored.zip"
    vault.download_vault_file_by_id("TOK", "FILE_W50_ABC", dl_p)
    assert dl_p.read_bytes() == zip_p.read_bytes()


def test_telegram_bot_commands_and_get_delivery(tmp_path: Path, monkeypatch) -> None:
    bot = _load_script("telegram_bot")
    vault = _load_script("telegram_recap_vault")
    _seed_fake_repo(tmp_path)

    # Archive W50 WITH file_id and 2026-12 WITHOUT file_id
    r_w = vault.build_recap("weekly", root=tmp_path, period_key="2026-W50")
    vault.save_recap_files(r_w, root=tmp_path)
    zm_w = vault.pack_vault_zip(r_w, tmp_path / "w.zip", root=tmp_path)
    vault.upsert_archive_index(r_w, zm_w, telegram_meta={"file_id": "TG_ID_W50"}, root=tmp_path)

    r_m = vault.build_recap("monthly", root=tmp_path, period_key="2026-12")
    vault.save_recap_files(r_m, root=tmp_path)
    zm_m = vault.pack_vault_zip(r_m, tmp_path / "m.zip", root=tmp_path)
    vault.upsert_archive_index(r_m, zm_m, telegram_meta=None, root=tmp_path)

    assert "/recap" in bot.handle_text("/help", provider="none", root=tmp_path)
    fam_txt = bot.handle_text("/famous", provider="none", root=tmp_path)
    assert "range_filter" in fam_txt
    assert "#weekly #2026W50" in bot.handle_text("/recap 2026-W50", provider="none", root=tmp_path)
    assert "#monthly #2026_12" in bot.handle_text("/recap 2026-12", provider="none", root=tmp_path)
    arch_txt = bot.handle_text("/archive", provider="none", root=tmp_path)
    assert "2026-W50" in arch_txt and "2026-12" in arch_txt
    assert "FILE" in bot.handle_text("/get 2026-W50", provider="none", root=tmp_path) or "2026-W50" in bot.handle_text("/get 2026-W50", provider="none", root=tmp_path)

    monkeypatch.setattr(bot, "OFFSET_FILE", tmp_path / "offset.json")
    sent_calls: list[tuple[str, dict]] = []

    def _fake_tg_call(token: str, method: str, payload: dict | None = None) -> dict:
        if method == "getUpdates":
            return {
                "ok": True,
                "result": [
                    {"update_id": 10, "message": {"chat": {"id": "777"}, "text": "/get 2026-W50"}},
                    {"update_id": 11, "message": {"chat": {"id": "777"}, "text": "/get 2026-12"}},
                ],
            }
        sent_calls.append((method, payload or {}))
        return {"ok": True, "result": {"message_id": 200}}

    multipart_uploads: list[str] = []

    def _fake_upload(token, chat_id, zip_path, upload_name, caption):
        multipart_uploads.append(upload_name)
        return {"ok": True, "result": {"message_id": 300, "document": {"file_id": "NEW_ID_2026_12", "file_unique_id": "U2"}}}

    monkeypatch.setattr(bot, "tg_call", _fake_tg_call)
    monkeypatch.setattr(bot.telegram_recap_vault, "_tg_send_zip_multipart", _fake_upload)

    handled = bot.poll_once("TOK", "777", "none", root=tmp_path)
    assert handled == 2
    assert ("sendDocument", {"chat_id": "777", "document": "TG_ID_W50", "caption": "#vault #weekly #2026W50 — ALINA weekly 2026-W50"}) in sent_calls
    assert multipart_uploads == ["alina_monthly_2026-12.zip"]
    updated_m = vault.find_archive_entry("2026-12", root=tmp_path)
    assert updated_m is not None and updated_m["telegram"]["file_id"] == "NEW_ID_2026_12"
