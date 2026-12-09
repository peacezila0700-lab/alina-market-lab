"""Core contract: OHLC loading and the Indicator base class every ported indicator implements."""
from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, ClassVar

import numpy as np
import pandas as pd

OHLC = ["open", "high", "low", "close"]


def load_ohlc(path: str | Path) -> pd.DataFrame:
    """Load any OHLC CSV in this repo into a clean frame indexed by UTC timestamp.

    Accepts `date` or `ts` time columns and `open/high/low/close` or `o/h/l/c` (+ optional volume/vol).
    Sorts ascending (some collectors write newest-first), drops duplicate timestamps (keeps first) and
    rows with non-finite or non-positive prices, and checks high >= max(open, close) >= min(open, close) >= low.
    """
    df = pd.read_csv(path, low_memory=False)
    cols = {c.lower().strip(): c for c in df.columns}
    tcol = cols.get("ts") or cols.get("date") or cols.get("datetime") or cols.get("time") or cols.get("close_utc")
    if tcol is None:
        raise ValueError(f"{path}: need a ts/date column")
    out = pd.DataFrame(index=pd.to_datetime(df[tcol], utc=True, errors="coerce", format="mixed"))
    for full, short in (("open", "o"), ("high", "h"), ("low", "l"), ("close", "c"), ("volume", "vol")):
        src = cols.get(full) or cols.get(short)
        if src is not None:
            out[full] = pd.to_numeric(df[src].values, errors="coerce")
    if "close" not in out:
        raise ValueError(f"{path}: need at least a close column")
    for c in ("open", "high", "low"):
        if c not in out:
            out[c] = out["close"]
    out = out[out.index.notna()]
    out = out[~out.index.duplicated(keep="first")].sort_index()
    good = np.isfinite(out[OHLC]).all(axis=1) & (out[OHLC] > 0).all(axis=1)
    out = out[good]
    bad_hl = (out["high"] + 1e-12 < out[["open", "close"]].max(axis=1)) | \
             (out["low"] - 1e-12 > out[["open", "close"]].min(axis=1))
    if bad_hl.any():
        # repair by widening (never shrink): keeps the bar but makes the range consistent
        out.loc[bad_hl, "high"] = out.loc[bad_hl, ["high", "open", "close"]].max(axis=1)
        out.loc[bad_hl, "low"] = out.loc[bad_hl, ["low", "open", "close"]].min(axis=1)
    out.index.name = "ts"
    out.attrs["source"] = str(path)
    out.attrs["n_hl_repaired"] = int(bad_hl.sum())
    return out


def frame_hash(df: pd.DataFrame) -> str:
    h = hashlib.sha256()
    h.update(pd.util.hash_pandas_object(df[OHLC], index=True).values.tobytes())
    return h.hexdigest()[:16]


def periods_per_year(index: pd.DatetimeIndex) -> float:
    """Infer bars/year from the median bar spacing and the observed trading-days pattern."""
    if len(index) < 3:
        return 252.0
    dt = pd.Series(index).diff().dropna().dt.total_seconds().median()
    if dt >= 20 * 3600:                                # daily-ish bars
        years = (index[-1] - index[0]).days / 365.25
        return float(len(index) / years) if years > 0.5 else 252.0
    return float(365.25 * 24 * 3600 / dt)              # intraday: assume 24/7 unless proven otherwise


@dataclass
class Indicator:
    """Base class. Subclass it, set `name`, `defaults`, and implement `compute`.

    THE CONTRACT (this is what G1/G2 enforce):
      * `compute(df)` receives OHLC bars that are ALREADY CLOSED, oldest first.
      * It returns a DataFrame on the same index with at least a `signal` column in {-1, 0, +1}
        = the position you would want to HOLD after this bar closes (+1 long, -1 short, 0 flat).
        Extra columns (the raw indicator lines) are encouraged: G2/G3 audit them too.
      * Row t may only use rows <= t. No centred windows, no shift(-k), no future highs/lows,
        no "confirmed later" pivots written back into the past. G2 will catch it.
      * Warm-up rows may be NaN in the indicator lines; their signal must be 0.
    The harness, not the indicator, decides execution: signal at close t -> filled at OPEN of t+1.
    """

    name: ClassVar[str] = "base"
    defaults: ClassVar[dict[str, Any]] = {}
    # parameter -> list of alternative values for the G6 neighbourhood scan
    neighbourhood: ClassVar[dict[str, list[Any]]] = {}
    source: ClassVar[str] = "unspecified"           # where the original came from (URL, licence)
    params: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        merged = dict(self.defaults)
        merged.update(self.params or {})
        self.params = merged

    # -- to implement -------------------------------------------------------------------------
    def compute(self, df: pd.DataFrame) -> pd.DataFrame:  # pragma: no cover - abstract
        raise NotImplementedError

    # -- helpers ------------------------------------------------------------------------------
    def with_params(self, **kw: Any) -> "Indicator":
        p = dict(self.params)
        p.update(kw)
        return type(self)(params=p)

    @property
    def tag(self) -> str:
        return f"{self.name}(" + ",".join(f"{k}={v}" for k, v in sorted(self.params.items())) + ")"

    def run(self, df: pd.DataFrame) -> pd.DataFrame:
        out = self.compute(df[OHLC + [c for c in ("volume",) if c in df]].copy())
        if not isinstance(out, pd.DataFrame) or "signal" not in out:
            raise TypeError(f"{self.name}.compute must return a DataFrame with a 'signal' column")
        return out


def crossover_state(fast: pd.Series, slow: pd.Series) -> pd.Series:
    """+1 while fast > slow, -1 while fast < slow, 0 when undefined (a causal 'state' signal)."""
    s = np.sign(fast - slow)
    return s.where(fast.notna() & slow.notna(), 0.0).fillna(0.0)


def cross_events(x: pd.Series, level: float = 0.0) -> pd.Series:
    """+1 on the bar x crosses up through level, -1 on cross down, 0 otherwise (strict, like EarnForex)."""
    prev = x.shift(1)
    up = (prev < level) & (x > level)
    dn = (prev > level) & (x < level)
    return pd.Series(np.where(up, 1.0, np.where(dn, -1.0, 0.0)), index=x.index)


def hold_last_event(events: pd.Series) -> pd.Series:
    """Turn sparse +1/-1 arrow events into a held position (stop-and-reverse on each opposite arrow)."""
    return events.replace(0.0, np.nan).ffill().fillna(0.0)
