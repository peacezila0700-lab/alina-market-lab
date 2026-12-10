#!/usr/bin/env python3
"""ALINA Indicator Arena — 24/7 Automated Zero-VPS Paper-Trading Lab for all 33 Indicators.

Runs every built-in classic indicator (20), famous TradingView indicator (8), and
Volume/Smart-Money indicator (5) with a virtual 10,000 THB account per asset using
strictly causal next-bar-open fills and realistic asset spread/slippage/commission.

Outputs `data/indicator_alerts/indicator_arena.json` for the ALINA Live PWA App so
the user can inspect:
  * Real-time 24/7 leaderboard (starting 10,000 THB -> current balance) vs Buy & Hold
  * Pros & Cons in plain Thai derived from actual trade behavior (trend vs chop, cost drag, DD, WR)
  * Exact BUY / SELL entry & exit markers on the price chart
  * Equity curve (10,000 THB) & full recent trade log
"""
from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol  # noqa: E402
from alina_indicator_harness.core import load_ohlc  # noqa: E402
from alina_indicator_harness.ensemble import INDICATOR_FAMILIES  # noqa: E402
from alina_indicator_harness.indicators import BUILTIN_REAL, REGISTRY  # noqa: E402
from my_indicators.advanced_quant_indicators import ADVANCED_QUANT_CLASSES  # noqa: E402
from my_indicators.famous_open_source_tv import FAMOUS_TV_CLASSES  # noqa: E402
from my_indicators.turbo_scalp_indicators import TURBO_SCALP_CLASSES  # noqa: E402
from my_indicators.volume_smart_money import VOLUME_SMART_MONEY_CLASSES  # noqa: E402

ARENA_ASSETS = [
    ("BTC", "BTC.csv"),
    ("ETH", "ETH.csv"),
    ("GOLD", "GOLD.csv"),
    ("SPY", "SPY.csv"),
    ("EURUSD", "EURUSD.csv"),
]

START_THB = 10_000.0
WINDOW_BARS = 180  # ~6-9 months of live-like paper trading window


def _all_arena_indicators() -> list[tuple[str, str, type]]:
    """Return list of (name, group, cls) for all 50 real causal indicators."""
    items: list[tuple[str, str, type]] = []
    for cls in TURBO_SCALP_CLASSES:
        items.append((cls.name, "⚡ ซิ่งถี่ 7", cls))
    for name in BUILTIN_REAL:
        items.append((name, "Classic 20", REGISTRY[name]))
    for cls in FAMOUS_TV_CLASSES:
        items.append((cls.name, "TV ดัง 8", cls))
    for cls in VOLUME_SMART_MONEY_CLASSES:
        items.append((cls.name, "Volume/SMC 5", cls))
    for cls in ADVANCED_QUANT_CLASSES:
        items.append((cls.name, "Quant/SMC 10", cls))
    return items


def _efficiency_ratio(close: pd.Series, n: int = 20) -> pd.Series:
    change = close.diff(n).abs()
    vol = close.diff().abs().rolling(n, min_periods=n).sum()
    return (change / vol.replace(0.0, np.nan)).fillna(0.0)


def _diagnose_pros_cons_th(
    *,
    net_ret_pct: float,
    bh_ret_pct: float,
    cost_drag_pct: float,
    max_dd_pct: float,
    win_rate_pct: float,
    profit_factor: float,
    n_trades: int,
    trend_ret_pct: float,
    chop_ret_pct: float,
    avg_hold_bars: float,
) -> tuple[list[str], list[str], str]:
    pros: list[str] = []
    cons: list[str] = []

    if net_ret_pct > bh_ret_pct + 2.0:
        pros.append(f"ชนะซื้อถือเฉย ๆ ({net_ret_pct:+.1f}% vs ซื้อถือ {bh_ret_pct:+.1f}%)")
    elif net_ret_pct > 0:
        pros.append(f"ทำกำไรสุทธิได้จริงหลังหักค่าคอม ({net_ret_pct:+.1f}%)")

    if trend_ret_pct > 5.0:
        pros.append(f"กินคำใหญ่ช่วงตลาดวิ่งเป็นเทรนด์ (ช่วงเทรนด์ {trend_ret_pct:+.1f}%)")
    if chop_ret_pct > 2.0:
        pros.append(f"รับมือตลาดออกข้างได้ดี (ช่วงไซด์เวย์ {chop_ret_pct:+.1f}%)")
    if max_dd_pct > -12.0:
        pros.append(f"คุมความเสี่ยงดี ลากขาดทุนสูงสุดแค่ {max_dd_pct:.1f}%")
    if win_rate_pct >= 55.0 and n_trades >= 4:
        pros.append(f"ความแม่นสูง (Win Rate {win_rate_pct:.0f}% จาก {n_trades} ไม้)")
    if profit_factor >= 1.5 and n_trades >= 3:
        pros.append(f"คุ้มค่าความเสี่ยง ได้มากกว่าเสีย (Profit Factor {profit_factor:.2f})")
    if n_trades <= 12 and n_trades > 0 and cost_drag_pct < 1.5:
        pros.append(f"เทรดไม่ถี่เกินไป ({n_trades} ไม้) ประหยัดค่าคอม/สเปรด")

    # Cons
    if chop_ret_pct < -5.0:
        cons.append(f"แพ้ตลาดออกข้าง โดนสัญญาณหลอกบ่อย (ช่วงไซด์เวย์ {chop_ret_pct:+.1f}%)")
    if trend_ret_pct < -5.0:
        cons.append(f"สวนเทรนด์หรือเข้าช้าช่วงตลาดวิ่งแรง (ช่วงเทรนด์ {trend_ret_pct:+.1f}%)")
    if cost_drag_pct >= 2.5:
        cons.append(f"เทรดถี่เกินไป ({n_trades} ไม้) ค่าคอม+สเปรดกินกำไรไป -{cost_drag_pct:.1f}%")
    if max_dd_pct <= -20.0:
        cons.append(f"โดนลากขาดทุนลึก ({max_dd_pct:.1f}%) เสี่ยงใจแตกถ้าใช้เงินจริง")
    if win_rate_pct < 42.0 and n_trades >= 5:
        cons.append(f"Win Rate ต่ำ ({win_rate_pct:.0f}%) ต้องทนแพ้ติดกันหลายไม้ได้")
    if net_ret_pct < bh_ret_pct - 5.0:
        cons.append(f"แพ้ซื้อถือเฉย ๆ อยู่ {net_ret_pct - bh_ret_pct:+.1f}%")
    if n_trades == 0:
        cons.append("แทบไม่เกิดสัญญาณในช่วงนี้เลย (0 ไม้)")

    if not pros:
        pros.append("สัญญาณตรงไปตรงมา ใช้ดูประกอบร่วมกับตัวอื่นได้")
    if not cons:
        cons.append("ยังต้องเก็บจำนวนไม้เพิ่มในอนาคตเพื่อยืนยันความนิ่ง")

    if net_ret_pct > max(0.0, bh_ret_pct) and max_dd_pct > -18.0:
        verdict = "🏆 ตัวเด่นของตลาดนี้ — กำไรชนะซื้อถือและคุมความเสี่ยงได้"
    elif net_ret_pct > 0 and chop_ret_pct < -4.0:
        verdict = "📈 ดีเฉพาะตอนมีเทรนด์ — ควรใช้คู่ตัวกรองไซด์เวย์"
    elif net_ret_pct > 0:
        verdict = "✅ พอทำกำไรได้ — แต่ยังต้องเทียบกับซื้อถือและค่าคอม"
    elif cost_drag_pct >= 3.0:
        verdict = "⚠️ แพ้เพราะเทรดถี่เกินไป — ค่าคอมกับสเปรดกินหมด"
    else:
        verdict = "🔴 ยังไม่เวิร์กในตลาดช่วงนี้ — ดูไว้เป็นตัวอย่างว่าทำไมห้ามเชื่ออินดิเคเตอร์ตัวเดียว"

    return pros[:3], cons[:3], verdict


def _simulate_indicator_on_asset(
    df_full: pd.DataFrame,
    sym: str,
    ind_name: str,
    ind_group: str,
    ind_cls: type,
    window_bars: int = WINDOW_BARS,
) -> dict[str, Any]:
    """Run causal next-bar-open simulation over the recent window_bars."""
    inst = ind_cls()
    out = inst.compute(df_full)
    sig_full = pd.to_numeric(out["signal"], errors="coerce").fillna(0.0).clip(-1.0, 1.0)
    # Discretize to -1 / 0 / +1
    sig_full = pd.Series(
        np.where(sig_full > 0.25, 1.0, np.where(sig_full < -0.25, -1.0, 0.0)),
        index=df_full.index,
    )

    er_full = _efficiency_ratio(df_full["close"], 20)
    # Slice evaluation window (keep full warmup before window!)
    n_total = len(df_full)
    start_idx = max(1, n_total - window_bars)
    df = df_full.iloc[start_idx:].copy()
    sig = sig_full.iloc[start_idx:].to_numpy(dtype=float)
    er = er_full.iloc[start_idx:].to_numpy(dtype=float)

    opens = df["open"].to_numpy(dtype=float)
    closes = df["close"].to_numpy(dtype=float)
    dates = [d.strftime("%Y-%m-%d") for d in df.index]

    cm = cost_model_for_symbol(sym, allow_short=True)
    one_way_cost = (cm.spread_bps / 2.0 + cm.slippage_bps_per_side + cm.commission_bps_per_side) / 10_000.0

    n = len(df)
    # Causal position executed at open[t] based on signal[t-1]
    pos = np.zeros(n, dtype=float)
    for t in range(1, n):
        pos[t] = sig[t - 1]

    eq_net = np.full(n, START_THB, dtype=float)
    eq_gross = np.full(n, START_THB, dtype=float)
    bh_eq = START_THB * (closes / max(closes[0], 1e-9))

    trend_log = 0.0
    chop_log = 0.0

    markers: list[list[Any]] = []
    trades: list[dict[str, Any]] = []
    open_trade: dict[str, Any] | None = None

    for t in range(1, n):
        prev_p = pos[t - 1]
        curr_p = pos[t]
        turnover = abs(curr_p - prev_p)

        # Record trade transitions at open[t]
        if curr_p != prev_p:
            exec_px = float(opens[t])
            if open_trade is not None:
                entry_px = open_trade["entry_px"]
                side_mult = 1.0 if open_trade["side"] == "LONG" else -1.0
                gross_r = side_mult * (exec_px / max(entry_px, 1e-9) - 1.0)
                cost_r = 2.0 * one_way_cost
                net_r = gross_r - cost_r
                trades.append({
                    "side": open_trade["side"],
                    "entry_date": open_trade["entry_date"],
                    "exit_date": dates[t],
                    "entry_px": round(entry_px, 4),
                    "exit_px": round(exec_px, 4),
                    "net_pct": round(net_r * 100.0, 2),
                    "cost_pct": round(cost_r * 100.0, 2),
                    "bars": int(t - open_trade["entry_idx"]),
                    "status": "CLOSED",
                })
                open_trade = None
            if curr_p != 0.0:
                side = "LONG" if curr_p > 0 else "SHORT"
                open_trade = {
                    "side": side,
                    "entry_date": dates[t],
                    "entry_px": exec_px,
                    "entry_idx": t,
                }
                markers.append([t, "BUY" if curr_p > 0 else "SELL", round(exec_px, 4)])
            else:
                markers.append([t, "EXIT", round(exec_px, 4)])

        # Close-to-close return scaled by position (standard bar accounting)
        bar_ret = (closes[t] / max(closes[t - 1], 1e-9)) - 1.0
        gross_bar = curr_p * bar_ret
        cost_bar = turnover * one_way_cost
        net_bar = gross_bar - cost_bar

        eq_gross[t] = eq_gross[t - 1] * max(0.01, 1.0 + gross_bar)
        eq_net[t] = eq_net[t - 1] * max(0.01, 1.0 + net_bar)

        lr = math.log(max(0.01, 1.0 + net_bar))
        if er[t] >= 0.30:
            trend_log += lr
        else:
            chop_log += lr

    # Mark-to-market open trade if still holding
    open_pnl_pct = 0.0
    if open_trade is not None:
        side_mult = 1.0 if open_trade["side"] == "LONG" else -1.0
        open_pnl_pct = (side_mult * (float(closes[-1]) / max(open_trade["entry_px"], 1e-9) - 1.0) - one_way_cost) * 100.0
        trades.append({
            "side": open_trade["side"],
            "entry_date": open_trade["entry_date"],
            "exit_date": "ถืออยู่",
            "entry_px": round(open_trade["entry_px"], 4),
            "exit_px": round(float(closes[-1]), 4),
            "net_pct": round(open_pnl_pct, 2),
            "cost_pct": round(one_way_cost * 100.0, 2),
            "bars": int((n - 1) - open_trade["entry_idx"]),
            "status": "OPEN",
        })

    # Compute summary stats
    net_ret_pct = (eq_net[-1] / START_THB - 1.0) * 100.0
    gross_ret_pct = (eq_gross[-1] / START_THB - 1.0) * 100.0
    cost_drag_pct = max(0.0, gross_ret_pct - net_ret_pct)
    bh_ret_pct = (bh_eq[-1] / START_THB - 1.0) * 100.0

    peak = np.maximum.accumulate(eq_net)
    dd = (eq_net / np.maximum(peak, 1e-9) - 1.0) * 100.0
    max_dd_pct = float(np.min(dd))

    closed = [tr for tr in trades if tr["status"] == "CLOSED"]
    wins = [tr["net_pct"] for tr in closed if tr["net_pct"] > 0]
    losses = [tr["net_pct"] for tr in closed if tr["net_pct"] <= 0]
    n_trades = len(closed)
    win_rate_pct = (len(wins) / n_trades * 100.0) if n_trades else 0.0
    sum_w = sum(wins)
    sum_l = abs(sum(losses))
    profit_factor = (sum_w / sum_l) if sum_l > 0 else (2.5 if sum_w > 0 else 0.0)
    avg_hold = float(np.mean([tr["bars"] for tr in closed])) if closed else 0.0

    trend_ret_pct = (math.exp(trend_log) - 1.0) * 100.0
    chop_ret_pct = (math.exp(chop_log) - 1.0) * 100.0

    pros_th, cons_th, verdict_th = _diagnose_pros_cons_th(
        net_ret_pct=net_ret_pct,
        bh_ret_pct=bh_ret_pct,
        cost_drag_pct=cost_drag_pct,
        max_dd_pct=max_dd_pct,
        win_rate_pct=win_rate_pct,
        profit_factor=profit_factor,
        n_trades=n_trades,
        trend_ret_pct=trend_ret_pct,
        chop_ret_pct=chop_ret_pct,
        avg_hold_bars=avg_hold,
    )

    # Anti-BS validation metrics:
    # 1) Block-bootstrap (block=2) 300-run 95th worst DD preserving serial losing-streak autocorrelation
    mc_worst_dd_95 = max_dd_pct
    if len(closed) >= 4:
        rng = np.random.default_rng(42)
        rets_arr = np.array([tr["net_pct"] / 100.0 for tr in closed], dtype=float)
        m_tr = len(rets_arr)
        block = 2
        blocks = [rets_arr[i:i + block] for i in range(0, m_tr - block + 1)] or [rets_arr]
        n_draw = max(1, math.ceil(m_tr / block))
        mc_dds = []
        for _ in range(300):
            chosen_idxs = rng.integers(0, len(blocks), size=n_draw)
            sample = np.concatenate([blocks[k] for k in chosen_idxs])[:m_tr]
            eq_mc = np.cumprod(np.maximum(0.05, 1.0 + sample))
            pk_mc = np.maximum.accumulate(eq_mc)
            mc_dds.append(float(np.min((eq_mc / np.maximum(pk_mc, 1e-9) - 1.0) * 100.0)))
        mc_worst_dd_95 = float(np.percentile(mc_dds, 5))

    # 2) Empirical 60-run permutation Monkey Baseline (preserves exact holding exposure & turnover cost)
    monkey_median_ret_pct = 0.0
    if n >= 10:
        pos_active = pos[1:]
        bar_rets_vec = (closes[1:] / np.maximum(closes[:-1], 1e-9)) - 1.0
        if np.any(pos_active != 0.0):
            rng_monkey = np.random.default_rng(77)
            split_pts = np.where(pos_active[1:] != pos_active[:-1])[0] + 1
            runs = np.split(pos_active, split_pts)
            monkey_rets: list[float] = []
            if len(runs) >= 3:
                run_idxs = np.arange(len(runs))
                for _ in range(60):
                    rng_monkey.shuffle(run_idxs)
                    perm_pos = np.concatenate([runs[k] for k in run_idxs])[:len(bar_rets_vec)]
                    perm_turn = np.abs(np.diff(np.insert(perm_pos, 0, 0.0)))
                    perm_net = perm_pos * bar_rets_vec - perm_turn * one_way_cost
                    monkey_rets.append((float(np.prod(np.maximum(0.01, 1.0 + perm_net))) - 1.0) * 100.0)
            else:
                turn_static = np.abs(np.diff(np.insert(pos_active, 0, 0.0)))
                blk = 5
                ret_blocks = [bar_rets_vec[i:i + blk] for i in range(0, len(bar_rets_vec) - blk + 1)] or [bar_rets_vec]
                n_rdraw = max(1, math.ceil(len(bar_rets_vec) / blk))
                for _ in range(60):
                    r_idxs = rng_monkey.integers(0, len(ret_blocks), size=n_rdraw)
                    perm_r = np.concatenate([ret_blocks[k] for k in r_idxs])[:len(bar_rets_vec)]
                    perm_net = pos_active * perm_r - turn_static * one_way_cost
                    monkey_rets.append((float(np.prod(np.maximum(0.01, 1.0 + perm_net))) - 1.0) * 100.0)
            monkey_median_ret_pct = round(float(np.median(monkey_rets)), 2)

    cost_2x_ret_pct = round(net_ret_pct - cost_drag_pct, 2)
    lev3x_liquidated = bool(max_dd_pct <= -33.0)
    beats_monkey = bool(net_ret_pct > monkey_median_ret_pct and net_ret_pct > 0.0)

    # Elo-like score (1000 baseline) and League Tier
    elo = 1000.0 + net_ret_pct * 4.5 + (win_rate_pct - 45.0) * 1.5 + max_dd_pct * 2.0 - cost_drag_pct * 3.0
    elo = max(700.0, min(1600.0, elo))
    if elo >= 1150 and beats_monkey:
        tier = "S"
    elif elo >= 1060 and net_ret_pct > 0:
        tier = "A"
    elif elo >= 980:
        tier = "B"
    elif elo >= 900:
        tier = "C"
    else:
        tier = "FAIL"

    curr_sig = float(sig[-1])
    curr_pos_lbl = "LONG" if curr_sig > 0 else ("SHORT" if curr_sig < 0 else "FLAT")

    return {
        "indicator": ind_name,
        "group": ind_group,
        "family": INDICATOR_FAMILIES.get(ind_name, "famous_tv" if "TV" in ind_group else "advanced_smc"),
        "tier": tier,
        "elo": round(elo, 1),
        "equity_end_thb": round(float(eq_net[-1]), 1),
        "net_ret_pct": round(net_ret_pct, 2),
        "gross_ret_pct": round(gross_ret_pct, 2),
        "cost_drag_pct": round(cost_drag_pct, 2),
        "cost_2x_ret_pct": cost_2x_ret_pct,
        "max_dd_pct": round(max_dd_pct, 2),
        "mc_worst_dd_95_pct": round(mc_worst_dd_95, 2),
        "lev3x_liquidated": lev3x_liquidated,
        "monkey_median_ret_pct": monkey_median_ret_pct,
        "beats_monkey": beats_monkey,
        "n_trades": n_trades,
        "win_rate_pct": round(win_rate_pct, 1),
        "profit_factor": round(min(profit_factor, 9.99), 2),
        "avg_hold_bars": round(avg_hold, 1),
        "trend_ret_pct": round(trend_ret_pct, 2),
        "chop_ret_pct": round(chop_ret_pct, 2),
        "current_pos": curr_pos_lbl,
        "open_pnl_pct": round(open_pnl_pct, 2),
        "pros_th": pros_th,
        "cons_th": cons_th,
        "verdict_th": verdict_th,
        "equity_curve": [round(float(x), 0) for x in eq_net],
        "markers": markers[-24:],
        "recent_trades": trades[-6:][::-1],
    }


def _append_forward_ledger(
    payload: dict[str, Any],
    ledger_path: Path = ROOT / "data" / "indicator_alerts" / "arena_forward_ledger.json",
) -> dict[str, Any]:
    """Maintain true append-only daily forward snapshot of the Arena (separate from backtest)."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if ledger_path.exists():
        try:
            ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            ledger = {"schema_version": "1.0", "days": []}
    else:
        ledger = {"schema_version": "1.0", "days": []}

    days: list[dict[str, Any]] = ledger.get("days") or []
    entry = {
        "date_utc": today,
        "top5": [
            {
                "indicator": r["indicator"],
                "tier": r["tier"],
                "elo": r["elo"],
                "mean_equity_thb": r["mean_equity_thb"],
                "mean_net_ret_pct": r["mean_net_ret_pct"],
            }
            for r in (payload.get("overall_leaderboard") or [])[:5]
        ],
        "btc_positions": {
            r["indicator"]: r["current_pos"]
            for r in ((payload.get("by_asset") or {}).get("BTC", {}).get("indicators") or [])[:15]
        },
    }
    if days and days[-1].get("date_utc") == today:
        days[-1] = entry
    else:
        days.append(entry)
    ledger["days"] = days[-365:]
    ledger["total_forward_days"] = len(ledger["days"])
    ledger_path.parent.mkdir(parents=True, exist_ok=True)
    ledger_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2), encoding="utf-8")
    return ledger


def build_arena(
    data_dir: Path = ROOT / "data" / "universe",
    out_path: Path = ROOT / "data" / "indicator_alerts" / "indicator_arena.json",
    window_bars: int = WINDOW_BARS,
) -> dict[str, Any]:
    indicators = _all_arena_indicators()
    by_asset: dict[str, Any] = {}
    agg: dict[str, list[dict[str, Any]]] = {name: [] for name, _, _ in indicators}
    meta_map = {name: grp for name, grp, _ in indicators}

    for sym, fname in ARENA_ASSETS:
        csv_p = data_dir / fname
        if not csv_p.exists():
            continue
        df_full = load_ohlc(csv_p)
        if len(df_full) < 60:
            continue
        start_idx = max(1, len(df_full) - window_bars)
        df_win = df_full.iloc[start_idx:]
        dates = [d.strftime("%Y-%m-%d") for d in df_win.index]
        closes = [round(float(c), 4) for c in df_win["close"].to_numpy(dtype=float)]
        bh_curve = [round(START_THB * (c / max(closes[0], 1e-9)), 0) for c in closes]
        bh_ret = round((bh_curve[-1] / START_THB - 1.0) * 100.0, 2)

        rows: list[dict[str, Any]] = []
        for ind_name, ind_group, ind_cls in indicators:
            try:
                res = _simulate_indicator_on_asset(df_full, sym, ind_name, ind_group, ind_cls, window_bars=window_bars)
                rows.append(res)
                agg[ind_name].append({"sym": sym, **res})
            except Exception:  # noqa: BLE001
                continue

        rows.sort(key=lambda r: r["equity_end_thb"], reverse=True)
        by_asset[sym] = {
            "symbol": sym,
            "n_bars": len(dates),
            "start_date": dates[0],
            "end_date": dates[-1],
            "last_close": closes[-1],
            "bh_end_thb": bh_curve[-1],
            "bh_ret_pct": bh_ret,
            "dates": dates,
            "closes": closes,
            "bh_curve": bh_curve,
            "indicators": rows,
        }

    overall: list[dict[str, Any]] = []
    for ind_name, rlist in agg.items():
        if not rlist:
            continue
        mean_eq = float(np.mean([r["equity_end_thb"] for r in rlist]))
        mean_ret = float(np.mean([r["net_ret_pct"] for r in rlist]))
        mean_dd = float(np.mean([r["max_dd_pct"] for r in rlist]))
        mean_wr = float(np.mean([r["win_rate_pct"] for r in rlist]))
        mean_elo = float(np.mean([r["elo"] for r in rlist]))
        tot_tr = int(sum(r["n_trades"] for r in rlist))
        best = max(rlist, key=lambda r: r["net_ret_pct"])
        worst = min(rlist, key=lambda r: r["net_ret_pct"])
        tier = "S" if mean_elo >= 1140 else ("A" if mean_elo >= 1050 else ("B" if mean_elo >= 980 else ("C" if mean_elo >= 900 else "FAIL")))
        overall.append({
            "indicator": ind_name,
            "group": meta_map[ind_name],
            "tier": tier,
            "elo": round(mean_elo, 1),
            "mean_equity_thb": round(mean_eq, 1),
            "mean_net_ret_pct": round(mean_ret, 2),
            "mean_max_dd_pct": round(mean_dd, 2),
            "mean_win_rate_pct": round(mean_wr, 1),
            "total_trades": tot_tr,
            "best_asset": best["sym"],
            "best_ret_pct": best["net_ret_pct"],
            "worst_asset": worst["sym"],
            "worst_ret_pct": worst["net_ret_pct"],
        })
    overall.sort(key=lambda r: r["elo"], reverse=True)

    payload = {
        "schema_version": "2.0",
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "start_thb": START_THB,
        "window_bars": window_bars,
        "n_indicators": len(overall),
        "assets": list(by_asset.keys()),
        "disclaimer": "PAPER / SIMULATION ONLY — ทดสอบพฤติกรรมอินดิเคเตอร์ด้วยเงินจำลอง ฿10,000 ไม่ใช่คำแนะนำซื้อขาย",
        "overall_leaderboard": overall,
        "by_asset": by_asset,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _append_forward_ledger(payload, out_path.parent / "arena_forward_ledger.json")
    return payload


def main() -> int:
    payload = build_arena()
    top = payload["overall_leaderboard"][:3]
    print(f"Indicator Arena built: {payload['n_indicators']} indicators across {len(payload['assets'])} assets")
    for i, r in enumerate(top, 1):
        print(f"  #{i} {r['indicator']} ({r['group']}): ฿{r['mean_equity_thb']:,.0f} ({r['mean_net_ret_pct']:+.2f}%) | Best {r['best_asset']} ({r['best_ret_pct']:+.1f}%)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
