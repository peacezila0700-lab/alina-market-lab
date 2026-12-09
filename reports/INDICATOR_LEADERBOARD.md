# ALINA 20-Indicator Historical Accuracy Leaderboard

> **Phase C Kill Point Active — Empirical Falsification Benchmark.** All 20 indicators passed strict G1/G2 anti-repaint checks, used next-bar `open[t+1]` fills, deducted spread+slippage+commission+short-borrow, and corrected for multiple testing (`N=20` trials per asset + BH-FDR).

- **Generated UTC:** `2026-12-09T09:09:29+00:00`
- **Assets Tested:** `SPY, BTC, ETH, EURUSD, GOLD` | **Indicators:** `20` | **Permutations/Asset:** `150`

## Cross-Asset Leaderboard (Sorted by Mean OOS Net Sharpe)
| Rank | Indicator | G2 Causal | Mean OOS Sharpe | Median OOS Sharpe | Mean OOS Bar Win% | OOS > 0 Assets | 6-Gate Candidates | Max DSR | Best Asset (OOS Sh) |
|---:|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | `ema_ribbon` | PASS | +0.686 | +0.786 | 51.8% | 5/5 | 0/5 | 0.540 | `ETH` (+1.49) |
| 2 | `causal_swing_bos` | PASS | +0.572 | +0.429 | 51.1% | 4/5 | 0/5 | 0.698 | `ETH` (+1.79) |
| 3 | `ichimoku` | PASS | +0.562 | +0.534 | 51.7% | 5/5 | 0/5 | 0.481 | `ETH` (+1.38) |
| 4 | `ttm_squeeze` | PASS | +0.459 | +0.542 | 51.6% | 4/5 | 0/5 | 0.256 | `ETH` (+0.70) |
| 5 | `rsi50` | PASS | +0.414 | +0.126 | 50.6% | 3/5 | 0/5 | 0.681 | `ETH` (+1.75) |
| 6 | `sma_cross` | PASS | +0.410 | +0.161 | 51.7% | 4/5 | 0/5 | 0.582 | `ETH` (+1.09) |
| 7 | `donchian` | PASS | +0.396 | +0.546 | 51.6% | 4/5 | 0/5 | 0.267 | `ETH` (+0.91) |
| 8 | `supertrend` | PASS | +0.202 | +0.137 | 50.1% | 4/5 | 0/5 | 0.231 | `ETH` (+0.87) |
| 9 | `adx_di` | PASS | +0.150 | +0.018 | 50.2% | 3/5 | 0/5 | 0.360 | `ETH` (+1.15) |
| 10 | `chandelier` | PASS | +0.108 | +0.039 | 49.7% | 3/5 | 0/5 | 0.116 | `ETH` (+0.53) |
| 11 | `cci_zero` | PASS | +0.031 | -0.071 | 49.2% | 2/5 | 0/5 | 0.337 | `BTC` (+0.95) |
| 12 | `williams_r` | PASS | -0.018 | -0.071 | 49.6% | 2/5 | 0/5 | 0.375 | `GOLD` (+0.69) |
| 13 | `hma_slope` | PASS | -0.027 | +0.091 | 49.4% | 3/5 | 0/5 | 0.180 | `ETH` (+0.73) |
| 14 | `heikin_ashi` | PASS | -0.048 | +0.220 | 49.6% | 3/5 | 0/5 | 0.188 | `ETH` (+0.76) |
| 15 | `psar` | PASS | -0.065 | -0.149 | 49.7% | 2/5 | 0/5 | 0.231 | `GOLD` (+0.51) |
| 16 | `macd` | PASS | -0.120 | -0.181 | 49.1% | 1/5 | 0/5 | 0.037 | `BTC` (+0.07) |
| 17 | `bb_revert` | PASS | -0.231 | -0.237 | 49.8% | 1/5 | 0/5 | 0.104 | `SPY` (+0.28) |
| 18 | `stoch_cross` | PASS | -0.328 | -0.177 | 49.8% | 1/5 | 0/5 | 0.083 | `EURUSD` (+0.24) |
| 19 | `rsi_revert` | PASS | -0.362 | -0.081 | 47.4% | 1/5 | 0/5 | 0.111 | `EURUSD` (+0.31) |
| 20 | `causal_rsi_div` | PASS | -0.539 | -0.311 | 47.5% | 0/5 | 0/5 | 0.008 | `GOLD` (-0.26) |

## Top 5 Indicators Per Asset (Out-of-Sample Lockbox)
### `SPY` (`2000-01-03` → `2026-12-08`, `6774` bars, OOS Buy&Hold Sharpe `+0.66`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `ttm_squeeze` | -0.30 | -0.15 | +0.51 | +0.49 | +4.8% | -13.5% | 0.258 | 0.242 | `REJECT_NO_EDGE` |
| `bb_revert` | +0.22 | +0.24 | +0.28 | +0.23 | +2.9% | -13.5% | 0.172 | 0.104 | `REJECT_NO_EDGE` |
| `ichimoku` | -0.01 | +0.31 | +0.19 | +0.15 | +1.8% | -25.9% | 0.536 | 0.074 | `REJECT_NO_EDGE` |
| `ema_ribbon` | -0.00 | +0.47 | +0.19 | +0.15 | +1.7% | -23.8% | 0.523 | 0.071 | `REJECT_NO_EDGE` |
| `sma_cross` | +0.12 | +0.22 | +0.16 | +0.14 | +1.3% | -38.7% | 0.629 | 0.064 | `REJECT_NO_EDGE` |

### `BTC` (`2014-09-17` → `2026-12-09`, `4467` bars, OOS Buy&Hold Sharpe `-0.01`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `cci_zero` | +1.08 | -0.45 | +0.95 | +0.88 | +39.9% | -46.0% | 0.026 | 0.337 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +1.28 | +0.35 | +0.79 | +0.77 | +28.0% | -35.1% | 0.086 | 0.249 | `REJECT_NO_EDGE` |
| `rsi50` | +1.11 | +0.32 | +0.75 | +0.70 | +27.7% | -38.4% | 0.079 | 0.234 | `REJECT_NO_EDGE` |
| `ttm_squeeze` | +0.68 | +0.53 | +0.55 | +0.53 | +13.4% | -41.7% | 0.232 | 0.145 | `REJECT_NO_EDGE` |
| `donchian` | +1.07 | +0.20 | +0.55 | +0.53 | +14.7% | -33.0% | 0.199 | 0.145 | `REJECT_NO_EDGE` |

### `ETH` (`2017-11-09` → `2026-12-09`, `3318` bars, OOS Buy&Hold Sharpe `-0.17`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `causal_swing_bos` | +0.68 | +0.29 | +1.79 | +1.78 | +172.6% | -38.9% | 0.040 | 0.698 | `REJECT_NO_EDGE` |
| `rsi50` | +1.01 | +0.07 | +1.75 | +1.73 | +165.9% | -32.9% | 0.033 | 0.681 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +1.07 | -0.08 | +1.49 | +1.48 | +108.3% | -36.5% | 0.046 | 0.540 | `REJECT_NO_EDGE` |
| `ichimoku` | +0.72 | +0.08 | +1.38 | +1.36 | +88.3% | -28.7% | 0.046 | 0.481 | `REJECT_NO_EDGE` |
| `adx_di` | +0.64 | +0.53 | +1.15 | +1.13 | +69.0% | -48.5% | 0.093 | 0.360 | `REJECT_NO_EDGE` |

### `EURUSD` (`2003-12-01` → `2026-12-09`, `5974` bars, OOS Buy&Hold Sharpe `+0.13`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `rsi_revert` | -0.09 | +0.08 | +0.31 | +0.24 | +1.3% | -9.4% | 0.245 | 0.111 | `REJECT_NO_EDGE` |
| `causal_swing_bos` | +0.14 | -0.54 | +0.30 | +0.21 | +2.0% | -10.9% | 0.139 | 0.102 | `REJECT_NO_EDGE` |
| `stoch_cross` | -0.14 | +0.14 | +0.24 | +0.05 | +1.3% | -9.7% | 0.291 | 0.083 | `REJECT_NO_EDGE` |
| `supertrend` | -0.11 | -0.45 | +0.21 | +0.12 | +1.3% | -17.1% | 0.258 | 0.072 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +0.09 | -0.31 | +0.17 | +0.08 | +0.9% | -9.4% | 0.205 | 0.063 | `REJECT_NO_EDGE` |

### `GOLD` (`2000-08-30` → `2026-12-09`, `6595` bars, OOS Buy&Hold Sharpe `+0.82`)
| Indicator | IS Sh | VAL Sh | OOS Sh | OOS 2xCost | OOS CAGR% | OOS DD% | Perm p | DSR | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `sma_cross` | -0.16 | +0.10 | +0.92 | +0.91 | +17.4% | -26.9% | 0.040 | 0.582 | `REJECT_NO_EDGE` |
| `causal_swing_bos` | -0.08 | -0.20 | +0.88 | +0.86 | +16.5% | -32.3% | 0.046 | 0.545 | `REJECT_NO_EDGE` |
| `ema_ribbon` | +0.02 | -0.31 | +0.80 | +0.77 | +13.6% | -18.0% | 0.040 | 0.470 | `REJECT_NO_EDGE` |
| `williams_r` | +0.17 | +0.14 | +0.69 | +0.64 | +12.3% | -25.9% | 0.026 | 0.375 | `REJECT_NO_EDGE` |
| `ichimoku` | -0.15 | +0.00 | +0.58 | +0.53 | +8.8% | -16.1% | 0.126 | 0.283 | `REJECT_NO_EDGE` |
