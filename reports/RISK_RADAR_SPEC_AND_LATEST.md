# Daily Risk Radar — Specification & Latest Reading

> **RISK MONITORING TOOL ONLY — Not a buy/sell signal generator or proof of trading edge. Phase C Kill Point remains active (0 validated directional edges across 54 experiments).**

Generated UTC: `2026-12-05T03:46:33+00:00` | Overall Risk Classification: **`ELEVATED`** | Fresh Panels: `5/9`

## 1. Panel Status, Data Sources, Freshness & Thresholds
| Panel | Last Updated | Age (d) | Freshness | Risk Class | Key Metrics | Warning |
|---|---|---:|---|---|---|---|
| `vol_term_structure` | `2026-12-04` | 1 | `FRESH` | **LOW** | `{"vix": 21.67, "slope_3m": 0.961, "slope_9d": 1.041, "vvix_pct": 0.678}` | none |
| `ofr_fsi` | `2026-12-02` | 3 | `FRESH` | **LOW** | `{"ofr_fsi": -1.783, "credit": -0.829, "volatility_sub": -0.198}` | none |
| `equity_vol_dd` | `2026-12-04` | 1 | `FRESH` | **ELEVATED** | `{"spy_close": 728.08, "rv20_pct": 27.78, "rv63_pct": 20.01, "dd_52w_pct": -6.55}` | none |
| `support_resistance` | `2026-11-21` | 14 | `STALE_WARNING` | **MODERATE** | `{"instruments": [{"instrument": "BTC", "close": 57808.3906, "s1": 55932.7956, "r1": 59382.7643,` | Levels snapshot is 14d old (regenerate build_levels) |
| `calendar_7d` | `2026-12-05` | 0 | `FRESH` | **LOW** | `{"upcoming_7d_count": 0, "events": []}` | Note: ECB/BoE 2027 dates require annual calendar extension after Dec 2026. |
| `macro_rates` | `2026-11-20` | 15 | `CRITICAL_STALE` | **LOW** | `{"ecb_dfr": 2.5, "boe_rate": 4.0, "fed_rate_proxy": 3.88, "diff_boe_ecb_dfr": 1.5, "diff_fed_ec` | CB rates stale (15d) |
| `news_stress` | `2026-12-05T03:45:22` | 0 | `FRESH` | **ELEVATED** | `{"feeds_ok": 16, "feeds_total": 16, "unique_headlines": 1989, "stress_keyword_hits": 198}` | none |
| `crypto_funding_basis` | `2026-11-21` | 14 | `CRITICAL_STALE` | **LOW** | `{"deribit_btc_24h_apr_pct": -2.88, "deribit_btc_index": 58820.48, "okx_btc_24h_apr_pct": -0.46}` | none |
| `equity_short_insider_breadth` | `2026-11-20` | 15 | `CRITICAL_STALE` | **MODERATE** | `{"regsho_mkt_short_ratio": 0.4612, "regsho_ma5": 0.4745, "regsho_surge_5v60": -0.0242, "regsho_` | FINRA RegSHO stale (15d old) |

## 2. Calibrated Risk Meta-Labeling (`Task 3 + EXP-0030/0031`, Offline Sizing & Monitor Only)
- **As-Of Date:** `2026-12-04` | **Causal Train Cutoff (`-31d` Purge+Embargo):** `2026-09-22`
- **Calibrated Probabilities (`HGBC + Platt`):** `P(VolOnset_21d) = 0.0870` | `P(TailStress_21d) = 0.3064` | `P(TB_NonDirStress_21d) = 0.3064`
- **Stationary Macro/Vol State:** `OFR_FSI_z252=0.569`, `GPR_z252=-0.919`, `d_Fed_63d=0.25`, `VIX=21.67`, `Slope3M=0.961`, `RV21=31.05%`
- **Defensive Sizing Reference (`EXP-0031`):** `VolTarget12%=38.6%` × `MetaThrottle=0.993` -> **`Equity=38.4%` / `Cash Buffer=61.6%`**

## 3. FX Intraday Rollover & Cost-Shock Guard (`EXP-0030 Track B`)
- **`EURGBP H1` Last Bar:** `2026-11-20T18:00:00+00:00` | Spread `0.8 pips` (`z72=-0.16`) | In 6h Rollover Hazard (`16–23 UTC`): `True`

## 4. Crypto Daily Trend Regime & VolTarget25% Monitor (`EXP-0041 + EXP-0043`, Monitoring Reference)
- **`BTC-USD` As-Of `2026-12-05`:** Close `$44,070.99` | `SMA(50)=$70,571.11` (`Above=False`) | `TrendEns(20..120)=0.00` | `RV21=84.95%` | `19-Coin Breadth >SMA50`: `1/19 (5.3%)`
- **Vol-Targeted Reference (`VT25%`):** `TrendEns x VT25 = 0.0%` (`SMA50 x VT25 = 0.0%`) | Cash/EFFR `100.0%`

## 5. Active Risk Alerts
- **[ELEVATED] `equity_vol_dd`:** SPY RV20=27.8%, 52w DD=-6.5%
- **[MODERATE] `equity_short_insider_breadth`:** FINRA RegSHO mkt short ratio=0.461 (z60=-2.02)

## 6. Missing Data / Staleness Warnings
- support_resistance: freshness=STALE_WARNING (age=14d)
- macro_rates: freshness=CRITICAL_STALE (age=15d)
- crypto_funding_basis: freshness=CRITICAL_STALE (age=14d)
- equity_short_insider_breadth: freshness=CRITICAL_STALE (age=15d)
