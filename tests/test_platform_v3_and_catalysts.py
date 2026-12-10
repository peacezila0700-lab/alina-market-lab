"""Tests for ALINA Platform v3: 10 advanced causal indicators, Arena v2 (Elo/Tier/Monte Carlo),
Gemini News & VIP Catalyst Accuracy Ledger, and Unified API v1 export + Zero-Secret guard.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from my_indicators.advanced_quant_indicators import ADVANCED_QUANT_CLASSES
import scripts.news_catalyst_tracker as nct


def _synthetic_ohlcv(n: int = 160, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2025-01-01", periods=n, freq="D")
    rets = rng.normal(0.0008, 0.018, size=n)
    close = 100.0 * np.cumprod(1.0 + rets)
    open_ = np.roll(close, 1)
    open_[0] = close[0]
    high = np.maximum(open_, close) * (1.0 + rng.uniform(0.001, 0.015, size=n))
    low = np.minimum(open_, close) * (1.0 - rng.uniform(0.001, 0.015, size=n))
    vol = rng.uniform(1000, 5000, size=n)
    return pd.DataFrame({"open": open_, "high": high, "low": low, "close": close, "volume": vol}, index=idx)


def test_advanced_10_indicators_are_strictly_causal() -> None:
    """Truncation audit: modifying future bars must NEVER alter past signals."""
    df = _synthetic_ohlcv(160)
    cut = 110
    df_mod = df.copy()
    df_mod.iloc[cut:, df_mod.columns.get_loc("close")] *= 1.35
    df_mod.iloc[cut:, df_mod.columns.get_loc("high")] *= 1.35
    df_mod.iloc[cut:, df_mod.columns.get_loc("low")] *= 1.35

    for cls in ADVANCED_QUANT_CLASSES:
        s1 = pd.to_numeric(cls().compute(df)["signal"], errors="coerce").fillna(0.0).iloc[:cut]
        s2 = pd.to_numeric(cls().compute(df_mod)["signal"], errors="coerce").fillna(0.0).iloc[:cut]
        assert np.allclose(s1.to_numpy(), s2.to_numpy()), f"Look-ahead leak detected in {cls.name}!"


def test_catalyst_ledger_appends_and_grades_24h_claims(tmp_path: Path) -> None:
    ledger_p = tmp_path / "catalyst_ledger.json"
    old_ts = (datetime.now(timezone.utc) - timedelta(hours=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
    seed = {
        "schema_version": "1.0",
        "entries": [
            {
                "id": "seed1",
                "logged_utc": old_ts,
                "source_name": "Elon Musk",
                "source_type": "VIP",
                "asset": "BTC",
                "direction": "BULL",
                "headline_th": "Test VIP Bull claim",
                "entry_price": 80000.0,
                "grade_1d": None,
                "ret_1d_pct": None,
                "grade_5d": None,
                "ret_5d_pct": None,
            }
        ],
    }
    ledger_p.write_text(json.dumps(seed), encoding="utf-8")

    prices = {"BTC": {"price": 84000.0, "ret_1h_pct": 0.5, "ret_24h_pct": 5.0}}
    new_claims = [
        {"source_name": "CoinDesk", "source_type": "OUTLET", "asset": "BTC", "direction": "BEAR", "headline_th": "Rumor panic"}
    ]
    out = nct.update_and_grade_ledger(new_claims, prices, ledger_path=ledger_p)
    assert out["graded_this_run"] == 1
    assert out["added_this_run"] == 1
    e0 = next(e for e in out["entries"] if e["id"] == "seed1")
    assert e0["grade_1d"] == "HIT"
    assert e0["ret_1d_pct"] == 5.0
    lb = {r["source_name"]: r for r in out["source_accuracy_leaderboard"]}
    assert lb["Elon Musk"]["hit_rate_1d_pct"] == 100.0


def test_api_v1_endpoints_and_zero_secret_leak() -> None:
    api_dir = ROOT / "api" / "v1"
    for fname in ("overview.json", "arena.json", "catalysts.json", "quant_alpha.json", "ai_context.json"):
        p = api_dir / fname
        assert p.exists(), f"Missing {p}"
        txt = p.read_text(encoding="utf-8")
        assert "AQ.Ab8RN" not in txt
        assert "AAFDhz_" not in txt
        data = json.loads(txt)
        assert isinstance(data, dict)
    spec = (ROOT / "AI_STUDIO_API_SPEC.md").read_text(encoding="utf-8")
    assert "api/v1/arena.json" in spec
    assert "api/v1/catalysts.json" in spec
