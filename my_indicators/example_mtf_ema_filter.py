"""Example causal Multi-Timeframe (Weekly + Daily) indicator using pine_compat primitives."""
from __future__ import annotations

import numpy as np
import pandas as pd

from alina_indicator_harness.core import Indicator
from alina_indicator_harness.pine_compat import causal_mtf_resample, ta_ema


class CausalMTFWeeklyPullback(Indicator):
    """Trade Daily EMA momentum ONLY in the direction of the LAST CLOSED Weekly EMA trend.

    Uses `causal_mtf_resample(..., rule='W-FRI', ...)` which shifts weekly bars by +1 bar before
    forward-filling onto daily bars — guaranteeing zero Multi-Timeframe repainting in Gate 2.
    """

    name = "causal_mtf_weekly_ema"
    defaults = {"w_fast": 8, "w_slow": 21, "d_ema": 10}
    neighbourhood = {
        "w_fast": [5, 8, 13],
        "w_slow": [16, 21, 34],
        "d_ema": [5, 10, 20],
    }
    source = "ALINA porting example — zero-repaint MTF Weekly trend + Daily trigger"

    def compute(self, df: pd.DataFrame) -> pd.DataFrame:
        wf_n = int(self.params["w_fast"])
        ws_n = int(self.params["w_slow"])
        d_n = int(self.params["d_ema"])

        def _weekly_trend(w_df: pd.DataFrame) -> pd.DataFrame:
            wf = ta_ema(w_df["close"], wf_n)
            ws = ta_ema(w_df["close"], ws_n)
            return pd.DataFrame({"w_fast": wf, "w_slow": ws}, index=w_df.index)

        htf = causal_mtf_resample(df, "W-FRI", _weekly_trend)
        d_ema = ta_ema(df["close"], d_n)

        valid = htf["w_fast"].notna() & htf["w_slow"].notna() & d_ema.notna()
        bull = valid & (htf["w_fast"] > htf["w_slow"]) & (df["close"] > d_ema)
        bear = valid & (htf["w_fast"] < htf["w_slow"]) & (df["close"] < d_ema)
        sig = np.where(bull, 1.0, np.where(bear, -1.0, 0.0))

        return pd.DataFrame(
            {
                "w_fast": htf["w_fast"],
                "w_slow": htf["w_slow"],
                "d_ema": d_ema,
                "signal": sig,
            },
            index=df.index,
        )
