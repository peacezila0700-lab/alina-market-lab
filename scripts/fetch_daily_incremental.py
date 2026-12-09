#!/usr/bin/env python3
"""Daily INCREMENTAL refresh for the Risk Radar inputs that had no daily updater.

Before this script existed, three Risk Radar panels froze on 2026-11-20/21 because their source files
were built once by one-off research scripts and never extended:

  panel 8  crypto_funding_basis          data/microstructure/deribit_{BTC,ETH}_funding_1h.csv.gz
                                         data/collect/okx_BTCUSDT_funding_deep.csv
  panel 9  equity_short_insider_breadth  data/equities/finra_regsho_market_daily.csv

Rules (same as collect_daily.py):
  * free, key-less, public endpoints only; no bypass of any block — a failed source is logged, not faked;
  * append-only with de-duplication on the timestamp key; existing history is never rewritten;
  * every source is independent: one failure never blocks the others;
  * exit code is 0 unless EVERY source failed (so the pipeline does not die on one flaky endpoint).

Aggregation for FINRA RegSHO is identical to the original EXP-0035 build (verified on 2026-11-20:
mkt_short_ratio 0.46124, med_sym_short_ratio 0.44902):
  n_symbols = rows with numeric TotalVolume, mkt_short_vol = sum(ShortVolume), mkt_total_vol = sum(TotalVolume),
  mkt_short_ratio = mkt_short_vol / mkt_total_vol, med_sym_short_ratio = median(ShortVolume/TotalVolume | TotalVolume>0).
"""
from __future__ import annotations

import gzip
import io
import json
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
UA = {"User-Agent": "Mozilla/5.0 (ALINA research collector; personal, non-commercial)"}
RESULTS: dict[str, str] = {}


def _get(url: str, timeout: int = 30) -> bytes | None:
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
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


def main() -> int:
    jobs = (("deribit_BTC_funding_1h", lambda: deribit_funding("BTC")),
            ("deribit_ETH_funding_1h", lambda: deribit_funding("ETH")),
            ("okx_BTCUSDT_funding_deep", okx_funding),
            ("finra_regsho_market_daily", finra_regsho))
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
