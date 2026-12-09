# ALINA 20-Indicator Historical Accuracy Leaderboard

> **Phase C Kill Point Active — Empirical Falsification Benchmark.** All 20 indicators passed strict G1/G2 anti-repaint checks, used next-bar `open[t+1]` fills, deducted asset-class friction (`spread + slippage + commission + short-borrow`), and corrected for multiple testing (`N=20` trials per asset + BH-FDR).

- **Generated UTC:** `2026-12-09T09:51:13+00:00` | **Cost Mode:** `asset_class_preset`
- **Assets Tested:** `SPY, BTC, ETH, EURUSD, GOLD` | **Indicators:** `20` | **Effective Independent Factors (`N_eff`):** `3.69/20` | **Permutations/Asset:** `150`

## 1. Cross-Asset Leaderboard — Long / Short (Sorted by Mean OOS Net Sharpe)
| Rank | Indicator | Family | G2 Causal | Mean OOS Sh | Median OOS Sh | Mean WF Pos | OOS > 0 | 6-Gate Pass | Max DSR | Best Asset |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `ema_ribbon` | trend | PASS | +0.679 | +0.730 | 80% | 5/5 | 0/5 | 0.522 | `ETH` (+1.45) |
| 2 | `causal_swing_bos` | trend | PASS | +0.567 | +0.376 | 64% | 4/5 | 0/5 | 0.683 | `ETH` (+1.76) |
| 3 | `ichimoku` | trend | PASS | +0.552 | +0.462 | 84% | 5/5 | 0/5 | 0.454 | `ETH` (+1.33) |
| 4 | `ttm_squeeze` | momentum | PASS | +0.452 | +0.517 | 64% | 5/5 | 0/5 | 0.251 | `ETH` (+0.66) |
| 5 | `sma_cross` | trend | PASS | +0.406 | +0.164 | 76% | 4/5 | 0/5 | 0.583 | `ETH` (+1.07) |
| 6 | `rsi50` | momentum | PASS | +0.398 | +0.101 | 60% | 3/5 | 0/5 | 0.646 | `ETH` (+1.68) |
| 7 | `donchian` | trend | PASS | +0.390 | +0.511 | 64% | 4/5 | 0/5 | 0.266 | `ETH` (+0.88) |
| 8 | `supertrend` | trend | PASS | +0.194 | +0.144 | 52% | 4/5 | 0/5 | 0.217 | `ETH` (+0.83) |
| 9 | `adx_di` | trend | PASS | +0.140 | +0.007 | 52% | 3/5 | 0/5 | 0.337 | `ETH` (+1.10) |
| 10 | `chandelier` | trend | PASS | +0.091 | +0.055 | 60% | 4/5 | 0/5 | 0.101 | `ETH` (+0.47) |
| 11 | `cci_zero` | momentum | PASS | -0.002 | -0.104 | 52% | 1/5 | 0/5 | 0.251 | `BTC` (+0.79) |
| 12 | `williams_r` | mean_reversion | PASS | -0.028 | -0.121 | 48% | 2/5 | 0/5 | 0.366 | `GOLD` (+0.68) |
| 13 | `hma_slope` | trend | PASS | -0.047 | +0.069 | 56% | 3/5 | 0/5 | 0.151 | `ETH` (+0.64) |
| 14 | `heikin_ashi` | trend | PASS | -0.080 | +0.036 | 48% | 3/5 | 0/5 | 0.160 | `ETH` (+0.62) |
| 15 | `psar` | trend | PASS | -0.081 | -0.259 | 36% | 2/5 | 0/5 | 0.219 | `GOLD` (+0.49) |
| 16 | `macd` | momentum | PASS | -0.134 | -0.111 | 44% | 0/5 | 0/5 | 0.025 | `BTC` (-0.04) |
| 17 | `bb_revert` | mean_reversion | PASS | -0.240 | -0.171 | 36% | 1/5 | 0/5 | 0.108 | `SPY` (+0.29) |
| 18 | `stoch_cross` | mean_reversion | PASS | -0.339 | -0.162 | 36% | 1/5 | 0/5 | 0.115 | `EURUSD` (+0.33) |
| 19 | `rsi_revert` | mean_reversion | PASS | -0.365 | -0.077 | 48% | 1/5 | 0/5 | 0.127 | `EURUSD` (+0.35) |
| 20 | `causal_rsi_div` | mean_reversion | PASS | -0.547 | -0.353 | 24% | 0/5 | 0/5 | 0.007 | `GOLD` (-0.27) |

## 2. Cross-Asset Leaderboard — Long-Only / Spot Only (Zero Shorting)
| Rank | Indicator | Family | G2 Causal | Mean OOS Sh | Median OOS Sh | Mean WF Pos | OOS > 0 | 6-Gate Pass | Max DSR | Best Asset |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `causal_swing_bos` | trend | PASS | +0.625 | +0.325 | 80% | 5/5 | 0/5 | 0.689 | `ETH` (+1.32) |
| 2 | `ema_ribbon` | trend | PASS | +0.577 | +0.624 | 76% | 5/5 | 0/5 | 0.607 | `GOLD` (+0.95) |
| 3 | `ichimoku` | trend | PASS | +0.537 | +0.425 | 88% | 5/5 | 0/5 | 0.439 | `SPY` (+0.75) |
| 4 | `rsi50` | momentum | PASS | +0.522 | +0.519 | 76% | 4/5 | 0/5 | 0.379 | `ETH` (+1.20) |
| 5 | `sma_cross` | trend | PASS | +0.494 | +0.607 | 76% | 4/5 | 0/5 | 0.669 | `GOLD` (+1.03) |
| 6 | `ttm_squeeze` | momentum | PASS | +0.474 | +0.241 | 80% | 5/5 | 0/5 | 0.558 | `SPY` (+0.88) |
| 7 | `supertrend` | trend | PASS | +0.394 | +0.582 | 76% | 4/5 | 0/5 | 0.414 | `SPY` (+0.72) |
| 8 | `donchian` | trend | PASS | +0.306 | +0.242 | 68% | 4/5 | 0/5 | 0.441 | `GOLD` (+0.76) |
| 9 | `chandelier` | trend | PASS | +0.295 | +0.258 | 68% | 5/5 | 0/5 | 0.291 | `SPY` (+0.58) |
| 10 | `cci_zero` | momentum | PASS | +0.229 | +0.380 | 68% | 3/5 | 0/5 | 0.209 | `BTC` (+0.65) |
| 11 | `hma_slope` | trend | PASS | +0.192 | +0.241 | 72% | 4/5 | 0/5 | 0.295 | `GOLD` (+0.59) |
| 12 | `williams_r` | mean_reversion | PASS | +0.192 | -0.015 | 72% | 2/5 | 0/5 | 0.691 | `GOLD` (+1.05) |
| 13 | `heikin_ashi` | trend | PASS | +0.162 | +0.045 | 72% | 3/5 | 0/5 | 0.486 | `GOLD` (+0.81) |
| 14 | `psar` | trend | PASS | +0.139 | +0.141 | 72% | 3/5 | 0/5 | 0.565 | `GOLD` (+0.91) |
| 15 | `macd` | momentum | PASS | +0.129 | +0.011 | 72% | 3/5 | 0/5 | 0.190 | `GOLD` (+0.44) |
| 16 | `adx_di` | trend | PASS | +0.105 | +0.357 | 60% | 3/5 | 0/5 | 0.204 | `GOLD` (+0.46) |
| 17 | `rsi_revert` | mean_reversion | PASS | -0.030 | +0.042 | 72% | 3/5 | 0/5 | 0.430 | `GOLD` (+0.76) |
| 18 | `bb_revert` | mean_reversion | PASS | -0.117 | -0.105 | 68% | 2/5 | 0/5 | 0.338 | `SPY` (+0.64) |
| 19 | `stoch_cross` | mean_reversion | PASS | -0.203 | +0.049 | 64% | 3/5 | 0/5 | 0.210 | `GOLD` (+0.48) |
| 20 | `causal_rsi_div` | mean_reversion | PASS | -0.375 | -0.212 | 48% | 2/5 | 0/5 | 0.135 | `SPY` (+0.34) |

## 3. Causal Multi-Indicator Ensemble vs Buy & Hold (6-Gate Benchmark)
| Symbol | Strategy | G2 | OOS Sharpe | Buy&Hold Sh | OOS 2xCost | WF Pos | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `SPY` | `Top5_Consensus_LS` | PASS | +0.00 | +0.66 | -0.03 | 80%(5) | -1.0% | -29.5% | 0.682 | 0.503 | `REJECT_NO_EDGE` |
| `SPY` | `Top5_Consensus_LO` | PASS | +0.39 | +0.66 | +0.36 | 80%(5) | +3.0% | -16.2% | 0.596 | 0.813 | `REJECT_NO_EDGE` |
| `SPY` | `All20_Majority_VolGate90_LO` | PASS | -0.00 | +0.66 | -0.08 | 80%(5) | -0.4% | -24.7% | 0.914 | 0.498 | `REJECT_NO_EDGE` |
| `BTC` | `Top5_Consensus_LS` | PASS | +0.23 | -0.01 | +0.14 | 100%(5) | +1.1% | -50.2% | 0.245 | 0.639 | `REJECT_NO_EDGE` |
| `BTC` | `Top5_Consensus_LO` | PASS | -0.03 | -0.01 | -0.09 | 80%(5) | -3.4% | -34.7% | 0.377 | 0.478 | `REJECT_NO_EDGE` |
| `BTC` | `All20_Majority_VolGate90_LO` | PASS | +0.01 | -0.01 | -0.13 | 80%(5) | -2.4% | -30.4% | 0.338 | 0.508 | `REJECT_NO_EDGE` |
| `ETH` | `Top5_Consensus_LS` | PASS | +1.46 | -0.17 | +1.41 | 80%(5) | +100.6% | -38.2% | 0.040 | 0.977 | `CANDIDATE_FOR_REVIEW` |
| `ETH` | `Top5_Consensus_LO` | PASS | +0.69 | -0.17 | +0.66 | 80%(5) | +19.0% | -36.2% | 0.073 | 0.829 | `INSUFFICIENT_SAMPLE` |
| `ETH` | `All20_Majority_VolGate90_LO` | PASS | +0.53 | -0.17 | +0.45 | 100%(5) | +13.3% | -46.5% | 0.139 | 0.771 | `REJECT_NO_EDGE` |
| `EURUSD` | `Top5_Consensus_LS` | PASS | +0.37 | +0.13 | +0.33 | 60%(5) | +2.2% | -9.2% | 0.152 | 0.790 | `REJECT_NO_EDGE` |
| `EURUSD` | `Top5_Consensus_LO` | PASS | +0.19 | +0.13 | +0.16 | 60%(5) | +0.8% | -7.0% | 0.278 | 0.661 | `REJECT_NO_EDGE` |
| `EURUSD` | `All20_Majority_VolGate90_LO` | PASS | +0.09 | +0.13 | -0.01 | 40%(5) | +0.3% | -8.1% | 0.318 | 0.579 | `REJECT_NO_EDGE` |
| `GOLD` | `Top5_Consensus_LS` | PASS | +0.75 | +0.82 | +0.72 | 40%(5) | +12.5% | -19.2% | 0.046 | 0.955 | `REJECT_NO_EDGE` |
| `GOLD` | `Top5_Consensus_LO` | PASS | +0.88 | +0.82 | +0.86 | 80%(5) | +12.7% | -19.2% | 0.086 | 0.974 | `REJECT_NO_EDGE` |
| `GOLD` | `All20_Majority_VolGate90_LO` | PASS | +0.71 | +0.82 | +0.63 | 80%(5) | +8.2% | -13.0% | 0.139 | 0.936 | `REJECT_NO_EDGE` |

## 4. Redundancy & Correlation Audit (Mean `N_eff` = `3.69` independent dimensions out of `20`)
| Indicator A | Indicator B | Assets `|corr|>=0.80` | Mean Corr |
|---|---|---:|---:|
| `ema_ribbon` | `ichimoku` | 5/5 | +0.864 |
| `adx_di` | `rsi50` | 1/5 | +0.801 |

## 5. Top 5 Indicators Per Asset (Long/Short Out-of-Sample Lockbox)
### `SPY` (`2000-01-03` → `2026-12-08`, `6774` bars, OOS Buy&Hold Sharpe `+0.66`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | WF Pos | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `ttm_squeeze` | -0.29 | -0.14 | +0.52 | +0.50 | 40%(5) | +4.9% | -13.4% | 0.265 | 0.246 | `REJECT_NO_EDGE` |
| `bb_revert` | +0.22 | +0.25 | +0.29 | +0.25 | 100%(5) | +3.0% | -13.4% | 0.179 | 0.108 | `REJECT_NO_EDGE` |
| `ichimoku` | +0.00 | +0.32 | +0.20 | +0.17 | 80%(5) | +1.9% | -25.6% | 0.536 | 0.077 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +0.00 | +0.48 | +0.19 | +0.17 | 100%(5) | +1.8% | -23.6% | 0.523 | 0.074 | `REJECT_NO_EDGE` |
| `sma_cross` | +0.13 | +0.22 | +0.16 | +0.15 | 80%(5) | +1.3% | -38.7% | 0.629 | 0.065 | `REJECT_NO_EDGE` |

### `BTC` (`2014-09-17` → `2026-12-09`, `4467` bars, OOS Buy&Hold Sharpe `-0.01`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | WF Pos | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `cci_zero` | +0.99 | -0.60 | +0.79 | +0.56 | 100%(5) | +29.8% | -48.2% | 0.026 | 0.251 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +1.25 | +0.30 | +0.73 | +0.65 | 100%(5) | +25.0% | -35.7% | 0.086 | 0.222 | `REJECT_NO_EDGE` |
| `rsi50` | +1.04 | +0.22 | +0.63 | +0.46 | 100%(5) | +20.5% | -39.6% | 0.079 | 0.179 | `REJECT_NO_EDGE` |
| `donchian` | +1.06 | +0.17 | +0.51 | +0.46 | 100%(5) | +13.1% | -34.8% | 0.199 | 0.133 | `REJECT_NO_EDGE` |
| `ttm_squeeze` | +0.66 | +0.48 | +0.49 | +0.42 | 100%(5) | +11.4% | -42.7% | 0.232 | 0.126 | `REJECT_NO_EDGE` |

### `ETH` (`2017-11-09` → `2026-12-09`, `3318` bars, OOS Buy&Hold Sharpe `-0.17`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | WF Pos | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `causal_swing_bos` | +0.65 | +0.25 | +1.76 | +1.72 | 80%(5) | +166.8% | -39.2% | 0.040 | 0.683 | `REJECT_NO_EDGE` |
| `rsi50` | +0.95 | -0.05 | +1.68 | +1.59 | 100%(5) | +153.4% | -33.9% | 0.033 | 0.646 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +1.05 | -0.13 | +1.45 | +1.41 | 80%(5) | +104.0% | -37.3% | 0.046 | 0.522 | `REJECT_NO_EDGE` |
| `ichimoku` | +0.68 | +0.02 | +1.33 | +1.26 | 100%(5) | +83.1% | -29.1% | 0.046 | 0.454 | `REJECT_NO_EDGE` |
| `adx_di` | +0.59 | +0.46 | +1.10 | +1.04 | 80%(5) | +64.1% | -49.5% | 0.093 | 0.337 | `REJECT_NO_EDGE` |

### `EURUSD` (`2003-12-01` → `2026-12-09`, `5974` bars, OOS Buy&Hold Sharpe `+0.13`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | WF Pos | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `rsi_revert` | -0.07 | +0.11 | +0.35 | +0.31 | 80%(5) | +1.4% | -9.3% | 0.245 | 0.127 | `REJECT_NO_EDGE` |
| `causal_swing_bos` | +0.17 | -0.47 | +0.35 | +0.31 | 60%(5) | +2.4% | -10.6% | 0.139 | 0.122 | `REJECT_NO_EDGE` |
| `stoch_cross` | -0.09 | +0.24 | +0.33 | +0.23 | 60%(5) | +1.8% | -9.2% | 0.291 | 0.115 | `REJECT_NO_EDGE` |
| `supertrend` | -0.07 | -0.38 | +0.26 | +0.23 | 40%(5) | +1.7% | -16.7% | 0.258 | 0.089 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +0.12 | -0.24 | +0.23 | +0.19 | 80%(5) | +1.3% | -9.0% | 0.205 | 0.078 | `REJECT_NO_EDGE` |

### `GOLD` (`2000-08-30` → `2026-12-09`, `6595` bars, OOS Buy&Hold Sharpe `+0.82`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | WF Pos | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `sma_cross` | -0.16 | +0.10 | +0.92 | +0.91 | 60%(5) | +17.4% | -26.9% | 0.040 | 0.583 | `REJECT_NO_EDGE` |
| `causal_swing_bos` | -0.09 | -0.20 | +0.88 | +0.86 | 60%(5) | +16.5% | -32.4% | 0.046 | 0.545 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +0.01 | -0.31 | +0.79 | +0.76 | 40%(5) | +13.5% | -18.1% | 0.033 | 0.467 | `REJECT_NO_EDGE` |
| `williams_r` | +0.16 | +0.12 | +0.68 | +0.62 | 60%(5) | +12.1% | -26.4% | 0.026 | 0.366 | `REJECT_NO_EDGE` |
| `ichimoku` | -0.16 | -0.01 | +0.56 | +0.51 | 60%(5) | +8.6% | -16.2% | 0.126 | 0.275 | `REJECT_NO_EDGE` |
