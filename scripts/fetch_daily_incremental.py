#!/usr/bin/env python3
"""Daily INCREMENTAL refresh for Risk Radar inputs + COT weekly + EURGBP H1 Dukascopy.

Sources:
  panel 8  crypto_funding_basis          data/microstructure/deribit_{BTC,ETH}_funding_1h.csv.gz
                                         data/collect/okx_BTCUSDT_funding_deep.csv
  panel 9  equity_short_insider_breadth  data/equities/finra_regsho_market_daily.csv
  fx_guard fx_execution_guard            data/intraday/EURGBP_H1_bidask.csv.gz (Dukascopy JSON3 H1)
  macro    cot_weekly / cot_features     data/cot/cot_weekly.csv + data/cot/cot_features.csv (CFTC Socrata)

Rules (same as collect_daily.py):
  * free, key-less, public endpoints only; no bypass of any block — a failed source is logged, not faked;
  * append-only with de-duplication on the timestamp/report key; existing history is never rewritten;
  * every source is independent: one failure never blocks the others;
  * exit code is 0 unless EVERY source failed (so the pipeline does not die on one flaky endpoint).
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.fetch_cot import CONTRACTS, FIELDS, available_from, num  # noqa: E402

UA = {"User-Agent": "Mozilla/5.0 (ALINA research collector; personal, non-commercial)"}
RESULTS: dict[str, str] = {}


def _get(url: str, timeout: int = 30, extra_headers: dict[str, str] | None = None) -> bytes | None:
    hdrs = dict(UA)
    if extra_headers:
        hdrs.update(extra_headers)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=hdrs), timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:            # 404 = file not published (holiday) -> no retry
            if e.code == 404:
                return None
            time.sleep(1.5 * (attempt + 1))
        except Exception:                               # noqa: BLE001
            time.sleep(1.5 * (attempt + 1))
    return None


def _write_gz_csv(df: pd.DataFrame, path: Path) -> None:
    """Deterministic gzip (mtime=0) so an unchanged frame produces a byte-identical file (no git churn)."""
    buf = df.to_csv(index=False).encode()
    with open(path, "wb") as fh, gzip.GzipFile(fileobj=fh, mode="wb", mtime=0) as gz:
        gz.write(buf)


# --------------------------------------------------------------------------- Deribit funding (1h)
def deribit_funding(currency: str) -> None:
    name = f"deribit_{currency}_funding_1h"
    path = ROOT / "data" / "microstructure" / f"{name}.csv.gz"
    old = pd.read_csv(path)
    old_ts = pd.to_datetime(old["ts"], format="ISO8601", utc=True)
    max_old_ts = old_ts.max()
    # Deribit get_funding_rate_history treats start_timestamp as exclusive, so step back 1h to avoid boundary gaps.
    start = max_old_ts - timedelta(hours=1)
    end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    rows, cur = [], start.to_pydatetime()
    while cur < end:
        nxt = min(cur + timedelta(days=29), end)
        url = ("https://www.deribit.com/api/v2/public/get_funding_rate_history?"
               f"instrument_name={currency}-PERPETUAL&start_timestamp={int(cur.timestamp() * 1000)}"
               f"&end_timestamp={int(nxt.timestamp() * 1000)}")
        raw = _get(url)
        if raw is None:
            RESULTS[name] = "FAILED (network)"
            return
        for x in json.loads(raw).get("result") or []:
            rows.append({"ts": str(pd.to_datetime(int(x["timestamp"]), unit="ms", utc=True)),
                         "index_price": float(x["index_price"]), "interest_8h": float(x["interest_8h"]),
                         "interest_1h": float(x["interest_1h"])})
        if nxt >= end:
            break
        cur = nxt
        time.sleep(0.15)
    if not rows:
        RESULTS[name] = "OK +0 rows (up to date)"
        return
    new = pd.DataFrame(rows)
    new_ts = pd.to_datetime(new["ts"], format="ISO8601", utc=True)
    new = new[new_ts > max_old_ts].copy()
    if new.empty:
        RESULTS[name] = "OK +0 rows (up to date)"
        return
    merged = pd.concat([old, new], ignore_index=True)
    merged["_ts_sort"] = pd.to_datetime(merged["ts"], format="ISO8601", utc=True)
    merged = merged.drop_duplicates("_ts_sort", keep="first").sort_values("_ts_sort").drop(columns=["_ts_sort"])
    _write_gz_csv(merged, path)
    RESULTS[name] = f"OK +{len(merged) - len(old)} rows -> {merged['ts'].iloc[-1]}"


# --------------------------------------------------------------------------- OKX funding (8h)
def okx_funding() -> None:
    name = "okx_BTCUSDT_funding_deep"
    path = ROOT / "data" / "collect" / f"{name}.csv"
    old = pd.read_csv(path)
    last = pd.to_datetime(old["ts"], format="ISO8601", utc=True).max()
    raw = _get("https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=100")
    if raw is None:
        RESULTS[name] = "FAILED (network)"
        return
    rows = []
    for x in json.loads(raw).get("data") or []:
        ts = pd.to_datetime(int(x["fundingTime"]), unit="ms", utc=True)
        if ts > last:
            rows.append({"ts": ts.isoformat(), "fundingRate": float(x["fundingRate"]),
                         "realizedRate": float(x.get("realizedRate") or x["fundingRate"]),
                         "method": x.get("method", "")})
    if not rows:
        RESULTS[name] = "OK +0 rows (up to date)"
        return
    new = pd.DataFrame(rows).sort_values("ts")
    merged = pd.concat([old, new], ignore_index=True).drop_duplicates("ts", keep="first")
    merged.to_csv(path, index=False)
    gap_note = ""
    if pd.to_datetime(new["ts"].iloc[0], utc=True) - last > timedelta(hours=8, minutes=5):
        gap_note = " (GAP: OKX only serves ~93d/100 rows; missing interval left missing, not interpolated)"
    RESULTS[name] = f"OK +{len(new)} rows -> {new['ts'].iloc[-1]}{gap_note}"


# --------------------------------------------------------------------------- FINRA RegSHO (daily)
def regsho_aggregate(raw: bytes) -> dict | None:
    df = pd.read_csv(io.StringIO(raw.decode("utf-8", "replace")), sep="|")
    df = df[pd.to_numeric(df["TotalVolume"], errors="coerce").notna() & df["Symbol"].notna()].copy()
    if df.empty:
        return None
    for c in ("ShortVolume", "TotalVolume"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    tot = float(df["TotalVolume"].sum())
    pos = df[df["TotalVolume"] > 0]
    return {"n_symbols": int(len(df)), "mkt_short_vol": float(df["ShortVolume"].sum()), "mkt_total_vol": tot,
            "mkt_short_ratio": round(float(df["ShortVolume"].sum()) / tot, 5) if tot > 0 else None,
            "med_sym_short_ratio": round(float((pos["ShortVolume"] / pos["TotalVolume"]).median()), 5)}


def finra_regsho(max_days: int = 60) -> None:
    name = "finra_regsho_market_daily"
    path = ROOT / "data" / "equities" / f"{name}.csv"
    old = pd.read_csv(path)
    last = pd.to_datetime(old["date"]).max()
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    days = [d for d in pd.bdate_range(last + pd.Timedelta(days=1), today)][:max_days]
    rows, missing = [], 0
    for d in days:
        raw = _get(f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{d:%Y%m%d}.txt")
        if raw is None:
            missing += 1              # market holiday or not yet published -> genuinely absent
            continue
        agg = regsho_aggregate(raw)
        if agg:
            rows.append({"date": d.strftime("%Y-%m-%d"), **agg})
        time.sleep(0.2)
    if not rows:
        RESULTS[name] = f"OK +0 rows (up to date; {missing} unpublished/holiday days)"
        return
    merged = pd.concat([old, pd.DataFrame(rows)], ignore_index=True).drop_duplicates("date", keep="first")
    merged.to_csv(path, index=False)
    RESULTS[name] = f"OK +{len(rows)} rows -> {rows[-1]['date']} ({missing} unpublished/holiday days)"


# --------------------------------------------------------------------------- Dukascopy EURGBP H1 Bid/Ask
def _fetch_duka_side(sym: str, side: str, ts_ms: int) -> dict[int, tuple[float, float, float, float, float]] | None:
    inst = f"{sym[:3]}%2F{sym[3:]}"
    url = (
        "https://freeserv.dukascopy.com/2.0/index.php?path=chart%2Fjson3"
        f"&instrument={inst}&offer_side={side}&interval=1HOUR&splits=true&stocks=true"
        f"&time_direction=P&timestamp={ts_ms}&jsonp=cb"
    )
    raw = _get(url, timeout=45, extra_headers={"Referer": "https://freeserv.dukascopy.com/"})
    if raw is None:
        return None
    txt = raw.decode("utf-8", "replace")
    m = re.search(r"cb\((.*)\)\s*;?\s*$", txt, re.S)
    if not m:
        return None
    data = json.loads(m.group(1))
    out: dict[int, tuple[float, float, float, float, float]] = {}
    for r in data:
        out[int(r[0])] = (float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5]))
    return out


def dukascopy_eurgbp_h1() -> None:
    name = "eurgbp_h1_bidask"
    path = ROOT / "data" / "intraday" / "EURGBP_H1_bidask.csv.gz"
    if not path.exists():
        RESULTS[name] = "FAILED (missing base gzip)"
        return
    old = pd.read_csv(path)
    max_old_ts = pd.to_datetime(old["ts_utc"], utc=True).max()
    max_old_ms = int(max_old_ts.timestamp() * 1000)

    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    bid = _fetch_duka_side("EURGBP", "B", now_ms)
    time.sleep(0.35)
    ask = _fetch_duka_side("EURGBP", "A", now_ms)
    if bid is None or ask is None:
        RESULTS[name] = "FAILED (network)"
        return

    pip = 0.0001
    recs = []
    for ts in sorted(set(bid) & set(ask)):
        if ts <= max_old_ms:
            continue
        bo, bh, bl, bc, bv = bid[ts]
        ao, ah, al, ac, av = ask[ts]
        if bv <= 0:
            continue
        sp_close = round((ac - bc) / pip, 3)
        if sp_close < 0.0:
            continue  # guard against crossed-quote anomalies
        sp_mean = round(((ah + al) / 2.0 - (bh + bl) / 2.0) / pip, 3)
        recs.append({
            "ts_utc": datetime.fromtimestamp(ts / 1000.0, tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
            "bid_o": bo,
            "bid_h": bh,
            "bid_l": bl,
            "bid_c": bc,
            "ask_o": ao,
            "ask_h": ah,
            "ask_l": al,
            "ask_c": ac,
            "spread_close_pips": sp_close,
            "spread_mean_of_bar_pips": sp_mean,
        })

    if not recs:
        RESULTS[name] = "OK +0 rows (up to date)"
        return
    new_df = pd.DataFrame(recs)
    merged = pd.concat([old, new_df], ignore_index=True)
    merged = merged.drop_duplicates("ts_utc", keep="first").sort_values("ts_utc").reset_index(drop=True)
    _write_gz_csv(merged, path)
    RESULTS[name] = f"OK +{len(merged) - len(old)} rows -> {merged['ts_utc'].iloc[-1]}"


# --------------------------------------------------------------------------- CFTC COT Weekly Incremental
def rebuild_cot_features(cw_df: pd.DataFrame) -> pd.DataFrame:
    """Recompute cot_features.csv deterministically with 156-week trailing z-score & percentile rank."""
    df = cw_df.drop_duplicates(["instrument", "report_date"], keep="last").sort_values(
        ["instrument", "report_date"], kind="mergesort"
    ).copy()
    parts: list[pd.DataFrame] = []
    for _, grp in df.groupby("instrument", sort=True):
        g = grp.sort_values("report_date", kind="mergesort").copy()
        oi = pd.to_numeric(g["open_interest"], errors="coerce")
        cm_net = pd.to_numeric(g["comm_net"], errors="coerce")
        nc_pct = pd.to_numeric(g["noncomm_net_pct_oi"], errors="coerce")
        cm_pct = (cm_net / oi.replace(0.0, np.nan)) * 100.0

        g["noncomm_net_pct_oi"] = nc_pct.round(4)
        g["comm_net_pct_oi"] = cm_pct.round(4)
        for col in ("noncomm_net_pct_oi", "comm_net_pct_oi"):
            s = nc_pct if col == "noncomm_net_pct_oi" else cm_pct
            roll = s.rolling(156, min_periods=52)
            z = (s - roll.mean()) / roll.std().replace(0.0, np.nan)
            pct = s.rolling(156, min_periods=52).apply(
                lambda x: float(np.mean(x[:-1] < x[-1])) if len(x) > 1 else np.nan, raw=True
            )
            g[f"{col}_z156"] = z.round(4)
            g[f"{col}_pct156"] = pct.round(4)

        g["noncomm_net_chg_4w"] = nc_pct.diff(4).round(4)
        g["oi_chg_4w_pct"] = (oi.pct_change(4) * 100.0).round(4)
        g["open_interest"] = oi
        parts.append(
            g[[
                "report_date",
                "available_from",
                "instrument",
                "noncomm_net_pct_oi",
                "noncomm_net_pct_oi_z156",
                "noncomm_net_pct_oi_pct156",
                "comm_net_pct_oi",
                "comm_net_pct_oi_z156",
                "comm_net_pct_oi_pct156",
                "noncomm_net_chg_4w",
                "oi_chg_4w_pct",
                "open_interest",
            ]]
        )
    out = pd.concat(parts, ignore_index=True).sort_values(["instrument", "report_date"], kind="mergesort")
    return out


def _fetch_cot_since(contract: str, since_iso: str) -> list[dict] | None:
    q = {
        "$select": ",".join(FIELDS),
        "$where": f"contract_market_name='{contract}' AND report_date_as_yyyy_mm_dd > '{since_iso}T00:00:00.000'",
        "$order": "report_date_as_yyyy_mm_dd",
        "$limit": "5000",
    }
    url = "https://publicreporting.cftc.gov/resource/6dca-aqww.json?" + urllib.parse.urlencode(q)
    raw = _get(url, timeout=45)
    if raw is None:
        return None
    return json.loads(raw.decode("utf-8", "replace"))


def cftc_cot_weekly() -> None:
    name = "cftc_cot_weekly"
    cw_path = ROOT / "data" / "cot" / "cot_weekly.csv"
    cf_path = ROOT / "data" / "cot" / "cot_features.csv"
    man_path = ROOT / "data" / "cot" / "MANIFEST_COT.json"
    if not cw_path.exists():
        RESULTS[name] = "FAILED (missing cot_weekly.csv)"
        return

    old = pd.read_csv(cw_path)
    last_by_inst = old.groupby("instrument")["report_date"].max().to_dict()
    default_since = str(old["report_date"].max())

    new_rows: list[dict] = []
    ok_calls = 0
    for contract, label in CONTRACTS.items():
        since_d = str(last_by_inst.get(label, default_since))[:10]
        data = _fetch_cot_since(contract, since_d)
        if data is None:
            continue
        ok_calls += 1
        for r in data:
            rep = (r.get("report_date_as_yyyy_mm_dd") or "")[:10]
            if not rep or rep <= since_d:
                continue
            oi = num(r.get("open_interest_all"))
            ncl, ncs = num(r.get("noncomm_positions_long_all")), num(r.get("noncomm_positions_short_all"))
            cl, cs = num(r.get("comm_positions_long_all")), num(r.get("comm_positions_short_all"))
            rl, rs = num(r.get("nonrept_positions_long_all")), num(r.get("nonrept_positions_short_all"))
            nc_net = (ncl - ncs) if (ncl is not None and ncs is not None) else None
            cm_net = (cl - cs) if (cl is not None and cs is not None) else None
            nr_net = (rl - rs) if (rl is not None and rs is not None) else None
            new_rows.append({
                "report_date": rep,
                "available_from": available_from(date.fromisoformat(rep)),
                "instrument": label,
                "contract": contract,
                "open_interest": oi,
                "noncomm_long": ncl,
                "noncomm_short": ncs,
                "noncomm_net": nc_net,
                "noncomm_net_pct_oi": round(nc_net / oi * 100, 3) if (nc_net is not None and oi) else None,
                "comm_long": cl,
                "comm_short": cs,
                "comm_net": cm_net,
                "nonrept_net": nr_net,
                "traders_total": num(r.get("traders_tot_all")),
                "conc_net_top4_long_pct": num(r.get("conc_net_le_4_tdr_long_all")),
                "conc_net_top4_short_pct": num(r.get("conc_net_le_4_tdr_short_all")),
                "group": r.get("commodity_group_name"),
                "subgroup": r.get("commodity_subgroup_name"),
                "units": r.get("contract_units"),
            })
        time.sleep(0.15)

    if ok_calls == 0:
        RESULTS[name] = "FAILED (network)"
        return
    if not new_rows:
        RESULTS[name] = f"OK +0 rows (up to date -> {old['report_date'].max()})"
        return

    merged = pd.concat([old, pd.DataFrame(new_rows)], ignore_index=True)
    merged = merged.drop_duplicates(["instrument", "report_date"], keep="last").sort_values(
        ["instrument", "report_date"], kind="mergesort"
    )
    added = max(0, len(merged) - len(old))
    merged.to_csv(cw_path, index=False)

    feat_df = rebuild_cot_features(merged)
    feat_df.to_csv(cf_path, index=False)

    if man_path.exists():
        man = json.loads(man_path.read_text(encoding="utf-8"))
        man["fetched_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        man["total_rows"] = int(len(merged))
        man_path.write_text(json.dumps(man, indent=2), encoding="utf-8")

    RESULTS[name] = f"OK +{added} rows -> {merged['report_date'].max()}"


def main() -> int:
    jobs = (
        ("deribit_BTC_funding_1h", lambda: deribit_funding("BTC")),
        ("deribit_ETH_funding_1h", lambda: deribit_funding("ETH")),
        ("okx_BTCUSDT_funding_deep", okx_funding),
        ("finra_regsho_market_daily", finra_regsho),
        ("eurgbp_h1_bidask", dukascopy_eurgbp_h1),
        ("cftc_cot_weekly", cftc_cot_weekly),
    )
    for name, fn in jobs:
        try:
            fn()
        except Exception as e:                          # noqa: BLE001
            RESULTS[name] = f"FAILED ({type(e).__name__}: {e})"
    for k, v in RESULTS.items():
        print(f"  {k:28} {v}")
    failed = sum(v.startswith("FAILED") for v in RESULTS.values())
    print(f"incremental: {len(RESULTS) - failed}/{len(RESULTS)} ok")
    return 1 if failed == len(RESULTS) else 0


if __name__ == "__main__":
    sys.exit(main())
