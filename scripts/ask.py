#!/usr/bin/env python3
"""
scripts/ask.py — Compose a compact, rule-enforced prompt from ALINA's derived files and call a free LLM.

Why this exists (zero-budget & mobile-ready):
  Instead of indexing 400 GB into a paid vector DB, we feed ONLY the curated ~40 KB state:
    1) briefs/latest.md                  (~6.6 KB)
    2) packs/<latest>.json               (~35 KB)
    3) compact dataset index / exp tally (~3 KB, or catalog.json if present)

Providers supported (zero GPU required):
  * gemini      Google AI Studio free tier (`GEMINI_API_KEY` or ~/.alina/gemini_key)
  * groq        Groq free tier (`GROQ_API_KEY` or ~/.alina/groq_key)
  * openrouter  OpenRouter `:free` models (`OPENROUTER_API_KEY` or ~/.alina/openrouter_key)
  * ollama      Local Ollama (http://127.0.0.1:11434) if running on a PC
  * dry-run     Print exact composed payload + byte/token estimate (no network call)

Note: Live external provider calls are UNTESTED inside this sandbox (no user API keys stored here).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SYSTEM_RULES = """You are ALINA Market Lab's research analyst. Answer in concise, direct Thai (unless asked in English).
HARD RULES (never violate):
1. Quote ONLY numbers present in the supplied brief, event pack, or experiment summary.
2. NEVER call any signal or rule an "edge" unless it passed BOTH in-sample and out-of-sample pre-registered bars.
3. Always state `n_eff` (or sample count `n`) and cost assumptions alongside any conditional return / base rate.
4. If asked about data, prices, or tests NOT in the context, reply exactly "ยังไม่ได้ทดสอบ" or "ไม่มีข้อมูลในแพ็กนี้" — NEVER fabricate numbers.
5. Never give buy/sell trade recommendations or position advice; present base rates, spreads, invalidation levels, and uncertainty."""


def _load_key(env_name: str, file_name: str) -> str:
    if os.environ.get(env_name):
        return os.environ[env_name].strip()
    p = Path.home() / ".alina" / file_name
    if p.exists():
        return p.read_text().strip()
    return ""


def _compact_catalog_summary() -> str:
    # Prefer built catalog.json if present; otherwise extract dataset IDs + titles from build_datapack.py
    cat_path = ROOT / "pack" / "ALINA_DATAPACK" / "catalog.json"
    if cat_path.exists():
        data = json.loads(cat_path.read_text())
        lines = [f"- {d['id']} [{d.get('grade', '?')}]: {d.get('title', '')}" for d in data.get("datasets", [])]
        return "\n".join(lines)
    bp = ROOT / "scripts" / "build_datapack.py"
    if bp.exists():
        txt = bp.read_text()
        matches = re.findall(r'dict\(id="([^"]+)".*?title="([^"]+)"', txt, flags=re.S)
        if matches:
            return "\n".join(f"- {i}: {t}" for i, t in matches)
    return "(catalog unavailable)"


def _experiment_tally() -> str:
    ep = ROOT / "research" / "EXPERIMENT_LOG.csv"
    if not ep.exists():
        return "Experiment tally unavailable."
    rows = list(csv.DictReader(ep.open()))
    passed = [r["exp_id"] for r in rows if "PASS" in (r.get("result_status") or "").upper()]
    tail = rows[-3:] if len(rows) >= 3 else rows
    lines = [
        f"Total registered experiments: {len(rows)} | Validated PASS: {len(passed)}",
        "Latest experiments:",
    ]
    for r in tail:
        lines.append(f"  * {r['exp_id']} ({r['hyp_id']}): {r['result_status']} — {r['decision'][:140]}")
    return "\n".join(lines)


def _compact_quant_and_hourly_summary() -> str:
    chunks: list[str] = []
    intel_p = ROOT / "data" / "indicator_alerts" / "intelligence_latest.json"
    if intel_p.exists():
        try:
            intel = json.loads(intel_p.read_text(encoding="utf-8"))
            blk = intel.get("blackout") or {}
            grades = intel.get("confidence_grades") or {}
            crowd = (intel.get("cross_asset_correlation") or {}).get("crowded_pairs") or []
            stops = (intel.get("stop_comparison") or {}).get("assets") or []
            lines = [f"Event Blackout: {blk.get('status')} — {blk.get('headline_event', 'None')}"]
            for s, g in grades.items():
                lines.append(f"  * {s}: dir={g.get('direction')} grade={g.get('grade')}({g.get('score')}) regime={g.get('regime')}")
            if crowd:
                lines.append("  * Crowded Pairs: " + ", ".join(f"{c['a']}x{c['b']}({c['corr']})" for c in crowd[:4]))
            if stops:
                lines.append("  * 2xATR Stop DD Saved: " + ", ".join(f"{r['symbol']}({r['dd_saved_pct']:+.1f}%)" for r in stops))
            meta_a = ((intel.get("meta_probability") or {}).get("assets") or {})
            if meta_a:
                lines.append("  * Walk-Forward Meta-Prob (5d): " + ", ".join(
                    f"{s}:{m.get('direction')}(win={m.get('win_prob_pct')}%,OOS={m.get('baseline_hit_rate_pct')}%,ECE={m.get('ece_pct')}%)"
                    for s, m in list(meta_a.items())[:5]
                ))
            ood_a = ((intel.get("ood_dissimilarity") or {}).get("assets") or {})
            if ood_a:
                lines.append("  * FreqAI DI Guard: " + ", ".join(
                    f"{s}:DI={d.get('di')}({d.get('status')})" for s, d in list(ood_a.items())[:5]
                ))
            cone_a = ((intel.get("price_cones") or {}).get("assets") or {})
            if cone_a:
                c_parts = []
                for s, ce in list(cone_a.items())[:5]:
                    h5 = (ce.get("horizons") or {}).get("5d") or {}
                    if h5:
                        c_parts.append(f"{s}:5d[{h5.get('low')}..{h5.get('high')},cov={h5.get('empirical_coverage_pct')}%]")
                if c_parts:
                    lines.append("  * 80% Conformal Cones: " + ", ".join(c_parts))
            chunks.append("=== QUANT INTELLIGENCE ===\n" + "\n".join(lines))
        except Exception:                                        # noqa: BLE001
            pass

    hr_p = ROOT / "data" / "indicator_alerts" / "hourly_snapshot.json"
    if hr_p.exists():
        try:
            hr = json.loads(hr_p.read_text(encoding="utf-8"))
            hlines = [f"Generated: {hr.get('generated_th', '?')}"]
            for s, r in (hr.get("symbols") or {}).items():
                hlines.append(f"  * {s}: close={r.get('close')} 1h={r.get('ret_1h_pct')}% bias={r.get('bias')}({r.get('net_vote_pct')}%)")
            chunks.append("=== HOURLY H1 SNAPSHOT ===\n" + "\n".join(hlines))
        except Exception:                                        # noqa: BLE001
            pass

    dl_p = ROOT / "data" / "indicator_alerts" / "latest_snapshot.json"
    if dl_p.exists():
        try:
            dl = json.loads(dl_p.read_text(encoding="utf-8"))
            dlines = [f"As of: {str(dl.get('as_of_utc', ''))[:10]}"]
            for s, r in (dl.get("scan_by_symbol") or {}).items():
                dlines.append(
                    f"  * {s} ({r.get('bar_date')} close={r.get('close')}): {r.get('consensus_label')} ({r.get('net_vote_pct')}%) L{r.get('long_count')}/S{r.get('short_count')}/F{r.get('flat_count')}"
                )
            chunks.append("=== DAILY 20-INDICATOR SNAPSHOT ===\n" + "\n".join(dlines))
        except Exception:                                        # noqa: BLE001
            pass
    return "\n\n".join(chunks)


def build_context(with_catalog: bool = False, max_pack_chars: int = 24000) -> str:
    parts = []
    brief_md = ROOT / "briefs" / "latest.md"
    if brief_md.exists():
        parts.append("=== BRIEFS/LATEST.MD ===\n" + brief_md.read_text().strip())

    packs = sorted((ROOT / "packs").glob("*.json"))
    if packs:
        ptxt = packs[-1].read_text().strip()
        if len(ptxt) > max_pack_chars:
            ptxt = ptxt[:max_pack_chars] + "\n... (truncated for prompt budget)"
        parts.append(f"=== {packs[-1].name} ===\n" + ptxt)

    qh = _compact_quant_and_hourly_summary()
    if qh:
        parts.append(qh)

    parts.append("=== EXPERIMENT TALLY ===\n" + _experiment_tally())
    if with_catalog:
        parts.append("=== DATASET INDEX ===\n" + _compact_catalog_summary())
    return "\n\n".join(parts)


def call_openai_compat(url: str, key: str, model: str, system: str, user_msg: str, extra_headers: dict | None = None) -> str:
    payload = json.dumps({
        "model": model,
        "temperature": 0.1,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user_msg},
        ],
    }).encode()
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, data=payload, headers=headers)
    with urllib.request.urlopen(req, timeout=90) as r:
        res = json.loads(r.read().decode())
    return res["choices"][0]["message"]["content"]


def call_gemini_native(
    key: str,
    model: str = "gemini-flash-latest",
    system: str = SYSTEM_RULES,
    user_msg: str = "",
    timeout: int = 60,
    fallback_models: tuple[str, ...] = ("gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"),
) -> str:
    """Call Google Gemini native `generateContent` REST endpoint using `X-goog-api-key`."""
    candidates = [model] + [m for m in fallback_models if m != model]
    payload = json.dumps({
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user_msg}]}],
        "generationConfig": {"temperature": 0.2},
    }).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "X-goog-api-key": key,
    }
    last_exc: Exception | None = None
    for idx, mdl in enumerate(candidates):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{mdl}:generateContent"
        req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                res = json.loads(r.read().decode("utf-8"))
            cands = res.get("candidates") or []
            if not cands:
                raise RuntimeError(f"Gemini returned empty candidates for {mdl}")
            parts = ((cands[0].get("content") or {}).get("parts")) or []
            texts = [str(p.get("text")) for p in parts if p.get("text")]
            if texts:
                return "\n".join(texts)
            raise RuntimeError(f"Gemini returned empty text parts for {mdl}")
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if getattr(exc, "code", None) in (429, 503) and idx + 1 < len(candidates):
                time.sleep(0.5)
                continue
            raise
    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Gemini request failed with no candidates")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("question", nargs="?", default="สรุปสภาวะตลาดวันนี้ base rates ที่มี n_eff ชัดเจน และจุดที่ต้องระวัง")
    ap.add_argument("--provider", choices=["dry-run", "gemini", "groq", "openrouter", "ollama"], default="dry-run")
    ap.add_argument("--dry-run", action="store_true", help="Alias for --provider dry-run")
    ap.add_argument("--model", default="")
    ap.add_argument("--with-catalog", action="store_true")
    ap.add_argument("--key", default="")
    args = ap.parse_args()
    if args.dry_run:
        args.provider = "dry-run"

    ctx = build_context(with_catalog=args.with_catalog)
    user_msg = f"{ctx}\n\n=== QUESTION ===\n{args.question}"

    if args.provider == "dry-run":
        est_tokens = (len(SYSTEM_RULES) + len(user_msg)) // 4
        print(f"[dry-run] context chars={len(user_msg):,} (~{est_tokens:,} tokens est.)")
        print(f"[dry-run] system rules chars={len(SYSTEM_RULES)}")
        print(f"[dry-run] question={args.question}")
        print("[dry-run] sections:", [line for line in user_msg.splitlines() if line.startswith("=== ")])
        return

    if args.provider == "gemini":
        key = args.key or _load_key("GEMINI_API_KEY", "gemini_key")
        if not key:
            raise SystemExit("Missing Gemini key: set GEMINI_API_KEY or save to ~/.alina/gemini_key")
        model = args.model or "gemini-flash-latest"
        print(call_gemini_native(key, model, SYSTEM_RULES, user_msg))

    elif args.provider == "groq":
        key = args.key or _load_key("GROQ_API_KEY", "groq_key")
        if not key:
            raise SystemExit("Missing Groq key: set GROQ_API_KEY or save to ~/.alina/groq_key")
        model = args.model or "llama-3.3-70b-versatile"
        url = "https://api.groq.com/openai/v1/chat/completions"
        print(call_openai_compat(url, key, model, SYSTEM_RULES, user_msg))

    elif args.provider == "openrouter":
        key = args.key or _load_key("OPENROUTER_API_KEY", "openrouter_key")
        if not key:
            raise SystemExit("Missing OpenRouter key: set OPENROUTER_API_KEY or save to ~/.alina/openrouter_key")
        model = args.model or "meta-llama/llama-3.3-70b-instruct:free"
        url = "https://openrouter.ai/api/v1/chat/completions"
        print(call_openai_compat(url, key, model, SYSTEM_RULES, user_msg))

    elif args.provider == "ollama":
        model = args.model or "qwen3:8b"
        url = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434/v1/chat/completions")
        print(call_openai_compat(url, "", model, SYSTEM_RULES, user_msg))


if __name__ == "__main__":
    main()
