"""ALINA Indicator Verification Harness (v1).

Purpose: take an indicator written by someone else (TradingView Pine, MT4/MT5 MQL, a blog post, a
"holy grail" from a forum), port it into ONE small Python class, and run it through the same six gates
every time, so the verdict comes from the data and not from the author's screenshots.

    G1  contract       output shape, allowed signal values, determinism, warm-up handled
    G2  causality      repaint / look-ahead audit (truncation replay + future-scramble test)  -> hard fail
    G3  equivalence    optional: bar-by-bar match against a CSV exported from the original platform
    G4  costs          next-bar-open fills, spread+slippage+commission+carry, cost coverage
    G5  statistics     IS/VAL permutation test, Deflated Sharpe (all trials ever run), OOS lockbox, BH-FDR
    G6  robustness     parameter-neighbourhood plateau + regime split (trend / volatility)

Nothing in here places orders. A PASS means "survived falsification on this data", not "trade it";
the project-wide Phase C Kill Point still applies.
"""
from .backtest import CostModel, cost_model_for_preset, cost_model_for_symbol  # noqa: F401
from .core import Indicator, load_ohlc  # noqa: F401
from .ensemble import INDICATOR_FAMILIES, VotingEnsembleIndicator  # noqa: F401
from .harness import HarnessConfig, evaluate, evaluate_batch, render_markdown_report  # noqa: F401

__version__ = "1.1.0"
