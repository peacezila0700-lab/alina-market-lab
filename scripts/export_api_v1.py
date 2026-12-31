#!/usr/bin/env python3
"""ALINA Unified API v1 Exporter + Portfolio Risk Engine + Crypto Derivatives + AI Studio Spec.

Builds clean, CORS-ready static JSON endpoints on GitHub Pages (`api/v1/*.json`) and
`AI_STUDIO_API_SPEC.md` so any external frontend (e.g. Google AI Studio) can immediately
consume 100% live, verified ALINA quant data, 43-indicator Arena, and Gemini News/VIP audits.
"""
from __future__ import annotations

import json
import math
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.atomic_io import atomic_write_json, atomic_write_text, safe_read_json

API_DIR = ROOT / "api" / "v1"


def _load_json(path: Path) -> dict[str, Any]:
    data = safe_read_json(path, default={})
    return data if isinstance(data, dict) else {}


def _write_or_preserve_lkg(
    out_path: Path,
    payload: dict[str, Any],
    required_keys: tuple[str, ...] = (),
    now_iso: str = "",
) -> bool:
    """Write payload atomically if non-empty & valid; otherwise preserve Last-Known-Good file marked stale."""
    has_data = bool(payload) and all(bool(payload.get(k)) for k in required_keys)
    if has_data:
        atomic_write_json(out_path, payload, compact=True, keep_backup=False)
        return True
    if out_path.exists():
        prev = safe_read_json(out_path, default={})
        if isinstance(prev, dict) and prev:
            prev["stale"] = True
            prev["stale_checked_utc"] = now_iso or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            atomic_write_json(out_path, prev, compact=True, keep_backup=False)
            return False
    atomic_write_json(out_path, payload or {}, compact=True, keep_backup=False)
    return False


def _fetch_json_url(url: str, timeout: int = 8) -> Any:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "ALINA-Market-Lab/3.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:  # noqa: BLE001
        return None


def fetch_derivatives_and_sentiment() -> dict[str, Any]:
    """Fetch free live Crypto Fear & Greed Index + Binance Vision 24h crypto stats."""
    out: dict[str, Any] = {
        "fetched_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fear_greed": None,
        "crypto_24h": {},
    }
    fng = _fetch_json_url("https://api.alternative.me/fng/?limit=2")
    if isinstance(fng, dict) and fng.get("data"):
        d0 = fng["data"][0]
        val = int(d0.get("value", 50))
        out["fear_greed"] = {
            "value": val,
            "classification": d0.get("value_classification", "Neutral"),
            "thai_note": (
                "🔴 Extreme Fear (คนกลัวสุดขีด — จับตาโซนช้อน)" if val <= 25
                else "🟡 Fear (ตลาดกังวล)" if val <= 45
                else "🟢 Greed (ตลาดเริ่มโลภ)" if val <= 74
                else "🚨 Extreme Greed (โลภสุดขีด — ระวังทุบ)"
            ),
        }

    tickers = _fetch_json_url(
        'https://data-api.binance.vision/api/v3/ticker/24hr?symbols=["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","PAXGUSDT","XRPUSDT","DOGEUSDT"]'
    )
    if isinstance(tickers, list):
        for t in tickers:
            sym = str(t.get("symbol", "")).replace("USDT", "")
            if sym == "PAXG":
                sym = "GOLD_PAXG"
            out["crypto_24h"][sym] = {
                "price": float(t.get("lastPrice", 0) or 0),
                "change_24h_pct": round(float(t.get("priceChangePercent", 0) or 0), 2),
                "quote_vol_usd_m": round(float(t.get("quoteVolume", 0) or 0) / 1e6, 1),
            }
    return out


def _load_ohlc_fallback(path: Path) -> pd.DataFrame:
    try:
        from alina_indicator_harness.core import load_ohlc  # noqa: PLC0415
        return load_ohlc(path)
    except Exception:  # noqa: BLE001
        df = pd.read_csv(path)
        df.columns = [str(c).strip().lower() for c in df.columns]
        if "close" in df.columns:
            df["close"] = pd.to_numeric(df["close"], errors="coerce")
            return df.dropna(subset=["close"]).reset_index(drop=True)
        return pd.DataFrame()


def compute_portfolio_risk_engine() -> dict[str, Any]:
    """Compute Portfolio VaR 95/99%, CVaR, Regime 4-State, and Risk-of-Ruin from daily universe."""
    assets = ("BTC", "ETH", "GOLD", "SPY", "EURUSD")
    rets_map: dict[str, pd.Series] = {}
    regimes: dict[str, dict[str, Any]] = {}

    for sym in assets:
        p = ROOT / "data" / "universe" / f"{sym}.csv"
        if not p.exists():
            continue
        df = _load_ohlc_fallback(p)
        if len(df) < 60:
            continue
        ppy = 365.0 if sym in ("BTC", "ETH") else 252.0
        r = df["close"].pct_change().dropna().tail(int(ppy))
        rets_map[sym] = r
        rv20 = float(r.tail(20).std() * math.sqrt(ppy) * 100.0)
        rv_full = float(r.std() * math.sqrt(ppy) * 100.0)
        ret20 = float((df["close"].iloc[-1] / df["close"].iloc[-21] - 1.0) * 100.0)
        vol_ratio = rv20 / max(rv_full, 1e-6)
        if vol_ratio >= 1.5 and ret20 <= -5.0:
            state = "HIGH_VOL_CRASH"
        elif ret20 >= 4.0:
            state = "BULL_TREND"
        elif ret20 <= -4.0:
            state = "BEAR_TREND"
        else:
            state = "SIDEWAYS_CHOP"
        var95 = float(np.percentile(r, 5) * 100.0)
        var99 = float(np.percentile(r, 1) * 100.0)
        cvar95 = float(r[r <= np.percentile(r, 5)].mean() * 100.0)
        regimes[sym] = {
            "regime_4state": state,
            "ret_20d_pct": round(ret20, 2),
            "rv20_ann_pct": round(rv20, 1),
            "vol_ratio_20_252": round(vol_ratio, 2),
            "var_95_1d_pct": round(var95, 2),
            "var_99_1d_pct": round(var99, 2),
            "cvar_95_1d_pct": round(cvar95, 2),
        }

    port_var95 = None
    port_cvar95 = None
    if rets_map:
        df_r = pd.DataFrame(rets_map).dropna()
        if len(df_r) >= 30:
            ew = df_r.mean(axis=1)
            q5 = float(np.percentile(ew, 5))
            port_var95 = round(q5 * 100.0, 2)
            port_cvar95 = round(float(ew[ew <= q5].mean() * 100.0), 2)

    return {
        "as_of_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "portfolio_ew_var_95_1d_pct": port_var95,
        "portfolio_ew_cvar_95_1d_pct": port_cvar95,
        "drawdown_throttle_rule": "ลดขนาดไม้ลง 50% อัตโนมัติเมื่อพอร์ตจำลอง Drawdown เกิน -10%",
        "by_asset": regimes,
    }


def compute_mtf_alignment(hourly: dict[str, Any], daily: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    h_syms = hourly.get("symbols") or {}
    d_syms = daily.get("scan_by_symbol") or {}
    for sym in ("BTC", "ETH", "GOLD", "SPY", "EURUSD", "USDTHB"):
        hb = str((h_syms.get(sym) or {}).get("bias") or "MIXED")
        db = str((d_syms.get(sym) or {}).get("consensus_label") or "MIXED")
        aligned = hb == db and hb in ("BULL", "BEAR")
        out[sym] = {
            "h1_bias": hb,
            "d1_bias": db,
            "aligned": aligned,
            "alignment_score_pct": 100 if aligned else (50 if (hb != "MIXED" or db != "MIXED") else 0),
            "summary_th": (
                f"🟢 H1 และ D1 ชี้ทางเดียวกัน ({hb})" if aligned
                else f"🟡 กรอบเวลาขัดแย้งกัน (H1={hb} vs D1={db} — ระวังสัญญาณหลอก)"
            ),
        }
    return out


def pick_non_redundant_ensemble(arena: dict[str, Any]) -> list[dict[str, Any]]:
    """Pick top 3 highest-Elo indicators from distinct groups/families."""
    picked: list[dict[str, Any]] = []
    seen_groups: set[str] = set()
    for row in arena.get("overall_leaderboard") or []:
        grp = row.get("group", "")
        if grp in seen_groups and len(seen_groups) < 3:
            continue
        picked.append({
            "indicator": row["indicator"],
            "group": grp,
            "tier": row.get("tier"),
            "elo": row.get("elo"),
            "mean_equity_thb": row.get("mean_equity_thb"),
            "mean_net_ret_pct": row.get("mean_net_ret_pct"),
        })
        seen_groups.add(grp)
        if len(picked) >= 3:
            break
    return picked


def build_daily_brief_th(
    risk: dict[str, Any],
    derivs: dict[str, Any],
    attribution: dict[str, Any],
    live_bots: dict[str, Any],
    sys_health: dict[str, Any],
) -> list[str]:
    """Deterministic No-AI 'วันนี้ควรดูอะไร 3 อย่าง' in plain Thai."""
    items: list[str] = []

    # 1. Market Pulse / Attribution
    m_summary = str(attribution.get("market_summary_th") or "").strip()
    fng = derivs.get("fear_greed") or {}
    fng_txt = f"Fear & Greed = {fng.get('value')} ({fng.get('classification')})" if fng.get("value") is not None else ""
    if m_summary:
        items.append(f"ตลาดวันนี้: {m_summary}" + (f" | {fng_txt}" if fng_txt else ""))
    else:
        r_cls = str(risk.get("overall_risk_classification") or "NORMAL")
        items.append(f"สภาวะความเสี่ยงตลาด: {r_cls}" + (f" | {fng_txt}" if fng_txt else ""))

    # 2. Best Performing Squad (H1 vs D1)
    modes = live_bots.get("modes") or {}
    sh_sq = (((modes.get("short_h1") or {}).get("bot_squads") or {}).get("squads")) or []
    lg_sq = (((modes.get("long_d1") or {}).get("bot_squads") or {}).get("squads")) or []
    if sh_sq:
        top_h1 = sh_sq[0]
        h1_name = top_h1.get("name_th") or top_h1.get("label_th") or top_h1.get("id") or top_h1.get("squad_id")
        h1_ret = (top_h1.get("vote") or {}).get("cum_ret_pct", top_h1.get("cum_ret_pct", 0.0))
        d1_part = ""
        if lg_sq:
            top_d1 = lg_sq[0]
            d1_name = top_d1.get("name_th") or top_d1.get("label_th") or top_d1.get("id") or top_d1.get("squad_id")
            d1_ret = (top_d1.get("vote") or {}).get("cum_ret_pct", top_d1.get("cum_ret_pct", 0.0))
            d1_part = f" | ถือยาว D1 นำโดย {d1_name} ({float(d1_ret):+.2f}%)"
        items.append(f"กลุ่มบอทนำจ่าฝูง: เทรดสั้น H1 นำโดย {h1_name} ({float(h1_ret):+.2f}%){d1_part}")

    # 3. Upcoming Event / System Health
    up_events = attribution.get("upcoming_high_impact_48h") or []
    if up_events:
        ev = up_events[0]
        hrs = ev.get("hours_from_now") if ev.get("hours_from_now") is not None else ev.get("hours_until")
        items.append(f"จับตาข่าวใหญ่ 48 ชม.: {ev.get('title')} ({ev.get('country')}) ในอีก ~{hrs} ชม.")
    else:
        st = str(sys_health.get("overall_status") or "GREEN")
        items.append(
            "ระบบอัตโนมัติทำงานปกติ (ไม่พบข่าวเศรษฐกิจแดงใน 48 ชม.ข้างหน้า)"
            if st == "GREEN"
            else f"แจ้งเตือนสุขภาพระบบ: สถานะ {st} — ตรวจหน้าสถานะระบบเพิ่มเติม"
        )
    return items[:3]


def export_per_asset_bot_splits(live_bots: dict[str, Any], now_iso: str) -> list[str]:
    """Export lightweight per-asset bot JSONs (`api/v1/bots_{SYM}.json`) so mobile doesn't parse 600KB at once."""
    created: list[str] = []
    modes = live_bots.get("modes") or {}
    assets = live_bots.get("assets") or ["BTC", "ETH", "GOLD", "SPY", "EURUSD"]
    for sym in assets:
        split_payload: dict[str, Any] = {
            "api_version": "1.0",
            "symbol": sym,
            "generated_utc": now_iso,
            "updated_utc": live_bots.get("updated_utc"),
            "start_capital": live_bots.get("start_capital", 10_000.0),
            "modes": {},
        }
        has_any = False
        for mk in ("short_h1", "long_d1"):
            arec = ((modes.get(mk) or {}).get("by_asset") or {}).get(sym)
            if arec:
                has_any = True
                split_payload["modes"][mk] = {
                    "symbol": sym,
                    "price_source": arec.get("price_source"),
                    "last_bar_utc": arec.get("last_bar_utc"),
                    "last_close": arec.get("last_close"),
                    "bh_equity": arec.get("bh_equity"),
                    "bh_ret_pct": arec.get("bh_ret_pct"),
                    "bots": arec.get("bots") or [],
                }
        out_name = f"bots_{sym}.json"
        if has_any:
            _write_or_preserve_lkg(API_DIR / out_name, split_payload, required_keys=("modes",), now_iso=now_iso)
            created.append(out_name)
    return created


def write_ai_studio_spec(out_path: Path = ROOT / "AI_STUDIO_API_SPEC.md") -> None:
    base = "https://peacezila0700-lab.github.io/alina-market-lab/api/v1"
    spec = f"""# ALINA Market Lab — Backend API v1 Specification

## 1. Live CORS-Ready JSON Endpoints (อัปเดตอัตโนมัติ 24/7 ด้วย GitHub Actions)

| Endpoint | URL | ข้อมูลข้างใน |
|---|---|---|
| **Overview** | `{base}/overview.json` | สภาวะตลาด, `daily_brief_th` (No-AI 3 ข้อ), `squads_summary`, Risk Score, VIX/DIX/GEX, Event Blackout |
| **No-AI Drop Attribution** | `{base}/attribution.json` | วิเคราะห์สาเหตุราคาขึ้น-ลง 4 Quadrant แบบ Deterministic (ไม่พึ่ง AI API), ปฏิทินเศรษฐกิจ 48 ชม., ไทม์ไลน์ 6 ชม. |
| **System Health** | `{base}/system_health.json` | สถานะหัวใจระบบ GREEN/YELLOW/RED รายโมดูล + บันทึกข้อผิดพลาดล่าสุด 25 รายการ |
| **Indicator Arena (50 ตัว)** | `{base}/arena.json` | สนามประลอง 50 อินดิเคเตอร์, Elo, Tier S/A/B/C/FAIL, Block-Bootstrap MC DD |
| **Live Dual-Mode Bots Summary** | `{base}/live_bots_summary.json` | สรุปตาราง 50 อันดับ × 2 โหมด + 10 กลุ่มบอท + `auto_report` (โหลดเร็วบนมือถือ) |
| **Per-Asset Bot Splits** | `{base}/bots_BTC.json` (`ETH`/`GOLD`/`SPY`/`EURUSD`) | ข้อมูลบอท 50 ตัวแยกเฉพาะรายสินทรัพย์ (ขนาดเบา ~30KB) |
| **Live Dual-Mode Bots Full** | `{base}/live_bots.json` | ลีกบอท 50 ตัวเต็ม (เริ่ม ฿10,000 แยก H1 และ D1, √impact slippage + live carry + Politis-Romano CI) |
| **Squads History & Audit** | `{base}/squads_history.json`, `{base}/rebalance_audit.json` | กราฟประวัติ 10 กลุ่มบอท และบันทึกการสับเปลี่ยนตัวเข้า-ออก |
| **News, VIP & Dip-Watch** | `{base}/catalysts.json` | ข่าวคัดกรอง Tier 1-3 + คลัสเตอร์ 2 ภาษา + ตารางความแม่นยำแหล่งข่าว |
| **Quant Alpha & Risk** | `{base}/quant_alpha.json` | MTF Alignment, Drift Monitor, 4-State Regime, Portfolio VaR/CVaR |
| **Compact AI Context** | `{base}/ai_context.json` | ไฟล์สรุปย่อสำหรับบอท Telegram และ AI (รวม 10 กลุ่มบอท + Attribution) |
| **Daily Time-Machine** | `{base}/history/index.json` + `{base}/history/{{YYYY-MM}}.json` | ข้อมูลย้อนหลังรายวันครบ OHLC, Macro, ข่าว, บอท และ 10 กลุ่มบอท |
| **Pro Derivatives & Macro** | `{base}/derivatives_macro.json` | Hyperliquid/OKX Funding & OI, Depeg Monitor, Spot ETF Flows, FRED Net Liquidity, ทองไทย 96.5% |
| **Pro Quant Alpha v5** | `{base}/pro_alpha.json` | DSR N=50, CSCV PBO, HMM, Hurst Router, Kalman 1D, HRP Weights |
| **Pro Screener & Structure** | `{base}/screener_structure.json` | Sector Rotation, Vol Squeeze, VPVR, Anchored VWAPs, FVG & Sweeps |
| **Core Strategy Engines (A & B)** | `{base}/core_engines.json` | Engine A (Causal Trend+Vol+Momentum Rotation, Stage 1 1x/2x/WF/Plateau, live signals) & Engine B (Funding Rate Carry Scanner) |

## 2. Live 1-Second Real-Time Price Feeds (Global CORS `*`)
- **WebSocket:** `wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/paxgusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker`
- **Live Candlesticks REST:** `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=90`
"""
    atomic_write_text(out_path, spec)


def build_live_bots_summary(live_bots: dict[str, Any]) -> dict[str, Any]:
    """Create a compact (<80 KB) summary payload for instant mobile/PWA initial rendering."""
    modes_in = live_bots.get("modes") or {}
    modes_out: dict[str, Any] = {}
    for mk in ("short_h1", "long_d1"):
        m = modes_in.get(mk) or {}
        asset_meta: dict[str, Any] = {}
        top5_by_asset: dict[str, Any] = {}
        for sym, arec in (m.get("by_asset") or {}).items():
            asset_meta[sym] = {
                "symbol": sym,
                "price_source": arec.get("price_source") or "",
                "last_bar_utc": arec.get("last_bar_utc"),
                "last_close": arec.get("last_close"),
                "bh_start_price": arec.get("bh_start_price"),
                "bh_equity": arec.get("bh_equity"),
                "bh_ret_pct": arec.get("bh_ret_pct"),
            }
            top5_by_asset[sym] = [
                {
                    "indicator": b.get("indicator"),
                    "group": b.get("group"),
                    "adaptive_type": b.get("adaptive_type"),
                    "position": b.get("position"),
                    "equity": b.get("equity"),
                    "smart_equity": b.get("smart_equity"),
                    "cum_ret_pct": b.get("cum_ret_pct"),
                    "smart_ret_pct": b.get("smart_ret_pct"),
                    "today_ret_pct": b.get("today_ret_pct"),
                    "ret_7d_pct": b.get("ret_7d_pct"),
                    "trades": b.get("trades"),
                    "has_closed_trades": bool(b.get("has_closed_trades", int(b.get("trades", 0)) > 0)),
                    "win_rate_pct": b.get("win_rate_pct"),
                    "momentum_tag_th": b.get("momentum_tag_th"),
                    "drift_flag": bool(b.get("drift_flag", False)),
                }
                for b in (arec.get("bots") or [])[:5]
            ]

        ens_compact: dict[str, Any] = {}
        for e_key, e_val in (m.get("ensemble_benchmarks") or {}).items():
            ens_compact[e_key] = {
                "label_th": e_val.get("label_th"),
                "avg_equity": e_val.get("avg_equity"),
                "cum_ret_pct": e_val.get("cum_ret_pct"),
                "today_ret_pct": e_val.get("today_ret_pct"),
                "total_trades": e_val.get("total_trades"),
                "win_rate_pct": e_val.get("win_rate_pct"),
                "worst_dd_pct": e_val.get("worst_dd_pct"),
                "blackout_active_now": bool(e_val.get("blackout_active_now", False)),
            }

        sq_in = m.get("bot_squads") or {}
        sq_compact = {
            "squad_capital": sq_in.get("squad_capital", 100_000.0),
            "updated_utc": sq_in.get("updated_utc"),
            "benchmarks": sq_in.get("benchmarks") or {},
            "regime_split": sq_in.get("regime_split") or {},
            "audit": sq_in.get("audit") or {},
            "squad_verdict": sq_in.get("squad_verdict") or {},
            "auto_report": sq_in.get("auto_report") or {},
            "squads": sq_in.get("squads") or [],
        }

        modes_out[mk] = {
            "label_th": m.get("label_th"),
            "timeframe": m.get("timeframe"),
            "last_processed_bar_utc": m.get("last_processed_bar_utc") or {},
            "overall_leaderboard": m.get("overall_leaderboard") or [],
            "ensemble_benchmarks": ens_compact,
            "bot_squads": sq_compact,
            "asset_meta": asset_meta,
            "top5_by_asset": top5_by_asset,
        }

    return {
        "api_version": "1.0",
        "summary_only": True,
        "generated_utc": live_bots.get("updated_utc") or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "execution_model": live_bots.get("execution_model", "next_bar_open_sqrt_impact_live_carry_v5"),
        "start_capital": live_bots.get("start_capital", 10_000.0),
        "currency": live_bots.get("currency", "THB"),
        "live_forward_since_utc": live_bots.get("live_forward_since_utc"),
        "updated_utc": live_bots.get("updated_utc"),
        "n_indicators": live_bots.get("n_indicators", 80),
        "assets": live_bots.get("assets") or [],
        "modes": modes_out,
    }


def build_pre_live_readiness(
    health: dict[str, Any],
    hourly: dict[str, Any],
    intel: dict[str, Any],
    live_bots: dict[str, Any],
) -> dict[str, Any]:
    """Evaluate honest pre-live paper-trading readiness gates."""
    h_syms = hourly.get("symbols") or {}
    btc_h = h_syms.get("BTC") or {}
    btc_ok = bool(btc_h.get("close")) and int(btc_h.get("n_bars") or 100) >= 60

    modes = live_bots.get("modes") or {}
    sh_assets = (modes.get("short_h1") or {}).get("by_asset") or {}
    max_days = 0
    for arec in sh_assets.values():
        for b in (arec.get("bots") or [])[:5]:
            max_days = max(max_days, len(b.get("daily_pnl") or []))

    ens = (modes.get("short_h1") or {}).get("ensemble_benchmarks") or {}
    guarded = ens.get("top5_blackout_guarded") or ens.get("top5_vote_ensemble") or {}
    ens_ok = float(guarded.get("avg_equity") or 0.0) >= float(live_bots.get("start_capital") or 10_000.0)

    blk = str(((intel.get("blackout") or {}).get("status")) or "CLEAR").upper()
    blk_clear = blk not in ("RED_BLACKOUT_24H", "RED")
    pipe_ok = str(health.get("status") or "").upper() in ("HEALTHY", "GREEN")

    gates = {
        "pipeline_healthy": pipe_ok,
        "btc_h1_available": btc_ok,
        "forward_days_ge_7": max_days >= 7,
        "forward_days_collected": max_days,
        "ensemble_above_start_capital": ens_ok,
        "macro_blackout_clear": blk_clear,
    }
    passed = sum(1 for k in ("pipeline_healthy", "btc_h1_available", "forward_days_ge_7", "ensemble_above_start_capital", "macro_blackout_clear") if gates[k])
    score_pct = int(round(passed / 5.0 * 100.0))
    ready = bool(passed == 5)
    verdict_th = (
        "✅ ผ่านครบ 5/5 เกณฑ์ฝึกเทรด (พร้อมศึกษา/จำลองขนาดเล็ก)"
        if ready
        else f"⏳ PAPER VALIDATION — ผ่าน {passed}/5 เกณฑ์ (เก็บสถิติจริงไปแล้ว {max_days} วัน, ต้องรอสะสม & เช็กความเสถียรก่อน)"
    )
    return {
        "ready": ready,
        "score_pct": score_pct,
        "passed_gates": passed,
        "total_gates": 5,
        "verdict_th": verdict_th,
        "gates": gates,
    }


def build_drift_monitor(arena: dict[str, Any], live_bots: dict[str, Any]) -> dict[str, Any]:
    """Compare live forward bot league behavior against Arena historical expectations to flag decay/drift."""
    modes = live_bots.get("modes") or {}
    sh_lb = (modes.get("short_h1") or {}).get("overall_leaderboard") or []
    lg_lb = (modes.get("long_d1") or {}).get("overall_leaderboard") or []

    sh_mean_ret = round(float(np.mean([float(r.get("cum_ret_pct", 0.0)) for r in sh_lb])), 2) if sh_lb else 0.0
    lg_mean_ret = round(float(np.mean([float(r.get("cum_ret_pct", 0.0)) for r in lg_lb])), 2) if lg_lb else 0.0

    arena_top10_names = {r["indicator"] for r in (arena.get("overall_leaderboard") or [])[:10]}
    sh_map = {r["indicator"]: r for r in sh_lb}
    decaying = [
        name for name in sorted(arena_top10_names)
        if name in sh_map and (
            float(sh_map[name].get("ret_3d_pct", 0.0)) < -1.0
            or bool(sh_map[name].get("drift_flag", False))
            or "แผ่ว" in str(sh_map[name].get("momentum_tag_th", ""))
            or "แพ้ต่อเนื่อง" in str(sh_map[name].get("momentum_tag_th", ""))
        )
    ]
    surging = [
        r["indicator"] for r in sh_lb
        if "เพิ่งมาดี" in str(r.get("momentum_tag_th", ""))
    ][:5]

    if len(decaying) >= 4:
        status = "WARNING_DECAY"
        note_th = f"⚠️ ตัวท็อปย้อนหลัง {len(decaying)} ตัวเริ่มแผ่วในช่วงล่าสุด (อาจเกิด Regime Shift)"
    elif len(decaying) >= 2 or surging:
        status = "SHIFT_DETECTED"
        note_th = f"🔄 ตลาดกำลังเปลี่ยนจังหวะ (ตัวแผ่ว {len(decaying)} / ตัวพุ่งใหม่ {len(surging)})"
    else:
        status = "NORMAL"
        note_th = "✅ พฤติกรรมบอทยังสอดคล้องกับโครงสร้างตลาดปกติ"

    return {
        "status": status,
        "short_h1_mean_cum_ret_pct": sh_mean_ret,
        "long_d1_mean_cum_ret_pct": lg_mean_ret,
        "arena_top10_decaying": decaying,
        "live_surging_indicators": surging,
        "note_th": note_th,
    }


def export_all_api_v1() -> dict[str, Any]:
    API_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    brief = _load_json(ROOT / "briefs" / "latest.json")
    risk = _load_json(ROOT / "data" / "risk_radar" / "latest.json")
    hourly = _load_json(ROOT / "data" / "indicator_alerts" / "hourly_snapshot.json")
    daily = _load_json(ROOT / "data" / "indicator_alerts" / "latest_snapshot.json")
    intel = _load_json(ROOT / "data" / "indicator_alerts" / "intelligence_latest.json")
    arena = _load_json(ROOT / "data" / "indicator_alerts" / "indicator_arena.json")
    live_bots = _load_json(ROOT / "data" / "indicator_alerts" / "live_bot_league.json")
    catalysts = _load_json(ROOT / "data" / "news" / "catalysts_latest.json")
    attribution = _load_json(ROOT / "data" / "news" / "market_attribution.json")
    health = _load_json(ROOT / "data" / "collect" / "pipeline_health.json")
    sys_health_raw = _load_json(ROOT / "data" / "collect" / "system_health.json")
    last_errors = _load_json(ROOT / "data" / "collect" / "last_errors.json")
    paper = _load_json(ROOT / "data" / "indicator_alerts" / "paper_equity.json")
    pro_derivs = _load_json(ROOT / "data" / "pro" / "derivatives_macro.json")
    pro_alpha = _load_json(ROOT / "data" / "pro" / "quant_alpha_v5.json")
    pro_screener = _load_json(ROOT / "data" / "pro" / "screener_structure.json")
    core_engines = _load_json(ROOT / "data" / "pro" / "core_engines.json")
    omega_state = _load_json(ROOT / "data" / "omega_ml_state.json")
    squads_hist = _load_json(ROOT / "data" / "indicator_alerts" / "squads_history.json")
    rebal_audit = _load_json(ROOT / "data" / "indicator_alerts" / "rebalance_audit_log.json")

    ce_a = core_engines.get("engine_a") or {}
    ce_a_bt1 = ce_a.get("backtest_1x") or {}
    ce_a_bt2 = ce_a.get("backtest_2x") or {}
    ce_a_live = ce_a.get("live_signals") or {}
    ce_a_gates = ce_a.get("stage1_gates") or {}
    ce_b = core_engines.get("engine_b") or {}
    core_engines_summary = {
        "generated_utc": core_engines.get("generated_utc"),
        "engine_a": {
            "status": ce_a.get("status"),
            "regime": ce_a_live.get("regime"),
            "gross_target_weight_pct": ce_a_live.get("gross_target_weight_pct"),
            "stage1_passed": ce_a_gates.get("stage1_passed"),
            "passed_count": ce_a_gates.get("passed_count"),
            "total_gates": ce_a_gates.get("total_gates"),
            "verdict_th": ce_a_gates.get("verdict_th"),
            "bt1_cagr_pct": ce_a_bt1.get("cagr_pct"),
            "bt1_sharpe": ce_a_bt1.get("sharpe"),
            "bt1_max_dd_pct": ce_a_bt1.get("max_dd_pct"),
            "bt2_sharpe": ce_a_bt2.get("sharpe"),
            "bt2_total_ret_pct": ce_a_bt2.get("total_ret_pct"),
            "active_weights_pct": {
                s: v.get("target_weight_pct")
                for s, v in (ce_a_live.get("assets") or {}).items()
                if isinstance(v, dict) and float(v.get("target_weight_pct") or 0) > 0
            },
        },
        "engine_b": {
            "scanner_status": ce_b.get("scanner_status"),
            "n_actionable": ce_b.get("n_actionable"),
            "best_opportunity": ce_b.get("best_opportunity"),
            "summary_th": ce_b.get("summary_th"),
        },
    }

    derivs = fetch_derivatives_and_sentiment()
    port_risk = compute_portfolio_risk_engine()
    mtf = compute_mtf_alignment(hourly, daily)
    ensemble = pick_non_redundant_ensemble(arena)
    readiness = build_pre_live_readiness(health, hourly, intel, live_bots)
    drift_monitor = build_drift_monitor(arena, live_bots)
    live_bots_summary = build_live_bots_summary(live_bots)

    modes = live_bots.get("modes") or {}
    sh_sq_full = (modes.get("short_h1") or {}).get("bot_squads") or {}
    lg_sq_full = (modes.get("long_d1") or {}).get("bot_squads") or {}

    def _compact_squads(sq_block: dict[str, Any]) -> dict[str, Any]:
        return {
            "squad_capital": sq_block.get("squad_capital", 100_000.0),
            "benchmarks": sq_block.get("benchmarks") or {},
            "auto_report": sq_block.get("auto_report") or {},
            "audit": sq_block.get("audit") or {},
            "squads": [
                {
                    "id": s.get("id") or s.get("squad_id"),
                    "name_th": s.get("name_th") or s.get("label_th"),
                    "tier": s.get("tier"),
                    "best_equity_100k": s.get("best_equity_100k"),
                    "best_calmar": s.get("best_calmar"),
                    "vote": s.get("vote"),
                    "split": s.get("split"),
                    "members": s.get("members") or [],
                }
                for s in (sq_block.get("squads") or [])
            ],
        }

    squads_summary = {
        "short_h1": _compact_squads(sh_sq_full),
        "long_d1": _compact_squads(lg_sq_full),
    }

    system_health_export = {
        "api_version": "1.0",
        "generated_utc": now_iso,
        "overall_status": sys_health_raw.get("overall_status") or ("GREEN" if str(health.get("status", "")).upper() == "HEALTHY" else "YELLOW"),
        "last_run_utc": sys_health_raw.get("updated_utc") or health.get("updated_utc") or now_iso,
        "pipeline_status": health.get("status") or sys_health_raw.get("overall_status") or "UNKNOWN",
        "modules": sys_health_raw.get("modules") or {},
        "last_errors": (last_errors.get("errors") or [])[-10:],
    }

    daily_brief_th = build_daily_brief_th(risk, derivs, attribution, live_bots, system_health_export)

    overview = {
        "api_version": "1.0",
        "generated_utc": now_iso,
        "daily_brief_th": daily_brief_th,
        "macro_state": brief.get("state") or {},
        "risk_classification": risk.get("overall_risk_classification"),
        "blackout": intel.get("blackout") or {},
        "confidence_grades": intel.get("confidence_grades") or {},
        "hourly_symbols": hourly.get("symbols") or {},
        "pipeline_health": system_health_export["overall_status"],
        "pre_live_readiness": readiness,
        "core_engines": core_engines_summary,
        "squads_summary": squads_summary,
        "attribution_summary_th": attribution.get("market_summary_th"),
        "upcoming_high_impact_48h": (attribution.get("upcoming_high_impact_48h") or [])[:5],
        "paper_summary": {
            "n_open": paper.get("n_open_positions"),
            "n_closed": paper.get("n_closed_trades"),
            "win_rate_pct": paper.get("closed_win_rate_pct"),
            "cum_net_pct": paper.get("cum_closed_net_pct"),
        },
        "fear_greed": derivs.get("fear_greed"),
    }

    quant_alpha = {
        "api_version": "1.0",
        "generated_utc": now_iso,
        "mtf_alignment": mtf,
        "drift_monitor": drift_monitor,
        "portfolio_risk_engine": port_risk,
        "derivatives_and_sentiment": derivs,
        "top_non_redundant_ensemble": ensemble,
        "meta_probability": intel.get("meta_probability") or {},
        "ood_dissimilarity": intel.get("ood_dissimilarity") or {},
        "price_cones": intel.get("price_cones") or {},
        "stress_test": intel.get("stress_test") or {},
        "cross_asset_correlation": intel.get("cross_asset_correlation") or {},
    }

    sh_lb = (modes.get("short_h1") or {}).get("overall_leaderboard") or []
    lg_lb = (modes.get("long_d1") or {}).get("overall_leaderboard") or []
    sh_hot3 = sorted(sh_lb, key=lambda r: (r.get("ret_3d_pct", 0.0), r.get("today_ret_pct", 0.0)), reverse=True)[:3]
    lg_hot3 = sorted(lg_lb, key=lambda r: (r.get("ret_3d_pct", 0.0), r.get("today_ret_pct", 0.0)), reverse=True)[:3]

    ai_context = {
        "api_version": "1.0",
        "generated_utc": now_iso,
        "daily_brief_th": daily_brief_th,
        "market_pulse_th": catalysts.get("market_pulse_th") or attribution.get("market_summary_th"),
        "attribution_by_asset": {
            sym: {
                "quadrant": v.get("quadrant"),
                "quadrant_th": v.get("quadrant_th"),
                "why_3lines_th": v.get("why_3lines_th"),
                "confidence": v.get("confidence"),
            }
            for sym, v in (attribution.get("by_asset") or {}).items()
        },
        "fear_greed": derivs.get("fear_greed"),
        "pre_live_readiness": readiness,
        "core_engines": core_engines_summary,
        "drift_monitor": drift_monitor,
        "dip_or_wait": catalysts.get("dip_or_wait") or {},
        "mtf_alignment": mtf,
        "portfolio_var95_1d_pct": port_risk.get("portfolio_ew_var_95_1d_pct"),
        "arena_top5": (arena.get("overall_leaderboard") or [])[:5],
        "arena_bottom3": (arena.get("overall_leaderboard") or [])[-3:],
        "live_bots_short_h1_top5": sh_lb[:5],
        "live_bots_short_h1_hot3": sh_hot3,
        "live_bots_short_h1_ensemble": (modes.get("short_h1") or {}).get("ensemble_benchmarks") or {},
        "live_bots_long_d1_top5": lg_lb[:5],
        "live_bots_long_d1_hot3": lg_hot3,
        "live_bots_long_d1_ensemble": (modes.get("long_d1") or {}).get("ensemble_benchmarks") or {},
        "bot_squads": squads_summary,
        "top_non_redundant_ensemble": ensemble,
        "vip_source_accuracy": (catalysts.get("source_accuracy_leaderboard") or [])[:8],
        "pro_v5": {
            "thai_gold_965": pro_derivs.get("thai_gold_965"),
            "polymarket_top3": (pro_derivs.get("polymarket_odds") or [])[:3],
            "market_hmm": (pro_alpha.get("regimes_and_signals") or {}).get("market_hmm"),
            "hrp_weights": (pro_alpha.get("portfolio_and_superbots") or {}).get("hrp_weights"),
            "dynamic_cash_buffer_pct": (pro_alpha.get("portfolio_and_superbots") or {}).get("dynamic_cash_buffer_pct"),
            "superbots": {
                k: {
                    "net_ret_pct": v.get("net_ret_pct"),
                    "max_dd_pct": v.get("max_dd_pct"),
                    "sharpe": v.get("sharpe"),
                }
                for k, v in (((pro_alpha.get("portfolio_and_superbots") or {}).get("superbots")) or {}).items()
            },
            "smart_alerts": (pro_screener.get("smart_alerts") or [])[:6],
            "central_bank_tone": (catalysts.get("pro_v5") or {}).get("central_bank_tone"),
        },
    }

    # Atomic writes with Last-Known-Good preservation
    _write_or_preserve_lkg(API_DIR / "overview.json", overview, required_keys=("generated_utc",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "arena.json", arena, required_keys=("overall_leaderboard",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "live_bots.json", live_bots, required_keys=("modes",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "live_bots_summary.json", live_bots_summary, required_keys=("modes",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "catalysts.json", catalysts, required_keys=("updated_utc",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "attribution.json", attribution, required_keys=("by_asset",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "system_health.json", system_health_export, required_keys=("overall_status",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "quant_alpha.json", quant_alpha, required_keys=("generated_utc",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "ai_context.json", ai_context, required_keys=("generated_utc",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "derivatives_macro.json", pro_derivs, required_keys=("generated_utc",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "pro_alpha.json", pro_alpha, required_keys=("generated_utc",), now_iso=now_iso)
    _write_or_preserve_lkg(API_DIR / "screener_structure.json", pro_screener, required_keys=("generated_utc",), now_iso=now_iso)
    if core_engines:
        _write_or_preserve_lkg(API_DIR / "core_engines.json", core_engines, required_keys=("generated_utc",), now_iso=now_iso)
    if omega_state:
        _write_or_preserve_lkg(API_DIR / "omega_ml_state.json", omega_state, now_iso=now_iso)
    if squads_hist:
        _write_or_preserve_lkg(API_DIR / "squads_history.json", squads_hist, now_iso=now_iso)
    if rebal_audit:
        _write_or_preserve_lkg(API_DIR / "rebalance_audit.json", rebal_audit, now_iso=now_iso)

    split_files = export_per_asset_bot_splits(live_bots, now_iso)

    # Mirror Time-Machine daily history index & monthly shards into api/v1/history/
    hist_src = ROOT / "data" / "history"
    hist_dst = API_DIR / "history"
    hist_files: list[str] = []
    if hist_src.is_dir():
        hist_dst.mkdir(parents=True, exist_ok=True)
        for p in sorted(hist_src.glob("*.json")):
            if p.is_file():
                data = safe_read_json(p, default=None)
                if data is not None:
                    atomic_write_json(hist_dst / p.name, data, compact=True, keep_backup=False)
                    hist_files.append(f"history/{p.name}")

    write_ai_studio_spec(ROOT / "AI_STUDIO_API_SPEC.md")

    return {
        "endpoints": [
            "overview.json",
            "arena.json",
            "live_bots_summary.json",
            "live_bots.json",
            "catalysts.json",
            "attribution.json",
            "system_health.json",
            "quant_alpha.json",
            "ai_context.json",
            "derivatives_macro.json",
            "pro_alpha.json",
            "screener_structure.json",
            "core_engines.json",
            *(["omega_ml_state.json"] if omega_state else []),
            *split_files,
            *hist_files[:2],
        ],
        "history_files": hist_files,
        "split_files": split_files,
        "n_arena_indicators": arena.get("n_indicators", 0),
        "fear_greed": derivs.get("fear_greed"),
        "port_var95": port_risk.get("portfolio_ew_var_95_1d_pct"),
    }


def main() -> int:
    res = export_all_api_v1()
    print(f"API v1 exported: {len(res['endpoints'])} endpoints | splits={len(res['split_files'])} | indicators={res['n_arena_indicators']} | VaR95={res['port_var95']}% | FnG={res['fear_greed']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
