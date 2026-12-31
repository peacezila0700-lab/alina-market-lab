#!/usr/bin/env python3
"""ALINA Pro v5 Pillar 1: Live Crypto Derivatives, On-Chain, Macro Liquidity, Polymarket, SEC & Thai Gold.

Zero API-key required, fault-tolerant multi-exchange failover, strict latency tracking,
and deterministic `offline=True` support for unit tests.
"""
from __future__ import annotations

import json
import math
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

OUT_PATH = ROOT / "data" / "pro" / "derivatives_macro.json"
UA = {"User-Agent": "ALINA-Market-Lab/5.0 (research@alina-lab.local)"}


def _load_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def _http_fetch(
    url: str,
    *,
    method: str = "GET",
    body: bytes | None = None,
    timeout: int = 8,
    extra_headers: dict[str, str] | None = None,
) -> tuple[bytes | None, int | None, int, str | None]:
    """Fetch URL and return `(raw_bytes, http_status, latency_ms, error_str)` with 2-attempt retry."""
    hdrs = dict(UA)
    if extra_headers:
        hdrs.update(extra_headers)
    last_err: str | None = None
    last_ms = 0
    for attempt in range(2):
        t0 = time.monotonic()
        req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                ms = int((time.monotonic() - t0) * 1000)
                return raw, int(getattr(r, "status", 200) or 200), ms, None
        except Exception as exc:  # noqa: BLE001
            last_ms = int((time.monotonic() - t0) * 1000)
            last_err = f"{type(exc).__name__}: {exc}"[:100]
            if attempt == 0:
                time.sleep(0.4)
    return None, None, last_ms, last_err


def _compute_obi(bids: list[list[Any]], asks: list[list[Any]]) -> dict[str, Any]:
    bid_notional = 0.0
    ask_notional = 0.0
    for lv in bids[:20]:
        try:
            bid_notional += float(lv[0]) * float(lv[1])
        except (TypeError, ValueError, IndexError):
            continue
    for lv in asks[:20]:
        try:
            ask_notional += float(lv[0]) * float(lv[1])
        except (TypeError, ValueError, IndexError):
            continue
    tot = bid_notional + ask_notional
    obi = ((bid_notional - ask_notional) / tot) if tot > 0 else 0.0
    best_bid = float(bids[0][0]) if bids else 0.0
    best_ask = float(asks[0][0]) if asks else 0.0
    spread_bps = ((best_ask - best_bid) / max(best_bid, 1e-9) * 10_000.0) if best_bid > 0 and best_ask > 0 else 0.0
    return {
        "obi_pct": round(obi * 100.0, 2),
        "bid_usd_k": round(bid_notional / 1000.0, 1),
        "ask_usd_k": round(ask_notional / 1000.0, 1),
        "spread_bps": round(spread_bps, 2),
        "bias": "BID_DOMINANT" if obi > 0.12 else ("ASK_DOMINANT" if obi < -0.12 else "BALANCED"),
    }


def _compute_cvd_taker(trades: list[dict[str, Any]]) -> dict[str, Any]:
    buy_usd = 0.0
    sell_usd = 0.0
    for tr in trades:
        try:
            px = float(tr.get("price") or 0.0)
            qty = float(tr.get("qty") or 0.0)
            usd = px * qty
            if usd <= 0:
                continue
            # Binance semantics: isBuyerMaker=True means taker SOLD into bid
            if tr.get("isBuyerMaker"):
                sell_usd += usd
            else:
                buy_usd += usd
        except (TypeError, ValueError):
            continue
    tot = buy_usd + sell_usd
    ratio = (buy_usd / tot * 100.0) if tot > 0 else 50.0
    cvd = buy_usd - sell_usd
    return {
        "taker_buy_pct": round(ratio, 1),
        "taker_buy_usd_m": round(buy_usd / 1e6, 3),
        "taker_sell_usd_m": round(sell_usd / 1e6, 3),
        "net_cvd_usd_m": round(cvd / 1e6, 3),
        "pressure": "BUY_AGGRESSION" if ratio >= 54.0 else ("SELL_AGGRESSION" if ratio <= 46.0 else "NEUTRAL"),
    }


def _compute_liq_clusters(spot_px: float, low_7d: float, high_7d: float, oi_usd: float) -> dict[str, Any]:
    if spot_px <= 0:
        return {}
    clusters_long = []
    clusters_short = []
    for lev, w in ((50, 0.25), (25, 0.45), (10, 0.30)):
        liq_l = round(spot_px * (1.0 - 0.90 / lev), 2)
        liq_s = round(spot_px * (1.0 + 0.90 / lev), 2)
        est_m = round(max(0.0, (oi_usd / 1e6) * 0.12 * w), 1)
        clusters_long.append({"leverage": f"{lev}x", "price": liq_l, "dist_pct": round((liq_l / spot_px - 1.0) * 100.0, 2), "est_usd_m": est_m})
        clusters_short.append({"leverage": f"{lev}x", "price": liq_s, "dist_pct": round((liq_s / spot_px - 1.0) * 100.0, 2), "est_usd_m": est_m})
    return {
        "spot": round(spot_px, 2),
        "swing_low_7d": round(low_7d, 2) if low_7d > 0 else None,
        "swing_high_7d": round(high_7d, 2) if high_7d > 0 else None,
        "long_liq_zones": clusters_long,
        "short_liq_zones": clusters_short,
    }


def _compute_max_pain_and_opts(opts_list: list[dict[str, Any]], spot_px: float) -> dict[str, Any]:
    """Compute nearest-expiry Max Pain strike, Put/Call OI ratio, and mean mark IV."""
    calls_oi: dict[float, float] = {}
    puts_oi: dict[float, float] = {}
    by_expiry: dict[str, list[tuple[str, float, float]]] = {}
    ivs: list[float] = []
    total_call_oi = 0.0
    total_put_oi = 0.0

    for item in opts_list:
        name = str(item.get("instrument_name") or "")
        parts = name.split("-")
        if len(parts) != 4:
            continue
        _ccy, exp, strike_s, cp = parts
        try:
            strike = float(strike_s)
            oi = float(item.get("open_interest") or 0.0)
        except (TypeError, ValueError):
            continue
        m_iv = item.get("mark_iv")
        if isinstance(m_iv, (int, float)) and 5.0 <= float(m_iv) <= 300.0:
            ivs.append(float(m_iv))
        if oi <= 0:
            continue
        if cp == "C":
            total_call_oi += oi
            calls_oi[strike] = calls_oi.get(strike, 0.0) + oi
        elif cp == "P":
            total_put_oi += oi
            puts_oi[strike] = puts_oi.get(strike, 0.0) + oi
        by_expiry.setdefault(exp, []).append((cp, strike, oi))

    # Pick dominant active expiry (largest total OI) for cleanest Max Pain signal
    max_pain = None
    dom_exp = None
    if by_expiry:
        dom_exp = max(by_expiry.keys(), key=lambda e: sum(x[2] for x in by_expiry[e]))
        exp_items = by_expiry[dom_exp]
        strikes = sorted({x[1] for x in exp_items})
        if strikes:
            best_s = strikes[0]
            best_pain = float("inf")
            for k_settle in strikes:
                pain = 0.0
                for cp, k, oi in exp_items:
                    if cp == "C" and k_settle > k:
                        pain += (k_settle - k) * oi
                    elif cp == "P" and k_settle < k:
                        pain += (k - k_settle) * oi
                if pain < best_pain:
                    best_pain = pain
                    best_s = k_settle
            max_pain = round(best_s, 2)

    pcr = (total_put_oi / total_call_oi) if total_call_oi > 0 else None
    mean_iv = round(float(np.mean(ivs)), 1) if ivs else None
    dist_pct = round((max_pain / spot_px - 1.0) * 100.0, 2) if (max_pain and spot_px > 0) else None
    return {
        "expiry": dom_exp,
        "max_pain": max_pain,
        "dist_to_max_pain_pct": dist_pct,
        "put_call_oi_ratio": round(pcr, 3) if pcr is not None else None,
        "total_call_oi": round(total_call_oi, 1),
        "total_put_oi": round(total_put_oi, 1),
        "mean_mark_iv_pct": mean_iv,
    }


def compute_thai_gold_965(xau_usd: float, usdthb: float) -> dict[str, Any] | None:
    """Compute fair Thai 96.5% 1-Baht gold price (15.244g / 31.1035g * 0.965)."""
    if not (xau_usd > 0 and usdthb > 0):
        return None
    fair = xau_usd * usdthb * (15.244 / 31.1035) * 0.965
    fair_rounded = round(fair / 50.0) * 50.0
    return {
        "xau_usd": round(xau_usd, 2),
        "usdthb": round(usdthb, 2),
        "conversion_factor": 0.47296,
        "formula": "XAUUSD * USDTHB * (15.244 / 31.1035) * 0.965",
        "fair_thb_per_baht": round(fair, 0),
        "bar_bid_approx_thb": max(0, int(fair_rounded - 100)),
        "bar_ask_approx_thb": int(fair_rounded + 100),
        "note_th": f"ทองคำแท่ง 96.5% คำนวณตาม Spot {xau_usd:,.0f} USD × บาท {usdthb:.2f} ≈ ฿{int(fair_rounded):,}/บาท",
    }


def _parse_fred_csv(csv_text: str) -> dict[str, Any]:
    lines = [ln.strip() for ln in csv_text.splitlines() if ln.strip()]
    rows: list[tuple[str, float]] = []
    for ln in lines[1:]:
        parts = ln.split(",")
        if len(parts) < 2 or parts[1] in ("", "."):
            continue
        try:
            rows.append((parts[0], float(parts[1])))
        except ValueError:
            continue
    if not rows:
        return {}
    latest_dt, latest_v = rows[-1]

    # Exact calendar-date lookback (works accurately for daily, weekly, and monthly FRED series)
    def _val_near_days_ago(days_ago: int) -> float:
        try:
            t_now = datetime.strptime(latest_dt[:10], "%Y-%m-%d")
            best_v = rows[0][1]
            best_diff = 10**9
            for d_str, v in rows:
                try:
                    t_d = datetime.strptime(d_str[:10], "%Y-%m-%d")
                except ValueError:
                    continue
                delta_d = (t_now - t_d).days
                diff = abs(delta_d - days_ago)
                if diff < best_diff:
                    best_diff = diff
                    best_v = v
            return best_v
        except Exception:  # noqa: BLE001
            return rows[0][1]

    val_28d = _val_near_days_ago(28)
    val_1y = _val_near_days_ago(365)
    return {
        "date": latest_dt,
        "value": round(latest_v, 4),
        "delta_4obs": round(latest_v - val_28d, 4),
        "delta_28d": round(latest_v - val_28d, 4),
        "pct_12obs": round((latest_v / max(val_1y, 1e-9) - 1.0) * 100.0, 2) if val_1y > 0 else None,
        "pct_1y_yoy": round((latest_v / max(val_1y, 1e-9) - 1.0) * 100.0, 2) if val_1y > 0 else None,
        "n_obs": len(rows),
        "series_tail": rows[-20:],
    }


def _compute_macro_ratios_and_dxy_beta(root: Path) -> dict[str, Any]:
    """Compute Copper/Gold ratio and 60d DXY rolling betas using local daily universe CSVs."""
    u_dir = root / "data" / "universe"

    def _load_close(sym: str) -> pd.Series | None:
        p = u_dir / f"{sym}.csv"
        if not p.exists():
            return None
        try:
            df = pd.read_csv(p)
            df["date"] = df["date"].astype(str).str.slice(0, 10)
            df = df.drop_duplicates("date").set_index("date").sort_index()
            return pd.to_numeric(df["close"], errors="coerce").dropna()
        except Exception:  # noqa: BLE001
            return None

    copper = _load_close("COPPER")
    gold = _load_close("GOLD")
    dxy = _load_close("DXY")
    copper_gold: dict[str, Any] = {}
    if copper is not None and gold is not None:
        df_cg = pd.concat([copper.rename("cu"), gold.rename("au")], axis=1).dropna().tail(120)
        if len(df_cg) >= 25:
            ratio = df_cg["cu"] / df_cg["au"].replace(0, np.nan)
            cur_r = float(ratio.iloc[-1])
            ma60 = float(ratio.tail(60).mean())
            chg20 = float((cur_r / max(float(ratio.iloc[-21]), 1e-9) - 1.0) * 100.0)
            copper_gold = {
                "ratio_x1000": round(cur_r * 1000.0, 4),
                "vs_ma60_pct": round((cur_r / max(ma60, 1e-9) - 1.0) * 100.0, 2),
                "chg_20d_pct": round(chg20, 2),
                "regime": "RISK_ON_GROWTH" if chg20 >= 2.0 else ("RISK_OFF_DEFENSIVE" if chg20 <= -2.0 else "NEUTRAL"),
            }

    dxy_betas: dict[str, Any] = {}
    if dxy is not None:
        r_dxy = dxy.pct_change().dropna()
        for sym in ("BTC", "ETH", "GOLD", "SPY", "EURUSD"):
            s = _load_close(sym)
            if s is None:
                continue
            df_pair = pd.concat([s.pct_change().rename("y"), r_dxy.rename("x")], axis=1).dropna().tail(60)
            if len(df_pair) >= 30:
                var_x = float(df_pair["x"].var())
                cov = float(df_pair["x"].cov(df_pair["y"]))
                beta = cov / var_x if var_x > 1e-12 else 0.0
                corr = float(df_pair["x"].corr(df_pair["y"]))
                dxy_betas[sym] = {"beta_60d": round(beta, 2), "corr_60d": round(corr if np.isfinite(corr) else 0.0, 2)}

    return {"copper_gold": copper_gold, "dxy_beta_60d": dxy_betas}


def _parse_sec_submissions(raw_json: dict[str, Any], ticker: str, cik: str) -> list[dict[str, Any]]:
    rec = (raw_json.get("filings") or {}).get("recent") or {}
    forms = rec.get("form") or []
    dates = rec.get("filingDate") or []
    accs = rec.get("accessionNumber") or []
    docs = rec.get("primaryDocument") or []
    items_out: list[dict[str, Any]] = []
    cik_int = str(int(cik))
    for i, f in enumerate(forms[:80]):
        if f not in ("8-K", "10-Q", "10-K", "4"):
            continue
        acc = str(accs[i] if i < len(accs) else "").replace("-", "")
        doc = str(docs[i] if i < len(docs) else "")
        dt = str(dates[i] if i < len(dates) else "")
        url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{acc}/{doc}" if (acc and doc) else ""
        items_out.append({"ticker": ticker, "form": f, "date": dt, "url": url})
        if len(items_out) >= 3:
            break
    return items_out


def run_derivatives_macro(
    root: Path = ROOT,
    out_path: Path | None = None,
    offline: bool = False,
) -> dict[str, Any]:
    """Fetch & compute all Derivatives, On-Chain, Macro Liquidity, Polymarket, SEC & Thai Gold feeds."""
    target = out_path if out_path is not None else (root / "data" / "pro" / "derivatives_macro.json")
    prev_payload = _load_json(target) if not offline else {}
    now_utc = datetime.now(timezone.utc)
    now_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")

    feed_health: dict[str, dict[str, Any]] = {}
    hourly = _load_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json")
    h_syms = hourly.get("symbols") or {}

    btc_spot = float((h_syms.get("BTC") or {}).get("close") or 0.0)
    eth_spot = float((h_syms.get("ETH") or {}).get("close") or 0.0)
    gold_spot = float((h_syms.get("GOLD") or {}).get("close") or 0.0)
    usdthb_px = float((h_syms.get("USDTHB") or {}).get("close") or 34.5)

    # Read 7d highs/lows from hourly cache for Liq Cluster & CME gap reference
    bars_cache = _load_json(root / "data" / "indicator_alerts" / "hourly_bars_cache.json")
    btc_bars = (bars_cache.get("symbols") or {}).get("BTC") or []
    btc_low7d = min([float(b.get("l") or b.get("c") or 0) for b in btc_bars[-168:]] or [btc_spot * 0.92])
    btc_high7d = max([float(b.get("h") or b.get("c") or 0) for b in btc_bars[-168:]] or [btc_spot * 1.08])

    def _rec_feed(name: str, ok: bool, ms: int, source: str, err: str | None = None) -> None:
        feed_health[name] = {
            "status": "OK" if ok else "FAIL",
            "latency_ms": ms,
            "source": source,
            "error": err,
        }

    # --- 1) Multi-Exchange Derivatives (Hyperliquid + OKX + Binance OBI/CVD + Coinbase) ---
    derivs: dict[str, dict[str, Any]] = {}
    btc_cvd: dict[str, Any] = {}
    btc_obi: dict[str, Any] = {}
    eth_obi: dict[str, Any] = {}
    coinbase_btc_px: float | None = None
    hl_map: dict[str, dict[str, float]] = {}

    if not offline:
        # Hyperliquid meta + asset contexts (Funding, OI, Mark, Oracle across all coins in 1 call)
        raw_hl, st_hl, ms_hl, err_hl = _http_fetch(
            "https://api.hyperliquid.xyz/info",
            method="POST",
            body=b'{"type":"metaAndAssetCtxs"}',
            extra_headers={"Content-Type": "application/json"},
        )
        if raw_hl:
            try:
                hl_data = json.loads(raw_hl.decode("utf-8"))
                univ = (hl_data[0] or {}).get("universe") or []
                ctxs = hl_data[1] or []
                for meta, ctx in zip(univ, ctxs):
                    nm = str(meta.get("name") or "")
                    if nm in ("BTC", "ETH", "SOL"):
                        fr_1h = float(ctx.get("funding") or 0.0)
                        oi_coin = float(ctx.get("openInterest") or 0.0)
                        mark_px = float(ctx.get("markPx") or 0.0)
                        oracle_px = float(ctx.get("oraclePx") or mark_px)
                        hl_map[nm] = {
                            "funding_8h_pct": fr_1h * 8.0 * 100.0,
                            "oi_usd": oi_coin * mark_px,
                            "mark_px": mark_px,
                            "oracle_px": oracle_px,
                            "basis_bps": ((mark_px - oracle_px) / max(oracle_px, 1e-9) * 10_000.0) if oracle_px > 0 else 0.0,
                        }
                _rec_feed("hyperliquid", bool(hl_map), ms_hl, "api.hyperliquid.xyz")
            except Exception as exc:  # noqa: BLE001
                _rec_feed("hyperliquid", False, ms_hl, "api.hyperliquid.xyz", str(exc)[:80])
        else:
            _rec_feed("hyperliquid", False, ms_hl, "api.hyperliquid.xyz", err_hl)

        # OKX Funding & OI for BTC, ETH, SOL
        okx_ok_cnt = 0
        okx_ms_sum = 0
        for sym in ("BTC", "ETH", "SOL"):
            inst = f"{sym}-USDT-SWAP"
            raw_f, _, ms_f, _ = _http_fetch(f"https://www.okx.com/api/v5/public/funding-rate?instId={inst}")
            raw_oi, _, ms_oi, _ = _http_fetch(f"https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId={inst}")
            okx_ms_sum += ms_f + ms_oi
            okx_fr = None
            okx_oi_usd = None
            try:
                if raw_f:
                    okx_fr = float((json.loads(raw_f.decode("utf-8")).get("data") or [{}])[0].get("fundingRate") or 0.0) * 100.0
                if raw_oi:
                    okx_oi_usd = float((json.loads(raw_oi.decode("utf-8")).get("data") or [{}])[0].get("oiUsd") or 0.0)
            except Exception:  # noqa: BLE001
                pass

            hl_info = hl_map.get(sym) or {}
            if okx_fr is not None or hl_info:
                okx_ok_cnt += 1
            tot_oi = float(hl_info.get("oi_usd") or 0.0) + float(okx_oi_usd or 0.0)
            # OI-weighted 8h funding %
            weights_sum = 0.0
            weighted_fr = 0.0
            if hl_info and hl_info.get("oi_usd", 0) > 0:
                weighted_fr += hl_info["funding_8h_pct"] * hl_info["oi_usd"]
                weights_sum += hl_info["oi_usd"]
            if okx_fr is not None and (okx_oi_usd or 0) > 0:
                weighted_fr += okx_fr * float(okx_oi_usd)
                weights_sum += float(okx_oi_usd)
            agg_fr_8h = (weighted_fr / weights_sum) if weights_sum > 0 else (okx_fr if okx_fr is not None else float(hl_info.get("funding_8h_pct") or 0.0))
            spot_ref = float((h_syms.get(sym) or {}).get("close") or hl_info.get("oracle_px") or 0.0)
            if sym == "BTC" and spot_ref > 0 and btc_spot <= 0:
                btc_spot = spot_ref
            if sym == "ETH" and spot_ref > 0 and eth_spot <= 0:
                eth_spot = spot_ref
            ret24 = float((h_syms.get(sym) or {}).get("ret_24h_pct") or 0.0)
            div_tag = "NEW_LONGS" if (ret24 >= 0.5 and agg_fr_8h > 0.005) else (
                "SHORT_SQUEEZE" if (ret24 >= 0.5 and agg_fr_8h < 0.0) else (
                    "NEW_SHORTS" if (ret24 <= -0.5 and agg_fr_8h < 0.0) else "LONG_FLUSH" if ret24 <= -0.5 else "BALANCED"
                )
            )
            derivs[sym] = {
                "oi_weighted_funding_8h_pct": round(agg_fr_8h, 5),
                "funding_ann_pct": round(agg_fr_8h * 3.0 * 365.0, 2),
                "okx_funding_8h_pct": round(okx_fr, 5) if okx_fr is not None else None,
                "hyperliquid_funding_8h_pct": round(hl_info["funding_8h_pct"], 5) if hl_info else None,
                "agg_oi_usd_m": round(tot_oi / 1e6, 1),
                "hl_basis_bps": round(float(hl_info.get("basis_bps") or 0.0), 2) if hl_info else None,
                "positioning_signal": div_tag,
            }
        _rec_feed("okx_derivatives", okx_ok_cnt > 0, okx_ms_sum // 6, "www.okx.com")

        # Binance Vision Order-Book Depth + Taker Trades (CVD) + Coinbase Premium Failover
        raw_d, _, ms_d, err_d = _http_fetch("https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=20")
        if raw_d:
            d_obj = json.loads(raw_d.decode("utf-8"))
            btc_obi = _compute_obi(d_obj.get("bids") or [], d_obj.get("asks") or [])
            if btc_spot <= 0 and d_obj.get("bids"):
                btc_spot = float(d_obj["bids"][0][0])
        _rec_feed("binance_depth_obi", bool(btc_obi), ms_d, "data-api.binance.vision", err_d)

        raw_de, _, _, _ = _http_fetch("https://data-api.binance.vision/api/v3/depth?symbol=ETHUSDT&limit=20")
        if raw_de:
            de_obj = json.loads(raw_de.decode("utf-8"))
            eth_obi = _compute_obi(de_obj.get("bids") or [], de_obj.get("asks") or [])
            if eth_spot <= 0 and de_obj.get("bids"):
                eth_spot = float(de_obj["bids"][0][0])

        raw_t, _, ms_t, err_t = _http_fetch("https://data-api.binance.vision/api/v3/trades?symbol=BTCUSDT&limit=500")
        if raw_t:
            btc_cvd = _compute_cvd_taker(json.loads(raw_t.decode("utf-8")))
        _rec_feed("binance_cvd", bool(btc_cvd), ms_t, "data-api.binance.vision", err_t)

        raw_cb, _, ms_cb, err_cb = _http_fetch("https://api.exchange.coinbase.com/products/BTC-USD/ticker")
        if raw_cb:
            try:
                coinbase_btc_px = float(json.loads(raw_cb.decode("utf-8")).get("price") or 0.0)
            except Exception:  # noqa: BLE001
                coinbase_btc_px = None
        _rec_feed("coinbase_spot", coinbase_btc_px is not None, ms_cb, "api.exchange.coinbase.com", err_cb)

    spot_premium_bps = (
        round((coinbase_btc_px - btc_spot) / max(btc_spot, 1e-9) * 10_000.0, 2)
        if (coinbase_btc_px and btc_spot > 0)
        else None
    )

    # --- 2) Deribit Options Max Pain & DVOL ---
    options_data: dict[str, Any] = {}
    if not offline:
        for ccy, s_px in (("BTC", btc_spot), ("ETH", eth_spot)):
            raw_opt, _, ms_opt, err_opt = _http_fetch(
                f"https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency={ccy}&kind=option",
                timeout=10,
            )
            if raw_opt:
                try:
                    res = json.loads(raw_opt.decode("utf-8")).get("result") or []
                    options_data[ccy] = _compute_max_pain_and_opts(res, s_px)
                except Exception:  # noqa: BLE001
                    pass
            _rec_feed(f"deribit_{ccy.lower()}_opts", ccy in options_data, ms_opt, "www.deribit.com", err_opt)

        # Deribit DVOL Index (BTC)
        end_ms = int(now_utc.timestamp() * 1000)
        start_ms = end_ms - 6 * 3600 * 1000
        raw_dv, _, ms_dv, err_dv = _http_fetch(
            f"https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&resolution=3600&start_timestamp={start_ms}&end_timestamp={end_ms}"
        )
        if raw_dv:
            try:
                drows = (json.loads(raw_dv.decode("utf-8")).get("result") or {}).get("data") or []
                if drows:
                    options_data.setdefault("BTC", {})["dvol"] = round(float(drows[-1][4]), 2)
            except Exception:  # noqa: BLE001
                pass
        _rec_feed("deribit_dvol", bool((options_data.get("BTC") or {}).get("dvol")), ms_dv, "www.deribit.com", err_dv)

    # --- 3) DefiLlama Stablecoins & Mempool Fees & CME Gap ---
    stablecoins: dict[str, Any] = {}
    mempool: dict[str, Any] = {}
    if not offline:
        raw_st, _, ms_st, err_st = _http_fetch("https://stablecoins.llama.fi/stablecoins?includePrices=false", timeout=10)
        if raw_st:
            try:
                assets_st = json.loads(raw_st.decode("utf-8")).get("peggedAssets") or []
                tot_cur = 0.0
                tot_7d = 0.0
                tot_30d = 0.0
                usdt_cur = 0.0
                for a in assets_st[:30]:
                    cur_usd = float((a.get("circulating") or {}).get("peggedUSD") or 0.0)
                    prev_w = float((a.get("circulatingPrevWeek") or {}).get("peggedUSD") or cur_usd)
                    prev_m = float((a.get("circulatingPrevMonth") or {}).get("peggedUSD") or cur_usd)
                    tot_cur += cur_usd
                    tot_7d += prev_w
                    tot_30d += prev_m
                    if a.get("symbol") == "USDT":
                        usdt_cur = cur_usd
                if tot_cur > 0:
                    stablecoins = {
                        "total_mcap_usd_b": round(tot_cur / 1e9, 2),
                        "usdt_dominance_pct": round(usdt_cur / tot_cur * 100.0, 2),
                        "chg_7d_pct": round((tot_cur / max(tot_7d, 1e-9) - 1.0) * 100.0, 2),
                        "chg_30d_pct": round((tot_cur / max(tot_30d, 1e-9) - 1.0) * 100.0, 2),
                        "flow_signal": "INFLOW" if tot_cur > tot_7d else "OUTFLOW",
                    }
            except Exception:  # noqa: BLE001
                pass
        _rec_feed("defillama_stables", bool(stablecoins), ms_st, "stablecoins.llama.fi", err_st)

        raw_mp, _, ms_mp, err_mp = _http_fetch("https://mempool.space/api/v1/fees/recommended")
        if raw_mp:
            try:
                mp = json.loads(raw_mp.decode("utf-8"))
                mempool = {
                    "fastest_sat_vb": mp.get("fastestFee"),
                    "hour_sat_vb": mp.get("hourFee"),
                    "economy_sat_vb": mp.get("economyFee"),
                    "congestion": "HIGH" if int(mp.get("fastestFee") or 0) >= 40 else ("MEDIUM" if int(mp.get("fastestFee") or 0) >= 15 else "LOW"),
                }
            except Exception:  # noqa: BLE001
                pass
        _rec_feed("mempool_space", bool(mempool), ms_mp, "mempool.space", err_mp)

    # CME Weekend Gap (compare Friday 21:00 UTC reference close if weekend)
    cme_gap: dict[str, Any] = {"is_weekend": now_utc.weekday() >= 5, "gap_pct": None}
    for b in reversed(btc_bars):
        try:
            bts = pd.Timestamp(b["t"])
            if bts.weekday() == 4 and bts.hour <= 21:
                fri_px = float(b["c"])
                if fri_px > 0 and btc_spot > 0:
                    cme_gap = {
                        "is_weekend": now_utc.weekday() >= 5,
                        "friday_cme_ref_px": round(fri_px, 2),
                        "spot_px": round(btc_spot, 2),
                        "gap_pct": round((btc_spot / fri_px - 1.0) * 100.0, 2),
                    }
                break
        except Exception:  # noqa: BLE001
            continue

    # --- 4) Macro Liquidity (FRED cosd=2024-01-01) + Cross-Asset Ratios ---
    fred_series: dict[str, dict[str, Any]] = {}
    if not offline:
        cosd = (now_utc - timedelta(days=760)).strftime("%Y-%m-%d")
        for fid in ("WALCL", "WTREGEN", "RRPONTSYD", "BAMLH0A0HYM2", "T10Y2Y", "T10Y3M", "DFII10", "T10YIE", "M2SL"):
            raw_fr, _, ms_fr, err_fr = _http_fetch(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={fid}&cosd={cosd}", timeout=10)
            if raw_fr:
                parsed = _parse_fred_csv(raw_fr.decode("utf-8", errors="ignore"))
                if parsed:
                    fred_series[fid] = parsed
            _rec_feed(f"fred_{fid.lower()}", fid in fred_series, ms_fr, "fred.stlouisfed.org", err_fr)

    # Fed Net Liquidity = WALCL ($M) - WTREGEN ($M) - RRPONTSYD ($B * 1000) -> $T
    net_liq: dict[str, Any] = {}
    if all(k in fred_series for k in ("WALCL", "WTREGEN", "RRPONTSYD")):
        w_m = fred_series["WALCL"]["value"]
        t_m = fred_series["WTREGEN"]["value"]
        r_m = fred_series["RRPONTSYD"]["value"] * 1000.0
        cur_nl_bn = (w_m - t_m - r_m) / 1000.0
        prev_nl_bn = cur_nl_bn - (fred_series["WALCL"]["delta_4obs"] - fred_series["WTREGEN"]["delta_4obs"]) / 1000.0
        net_liq = {
            "net_liq_usd_bn": round(cur_nl_bn, 1),
            "walcl_usd_bn": round(w_m / 1000.0, 1),
            "tga_usd_bn": round(t_m / 1000.0, 1),
            "rrp_usd_bn": round(r_m / 1000.0, 1),
            "delta_4w_usd_bn": round(cur_nl_bn - prev_nl_bn, 1),
            "regime": "EXPANDING" if cur_nl_bn > prev_nl_bn else "DRAINING",
        }

    hy_oas = (fred_series.get("BAMLH0A0HYM2") or {}).get("value")
    t10y2y = (fred_series.get("T10Y2Y") or {}).get("value")
    real_y = (fred_series.get("DFII10") or {}).get("value")
    m2_yoy = (fred_series.get("M2SL") or {}).get("pct_12obs")

    macro_summary = {
        "fed_net_liquidity": net_liq,
        "hy_credit_oas_pct": hy_oas,
        "hy_credit_date": (fred_series.get("BAMLH0A0HYM2") or {}).get("date"),
        "yield_curve_10y2y": t10y2y,
        "yield_curve_10y3m": (fred_series.get("T10Y3M") or {}).get("value"),
        "real_yield_10y_pct": real_y,
        "breakeven_10y_pct": (fred_series.get("T10YIE") or {}).get("value"),
        "us_m2_yoy_pct": m2_yoy,
        **_compute_macro_ratios_and_dxy_beta(root),
        "stress_flag": "CREDIT_TIGHTENING" if (isinstance(hy_oas, float) and hy_oas >= 4.5) else "NORMAL",
    }

    # --- 5) Polymarket Top Macro & Crypto Odds ---
    polymarket_odds: list[dict[str, Any]] = []
    if not offline:
        raw_pm, _, ms_pm, err_pm = _http_fetch(
            "https://gamma-api.polymarket.com/markets?closed=false&limit=40&order=volume24hr&ascending=false",
            timeout=8,
        )
        if raw_pm:
            try:
                mkts = json.loads(raw_pm.decode("utf-8"))
                kw = ("fed", "rate", "cut", "hike", "recession", "inflation", "cpi", "bitcoin", "btc", "eth", "gold", "tariff", "gdp", "sec")
                picked = []
                fallback_picked = []
                for m in mkts:
                    q = str(m.get("question") or "")
                    outs = m.get("outcomes") or []
                    prices = m.get("outcomePrices") or []
                    if isinstance(outs, str):
                        outs = json.loads(outs)
                    if isinstance(prices, str):
                        prices = json.loads(prices)
                    yes_pct = round(float(prices[0]) * 100.0, 1) if prices else None
                    row = {
                        "question": q[:110],
                        "yes_pct": yes_pct,
                        "vol_24h_usd_k": round(float(m.get("volume24hr") or 0.0) / 1000.0, 1),
                    }
                    if any(w in q.lower() for w in kw):
                        picked.append(row)
                    elif len(fallback_picked) < 6:
                        fallback_picked.append(row)
                polymarket_odds = (picked[:8] if picked else fallback_picked[:6])
            except Exception:  # noqa: BLE001
                pass
        _rec_feed("polymarket", bool(polymarket_odds), ms_pm, "gamma-api.polymarket.com", err_pm)

    # --- 6) SEC EDGAR Filings (Magnificent 7: NVDA, AAPL, TSLA, MSFT, GOOGL, AMZN, META) ---
    sec_filings: list[dict[str, Any]] = []
    if not offline:
        sec_ms = 0
        sec_ciks = (
            ("NVDA", "0001045810"),
            ("AAPL", "0000320193"),
            ("TSLA", "0001318605"),
            ("MSFT", "0000789019"),
            ("GOOGL", "0001652044"),
            ("AMZN", "0001018724"),
            ("META", "0001326801"),
        )
        for ticker, cik in sec_ciks:
            raw_s, _, ms_s, _ = _http_fetch(f"https://data.sec.gov/submissions/CIK{cik}.json", timeout=8)
            sec_ms += ms_s
            if raw_s:
                try:
                    sec_filings.extend(_parse_sec_submissions(json.loads(raw_s.decode("utf-8")), ticker, cik))
                except Exception:  # noqa: BLE001
                    pass
        sec_filings.sort(key=lambda x: x["date"], reverse=True)
        _rec_feed("sec_edgar", bool(sec_filings), sec_ms // len(sec_ciks), "data.sec.gov")

    # --- 7) Thai Gold 96.5% Fair Value & BTC Liq Clusters ---
    thai_gold = compute_thai_gold_965(gold_spot, usdthb_px)
    btc_liq = _compute_liq_clusters(btc_spot, btc_low7d, btc_high7d, (derivs.get("BTC") or {}).get("agg_oi_usd_m", 0.0) * 1e6)

    # Stale fallback: preserve last good cached section if an online feed transiently failed
    if not offline and prev_payload:
        fallback_map: list[tuple[str, Any, list[str]]] = [
            ("derivatives_by_asset", derivs, ["hyperliquid", "okx_funding", "okx_oi"]),
            ("options", options_data, ["deribit_options", "deribit_dvol"]),
            ("stablecoins", stablecoins, ["defillama_stables"]),
            ("mempool", mempool, ["mempool_space"]),
            ("polymarket_odds", polymarket_odds, ["polymarket"]),
            ("sec_filings", sec_filings, ["sec_edgar"]),
        ]
        for key, cur_val, fh_keys in fallback_map:
            prev_val = prev_payload.get(key)
            if not cur_val and prev_val:
                if key == "derivatives_by_asset":
                    derivs = prev_val
                elif key == "options":
                    options_data = prev_val
                elif key == "stablecoins":
                    stablecoins = prev_val
                elif key == "mempool":
                    mempool = prev_val
                elif key == "polymarket_odds":
                    polymarket_odds = prev_val
                elif key == "sec_filings":
                    sec_filings = prev_val
                for fk in fh_keys:
                    if fk in feed_health and feed_health[fk].get("status") == "FAIL":
                        feed_health[fk]["stale_fallback"] = True
        if not fred_series and (prev_payload.get("macro_liquidity") or {}).get("fed_net_liquidity"):
            macro_summary = prev_payload["macro_liquidity"]
            for fk in list(feed_health.keys()):
                if fk.startswith("fred_") and feed_health[fk].get("status") == "FAIL":
                    feed_health[fk]["stale_fallback"] = True

    # --- 7b) Alternative.me Fear & Greed + Stablecoin Depeg Alert + Optional SoSoValue ETF Flows ---
    fear_greed: dict[str, Any] = prev_payload.get("fear_greed") or {}
    depeg_alerts: list[dict[str, Any]] = []
    etf_flows: dict[str, Any] = prev_payload.get("etf_flows") or {}
    if not offline:
        raw_fg, _, ms_fg, err_fg = _http_fetch("https://api.alternative.me/fng/?limit=7", timeout=8)
        if raw_fg:
            try:
                fg_rows = (json.loads(raw_fg.decode("utf-8")).get("data") or [])
                if fg_rows:
                    v0 = int(fg_rows[0].get("value") or 50)
                    v_prev = int(fg_rows[1].get("value") or v0) if len(fg_rows) > 1 else v0
                    fear_greed = {
                        "value": v0,
                        "prev_value": v_prev,
                        "delta_1d": v0 - v_prev,
                        "classification": str(fg_rows[0].get("value_classification") or ""),
                        "source": "alternative.me",
                    }
                _rec_feed("fear_greed", bool(fear_greed), ms_fg, "api.alternative.me")
            except Exception as exc:  # noqa: BLE001
                _rec_feed("fear_greed", False, ms_fg, "api.alternative.me", str(exc)[:80])
        else:
            _rec_feed("fear_greed", False, ms_fg, "api.alternative.me", err_fg)

        # Stablecoin depeg monitor from DeFiLlama prices (alerts if USDT/USDC/DAI breaks $0.995 or $1.005)
        raw_peg, _, ms_peg, _ = _http_fetch("https://stablecoins.llama.fi/stablecoins?includePrices=true", timeout=10)
        if raw_peg:
            try:
                pegs = (json.loads(raw_peg.decode("utf-8")).get("peggedAssets") or [])
                for pa in pegs:
                    sym_p = str(pa.get("symbol") or "").upper()
                    if sym_p in ("USDT", "USDC", "DAI"):
                        px_p = pa.get("price")
                        if isinstance(px_p, (int, float)) and px_p > 0:
                            if px_p < 0.995 or px_p > 1.005:
                                depeg_alerts.append({
                                    "symbol": sym_p,
                                    "price": round(float(px_p), 5),
                                    "severity": "CRITICAL" if px_p < 0.99 else "WARN",
                                    "note_th": f"🚨 {sym_p} หลุด Peg อยู่ที่ ${px_p:.4f} — ระวังสภาพคล่องตลาดคริปโต",
                                })
                _rec_feed("stablecoin_peg", True, ms_peg, "stablecoins.llama.fi")
            except Exception:  # noqa: BLE001
                _rec_feed("stablecoin_peg", False, ms_peg, "stablecoins.llama.fi")

        # Optional SoSoValue Official Free API (10,000 calls/month free tier) when SOSOVALUE_API_KEY is configured
        soso_key = os.environ.get("SOSOVALUE_API_KEY", "").strip()
        if soso_key:
            for c_sym in ("BTC", "ETH"):
                raw_etf, _, ms_e, err_e = _http_fetch(
                    f"https://openapi.sosovalue.com/openapi/v1/etfs/summary-history?symbol={c_sym}&country_code=US&limit=5",
                    extra_headers={"x-soso-api-key": soso_key},
                    timeout=10,
                )
                if raw_etf:
                    try:
                        ed = json.loads(raw_etf.decode("utf-8"))
                        rows_e = ed.get("data") or []
                        if isinstance(rows_e, list) and rows_e:
                            etf_flows[c_sym] = rows_e[0]
                        _rec_feed(f"sosovalue_etf_{c_sym.lower()}", bool(rows_e), ms_e, "openapi.sosovalue.com")
                    except Exception as exc:  # noqa: BLE001
                        _rec_feed(f"sosovalue_etf_{c_sym.lower()}", False, ms_e, "openapi.sosovalue.com", str(exc)[:80])
                else:
                    _rec_feed(f"sosovalue_etf_{c_sym.lower()}", False, ms_e, "openapi.sosovalue.com", err_e)

    # Compact funding_oi map for downstream live_bot_league funding carry & attribution
    funding_oi_compact: dict[str, dict[str, Any]] = {}
    for sym_k, d_row in derivs.items():
        if isinstance(d_row, dict):
            funding_oi_compact[sym_k] = {
                "funding_8h_pct": d_row.get("funding_8h_pct") or d_row.get("agg_funding_8h_pct"),
                "oi_usd_m": d_row.get("agg_oi_usd_m") or d_row.get("oi_usd_m"),
                "basis_bps": d_row.get("basis_bps"),
            }

    payload = {
        "schema_version": "1.1",
        "generated_utc": now_iso,
        "offline": offline,
        "derivatives_by_asset": derivs,
        "funding_oi": funding_oi_compact,
        "orderbook_imbalance": {"BTC": btc_obi, "ETH": eth_obi},
        "taker_cvd": {"BTC": btc_cvd},
        "liquidation_clusters": {"BTC": btc_liq},
        "options": options_data,
        "spot_exchange_premium_bps": {"coinbase_vs_binance_btc_bps": spot_premium_bps},
        "stablecoins": stablecoins,
        "stablecoin_depeg_alerts": depeg_alerts,
        "fear_greed": fear_greed,
        "etf_flows": etf_flows,
        "mempool": mempool,
        "cme_weekend_gap": cme_gap,
        "macro_liquidity": macro_summary,
        "polymarket_odds": polymarket_odds,
        "sec_filings": sec_filings[:9],
        "thai_gold_965": thai_gold,
        "feed_health": feed_health,
    }
    from scripts.atomic_io import atomic_write_json

    atomic_write_json(target, payload, compact=True, keep_backup=True)
    return payload


def main() -> int:
    res = run_derivatives_macro()
    ok_cnt = sum(1 for v in res["feed_health"].values() if v["status"] == "OK")
    tot_cnt = len(res["feed_health"])
    tg = (res.get("thai_gold_965") or {}).get("fair_thb_per_baht")
    print(f"Pro Derivatives & Macro OK | feeds={ok_cnt}/{tot_cnt} | polymarket={len(res['polymarket_odds'])} | thai_gold={tg}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
