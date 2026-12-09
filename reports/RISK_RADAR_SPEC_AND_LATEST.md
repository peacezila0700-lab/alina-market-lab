# Daily Risk Radar — Specification & Latest Reading

> **RISK MONITORING TOOL ONLY — Not a buy/sell signal generator or proof of trading edge. Phase C Kill Point remains active (0 validated directional edges across 54 experiments).**

Generated UTC: `2026-12-09T08:59:04+00:00` | Overall Risk Classification: **`ELEVATED`** | Fresh Panels: `9/9`

## 1. Panel Status, Data Sources, Freshness & Thresholds
| Panel | Last Updated | Age (d) | Freshness | Risk Class | Key Metrics | Warning |
|---|---|---:|---|---|---|---|
| `vol_term_structure` | `2026-12-08` | 1 | `FRESH` | **LOW** | `{"vix": 21.83, "slope_3m": 0.957, "slope_9d": 1.071, "vvix_pct": 0.637}` | none |
| `ofr_fsi` | `2026-12-04` | 5 | `FRESH` | **LOW** | `{"ofr_fsi": -1.864, "credit": -0.791, "volatility_sub": -0.203}` | none |
| `equity_vol_dd` | `2026-12-08` | 1 | `FRESH` | **ELEVATED** | `{"spy_close": 724.36, "rv20_pct": 26.5, "rv63_pct": 20.08, "dd_52w_pct": -7.02}` | none |
| `support_resistance` | `2026-12-09` | 0 | `FRESH` | **MODERATE** | `{"instruments": [{"instrument": "BTC", "close": 48483.1406, "s1": 47382.1862, "r1": 49039.6432,` | none |
| `calendar_7d` | `2026-12-09` | 0 | `FRESH` | **ELEVATED** | `{"upcoming_7d_count": 1, "events": [{"date": "2026-12-09", "event": "FOMC", "detail": "decision` | none |
| `macro_rates` | `2026-12-08` | 1 | `FRESH` | **LOW** | `{"ecb_dfr": 2.5, "boe_rate": 4.0, "fed_rate_proxy": 3.89, "diff_boe_ecb_dfr": 1.5, "diff_fed_ec` | none |
| `news_stress` | `2026-12-09T08:57:19` | 0 | `FRESH` | **ELEVATED** | `{"feeds_ok": 16, "feeds_total": 16, "unique_headlines": 2362, "stress_keyword_hits": 230}` | none |
| `crypto_funding_basis` | `2026-12-09` | 0 | `FRESH` | **LOW** | `{"deribit_btc_24h_apr_pct": -0.77, "deribit_btc_index": 48229.43, "okx_btc_24h_apr_pct": 0.23}` | none |
| `equity_short_insider_breadth` | `2026-12-08` | 1 | `FRESH` | **LOW** | `{"regsho_mkt_short_ratio": 0.5009, "regsho_ma5": 0.4964, "regsho_surge_5v60": 0.0021, "regsho_z` | none |

## 2. Calibrated Risk Meta-Labeling (`Task 3 + EXP-0030/0031`, Offline Sizing & Monitor Only)
- **As-Of Date:** `2026-12-08` | **Causal Train Cutoff (`-31d` Purge+Embargo):** `2026-09-24`
- **Calibrated Probabilities (`HGBC + Platt`):** `P(VolOnset_21d) = 0.1048` | `P(TailStress_21d) = 0.2463` | `P(TB_NonDirStress_21d) = 0.2463`
- **Stationary Macro/Vol State:** `OFR_FSI_z252=0.435`, `GPR_z252=-0.923`, `d_Fed_63d=0.26`, `VIX=21.83`, `Slope3M=0.957`, `RV21=27.29%`
- **Defensive Sizing Reference (`EXP-0031`):** `VolTarget12%=44.0%` × `MetaThrottle=1.0` -> **`Equity=44.0%` / `Cash Buffer=56.0%`**

## 3. FX Intraday Rollover & Cost-Shock Guard (`EXP-0030 Track B`)
- **`EURGBP H1` Last Bar:** `2026-11-20T18:00:00+00:00` | Spread `0.8 pips` (`z72=-0.16`) | In 6h Rollover Hazard (`16–23 UTC`): `True`

## 4. Crypto Daily Trend Regime & VolTarget25% Monitor (`EXP-0041 + EXP-0043`, Monitoring Reference)
- **`BTC-USD` As-Of `2026-12-09`:** Close `$48,483.14` | `SMA(50)=$67,055.19` (`Above=False`) | `TrendEns(20..120)=0.00` | `RV21=88.11%` | `19-Coin Breadth >SMA50`: `1/19 (5.3%)`
- **Vol-Targeted Reference (`VT25%`):** `TrendEns x VT25 = 0.0%` (`SMA50 x VT25 = 0.0%`) | Cash/EFFR `100.0%`

## 5. Active Risk Alerts
- **[ELEVATED] `equity_vol_dd`:** SPY RV20=26.5%, 52w DD=-7.0%
- **[ELEVATED] `calendar_7d`:** FOMC decision within next 7 days (historically 1.19x SPY abs move)

## 6. Missing Data / Staleness Warnings
- None.
