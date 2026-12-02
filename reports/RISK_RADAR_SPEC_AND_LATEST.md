# Daily Risk Radar — Specification & Latest Reading

> **RISK MONITORING TOOL ONLY — Not a buy/sell signal generator or proof of trading edge. Phase C Kill Point remains active (0 validated directional edges across 54 experiments).**

Generated UTC: `2026-12-02T17:45:33+00:00` | Overall Risk Classification: **`HIGH`** | Fresh Panels: `5/9`

## 1. Panel Status, Data Sources, Freshness & Thresholds
| Panel | Last Updated | Age (d) | Freshness | Risk Class | Key Metrics | Warning |
|---|---|---:|---|---|---|---|
| `vol_term_structure` | `2026-12-01` | 1 | `FRESH` | **LOW** | `{"vix": 19.26, "slope_3m": 0.927, "slope_9d": 1.008, "vvix_pct": 0.253}` | none |
| `ofr_fsi` | `2026-11-30` | 2 | `FRESH` | **LOW** | `{"ofr_fsi": -1.659, "credit": -0.782, "volatility_sub": -0.074}` | none |
| `equity_vol_dd` | `2026-12-02` | 0 | `FRESH` | **HIGH** | `{"spy_close": 740.44, "rv20_pct": 32.17, "rv63_pct": 19.94, "dd_52w_pct": -4.96}` | none |
| `support_resistance` | `2026-11-21` | 11 | `STALE_WARNING` | **MODERATE** | `{"instruments": [{"instrument": "BTC", "close": 57808.3906, "s1": 55932.7956, "r1": 59382.7643,` | Levels snapshot is 11d old (regenerate build_levels) |
| `calendar_7d` | `2026-12-02` | 0 | `FRESH` | **MODERATE** | `{"upcoming_7d_count": 1, "events": [{"date": "2026-12-04", "event": "NFP_approx", "detail": "fi` | Note: ECB/BoE 2027 dates require annual calendar extension after Dec 2026. |
| `macro_rates` | `2026-11-20` | 12 | `CRITICAL_STALE` | **LOW** | `{"ecb_dfr": 2.5, "boe_rate": 4.0, "fed_rate_proxy": 3.88, "diff_boe_ecb_dfr": 1.5, "diff_fed_ec` | CB rates stale (12d) |
| `news_stress` | `2026-12-02T17:44:31` | 0 | `FRESH` | **ELEVATED** | `{"feeds_ok": 16, "feeds_total": 16, "unique_headlines": 1555, "stress_keyword_hits": 153}` | none |
| `crypto_funding_basis` | `2026-11-21` | 11 | `CRITICAL_STALE` | **LOW** | `{"deribit_btc_24h_apr_pct": -2.88, "deribit_btc_index": 58820.48, "okx_btc_24h_apr_pct": -0.46}` | none |
| `equity_short_insider_breadth` | `2026-11-20` | 12 | `CRITICAL_STALE` | **MODERATE** | `{"regsho_mkt_short_ratio": 0.4612, "regsho_ma5": 0.4745, "regsho_surge_5v60": -0.0242, "regsho_` | FINRA RegSHO stale (12d old) |

## 2. Calibrated Risk Meta-Labeling (`Task 3 + EXP-0030/0031`, Offline Sizing & Monitor Only)
- **As-Of Date:** `2026-12-02` | **Causal Train Cutoff (`-31d` Purge+Embargo):** `2026-09-18`
- **Calibrated Probabilities (`HGBC + Platt`):** `P(VolOnset_21d) = 0.0834` | `P(TailStress_21d) = 0.2595` | `P(TB_NonDirStress_21d) = 0.2595`
- **Stationary Macro/Vol State:** `OFR_FSI_z252=0.774`, `GPR_z252=-0.915`, `d_Fed_63d=0.25`, `VIX=19.26`, `Slope3M=0.927`, `RV21=31.38%`
- **Defensive Sizing Reference (`EXP-0031`):** `VolTarget12%=38.2%` × `MetaThrottle=1.0` -> **`Equity=38.2%` / `Cash Buffer=61.8%`**

## 3. FX Intraday Rollover & Cost-Shock Guard (`EXP-0030 Track B`)
- **`EURGBP H1` Last Bar:** `2026-11-20T18:00:00+00:00` | Spread `0.8 pips` (`z72=-0.16`) | In 6h Rollover Hazard (`16–23 UTC`): `True`

## 4. Crypto Daily Trend Regime & VolTarget25% Monitor (`EXP-0041 + EXP-0043`, Monitoring Reference)
- **`BTC-USD` As-Of `2026-12-02`:** Close `$59,411.21` | `SMA(50)=$71,919.42` (`Above=False`) | `TrendEns(20..120)=0.00` | `RV21=43.87%` | `19-Coin Breadth >SMA50`: `1/19 (5.3%)`
- **Vol-Targeted Reference (`VT25%`):** `TrendEns x VT25 = 0.0%` (`SMA50 x VT25 = 0.0%`) | Cash/EFFR `100.0%`

## 5. Active Risk Alerts
- **[HIGH] `equity_vol_dd`:** SPY RV20=32.2%, 52w DD=-5.0%
- **[MODERATE] `equity_short_insider_breadth`:** FINRA RegSHO mkt short ratio=0.461 (z60=-2.02)

## 6. Missing Data / Staleness Warnings
- support_resistance: freshness=STALE_WARNING (age=11d)
- macro_rates: freshness=CRITICAL_STALE (age=12d)
- crypto_funding_basis: freshness=CRITICAL_STALE (age=11d)
- equity_short_insider_breadth: freshness=CRITICAL_STALE (age=12d)
