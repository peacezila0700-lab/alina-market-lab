# ALINA Indicator Verification Report

> **PHASE C KILL POINT NOTICE — Research & Falsification Only.** A `CANDIDATE_FOR_REVIEW` verdict means the indicator survived these 6 statistical/causality gates on this sample; it is **not** live-trading ready.

## Dataset & Execution Assumptions
- **Source:** `data/universe/SPY.csv` (`sha=57b0decb9f45426c`)
- **Range:** `2000-01-03 00:00:00+00:00` → `2026-12-08 00:00:00+00:00` (`6774` bars, `~251.55` bars/yr, HL repaired: `0`)
- **Fill Rule:** Close-bar `t` signal filled at NEXT bar `open[t+1]` (zero close-fill look-ahead)
- **Cost Model:** spread `2.0 bps` RT, slippage `1.0 bps`/side, commission `1.0 bps`/side, funding `0.0 bps`/yr, short borrow `50.0 bps`/yr, shorting=`True`
- **Effective Multiple-Testing Trials (`N`):** `8`

## 6-Gate Scorecard
| Indicator | G1 Contract | G2 Causality | G3 Equiv | G4 Costs (OOS) | G5 Stats | G6 Robust | Verdict |
|---|---|---|---|---|---|---|---|
| `sma_cross(fast=20,slow=100)` | PASS | PASS | SKIP | FAIL | FAIL | PASS | **`REJECT_NO_EDGE`** |
| `rsi50(n=14)` | PASS | PASS | SKIP | FAIL | FAIL | FAIL | **`REJECT_NO_EDGE`** |
| `cci_zero(n=14)` | PASS | PASS | SKIP | FAIL | FAIL | FAIL | **`REJECT_NO_EDGE`** |
| `donchian(exit_n=20,n=55)` | PASS | PASS | SKIP | FAIL | FAIL | FAIL | **`REJECT_NO_EDGE`** |
| `bb_revert(k=2.0,n=20)` | PASS | PASS | SKIP | FAIL | FAIL | PASS | **`REJECT_NO_EDGE`** |
| `macd(fast=12,sig=9,slow=26)` | PASS | PASS | SKIP | FAIL | FAIL | FAIL | **`REJECT_NO_EDGE`** |
| `demo_lookahead(n=5)` | PASS | FAIL | — | — | — | — | **`REJECT_REPAINT`** |
| `demo_repaint_zigzag(n=5)` | PASS | FAIL | — | — | — | — | **`REJECT_REPAINT`** |

## Split Performance & Statistical Tests (Causal Indicators Only)
| Indicator | IS Sharpe | VAL Sharpe | OOS Sharpe | OOS 2x-Cost | OOS Trips | OOS DD% | Perm p | BH q | DSR | Regime/Note |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `sma_cross(fast=20,slow=100)` | +0.12 | +0.22 | +0.16 | +0.14 | 16 | -38.7% | 0.6269 | 0.8159 | 0.140 | OOS net Sharpe 0.161 < 0.50; OOS perm p=0.6269 > 0.05; OOS DSR=0. |
| `rsi50(n=14)` | -0.28 | +0.22 | -0.32 | -0.43 | 152 | -36.3% | 0.8159 | 0.8159 | 0.014 | OOS net Sharpe -0.317 < 0.50; OOS net Sharpe at 2x cost -0.426 <= |
| `cci_zero(n=14)` | -0.30 | +0.36 | -0.25 | -0.38 | 186 | -33.9% | 0.7114 | 0.8159 | 0.021 | OOS net Sharpe -0.250 < 0.50; OOS net Sharpe at 2x cost -0.381 <= |
| `donchian(exit_n=20,n=55)` | -0.13 | +0.21 | -0.16 | -0.19 | 24 | -29.2% | 0.8060 | 0.8159 | 0.033 | OOS net Sharpe -0.163 < 0.50; OOS net Sharpe at 2x cost -0.188 <= |
| `bb_revert(k=2.0,n=20)` | +0.22 | +0.24 | +0.28 | +0.23 | 49 | -13.5% | 0.1692 | 0.8159 | 0.207 | OOS net Sharpe 0.279 < 0.50; OOS perm p=0.1692 > 0.05; OOS DSR=0. |
| `macd(fast=12,sig=9,slow=26)` | -0.02 | +0.09 | -0.28 | -0.37 | 120 | -43.0% | 0.6318 | 0.8159 | 0.017 | OOS net Sharpe -0.282 < 0.50; OOS net Sharpe at 2x cost -0.374 <= |
| `demo_lookahead(n=5)` | — | — | — | — | — | — | — | — | — | REJECT_REPAINT: Causality violation (truncation): col=signal bar=1016 ts=2004-01-21 00 |
| `demo_repaint_zigzag(n=5)` | — | — | — | — | — | — | — | — | — | REJECT_REPAINT: Causality violation (truncation): col=signal bar=1016 ts=2004-01-21 00 |

## Gate 6 Details (Parameter Plateau & Causal Regime Split)
### `sma_cross(fast=20,slow=100)` — `REJECT_NO_EDGE`
- **Param Stability (IS+VAL only):** `PASS` — `9` configs, positive fraction `89%`, median Sharpe `+0.140`
- **Causal Regimes (FULL):** HIGH_VOL `+0.02` | LOW_VOL `+0.31` | UPTREND `+0.14` | DOWNTREND `+0.15`
- **Verdict Reasons:** OOS net Sharpe 0.161 < 0.50; OOS perm p=0.6269 > 0.05; OOS DSR=0.1395 < 0.95 (n_trials=8)

### `rsi50(n=14)` — `REJECT_NO_EDGE`
- **Param Stability (IS+VAL only):** `FAIL` — `5` configs, positive fraction `20%`, median Sharpe `-0.077`
- **Causal Regimes (FULL):** HIGH_VOL `-0.30` | LOW_VOL `-0.12` | UPTREND `+0.18` | DOWNTREND `-0.59`
- **Verdict Reasons:** OOS net Sharpe -0.317 < 0.50; OOS net Sharpe at 2x cost -0.426 <= 0; OOS perm p=0.8159 > 0.05; OOS DSR=0.0138 < 0.95 (n_trials=8); Parameter neighbourhood unstable on IS+VAL (frac_pos=0.2, median_sr=-0.0775)

### `cci_zero(n=14)` — `REJECT_NO_EDGE`
- **Param Stability (IS+VAL only):** `FAIL` — `6` configs, positive fraction `0%`, median Sharpe `-0.162`
- **Causal Regimes (FULL):** HIGH_VOL `-0.15` | LOW_VOL `-0.21` | UPTREND `+0.10` | DOWNTREND `-0.42`
- **Verdict Reasons:** OOS net Sharpe -0.250 < 0.50; OOS net Sharpe at 2x cost -0.381 <= 0; OOS perm p=0.7114 > 0.05; OOS DSR=0.0205 < 0.95 (n_trials=8); Parameter neighbourhood unstable on IS+VAL (frac_pos=0.0, median_sr=-0.1619)

### `donchian(exit_n=20,n=55)` — `REJECT_NO_EDGE`
- **Param Stability (IS+VAL only):** `FAIL` — `7` configs, positive fraction `14%`, median Sharpe `-0.046`
- **Causal Regimes (FULL):** HIGH_VOL `-0.29` | LOW_VOL `+0.18` | UPTREND `+0.10` | DOWNTREND `-0.25`
- **Verdict Reasons:** OOS net Sharpe -0.163 < 0.50; OOS net Sharpe at 2x cost -0.188 <= 0; OOS perm p=0.8060 > 0.05; OOS DSR=0.0327 < 0.95 (n_trials=8); Parameter neighbourhood unstable on IS+VAL (frac_pos=0.1429, median_sr=-0.0464)

### `bb_revert(k=2.0,n=20)` — `REJECT_NO_EDGE`
- **Param Stability (IS+VAL only):** `PASS` — `7` configs, positive fraction `100%`, median Sharpe `+0.169`
- **Causal Regimes (FULL):** HIGH_VOL `+0.37` | LOW_VOL `+0.10` | UPTREND `-0.09` | DOWNTREND `+0.50`
- **Verdict Reasons:** OOS net Sharpe 0.279 < 0.50; OOS perm p=0.1692 > 0.05; OOS DSR=0.2074 < 0.95 (n_trials=8)

### `macd(fast=12,sig=9,slow=26)` — `REJECT_NO_EDGE`
- **Param Stability (IS+VAL only):** `FAIL` — `7` configs, positive fraction `14%`, median Sharpe `-0.101`
- **Causal Regimes (FULL):** HIGH_VOL `+0.20` | LOW_VOL `-0.36` | UPTREND `+0.06` | DOWNTREND `-0.14`
- **Verdict Reasons:** OOS net Sharpe -0.282 < 0.50; OOS net Sharpe at 2x cost -0.374 <= 0; OOS perm p=0.6318 > 0.05; OOS DSR=0.0172 < 0.95 (n_trials=8); Parameter neighbourhood unstable on IS+VAL (frac_pos=0.1429, median_sr=-0.1012)
