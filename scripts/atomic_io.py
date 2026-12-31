#!/usr/bin/env python3
"""Atomic JSON & file I/O helpers with NaN sanitization and corruption protection.

Guarantees:
- Never writes half-truncated files (writes to same-directory tempfile, flushes + fsyncs,
  verifies JSON parse, then atomically swaps via `os.replace`).
- Strips/converts non-JSON-compliant `NaN` / `Infinity` floats to `None` before serialization.
- Preserves a `.bak` copy on disk for critical state files when requested.
"""
from __future__ import annotations

import json
import math
import os
import shutil
import tempfile
from pathlib import Path
from typing import Any


def sanitize_for_json(obj: Any) -> Any:
    """Recursively replace NaN/Infinity floats with None so output is strict RFC 8259 JSON."""
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    if isinstance(obj, dict):
        return {str(k): sanitize_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_for_json(v) for v in obj]
    return obj


def atomic_write_text(path: Path | str, content: str) -> None:
    """Atomically write UTF-8 text via same-dir tempfile + fsync + os.replace."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=str(target.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, target)
    except Exception:
        try:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
        except OSError:
            pass
        raise


def atomic_write_json(
    path: Path | str,
    data: Any,
    *,
    indent: int | None = None,
    compact: bool = True,
    keep_backup: bool = False,
) -> int:
    """Validate, sanitize, serialize (allow_nan=False), verify parse, and atomically write JSON.

    Returns written byte size.
    """
    target = Path(path)
    clean = sanitize_for_json(data)
    if indent is not None:
        payload = json.dumps(clean, ensure_ascii=False, indent=indent, allow_nan=False)
    elif compact:
        payload = json.dumps(clean, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    else:
        payload = json.dumps(clean, ensure_ascii=False, allow_nan=False)

    # Verify round-trip parse before touching target file
    json.loads(payload)

    if keep_backup and target.is_file() and target.stat().st_size > 2:
        bak = target.with_suffix(target.suffix + ".bak")
        try:
            shutil.copy2(target, bak)
        except OSError:
            pass

    atomic_write_text(target, payload)
    return len(payload.encode("utf-8"))


def safe_read_json(
    path: Path | str,
    *,
    fallback_bak: bool = True,
    default: Any = None,
) -> Any:
    """Safely read JSON, optionally trying `<path>.bak` if primary file is corrupted."""
    target = Path(path)
    candidates = [target]
    if fallback_bak:
        candidates.append(target.with_suffix(target.suffix + ".bak"))
    for cand in candidates:
        if not cand.is_file():
            continue
        try:
            raw = cand.read_text(encoding="utf-8")
            if not raw.strip():
                continue
            return json.loads(raw)
        except Exception:  # noqa: BLE001
            continue
    return default
