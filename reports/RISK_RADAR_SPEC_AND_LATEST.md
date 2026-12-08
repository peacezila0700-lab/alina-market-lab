# Daily Risk Radar — Specification & Latest Reading

> **RISK MONITORING TOOL ONLY — Not a buy/sell signal generator or proof of trading edge. Phase C Kill Point remains active (0 validated directional edges across 54 experiments).**

Generated UTC: `2026-12-08T07:51:53+00:00` | Overall Risk Classification: **`ELEVATED`** | Fresh Panels: `5/9`

## 1. Panel Status, Data Sources, Freshness & Thresholds
| Panel | Last Updated | Age (d) | Freshness | Risk Class | Key Metrics | Warning |
|---|---|---:|---|---|---|---|
| `vol_term_structure` | `2026-12-07` | 1 | `FRESH` | **ELEVATED** | `{"vix": 23.26, "slope_3m": 0.977, "slope_9d": 1.091, "vvix_pct": 0.751}` | none |
| `ofr_fsi` | `2026-12-03` | 5 | `FRESH` | **LOW** | `{"ofr_fsi": -2.227, "credit": -0.815, "volatility_sub": -0.494}` | none |
| `equity_vol_dd` | `2026-12-07` | 1 | `FRESH` | **ELEVATED** | `{"spy_close": 721.14, "rv20_pct": 27.94, "rv63_pct": 20.06, "dd_52w_pct": -7.44}` | none |
| `support_resistance` | `2026-11-21` | 17 | `CRITICAL_STALE` | **MODERATE** | `{"instruments": [{"instrument": "BTC", "close": 57808.3906, "s1": 55932.7956, "r1": 59382.7643,` | Levels snapshot is 17d old (regenerate build_levels) |
| `calendar_7d` | `2026-12-08` | 0 | `FRESH` | **LOW** | `{"upcoming_7d_count": 0, "events": []}` | Note: ECB/BoE 2027 dates require annual calendar extension after Dec 2026. |
| `macro_rates` | `2026-11-20` | 18 | `CRITICAL_STALE` | **LOW** | `{"ecb_dfr": 2.5, "boe_rate": 4.0, "fed_rate_proxy": 3.88, "diff_boe_ecb_dfr": 1.5, "diff_fed_ec` | CB rates stale (18d) |
| `news_stress` | `2026-12-08T07:50:30` | 0 | `FRESH` | **ELEVATED** | `{"feeds_ok": 16, "feeds_total": 16, "unique_headlines": 2158, "stress_keyword_hits": 213}` | none |
| `crypto_funding_basis` | `2026-11-21` | 17 | `CRITICAL_STALE` | **LOW** | `{"deribit_btc_24h_apr_pct": -2.88, "deribit_btc_index": 58820.48, "okx_btc_24h_apr_pct": -0.46}` | none |
| `equity_short_insider_breadth` | `2026-11-20` | 18 | `CRITICAL_STALE` | **MODERATE** | `{"regsho_mkt_short_ratio": 0.4612, "regsho_ma5": 0.4745, "regsho_surge_5v60": -0.0242, "regsho_` | FINRA RegSHO stale (18d old) |

## 2. Calibrated Risk Meta-Labeling (`Task 3 + EXP-0030/0031`, Offline Sizing & Monitor Only)
- **As-Of Date:** `2026-12-07` | **Causal Train Cutoff (`-31d` Purge+Embargo):** `2026-09-23`
- **Calibrated Probabilities (`HGBC + Platt`):** `P(VolOnset_21d) = 0.1294` | `P(TailStress_21d) = 0.2995` | `P(TB_NonDirStress_21d) = 0.2995`
- **Stationary Macro/Vol State:** `OFR_FSI_z252=-0.137`, `GPR_z252=-0.921`, `d_Fed_63d=0.25`, `VIX=23.26`, `Slope3M=0.977`, `RV21=27.27%`
- **Defensive Sizing Reference (`EXP-0031`):** `VolTarget12%=44.0%` × `MetaThrottle=1.0` -> **`Equity=44.0%` / `Cash Buffer=56.0%`**

## 3. FX Intraday Rollover & Cost-Shock Guard (`EXP-0030 Track B`)
- **`EURGBP H1` Last Bar:** `2026-11-20T18:00:00+00:00` | Spread `0.8 pips` (`z72=-0.16`) | In 6h Rollover Hazard (`16–23 UTC`): `True`

## 4. Crypto Daily Trend Regime & VolTarget25% Monitor (`EXP-0041 + EXP-0043`, Monitoring Reference)
- **`BTC-USD` As-Of `2026-12-08`:** Close `$47,560.26` | `SMA(50)=$67,749.60` (`Above=False`) | `TrendEns(20..120)=0.00` | `RV21=87.09%` | `19-Coin Breadth >SMA50`: `1/19 (5.3%)`
- **Vol-Targeted Reference (`VT25%`):** `TrendEns x VT25 = 0.0%` (`SMA50 x VT25 = 0.0%`) | Cash/EFFR `100.0%`

## 5. Active Risk Alerts
- **[ELEVATED] `equity_vol_dd`:** SPY RV20=27.9%, 52w DD=-7.4%
- **[MODERATE] `equity_short_insider_breadth`:** FINRA RegSHO mkt short ratio=0.461 (z60=-2.02)

## 6. Missing Data / Staleness Warnings
- support_resistance: freshness=CRITICAL_STALE (age=17d)
- macro_rates: freshness=CRITICAL_STALE (age=18d)
- crypto_funding_basis: freshness=CRITICAL_STALE (age=17d)
- equity_short_insider_breadth: freshness=CRITICAL_STALE (age=18d)
