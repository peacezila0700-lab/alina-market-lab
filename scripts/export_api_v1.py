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

API_DIR = ROOT / "api" / "v1"


def _load_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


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


def compute_portfolio_risk_engine() -> dict[str, Any]:
    """Compute Portfolio VaR 95/99%, CVaR, Regime 4-State, and Risk-of-Ruin from daily universe."""
    from alina_indicator_harness.core import load_ohlc  # noqa: PLC0415

    assets = ("BTC", "ETH", "GOLD", "SPY", "EURUSD")
    rets_map: dict[str, pd.Series] = {}
    regimes: dict[str, dict[str, Any]] = {}

    for sym in assets:
        p = ROOT / "data" / "universe" / f"{sym}.csv"
        if not p.exists():
            continue
        df = load_ohlc(p)
        if len(df) < 60:
            continue
        r = df["close"].pct_change().dropna().tail(252)
        rets_map[sym] = r
        rv20 = float(r.tail(20).std() * math.sqrt(252) * 100.0)
        rv252 = float(r.std() * math.sqrt(252) * 100.0)
        ret20 = float((df["close"].iloc[-1] / df["close"].iloc[-21] - 1.0) * 100.0)
        vol_ratio = rv20 / max(rv252, 1e-6)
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

    # Equal-weight portfolio VaR & Half-Kelly / Drawdown throttle guide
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


def write_ai_studio_spec(out_path: Path = ROOT / "AI_STUDIO_API_SPEC.md") -> None:
    base = "https://peacezila0700-lab.github.io/alina-market-lab/api/v1"
    spec = f"""# ALINA Market Lab — Backend API v1 Specification (สำหรับ Google AI Studio)

> **วิธีใช้:** ก๊อปไฟล์นี้ทั้งไฟล์ไปวางใน **Google AI Studio** แล้วสั่งว่า:
> *"ช่วยสร้างเว็บแอปมือถือสุดสวย (Dark Quant UI) ที่ดึงข้อมูลสดจาก API v1 ด้านล่างนี้ + ราคา Real-Time จาก Binance Vision WebSocket + ช่องคุยกับ Gemini AI โดยให้ผู้ใช้ใส่คีย์ใน localStorage"*

## 1. Live CORS-Ready JSON Endpoints (อัปเดตอัตโนมัติ 24/7 ด้วย GitHub Actions — ไม่ใช้ VPS)

| Endpoint | URL | ข้อมูลข้างใน |
|---|---|---|
| **Overview** | `{base}/overview.json` | สภาวะตลาด, Risk Score 0-100, `pre_live_readiness`, VIX/DIX/GEX, Event Blackout, ราคาและเกรดสินทรัพย์หลัก |
| **Indicator Arena (50 ตัว)** | `{base}/arena.json` | สนามประลอง 50 อินดิเคเตอร์ (รวม ⚡ ซิ่งถี่ 7, เริ่ม ฿10,000), Elo, Tier S/A/B/C/FAIL, Block-Bootstrap MC DD, 60-run Monkey Baseline, ข้อดี/ข้อเสียภาษาไทย |
| **Live Dual-Mode Bots Summary (เร็ว <60KB)** | `{base}/live_bots_summary.json` | สรุปตาราง 50 อันดับ × 2 โหมด + `ensemble_benchmarks` + metadata ราคาสำหรับโหลดเร็วบนมือถือ |
| **Live Dual-Mode Bots Full (50 บอท × 2 โหมด)** | `{base}/live_bots.json` | ลีกบอท 50 ตัวเต็ม (เริ่ม ฿10,000 แยก ⚡ เทรดสั้น H1 และ 🐢 ถือยาว D1, next-bar-open + vol slippage + carry + wick liquidation) |
| **News, VIP & Dip-Watch** | `{base}/catalysts.json` | เจาะลึกสาเหตุตลาดด้วย Gemini 4-Model Fallback + XSS-safe Links + Cross-Source Verification + ตารางความแม่นยำคนดัง |
| **Quant Alpha & Risk** | `{base}/quant_alpha.json` | MTF Alignment (H1+D1), `drift_monitor`, 4-State Regime, Meta-Prob %, FreqAI OOD Guard, Conformal Cones 80%, Portfolio VaR/CVaR |
| **Compact AI Context** | `{base}/ai_context.json` | ไฟล์สรุปย่อพิเศษขนาดเล็กสำหรับป้อนเป็น System Context ให้ Gemini AI ตอบคำถามผู้ใช้ทันที |
| **Daily Time-Machine Index** | `{base}/history/index.json` | รายชื่อเดือน (`months`) และวันที่ย้อนหลังทั้งหมด (`dates`) เรียงจากล่าสุด → เก่าสุด |
| **Daily Time-Machine Month** | `{base}/history/{{YYYY-MM}}.json` | ข้อมูลรายวันครบทั้ง OHLC, Risk/Macro, สาเหตุที่ราคาขึ้น-ลง, ข่าว, และสรุปผลบอทของทุกวันในเดือนนั้น |
| **Pro Derivatives & Macro** | `{base}/derivatives_macro.json` | Hyperliquid/OKX Funding & OI, Orderbook OBI/CVD, Deribit Max Pain/DVOL, FRED Net Liquidity/OAS, Polymarket Odds, SEC EDGAR, ราคาทองไทย 96.5% |
| **Pro Quant Alpha v5** | `{base}/pro_alpha.json` | DSR N=50, CSCV PBO, Triple-Barrier, 3-State HMM, Hurst Router, Kalman 1D, Pairs Z-Score, HRP Weights, 3 Institutional Super-Bots, Crash Simulator, Analogs |
| **Pro Screener & Structure** | `{base}/screener_structure.json` | Global 7-Sector Rotation, Vol Squeeze Radar, VPVR (VAL/POC/VAH), Anchored VWAPs, FVG & Liquidity Sweeps, Priority Smart Alerts |

## 2. Live 1-Second Real-Time Price Feeds (Global CORS `*`)
- **WebSocket:** `wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/paxgusdt@miniTicker/solusdt@miniTicker/bnbusdt@miniTicker`
- **Live Candlesticks REST:** `https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=90`

## 3. Security Rule (สำคัญ)
- ห้ามฝัง `GEMINI_API_KEY` ลงในโค้ด frontend เด็ดขาด ให้เก็บใน `localStorage` ของเครื่องผู้ใช้ และยิงตรงไปที่ `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent` (พร้อม fallback `gemini-flash-latest`) ด้วย header `X-goog-api-key`
"""
    out_path.write_text(spec, encoding="utf-8")


def build_live_bots_summary(live_bots: dict[str, Any]) -> dict[str, Any]:
    """Create a compact (<60 KB) summary payload for instant mobile/PWA initial rendering."""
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
                    "position": b.get("position"),
                    "equity": b.get("equity"),
                    "cum_ret_pct": b.get("cum_ret_pct"),
                    "today_ret_pct": b.get("today_ret_pct"),
                    "trades": b.get("trades"),
                    "has_closed_trades": bool(b.get("has_closed_trades", int(b.get("trades", 0)) > 0)),
                    "win_rate_pct": b.get("win_rate_pct"),
                    "momentum_tag_th": b.get("momentum_tag_th"),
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
        "execution_model": live_bots.get("execution_model", "next_bar_open_vol_slip_carry_v4"),
        "start_capital": live_bots.get("start_capital", 10_000.0),
        "currency": live_bots.get("currency", "THB"),
        "live_forward_since_utc": live_bots.get("live_forward_since_utc"),
        "updated_utc": live_bots.get("updated_utc"),
        "n_indicators": live_bots.get("n_indicators", 50),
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
    pipe_ok = str(health.get("status") or "").upper() == "HEALTHY"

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
        f"✅ ผ่านครบ 5/5 เกณฑ์ฝึกเทรด (พร้อมศึกษา/จำลองขนาดเล็ก)"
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
    health = _load_json(ROOT / "data" / "collect" / "pipeline_health.json")
    paper = _load_json(ROOT / "data" / "indicator_alerts" / "paper_equity.json")
    pro_derivs = _load_json(ROOT / "data" / "pro" / "derivatives_macro.json")
    pro_alpha = _load_json(ROOT / "data" / "pro" / "quant_alpha_v5.json")
    pro_screener = _load_json(ROOT / "data" / "pro" / "screener_structure.json")

    derivs = fetch_derivatives_and_sentiment()
    port_risk = compute_portfolio_risk_engine()
    mtf = compute_mtf_alignment(hourly, daily)
    ensemble = pick_non_redundant_ensemble(arena)
    readiness = build_pre_live_readiness(health, hourly, intel, live_bots)
    drift_monitor = build_drift_monitor(arena, live_bots)
    live_bots_summary = build_live_bots_summary(live_bots)

    overview = {
        "api_version": "1.0",
        "generated_utc": now_iso,
        "macro_state": brief.get("state") or {},
        "risk_classification": risk.get("overall_risk_classification"),
        "blackout": intel.get("blackout") or {},
        "confidence_grades": intel.get("confidence_grades") or {},
        "hourly_symbols": hourly.get("symbols") or {},
        "pipeline_health": health.get("status"),
        "pre_live_readiness": readiness,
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

    modes = live_bots.get("modes") or {}
    sh_lb = (modes.get("short_h1") or {}).get("overall_leaderboard") or []
    lg_lb = (modes.get("long_d1") or {}).get("overall_leaderboard") or []
    sh_hot3 = sorted(sh_lb, key=lambda r: (r.get("ret_3d_pct", 0.0), r.get("today_ret_pct", 0.0)), reverse=True)[:3]
    lg_hot3 = sorted(lg_lb, key=lambda r: (r.get("ret_3d_pct", 0.0), r.get("today_ret_pct", 0.0)), reverse=True)[:3]

    ai_context = {
        "api_version": "1.0",
        "generated_utc": now_iso,
        "market_pulse_th": catalysts.get("market_pulse_th"),
        "fear_greed": derivs.get("fear_greed"),
        "pre_live_readiness": readiness,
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

    (API_DIR / "overview.json").write_text(json.dumps(overview, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "arena.json").write_text(json.dumps(arena, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "live_bots.json").write_text(json.dumps(live_bots, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "live_bots_summary.json").write_text(json.dumps(live_bots_summary, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "catalysts.json").write_text(json.dumps(catalysts, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "quant_alpha.json").write_text(json.dumps(quant_alpha, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "ai_context.json").write_text(json.dumps(ai_context, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "derivatives_macro.json").write_text(json.dumps(pro_derivs, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "pro_alpha.json").write_text(json.dumps(pro_alpha, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (API_DIR / "screener_structure.json").write_text(json.dumps(pro_screener, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Mirror Time-Machine daily history index & monthly shards into api/v1/history/
    hist_src = ROOT / "data" / "history"
    hist_dst = API_DIR / "history"
    hist_files: list[str] = []
    if hist_src.is_dir():
        hist_dst.mkdir(parents=True, exist_ok=True)
        for p in sorted(hist_src.glob("*.json")):
            if p.is_file():
                (hist_dst / p.name).write_bytes(p.read_bytes())
                hist_files.append(f"history/{p.name}")

    write_ai_studio_spec(ROOT / "AI_STUDIO_API_SPEC.md")

    return {
        "endpoints": [
            "overview.json",
            "arena.json",
            "live_bots_summary.json",
            "live_bots.json",
            "catalysts.json",
            "quant_alpha.json",
            "ai_context.json",
            "derivatives_macro.json",
            "pro_alpha.json",
            "screener_structure.json",
            *hist_files[:2],
        ],
        "history_files": hist_files,
        "n_arena_indicators": arena.get("n_indicators", 0),
        "fear_greed": derivs.get("fear_greed"),
        "port_var95": port_risk.get("portfolio_ew_var_95_1d_pct"),
    }


def main() -> int:
    res = export_all_api_v1()
    print(f"API v1 exported: {len(res['endpoints'])} endpoints | indicators={res['n_arena_indicators']} | VaR95={res['port_var95']}% | FnG={res['fear_greed']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
