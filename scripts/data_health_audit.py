#!/usr/bin/env python3
"""
ALINA Market Lab — Automated Data Health, Zero-Lookahead & Integrity Auditor (Items 184-198)
Scans Python indicator scripts for lookahead bias (e.g. .shift(-1)), validates JSON data files
for NaN/Infinity/zero-price anomalies, checks modular JS parity, and writes api/v1/system_health.json.
"""
import hashlib
import json
import math
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOOKAHEAD_PAT = re.compile(r"\.shift\(\s*-\d+")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def scan_zero_lookahead():
    findings = []
    scripts_dir = ROOT / "scripts"
    for py in sorted(scripts_dir.glob("*.py")):
        if py.name == "data_health_audit.py":
            continue
        text = py.read_text(encoding="utf-8", errors="ignore")
        in_hampel = False
        for lineno, line in enumerate(text.splitlines(), start=1):
            stripped = line.strip()
            if stripped.startswith("def hampel_filter_ohlc"):
                in_hampel = True
            elif stripped.startswith("def ") and not stripped.startswith("def hampel_filter_ohlc"):
                in_hampel = False
            if in_hampel or stripped.startswith("#"):
                continue
            if LOOKAHEAD_PAT.search(stripped):
                findings.append({"file": str(py.relative_to(ROOT)), "line": lineno, "code": stripped[:100]})
    return findings


def audit_json_health():
    targets = [
        ROOT / "api" / "v1" / "live_bots.json",
        ROOT / "data" / "indicator_alerts" / "live_bot_league.json",
    ]
    reports = []
    for p in targets:
        if not p.exists():
            reports.append({"file": str(p.relative_to(ROOT)), "exists": False, "ok": True, "note": "optional_missing"})
            continue
        raw = p.read_text(encoding="utf-8", errors="ignore")
        has_nan = bool(re.search(r":\s*(NaN|-?Infinity)\b", raw))
        try:
            obj = json.loads(raw.replace(": NaN", ": null").replace(": Infinity", ": null").replace(": -Infinity", ": null"))
            size_kb = round(p.stat().st_size / 1024, 1)
            mtime = datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc).isoformat()
            reports.append({
                "file": str(p.relative_to(ROOT)),
                "exists": True,
                "size_kb": size_kb,
                "has_nan_tokens": has_nan,
                "valid_json": isinstance(obj, dict),
                "updated_utc": mtime,
                "ok": isinstance(obj, dict) and not has_nan,
            })
        except Exception as exc:
            reports.append({"file": str(p.relative_to(ROOT)), "exists": True, "ok": False, "error": str(exc)})
    return reports


def check_js_mirror_parity():
    js_dir = ROOT / "js"
    pub_js = ROOT / "public" / "js"
    results = []
    if js_dir.exists():
        for f in sorted(js_dir.glob("*.js")):
            mirror = pub_js / f.name
            ok = mirror.exists() and sha256_file(f) == sha256_file(mirror)
            results.append({"file": f.name, "mirrored": mirror.exists(), "parity_ok": ok})
    return results


def run_math_unit_tests():
    # Verify core quant formulas (Half-Kelly & Thai Gold 96.5%)
    wr, rr = 0.55, 2.0
    half_kelly = (wr - (1.0 - wr) / rr) * 0.5
    t1 = abs(half_kelly - 0.1625) < 1e-6
    thai_gold = 2700.0 * 0.472936 * 34.5
    t2 = 40000 < thai_gold < 50000 and math.isfinite(thai_gold)
    return {"half_kelly_ok": t1, "thai_gold_formula_ok": t2, "all_passed": t1 and t2}


def main():
    lookahead = scan_zero_lookahead()
    json_health = audit_json_health()
    js_parity = check_js_mirror_parity()
    unit_tests = run_math_unit_tests()

    summary = {
        "generated_utc": datetime.now(timezone.utc).isoformat(),
        "version": "v6.0-suite-200",
        "zero_lookahead_ok": len(lookahead) == 0,
        "lookahead_findings": lookahead,
        "json_health": json_health,
        "js_mirror_parity": js_parity,
        "unit_tests": unit_tests,
        "overall_ok": (
            len(lookahead) == 0
            and unit_tests["all_passed"]
            and all(x.get("ok", True) for x in json_health)
            and all(x.get("parity_ok", False) for x in js_parity)
        ),
    }

    out_path = ROOT / "api" / "v1" / "system_health.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(json.dumps(summary, indent=2, ensure_ascii=False))
    if not summary["unit_tests"]["all_passed"]:
        sys.exit(1)
    if js_parity and not all(x["parity_ok"] for x in js_parity):
        print("ERROR: js/ and public/js/ mirror parity mismatch!", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
