"""Gate 4: Strictly causal next-bar-open execution backtester with realistic friction costs."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from .core import periods_per_year


@dataclass
class CostModel:
    spread_bps: float = 2.0
    slippage_bps_per_side: float = 1.0
    commission_bps_per_side: float = 1.0
    funding_annual_bps: float = 0.0
    short_borrow_annual_bps: float = 50.0
    allow_short: bool = True

    @property
    def one_way_cost(self) -> float:
        return (self.spread_bps / 2.0 + self.slippage_bps_per_side + self.commission_bps_per_side) / 1e4

    def scaled(self, mult: float) -> "CostModel":
        return CostModel(
            spread_bps=self.spread_bps * mult,
            slippage_bps_per_side=self.slippage_bps_per_side * mult,
            commission_bps_per_side=self.commission_bps_per_side * mult,
            funding_annual_bps=self.funding_annual_bps * mult,
            short_borrow_annual_bps=self.short_borrow_annual_bps * mult,
            allow_short=self.allow_short,
        )


ASSET_CLASS_MAP: dict[str, str] = {
    "SPY": "index",
    "SP500": "index",
    "NASDAQ100": "index",
    "DAX": "index",
    "FTSE": "index",
    "NIKKEI": "index",
    "HSI": "index",
    "SET_TH": "index",
    "VIXY": "index",
    "BTC": "crypto",
    "ETH": "crypto",
    "EURUSD": "fx",
    "GBPUSD": "fx",
    "USDJPY": "fx",
    "AUDUSD": "fx",
    "USDCAD": "fx",
    "EURGBP": "fx",
    "DXY": "fx",
    "GOLD": "metal",
    "SILVER": "metal",
    "COPPER": "metal",
    "PLATINUM": "metal",
    "WTI": "energy",
    "NATGAS": "energy",
    "TLT": "bond",
    "IEF": "bond",
    "CORN": "ag",
    "WHEAT": "ag",
}

ASSET_COST_PRESETS: dict[str, dict[str, float]] = {
    "index": {"spread_bps": 1.5, "slippage_bps_per_side": 1.0, "commission_bps_per_side": 0.5, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 50.0},
    "crypto": {"spread_bps": 5.0, "slippage_bps_per_side": 3.0, "commission_bps_per_side": 4.0, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 300.0},
    "fx": {"spread_bps": 1.2, "slippage_bps_per_side": 0.8, "commission_bps_per_side": 0.5, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 0.0},
    "metal": {"spread_bps": 3.0, "slippage_bps_per_side": 1.5, "commission_bps_per_side": 1.0, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 30.0},
    "energy": {"spread_bps": 5.0, "slippage_bps_per_side": 2.5, "commission_bps_per_side": 1.5, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 30.0},
    "bond": {"spread_bps": 1.5, "slippage_bps_per_side": 1.0, "commission_bps_per_side": 0.5, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 30.0},
    "ag": {"spread_bps": 6.0, "slippage_bps_per_side": 3.0, "commission_bps_per_side": 1.5, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 30.0},
    "default": {"spread_bps": 2.0, "slippage_bps_per_side": 1.0, "commission_bps_per_side": 1.0, "funding_annual_bps": 0.0, "short_borrow_annual_bps": 50.0},
}


def cost_model_for_preset(preset: str, allow_short: bool = True) -> CostModel:
    """Return a calibrated CostModel for an asset class preset name."""
    cfg = ASSET_COST_PRESETS.get(preset.lower().strip(), ASSET_COST_PRESETS["default"])
    return CostModel(allow_short=allow_short, **cfg)


def cost_model_for_symbol(symbol: str, allow_short: bool = True) -> CostModel:
    """Infer asset class from symbol name and return realistic CostModel."""
    sym_u = symbol.strip().upper()
    preset = ASSET_CLASS_MAP.get(sym_u, "default")
    return cost_model_for_preset(preset, allow_short=allow_short)


def compute_returns_from_positions(
    pos: np.ndarray,
    open_ret: np.ndarray,
    cost_model: CostModel,
    ppy: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Given held positions pos[k] and open-to-open returns open_ret[k], return (gross, net, turnover)."""
    prev_pos = np.concatenate([[0.0], pos[:-1]]) if len(pos) > 1 else np.zeros_like(pos)
    turnover = np.abs(pos - prev_pos)
    tx_cost = turnover * cost_model.one_way_cost
    carry_cost = (
        np.abs(pos) * cost_model.funding_annual_bps
        + np.maximum(0.0, -pos) * cost_model.short_borrow_annual_bps
    ) / 1e4 / max(ppy, 1.0)
    gross = pos * open_ret
    net = gross - tx_cost - carry_cost
    return gross, net, turnover


def _compute_trade_stats(pos_arr: np.ndarray, net_arr: np.ndarray) -> dict[str, Any]:
    """Extract discrete same-sign position episodes and compute trade-level statistics."""
    trades: list[tuple[float, int]] = []
    n = len(pos_arr)
    i = 0
    while i < n:
        p = float(pos_arr[i])
        if p == 0.0:
            i += 1
            continue
        sign_p = 1.0 if p > 0.0 else -1.0
        eq = 1.0
        bars = 0
        j = i
        while j < n:
            pj = float(pos_arr[j])
            if pj == 0.0 or (1.0 if pj > 0.0 else -1.0) != sign_p:
                break
            eq *= max(1e-9, 1.0 + float(net_arr[j]))
            bars += 1
            j += 1
        trades.append(((eq - 1.0) * 100.0, bars))
        i = j

    if not trades:
        return {
            "n_trades": 0,
            "trade_win_rate_pct": 0.0,
            "avg_trade_net_pct": 0.0,
            "avg_hold_bars": 0.0,
            "max_consecutive_losses": 0,
            "trade_profit_factor": 0.0,
        }

    rets = np.array([t[0] for t in trades], dtype=float)
    holds = np.array([t[1] for t in trades], dtype=float)
    wins = float(np.sum(rets[rets > 0.0]))
    losses = float(-np.sum(rets[rets < 0.0]))
    t_pf = float(wins / losses) if losses > 1e-12 else (99.0 if wins > 0 else 0.0)

    max_consec = 0
    cur_consec = 0
    for r in rets:
        if r <= 0.0:
            cur_consec += 1
            if cur_consec > max_consec:
                max_consec = cur_consec
        else:
            cur_consec = 0

    return {
        "n_trades": int(len(trades)),
        "trade_win_rate_pct": round(float(100.0 * np.mean(rets > 0.0)), 2),
        "avg_trade_net_pct": round(float(np.mean(rets)), 4),
        "avg_hold_bars": round(float(np.mean(holds)), 2),
        "max_consecutive_losses": int(max_consec),
        "trade_profit_factor": round(t_pf, 3),
    }


def sharpe_of(returns: np.ndarray, ppy: float) -> float:
    if len(returns) < 2:
        return 0.0
    sd = float(np.std(returns, ddof=1))
    if sd <= 1e-12:
        return 0.0
    return float(np.mean(returns) / sd * np.sqrt(ppy))


def _cagr_pct(returns: np.ndarray, ppy: float) -> float:
    if len(returns) == 0:
        return 0.0
    if np.any(returns <= -1.0):
        return -100.0
    log_eq = float(np.sum(np.log1p(returns)))
    years = len(returns) / max(ppy, 1.0)
    if years <= 0:
        return 0.0
    return float((np.expm1(np.clip(log_eq / years, -20.0, 20.0))) * 100.0)


def _max_dd_pct(returns: np.ndarray) -> float:
    if len(returns) == 0:
        return 0.0
    eq = np.cumprod(np.maximum(1e-12, 1.0 + returns))
    peak = np.maximum.accumulate(np.concatenate([[1.0], eq]))[1:]
    dd = (eq / peak - 1.0) * 100.0
    return float(np.min(dd))


def _sortino(returns: np.ndarray, ppy: float) -> float:
    if len(returns) < 2:
        return 0.0
    dn = returns[returns < 0.0]
    if len(dn) == 0:
        return 0.0 if float(np.mean(returns)) <= 0 else 99.0
    dd_std = float(np.sqrt(np.mean(dn * dn)))
    if dd_std <= 1e-12:
        return 0.0
    return float(np.mean(returns) / dd_std * np.sqrt(ppy))


def run_backtest(
    df: pd.DataFrame,
    signal: pd.Series,
    cost_model: CostModel | None = None,
    ppy: float | None = None,
) -> dict[str, Any]:
    """Execute signal[t] at open[t+1], earning open[t+2]/open[t+1] - 1 over bars 1..N-2."""
    cm = cost_model or CostModel()
    bars_per_year = float(ppy) if ppy is not None else periods_per_year(df.index)

    sig = pd.to_numeric(signal.reindex(df.index), errors="coerce").fillna(0.0).to_numpy(dtype=float)
    if not cm.allow_short:
        sig = np.clip(sig, 0.0, 1.0)
    else:
        sig = np.clip(sig, -1.0, 1.0)

    opens = df["open"].to_numpy(dtype=float)
    if len(df) < 3:
        empty = pd.Series(dtype=float)
        return {
            "metrics": {
                "n_bars": 0,
                "n_round_trips": 0.0,
                "exposure_pct": 0.0,
                "gross_sharpe": 0.0,
                "net_sharpe": 0.0,
                "net_sharpe_2x_cost": 0.0,
                "sortino": 0.0,
                "gross_cagr_pct": 0.0,
                "net_cagr_pct": 0.0,
                "max_dd_pct": 0.0,
                "calmar": 0.0,
                "profit_factor": 0.0,
                "win_rate_pct": 0.0,
                "cost_drag_annual_bps": 0.0,
                "cost_coverage_ratio": 0.0,
                "bh_sharpe": 0.0,
                "bh_cagr_pct": 0.0,
                "bh_max_dd_pct": 0.0,
                "n_trades": 0,
                "trade_win_rate_pct": 0.0,
                "avg_trade_net_pct": 0.0,
                "avg_hold_bars": 0.0,
                "max_consecutive_losses": 0,
                "trade_profit_factor": 0.0,
            },
            "net_ret": empty,
            "gross_ret": empty,
            "pos": empty,
            "open_ret": empty,
            "turnover": empty,
        }

    # Signal at close[t] enters position held starting at open[t+1] until open[t+2]
    eval_idx = df.index[1:-1]
    pos_arr = sig[:-2]
    open_ret_arr = opens[2:] / opens[1:-1] - 1.0

    gross_arr, net_arr, turn_arr = compute_returns_from_positions(pos_arr, open_ret_arr, cm, bars_per_year)
    _, net_2x_arr, _ = compute_returns_from_positions(pos_arr, open_ret_arr, cm.scaled(2.0), bars_per_year)

    net_cagr = _cagr_pct(net_arr, bars_per_year)
    max_dd = _max_dd_pct(net_arr)
    calmar = float(net_cagr / abs(max_dd)) if max_dd < -1e-9 else 0.0

    active = pos_arr != 0.0
    wins = float(np.sum(net_arr[net_arr > 0.0]))
    losses = float(-np.sum(net_arr[net_arr < 0.0]))
    pf = float(wins / losses) if losses > 1e-12 else (99.0 if wins > 0 else 0.0)
    win_rate = float(100.0 * np.mean(net_arr[active] > 0.0)) if active.any() else 0.0

    total_cost_arr = gross_arr - net_arr
    mean_gross = float(np.mean(gross_arr))
    mean_cost = float(np.mean(total_cost_arr))
    cost_drag_ann_bps = float(mean_cost * bars_per_year * 1e4)
    cost_cov = float(mean_gross / mean_cost) if mean_cost > 1e-12 else (99.0 if mean_gross > 0 else 0.0)
    trade_stats = _compute_trade_stats(pos_arr, net_arr)

    metrics = {
        "n_bars": int(len(eval_idx)),
        "n_round_trips": round(float(np.sum(turn_arr) / 2.0), 2),
        "exposure_pct": round(float(100.0 * np.mean(active)), 2),
        "gross_sharpe": round(sharpe_of(gross_arr, bars_per_year), 4),
        "net_sharpe": round(sharpe_of(net_arr, bars_per_year), 4),
        "net_sharpe_2x_cost": round(sharpe_of(net_2x_arr, bars_per_year), 4),
        "sortino": round(_sortino(net_arr, bars_per_year), 4),
        "gross_cagr_pct": round(_cagr_pct(gross_arr, bars_per_year), 2),
        "net_cagr_pct": round(net_cagr, 2),
        "max_dd_pct": round(max_dd, 2),
        "calmar": round(calmar, 3),
        "profit_factor": round(pf, 3),
        "win_rate_pct": round(win_rate, 2),
        "cost_drag_annual_bps": round(cost_drag_ann_bps, 2),
        "cost_coverage_ratio": round(cost_cov, 3),
        "bh_sharpe": round(sharpe_of(open_ret_arr, bars_per_year), 4),
        "bh_cagr_pct": round(_cagr_pct(open_ret_arr, bars_per_year), 2),
        "bh_max_dd_pct": round(_max_dd_pct(open_ret_arr), 2),
        **trade_stats,
    }

    return {
        "metrics": metrics,
        "net_ret": pd.Series(net_arr, index=eval_idx, name="net_ret"),
        "gross_ret": pd.Series(gross_arr, index=eval_idx, name="gross_ret"),
        "pos": pd.Series(pos_arr, index=eval_idx, name="pos"),
        "open_ret": pd.Series(open_ret_arr, index=eval_idx, name="open_ret"),
        "turnover": pd.Series(turn_arr, index=eval_idx, name="turnover"),
    }
