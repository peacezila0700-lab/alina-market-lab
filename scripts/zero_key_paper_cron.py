#!/usr/bin/env python3
"""ALINA Zero-Key Autonomous Paper Cron Engine (Phase 2 — Engine A Driven).

Runs completely key-free (public Binance Vision ticker + local home_bootstrap.json
+ Engine A live signals from `data/pro/core_engines.json`) in GitHub Actions
hourly/daily schedules or locally.

Upgrades in Phase 2:
- Uses `data-api.binance.vision` first (with `api.binance.com` fallback) to avoid
  HTTP 451 geo-blocks on US runners, and reads `home_bootstrap.json["quotes"]`.
- Preserves `peakEquityUsd`, `equityHistory` (cap 240), `closedTradesForProtections`
  (cap 120), and full structured `closedTradesJournal` (cap 200) across every run.
- Drives entries, vol-targeted sizing, ATR trailing stops, take-profit, and trend
  exits directly from Core Engine A (`data/pro/core_engines.json`).
- Tracks per-position `peakPx`, `maePct` (Max Adverse Excursion), and `mfePct`
  (Max Favorable Excursion) on every tick, and enforces drawdown kill-switch.
- Writes strict RFC 8259 JSON via `atomic_write_json` to:
    * data/paper_autonomous_state.json
    * api/v1/paper_autonomous_state.json
    * public/api/v1/paper_autonomous_state.json
"""
from __future__ import annotations

import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, safe_read_json

CRYPTO_ASSETS: frozenset[str] = frozenset({"BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"})
TRACKED_BOOTSTRAP_ASSETS: tuple[str, ...] = ("BTC", "ETH", "SOL", "GOLD", "SPY", "EURUSD", "NVDA")

MAX_AUDIT_TRAIL = 120
MAX_EQUITY_HISTORY = 240
MAX_CLOSED_PROTECTIONS = 120
MAX_CLOSED_JOURNAL = 200
STAGE2_TARGET_TRADES = 30
STAGE2_TARGET_DAYS = 30


def _now_dt() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso(dt: datetime | None = None) -> str:
    return (dt or _now_dt()).isoformat().replace("+00:00", "Z")


def _asset_friction(sym: str) -> tuple[float, float]:
    """Return (fee_bps_one_way, slippage_bps_one_way)."""
    if sym.upper() in CRYPTO_ASSETS:
        return 6.0, 4.0
    return 2.0, 2.0


def _default_state() -> dict[str, Any]:
    now = _now_iso()
    return {
        "updatedUtc": now,
        "startedUtc": now,
        "zeroKeyMode": True,
        "engineMode": "ENGINE_A_TREND_VOL",
        "equityUsd": 100000.0,
        "peakEquityUsd": 100000.0,
        "cashUsd": 100000.0,
        "unrealizedPnlUsd": 0.0,
        "dailyRealizedPnlUsd": 0.0,
        "dailyPnlDateUtc": _now_dt().strftime("%Y-%m-%d"),
        "realizedPnlUsd": 0.0,
        "totalFeesUsd": 0.0,
        "equityHistory": [],
        "closedTradesForProtections": [],
        "closedTradesJournal": [],
        "journalSummary": {
            "totalClosed": 0,
            "winRatePct": 0.0,
            "profitFactor": 0.0,
            "avgMaePct": 0.0,
            "avgMfePct": 0.0,
            "totalNetPnlUsd": 0.0,
            "totalFeesUsd": 0.0,
            "stage2Progress": {
                "closedTrades": 0,
                "targetTrades": STAGE2_TARGET_TRADES,
                "daysTracked": 0,
                "targetDays": STAGE2_TARGET_DAYS,
            },
        },
        "limits": {
            "maxOrderUsd": 25000.0,
            "maxDailyLossPct": 3.0,
            "maxAssetWeightPct": 25.0,
            "maxOrdersPerMin": 12,
            "killSwitchActive": False,
        },
        "positions": {},
        "autoPilot": {
            "enabled": True,
            "intervalSec": 3600,
            "strategy": "core_engine_a_trend_vol",
            "ticksCompleted": 0,
            "tradesExecuted": 0,
            "wins": 0,
            "losses": 0,
            "lastTickUtc": None,
            "lastTickNote": "Engine A Autonomous Paper Cron Initialized",
            "lastMarkPrices": {},
            "lastRegime": "UNKNOWN",
        },
        "auditTrail": [],
    }


def _load_state(state_path: Path) -> dict[str, Any]:
    base = _default_state()
    if not state_path.is_file():
        return base
    raw = safe_read_json(state_path, default=None)
    if not isinstance(raw, dict):
        return base

    for k in (
        "equityUsd",
        "peakEquityUsd",
        "cashUsd",
        "unrealizedPnlUsd",
        "dailyRealizedPnlUsd",
        "realizedPnlUsd",
        "totalFeesUsd",
    ):
        if isinstance(raw.get(k), (int, float)):
            base[k] = float(raw[k])

    for sk in ("startedUtc", "dailyPnlDateUtc", "engineMode"):
        if isinstance(raw.get(sk), str) and raw[sk]:
            base[sk] = raw[sk]

    if isinstance(raw.get("limits"), dict):
        base["limits"].update(raw["limits"])
    if isinstance(raw.get("positions"), dict):
        base["positions"] = dict(raw["positions"])
    if isinstance(raw.get("autoPilot"), dict):
        base["autoPilot"].update(raw["autoPilot"])
    if isinstance(raw.get("auditTrail"), list):
        base["auditTrail"] = list(raw["auditTrail"][:MAX_AUDIT_TRAIL])
    if isinstance(raw.get("equityHistory"), list):
        base["equityHistory"] = list(raw["equityHistory"][-MAX_EQUITY_HISTORY:])
    if isinstance(raw.get("closedTradesForProtections"), list):
        base["closedTradesForProtections"] = list(raw["closedTradesForProtections"][-MAX_CLOSED_PROTECTIONS:])
    if isinstance(raw.get("closedTradesJournal"), list):
        base["closedTradesJournal"] = list(raw["closedTradesJournal"][-MAX_CLOSED_JOURNAL:])

    # Ensure peakEquityUsd never falls below current equityUsd
    base["peakEquityUsd"] = max(float(base["peakEquityUsd"]), float(base["equityUsd"]))
    # Reset daily realized PnL on UTC day rollover
    today_utc = _now_dt().strftime("%Y-%m-%d")
    if base.get("dailyPnlDateUtc") != today_utc:
        base["dailyRealizedPnlUsd"] = 0.0
        base["dailyPnlDateUtc"] = today_utc
    return base


def _fetch_zero_key_markets(bootstrap_path: Path) -> list[dict[str, Any]]:
    markets: dict[str, dict[str, Any]] = {}
    if bootstrap_path.is_file():
        boot = safe_read_json(bootstrap_path, default={})
        if isinstance(boot, dict):
            quotes_map = boot.get("quotes") if isinstance(boot.get("quotes"), dict) else (boot.get("prices") or {})
            for sym, row in quotes_map.items():
                if not isinstance(row, dict):
                    continue
                s = str(sym).upper()
                px = float(row.get("price") or 0)
                chg_raw = row.get("chg_pct")
                if chg_raw is None:
                    chg_raw = row.get("chg24h") if row.get("chg24h") is not None else row.get("change_pct")
                chg = float(chg_raw or 0)
                if px > 0 and s in TRACKED_BOOTSTRAP_ASSETS:
                    markets[s] = {"symbol": s, "price": px, "change24hPct": chg, "source": "home_bootstrap"}

    # Free public Binance 24hr ticker (try data-api.binance.vision first to avoid HTTP 451 on US runners)
    hosts = [
        "https://data-api.binance.vision/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22%5D",
        "https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22%5D",
    ]
    for url in hosts:
        try:
            req = urllib.request.Request(
                url,
                headers={"Accept": "application/json", "User-Agent": "alina-zero-key-cron/2.0"},
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                arr = json.loads(resp.read().decode("utf-8"))
                if isinstance(arr, list) and arr:
                    for item in arr:
                        s = str(item.get("symbol") or "").replace("USDT", "").upper()
                        px = float(item.get("lastPrice") or 0)
                        chg = float(item.get("priceChangePercent") or 0)
                        if s and px > 0:
                            markets[s] = {
                                "symbol": s,
                                "price": px,
                                "change24hPct": chg,
                                "source": "binance_vision" if "vision" in url else "binance",
                            }
                    break
        except Exception:
            continue

    return list(markets.values())


def _append_audit(
    state: dict[str, Any],
    event_type: str,
    symbol: str,
    qty: float,
    price: float,
    summary: str,
    side: str | None = None,
) -> None:
    entry: dict[str, Any] = {
        "id": f"cron_{int(_now_dt().timestamp() * 1000)}_{len(state['auditTrail'])}",
        "ts": _now_iso(),
        "eventType": event_type,
        "venue": "local_paper",
        "symbol": symbol,
        "qty": round(qty, 6),
        "priceSnapshot": round(price, 4),
        "riskPassed": True,
        "summary": summary,
    }
    if side:
        entry["side"] = side
    state["auditTrail"].insert(0, entry)
    state["auditTrail"] = state["auditTrail"][:MAX_AUDIT_TRAIL]


def _hours_since(iso_str: str | None, now_dt: datetime) -> float:
    if not iso_str:
        return 0.0
    try:
        dt = datetime.fromisoformat(str(iso_str).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return max(0.0, (now_dt - dt).total_seconds() / 3600.0)
    except Exception:
        return 0.0


def _recompute_journal_summary(state: dict[str, Any], now_dt: datetime) -> dict[str, Any]:
    journal = state.get("closedTradesJournal") or []
    n = len(journal)
    if n > 0:
        pnls = [float(t.get("netPnlUsd", 0.0)) for t in journal]
        wins = [x for x in pnls if x > 0]
        losses = [abs(x) for x in pnls if x < 0]
        wr = len(wins) / n * 100.0
        pf = (sum(wins) / sum(losses)) if sum(losses) > 1e-9 else (10.0 if wins else 0.0)
        avg_mae = sum(float(t.get("maePct", 0.0)) for t in journal) / n
        avg_mfe = sum(float(t.get("mfePct", 0.0)) for t in journal) / n
        tot_net = sum(pnls)
    else:
        wr = 0.0
        pf = 0.0
        avg_mae = 0.0
        avg_mfe = 0.0
        tot_net = 0.0

    days_tracked = int(_hours_since(state.get("startedUtc"), now_dt) // 24)
    return {
        "totalClosed": n,
        "winRatePct": round(wr, 1),
        "profitFactor": round(min(pf, 99.0), 2),
        "avgMaePct": round(avg_mae, 2),
        "avgMfePct": round(avg_mfe, 2),
        "totalNetPnlUsd": round(tot_net, 2),
        "totalFeesUsd": round(float(state.get("totalFeesUsd", 0.0)), 2),
        "stage2Progress": {
            "closedTrades": n,
            "targetTrades": STAGE2_TARGET_TRADES,
            "daysTracked": days_tracked,
            "targetDays": STAGE2_TARGET_DAYS,
        },
    }


def run_zero_key_cron(
    root: Path = ROOT,
    prices_override: list[dict[str, Any]] | None = None,
    core_engines_override: dict[str, Any] | None = None,
    now_dt: datetime | None = None,
) -> dict[str, Any]:
    cur_dt = now_dt or _now_dt()
    now_s = _now_iso(cur_dt)

    state_path = root / "data" / "paper_autonomous_state.json"
    api_mirrors = [
        root / "api" / "v1" / "paper_autonomous_state.json",
        root / "public" / "api" / "v1" / "paper_autonomous_state.json",
    ]
    bootstrap_path = root / "api" / "v1" / "home_bootstrap.json"
    core_engines_path = root / "data" / "pro" / "core_engines.json"

    state = _load_state(state_path)
    markets = (
        list(prices_override)
        if prices_override is not None
        else _fetch_zero_key_markets(bootstrap_path)
    )
    marks = {str(m["symbol"]).upper(): float(m["price"]) for m in markets if float(m.get("price") or 0) > 0}

    core_doc = (
        core_engines_override
        if core_engines_override is not None
        else (safe_read_json(core_engines_path, default={}) or {})
    )
    ea_live = ((core_doc.get("engine_a") or {}).get("live_signals")) if isinstance(core_doc, dict) else None
    has_engine_a = isinstance(ea_live, dict) and isinstance(ea_live.get("assets"), dict) and bool(ea_live.get("assets"))
    live_assets: dict[str, Any] = ea_live.get("assets", {}) if has_engine_a else {}
    regime = str(ea_live.get("regime") or "UNKNOWN") if has_engine_a else "NO_ENGINE_A_FALLBACK"
    regime_scale = float(ea_live.get("regime_scale", 1.0)) if has_engine_a else 1.0

    ap = state["autoPilot"]
    lim = state["limits"]
    positions: dict[str, dict[str, Any]] = state["positions"]
    ap["strategy"] = "core_engine_a_trend_vol" if has_engine_a else "balanced_momentum_fallback"
    ap["lastRegime"] = regime
    ap.setdefault("lastMarkPrices", {}).update(marks)

    def _recompute_mtm() -> None:
        pos_val = 0.0
        unreal = 0.0
        for sym, pos in positions.items():
            px = float(ap["lastMarkPrices"].get(sym, pos.get("avgPrice", 0)))
            qty = float(pos.get("qty", 0))
            avg = float(pos.get("avgPrice", px))
            pos_val += qty * px
            u_pnl = (px - avg) * qty
            u_pct = ((px - avg) / avg * 100.0) if avg > 0 else 0.0
            pos["currentPrice"] = round(px, 4)
            pos["unrealizedPnlUsd"] = round(u_pnl, 2)
            pos["unrealizedPnlPct"] = round(u_pct, 2)
            unreal += u_pnl
        state["unrealizedPnlUsd"] = round(unreal, 2)
        state["equityUsd"] = round(float(state["cashUsd"]) + pos_val, 2)
        state["peakEquityUsd"] = round(max(float(state["peakEquityUsd"]), float(state["equityUsd"])), 2)

    _recompute_mtm()
    ap["ticksCompleted"] = int(ap.get("ticksCompleted", 0)) + 1
    ap["lastTickUtc"] = now_s

    # Portfolio Drawdown & Daily Loss Kill-Switch Check
    equity = max(1.0, float(state["equityUsd"]))
    peak_eq = max(equity, float(state["peakEquityUsd"]))
    dd_pct = ((peak_eq - equity) / peak_eq) * 100.0
    max_daily_loss_usd = equity * (float(lim.get("maxDailyLossPct", 3.0)) / 100.0)
    daily_loss_hit = float(state["dailyRealizedPnlUsd"]) <= -max_daily_loss_usd
    dd_kill_hit = dd_pct >= 18.0
    dd_half_hit = 12.0 <= dd_pct < 18.0
    kill_switch_scale = 0.0 if (dd_kill_hit or daily_loss_hit) else (0.5 if dd_half_hit else 1.0)

    if dd_kill_hit or daily_loss_hit:
        reason = f"DD {dd_pct:.1f}% >= 18%" if dd_kill_hit else f"Daily loss ${state['dailyRealizedPnlUsd']:.2f}"
        _append_audit(state, "RISK_GATE_PAUSE", "PORTFOLIO", 0.0, equity, f"Kill-Switch Pause: {reason}")

    actions = 0
    if ap.get("enabled", True) and not lim.get("killSwitchActive", False):
        # 1. Manage open positions: update MFE/MAE, ratchet ATR trailing stop, check exits
        for sym in list(positions.keys()):
            pos = positions[sym]
            px = float(marks.get(sym, 0))
            qty = float(pos.get("qty", 0))
            avg = float(pos.get("avgPrice", 0))
            if px <= 0 or qty <= 0 or avg <= 0:
                continue

            pnl_pct = ((px - avg) / avg) * 100.0
            prev_peak = float(pos.get("peakPx") or avg)
            peak_px = max(prev_peak, px)
            pos["peakPx"] = round(peak_px, 4)
            pos["mfePct"] = round(max(float(pos.get("mfePct") or 0.0), pnl_pct), 3)
            pos["maePct"] = round(min(float(pos.get("maePct") or 0.0), pnl_pct), 3)

            sig_info = live_assets.get(sym) if has_engine_a else None
            atr_val = float(sig_info.get("atr_14") or 0.0) if isinstance(sig_info, dict) else 0.0
            sl = float(pos.get("stopLossPrice") or avg * 0.95)
            tp = float(pos.get("takeProfitPrice") or avg * 1.08)

            # Ratchet ATR trailing stop strictly upward (never lower stop)
            if atr_val > 0:
                trail_sl = round(peak_px - 2.5 * atr_val, 4)
                if trail_sl > sl:
                    sl = trail_sl
                    pos["stopLossPrice"] = sl

            exit_reason: str | None = None
            if px <= sl:
                exit_reason = "ATR_TRAILING_STOP"
            elif px >= tp:
                exit_reason = "TAKE_PROFIT"
            elif has_engine_a and isinstance(sig_info, dict) and str(sig_info.get("action")) == "EXIT_FLAT":
                exit_reason = "ENGINE_A_TREND_EXIT"

            if exit_reason:
                fee_bps, slip_bps = _asset_friction(sym)
                fill_exit = round(px * (1.0 - slip_bps / 10000.0), 4)
                exit_fee = round(qty * fill_exit * (fee_bps / 10000.0), 4)
                entry_fee = float(pos.get("entryFeeUsd") or 0.0)
                total_trade_fee = round(entry_fee + exit_fee, 4)
                gross_pnl = (fill_exit - avg) * qty
                net_pnl = gross_pnl - total_trade_fee
                cost_basis = max(1e-9, qty * avg)
                net_pnl_pct = (net_pnl / cost_basis) * 100.0

                state["cashUsd"] = round(float(state["cashUsd"]) + qty * fill_exit - exit_fee, 2)
                state["dailyRealizedPnlUsd"] = round(float(state["dailyRealizedPnlUsd"]) + (gross_pnl - exit_fee), 2)
                state["realizedPnlUsd"] = round(float(state.get("realizedPnlUsd", 0.0)) + net_pnl, 2)
                state["totalFeesUsd"] = round(float(state.get("totalFeesUsd", 0.0)) + exit_fee, 4)

                if net_pnl >= 0:
                    ap["wins"] = int(ap.get("wins", 0)) + 1
                else:
                    ap["losses"] = int(ap.get("losses", 0)) + 1

                hold_hrs = round(_hours_since(pos.get("openedAt"), cur_dt), 2)
                trade_id = f"tr_{sym}_{int(cur_dt.timestamp() * 1000)}"
                state["closedTradesForProtections"].append(
                    {"symbol": sym, "pnlPct": round(net_pnl_pct, 3), "closedAt": now_s}
                )
                state["closedTradesForProtections"] = state["closedTradesForProtections"][-MAX_CLOSED_PROTECTIONS:]

                state["closedTradesJournal"].append(
                    {
                        "id": trade_id,
                        "symbol": sym,
                        "side": "LONG",
                        "engine": str(pos.get("engine") or "ENGINE_A_TREND_VOL"),
                        "entryTime": pos.get("openedAt"),
                        "exitTime": now_s,
                        "holdHours": hold_hrs,
                        "qty": round(qty, 6),
                        "expectedEntryPx": round(float(pos.get("expectedEntryPx") or avg), 4),
                        "fillEntryPx": round(avg, 4),
                        "expectedExitPx": round(px, 4),
                        "fillExitPx": fill_exit,
                        "slippageBps": round(slip_bps, 2),
                        "feeUsd": total_trade_fee,
                        "maePct": round(float(pos.get("maePct") or 0.0), 3),
                        "mfePct": round(float(pos.get("mfePct") or 0.0), 3),
                        "netPnlUsd": round(net_pnl, 2),
                        "netPnlPct": round(net_pnl_pct, 3),
                        "entryReason": str(pos.get("entryReason") or ""),
                        "regimeAtEntry": str(pos.get("regimeAtEntry") or "UNKNOWN"),
                        "exitReason": exit_reason,
                    }
                )
                state["closedTradesJournal"] = state["closedTradesJournal"][-MAX_CLOSED_JOURNAL:]

                del positions[sym]
                _append_audit(
                    state,
                    "ORDER_FILLED",
                    sym,
                    qty,
                    fill_exit,
                    f"CRON ({exit_reason} {net_pnl_pct:+.2f}%, MAE {pos['maePct']:.2f}% / MFE {pos['mfePct']:+.2f}%) · SELL {qty} {sym} @ ${fill_exit}",
                    side="SELL",
                )
                ap["tradesExecuted"] = int(ap.get("tradesExecuted", 0)) + 1
                actions += 1

        # 2. Open new positions driven by Engine A live signals (respecting kill-switch)
        _recompute_mtm()
        equity = max(1.0, float(state["equityUsd"]))
        max_order = float(lim.get("maxOrderUsd", 25000.0))
        max_wt_frac = float(lim.get("maxAssetWeightPct", 25.0)) / 100.0

        if kill_switch_scale > 0 and has_engine_a:
            for sym, sig_info in sorted(live_assets.items()):
                if sym in positions or sym not in marks:
                    continue
                action = str(sig_info.get("action") or "EXIT_FLAT")
                tw = float(sig_info.get("target_weight") or 0.0)
                if action not in ("BUY_TREND", "HOLD_TREND") or tw <= 0:
                    continue
                px = float(marks[sym])
                cash = float(state["cashUsd"])
                notional = min(
                    equity * tw * kill_switch_scale,
                    equity * max_wt_frac,
                    max_order,
                    cash * 0.95,
                )
                if notional < 25.0:
                    continue
                fee_bps, slip_bps = _asset_friction(sym)
                fill_entry = round(px * (1.0 + slip_bps / 10000.0), 4)
                decimals = 4 if sym in ("BTC", "ETH") else 2
                qty = round(notional / fill_entry, decimals)
                if qty <= 0:
                    continue
                entry_fee = round(qty * fill_entry * (fee_bps / 10000.0), 4)
                total_cost = qty * fill_entry + entry_fee
                if total_cost > cash:
                    continue

                atr_val = float(sig_info.get("atr_14") or 0.0)
                sl_px = float(sig_info.get("stop_loss_px") or 0.0)
                tp_px = float(sig_info.get("take_profit_px") or 0.0)
                if sl_px <= 0 or sl_px >= fill_entry:
                    sl_px = fill_entry - (2.5 * atr_val) if atr_val > 0 else fill_entry * 0.95
                if tp_px <= fill_entry:
                    tp_px = fill_entry + (4.0 * atr_val) if atr_val > 0 else fill_entry * 1.08

                state["cashUsd"] = round(cash - total_cost, 2)
                state["totalFeesUsd"] = round(float(state.get("totalFeesUsd", 0.0)) + entry_fee, 4)
                entry_reason = str(sig_info.get("reason_th") or f"Engine A {action} (w={tw*100:.1f}%)")

                positions[sym] = {
                    "symbol": sym,
                    "qty": qty,
                    "avgPrice": fill_entry,
                    "expectedEntryPx": round(px, 4),
                    "entryFeeUsd": entry_fee,
                    "stopLossPrice": round(sl_px, 4),
                    "takeProfitPrice": round(tp_px, 4),
                    "peakPx": fill_entry,
                    "maePct": 0.0,
                    "mfePct": 0.0,
                    "engine": "ENGINE_A_TREND_VOL",
                    "entryReason": entry_reason,
                    "regimeAtEntry": regime,
                    "targetWeight": round(tw, 4),
                    "openedAt": now_s,
                }
                _append_audit(
                    state,
                    "ORDER_FILLED",
                    sym,
                    qty,
                    fill_entry,
                    f"ENGINE A ({action}, w={tw*100:.1f}%, SL ${sl_px:.2f}) · BUY {qty} {sym} @ ${fill_entry}",
                    side="BUY",
                )
                ap["tradesExecuted"] = int(ap.get("tradesExecuted", 0)) + 1
                actions += 1

    _recompute_mtm()

    # Append equity history point (deduplicate if < 5 min since previous point)
    eq_hist: list[dict[str, Any]] = state["equityHistory"]
    should_append = True
    if eq_hist:
        last_ts = eq_hist[-1].get("ts")
        if _hours_since(last_ts, cur_dt) < (5.0 / 60.0):
            should_append = False
    if should_append:
        eq_hist.append(
            {
                "ts": now_s,
                "equityUsd": state["equityUsd"],
                "cashUsd": state["cashUsd"],
                "openPositions": len(positions),
                "regime": regime,
            }
        )
        state["equityHistory"] = eq_hist[-MAX_EQUITY_HISTORY:]

    state["journalSummary"] = _recompute_journal_summary(state, cur_dt)
    ap["lastTickNote"] = (
        f"Engine A ({regime}, scale {regime_scale:.2f}x) สแกน {len(markets)} สินทรัพย์ · ออกไม้ {actions} รายการ"
        if actions > 0
        else f"Engine A ({regime}, scale {regime_scale:.2f}x) สแกน {len(markets)} สินทรัพย์ · อัปเดต MTM & ATR Stop เรียบร้อย"
    )
    _append_audit(state, "AUTOPILOT_TICK", "AUTO", actions, state["equityUsd"], ap["lastTickNote"])
    state["updatedUtc"] = now_s

    for out_path in [state_path, *api_mirrors]:
        atomic_write_json(out_path, state, indent=2, keep_backup=False)

    return state


if __name__ == "__main__":
    res = run_zero_key_cron()
    print(
        f"[zero_key_paper_cron] OK equity=${res['equityUsd']:.2f} "
        f"positions={len(res['positions'])} closed_journal={len(res['closedTradesJournal'])} "
        f"ticks={res['autoPilot']['ticksCompleted']} mode={res['engineMode']}"
    )
