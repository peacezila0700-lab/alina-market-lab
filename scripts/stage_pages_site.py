#!/usr/bin/env python3
"""Stage a clean, compact `_site/` directory for GitHub Actions Pages deploy.

Copies only the PWA shell, API v1 endpoints (including `api/v1/history/`),
and live dashboard JSON feeds — omitting heavy research corpora (`data/ea_kb`,
`data/sec`, `data/universe`, `data/stocks`, `.git`).
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

SINGLE_FILES: tuple[str, ...] = (
    "index.html",
    "pro_v5.js",
    "manifest.json",
    "sw.js",
    "app-icon.svg",
    "pwa-192x192.png",
    "pwa-512x512.png",
    "pwa-maskable-512x512.png",
    "apple-touch-icon.png",
    "robots.txt",
    "AI_STUDIO_API_SPEC.md",
    "briefs/latest.json",
    "dashboard/alina_today.html",
    "legacy_v1.html",
    "data/paper_autonomous_state.json",
    "data/experiment_memory.json",
    "data/omega_ml_state.json",
    "data/risk_radar/latest.json",
    "data/collect/pipeline_health.json",
    "data/collect/system_health.json",
    "data/collect/last_errors.json",
    "data/levels/levels_latest.csv",
    "data/news/catalysts_latest.json",
    "data/news/catalyst_ledger.json",
    "data/news/market_attribution.json",
    "data/news/econ_calendar_cache.json",
    "data/recaps/telegram_archive_index.json",
)


def stage_site(root: Path = ROOT, out_dir: Path | None = None) -> dict[str, Any]:
    target = out_dir if out_dir is not None else (root / "_site")
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)
    (target / ".nojekyll").write_text("", encoding="utf-8")

    copied = 0
    total_bytes = 0

    def _copy_file(src: Path, rel: str) -> None:
        nonlocal copied, total_bytes
        if not src.is_file():
            return
        dst = target / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        copied += 1
        total_bytes += src.stat().st_size

    # If Vite frontend is built (`dist/index.html`), copy compiled bundle FIRST so
    # root raw `index.html` (pointing to `/src/main.tsx`) never overwrites it.
    dist_dir = root / "dist"
    has_dist = (dist_dir / "index.html").is_file()
    if has_dist:
        for src in sorted(dist_dir.rglob("*")):
            if src.is_file():
                _copy_file(src, src.relative_to(dist_dir).as_posix())
    else:
        pub_dir = root / "public"
        if pub_dir.is_dir():
            for src in sorted(pub_dir.rglob("*")):
                if src.is_file():
                    _copy_file(src, src.relative_to(pub_dir).as_posix())

    for rel in SINGLE_FILES:
        if has_dist and rel == "index.html":
            continue
        dst = target / rel
        if dst.is_file() and has_dist and rel in {
            "manifest.json", "sw.js", "app-icon.svg",
            "pwa-192x192.png", "pwa-512x512.png",
            "pwa-maskable-512x512.png", "apple-touch-icon.png",
        }:
            continue
        _copy_file(root / rel, rel)

    # Copy upgraded modular JS assets (js/*.js)
    js_dir = root / "js"
    if js_dir.is_dir():
        for src in sorted(js_dir.glob("*.js")):
            if src.is_file():
                _copy_file(src, src.relative_to(root).as_posix())

    # Copy API v1 (including api/v1/history/*.json)
    api_dir = root / "api" / "v1"
    if api_dir.is_dir():
        for src in sorted(api_dir.rglob("*.json")):
            if src.is_file():
                _copy_file(src, src.relative_to(root).as_posix())

    # Copy data/pro/*.json and *.json.gz
    pro_dir = root / "data" / "pro"
    if pro_dir.is_dir():
        for src in sorted(pro_dir.glob("*.json*")):
            if src.is_file() and (src.name.endswith(".json") or src.name.endswith(".json.gz")):
                _copy_file(src, src.relative_to(root).as_posix())

    # Copy data/history/*.json
    hist_dir = root / "data" / "history"
    if hist_dir.is_dir():
        for src in sorted(hist_dir.glob("*.json")):
            if src.is_file():
                _copy_file(src, src.relative_to(root).as_posix())

    # Copy data/recaps/*.json (for Telegram /recap and /archive via GitHub Pages)
    recaps_dir = root / "data" / "recaps"
    if recaps_dir.is_dir():
        for src in sorted(recaps_dir.glob("*.json")):
            if src.is_file():
                _copy_file(src, src.relative_to(root).as_posix())

    # Copy live JSONs & H1 journal under data/indicator_alerts/
    ind_dir = root / "data" / "indicator_alerts"
    if ind_dir.is_dir():
        for src in sorted(ind_dir.glob("*.json")):
            if src.is_file():
                _copy_file(src, src.relative_to(root).as_posix())

    # Copy Phase 4 Freqtrade dry-run strategy exports
    strat_dir = root / "strategies"
    if strat_dir.is_dir():
        for name in ("AlinaCoreEngineAStrategy.py", "freqtrade_config.dryrun.json"):
            src = strat_dir / name
            if src.is_file():
                _copy_file(src, f"strategies/{name}")

    bad_json: list[str] = []
    for jf in target.rglob("*.json"):
        try:
            import json as _json

            def _reject_const(tok: str) -> None:
                raise ValueError(f"Non-RFC8259 JSON token: {tok}")

            _json.loads(jf.read_text(encoding="utf-8"), parse_constant=_reject_const)
        except Exception:
            bad_json.append(jf.relative_to(target).as_posix())

    total_mb = round(total_bytes / (1024.0 * 1024.0), 2)
    return {
        "out_dir": str(target),
        "files_copied": copied,
        "total_bytes": total_bytes,
        "total_mb": total_mb,
        "bad_json": bad_json,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Stage compact _site directory for GitHub Pages")
    ap.add_argument("--out", default=str(ROOT / "_site"))
    ap.add_argument("--max-mb", type=float, default=160.0)
    args = ap.parse_args(argv)
    res = stage_site(root=ROOT, out_dir=Path(args.out))
    print(f"Pages site staged: {res['files_copied']} files ({res['total_mb']:.2f} MB) -> {res['out_dir']}")
    if res["bad_json"]:
        print(f"ERROR: Invalid staged JSON files: {res['bad_json']}", file=sys.stderr)
        return 2
    if res["total_mb"] > args.max_mb:
        print(f"WARN: Staged site exceeds {args.max_mb:.1f} MB ({res['total_mb']:.2f} MB)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
