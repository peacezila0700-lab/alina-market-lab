# ALINA Audit: 8 Famous Open-Source TradingView Indicators

> **PAPER / OBSERVATION ONLY — Phase C Kill Point Active.** Every indicator was ported strictly causally (`open[t+1]` fills + asset-class costs + G1/G2 anti-repaint + Circular-Shift + DSR + WF + G6 parameter plateau).

- **Generated UTC:** `2026-12-09T10:18:18+00:00` | **Cost Mode:** `asset_class_preset`
- **Assets Tested:** `SPY, BTC, ETH, EURUSD, GOLD` | **Indicators:** `8` | **G2 Anti-Repaint Pass:** `8/8` | **Effective Independent Factors (`N_eff`):** `3.59/8`

## Repaint & Look-Ahead Traps Stripped Before Testing
- **`ut_bot_alerts`:** Real OHLC closes only (Heikin Ashi fill cheat explicitly disabled)
- **`wavetrend_lazybear`:** Causal LazyBear core only (VuManChu Cipher B `offset=-2` divergence removed)
- **`lorentzian_knn`:** Strictly causal training labels (`j + horizon <= t` only; zero future leakage)
- **`supertrend_ai`:** Causal t-1 return feedback + deterministic 1D K-Means clustering
- **`cm_williams_vix_fix`:** Long-only panic-spike detector (never emits unhedged short legs)

## 1. Cross-Asset Ranking — Long / Short (Sorted by Mean OOS Net Sharpe)
| Rank | Indicator | Family | G2 Causal | Mean OOS Sh | Median OOS Sh | Mean WF Pos | OOS > 0 | 6-Gate Pass | Max DSR | Best Asset |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `range_filter` | trend | PASS | +0.247 | +0.141 | 52% | 5/5 | 0/5 | 0.234 | `ETH` (+0.54) |
| 2 | `supertrend_ai` | trend_ai | PASS | +0.178 | +0.234 | 56% | 3/5 | 0/5 | 0.345 | `BTC` (+0.68) |
| 3 | `cm_williams_vix_fix` | volatility_reversion | PASS | +0.174 | -0.062 | 52% | 2/5 | 0/5 | 0.587 | `GOLD` (+0.73) |
| 4 | `ssl_channel` | trend | PASS | +0.170 | +0.032 | 56% | 3/5 | 0/5 | 0.321 | `BTC` (+0.64) |
| 5 | `ut_bot_alerts` | trend | PASS | +0.075 | +0.104 | 60% | 3/5 | 0/5 | 0.348 | `ETH` (+0.80) |
| 6 | `lorentzian_knn` | ml_knn | PASS | -0.114 | -0.334 | 32% | 2/5 | 0/5 | 0.588 | `BTC` (+1.08) |
| 7 | `qqe_mod` | momentum | PASS | -0.116 | -0.165 | 52% | 1/5 | 0/5 | 0.166 | `BTC` (+0.31) |
| 8 | `wavetrend_lazybear` | mean_reversion | PASS | -0.131 | -0.146 | 48% | 2/5 | 0/5 | 0.267 | `BTC` (+0.54) |

## 2. Cross-Asset Ranking — Long-Only / Spot Only
| Rank | Indicator | Family | G2 Causal | Mean OOS Sh | Median OOS Sh | Mean WF Pos | OOS > 0 | 6-Gate Pass | Max DSR | Best Asset |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `range_filter` | trend | PASS | +0.408 | +0.378 | 76% | 5/5 | 0/5 | 0.454 | `GOLD` (+0.59) |
| 2 | `ssl_channel` | trend | PASS | +0.367 | +0.474 | 72% | 4/5 | 0/5 | 0.472 | `SPY` (+0.60) |
| 3 | `supertrend_ai` | trend_ai | PASS | +0.361 | +0.311 | 72% | 5/5 | 0/5 | 0.378 | `BTC` (+0.55) |
| 4 | `qqe_mod` | momentum | PASS | +0.308 | +0.389 | 76% | 4/5 | 0/5 | 0.589 | `SPY` (+0.73) |
| 5 | `ut_bot_alerts` | trend | PASS | +0.291 | +0.194 | 76% | 5/5 | 0/5 | 0.345 | `ETH` (+0.53) |
| 6 | `cm_williams_vix_fix` | volatility_reversion | PASS | +0.174 | -0.062 | 52% | 2/5 | 0/5 | 0.587 | `GOLD` (+0.73) |
| 7 | `wavetrend_lazybear` | mean_reversion | PASS | +0.128 | +0.102 | 76% | 3/5 | 0/5 | 0.359 | `GOLD` (+0.47) |
| 8 | `lorentzian_knn` | ml_knn | PASS | +0.081 | +0.111 | 68% | 3/5 | 0/5 | 0.367 | `BTC` (+0.72) |

## 3. Head-to-Head Top 15: 8 Famous TV vs 20 Standard Built-in Indicators (LS Mean OOS Sharpe)
| Combined Rank | Source Group | Indicator | Family | Mean OOS Sh | WF Pos | 6-Gate Pass | Best Asset |
|---:|---|---|---|---:|---:|---:|---|
| 1 | `builtin_20` | `ema_ribbon` | trend | +0.679 | 80% | 0/5 | `ETH` (+1.45) |
| 2 | `builtin_20` | `causal_swing_bos` | trend | +0.567 | 64% | 0/5 | `ETH` (+1.76) |
| 3 | `builtin_20` | `ichimoku` | trend | +0.552 | 84% | 0/5 | `ETH` (+1.33) |
| 4 | `builtin_20` | `ttm_squeeze` | momentum | +0.452 | 64% | 0/5 | `ETH` (+0.66) |
| 5 | `builtin_20` | `sma_cross` | trend | +0.406 | 76% | 0/5 | `ETH` (+1.07) |
| 6 | `builtin_20` | `rsi50` | momentum | +0.398 | 60% | 0/5 | `ETH` (+1.68) |
| 7 | `builtin_20` | `donchian` | trend | +0.390 | 64% | 0/5 | `ETH` (+0.88) |
| 8 | `famous_tv` | `range_filter` | trend | +0.247 | 52% | 0/5 | `ETH` (+0.54) |
| 9 | `builtin_20` | `supertrend` | trend | +0.194 | 52% | 0/5 | `ETH` (+0.83) |
| 10 | `famous_tv` | `supertrend_ai` | trend_ai | +0.178 | 56% | 0/5 | `BTC` (+0.68) |
| 11 | `famous_tv` | `cm_williams_vix_fix` | volatility_reversion | +0.174 | 52% | 0/5 | `GOLD` (+0.73) |
| 12 | `famous_tv` | `ssl_channel` | trend | +0.170 | 56% | 0/5 | `BTC` (+0.64) |
| 13 | `builtin_20` | `adx_di` | trend | +0.140 | 52% | 0/5 | `ETH` (+1.10) |
| 14 | `builtin_20` | `chandelier` | trend | +0.091 | 60% | 0/5 | `ETH` (+0.47) |
| 15 | `famous_tv` | `ut_bot_alerts` | trend | +0.075 | 60% | 0/5 | `ETH` (+0.80) |

## 4. Latest Snapshot Signals (Paper Observation Only)
| Symbol | Bar Date | Close | `range_filter` | `supertrend_ai` | `cm_williams_vix_fix` | `ssl_channel` | `ut_bot_alerts` | `lorentzian_knn` | `qqe_mod` | `wavetrend_lazybear` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `SPY` | `2026-12-08` | 724.4 | +1 | +1 | +0 | -1 | +1 | -1 | -1 | -1 |
| `BTC` | `2026-12-09` | 4.824e+04 | -1 | -1 | +0 | -1 | -1 | -1 | +1 | +1 |
| `ETH` | `2026-12-09` | 1437 | -1 | -1 | +0 | -1 | -1 | -1 | +1 | +1 |
| `EURUSD` | `2026-12-09` | 1.087 | -1 | -1 | +1 | -1 | -1 | +1 | +1 | +1 |
| `GOLD` | `2026-12-09` | 3793 | -1 | +1 | +0 | +1 | +1 | +1 | +1 | +1 |
