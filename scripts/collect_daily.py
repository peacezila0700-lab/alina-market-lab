#!/usr/bin/env python3
"""B3 — DAILY COLLECTOR. Turns one-off snapshots into accumulating history.

Why this is the highest-value piece of engineering in the project: half of the interesting data
(option chains, funding rates, dealer gamma, calendars) is published *only* as the latest value.
Nobody can download its history later — you get it by being there every day. This script is that
"being there": it is idempotent, appends with de-duplication, and records what worked in a log so a
downstream AI can see the collection's own reliability.

Run:  python3 scripts/collect_daily.py           (safe to run many times a day)
Cron: 30 22 * * *  cd /path/to/alina_lab && python3 scripts/collect_daily.py >> data/collect/collector.log 2>&1

Everything is free and key-less. Each function is independent: one failure never blocks the rest.
"""
from __future__ import annotations

import io
import json
import os
import time
import urllib.request
import warnings
from datetime import datetime, timezone

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "collect")
os.makedirs(OUT, exist_ok=True)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120"
LOG: list[dict] = []


def get(url: str, timeout: int = 40) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for a in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:                                    # noqa: BLE001
            time.sleep(1.5)
            err = e
    print(f"    GET failed: {err}")
    return None


def _roundtrip(df: pd.DataFrame) -> pd.DataFrame:
    """Serialise/parse through CSV so fresh rows have exactly the dtypes/format of rows read from disk."""
    return pd.read_csv(io.StringIO(df.to_csv(index=False)), low_memory=False)


def _row_sigs(df: pd.DataFrame, cols: list[str]) -> list[str]:
    """Build deterministic NA-safe row signatures compatible with pandas 2.x and 3.x StringDtype."""
    if not cols:
        return [""] * len(df)
    col_lists = [[("<NA>" if pd.isna(v) else str(v)) for v in df[c].tolist()] for c in cols]
    return ["\x1f".join(vals) for vals in zip(*col_lists)]


def _stable_merge(old: pd.DataFrame, new: pd.DataFrame, keys: list[str], replace: bool) -> pd.DataFrame:
    """Merge `new` into `old` WITHOUT touching rows whose data did not change.

    Previously every run re-stamped `_collected_utc` on every row (and `keep="last"` replaced the old
    rows), so a 9k-row file showed up as a 9k-line diff every day and the git history grew by
    megabytes per run. Now:
      * a row whose data columns are identical to the stored row keeps its ORIGINAL `_collected_utc`
        (so the stamp means "first seen", which is also the honest point-in-time availability date);
      * a revised row (same keys, different values) takes the new values and a new stamp;
      * replace=True (sources that republish full history) drops stored keys no longer published.
    """
    meta_cols = [c for c in ("_collected_utc", "collected") if c in new.columns]
    data_cols = [c for c in new.columns if c not in meta_cols]
    for m in meta_cols:
        if m not in old.columns:
            old = old.assign(**{m: pd.NA})
    for c in data_cols:
        if c not in old.columns:
            old[c] = pd.NA
    old = old.drop_duplicates(subset=keys, keep="last").reset_index(drop=True)
    new = new.drop_duplicates(subset=keys, keep="last").reset_index(drop=True)
    old_keys = _row_sigs(old, keys)
    old_sig = dict(zip(old_keys, _row_sigs(old, data_cols)))
    nk = _row_sigs(new, keys)
    ns = _row_sigs(new, data_cols)
    unchanged = [old_sig.get(k) == v for k, v in zip(nk, ns)]
    new = new.copy()
    for m in meta_cols:
        old_stamp = dict(zip(old_keys, old[m]))
        new.loc[unchanged, m] = [old_stamp[k] for k, u in zip(nk, unchanged) if u]
    if replace:
        merged = new
    else:
        # update revised rows IN PLACE (keeps file order => minimal diff), append unseen keys at the end
        new_by_key = dict(zip(nk, new.to_dict("records")))
        rows = [new_by_key.pop(k) if k in new_by_key else r for k, r in zip(old_keys, old.to_dict("records"))]
        rows += [new_by_key[k] for k in nk if k in new_by_key]
        merged = pd.DataFrame(rows)
    cols = [c for c in old.columns if c in merged.columns] + [c for c in merged.columns if c not in old.columns]
    return merged[cols]


def upsert(name: str, df: pd.DataFrame, keys: list[str], mode: str = "append") -> int:
    """Append with de-duplication on `keys`; mode='replace' for sources that republish full history.

    Returns the number of NEW keys added (or total rows when the file is created)."""
    path = os.path.join(OUT, f"{name}.csv")
    df = df.copy()
    df["_collected_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    df = _roundtrip(df)
    if not os.path.exists(path):
        df.drop_duplicates(subset=keys, keep="last").to_csv(path, index=False)
        return len(df)
    old = pd.read_csv(path, low_memory=False)
    merged = _stable_merge(old, df, keys, replace=(mode == "replace"))
    merged.to_csv(path, index=False)
    old_unique = len(old.drop_duplicates(subset=keys, keep="last"))
    return max(0, len(merged) - old_unique)


def rec(name: str, added: int) -> None:
    LOG.append({"source": name, "added_rows": added,
                "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")})
    print(f"  {name:26} +{added} rows")


# ------------------------------------------------------------------ sources
def c_dix_gex() -> None:
    raw = get("https://squeezemetrics.com/monitor/static/DIX.csv")
    if not raw:
        return rec("dix_gex", -1)
    df = pd.read_csv(io.BytesIO(raw))
    df.columns = [c.strip().lower() for c in df.columns]
    rec("dix_gex", upsert("dix_gex", df, ["date"], mode="replace"))


def c_ofr_fsi() -> None:
    raw = get("https://www.financialresearch.gov/financial-stress-index/data/fsi.csv")
    if not raw:
        return rec("ofr_fsi", -1)
    rec("ofr_fsi", upsert("ofr_fsi", pd.read_csv(io.BytesIO(raw)), ["Date"], mode="replace"))


def c_vix_skew() -> None:
    for name, url in (("vix", "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv"),
                      ("skew", "https://cdn.cboe.com/api/global/us_indices/daily_prices/SKEW_History.csv")):
        raw = get(url)
        if raw:
            df = pd.read_csv(io.BytesIO(raw))
            if "DATE" in df.columns:
                df["date_iso"] = pd.to_datetime(df["DATE"], format="mixed", errors="coerce").dt.strftime("%Y-%m-%d")
            rec(name, upsert(name, df, ["DATE"], mode="replace"))


def c_okx() -> None:
    raw = get("https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=100")
    if raw:
        d = pd.DataFrame(json.loads(raw).get("data", []))
        if not d.empty:
            d["ts"] = pd.to_datetime(d.fundingTime.astype("int64"), unit="ms", utc=True)
            d["fundingRate"] = d.fundingRate.astype(float)
            rec("okx_btc_funding", upsert("okx_btc_funding", d[["ts", "fundingRate"]], ["ts"]))
    raw = get("https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=1D")
    if raw:
        d = pd.DataFrame(json.loads(raw).get("data", []), columns=["ts_ms", "long_short_ratio"])
        if not d.empty:
            d["date"] = pd.to_datetime(d.ts_ms.astype("int64"), unit="ms", utc=True)
            d["long_short_ratio"] = d.long_short_ratio.astype(float)
            rec("okx_btc_lsr", upsert("okx_btc_lsr", d[["date", "long_short_ratio"]], ["date"]))


def c_deribit() -> None:
    raw = get("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option")
    if not raw:
        return rec("deribit_btc_chain", -1)
    res = json.loads(raw).get("result", [])
    rows = []
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for r in res:
        p = r.get("instrument_name", "").split("-")
        if len(p) != 4:
            continue
        try:
            rows.append({"snapshot_utc": stamp, "expiry": p[1], "strike": float(p[2]), "kind": p[3].lower(),
                         "iv_pct": float(r.get("mark_iv") or 0), "oi": float(r.get("open_interest") or 0),
                         "volume": float(r.get("volume") or 0),
                         "underlying": float(r.get("underlying_price") or 0)})
        except (TypeError, ValueError):
            continue
    if rows:
        df = pd.DataFrame(rows)
        rec("deribit_btc_chain", upsert("deribit_btc_chain", df, ["snapshot_utc", "expiry", "strike", "kind"]))


def c_calendar() -> None:
    for fmt, url in (("xml", "https://nfs.faireconomy.media/ff_calendar_thisweek.xml"),
                     ("xml", "https://nfs.faireconomy.media/ff_calendar_nextweek.xml")):
        raw = get(url)
        if not raw:
            continue
        try:
            import xml.etree.ElementTree as ET
            root = ET.fromstring(raw)
            rows = [{c.tag: (c.text or "") for c in ev} for ev in root.findall("event")]
            if rows:
                df = pd.DataFrame(rows)
                if "date" in df.columns:
                    df["date_iso"] = pd.to_datetime(df["date"], format="mixed", errors="coerce").dt.strftime("%Y-%m-%d")
                df["collected"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                key = [c for c in ("date", "time", "title", "country") if c in df.columns]
                rec("econ_calendar", upsert("econ_calendar", df, key))
        except Exception as e:                                    # noqa: BLE001
            print(f"    calendar parse: {e}")


def c_eia() -> None:
    for name, url in (("eia_crude_stocks_w", "https://www.eia.gov/dnav/pet/hist_xls/WCRSTUS1w.xls"),
                      ("eia_henryhub_w", "https://www.eia.gov/dnav/ng/hist_xls/RNGWHHDw.xls")):
        raw = get(url)
        if not raw:
            rec(name, -1)
            continue
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                xl = pd.ExcelFile(io.BytesIO(raw), engine="xlrd")
                sheet = [s for s in xl.sheet_names if "Data" in s][0]
                df = pd.read_excel(xl, sheet_name=sheet, header=2)
            df.columns = ["date", "value"] + list(df.columns[2:])
            df["date"] = pd.to_datetime(df["date"], errors="coerce")
            df["value"] = pd.to_numeric(df["value"], errors="coerce")
            df = df.dropna(subset=["date", "value"])[["date", "value"]]
            rec(name, upsert(name, df, ["date"], mode="replace"))
        except Exception as e:                                    # noqa: BLE001
            print(f"    {name}: {e}")


def c_epu_gpr() -> None:
    raw = get("https://www.policyuncertainty.com/media/US_Historical_EPU_data.xlsx")
    if raw:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                xl = pd.ExcelFile(io.BytesIO(raw), engine="openpyxl")
                sheet = "US Historical EPU Data" if "US Historical EPU Data" in xl.sheet_names else xl.sheet_names[0]
                df = pd.read_excel(xl, sheet_name=sheet)
            rec("epu_us_monthly", upsert("epu_us_monthly", df.iloc[:, :4], ["Year", "Month"], mode="replace"))
        except Exception as e:                                    # noqa: BLE001
            print(f"    epu: {e}")
    raw = get("https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls")
    if raw:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                df = pd.read_excel(io.BytesIO(raw), engine="xlrd")
            df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]
            rec("gpr_monthly", upsert("gpr_monthly", df, ["month"], mode="replace"))
        except Exception as e:                                    # noqa: BLE001
            print(f"    gpr: {e}")


def c_treasury() -> None:
    base = ("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query"
            "?fields=auction_date,security_type,security_term,bid_to_cover_ratio,high_yield,offering_amt"
            "&sort=-auction_date&page%5Bsize%5D=200&page%5Bnumber%5D=1")
    raw = get(base)
    if raw:
        d = pd.DataFrame(json.loads(raw).get("data", []))
        if not d.empty:
            rec("treasury_auctions", upsert("treasury_auctions", d,
                                            ["auction_date", "security_type", "security_term"]))
    yc = get("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/"
             f"{datetime.now().year}/all?type=daily_treasury_yield_curve&"
             f"field_tdr_date_value={datetime.now().year}&_format=csv")
    if yc:
        df = pd.read_csv(io.BytesIO(yc))
        if "Date" in df.columns:
            df["date_iso"] = pd.to_datetime(df["Date"], format="mixed", errors="coerce").dt.strftime("%Y-%m-%d")
        rec("treasury_yield_curve", upsert("treasury_yield_curve", df, ["Date"], mode="replace"))


def c_macro_intraday() -> None:
    """Crypto 1H candles: the only genuinely free intraday series with deep history and 24/7 cover."""
    for inst in ("BTC-USDT", "ETH-USDT"):
        rows, after = [], ""
        for _ in range(6):
            url = (f"https://www.okx.com/api/v5/market/history-candles?instId={inst}&bar=1H&limit=100"
                   + (f"&after={after}" if after else ""))
            raw = get(url, timeout=25)
            if not raw:
                break
            d = json.loads(raw).get("data", [])
            if not d:
                break
            rows += d
            after = d[-1][0]
            time.sleep(0.2)
        if rows:
            df = pd.DataFrame(rows, columns=["ts", "o", "h", "l", "c", "vol", "volc", "volq", "confirm"])
            df["ts"] = pd.to_datetime(df.ts.astype("int64"), unit="ms", utc=True)
            for c in ("o", "h", "l", "c", "vol"):
                df[c] = df[c].astype(float)
            rec(f"okx_{inst.replace('-', '')}_1h",
                upsert(f"okx_{inst.replace('-', '')}_1h", df[["ts", "o", "h", "l", "c", "vol"]], ["ts"]))


def c_downstream() -> None:
    """After the raw sources: refresh the derived layers a local AI actually reads."""
    import subprocess
    daily = ("scripts/fetch_vol_term.py", "scripts/fetch_news.py", "scripts/fetch_news_world.py",
             "scripts/build_levels.py", "scripts/build_event_db.py", "scripts/build_vol_regimes.py",
             "scripts/build_hour_profile.py", "scripts/build_technical_indicators.py", "scripts/daily_brief.py",
             "scripts/event_pack.py", "scripts/build_dashboard.py")
    for script in daily:
        p = os.path.join(ROOT, script)
        if not os.path.exists(p):
            continue
        try:
            r = subprocess.run(["python3", p], capture_output=True, text=True, timeout=600)
            tail = (r.stdout or "").strip().splitlines()[-1:] or ["(no output)"]
            print(f"  {script:28} {tail[0][:90]}")
            LOG.append({"source": script, "added_rows": 0 if r.returncode == 0 else -1,
                        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")})
        except Exception as e:                                    # noqa: BLE001
            print(f"  {script}: {e}")
            LOG.append({"source": script, "added_rows": -2,
                        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")})


def main() -> None:
    print(f"collector run {datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ}")
    for fn in (c_dix_gex, c_ofr_fsi, c_vix_skew, c_okx, c_deribit, c_calendar, c_eia, c_epu_gpr,
               c_treasury, c_macro_intraday, c_downstream):
        try:
            fn()
        except Exception as e:                                    # noqa: BLE001
            print(f"  {fn.__name__} EXCEPTION {e}")
            rec(fn.__name__, -2)
    log_path = os.path.join(OUT, "collector_log.jsonl")
    with open(log_path, "a") as f:
        for r in LOG:
            f.write(json.dumps(r) + "\n")
    ok = sum(1 for r in LOG if r["added_rows"] >= 0)
    print(f"\n{ok}/{len(LOG)} sources ok → data/collect/  (log appended)")


if __name__ == "__main__":
    main()
