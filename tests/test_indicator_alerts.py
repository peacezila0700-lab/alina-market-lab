"""Tests for causal indicator watcher, immutable forward self-audit journal, and Telegram alerts."""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from alina_indicator_harness.watcher import run_watcher

ROOT = Path(__file__).resolve().parents[1]


def _write_synth_csv(path: Path, opens: list[float], closes: list[float], start: str = "2026-01-01") -> None:
    idx = pd.date_range(start, periods=len(opens), freq="B", tz="UTC")
    o = np.asarray(opens, dtype=float)
    c = np.asarray(closes, dtype=float)
    h = np.maximum(o, c) + 0.5
    l = np.minimum(o, c) - 0.5
    df = pd.DataFrame({
        "date": idx.strftime("%Y-%m-%d"),
        "open": o,
        "high": h,
        "low": l,
        "close": c,
    })
    df.to_csv(path, index=False)


def test_watcher_blocks_repaint_logs_triggers_and_deduplicates(tmp_path: Path) -> None:
    data_dir = tmp_path / "universe"
    data_dir.mkdir()
    out_dir = tmp_path / "alerts"
    out_md = tmp_path / "ALERTS.md"

    # 80 bars flat at 100, then drop at bar 78->79? Let's make SMA(3,5) flip cleanly on the last bar:
    # bars 0..78: rising slightly so fast>slow (+1), then last bar sharp drop so fast<slow (-1) => TRIGGER!
    n = 80
    closes = [100.0 + i * 0.2 for i in range(n - 1)] + [80.0]
    opens = [100.0 + max(0, i - 1) * 0.2 for i in range(n - 1)] + [110.0]
    _write_synth_csv(data_dir / "TESTSYM.csv", opens, closes)

    mod_file = tmp_path / "mods.py"
    mod_file.write_text(
        "import numpy as np\n"
        "import pandas as pd\n"
        "from alina_indicator_harness.core import Indicator, crossover_state\n"
        "class CausalFastSlow(Indicator):\n"
        "    name = 'causal_fs'\n"
        "    def compute(self, df):\n"
        "        f = df['close'].rolling(3).mean()\n"
        "        s = df['close'].rolling(8).mean()\n"
        "        return pd.DataFrame({'fast': f, 'slow': s, 'signal': crossover_state(f, s)}, index=df.index)\n"
        "class RepaintCheat(Indicator):\n"
        "    name = 'repaint_cheat'\n"
        "    def compute(self, df):\n"
        "        fut = df['close'].shift(-1)\n"
        "        sig = np.where(fut > df['close'], 1.0, -1.0)\n"
        "        return pd.DataFrame({'signal': pd.Series(sig, index=df.index).fillna(0.0)}, index=df.index)\n",
        encoding="utf-8",
    )

    cfg_path = tmp_path / "watch.json"
    cfg_path.write_text(json.dumps({
        "symbols": ["TESTSYM"],
        "indicators": [],
        "custom_modules": [str(mod_file)],
        "eval_horizons_bars": [1, 5],
        "enforce_g2_causality": True,
        "cost_model": {
            "spread_bps": 2.0,
            "slippage_bps_per_side": 1.0,
            "commission_bps_per_side": 1.0,
            "funding_annual_bps": 0.0,
            "short_borrow_annual_bps": 0.0,
            "allow_short": True,
        },
    }), encoding="utf-8")

    snap1 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    assert snap1["approved_indicators"] == ["causal_fs()"]
    assert len(snap1["blocked_indicators"]) == 1
    assert snap1["blocked_indicators"][0]["reason"] == "BLOCKED_REPAINT"
    assert snap1["blocked_indicators"][0]["indicator"] == "repaint_cheat"
    assert len(snap1["triggers"]) == 1
    assert snap1["triggers"][0]["signal"] == -1
    assert snap1["new_journal_entries_count"] == 1

    j_path = out_dir / "journal.jsonl"
    sha1 = hashlib.sha256(j_path.read_bytes()).hexdigest()

    # Re-running on exact same data appends 0 duplicate lines and keeps journal identical
    snap2 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    assert snap2["new_journal_entries_count"] == 0
    sha2 = hashlib.sha256(j_path.read_bytes()).hexdigest()
    assert sha1 == sha2


def test_forward_self_evaluation_immutable_progressive_grading(tmp_path: Path) -> None:
    data_dir = tmp_path / "universe"
    data_dir.mkdir()
    out_dir = tmp_path / "alerts"
    out_md = tmp_path / "ALERTS.md"

    # Build 70 bars: bars 0..68 steady 100->110 (+10%), bar 69 sharp jump to 130? Wait:
    # Better: bars 0..68 downtrend 120 -> 90 (fast < slow = -1), bar 69 jumps to 150 so fast > slow (+1 TRIGGER!)
    opens = [120.0 - i * 0.4 for i in range(69)] + [92.0]
    closes = [119.5 - i * 0.4 for i in range(69)] + [150.0]

    mod_file = tmp_path / "causal_mod.py"
    mod_file.write_text(
        "import pandas as pd\n"
        "from alina_indicator_harness.core import Indicator, crossover_state\n"
        "class FastCross(Indicator):\n"
        "    name = 'fast_cross'\n"
        "    def compute(self, df):\n"
        "        f = df['close'].rolling(3).mean()\n"
        "        s = df['close'].rolling(10).mean()\n"
        "        return pd.DataFrame({'signal': crossover_state(f, s)}, index=df.index)\n",
        encoding="utf-8",
    )

    cfg_path = tmp_path / "watch.json"
    # Use clean 20 bps round-trip cost (10 bps one-way: spread=10, slip=3, comm=2) and 0 carry for exact math
    cfg_path.write_text(json.dumps({
        "symbols": ["SYNTH"],
        "indicators": [],
        "custom_modules": [str(mod_file)],
        "eval_horizons_bars": [1, 5],
        "enforce_g2_causality": True,
        "cost_model": {
            "spread_bps": 10.0,
            "slippage_bps_per_side": 3.0,
            "commission_bps_per_side": 2.0,
            "funding_annual_bps": 0.0,
            "short_borrow_annual_bps": 0.0,
            "allow_short": True,
        },
    }), encoding="utf-8")

    # Day T (70 bars, index 69): signal flips to +1, zero future bars -> evaluations={}
    csv_path = data_dir / "SYNTH.csv"
    _write_synth_csv(csv_path, opens, closes)
    snap_t0 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    assert snap_t0["triggers"][0]["signal"] == 1
    assert snap_t0["scorecard"]["by_horizon"]["1d"]["n_graded"] == 0
    assert snap_t0["scorecard"]["by_horizon"]["1d"]["n_pending"] == 1

    # Extend by +2 bars (T+1 open=100.0, T+2 open=110.0 -> +10% gross, -0.20% RT cost = +9.80% net)
    opens_t2 = opens + [100.0, 110.0]
    closes_t2 = closes + [108.0, 112.0]
    _write_synth_csv(csv_path, opens_t2, closes_t2)
    snap_t2 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    graded_1d = [g for g in snap_t2["newly_graded"] if g["horizon_key"] == "1d"]
    assert len(graded_1d) == 1
    assert abs(graded_1d[0]["gross_ret_pct"] - 10.0) < 1e-4
    assert abs(graded_1d[0]["net_ret_pct"] - 9.8) < 1e-4
    assert graded_1d[0]["hit"] is True
    assert snap_t2["scorecard"]["by_horizon"]["1d"]["n_graded"] == 1
    assert snap_t2["scorecard"]["by_horizon"]["5d"]["n_graded"] == 0

    entries_t2 = [json.loads(x) for x in (out_dir / "journal.jsonl").read_text().splitlines() if x.strip()]
    trig_t2 = [e for e in entries_t2 if e["event_type"] == "TRIGGER"][0]
    eval_1d_snapshot = dict(trig_t2["evaluations"]["1d"])

    # Extend to T+6 (index 75 open=120.0 -> 5d exit from T+1=100.0 is +20% gross, +19.8% net)
    # Also alter nothing else — 1d evaluation MUST stay completely immutable!
    opens_t6 = opens_t2 + [111.0, 113.0, 115.0, 120.0]
    closes_t6 = closes_t2 + [112.0, 114.0, 116.0, 121.0]
    _write_synth_csv(csv_path, opens_t6, closes_t6)
    snap_t6 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    graded_5d = [g for g in snap_t6["newly_graded"] if g["horizon_key"] == "5d"]
    assert len(graded_5d) == 1
    assert abs(graded_5d[0]["gross_ret_pct"] - 20.0) < 1e-4
    assert abs(graded_5d[0]["net_ret_pct"] - 19.8) < 1e-4

    entries_t6 = [json.loads(x) for x in (out_dir / "journal.jsonl").read_text().splitlines() if x.strip()]
    trig_t6 = [e for e in entries_t6 if e["event_type"] == "TRIGGER"][0]
    assert trig_t6["evaluations"]["1d"] == eval_1d_snapshot


def test_telegram_dry_runs_include_indicator_alerts_and_scorecard() -> None:
    # Ensure latest_snapshot.json exists for dry-run CLI checks
    if not (ROOT / "data" / "indicator_alerts" / "latest_snapshot.json").exists():
        pytest.skip("Run scripts/indicator_alerts.py first")  # pragma: no cover

    res_push = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "notify_telegram.py"), "--dry-run"],
        capture_output=True, text=True, check=True,
    )
    assert "ALINA Risk Radar" in res_push.stdout
    assert "ALINA Indicator Watcher" in res_push.stdout
    assert "Self-Audit" in res_push.stdout

    for cmd, must_contain in (
        ("/help", "/scorecard"),
        ("/indicators", "ALINA Indicator Watcher"),
        ("/ind BTC", "BTC"),
        ("/scorecard", "Self-Audit Scorecard"),
        ("/risk", "RISK MONITOR ONLY"),
    ):
        res_bot = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "telegram_bot.py"), "--dry-run", "--mock-text", cmd],
            capture_output=True, text=True, check=True,
        )
        assert must_contain in res_bot.stdout, f"{cmd} missing {must_contain!r}: {res_bot.stdout}"


def test_mae_mfe_paper_equity_and_consensus(tmp_path: Path) -> None:
    from alina_indicator_harness.backtest import CostModel
    from alina_indicator_harness.watcher import build_paper_portfolio_state

    data_dir = tmp_path / "universe"
    data_dir.mkdir()
    out_dir = tmp_path / "alerts"
    out_md = tmp_path / "ALERTS.md"

    # Build 70 bars: bars 0..68 downtrend (-1), bar 69 sharp spike -> +1 TRIGGER
    opens = [120.0 - i * 0.4 for i in range(69)] + [92.0]
    closes = [119.5 - i * 0.4 for i in range(69)] + [150.0]
    mod_file = tmp_path / "mod.py"
    mod_file.write_text(
        "import pandas as pd\n"
        "from alina_indicator_harness.core import Indicator, crossover_state\n"
        "class FastCross(Indicator):\n"
        "    name = 'fast_cross'\n"
        "    def compute(self, df):\n"
        "        f = df['close'].rolling(3).mean()\n"
        "        s = df['close'].rolling(10).mean()\n"
        "        return pd.DataFrame({'signal': crossover_state(f, s)}, index=df.index)\n",
        encoding="utf-8",
    )
    cfg_path = tmp_path / "watch.json"
    cfg_path.write_text(json.dumps({
        "symbols": ["SYNTH"],
        "indicators": [],
        "custom_modules": [str(mod_file)],
        "eval_horizons_bars": [1],
        "enforce_g2_causality": True,
        "cost_model": {
            "spread_bps": 10.0, "slippage_bps_per_side": 3.0, "commission_bps_per_side": 2.0,
            "funding_annual_bps": 0.0, "short_borrow_annual_bps": 0.0, "allow_short": True,
        },
    }), encoding="utf-8")

    # T0: trigger +1 on bar 69 (open[70] pending)
    csv_path = data_dir / "SYNTH.csv"
    _write_synth_csv(csv_path, opens, closes)
    snap0 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    assert snap0["scan_by_symbol"]["SYNTH"]["consensus_label"] in ("STRONG_BULL", "BULL", "MIXED", "BEAR", "STRONG_BEAR")
    assert (out_dir / "paper_equity.json").exists()

    # T+2: bar 70 opens 100.0 (low=95, high=115), bar 71 opens 110.0 (close=112.0) -> 1d matures!
    idx = pd.date_range("2026-01-01", periods=72, freq="B", tz="UTC")
    o_arr = np.array(opens + [100.0, 110.0], dtype=float)
    c_arr = np.array(closes + [108.0, 112.0], dtype=float)
    h_arr = np.maximum(o_arr, c_arr) + 0.5
    l_arr = np.minimum(o_arr, c_arr) - 0.5
    h_arr[70] = 115.0  # +15% MFE on 1d long window (bar 70)
    l_arr[70] = 95.0   # -5% MAE on 1d long window (bar 70)
    pd.DataFrame({
        "date": idx.strftime("%Y-%m-%d"),
        "open": o_arr, "high": h_arr, "low": l_arr, "close": c_arr,
    }).to_csv(csv_path, index=False)

    snap2 = run_watcher(cfg_path, data_dir, out_dir, out_md, base_dir=tmp_path)
    g1d = snap2["newly_graded"][0]
    assert abs(g1d["mfe_pct"] - 15.0) < 1e-4
    assert abs(g1d["mae_pct"] - (-5.0)) < 1e-4
    assert snap2["scorecard"]["by_horizon"]["1d"]["avg_mae_pct"] == -5.0
    assert snap2["scorecard"]["by_horizon"]["1d"]["avg_mfe_pct"] == 15.0

    # Paper equity with open leg (+1 from open=100 to close=112 => +12% - 0.2% = +11.8%)
    pp = snap2["paper_portfolio"]
    assert pp["n_open_positions"] == 1
    assert abs(pp["avg_open_unrealized_pct"] - 11.8) < 1e-3

    # Verify direct Position-to-Flip closing + reopening math
    entries = [
        {"signal_bar_date": idx[69].strftime("%Y-%m-%d"), "symbol": "SYNTH", "indicator": "fast_cross", "tag": "fast_cross()", "signal": 1},
        {"signal_bar_date": idx[70].strftime("%Y-%m-%d"), "symbol": "SYNTH", "indicator": "fast_cross", "tag": "fast_cross()", "signal": -1},
    ]
    df_loaded = pd.DataFrame({"open": o_arr, "high": h_arr, "low": l_arr, "close": c_arr}, index=idx)
    cm20 = CostModel(spread_bps=10.0, slippage_bps_per_side=3.0, commission_bps_per_side=2.0, funding_annual_bps=0.0, short_borrow_annual_bps=0.0)
    pp2 = build_paper_portfolio_state(entries, {"SYNTH": df_loaded}, cm20)
    assert pp2["n_closed_trades"] == 1
    assert abs(pp2["cum_closed_net_pct"] - 9.8) < 1e-3


def test_new_telegram_commands_and_zero_ai_mode() -> None:
    if not (ROOT / "data" / "indicator_alerts" / "latest_snapshot.json").exists():
        pytest.skip("Run scripts/indicator_alerts.py first")  # pragma: no cover

    for cmd, expected in (
        ("/lb", "Historical Leaderboard"),
        ("/consensus", "Consensus"),
        ("/paper", "Paper Equity"),
        ("/health", "Pipeline Health"),
    ):
        res = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "telegram_bot.py"), "--dry-run", "--mock-text", cmd],
            capture_output=True, text=True, check=True,
        )
        assert expected in res.stdout, f"{cmd} missing {expected!r}: {res.stdout}"

    res_free = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "telegram_bot.py"), "--dry-run", "--provider", "none", "--mock-text", "สวัสดี"],
        capture_output=True, text=True, check=True,
    )
    assert "0 บาท" in res_free.stdout
    assert "/ind" in res_free.stdout

