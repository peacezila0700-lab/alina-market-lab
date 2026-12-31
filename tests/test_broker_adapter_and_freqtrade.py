"""Unit tests for Phase 4 Unified Broker Execution Adapter, TinyLiveGuard, and Freqtrade export."""
from __future__ import annotations

import ast
import importlib.util
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from scripts.broker_execution_adapter import (
    AlpacaPaperAdapter,
    BinanceTestnetAdapter,
    LocalPaperAdapter,
    OkxDemoAdapter,
    OrderIntent,
    TinyLiveGuardAdapter,
)

ROOT = Path(__file__).resolve().parents[1]


def test_local_paper_adapter_idempotency_sl_and_reconcile(tmp_path: Path) -> None:
    (tmp_path / "data").mkdir(parents=True)
    (tmp_path / "data" / "paper_autonomous_state.json").write_text(
        json.dumps({"equityUsd": 100000.0, "cashUsd": 95000.0, "positions": {"BTC": {"qty": 0.1}}}),
        encoding="utf-8",
    )
    adapter = LocalPaperAdapter(root=tmp_path)

    # Missing stop_loss_px blocked on BUY
    bad = adapter.submit_order(OrderIntent(symbol="BTC", side="BUY", qty=0.01, reference_px=50000.0, stop_loss_px=0.0, client_order_id="cid_bad"))
    assert not bad.ok and bad.status == "REJECTED"

    # Valid BUY succeeds
    ok = adapter.submit_order(OrderIntent(symbol="BTC", side="BUY", qty=0.01, reference_px=50000.0, stop_loss_px=47500.0, client_order_id="cid_1"))
    assert ok.ok and ok.status == "FILLED"
    assert ok.fee_usd > 0 and ok.fill_px > 50000.0

    # Duplicate client_order_id blocked
    dup = adapter.submit_order(OrderIntent(symbol="BTC", side="BUY", qty=0.01, reference_px=50000.0, stop_loss_px=47500.0, client_order_id="cid_1"))
    assert not dup.ok and dup.status == "DUPLICATE_BLOCKED"

    # Reconcile matches & detects drift
    rec_ok = adapter.reconcile({"BTC": {"qty": 0.1}})
    assert rec_ok.ok and rec_ok.clean
    rec_drift = adapter.reconcile({"BTC": {"qty": 0.5}})
    assert rec_drift.ok and not rec_drift.clean and len(rec_drift.drift_items) == 1


def test_external_adapters_unconfigured_and_mock_transport() -> None:
    # Safe UNCONFIGURED without keys
    bn_empty = BinanceTestnetAdapter(api_key="", api_secret="")
    assert not bn_empty.is_configured()
    assert bn_empty.submit_order(OrderIntent("BTC", "BUY", 0.01, 50000.0, 48000.0, client_order_id="c1")).status == "UNCONFIGURED"

    okx_empty = OkxDemoAdapter(api_key="", api_secret="", passphrase="")
    assert not okx_empty.is_configured()
    assert okx_empty.submit_order(OrderIntent("BTC", "BUY", 0.01, 50000.0, 48000.0, client_order_id="c2")).status == "UNCONFIGURED"

    alp_empty = AlpacaPaperAdapter(api_key="", api_secret="")
    assert not alp_empty.is_configured()
    assert alp_empty.submit_order(OrderIntent("SPY", "BUY", 1.0, 500.0, 480.0, client_order_id="c3")).status == "UNCONFIGURED"

    # Mock transport verifies signing & x-simulated-trading header
    seen: list[tuple[str, str, dict[str, str]]] = []

    def mock_bn(method: str, url: str, headers: dict[str, str], body: str | None) -> tuple[int, str]:
        seen.append((method, url, headers))
        return 200, json.dumps({"orderId": 123, "executedQty": "0.01", "cummulativeQuoteQty": "500.0"})

    bn = BinanceTestnetAdapter(api_key="k", api_secret="s", transport=mock_bn)
    r_bn = bn.submit_order(OrderIntent("BTC", "BUY", 0.01, 50000.0, 48000.0, client_order_id="bn_test"))
    assert r_bn.ok and r_bn.broker_order_id == "123"
    assert "X-MBX-APIKEY" in seen[-1][2]

    def mock_okx(method: str, url: str, headers: dict[str, str], body: str | None) -> tuple[int, str]:
        seen.append((method, url, headers))
        return 200, json.dumps({"code": "0", "data": [{"ordId": "okx_99"}]})

    okx = OkxDemoAdapter(api_key="k", api_secret="s", passphrase="p", transport=mock_okx)
    r_okx = okx.submit_order(OrderIntent("BTC", "BUY", 0.01, 50000.0, 48000.0, client_order_id="okx_test"))
    assert r_okx.ok and r_okx.broker_order_id == "okx_99"
    assert seen[-1][2]["x-simulated-trading"] == "1"

    def mock_alp(method: str, url: str, headers: dict[str, str], body: str | None) -> tuple[int, str]:
        seen.append((method, url, headers))
        return 200, json.dumps({"id": "alp_42"})

    alp = AlpacaPaperAdapter(api_key="k", api_secret="s", transport=mock_alp)
    r_alp = alp.submit_order(OrderIntent("SPY", "BUY", 1.0, 500.0, 480.0, client_order_id="alp_test"))
    assert r_alp.ok and r_alp.broker_order_id == "alp_42"


def test_tiny_live_guard_blocks_and_allows_safely(tmp_path: Path) -> None:
    core_ok = tmp_path / "core_ok.json"
    core_ok.write_text(json.dumps({"engine_a": {"stage1_gates": {"stage1_passed": True}}}), encoding="utf-8")
    core_fail = tmp_path / "core_fail.json"
    core_fail.write_text(json.dumps({"engine_a": {"stage1_gates": {"stage1_passed": False}}}), encoding="utf-8")
    paper_ok = tmp_path / "paper_ok.json"
    paper_ok.write_text(json.dumps({"equityUsd": 100.0, "dailyRealizedPnlUsd": 0.0, "limits": {"killSwitchActive": False}}), encoding="utf-8")
    ledger = tmp_path / "ledger.json"

    inner = LocalPaperAdapter(root=tmp_path, ledger_path=ledger)

    # 1) Missing opt-in env
    g1 = TinyLiveGuardAdapter(inner, core_engines_path=core_ok, paper_state_path=paper_ok, ledger_path=ledger, env={})
    r1 = g1.submit_order(OrderIntent("BTC", "BUY", 0.0005, 50000.0, 48000.0, client_order_id="t1"))
    assert not r1.ok and r1.status == "BLOCKED_BY_TINY_LIVE_GUARD"

    # 2) Stage 1 failed
    g2 = TinyLiveGuardAdapter(inner, core_engines_path=core_fail, paper_state_path=paper_ok, ledger_path=ledger, env={"ALINA_ENABLE_TINY_LIVE": "1"})
    r2 = g2.submit_order(OrderIntent("BTC", "BUY", 0.0005, 50000.0, 48000.0, client_order_id="t2"))
    assert not r2.ok and "Stage 1" in r2.message

    # 3) Over $50 cap
    g3 = TinyLiveGuardAdapter(inner, max_notional_usd=50.0, core_engines_path=core_ok, paper_state_path=paper_ok, ledger_path=ledger, env={"ALINA_ENABLE_TINY_LIVE": "1"})
    r3 = g3.submit_order(OrderIntent("BTC", "BUY", 0.002, 50000.0, 48000.0, client_order_id="t3"))
    assert not r3.ok and "cap" in r3.message

    # 4) Missing Stop-Loss
    r4 = g3.submit_order(OrderIntent("BTC", "BUY", 0.0005, 50000.0, 0.0, client_order_id="t4"))
    assert not r4.ok and "stop_loss_px" in r4.message

    # 5) Valid $25 order passes!
    r5 = g3.submit_order(OrderIntent("BTC", "BUY", 0.0005, 50000.0, 48000.0, client_order_id="t5"))
    assert r5.ok and r5.status == "FILLED"


def test_freqtrade_strategy_and_dryrun_config() -> None:
    strat_path = ROOT / "strategies" / "AlinaCoreEngineAStrategy.py"
    cfg_path = ROOT / "strategies" / "freqtrade_config.dryrun.json"
    assert strat_path.is_file()
    assert cfg_path.is_file()

    # Syntax AST check
    ast.parse(strat_path.read_text(encoding="utf-8"))

    # Dry-run config safety check
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    assert cfg["dry_run"] is True
    assert cfg["exchange"]["key"] == ""
    assert cfg["exchange"]["secret"] == ""

    # Import and run strategy pipeline on synthetic daily DataFrame without freqtrade installed
    spec = importlib.util.spec_from_file_location("alina_ft_strat", strat_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    strat = mod.AlinaCoreEngineAStrategy()

    rng = np.random.default_rng(7)
    n = 150
    dates = [datetime(2025, 1, 1, tzinfo=timezone.utc) + timedelta(days=i) for i in range(n)]
    closes = [100.0 * math.exp(0.004 * i + float(rng.normal(0, 0.01))) for i in range(n)]
    df = pd.DataFrame(
        {
            "date": dates,
            "open": closes,
            "high": [c * 1.01 for c in closes],
            "low": [c * 0.99 for c in closes],
            "close": closes,
            "volume": [1000.0] * n,
        }
    )
    out = strat.populate_indicators(df, {"pair": "BTC/USDT"})
    out = strat.populate_entry_trend(out, {"pair": "BTC/USDT"})
    out = strat.populate_exit_trend(out, {"pair": "BTC/USDT"})
    assert "ema_fast" in out.columns and "atr_14" in out.columns
    assert int(out["enter_long"].sum()) > 0
