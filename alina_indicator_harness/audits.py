"""Gates 1-3: Contract, Causality (repaint / look-ahead), and Platform Equivalence audits."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from .core import Indicator, OHLC

_TIME_COLS = ("ts", "date", "datetime", "time", "close_utc", "timestamp")
_IGNORE_REF_COLS = set(OHLC) | {"volume", "vol", "o", "h", "l", "c"} | set(_TIME_COLS)


def audit_contract(ind: Indicator, df: pd.DataFrame) -> dict[str, Any]:
    """G1: verify return schema, allowed signals in {-1, 0, +1}, determinism, and non-mutation."""
    errors: list[str] = []
    snap = df.copy(deep=True)
    df1 = df.copy(deep=True)
    df2 = df.copy(deep=True)
    out1 = ind.run(df1)
    out2 = ind.run(df2)

    if not df1.equals(snap):
        errors.append("Indicator mutated caller DataFrame in place")
    if len(out1) != len(df) or not out1.index.equals(df.index):
        errors.append("Output index/length does not match input DataFrame")
        return {
            "gate": "G1_CONTRACT",
            "passed": False,
            "errors": errors,
            "n_bars": int(len(df)),
            "signal_changes": 0,
            "exposure_pct": 0.0,
        }

    if "signal" not in out1.columns:
        errors.append("Missing required 'signal' column")
        return {
            "gate": "G1_CONTRACT",
            "passed": False,
            "errors": errors,
            "n_bars": int(len(df)),
            "signal_changes": 0,
            "exposure_pct": 0.0,
        }

    try:
        sig = pd.to_numeric(out1["signal"], errors="raise").to_numpy(dtype=float)
    except Exception as exc:  # noqa: BLE001
        errors.append(f"Non-numeric 'signal' column: {exc}")
        sig = np.array([], dtype=float)

    if sig.size > 0:
        if not np.isfinite(sig).all():
            bad_n = int((~np.isfinite(sig)).sum())
            errors.append(f"Signal contains {bad_n} NaN/Inf values (warm-up bars must emit 0.0)")
        finite_sig = sig[np.isfinite(sig)]
        bad_vals = sorted({float(v) for v in finite_sig if v not in (-1.0, 0.0, 1.0)})
        if bad_vals:
            errors.append(f"Signal has disallowed values {bad_vals[:5]}; allowed {{-1, 0, +1}}")

    if list(out1.columns) != list(out2.columns) or not out1.index.equals(out2.index):
        errors.append("Non-deterministic output schema across repeated calls")
    else:
        for col in out1.columns:
            s1, s2 = out1[col], out2[col]
            if pd.api.types.is_numeric_dtype(s1) and pd.api.types.is_numeric_dtype(s2):
                a = pd.to_numeric(s1, errors="coerce").to_numpy(dtype=float)
                b = pd.to_numeric(s2, errors="coerce").to_numpy(dtype=float)
                if not np.allclose(a, b, rtol=0.0, atol=1e-12, equal_nan=True):
                    errors.append(f"Non-deterministic numeric values in column '{col}'")
                    break
            else:
                if not s1.equals(s2):
                    errors.append(f"Non-deterministic values in column '{col}'")
                    break

    if sig.size > 0 and np.isfinite(sig).all():
        changes = int(np.sum(sig[1:] != sig[:-1])) if len(sig) > 1 else 0
        exposure = round(float(100.0 * np.mean(sig != 0.0)), 2)
    else:
        changes = 0
        exposure = 0.0

    return {
        "gate": "G1_CONTRACT",
        "passed": len(errors) == 0,
        "errors": errors,
        "n_bars": int(len(df)),
        "signal_changes": changes,
        "exposure_pct": exposure,
    }


def _find_first_diff(
    a_df: pd.DataFrame,
    b_df: pd.DataFrame,
    cols: list[str],
    atol: float,
) -> tuple[int, dict[str, Any] | None]:
    """Count column-level mismatches between a_df and b_df and capture the earliest row difference."""
    mismatches = 0
    first: dict[str, Any] | None = None
    for col in cols:
        if col not in b_df.columns:
            mismatches += 1
            if first is None:
                first = {"column": col, "reason": "missing_column"}
            continue
        a = pd.to_numeric(a_df[col], errors="coerce").to_numpy(dtype=float)
        b = pd.to_numeric(b_df[col], errors="coerce").to_numpy(dtype=float)
        nan_a, nan_b = np.isnan(a), np.isnan(b)
        nan_diff = nan_a != nan_b
        both_fin = np.isfinite(a) & np.isfinite(b)
        val_diff = np.zeros(len(a), dtype=bool)
        val_diff[both_fin] = ~np.isclose(a[both_fin], b[both_fin], rtol=1e-9, atol=atol)
        inf_diff = (np.isinf(a) | np.isinf(b)) & (a != b)
        bad = nan_diff | val_diff | inf_diff
        if bad.any():
            mismatches += 1
            idx = int(np.argmax(bad))
            cand = {
                "column": col,
                "bar_index": idx,
                "timestamp": str(a_df.index[idx]),
                "full_val": None if np.isnan(a[idx]) else float(a[idx]),
                "probe_val": None if np.isnan(b[idx]) else float(b[idx]),
            }
            if first is None or idx < first.get("bar_index", 10**9):
                first = cand
    return mismatches, first


def audit_causality(
    ind: Indicator,
    df: pd.DataFrame,
    n_probes: int = 25,
    seed: int = 42,
    atol: float = 1e-9,
) -> dict[str, Any]:
    """G2: Hard fail on any repainting or look-ahead leakage (truncation replay + future scramble)."""
    full = ind.run(df.copy(deep=True))
    numeric_cols = ["signal"] + [
        c for c in full.columns if c != "signal" and pd.api.types.is_numeric_dtype(full[c])
    ]
    n = len(df)
    if n < 10:
        return {
            "gate": "G2_CAUSALITY",
            "passed": False,
            "truncation_mismatches": 1,
            "future_scramble_mismatches": 0,
            "n_probes": 0,
            "first_violation": {"type": "sample_too_short", "n_bars": n},
        }

    # Test 2A: Prefix / truncation replay
    min_k = min(n - 2, max(30, int(0.15 * n)) if n >= 40 else max(5, int(0.15 * n)))
    max_k = n - 2
    probe_set: set[int] = set()
    for special in (n - 2, n - 6, n - 15):
        if min_k <= special <= max_k:
            probe_set.add(special)
    if max_k >= min_k:
        n_lin = max(1, n_probes - len(probe_set))
        for k in np.linspace(min_k, max_k, num=n_lin, dtype=int):
            probe_set.add(int(k))
    probes = sorted(probe_set)[:max(n_probes, len(probe_set))]

    trunc_mismatches = 0
    first_violation: dict[str, Any] | None = None
    for k in probes:
        pref = ind.run(df.iloc[: k + 1].copy(deep=True))
        m_cnt, detail = _find_first_diff(full.iloc[: k + 1], pref, numeric_cols, atol=atol)
        if m_cnt > 0:
            trunc_mismatches += m_cnt
            if first_violation is None and detail is not None:
                first_violation = {"type": "truncation", "probe_k": int(k), **detail}

    # Test 2B: Future-scramble perturbation
    scramble_mismatches = 0
    rng = np.random.default_rng(seed)
    splits = sorted({int(frac * n) for frac in (0.4, 0.65, 0.85) if 5 <= int(frac * n) < n - 1})
    for s in splits:
        df_mut = df.copy(deep=True)
        tail = df_mut.iloc[s + 1 :].copy()
        n_tail = len(tail)
        scales = rng.uniform(0.3, 3.0, size=n_tail)
        for col in OHLC:
            rev = tail[col].to_numpy(dtype=float)[::-1] * scales
            tail[col] = rev
        tail["high"] = np.maximum(tail["high"], np.maximum(tail["open"], tail["close"]))
        tail["low"] = np.minimum(tail["low"], np.minimum(tail["open"], tail["close"]))
        if "volume" in tail.columns:
            tail["volume"] = tail["volume"].to_numpy(dtype=float)[::-1] * rng.uniform(0.2, 4.0, size=n_tail)
        df_mut.iloc[s + 1 :] = tail
        mut_out = ind.run(df_mut)
        m_cnt, detail = _find_first_diff(full.iloc[: s + 1], mut_out.iloc[: s + 1], numeric_cols, atol=atol)
        if m_cnt > 0:
            scramble_mismatches += m_cnt
            if first_violation is None and detail is not None:
                first_violation = {"type": "future_scramble", "split_s": int(s), **detail}

    passed = (trunc_mismatches == 0) and (scramble_mismatches == 0)
    return {
        "gate": "G2_CAUSALITY",
        "passed": passed,
        "truncation_mismatches": int(trunc_mismatches),
        "future_scramble_mismatches": int(scramble_mismatches),
        "n_probes": int(len(probes)),
        "first_violation": first_violation,
    }


def _load_reference_csv(path: str | Path) -> pd.DataFrame:
    df = pd.read_csv(path, low_memory=False)
    cols_lower = {c.lower().strip(): c for c in df.columns}
    tcol = None
    for cand in _TIME_COLS:
        if cand in cols_lower:
            tcol = cols_lower[cand]
            break
    if tcol is None:
        raise ValueError(f"{path}: reference CSV needs a timestamp column ({', '.join(_TIME_COLS)})")
    idx = pd.to_datetime(df[tcol], utc=True, errors="coerce", format="mixed")
    out = df.copy()
    out.index = idx
    out = out[out.index.notna()]
    out = out[~out.index.duplicated(keep="first")].sort_index()
    return out


def audit_equivalence(
    ind: Indicator,
    df: pd.DataFrame,
    ref_csv: str | Path | None,
    column_map: dict[str, str] | None = None,
    atol: float = 1e-4,
    rtol: float = 1e-3,
    signal_match_min: float = 0.995,
) -> dict[str, Any]:
    """G3: verify bar-by-bar equivalence against an exported TradingView / MT5 CSV."""
    if ref_csv is None:
        return {
            "gate": "G3_EQUIVALENCE",
            "status": "SKIPPED",
            "passed": None,
            "matched_bars": 0,
        }

    errors: list[str] = []
    ref = _load_reference_csv(ref_csv)
    out = ind.run(df.copy(deep=True))
    common = out.index.intersection(ref.index)
    if len(common) < 20:
        errors.append(f"Only {len(common)} overlapping bars with reference CSV (need >= 20)")
        return {
            "gate": "G3_EQUIVALENCE",
            "status": "FAIL",
            "passed": False,
            "matched_bars": int(len(common)),
            "signal_agreement": None,
            "columns": {},
            "errors": errors,
        }

    out_c = out.loc[common]
    ref_c = ref.loc[common]
    mapping: dict[str, str] = dict(column_map or {})
    if not mapping:
        for c in out_c.columns:
            if c in ref_c.columns and c.lower() not in _IGNORE_REF_COLS:
                mapping[c] = c

    if not mapping:
        errors.append("No overlapping indicator or signal columns found between output and reference CSV")
        return {
            "gate": "G3_EQUIVALENCE",
            "status": "FAIL",
            "passed": False,
            "matched_bars": int(len(common)),
            "signal_agreement": None,
            "columns": {},
            "errors": errors,
        }

    sig_agree: float | None = None
    col_stats: dict[str, dict[str, Any]] = {}
    for out_col, ref_col in mapping.items():
        if out_col not in out_c.columns or ref_col not in ref_c.columns:
            errors.append(f"Mapped column missing: '{out_col}' -> '{ref_col}'")
            continue
        a = pd.to_numeric(out_c[out_col], errors="coerce").to_numpy(dtype=float)
        b = pd.to_numeric(ref_c[ref_col], errors="coerce").to_numpy(dtype=float)
        if out_col == "signal":
            both = np.isfinite(a) & np.isfinite(b)
            agree = float(np.mean(a[both] == b[both])) if both.any() else 0.0
            sig_agree = round(agree, 6)
            col_stats[out_col] = {"ref_col": ref_col, "agreement": sig_agree}
            if agree < signal_match_min:
                errors.append(f"Signal agreement {agree:.4f} < {signal_match_min:.4f}")
            continue

        both = np.isfinite(a) & np.isfinite(b)
        nan_match = float(np.mean(np.isnan(a) == np.isnan(b)))
        if not both.any():
            errors.append(f"Column '{out_col}' has zero jointly finite observations")
            continue
        close_frac = float(np.mean(np.isclose(a[both], b[both], rtol=rtol, atol=atol)))
        max_abs = float(np.max(np.abs(a[both] - b[both])))
        sa, sb = float(np.std(a[both])), float(np.std(b[both]))
        corr = float(np.corrcoef(a[both], b[both])[0, 1]) if sa > 1e-12 and sb > 1e-12 else (
            1.0 if max_abs <= atol else 0.0
        )
        col_stats[out_col] = {
            "ref_col": ref_col,
            "within_tol_frac": round(close_frac, 6),
            "corr": round(corr, 6),
            "max_abs_diff": round(max_abs, 8),
            "nan_mask_agree": round(nan_match, 6),
        }
        if nan_match < 0.99:
            errors.append(f"Column '{out_col}' NaN mask agreement {nan_match:.4f} < 0.99")
        if close_frac < 0.99 or corr < 0.999:
            errors.append(
                f"Column '{out_col}' failed equivalence (within_tol={close_frac:.4f}, corr={corr:.6f})"
            )

    passed = len(errors) == 0
    return {
        "gate": "G3_EQUIVALENCE",
        "status": "PASS" if passed else "FAIL",
        "passed": passed,
        "matched_bars": int(len(common)),
        "signal_agreement": sig_agree,
        "columns": col_stats,
        "errors": errors,
    }
