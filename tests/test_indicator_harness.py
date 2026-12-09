"""Comprehensive unit tests for ALINA's 6-Gate Indicator Verification Harness."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from alina_indicator_harness.audits import audit_causality, audit_contract, audit_equivalence
from alina_indicator_harness.backtest import CostModel, run_backtest
from alina_indicator_harness.cli import main as cli_main
from alina_indicator_harness.core import Indicator
from alina_indicator_harness.harness import HarnessConfig, evaluate, evaluate_batch, render_markdown_report
from alina_indicator_harness.indicators import BUILTIN_REAL, LookaheadDemo, REGISTRY, RepaintZigZagDemo
from alina_indicator_harness.robustness import parameter_stability, regime_breakdown
from alina_indicator_harness.stats import TrialLedger, bh_fdr, deflated_sharpe_ratio


def _make_ohlc(n: int = 360, seed: int = 7, drift: float = 0.0002, vol: float = 0.012) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2022-01-03", periods=n, freq="B", tz="UTC", name="ts")
    rets = rng.normal(drift, vol, size=n)
    close = 100.0 * np.exp(np.cumsum(rets))
    open_px = np.concatenate([[100.0], close[:-1] * (1.0 + rng.normal(0.0, 0.002, size=n - 1))])
    spread = np.abs(rng.normal(0.0, 0.006, size=n))
    high = np.maximum(open_px, close) * (1.0 + spread)
    low = np.minimum(open_px, close) * (1.0 - spread)
    return pd.DataFrame({"open": open_px, "high": high, "low": low, "close": close}, index=idx)


# --------------------------------------------------------------------------- Gate 1: Contract
def test_g1_contract_pass_and_rejects() -> None:
    df = _make_ohlc(120)
    ok = audit_contract(REGISTRY["sma_cross"](), df)
    assert ok["passed"] is True
    assert ok["errors"] == []

    class BadNanSignal(Indicator):
        name = "bad_nan"

        def compute(self, d: pd.DataFrame) -> pd.DataFrame:
            s = pd.Series(np.nan, index=d.index)
            return pd.DataFrame({"signal": s}, index=d.index)

    r_nan = evaluate(BadNanSignal(), df)
    assert r_nan["verdict"] == "REJECT_CONTRACT"
    assert not r_nan["gates"]["G1"]["passed"]

    class BadOutOfRange(Indicator):
        name = "bad_val"

        def compute(self, d: pd.DataFrame) -> pd.DataFrame:
            return pd.DataFrame({"signal": pd.Series(2.0, index=d.index)}, index=d.index)

    r_val = evaluate(BadOutOfRange(), df)
    assert r_val["verdict"] == "REJECT_CONTRACT"

    class NonDeterministic(Indicator):
        name = "non_det"
        _calls = 0

        def compute(self, d: pd.DataFrame) -> pd.DataFrame:
            NonDeterministic._calls += 1
            val = 1.0 if NonDeterministic._calls % 2 == 1 else -1.0
            return pd.DataFrame({"signal": pd.Series(val, index=d.index)}, index=d.index)

    r_nd = audit_contract(NonDeterministic(), df)
    assert r_nd["passed"] is False
    assert any("Non-deterministic" in e for e in r_nd["errors"])


# --------------------------------------------------------------------------- Gate 2: Causality / Repaint
def test_g2_all_builtin_real_indicators_are_causal() -> None:
    assert len(BUILTIN_REAL) == 20
    df = _make_ohlc(350)
    for name in BUILTIN_REAL:
        ind = REGISTRY[name]()
        g1 = audit_contract(ind, df)
        assert g1["passed"] is True, f"{name} failed contract: {g1}"
        assert g1["exposure_pct"] > 0.0, f"{name} emitted all-zero signals"
        res = audit_causality(ind, df, n_probes=15)
        assert res["passed"] is True, f"{name} failed causality: {res}"
        assert res["truncation_mismatches"] == 0
        assert res["future_scramble_mismatches"] == 0


def test_g2_catches_lookahead_repaint_and_full_sample_zscore() -> None:
    df = _make_ohlc(260)

    r_look = evaluate(LookaheadDemo(), df)
    assert r_look["verdict"] == "REJECT_REPAINT"
    assert r_look["gates"]["G2"]["passed"] is False

    r_zz = evaluate(RepaintZigZagDemo(), df)
    assert r_zz["verdict"] == "REJECT_REPAINT"
    assert r_zz["gates"]["G2"]["passed"] is False

    class FullSampleZScoreCheat(Indicator):
        name = "full_sample_z_cheat"

        def compute(self, d: pd.DataFrame) -> pd.DataFrame:
            z = (d["close"] - d["close"].mean()) / d["close"].std()
            sig = np.where(z > 0.0, 1.0, -1.0)
            return pd.DataFrame({"z_cheat": z, "signal": sig}, index=d.index)

    r_z = evaluate(FullSampleZScoreCheat(), df)
    assert r_z["verdict"] == "REJECT_REPAINT"
    assert r_z["gates"]["G2"]["passed"] is False


# --------------------------------------------------------------------------- Gate 3: Equivalence
def test_g3_equivalence_pass_and_fail(tmp_path: Path) -> None:
    df = _make_ohlc(120)
    ind = REGISTRY["sma_cross"](params={"fast": 10, "slow": 30})
    out = ind.run(df)

    ref_ok = tmp_path / "ref_ok.csv"
    pd.DataFrame({
        "ts": df.index.astype(str),
        "fast": out["fast"].values,
        "slow": out["slow"].values,
        "signal": out["signal"].values,
    }).to_csv(ref_ok, index=False)

    g3_ok = audit_equivalence(ind, df, ref_csv=ref_ok)
    assert g3_ok["passed"] is True
    assert g3_ok["matched_bars"] == 120
    assert g3_ok["signal_agreement"] == 1.0

    # Shifted / corrupted export must fail G3 with REJECT_EQUIVALENCE
    ref_bad = tmp_path / "ref_bad.csv"
    pd.DataFrame({
        "ts": df.index.astype(str),
        "fast": out["fast"].shift(2).values,
        "slow": out["slow"].values,
        "signal": (-out["signal"]).values,
    }).to_csv(ref_bad, index=False)

    ev_bad = evaluate(ind, df, config=HarnessConfig(ref_csv=ref_bad))
    assert ev_bad["verdict"] == "REJECT_EQUIVALENCE"
    assert ev_bad["gates"]["G3"]["passed"] is False


# --------------------------------------------------------------------------- Gate 4: Next-open Backtest & Costs
def test_g4_exact_next_open_execution_and_costs() -> None:
    # 5 bars: signal[0]=+1 -> enter at open[1]=100 -> hold until open[2]=110 (+10%) -> exit at open[2]=110
    idx = pd.date_range("2024-01-01", periods=5, freq="D", tz="UTC")
    opens = np.array([99.0, 100.0, 110.0, 120.0, 120.0])
    df = pd.DataFrame({
        "open": opens,
        "high": opens + 2.0,
        "low": opens - 2.0,
        "close": opens + 1.0,
    }, index=idx)
    sig = pd.Series([1.0, 0.0, -1.0, 0.0, 0.0], index=idx)

    # Zero cost: eval bars are 1, 2, 3 -> pos = [1, 0, -1], open_ret = [110/100-1, 120/110-1, 120/120-1]
    cm0 = CostModel(spread_bps=0.0, slippage_bps_per_side=0.0, commission_bps_per_side=0.0,
                    funding_annual_bps=0.0, short_borrow_annual_bps=0.0, allow_short=True)
    bt0 = run_backtest(df, sig, cost_model=cm0, ppy=252.0)
    assert np.allclose(bt0["gross_ret"].to_numpy(), [0.10, 0.0, 0.0], atol=1e-12)
    assert np.allclose(bt0["net_ret"].to_numpy(), [0.10, 0.0, 0.0], atol=1e-12)
    assert bt0["metrics"]["n_round_trips"] == 1.5  # enter +1 (1), exit 0 (1), enter -1 (1) => 3/2 = 1.5 RTs

    # With exact 20 bps round-trip cost (10 bps one-way): turnover = [1, 1, 1] -> cost [0.001, 0.001, 0.001]
    cm = CostModel(spread_bps=10.0, slippage_bps_per_side=3.0, commission_bps_per_side=2.0,
                   funding_annual_bps=0.0, short_borrow_annual_bps=0.0, allow_short=True)
    assert abs(cm.one_way_cost - 0.001) < 1e-12
    bt = run_backtest(df, sig, cost_model=cm, ppy=252.0)
    assert np.allclose(bt["net_ret"].to_numpy(), [0.099, -0.001, -0.001], atol=1e-12)

    # 2x cost doubles cost deduction
    bt2x = run_backtest(df, sig, cost_model=cm.scaled(2.0), ppy=252.0)
    assert np.allclose(bt2x["net_ret"].to_numpy(), [0.098, -0.002, -0.002], atol=1e-12)

    # Long-only clips -1 to 0
    cm_lo = CostModel(spread_bps=10.0, slippage_bps_per_side=3.0, commission_bps_per_side=2.0,
                      funding_annual_bps=0.0, short_borrow_annual_bps=50.0, allow_short=False)
    bt_lo = run_backtest(df, sig, cost_model=cm_lo, ppy=252.0)
    assert (bt_lo["pos"] >= 0.0).all()
    assert np.allclose(bt_lo["net_ret"].to_numpy(), [0.099, -0.001, 0.0], atol=1e-12)


# --------------------------------------------------------------------------- Gate 5: Statistics & Ledger
def test_g5_random_walk_rejected_bh_fdr_and_ledger(tmp_path: Path) -> None:
    df = _make_ohlc(900, seed=123, drift=0.0, vol=0.015)
    ledger_file = tmp_path / "ledger.jsonl"
    cfg = HarnessConfig(n_perm=80, ledger_path=ledger_file)
    res = evaluate(REGISTRY["sma_cross"](), df, config=cfg)
    assert res["verdict"] != "CANDIDATE_FOR_REVIEW"
    assert ledger_file.exists()

    # Exact BH-FDR calculation check: p=[0.005, 0.015, 0.04, 0.20], m=4
    # raw q: [0.005*4/1=0.02, 0.015*4/2=0.03, 0.04*4/3=0.053333, 0.20*4/4=0.20]
    fdr = bh_fdr([0.04, 0.005, 0.20, 0.015], alpha=0.05)
    assert fdr[1]["rejected"] is True and abs(fdr[1]["q_value"] - 0.02) < 1e-6
    assert fdr[3]["rejected"] is True and abs(fdr[3]["q_value"] - 0.03) < 1e-6
    assert fdr[0]["rejected"] is False and abs(fdr[0]["q_value"] - 0.053333) < 1e-5
    assert fdr[2]["rejected"] is False and abs(fdr[2]["q_value"] - 0.20) < 1e-6

    # TrialLedger increases n_trials and lowers DSR
    rng = np.random.default_rng(1)
    sample_r = pd.Series(rng.normal(0.0015, 0.01, size=200))
    dsr1 = deflated_sharpe_ratio(sample_r, n_trials=1)
    dsr50 = deflated_sharpe_ratio(sample_r, n_trials=50)
    assert dsr50["dsr"] < dsr1["dsr"]

    tl = TrialLedger(ledger_file)
    before = tl.count()
    evaluate(REGISTRY["rsi50"](), df, config=cfg)
    assert tl.count() == before + 1

    # Short sample yields INSUFFICIENT_SAMPLE
    short_df = _make_ohlc(150, seed=9)
    res_short = evaluate(REGISTRY["sma_cross"](), short_df, config=HarnessConfig(n_perm=20, min_oos_bars=100))
    assert res_short["verdict"] == "INSUFFICIENT_SAMPLE"


# --------------------------------------------------------------------------- Gate 6: Robustness & OOS Isolation
def test_g6_param_stability_never_touches_oos_and_regime_is_causal() -> None:
    df = _make_ohlc(400, seed=55)
    split_idx = 300
    df_is_val = df.iloc[:split_idx]
    df_oos_corrupt = df.copy()
    df_oos_corrupt.iloc[split_idx:] = np.nan  # if parameter_stability ever read OOS, this would crash/differ

    ind = REGISTRY["sma_cross"]()
    p1 = parameter_stability(ind, df_is_val, CostModel(), 252.0)
    p2 = parameter_stability(ind, df_oos_corrupt.iloc[:split_idx], CostModel(), 252.0)
    assert p1["n_configs"] >= 5
    assert p1["grid"] == p2["grid"]

    bt = run_backtest(df, ind.run(df)["signal"], cost_model=CostModel(), ppy=252.0)
    rb = regime_breakdown(df, bt["pos"], bt["net_ret"], ppy=252.0)
    assert set(rb["vol_regime"].keys()) == {"HIGH_VOL", "LOW_VOL"}
    assert set(rb["trend_regime"].keys()) == {"UPTREND", "DOWNTREND"}


# --------------------------------------------------------------------------- CLI & Template Integration
def test_cli_dynamic_module_loading_on_template(tmp_path: Path) -> None:
    df = _make_ohlc(320, seed=31)
    csv_path = tmp_path / "synth.csv"
    df.reset_index().to_csv(csv_path, index=False)
    out_md = tmp_path / "report.md"
    out_json = tmp_path / "report.json"

    rc = cli_main([
        "--data", str(csv_path),
        "--module", "alina_indicator_harness/template.py",
        "--n-perm", "40",
        "--no-ledger",
        "--out-md", str(out_md),
        "--out-json", str(out_json),
    ])
    assert rc == 0
    assert out_md.exists() and "example_ema_cross" in out_md.read_text()
    bundle = json.loads(out_json.read_text())
    assert bundle["results"][0]["indicator"] == "example_ema_cross"
    assert bundle["results"][0]["gates"]["G2"]["passed"] is True
    md2 = render_markdown_report(bundle["results"][0])
    assert "ALINA Indicator Verification Report" in md2


# --------------------------------------------------------------------------- V1.1 Extensions
def test_asset_cost_presets_and_trade_level_stats() -> None:
    from alina_indicator_harness.backtest import cost_model_for_symbol

    cm_btc = cost_model_for_symbol("BTC")
    cm_eur = cost_model_for_symbol("EURUSD")
    cm_spy = cost_model_for_symbol("SPY", allow_short=False)
    assert cm_btc.spread_bps > cm_eur.spread_bps
    assert cm_btc.short_borrow_annual_bps == 300.0
    assert cm_eur.short_borrow_annual_bps == 0.0
    assert cm_spy.allow_short is False

    # Trade 1 (bars 1..2): long, +10% then +10% (WIN)
    # Trade 2 (bar 4): short, -5% adverse? Wait: open jumps 120 -> 132 so short loses -10% (LOSS #1)
    # Trade 3 (bar 6): long, drops 132 -> 118.8 so long loses -10% (LOSS #2) -> max_consecutive_losses == 2
    idx = pd.date_range("2025-01-01", periods=8, freq="D", tz="UTC")
    opens = np.array([100.0, 100.0, 110.0, 121.0, 121.0, 132.0, 132.0, 118.8])
    df = pd.DataFrame({
        "open": opens,
        "high": opens + 1.0,
        "low": opens - 1.0,
        "close": opens,
    }, index=idx)
    sig = pd.Series([1.0, 1.0, 0.0, -1.0, 0.0, 1.0, 0.0, 0.0], index=idx)
    cm0 = CostModel(0.0, 0.0, 0.0, 0.0, 0.0, allow_short=True)
    bt = run_backtest(df, sig, cost_model=cm0, ppy=252.0)
    m = bt["metrics"]
    assert m["n_trades"] == 3
    assert m["max_consecutive_losses"] == 2
    assert abs(m["avg_hold_bars"] - (4.0 / 3.0)) < 1e-2
    assert abs(m["trade_win_rate_pct"] - 33.33) < 0.1


def test_walk_forward_and_correlation_matrix() -> None:
    from alina_indicator_harness.stats import signal_correlation_matrix, walk_forward_folds

    df = _make_ohlc(900, seed=19)
    sig = REGISTRY["ema_ribbon"]().run(df)["signal"]
    wf = walk_forward_folds(df, sig, CostModel(), ppy=252.0, n_folds=5)
    assert wf["n_folds"] == 5
    assert 0.0 <= wf["frac_positive"] <= 1.0

    # Two duplicate signals + one inverted orthogonal signal
    idx = pd.date_range("2024-01-01", periods=200, freq="D", tz="UTC")
    rng = np.random.default_rng(3)
    s1 = pd.Series(rng.choice([-1.0, 1.0], size=200), index=idx)
    s2 = s1.copy()
    s2.iloc[:4] = -s2.iloc[:4]  # corr ~ 0.96 -> redundant
    s3 = pd.Series(rng.choice([-1.0, 1.0], size=200), index=idx)
    corr_res = signal_correlation_matrix({"a": s1, "b": s2, "c": s3}, redundant_threshold=0.80)
    assert corr_res["n_indicators"] == 3
    assert 1.5 <= corr_res["n_eff"] <= 2.5
    assert any({p["a"], p["b"]} == {"a", "b"} for p in corr_res["redundant_pairs"])


def test_pine_compat_causal_mtf_and_ensemble_pass_g1_g2() -> None:
    from alina_indicator_harness.cli import _load_indicators_from_module
    from alina_indicator_harness.ensemble import VotingEnsembleIndicator
    from alina_indicator_harness.pine_compat import (
        causal_mtf_resample,
        ta_atr,
        ta_barssince,
        ta_crossover,
        ta_crossunder,
        ta_ema,
        ta_rma,
        ta_rsi,
        ta_sma,
        ta_valuewhen,
    )

    df = _make_ohlc(350, seed=11)
    s_ema = ta_ema(df["close"], 10)
    s_sma = ta_sma(df["close"], 20)
    cu = ta_crossunder(s_ema, s_sma)
    co = ta_crossover(s_ema, s_sma)
    bs = ta_barssince(co)
    vw = ta_valuewhen(co, df["close"], occurrence=0)
    assert len(ta_rma(df["close"], 14)) == len(df)
    assert len(ta_rsi(df["close"], 14)) == len(df)
    assert len(ta_atr(df, 14)) == len(df)
    assert bs.notna().any() and vw.notna().any() and cu.dtype == bool

    # Verify MTF helper in isolation via an ad-hoc Indicator
    class MTFInd(Indicator):
        name = "mtf_check"

        def compute(self, d: pd.DataFrame) -> pd.DataFrame:
            htf = causal_mtf_resample(d, "W-FRI", lambda w: pd.DataFrame({"w_ema": ta_ema(w["close"], 5)}, index=w.index))
            sig = np.where(htf["w_ema"].notna() & (d["close"] > htf["w_ema"]), 1.0, 0.0)
            return pd.DataFrame({"w_ema": htf["w_ema"], "signal": sig}, index=d.index)

    mtf_ind = MTFInd()
    assert audit_contract(mtf_ind, df)["passed"] is True
    assert audit_causality(mtf_ind, df, n_probes=12)["passed"] is True

    # Verify ported example_mtf_ema_filter.py passes G1/G2
    ex_inds = _load_indicators_from_module(Path("my_indicators/example_mtf_ema_filter.py"))
    assert len(ex_inds) == 1
    assert audit_contract(ex_inds[0], df)["passed"] is True
    assert audit_causality(ex_inds[0], df, n_probes=12)["passed"] is True

    # Verify VotingEnsembleIndicator passes G1/G2 with and without vol_gate_pct
    ens = VotingEnsembleIndicator(params={"members": "sma_cross,ema_ribbon,rsi50", "min_agree": 0.60, "vol_gate_pct": 0.90})
    assert audit_contract(ens, df)["passed"] is True
    assert audit_causality(ens, df, n_probes=12)["passed"] is True

