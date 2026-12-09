"""Indicator family taxonomy and strictly causal multi-indicator voting ensembles."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .core import Indicator
from .indicators import BUILTIN_REAL, REGISTRY

INDICATOR_FAMILIES: dict[str, str] = {
    "sma_cross": "trend",
    "ema_ribbon": "trend",
    "hma_slope": "trend",
    "supertrend": "trend",
    "ichimoku": "trend",
    "psar": "trend",
    "adx_di": "trend",
    "chandelier": "trend",
    "donchian": "trend",
    "heikin_ashi": "trend",
    "causal_swing_bos": "trend",
    "macd": "momentum",
    "rsi50": "momentum",
    "cci_zero": "momentum",
    "ttm_squeeze": "momentum",
    "rsi_revert": "mean_reversion",
    "bb_revert": "mean_reversion",
    "stoch_cross": "mean_reversion",
    "williams_r": "mean_reversion",
    "causal_rsi_div": "mean_reversion",
}


class VotingEnsembleIndicator(Indicator):
    """Causal consensus vote across multiple registered indicators with optional expanding vol-gate."""

    name = "voting_ensemble"
    defaults = {
        "members": "ema_ribbon,ichimoku,causal_swing_bos,ttm_squeeze,donchian",
        "min_agree": 0.60,
        "vol_gate_pct": 0.0,
    }
    neighbourhood = {"min_agree": [0.40, 0.50, 0.60, 0.80]}
    source = "ALINA causal consensus vote (Pass 1..20 aggregation + expanding vol gate)"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        raw_members = str(self.params.get("members", self.defaults["members"])).strip()
        if raw_members.upper() == "ALL":
            member_names = list(BUILTIN_REAL)
        else:
            member_names = [m.strip() for m in raw_members.split(",") if m.strip()]

        if not member_names:
            return pd.DataFrame({"vote": np.zeros(len(df)), "signal": np.zeros(len(df))}, index=df.index)

        sigs = []
        for name in member_names:
            if name not in REGISTRY:
                raise ValueError(f"Unknown member indicator '{name}' in VotingEnsembleIndicator")
            out = REGISTRY[name]().run(df)
            s = pd.to_numeric(out["signal"], errors="coerce").fillna(0.0).clip(-1.0, 1.0)
            sigs.append(s)

        mat = pd.concat(sigs, axis=1)
        vote = mat.mean(axis=1)
        thresh = float(self.params.get("min_agree", 0.60))
        sig = pd.Series(
            np.where(vote >= thresh, 1.0, np.where(vote <= -thresh, -1.0, 0.0)),
            index=df.index,
            dtype=float,
        )

        vol_gate = float(self.params.get("vol_gate_pct", 0.0))
        if 0.0 < vol_gate < 1.0:
            rv20 = df["close"].pct_change().rolling(20, min_periods=20).std().shift(1)
            q_hi = rv20.expanding(min_periods=60).quantile(vol_gate)
            gated_out = (rv20 > q_hi).fillna(False)
            sig = sig.where(~gated_out, 0.0)

        return pd.DataFrame({"vote": vote, "signal": sig.fillna(0.0)}, index=df.index)
