#!/usr/bin/env python3
"""ALINA Zero-Key Autonomous Paper Cron Engine.

Runs completely key-free (public Binance ticker + local home_bootstrap.json)
in GitHub Actions hourly/daily schedules or locally. Advances mark-to-market PnL,
checks Stop-Loss / Take-Profit exits, opens disciplined positions within Risk
Gate limits, and writes persistent state to:
  - data/paper_autonomous_state.json
  - api/v1/paper_autonomous_state.json
  - public/api/v1/paper_autonomous_state.json
"""
from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
STATE_PATH = ROOT / "data" / "paper_autonomous_state.json"
API_MIRRORS = [
    ROOT / "api" / "v1" / "paper_autonomous_state.json",
    ROOT / "public" / "api" / "v1" / "paper_autonomous_state.json",
]
BOOTSTRAP_PATH = ROOT / "api" / "v1" / "home_bootstrap.json"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _default_state() -> dict[str, Any]:
    return {
        "updatedUtc": _now_iso(),
        "zeroKeyMode": True,
        "equityUsd": 100000.0,
        "cashUsd": 100000.0,
        "unrealizedPnlUsd": 0.0,
        "dailyRealizedPnlUsd": 0.0,
        "limits": {
            "maxOrderUsd": 15000.0,
            "maxDailyLossPct": 3.0,
            "maxAssetWeightPct": 25.0,
            "maxOrdersPerMin": 12,
            "killSwitchActive": False,
        },
        "positions": {},
        "autoPilot": {
            "enabled": True,
            "intervalSec": 60,
            "strategy": "balanced_momentum",
            "ticksCompleted": 0,
            "tradesExecuted": 0,
            "wins": 0,
            "losses": 0,
            "lastTickUtc": None,
            "lastTickNote": "Zero-Key Autonomous Cron Initialized",
            "lastMarkPrices": {},
        },
        "auditTrail": [],
    }


def _load_state() -> dict[str, Any]:
    base = _default_state()
    if not STATE_PATH.is_file():
        return base
    try:
        raw = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            for k in ("equityUsd", "cashUsd", "unrealizedPnlUsd", "dailyRealizedPnlUsd"):
                if isinstance(raw.get(k), (int, float)):
                    base[k] = float(raw[k])
            if isinstance(raw.get("limits"), dict):
                base["limits"].update(raw["limits"])
            if isinstance(raw.get("positions"), dict):
                base["positions"] = raw["positions"]
            if isinstance(raw.get("autoPilot"), dict):
                base["autoPilot"].update(raw["autoPilot"])
            if isinstance(raw.get("auditTrail"), list):
                base["auditTrail"] = raw["auditTrail"][:120]
    except Exception:
        pass
    return base


def _fetch_zero_key_markets() -> list[dict[str, Any]]:
    markets: dict[str, dict[str, Any]] = {}
    if BOOTSTRAP_PATH.is_file():
        try:
            boot = json.loads(BOOTSTRAP_PATH.read_text(encoding="utf-8"))
            for sym, row in (boot.get("prices") or {}).items():
                s = str(sym).upper()
                px = float(row.get("price") or 0)
                chg = float(row.get("chg24h") if row.get("chg24h") is not None else (row.get("change_pct") or 0))
                if px > 0 and s in ("BTC", "ETH", "SOL", "GOLD", "SPY", "NVDA"):
                    markets[s] = {"symbol": s, "price": px, "change24hPct": chg}
        except Exception:
            pass

    # Live free public Binance 24hr ticker (zero keys required)
    try:
        url = "https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22%5D"
        req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "alina-zero-key-cron/1.0"})
        with urllib.request.urlopen(req, timeout=5) as resp:
            arr = json.loads(resp.read().decode("utf-8"))
            if isinstance(arr, list):
                for item in arr:
                    s = str(item.get("symbol") or "").replace("USDT", "").upper()
                    px = float(item.get("lastPrice") or 0)
                    chg = float(item.get("priceChangePercent") or 0)
                    if s and px > 0:
                        markets[s] = {"symbol": s, "price": px, "change24hPct": chg}
    except Exception:
        pass

    return list(markets.values())


def _append_audit(state: dict[str, Any], event_type: str, symbol: str, qty: float, price: float, summary: str, side: str | None = None) -> None:
    entry: dict[str, Any] = {
        "id": f"cron_{int(datetime.now(timezone.utc).timestamp() * 1000)}",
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
    state["auditTrail"] = state["auditTrail"][:120]


def run_zero_key_cron() -> dict[str, Any]:
    state = _load_state()
    markets = _fetch_zero_key_markets()
    marks = {m["symbol"]: m["price"] for m in markets}

    ap = state["autoPilot"]
    lim = state["limits"]
    positions: dict[str, dict[str, Any]] = state["positions"]
    ap.setdefault("lastMarkPrices", {}).update(marks)

    # 1. Recompute mark-to-market
    def _recompute_mtm() -> None:
        pos_val = 0.0
        unreal = 0.0
        for sym, pos in positions.items():
            px = float(ap["lastMarkPrices"].get(sym, pos.get("avgPrice", 0)))
            qty = float(pos.get("qty", 0))
            avg = float(pos.get("avgPrice", px))
            pos_val += qty * px
            unreal += (px - avg) * qty
        state["unrealizedPnlUsd"] = round(unreal, 2)
        state["equityUsd"] = round(float(state["cashUsd"]) + pos_val, 2)

    _recompute_mtm()
    ap["ticksCompleted"] = int(ap.get("ticksCompleted", 0)) + 1
    ap["lastTickUtc"] = _now_iso()

    actions = 0
    if ap.get("enabled", True) and not lim.get("killSwitchActive", False):
        # 2. Check SL/TP on open positions
        for sym in list(positions.keys()):
            pos = positions[sym]
            px = float(marks.get(sym, 0))
            qty = float(pos.get("qty", 0))
            avg = float(pos.get("avgPrice", 0))
            if px <= 0 or qty <= 0 or avg <= 0:
                continue
            pnl_pct = ((px - avg) / avg) * 100.0
            sl = float(pos.get("stopLossPrice") or avg * 0.975)
            tp = float(pos.get("takeProfitPrice") or avg * 1.045)
            if px <= sl or px >= tp:
                fill = round(px * 0.9995, 4)
                fee = round(qty * fill * 0.0004, 4)
                realized = (fill - avg) * qty - fee
                state["cashUsd"] = round(float(state["cashUsd"]) + qty * fill - fee, 2)
                state["dailyRealizedPnlUsd"] = round(float(state["dailyRealizedPnlUsd"]) + realized, 2)
                if realized >= 0:
                    ap["wins"] = int(ap.get("wins", 0)) + 1
                else:
                    ap["losses"] = int(ap.get("losses", 0)) + 1
                del positions[sym]
                tag = "Auto Take-Profit" if px >= tp else "Auto Stop-Loss"
                _append_audit(
                    state,
                    "ORDER_FILLED",
                    sym,
                    qty,
                    fill,
                    f"CRON ({tag} {pnl_pct:+.2f}%) · FILLED SELL {qty} {sym} @ ${fill}",
                    side="SELL",
                )
                ap["tradesExecuted"] = int(ap.get("tradesExecuted", 0)) + 1
                actions += 1

        # 3. Disciplined entry if fewer than 3 open positions
        max_order = float(lim.get("maxOrderUsd", 15000.0))
        max_wt = float(lim.get("maxAssetWeightPct", 25.0))
        equity = max(1.0, float(state["equityUsd"]))
        cash = float(state["cashUsd"])
        budget = min(max_order * 0.65, equity * (max_wt / 100.0) * 0.6, cash * 0.25, 2500.0)
        if len(positions) < 3 and budget >= 150.0:
            ranked = sorted(
                [m for m in markets if m["symbol"] not in positions and m["price"] > 0],
                key=lambda x: x["change24hPct"],
                reverse=True,
            )
            for cand in ranked:
                if cand["change24hPct"] < 0.35:
                    continue
                sym = cand["symbol"]
                px = float(cand["price"])
                fill = round(px * 1.0005, 4)
                decimals = 4 if sym in ("BTC", "ETH") else 2
                qty = round(budget / fill, decimals)
                if qty <= 0:
                    continue
                fee = round(qty * fill * 0.0004, 4)
                state["cashUsd"] = round(cash - qty * fill - fee, 2)
                positions[sym] = {
                    "symbol": sym,
                    "qty": qty,
                    "avgPrice": fill,
                    "stopLossPrice": round(fill * 0.978, 2),
                    "takeProfitPrice": round(fill * 1.042, 2),
                    "openedAt": _now_iso(),
                }
                _append_audit(
                    state,
                    "ORDER_FILLED",
                    sym,
                    qty,
                    fill,
                    f"CRON Auto-Pilot (24h {cand['change24hPct']:+.2f}%) · FILLED BUY {qty} {sym} @ ${fill}",
                    side="BUY",
                )
                ap["tradesExecuted"] = int(ap.get("tradesExecuted", 0)) + 1
                actions += 1
                break

    _recompute_mtm()
    ap["lastTickNote"] = (
        f"GitHub Actions 24/7 สแกน {len(markets)} สินทรัพย์ · ออกไม้ {actions} รายการ (Zero-Key)"
        if actions > 0
        else f"GitHub Actions 24/7 สแกน {len(markets)} สินทรัพย์ · อัปเดต MTM เรียบร้อย (Zero-Key)"
    )
    _append_audit(state, "AUTOPILOT_TICK", "AUTO", actions, state["equityUsd"], ap["lastTickNote"])
    state["updatedUtc"] = _now_iso()

    payload = json.dumps(state, ensure_ascii=False, indent=2)
    for out_path in [STATE_PATH, *API_MIRRORS]:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = out_path.with_suffix(".json.tmp")
        tmp.write_text(payload, encoding="utf-8")
        tmp.replace(out_path)

    return state


if __name__ == "__main__":
    res = run_zero_key_cron()
    print(
        f"[zero_key_paper_cron] OK equity=${res['equityUsd']:.2f} "
        f"positions={len(res['positions'])} ticks={res['autoPilot']['ticksCompleted']}"
    )
