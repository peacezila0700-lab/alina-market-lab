"""Unit tests for Phase 2 Core Strategy Engines (Engine A & B) and Zero-Key Paper Cron."""
from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from scripts.core_strategy_engine import (
    EngineAParams,
    compute_engine_a_signals,
    compute_engine_b_funding_carry,
    run_core_engines,
    run_engine_a_backtest,
)
from scripts.zero_key_paper_cron import run_zero_key_cron


def _make_synthetic_ohlcv(n_days: int = 900, seed: int = 42, drift: float = 0.0012, vol: float = 0.018) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    start = datetime(2022, 1, 1, tzinfo=timezone.utc)
    dates = [(start + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(n_days)]

    closes = np.empty(n_days, dtype=float)
    closes[0] = 100.0
    for i in range(1, n_days):
        # Periodic regime waves so trend-following produces realistic entries & exits
        cyc = 0.0016 * math.sin(2.0 * math.pi * i / 180.0)
        shock = rng.normal(drift + cyc, vol)
        closes[i] = max(5.0, closes[i - 1] * math.exp(shock))

    opens = np.roll(closes, 1)
    opens[0] = closes[0]
    spread = np.abs(rng.normal(0.008, 0.004, size=n_days))
    highs = np.maximum(opens, closes) * (1.0 + spread)
    lows = np.minimum(opens, closes) * (1.0 - spread)

    return pd.DataFrame(
        {
            "date": dates,
            "open": np.round(opens, 4),
            "high": np.round(highs, 4),
            "low": np.round(lows, 4),
            "close": np.round(closes, 4),
        }
    )


def _write_synthetic_universe(u_dir: Path, n_days: int = 900) -> dict[str, pd.DataFrame]:
    u_dir.mkdir(parents=True, exist_ok=True)
    specs = {
        "BTC": (11, 0.0014, 0.032),
        "ETH": (22, 0.0010, 0.035),
        "GOLD": (33, 0.0005, 0.011),
        "SPY": (44, 0.0006, 0.012),
        "EURUSD": (55, 0.0001, 0.006),
    }
    data: dict[str, pd.DataFrame] = {}
    for sym, (seed, drift, vol) in specs.items():
        df = _make_synthetic_ohlcv(n_days=n_days, seed=seed, drift=drift, vol=vol)
        df.to_csv(u_dir / f"{sym}.csv", index=False)
        data[sym] = df
    return data


def test_engine_a_strictly_causal() -> None:
    """Signals on bars 0..599 must be identical whether future bars 600..699 exist."""
    full_map = {
        "BTC": _make_synthetic_ohlcv(700, seed=101, drift=0.0012, vol=0.025),
        "SPY": _make_synthetic_ohlcv(700, seed=202, drift=0.0006, vol=0.012),
        "GOLD": _make_synthetic_ohlcv(700, seed=303, drift=0.0005, vol=0.010),
    }
    trunc_map = {s: df.iloc[:600].copy().reset_index(drop=True) for s, df in full_map.items()}
    params = EngineAParams()

    sig_full = compute_engine_a_signals(full_map, params)
    sig_trunc = compute_engine_a_signals(trunc_map, params)

    assert sig_full["regimes"][:600] == sig_trunc["regimes"]
    for sym in ("BTC", "SPY", "GOLD"):
        np.testing.assert_allclose(
            sig_full["target_weights"][sym][:600],
            sig_trunc["target_weights"][sym],
            rtol=0.0,
            atol=1e-12,
        )
        np.testing.assert_allclose(
            sig_full["scores"][sym][:600],
            sig_trunc["scores"][sym],
            rtol=0.0,
            atol=1e-12,
            equal_nan=True,
        )


def test_engine_a_backtest_metrics_costs_wf_plateau(tmp_path: Path) -> None:
    u_dir = tmp_path / "universe"
    _write_synthetic_universe(u_dir, n_days=1000)
    derivs_path = tmp_path / "derivatives_macro.json"
    derivs_path.write_text(
        json.dumps(
            {
                "generated_utc": "2026-12-31T00:00:00Z",
                "derivatives_by_asset": {
                    "BTC": {"oi_weighted_funding_8h_pct": 0.012, "okx_funding_8h_pct": 0.012, "hyperliquid_funding_8h_pct": 0.012}
                },
            }
        ),
        encoding="utf-8",
    )
    out_path = tmp_path / "core_engines.json"
    res = run_core_engines(universe_dir=u_dir, derivs_path=derivs_path, out_path=out_path)

    assert out_path.is_file()
    raw_txt = out_path.read_text(encoding="utf-8")
    assert "NaN" not in raw_txt and "Infinity" not in raw_txt

    ea = res["engine_a"]
    assert ea["status"] == "OK"
    bt1 = ea["backtest_1x"]
    bt2 = ea["backtest_2x"]
    assert bt1["years_tested"] >= 2.0
    assert bt1["n_trades"] >= 10
    assert bt2["total_ret_pct"] <= bt1["total_ret_pct"]
    assert bt2["total_fees_pct"] > bt1["total_fees_pct"]

    wf = ea["walk_forward"]
    assert wf["n_folds"] == 5
    assert len(wf["folds"]) == 5

    plateau = ea["parameter_plateau"]
    assert plateau["grid_size"] == 9
    assert len(plateau["grid"]) == 9

    # Strict live signal schema
    live = ea["live_signals"]
    assert live["as_of_date"] is not None
    assert "BTC" in live["assets"]
    assert live["assets"]["BTC"]["action"] in ("BUY_TREND", "HOLD_TREND", "EXIT_FLAT")


def test_engine_b_funding_carry_math() -> None:
    derivs = {
        "generated_utc": "2026-12-31T00:00:00Z",
        "derivatives_by_asset": {
            "BTC": {
                "oi_weighted_funding_8h_pct": 0.02,  # 0.06%/day, 21.9%/yr, breakeven = 4.0d
                "okx_funding_8h_pct": 0.02,
                "hyperliquid_funding_8h_pct": 0.02,
                "agg_oi_usd_m": 4000.0,
            },
            "ETH": {
                "oi_weighted_funding_8h_pct": 0.002,  # 0.006%/day, 2.19%/yr -> fee drag too high
                "okx_funding_8h_pct": 0.002,
                "hyperliquid_funding_8h_pct": 0.002,
            },
            "SOL": {
                "oi_weighted_funding_8h_pct": -0.005,  # negative funding -> avoid
                "okx_funding_8h_pct": -0.005,
                "hyperliquid_funding_8h_pct": -0.005,
            },
        },
    }
    eb = compute_engine_b_funding_carry(derivs)
    by_sym = {r["symbol"]: r for r in eb["opportunities"]}

    assert by_sym["BTC"]["status"] == "ACTIONABLE_CARRY"
    assert abs(by_sym["BTC"]["breakeven_days"] - 4.0) < 0.01
    assert abs(by_sym["BTC"]["net_30d_yield_pct"] - 1.56) < 0.01

    assert by_sym["ETH"]["status"] == "FEE_DRAG_TOO_HIGH"
    assert by_sym["SOL"]["status"] == "NEGATIVE_FUNDING_AVOID"
    assert by_sym["SOL"]["breakeven_days"] is None
    assert eb["n_actionable"] == 1
    assert eb["scanner_status"] == "ACTIONABLE"


def test_empty_universe_resilience(tmp_path: Path) -> None:
    empty_dir = tmp_path / "empty_universe"
    empty_dir.mkdir()
    out_path = tmp_path / "core_engines.json"
    res = run_core_engines(universe_dir=empty_dir, derivs_path=tmp_path / "missing.json", out_path=out_path)
    assert out_path.is_file()
    assert res["engine_a"]["status"] == "NO_UNIVERSE_DATA"
    assert res["engine_a"]["stage1_gates"]["stage1_passed"] is False
    assert res["engine_b"]["scanner_status"] == "NO_FUNDING_DATA"


def test_zero_key_paper_cron_engine_a_and_journal(tmp_path: Path) -> None:
    core_override = {
        "engine_a": {
            "live_signals": {
                "regime": "BULL_CALM",
                "regime_scale": 1.0,
                "assets": {
                    "BTC": {
                        "action": "BUY_TREND",
                        "target_weight": 0.20,
                        "atr_14": 2000.0,
                        "stop_loss_px": 95000.0,
                        "take_profit_px": 115000.0,
                        "reason_th": "Test trend entry",
                    }
                },
            }
        }
    }

    t0 = datetime(2026, 12, 30, 10, 0, tzinfo=timezone.utc)
    # Tick 1: open position driven by Engine A
    s1 = run_zero_key_cron(
        root=tmp_path,
        prices_override=[{"symbol": "BTC", "price": 100000.0, "change24hPct": 2.0}],
        core_engines_override=core_override,
        now_dt=t0,
    )
    assert "BTC" in s1["positions"]
    assert s1["autoPilot"]["strategy"] == "core_engine_a_trend_vol"
    sl_initial = s1["positions"]["BTC"]["stopLossPrice"]
    assert sl_initial == 95000.0
    assert len(s1["equityHistory"]) == 1

    # Tick 2: price rises -> peakPx, MFE & trailing stop ratchet upward
    t1 = t0 + timedelta(hours=2)
    s2 = run_zero_key_cron(
        root=tmp_path,
        prices_override=[{"symbol": "BTC", "price": 106000.0, "change24hPct": 6.0}],
        core_engines_override=core_override,
        now_dt=t1,
    )
    pos2 = s2["positions"]["BTC"]
    assert pos2["peakPx"] >= 106000.0
    assert pos2["mfePct"] > 5.0
    assert pos2["stopLossPrice"] > sl_initial  # 106000 - 2.5*2000 = 101000
    assert s2["peakEquityUsd"] > 100000.0
    assert len(s2["equityHistory"]) == 2

    # Tick 3: drop below ratcheted trailing stop (101000) -> exits & records full trade journal
    t2 = t1 + timedelta(hours=2)
    core_flat = {
        "engine_a": {
            "live_signals": {
                "regime": "HIGH_VOL_CRISIS",
                "regime_scale": 0.5,
                "assets": {"BTC": {"action": "EXIT_FLAT", "target_weight": 0.0, "atr_14": 2000.0}},
            }
        }
    }
    s3 = run_zero_key_cron(
        root=tmp_path,
        prices_override=[{"symbol": "BTC", "price": 99500.0, "change24hPct": -6.0}],
        core_engines_override=core_flat,
        now_dt=t2,
    )
    assert "BTC" not in s3["positions"]
    assert len(s3["closedTradesJournal"]) == 1
    assert len(s3["closedTradesForProtections"]) == 1
    tr = s3["closedTradesJournal"][0]
    assert tr["exitReason"] == "ATR_TRAILING_STOP"
    assert tr["regimeAtEntry"] == "BULL_CALM"
    assert tr["mfePct"] > 5.0
    assert tr["maePct"] < 0.0
    assert tr["holdHours"] == 4.0
    assert tr["feeUsd"] > 0.0
    # Ensure equityHistory and peakEquityUsd were preserved across runs!
    assert len(s3["equityHistory"]) == 3
    assert s3["peakEquityUsd"] >= s2["peakEquityUsd"]
    assert (tmp_path / "api" / "v1" / "paper_autonomous_state.json").is_file()
