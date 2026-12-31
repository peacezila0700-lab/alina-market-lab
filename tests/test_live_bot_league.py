"""Tests for ALINA Dual-Mode ฿10,000 Live Bot League & 7 High-Frequency Turbo Indicators (50 total)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from my_indicators.advanced_quant_indicators import AnchoredVWAPWeekly  # noqa: E402
from my_indicators.turbo_scalp_indicators import TURBO_SCALP_CLASSES  # noqa: E402
from scripts.indicator_arena import _all_arena_indicators  # noqa: E402
import scripts.live_bot_league as lbl  # noqa: E402


def _make_oscillating_df(n: int = 160, freq: str = "h") -> pd.DataFrame:
    idx = pd.date_range("2026-01-01", periods=n, freq=freq, tz="UTC")
    closes = np.empty(n, dtype=float)
    closes[0] = 100.0
    for i in range(1, n):
        # Smooth trend + sharp zig-zags so slow AND turbo indicators both fire frequently
        phase = (i // 6) % 2
        if i < 100:
            closes[i] = closes[i - 1] * (1.005 if i % 4 != 0 else 0.992)
        elif phase == 0:
            closes[i] = closes[i - 1] * 1.012
        else:
            closes[i] = closes[i - 1] * 0.988
    opens = np.roll(closes, 1)
    opens[0] = closes[0]
    high = np.maximum(opens, closes) * 1.004
    low = np.minimum(opens, closes) * 0.996
    vol = np.full(n, 2500.0)
    return pd.DataFrame({"open": opens, "high": high, "low": low, "close": closes, "volume": vol}, index=idx)


def test_all_50_indicators_and_turbo_7_strict_causality() -> None:
    df = _make_oscillating_df(160, freq="h")
    df_no_vol = df[["open", "high", "low", "close"]].copy()

    # AnchoredVWAP & TurboVWAPScalp work cleanly even without volume column
    assert len(AnchoredVWAPWeekly().compute(df_no_vol)) == len(df)
    indicators = _all_arena_indicators()
    assert len(indicators) == 50

    for name, _grp, cls in indicators:
        out = cls().compute(df_no_vol if name in ("anchored_vwap_weekly", "turbo_vwap_scalp") else df)
        assert "signal" in out.columns, f"{name} missing signal column"
        assert len(out) == len(df)

    # Strict truncation audit (zero look-ahead) on all 7 Turbo indicators
    cut = 110
    df_mod = df.copy()
    df_mod.iloc[cut:, df_mod.columns.get_loc("close")] *= 1.40
    df_mod.iloc[cut:, df_mod.columns.get_loc("high")] *= 1.40
    df_mod.iloc[cut:, df_mod.columns.get_loc("low")] *= 1.40

    for cls in TURBO_SCALP_CLASSES:
        s1 = pd.to_numeric(cls().compute(df)["signal"], errors="coerce").fillna(0.0).iloc[:cut]
        s2 = pd.to_numeric(cls().compute(df_mod)["signal"], errors="coerce").fillna(0.0).iloc[:cut]
        assert np.allclose(s1.to_numpy(), s2.to_numpy()), f"Look-ahead leak in {cls.name}!"


def test_dual_bot_league_init_daily_pnl_idempotency_and_liquidation(tmp_path: Path) -> None:
    df_h1 = _make_oscillating_df(200, freq="h")  # > 8 days of hourly bars
    df_d1 = _make_oscillating_df(120, freq="D")  # 120 daily bars
    state_p = tmp_path / "live_bot_league.json"

    # 1) Initialize Dual-Mode league
    st1 = lbl.advance_dual_bot_league(
        {"BTC": df_h1.iloc[:150]},
        {"BTC": df_d1.iloc[:100]},
        state_path=state_p,
        h1_seed_bars=60,
        d1_seed_bars=20,
    )
    assert st1["schema_version"] == "2.0"
    assert st1["start_capital"] == 10_000.0
    assert st1["n_indicators"] == 50

    for mk in ("short_h1", "long_d1"):
        m = st1["modes"][mk]
        bots = m["by_asset"]["BTC"]["bots"]
        assert len(bots) == 50
        assert len(m["overall_leaderboard"]) == 50
        for b in bots:
            assert b["status"] == "ACTIVE"
            assert len(b["daily_pnl"]) >= 2
            for field in ("today_ret_pct", "ret_3d_pct", "ret_7d_pct", "cum_ret_pct", "momentum_tag_th"):
                assert field in b

    # Confirm Turbo indicators execute multiple trades cleanly
    sh_map = {b["indicator"]: b for b in st1["modes"]["short_h1"]["by_asset"]["BTC"]["bots"]}
    assert any(sh_map[c.name]["trades"] >= 3 for c in TURBO_SCALP_CLASSES)

    # 2) Strict Idempotency on repeated run without new bars
    st2 = lbl.advance_dual_bot_league(
        {"BTC": df_h1.iloc[:150]},
        {"BTC": df_d1.iloc[:100]},
        state_path=state_p,
    )
    for mk in ("short_h1", "long_d1"):
        b1 = {(b["indicator"], b["cash_balance"], b["equity"], b["trades"], b["total_fees"], len(b["daily_pnl"])) for b in st1["modes"][mk]["by_asset"]["BTC"]["bots"]}
        b2 = {(b["indicator"], b["cash_balance"], b["equity"], b["trades"], b["total_fees"], len(b["daily_pnl"])) for b in st2["modes"][mk]["by_asset"]["BTC"]["bots"]}
        assert b1 == b2

    # 3) Advance forward with new bars -> compounds balances & updates daily_pnl
    st3 = lbl.advance_dual_bot_league(
        {"BTC": df_h1},
        {"BTC": df_d1},
        state_path=state_p,
    )
    assert sum(b["trades"] for b in st3["modes"]["short_h1"]["by_asset"]["BTC"]["bots"]) >= sum(
        b["trades"] for b in st1["modes"]["short_h1"]["by_asset"]["BTC"]["bots"]
    )
    assert st3["modes"]["short_h1"]["last_processed_bar_utc"]["BTC"] > st1["modes"]["short_h1"]["last_processed_bar_utc"]["BTC"]
    assert st3["modes"]["long_d1"]["last_processed_bar_utc"]["BTC"] > st1["modes"]["long_d1"]["last_processed_bar_utc"]["BTC"]

    # 4) Liquidation check when equity <= LIQUIDATION_FLOOR (50.0)
    crash_h1 = df_h1.iloc[:150].copy()
    last_ts = crash_h1.index[-1]
    prev_c = float(crash_h1["close"].iloc[-1])
    crash_row = pd.DataFrame(
        {"open": [0.1], "high": [prev_c], "low": [0.1], "close": [0.1], "volume": [1000.0]},
        index=[last_ts + pd.Timedelta(hours=1)],
    )
    crash_h1 = pd.concat([crash_h1, crash_row])

    seeded = json.loads(state_p.read_text(encoding="utf-8"))
    for b in seeded["modes"]["short_h1"]["by_asset"]["BTC"]["bots"]:
        b["status"] = "ACTIVE"
        b["position"] = "LONG"
        b["cash_balance"] = 10_000.0
        b["equity"] = 10_000.0
        b["entry_price"] = prev_c
    seeded["modes"]["short_h1"]["last_processed_bar_utc"]["BTC"] = last_ts.strftime("%Y-%m-%dT%H:%M:%SZ")
    state_p.write_text(json.dumps(seeded), encoding="utf-8")

    st4 = lbl.advance_dual_bot_league({"BTC": crash_h1}, {"BTC": df_d1}, state_path=state_p)
    liq = [b for b in st4["modes"]["short_h1"]["by_asset"]["BTC"]["bots"] if b["status"] == "LIQUIDATED"]
    assert len(liq) == 50
    assert all(b["equity"] == 0.0 and b["momentum_tag_th"] == "💀 พอร์ตแตก" for b in liq)


def test_dual_bot_league_live_files_and_api_v1_zero_secrets() -> None:
    targets = [
        ROOT / "data" / "indicator_alerts" / "live_bot_league.json",
        ROOT / "api" / "v1" / "live_bots_summary.json",
    ]
    full_api = ROOT / "api" / "v1" / "live_bots.json"
    if full_api.exists():
        targets.append(full_api)
    for p in targets:
        assert p.exists(), f"Missing {p}"
        txt = p.read_text(encoding="utf-8")
        assert "AQ.Ab8RN" not in txt
        assert "AAFDhz_" not in txt
        d = json.loads(txt)
        assert d["start_capital"] == 10_000.0
        assert d["n_indicators"] >= 50
        for mk in ("short_h1", "long_d1"):
            assert len(d["modes"][mk]["overall_leaderboard"]) == d["n_indicators"]
            if not d.get("summary_only"):
                assert d["modes"][mk]["by_asset"]
