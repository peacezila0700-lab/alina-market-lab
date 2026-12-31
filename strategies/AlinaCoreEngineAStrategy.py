"""ALINA Core Engine A — Causal Freqtrade Strategy Export (Phase 4).

Mirrors `scripts/core_strategy_engine.py` Engine A on Daily (1d) timeframe:
  - Trend filter: EMA(20) > EMA(60)
  - Dual momentum confirmation: 20d return > 0 AND 60d return > 0
  - Risk management: ATR(14) * 2.5 causal trailing stop (`custom_stoploss`)
  - Position sizing: EWMA 20d Volatility Targeting (15% ann. target, cap 25%/asset)
  - Protections: CooldownPeriod, StoplossGuard, MaxDrawdown

Works natively inside Freqtrade AND compiles/runs cleanly without Freqtrade installed
(lightweight `IStrategy` stub fallback for CI syntax & DataFrame verification).
"""
from __future__ import annotations

import math
from datetime import datetime
from typing import Any

import numpy as np
import pandas as pd

try:
    from freqtrade.strategy import IStrategy  # type: ignore[import-not-found]
except ImportError:
    class IStrategy:  # Minimal standalone fallback for local/CI verification
        INTERFACE_VERSION = 3


class AlinaCoreEngineAStrategy(IStrategy):
    INTERFACE_VERSION = 3

    timeframe = "1d"
    can_short = False
    startup_candle_count = 65
    process_only_new_candles = True
    use_exit_signal = True
    exit_profit_only = False
    use_custom_stoploss = True

    # Fixed safety floor stop; dynamic ATR trailing stop handled in custom_stoploss()
    stoploss = -0.15
    minimal_roi = {"0": 10.0}  # Let trend winners run until EMA/momentum exit or trailing ATR stop

    # Core Engine A parameters
    fast_ema_period = 20
    slow_ema_period = 60
    breakout_lookback = 20
    mom_lookback = 60
    atr_period = 14
    atr_stop_mult = 2.5
    target_vol_ann = 0.15
    max_asset_weight = 0.25
    top_k = 3

    @property
    def protections(self) -> list[dict[str, Any]]:
        return [
            {
                "method": "CooldownPeriod",
                "stop_duration_candles": 2,
            },
            {
                "method": "StoplossGuard",
                "lookback_period_candles": 14,
                "trade_limit": 3,
                "stop_duration_candles": 3,
                "only_per_pair": False,
            },
            {
                "method": "MaxDrawdown",
                "lookback_period_candles": 60,
                "trade_limit": 5,
                "stop_duration_candles": 7,
                "max_allowed_drawdown": 0.18,
            },
        ]

    def populate_indicators(self, dataframe: pd.DataFrame, metadata: dict[str, Any] | None = None) -> pd.DataFrame:
        df = dataframe.copy()
        close = pd.to_numeric(df["close"], errors="coerce")
        high = pd.to_numeric(df["high"], errors="coerce")
        low = pd.to_numeric(df["low"], errors="coerce")
        prev_close = close.shift(1)

        df["ema_fast"] = close.ewm(span=self.fast_ema_period, adjust=False, min_periods=self.fast_ema_period).mean()
        df["ema_slow"] = close.ewm(span=self.slow_ema_period, adjust=False, min_periods=self.slow_ema_period).mean()

        tr = pd.concat(
            [
                high - low,
                (high - prev_close).abs(),
                (low - prev_close).abs(),
            ],
            axis=1,
        ).max(axis=1)
        df["atr_14"] = tr.ewm(alpha=1.0 / self.atr_period, adjust=False, min_periods=self.atr_period).mean()

        ret_1d = close.pct_change()
        df["ann_vol"] = (ret_1d.ewm(span=20, adjust=False, min_periods=20).std() * math.sqrt(365.0)).clip(lower=0.05)
        df["ret_mom"] = close / close.shift(self.mom_lookback) - 1.0
        df["ret_short"] = close / close.shift(self.breakout_lookback) - 1.0
        df["mom_score"] = (0.6 * df["ret_mom"] + 0.4 * df["ret_short"]) / df["ann_vol"]
        return df

    def populate_entry_trend(self, dataframe: pd.DataFrame, metadata: dict[str, Any] | None = None) -> pd.DataFrame:
        df = dataframe.copy()
        df["enter_long"] = 0
        cond = (
            (df["ema_fast"] > df["ema_slow"])
            & (df["ret_mom"] > 0.0)
            & (df["ret_short"] > 0.0)
        )
        df.loc[cond.fillna(False), "enter_long"] = 1
        df.loc[cond.fillna(False), "enter_tag"] = "engine_a_trend_mom"
        return df

    def populate_exit_trend(self, dataframe: pd.DataFrame, metadata: dict[str, Any] | None = None) -> pd.DataFrame:
        df = dataframe.copy()
        df["exit_long"] = 0
        cond = (df["ema_fast"] < df["ema_slow"]) | (df["ret_mom"] <= 0.0)
        df.loc[cond.fillna(False), "exit_long"] = 1
        df.loc[cond.fillna(False), "exit_tag"] = "engine_a_trend_exit"
        return df

    def custom_stake_amount(
        self,
        pair: str,
        current_time: datetime,
        current_rate: float,
        proposed_stake: float,
        min_stake: float | None,
        max_stake: float,
        leverage: float,
        entry_tag: str | None,
        side: str,
        **kwargs: Any,
    ) -> float:
        try:
            dp = getattr(self, "dp", None)
            if dp is not None:
                df, _ = dp.get_analyzed_dataframe(pair, self.timeframe)
                if df is not None and len(df) > 0 and "ann_vol" in df.columns:
                    vol = float(df["ann_vol"].iloc[-1])
                    if np.isfinite(vol) and vol > 0:
                        weight = min(self.max_asset_weight, (self.target_vol_ann / self.top_k) / max(vol, 0.05))
                        sized = max_stake * weight
                        floor = float(min_stake or 0.0)
                        return max(floor, min(max_stake, sized))
        except Exception:
            pass
        return min(proposed_stake, max_stake)

    def custom_stoploss(
        self,
        pair: str,
        trade: Any,
        current_time: datetime,
        current_rate: float,
        current_profit: float,
        after_fill: bool,
        **kwargs: Any,
    ) -> float:
        try:
            dp = getattr(self, "dp", None)
            if dp is not None and current_rate > 0:
                df, _ = dp.get_analyzed_dataframe(pair, self.timeframe)
                if df is not None and len(df) > 0 and "atr_14" in df.columns:
                    atr = float(df["atr_14"].iloc[-1])
                    if np.isfinite(atr) and atr > 0:
                        dist_pct = (self.atr_stop_mult * atr) / current_rate
                        return -max(0.02, min(0.20, dist_pct))
        except Exception:
            pass
        return self.stoploss
