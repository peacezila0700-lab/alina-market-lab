#!/usr/bin/env python3
"""Unified Quant Intelligence Engine for ALINA Market Lab (Items #10-#20).

Computes deterministically (0 AI API key required):
  - Event Blackout calendar guard (24h/72h/7d before FOMC, CPI, NFP, ECB, BOJ) [#17]
  - Top 3 market-moving Thai news digest from free RSS headlines [#10]
  - Forward Auto-Demote indicator reliability weights from journal outcomes [#15]
  - Causal Top-5 Ensemble + Kaufman ER Chop Filter + Volume Smart-Money flow [#11, #12, #14]
  - Multi-factor Confidence Grades A/B/C per asset [#13]
  - 60-day Cross-Asset Return Correlation matrix [#18]
  - Crash Stress-Test (2020 COVID, 2022 Rate Shock, 2023 Bank Shock) + OOS 10,000 THB curve [#19]
  - Causal 2xATR Trailing Stop vs No-Stop DD reduction audit [#20]
  - Safe Position Sizing calculator (1% risk budget per trade in THB) [#16]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from alina_indicator_harness.backtest import cost_model_for_symbol, run_backtest  # noqa: E402
from alina_indicator_harness.core import load_ohlc, periods_per_year  # noqa: E402
from alina_indicator_harness.ensemble import VotingEnsembleIndicator  # noqa: E402
from alina_indicator_harness.indicators import REGISTRY, wilder_atr  # noqa: E402
from alina_indicator_harness.stats import make_splits  # noqa: E402
from my_indicators.volume_smart_money import (  # noqa: E402
    ChaikinMoneyFlow,
    MoneyFlowIndex,
    OBVMomentum,
    RegimeFilteredEnsemble,
    RollingVWAPCross,
)

try:
    from my_indicators.famous_open_source_tv import RangeFilterDW  # noqa: E402
except Exception:                                                # noqa: BLE001
    RangeFilterDW = None

if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))
import quant_alpha_v2  # noqa: E402

HIGH_IMPACT_PATTERN = re.compile(r"\b(FOMC|CPI|NFP|NON[- ]?FARM|PAYROLL|PCE|ECB|BOJ|BOE|FED|RATE|GDP)\b", re.I)

NEWS_TAG_RULES: list[tuple[str, str, str]] = [
    (r"\b(fed|fomc|powell|rate|cpi|inflation|payroll|treasury|yield|bond)\b", "ดอกเบี้ย/เศรษฐกิจโลก", "กระทบทั้งหุ้น ทอง และคริปโตโดยตรง"),
    (r"\b(gold|silver|oil|crude|opec|commodity)\b", "ทองคำ/สินค้าโภคภัณฑ์", "จับตาทิศทางสินทรัพย์ปลอดภัยและเงินเฟ้อ"),
    (r"\b(bitcoin|btc|eth|ethereum|crypto|sec|etf|stablecoin)\b", "คริปโตเคอร์เรนซี", "มีผลต่อความผันผวนระยะสั้นของ BTC/ETH"),
    (r"\b(nvidia|apple|tesla|ai|semiconductor|tech|nasdaq|s&p|dow|stocks)\b", "ตลาดหุ้น/กลุ่มเทค", "กระทบดัชนีหุ้นสหรัฐและ Sentiment รวม"),
    (r"\b(thailand|baht|set|china|tariff|yen|euro|dollar|fx)\b", "ค่าเงิน/ภูมิภาค", "มีผลต่อค่าเงิน USDTHB และกระแสเงินเอเชีย"),
]


def _read_json(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:                                            # noqa: BLE001
        return None


def _read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        s = raw.strip()
        if not s:
            continue
        try:
            rows.append(json.loads(s))
        except Exception:                                        # noqa: BLE001
            continue
    return rows


# ------------------------------------------------------------------ #17 Event Blackout Guard
def check_event_blackout(root: Path = ROOT, now_utc: datetime | None = None) -> dict[str, Any]:
    cur_d = (now_utc or datetime.now(timezone.utc)).date()
    upcoming: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()

    def _add(dt_str: str, ev_name: str, detail: str = "") -> None:
        s = str(dt_str or "").strip()[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", s):
            return
        try:
            d = date.fromisoformat(s)
        except ValueError:
            return
        delta = (d - cur_d).days
        if not (0 <= delta <= 7):
            return
        if not HIGH_IMPACT_PATTERN.search(f"{ev_name} {detail}"):
            return
        k = (s, ev_name[:40])
        if k in seen:
            return
        seen.add(k)
        upcoming.append({"date": s, "days_ahead": delta, "event": ev_name, "detail": detail})

    for rel in ("data/events/event_calendar_full.csv", "data/events/central_bank_2027_official.csv"):
        p = root / rel
        if p.exists():
            try:
                df = pd.read_csv(p, low_memory=False)
                for _, r in df.iterrows():
                    _add(str(r.get("date", "")), str(r.get("event", "")), str(r.get("detail", "")))
            except Exception:                                    # noqa: BLE001
                pass

    fomc_p = root / "data" / "events" / "fomc_dates.csv"
    if fomc_p.exists():
        try:
            df = pd.read_csv(fomc_p, low_memory=False)
            for _, r in df.iterrows():
                _add(str(r.get("iso_date", "")), "FOMC", "Federal Reserve rate meeting")
        except Exception:                                        # noqa: BLE001
            pass

    ff_p = root / "data" / "events" / "ff_events.csv"
    if ff_p.exists():
        try:
            df = pd.read_csv(ff_p, low_memory=False)
            for _, r in df.iterrows():
                if str(r.get("impact", "")).lower() == "high":
                    _add(str(r.get("date_iso", "")), str(r.get("title", "")), str(r.get("currency", "")))
        except Exception:                                        # noqa: BLE001
            pass

    # Fallback check against daily brief flags if event tables have no future dates
    brief = _read_json(root / "briefs" / "latest.json") or {}
    brief_flags = brief.get("flags") or []
    flag_near = any("event inside 7 days" in str(f).lower() for f in brief_flags)

    upcoming.sort(key=lambda x: (x["days_ahead"], x["date"]))
    if upcoming:
        min_d = upcoming[0]["days_ahead"]
        ev0 = f"{upcoming[0]['event']} ({upcoming[0]['date']})"
        if min_d <= 1:
            status = "RED_BLACKOUT_24H"
            thai_note = f"🔴 หยุดบุ่มบ่าม! มีข่าวใหญ่ {ev0} ใน 24 ชม. — ตลาดพร้อมกระชากแรง"
        elif min_d <= 3:
            status = "YELLOW_CAUTION_72H"
            thai_note = f"🟡 ระวังข่าวใหญ่ {ev0} ในอีก {min_d} วัน — ลดความเสี่ยงล่วงหน้า"
        else:
            status = "HEADS_UP_7D"
            thai_note = f"🟡 มีนัดหมายข่าวใหญ่ {ev0} ในอีก {min_d} วัน"
    elif flag_near:
        status = "YELLOW_CAUTION_72H"
        ev0 = "High-Attention Macro Event (<7d)"
        thai_note = "🟡 ระบบเตือนมีอีเวนต์เศรษฐกิจใหญ่ภายใน 7 วันนี้ — ระวังความผันผวน"
    else:
        status = "CLEAR"
        ev0 = "None"
        thai_note = "🟢 ไม่มีประกาศดอกเบี้ย/ข่าวเศรษฐกิจใหญ่ใน 7 วันข้างหน้า"

    return {
        "status": status,
        "headline_event": ev0,
        "thai_note": thai_note,
        "upcoming_events": upcoming[:8],
    }


# ------------------------------------------------------------------ #10 Thai 3-Bullet News Digest
def build_thai_news_digest(root: Path = ROOT, max_items: int = 3) -> list[dict[str, Any]]:
    candidates: list[tuple[int, str, str, str, str, str]] = []
    for rel in ("data/news/headlines_world.csv", "data/news/headlines.csv"):
        p = root / rel
        if not p.exists():
            continue
        try:
            df = pd.read_csv(p, low_memory=False).tail(150)
        except Exception:                                        # noqa: BLE001
            continue
        for _, r in df.iterrows():
            title = str(r.get("title") or "").strip()
            if not title or title.lower() == "nan":
                continue
            src = str(r.get("source") or "News").strip()
            pub = str(r.get("published") or r.get("harvested_utc") or "").strip()[:22]
            score = 0
            tag_th = "ตลาดโลก"
            why_th = "ติดตามบรรยากาศตลาดรวม"
            for pat, t_th, w_th in NEWS_TAG_RULES:
                if re.search(pat, title, re.I):
                    score += 3
                    tag_th = t_th
                    why_th = w_th
                    break
            if any(k in title.lower() for k in ("fed", "rate", "inflation", "gold", "bitcoin", "nvidia", "oil", "dow", "s&p")):
                score += 2
            candidates.append((score, pub, tag_th, why_th, title, src))

    candidates.sort(key=lambda x: (x[0], x[1]), reverse=True)
    digest: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for _, pub, tag_th, why_th, title, src in candidates:
        key = re.sub(r"\W+", "", title.lower())[:45]
        if key in seen_titles:
            continue
        seen_titles.add(key)
        digest.append({
            "tag_th": tag_th,
            "why_th": why_th,
            "title": title,
            "source": src,
            "published": pub,
        })
        if len(digest) >= max_items:
            break
    return digest


# ------------------------------------------------------------------ #15 Auto-Demote Weights
def compute_auto_demote_weights(root: Path = ROOT) -> dict[str, Any]:
    stats: dict[str, dict[str, float]] = {}
    for rel in ("data/indicator_alerts/journal.jsonl", "data/indicator_alerts/h1_journal.jsonl"):
        for row in _read_jsonl(root / rel):
            ind = str(row.get("indicator") or "")
            if not ind:
                continue
            for ev in (row.get("evaluations") or {}).values():
                if ev.get("net_ret_pct") is None:
                    continue
                st = stats.setdefault(ind, {"n": 0.0, "hits": 0.0, "sum_net": 0.0})
                st["n"] += 1.0
                st["hits"] += 1.0 if ev.get("hit") else 0.0
                st["sum_net"] += float(ev["net_ret_pct"])

    weights: dict[str, Any] = {}
    demoted: list[str] = []
    for ind, st in sorted(stats.items()):
        n = int(st["n"])
        hr = round(100.0 * st["hits"] / max(1.0, st["n"]), 1)
        snet = round(st["sum_net"], 3)
        if n >= 5 and (hr < 40.0 or snet < -1.0):
            w, status = 0.25, "DEMOTED"
            demoted.append(ind)
        elif n >= 5 and hr < 50.0:
            w, status = 0.50, "WATCH"
        elif n >= 5:
            w, status = 1.0, "ACTIVE"
        else:
            w, status = 1.0, "ACCUMULATING"
        weights[ind] = {"n_evals": n, "hit_rate_pct": hr, "cum_net_pct": snet, "weight": w, "status": status}

    return {
        "min_evals_for_demote": 5,
        "n_indicators_with_evals": len(weights),
        "demoted_indicators": demoted,
        "weights": weights,
    }


# ------------------------------------------------------------------ #11, #12, #14 Ensemble + Regime + Volume
def _load_daily_frames(assets: tuple[str, ...], root: Path, data_dir: Path | None = None) -> dict[str, pd.DataFrame]:
    d_dir = data_dir or (root / "data" / "universe")
    out: dict[str, pd.DataFrame] = {}
    for sym in assets:
        p = d_dir / f"{sym}.csv"
        if p.exists():
            try:
                df = load_ohlc(p)
                if len(df) >= 80:
                    out[sym] = df
            except Exception:                                    # noqa: BLE001
                continue
    return out


def compute_live_ensemble_and_regime(root: Path = ROOT, data_dir: Path | None = None) -> dict[str, Any]:
    assets = ("SPY", "BTC", "ETH", "EURUSD", "GOLD")
    frames = _load_daily_frames(assets, root, data_dir=data_dir)
    ens_ind = VotingEnsembleIndicator(params={
        "members": "ema_ribbon,ichimoku,causal_swing_bos,ttm_squeeze,donchian",
        "min_agree": 0.60,
        "vol_gate_pct": 0.0,
    })
    reg_ind = RegimeFilteredEnsemble()
    vol_inds = [RollingVWAPCross(), OBVMomentum(), MoneyFlowIndex(), ChaikinMoneyFlow()]

    out: dict[str, Any] = {}
    if frames:
        for sym, df in frames.items():
            eo = ens_ind.run(df)
            ro = reg_ind.run(df)
            er_val = float(ro["efficiency_ratio"].iloc[-1]) if np.isfinite(ro["efficiency_ratio"].iloc[-1]) else 0.0
            v_sigs = [int(round(float(vi.run(df)["signal"].iloc[-1]))) for vi in vol_inds]
            v_sum = sum(v_sigs)
            out[sym] = {
                "source": "daily_ohlc",
                "efficiency_ratio": round(er_val, 3),
                "regime_label": "TRENDING" if er_val >= 0.25 else "SIDEWAYS_CHOP",
                "top5_ensemble_signal": int(round(float(eo["signal"].iloc[-1]))),
                "top5_vote": round(float(eo["vote"].iloc[-1]), 2),
                "regime_filtered_signal": int(round(float(ro["signal"].iloc[-1]))),
                "volume_flow_score": v_sum,
                "volume_flow_bias": "INFLOW" if v_sum >= 2 else ("OUTFLOW" if v_sum <= -2 else "NEUTRAL"),
            }
        return out

    # Fallback gracefully from hourly_snapshot / latest_snapshot when universe CSVs are gitignored
    hr = _read_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json") or {}
    dl = _read_json(root / "data" / "indicator_alerts" / "latest_snapshot.json") or {}
    for sym in assets:
        ds = (dl.get("scan_by_symbol") or {}).get(sym) or {}
        hs = (hr.get("symbols") or {}).get(sym) or {}
        reg_t = str(((ds.get("regime") or {}).get("trend") or hs.get("bias") or "NEUTRAL")).upper()
        is_tr = reg_t in ("UPTREND", "DOWNTREND", "BULL", "BEAR")
        out[sym] = {
            "source": "snapshot_fallback",
            "efficiency_ratio": 0.30 if is_tr else 0.15,
            "regime_label": "TRENDING" if is_tr else "SIDEWAYS_CHOP",
            "top5_ensemble_signal": 1 if ds.get("bias") == "BULL" else (-1 if ds.get("bias") == "BEAR" else 0),
            "top5_vote": round(float(ds.get("net_vote_pct") or 0.0) / 100.0, 2),
            "regime_filtered_signal": 0 if not is_tr else (1 if ds.get("bias") == "BULL" else -1),
            "volume_flow_score": 0,
            "volume_flow_bias": "NEUTRAL",
        }
    return out


# ------------------------------------------------------------------ #13 Multi-Factor Confidence Grades
def compute_confidence_grades(
    root: Path = ROOT,
    ensemble_info: dict[str, Any] | None = None,
    blackout: dict[str, Any] | None = None,
) -> dict[str, Any]:
    dl = _read_json(root / "data" / "indicator_alerts" / "latest_snapshot.json") or {}
    hr = _read_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json") or {}
    brief = _read_json(root / "briefs" / "latest.json") or {}
    vix = float((brief.get("state") or {}).get("vix") or 18.0)

    ens_map = ensemble_info or {}
    blk_st = str((blackout or {}).get("status") or "CLEAR")
    blk_pts = 20 if blk_st == "CLEAR" else (12 if blk_st == "HEADS_UP_7D" else (6 if blk_st == "YELLOW_CAUTION_72H" else 0))

    d_syms = dl.get("scan_by_symbol") or {}
    h_syms = hr.get("symbols") or {}
    all_syms = list(dict.fromkeys(list(d_syms.keys()) + list(h_syms.keys())))

    grades: dict[str, Any] = {}
    for sym in all_syms:
        ds = d_syms.get(sym) or {}
        hs = h_syms.get(sym) or {}
        nv = float(hs.get("net_vote_pct") if hs else ds.get("net_vote_pct") or 0.0)
        vote_pts = min(35.0, abs(nv) * 0.45)

        d_bias = str(ds.get("consensus_label") or ds.get("bias") or "MIXED").upper()
        h_bias = str(hs.get("bias") or "MIXED").upper()
        if d_bias in ("BULL", "BEAR") and d_bias == h_bias:
            tf_pts = 25.0
        elif "MIXED" not in (d_bias, h_bias) and d_bias != h_bias and ds and hs:
            tf_pts = 5.0
        else:
            tf_pts = 15.0

        em = ens_map.get(sym) or {}
        reg_lbl = em.get("regime_label", "SIDEWAYS_CHOP")
        reg_pts = 20.0 if (reg_lbl == "TRENDING" and vix < 28.0) else (12.0 if vix < 28.0 else 5.0)

        score = int(round(max(0.0, min(100.0, vote_pts + tf_pts + reg_pts + blk_pts))))
        grade = "A" if score >= 75 else ("B" if score >= 50 else "C")
        direction = h_bias if hs else d_bias
        grades[sym] = {
            "score": score,
            "grade": grade,
            "direction": direction,
            "daily_bias": d_bias or "—",
            "hourly_bias": h_bias or "—",
            "regime": reg_lbl,
        }
    return grades


# ------------------------------------------------------------------ #18 Cross-Asset Correlation
def compute_cross_asset_correlation(
    root: Path = ROOT,
    window: int = 60,
    data_dir: Path | None = None,
) -> dict[str, Any]:
    syms = ("SPY", "BTC", "ETH", "GOLD", "EURUSD", "DXY", "TLT", "WTI")
    frames = _load_daily_frames(syms, root, data_dir=data_dir)
    if len(frames) < 2:
        return {"window_days": window, "assets": [], "crowded_pairs": [], "matrix": {}}

    rets = pd.DataFrame({s: df["close"].pct_change() for s, df in frames.items()}).dropna(how="all").tail(window)
    corr = rets.corr().round(3)
    cols = list(corr.columns)
    crowded: list[dict[str, Any]] = []
    for i in range(len(cols)):
        for j in range(i + 1, len(cols)):
            v = float(corr.iloc[i, j])
            if np.isfinite(v) and abs(v) >= 0.70:
                crowded.append({"a": cols[i], "b": cols[j], "corr": round(v, 3)})
    crowded.sort(key=lambda x: abs(x["corr"]), reverse=True)
    return {
        "window_days": int(len(rets)),
        "assets": cols,
        "crowded_pairs": crowded,
        "matrix": {c: {r: float(corr.loc[c, r]) for r in cols if np.isfinite(corr.loc[c, r])} for c in cols},
    }


# ------------------------------------------------------------------ #19 Crash Stress-Test + OOS 10k Curve
def run_crash_stress_test(root: Path = ROOT, data_dir: Path | None = None) -> dict[str, Any]:
    windows = (
        ("COVID_2020", "2020-02-15", "2020-04-30", ("SPY", "BTC", "GOLD")),
        ("RATE_SHOCK_2022", "2022-01-01", "2022-12-31", ("SPY", "BTC", "ETH", "GOLD")),
        ("BANK_SHOCK_2023", "2023-02-15", "2023-05-15", ("SPY", "BTC", "GOLD")),
    )
    frames = _load_daily_frames(("SPY", "BTC", "ETH", "GOLD"), root, data_dir=data_dir)
    if not frames:
        return {"events": [], "oos_equity_curve_10k": {}}

    models = {
        "Top5_Consensus": VotingEnsembleIndicator(),
        "ema_ribbon": REGISTRY["ema_ribbon"](),
        "causal_swing_bos": REGISTRY["causal_swing_bos"](),
    }
    if RangeFilterDW is not None:
        models["range_filter"] = RangeFilterDW()

    events_out: list[dict[str, Any]] = []
    for ev_name, s_dt, e_dt, ev_syms in windows:
        for sym in ev_syms:
            df = frames.get(sym)
            if df is None:
                continue
            sub = df[(df.index >= s_dt) & (df.index <= e_dt)]
            if len(sub) < 25:
                continue
            ppy = periods_per_year(df.index)
            cm = cost_model_for_symbol(sym, allow_short=True)
            row: dict[str, Any] = {"event": ev_name, "symbol": sym, "n_bars": int(len(sub))}
            bh_ret = float((sub["close"].iloc[-1] / sub["close"].iloc[0] - 1.0) * 100.0)
            eq_bh = sub["close"] / sub["close"].iloc[0]
            bh_dd = float(((eq_bh / eq_bh.cummax()) - 1.0).min() * 100.0)
            row["bh_ret_pct"] = round(bh_ret, 2)
            row["bh_max_dd_pct"] = round(abs(bh_dd), 2)
            strats: dict[str, Any] = {}
            for m_name, ind in models.items():
                full_sig = ind.run(df)["signal"]
                bt = run_backtest(sub, full_sig.loc[sub.index], cost_model=cm, ppy=ppy)
                eq_series = (1.0 + bt["net_ret"]).cumprod()
                tot_ret = float((eq_series.iloc[-1] - 1.0) * 100.0) if len(eq_series) else 0.0
                strats[m_name] = {
                    "net_ret_pct": round(tot_ret, 2),
                    "max_dd_pct": round(float(bt["metrics"]["max_dd_pct"]), 2),
                }
            row["strategies"] = strats
            events_out.append(row)

    # 10,000 THB OOS simulation curve (prefer SPY, else first available asset)
    curve_obj: dict[str, Any] = {}
    csym = "SPY" if "SPY" in frames else next(iter(frames))
    cdf = frames[csym]
    sp = make_splits(cdf.index)
    oos_df = cdf.iloc[sp["OOS"]]
    if len(oos_df) >= 30:
        ppy = periods_per_year(cdf.index)
        cm = cost_model_for_symbol(csym, allow_short=True)
        sig_full = models["Top5_Consensus"].run(cdf)["signal"]
        bt_oos = run_backtest(oos_df, sig_full.loc[oos_df.index], cost_model=cm, ppy=ppy)
        eq_s = 10000.0 * (1.0 + bt_oos["net_ret"]).cumprod()
        eq_b = 10000.0 * (1.0 + bt_oos["open_ret"]).cumprod()
        step = max(1, len(eq_s) // 100)
        sel = eq_s.iloc[::step]
        if sel.index[-1] != eq_s.index[-1]:
            sel = pd.concat([sel, eq_s.iloc[[-1]]])
        sel_b = eq_b.loc[sel.index]
        curve_obj = {
            "symbol": csym,
            "dates": [d.strftime("%Y-%m-%d") for d in sel.index],
            "strategy_thb": [round(float(v), 2) for v in sel.values],
            "bh_thb": [round(float(v), 2) for v in sel_b.values],
        }

    return {"events": events_out, "oos_equity_curve_10k": curve_obj}


# ------------------------------------------------------------------ #20 Causal 2xATR Trailing Stop vs No-Stop
def simulate_paper_stop_comparison(
    root: Path = ROOT,
    data_dir: Path | None = None,
    atr_mult: float = 2.0,
) -> dict[str, Any]:
    assets = ("SPY", "BTC", "ETH", "GOLD", "EURUSD")
    frames = _load_daily_frames(assets, root, data_dir=data_dir)
    if not frames:
        return {"atr_mult": atr_mult, "assets": []}

    ind = REGISTRY["ema_ribbon"]()
    rows: list[dict[str, Any]] = []
    for sym, df in frames.items():
        sp = make_splits(df.index)
        oos = df.iloc[sp["OOS"]]
        if len(oos) < 50:
            continue
        ppy = periods_per_year(df.index)
        cm = cost_model_for_symbol(sym, allow_short=True)
        sig_full = pd.to_numeric(ind.run(df)["signal"], errors="coerce").fillna(0.0)
        sig_oos = sig_full.loc[oos.index]
        atr_full = wilder_atr(df, 14).loc[oos.index].bfill().fillna(0.0).to_numpy(dtype=float)

        # Baseline no-stop OOS
        bt0 = run_backtest(oos, sig_oos, cost_model=cm, ppy=ppy)

        # Strictly causal Position-to-Flip + Trailing Stop (using t-1 bar close/high/low/ATR)
        o = oos["open"].to_numpy(dtype=float)
        h = oos["high"].to_numpy(dtype=float)
        l = oos["low"].to_numpy(dtype=float)
        c = oos["close"].to_numpy(dtype=float)
        s = sig_oos.to_numpy(dtype=float)
        n = len(oos)
        one_way = cm.one_way_cost

        eq = np.ones(n, dtype=float)
        pos = 0.0
        stop_lvl = np.nan
        extreme_px = np.nan
        stopped_side = 0.0

        for t in range(1, n):
            prev_eq = eq[t - 1]
            # First process yesterday's open position across bar t
            if pos != 0.0:
                if pos > 0.0:
                    if np.isfinite(stop_lvl) and o[t] <= stop_lvl:
                        ret = (o[t] / o[t - 1] - 1.0) - one_way
                        pos = 0.0
                        stopped_side = 1.0
                    elif np.isfinite(stop_lvl) and l[t] <= stop_lvl:
                        ret = (stop_lvl / o[t - 1] - 1.0) - one_way
                        pos = 0.0
                        stopped_side = 1.0
                    else:
                        ret = c[t] / o[t - 1] - 1.0 if t == n - 1 else (o[t] / o[t - 1] - 1.0)
                else:
                    if np.isfinite(stop_lvl) and o[t] >= stop_lvl:
                        ret = -(o[t] / o[t - 1] - 1.0) - one_way
                        pos = 0.0
                        stopped_side = -1.0
                    elif np.isfinite(stop_lvl) and h[t] >= stop_lvl:
                        ret = -(stop_lvl / o[t - 1] - 1.0) - one_way
                        pos = 0.0
                        stopped_side = -1.0
                    else:
                        ret = -(o[t] / o[t - 1] - 1.0)
                eq[t] = prev_eq * max(0.01, 1.0 + ret)
            else:
                eq[t] = prev_eq

            # Update causal trailing stop from closed bar t, or enter/flip at next open
            desired = float(s[t])
            if desired != stopped_side:
                stopped_side = 0.0
            if desired != pos and (desired != stopped_side):
                if desired != 0.0:
                    eq[t] *= max(0.01, 1.0 - one_way * (2.0 if pos != 0.0 else 1.0))
                    pos = desired
                    extreme_px = c[t]
                    stop_lvl = (c[t] - atr_mult * atr_full[t]) if pos > 0 else (c[t] + atr_mult * atr_full[t])
                else:
                    eq[t] *= max(0.01, 1.0 - one_way)
                    pos = 0.0
                    stop_lvl = np.nan
            elif pos > 0.0:
                extreme_px = max(extreme_px, h[t])
                stop_lvl = max(stop_lvl, extreme_px - atr_mult * atr_full[t])
            elif pos < 0.0:
                extreme_px = min(extreme_px, l[t])
                stop_lvl = min(stop_lvl, extreme_px + atr_mult * atr_full[t])

        eq_s = pd.Series(eq)
        stop_dd = float(abs(((eq_s / eq_s.cummax()) - 1.0).min()) * 100.0)
        stop_ret = float((eq_s.iloc[-1] - 1.0) * 100.0)
        no_dd = float(abs(bt0["metrics"]["max_dd_pct"]))
        no_ret = float(bt0["metrics"]["net_cagr_pct"])
        rows.append({
            "symbol": sym,
            "no_stop_max_dd_pct": round(no_dd, 2),
            "with_stop_max_dd_pct": round(stop_dd, 2),
            "dd_saved_pct": round(no_dd - stop_dd, 2),
            "no_stop_cagr_pct": round(no_ret, 2),
            "with_stop_total_ret_pct": round(stop_ret, 2),
        })
    return {"atr_mult": atr_mult, "indicator": "ema_ribbon", "assets": rows}


# ------------------------------------------------------------------ #16 Safe Position Size Calculator
def compute_position_size(
    symbol: str,
    budget_thb: float,
    risk_pct: float = 1.0,
    atr_mult: float = 2.0,
    root: Path = ROOT,
) -> dict[str, Any]:
    sym_u = symbol.strip().upper()
    budget = max(100.0, float(budget_thb))
    risk_p = max(0.1, min(5.0, float(risk_pct)))
    close_px: float | None = None
    atr14: float | None = None
    src = "fallback_2pct"

    lv_p = root / "data" / "levels" / "levels_latest.csv"
    if lv_p.exists():
        try:
            df = pd.read_csv(lv_p)
            hit = df[df["instrument"].astype(str).str.upper() == sym_u]
            if not hit.empty:
                close_px = float(hit.iloc[0]["close"])
                atr14 = float(hit.iloc[0]["atr14"])
                src = "levels_latest"
        except Exception:                                        # noqa: BLE001
            pass

    if close_px is None:
        hr = _read_json(root / "data" / "indicator_alerts" / "hourly_snapshot.json") or {}
        hs = (hr.get("symbols") or {}).get(sym_u)
        if hs and hs.get("close"):
            close_px = float(hs["close"])
            if hs.get("atr14_h1"):
                atr14 = float(hs["atr14_h1"]) * 2.5
                src = "hourly_atr"
            else:
                atr14 = close_px * 0.02
                src = "hourly_close_2pct"

    if close_px is None or close_px <= 0:
        raise ValueError(f"ไม่พบข้อมูลราคาของ {sym_u}")
    if atr14 is None or atr14 <= 0:
        atr14 = close_px * 0.02

    stop_dist = atr_mult * atr14
    stop_pct = (stop_dist / close_px) * 100.0
    max_loss_thb = budget * (risk_p / 100.0)
    raw_pos_thb = max_loss_thb / max(1e-6, stop_pct / 100.0)
    rec_pos_thb = min(budget, raw_pos_thb)

    return {
        "symbol": sym_u,
        "source": src,
        "budget_thb": round(budget, 2),
        "risk_pct": risk_p,
        "max_loss_thb": round(max_loss_thb, 2),
        "close": round(close_px, 6),
        "atr14": round(atr14, 6),
        "stop_distance_pct": round(stop_pct, 2),
        "recommended_position_thb": round(rec_pos_thb, 2),
        "cash_reserve_thb": round(max(0.0, budget - rec_pos_thb), 2),
        "stop_long": round(close_px - stop_dist, 6),
        "stop_short": round(close_px + stop_dist, 6),
    }


def format_telegram_position_size(res: dict[str, Any]) -> str:
    return (
        f"🛡️ คำนวณงบและจุดตัดขาดทุนจำลอง — {res['symbol']}\n"
        f"⚠️ ใช้ศึกษาการบริหารความเสี่ยงเท่านั้น (PAPER ONLY)\n\n"
        f"• งบจำลองทั้งหมด: {res['budget_thb']:,.0f} บาท (ยอมเสียสูงสุด {res['risk_pct']:.1f}% = {res['max_loss_thb']:,.0f} บาท)\n"
        f"• ราคาล่าสุด: {res['close']:,.4g} | ความเหวี่ยง ATR14: {res['atr14']:,.4g}\n"
        f"• ระยะวาง Stop Loss (2×ATR): ±{res['stop_distance_pct']:.2f}%\n"
        f"  - ขาขึ้น Stop: {res['stop_long']:,.4g} | ขาลง Stop: {res['stop_short']:,.4g}\n"
        f"• แนะนำลงสัดส่วนไม่เกิน: {res['recommended_position_thb']:,.0f} บาท (กันเงินสดไว้ {res['cash_reserve_thb']:,.0f} บาท)"
    )


def format_telegram_correlation(intel: dict[str, Any]) -> str:
    ca = intel.get("cross_asset_correlation") or {}
    pairs = ca.get("crowded_pairs") or []
    lines = [
        f"🕸 ความสัมพันธ์สินทรัพย์ {ca.get('window_days', 60)} วันล่าสุด (กันเสี่ยงซ้ำก้อนเดียวกัน)",
        "⚠️ PAPER / OBSERVATION ONLY",
        "",
    ]
    if pairs:
        lines.append("คู่ที่กำลังวิ่งตาม/สวนกันแรง (|corr| >= 0.70):")
        for p in pairs[:6]:
            kind = "วิ่งทางเดียวกัน" if p["corr"] > 0 else "วิ่งสวนทางกัน"
            lines.append(f"• {p['a']} ↔ {p['b']}: {p['corr']:+.2f} ({kind})")
        lines.append("\n💡 ถ้า 2 ตัววิ่งทางเดียวกัน (+0.70 ขึ้นไป) การถือพร้อมกันจะเพิ่มความเสี่ยงเป็น 2 เท่า")
    else:
        lines.append("✅ ยังไม่มีคู่สินทรัพย์ที่วิ่งทับซ้อนกันรุนแรง (>= 0.70)")
    return "\n".join(lines)


def format_telegram_stress_and_stops(intel: dict[str, Any]) -> str:
    st = intel.get("stress_test") or {}
    sp = intel.get("stop_comparison") or {}
    lines = [
        "🌪️ ผลจำลองวิกฤตตลาด + เปรียบเทียบใส่ Stop Loss (2×ATR)",
        "⚠️ ข้อมูลย้อนหลังเพื่อการศึกษา (หักค่าธรรมเนียมแล้ว)",
        "",
    ]
    evs = st.get("events") or []
    if evs:
        lines.append("📉 ช่วงวิกฤต (EMA Ribbon vs ถือเฉย ๆ):")
        for e in evs[:6]:
            er = (e.get("strategies") or {}).get("ema_ribbon") or {}
            lines.append(
                f"• {e['event']} {e['symbol']}: ถือเฉย DD -{abs(float(e['bh_max_dd_pct'])):.1f}% | "
                f"EMA Net {er.get('net_ret_pct', 0):+.1f}% (DD -{abs(float(er.get('max_dd_pct', 0))):.1f}%)"
            )
    s_rows = sp.get("assets") or []
    if s_rows:
        lines.append("")
        lines.append("🛑 เทียบไม่ใส่ Stop vs ใส่ Stop 2×ATR (OOS):")
        for r in s_rows:
            lines.append(
                f"• {r['symbol']}: ไม่ใส่ DD -{abs(float(r['no_stop_max_dd_pct'])):.1f}% → ใส่ Stop DD -{abs(float(r['with_stop_max_dd_pct'])):.1f}% "
                f"(ลดขาดทุนหนักได้ {r['dd_saved_pct']:+.1f}%)"
            )
    return "\n".join(lines)


def render_intelligence_markdown(intel: dict[str, Any]) -> str:
    blk = intel.get("blackout") or {}
    grades = intel.get("confidence_grades") or {}
    lines = [
        "# ALINA Quant Intelligence & Risk Brief",
        "",
        "> **PAPER / OBSERVATION ONLY — Phase C Kill Point Active.**",
        "",
        f"- **Generated UTC:** `{intel['generated_utc']}`",
        f"- **Event Blackout:** `{blk.get('status')}` — {blk.get('thai_note')}",
        "",
        "## 1. Multi-Factor Confidence Grades & Regime Filter",
        "| Symbol | Direction | Score | Grade | Daily | Hourly | Regime |",
        "|---|---|---:|---|---|---|---|",
    ]
    for sym, g in grades.items():
        lines.append(
            f"| `{sym}` | `{g['direction']}` | {g['score']} | **{g['grade']}** | `{g['daily_bias']}` | `{g['hourly_bias']}` | `{g['regime']}` |"
        )

    mp_assets = (intel.get("meta_probability") or {}).get("assets") or {}
    od_assets = (intel.get("ood_dissimilarity") or {}).get("assets") or {}
    cn_assets = (intel.get("price_cones") or {}).get("assets") or {}
    if mp_assets or od_assets or cn_assets:
        lines.extend([
            "",
            "## 2. Walk-Forward Meta-Probability, OOD Guard & 80% Conformal Price Cones",
            "| Symbol | Dir | Meta Win% | OOS Hit% (Base/Filt) | ECE% | FreqAI DI | 1d Cone (80%) | 5d Cone (80%) |",
            "|---|---|---:|---|---:|---|---|---|",
        ])
        all_s = list(dict.fromkeys(list(mp_assets.keys()) + list(od_assets.keys()) + list(cn_assets.keys())))
        for sym in all_s:
            m = mp_assets.get(sym) or {}
            d = od_assets.get(sym) or {}
            c = (cn_assets.get(sym) or {}).get("horizons") or {}
            wp = f"{m['win_prob_pct']:.1f}%" if m.get("win_prob_pct") is not None else "FLAT"
            fh = f"{m['filtered_hit_rate_pct']:.1f}%" if m.get("filtered_hit_rate_pct") is not None else "—"
            h1 = c.get("1d") or {}
            h5 = c.get("5d") or {}
            fmt_p = quant_alpha_v2._fmt_px
            c1_s = f"{fmt_p(h1['low'])}..{fmt_p(h1['high'])} ({h1.get('empirical_coverage_pct', '?')}%)" if h1 else "—"
            c5_s = f"{fmt_p(h5['low'])}..{fmt_p(h5['high'])} ({h5.get('empirical_coverage_pct', '?')}%)" if h5 else "—"
            di_s = f"{d.get('di', '?')} ({d.get('status', '?')})" if d else "—"
            lines.append(
                f"| `{sym}` | `{m.get('direction', '?')}` | {wp} | {m.get('baseline_hit_rate_pct', '?')}% / {fh} | "
                f"{m.get('ece_pct', '?')}% | {di_s} | {c1_s} | {c5_s} |"
            )
    return "\n".join(lines).rstrip() + "\n"


def build_quant_intelligence(
    root: Path = ROOT,
    data_dir: Path | None = None,
    now_utc: datetime | None = None,
    write_outputs: bool = True,
) -> dict[str, Any]:
    cur_now = now_utc or datetime.now(timezone.utc)
    blackout = check_event_blackout(root=root, now_utc=cur_now)
    news_digest = build_thai_news_digest(root=root, max_items=3)
    auto_demote = compute_auto_demote_weights(root=root)
    ensemble_regime = compute_live_ensemble_and_regime(root=root, data_dir=data_dir)
    grades = compute_confidence_grades(root=root, ensemble_info=ensemble_regime, blackout=blackout)
    correlation = compute_cross_asset_correlation(root=root, window=60, data_dir=data_dir)
    stress = run_crash_stress_test(root=root, data_dir=data_dir)
    stops = simulate_paper_stop_comparison(root=root, data_dir=data_dir, atr_mult=2.0)
    meta_prob = quant_alpha_v2.compute_walk_forward_meta_probability(root=root, data_dir=data_dir)
    ood_di = quant_alpha_v2.compute_dissimilarity_index(root=root, data_dir=data_dir)
    price_cones = quant_alpha_v2.compute_calibrated_price_cones(root=root, data_dir=data_dir)

    payload: dict[str, Any] = {
        "schema_version": "1.1",
        "generated_utc": cur_now.isoformat(timespec="seconds"),
        "disclaimer": "PAPER / OBSERVATION ONLY — Phase C Kill Point Active",
        "blackout": blackout,
        "news_digest_th": news_digest,
        "auto_demote": auto_demote,
        "ensemble_and_regime": ensemble_regime,
        "confidence_grades": grades,
        "cross_asset_correlation": correlation,
        "stress_test": {"events": stress.get("events", [])},
        "oos_equity_curve_10k": stress.get("oos_equity_curve_10k", {}),
        "stop_comparison": stops,
        "meta_probability": meta_prob,
        "ood_dissimilarity": ood_di,
        "price_cones": price_cones,
    }
    if write_outputs:
        oj = root / "data" / "indicator_alerts" / "intelligence_latest.json"
        oj.parent.mkdir(parents=True, exist_ok=True)
        oj.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        om = root / "reports" / "QUANT_INTELLIGENCE_LATEST.md"
        om.parent.mkdir(parents=True, exist_ok=True)
        om.write_text(render_intelligence_markdown(payload), encoding="utf-8")
    return payload


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="ALINA Quant Intelligence Engine (Items #10-#20)")
    ap.add_argument("--dry-run", action="store_true", help="Compute without overwriting repo files")
    args = ap.parse_args(argv)
    res = build_quant_intelligence(root=ROOT, write_outputs=not args.dry_run)
    print(
        f"INTELLIGENCE OK: blackout={res['blackout']['status']} "
        f"grades={len(res['confidence_grades'])} news={len(res['news_digest_th'])} "
        f"stress_rows={len(res['stress_test']['events'])} stop_rows={len(res['stop_comparison'].get('assets', []))}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
