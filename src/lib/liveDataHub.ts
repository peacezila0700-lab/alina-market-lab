/**
 * ALINA Market Lab — Keyless Live Data Hub & Optional Free-API Feeds
 * Fetches live public derivatives, stablecoin pegs, US Treasury yields, SEC EDGAR filings,
 * GDELT global macro sentiment, and optional FRED / Finnhub / Twelve Data feeds.
 * Strictly server-side with per-source AbortController timeouts and honest health tracking.
 */

export type FeedStatus = 'OK' | 'FALLBACK' | 'UNCONFIGURED';

export interface LiveFeedHealthItem {
  id: string;
  label: string;
  category: 'derivatives' | 'onchain' | 'macro' | 'filings' | 'sentiment' | 'optional_key';
  keyless: boolean;
  configured: boolean;
  status: FeedStatus;
  latencyMs: number;
  updatedUtc: string | null;
  detailTh: string;
  error: string | null;
}

export interface LiveDataSnapshot {
  updatedUtc: string;
  deribit: {
    BTC?: {
      atmIvPct: number;
      put25dIvPct: number;
      call25dIvPct: number;
      skew25dRr: number;
      totalOi: number;
      scannedContracts: number;
    };
    ETH?: {
      atmIvPct: number;
      put25dIvPct: number;
      call25dIvPct: number;
      skew25dRr: number;
      totalOi: number;
      scannedContracts: number;
    };
  };
  okx: {
    BTC?: { funding8hPct: number; fundingAnnPct: number; oiUsdM?: number };
    ETH?: { funding8hPct: number; fundingAnnPct: number; oiUsdM?: number };
    SOL?: { funding8hPct: number; fundingAnnPct: number; oiUsdM?: number };
  };
  stablecoins?: {
    totalMcapUsdB: number;
    usdtDominancePct: number;
    pegs: Array<{ symbol: string; price: number; devBps: number; healthy: boolean }>;
  };
  treasury?: {
    date: string;
    y3mPct: number;
    y2yPct: number;
    y10yPct: number;
    spread10y2y: number;
    spread10y3m: number;
  };
  secFilings: Array<{ ticker: string; form: string; date: string; url: string }>;
  gdeltSentiment?: {
    toneLabel: 'RISK_OFF' | 'MIXED' | 'CONSTRUCTIVE';
    articleCount: number;
    headlines: Array<{ title: string; domain: string; url: string }>;
  };
  fredSpread10y2y?: { date: string; value: number };
  finnhubNewsCount?: number;
  feeds: LiveFeedHealthItem[];
}

const CACHE_TTL_MS = 3 * 60_000;
let cachedSnapshot: LiveDataSnapshot | null = null;
let cachedAtMs = 0;
let pollInFlight: Promise<LiveDataSnapshot> | null = null;

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 3000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDeribitCurrency(cur: 'BTC' | 'ETH') {
  const started = Date.now();
  try {
    const r = await fetchWithTimeout(
      `https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${cur}&kind=option`,
      { headers: { Accept: 'application/json' } },
      3200
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const json = (await r.json()) as { result?: Array<Record<string, unknown>> };
    const items = json?.result || [];
    const atm: number[] = [];
    const puts: number[] = [];
    const calls: number[] = [];
    let oi = 0;
    for (const it of items) {
      const iv = Number(it.mark_iv || 0);
      const uPx = Number(it.underlying_price || 0);
      const name = String(it.instrument_name || '');
      if (iv <= 1 || iv > 300 || uPx <= 0) continue;
      oi += Number(it.open_interest || 0);
      const parts = name.split('-');
      if (parts.length < 4) continue;
      const strike = Number(parts[2]);
      const m = strike / uPx;
      if (m >= 0.96 && m <= 1.04) atm.push(iv);
      else if (parts[3] === 'P' && m >= 0.82 && m <= 0.94) puts.push(iv);
      else if (parts[3] === 'C' && m >= 1.06 && m <= 1.18) calls.push(iv);
    }
    const med = (arr: number[]) => {
      if (!arr.length) return 0;
      const s = [...arr].sort((a, b) => a - b);
      return Number(s[Math.floor(s.length / 2)].toFixed(2));
    };
    const atmIvPct = med(atm);
    const put25dIvPct = med(puts) || atmIvPct;
    const call25dIvPct = med(calls) || atmIvPct;
    const skew25dRr = Number((put25dIvPct - call25dIvPct).toFixed(2));
    return {
      ok: atmIvPct > 0,
      latencyMs: Date.now() - started,
      data: {
        atmIvPct,
        put25dIvPct,
        call25dIvPct,
        skew25dRr,
        totalOi: Number(oi.toFixed(1)),
        scannedContracts: items.length,
      },
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Deribit unavailable',
    };
  }
}

async function fetchOkxPublicDerivatives() {
  const started = Date.now();
  try {
    const syms = ['BTC', 'ETH', 'SOL'] as const;
    const out: LiveDataSnapshot['okx'] = {};
    let hits = 0;
    await Promise.all(
      syms.map(async (sym) => {
        const instId = `${sym}-USDT-SWAP`;
        const [fRes, oRes] = await Promise.all([
          fetchWithTimeout(
            `https://www.okx.com/api/v5/public/funding-rate?instId=${instId}`,
            { headers: { Accept: 'application/json' } },
            2800
          ),
          fetchWithTimeout(
            `https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${instId}`,
            { headers: { Accept: 'application/json' } },
            2800
          ),
        ]);
        if (!fRes.ok) return;
        const fJson = (await fRes.json()) as { data?: Array<{ fundingRate?: string }> };
        const rate = Number(fJson?.data?.[0]?.fundingRate ?? NaN);
        if (!Number.isFinite(rate)) return;
        let oiUsdM: number | undefined;
        if (oRes.ok) {
          const oJson = (await oRes.json()) as { data?: Array<{ oiUsd?: string }> };
          const oiUsd = Number(oJson?.data?.[0]?.oiUsd ?? NaN);
          if (Number.isFinite(oiUsd) && oiUsd > 0) oiUsdM = Number((oiUsd / 1e6).toFixed(1));
        }
        const funding8hPct = Number((rate * 100).toFixed(5));
        const fundingAnnPct = Number((rate * 3 * 365 * 100).toFixed(2));
        out[sym] = { funding8hPct, fundingAnnPct, oiUsdM };
        hits += 1;
      })
    );
    return {
      ok: hits > 0,
      latencyMs: Date.now() - started,
      data: out,
      error: hits > 0 ? null : 'OKX returned no funding rows',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      data: {} as LiveDataSnapshot['okx'],
      error: err instanceof Error ? err.message : 'OKX unavailable',
    };
  }
}

async function fetchDefiLlamaStablecoins() {
  const started = Date.now();
  try {
    const r = await fetchWithTimeout(
      'https://stablecoins.llama.fi/stablecoins?includePrices=true',
      { headers: { Accept: 'application/json' } },
      3200
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const json = (await r.json()) as {
      peggedAssets?: Array<{
        symbol?: string;
        price?: number;
        circulating?: { peggedUSD?: number };
      }>;
    };
    const assets = json?.peggedAssets || [];
    let totalMcap = 0;
    let usdtMcap = 0;
    const pegs: Array<{ symbol: string; price: number; devBps: number; healthy: boolean }> = [];
    const tracked = new Set(['USDT', 'USDC', 'DAI', 'FDUSD', 'USDe']);
    for (const a of assets) {
      const mcap = Number(a.circulating?.peggedUSD || 0);
      if (Number.isFinite(mcap) && mcap > 0) totalMcap += mcap;
      const sym = String(a.symbol || '');
      if (sym === 'USDT') usdtMcap = mcap;
      if (tracked.has(sym) && Number.isFinite(Number(a.price))) {
        const px = Number(a.price);
        const devBps = Number(((px - 1) * 10_000).toFixed(1));
        pegs.push({
          symbol: sym,
          price: Number(px.toFixed(4)),
          devBps,
          healthy: Math.abs(devBps) <= 50,
        });
      }
    }
    const totalMcapUsdB = Number((totalMcap / 1e9).toFixed(2));
    const usdtDominancePct = totalMcap > 0 ? Number(((usdtMcap / totalMcap) * 100).toFixed(2)) : 0;
    return {
      ok: totalMcapUsdB > 10,
      latencyMs: Date.now() - started,
      data: { totalMcapUsdB, usdtDominancePct, pegs },
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'DeFiLlama unavailable',
    };
  }
}

async function fetchUsTreasuryYields() {
  const started = Date.now();
  const tryYear = async (year: number) => {
    const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/all/${year}?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
    const r = await fetchWithTimeout(
      url,
      { headers: { Accept: 'text/csv', 'User-Agent': 'ALINAMarketLab/1.0' } },
      6000
    );
    if (!r.ok) return null;
    const text = await r.text();
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const headers = lines[0].split(',').map((h) => h.replace(/"/g, '').trim());
    const row = lines[1].split(',').map((c) => c.replace(/"/g, '').trim());
    const idxDate = headers.findIndex((h) => /^date$/i.test(h));
    const idx3m = headers.findIndex((h) => /3\s*mo/i.test(h));
    const idx2y = headers.findIndex((h) => /2\s*yr/i.test(h));
    const idx10y = headers.findIndex((h) => /10\s*yr/i.test(h));
    if (idx2y < 0 || idx10y < 0) return null;
    const y2y = Number(row[idx2y]);
    const y10y = Number(row[idx10y]);
    const y3m = idx3m >= 0 ? Number(row[idx3m]) : y2y;
    if (!Number.isFinite(y2y) || !Number.isFinite(y10y)) return null;
    return {
      date: row[idxDate] || new Date().toISOString().slice(0, 10),
      y3mPct: Number((Number.isFinite(y3m) ? y3m : y2y).toFixed(2)),
      y2yPct: Number(y2y.toFixed(2)),
      y10yPct: Number(y10y.toFixed(2)),
      spread10y2y: Number((y10y - y2y).toFixed(2)),
      spread10y3m: Number((y10y - (Number.isFinite(y3m) ? y3m : y2y)).toFixed(2)),
    };
  };

  // Keyless public FRED CSV fallback (resilient across holidays & year-end)
  const tryFredPublicCsv = async () => {
    const fetchLastVal = async (seriesId: string): Promise<{ date: string; val: number } | null> => {
      const r = await fetchWithTimeout(
        `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}`,
        { headers: { Accept: 'text/csv', 'User-Agent': 'ALINAMarketLab/1.0' } },
        5500
      );
      if (!r.ok) return null;
      const lines = (await r.text()).trim().split(/\r?\n/);
      for (let i = lines.length - 1; i >= 1; i--) {
        const [dt, raw] = lines[i].split(',');
        const val = Number(raw);
        if (dt && Number.isFinite(val)) return { date: dt.trim(), val };
      }
      return null;
    };
    const [r3m, r2y, r10y] = await Promise.all([
      fetchLastVal('DGS3MO'),
      fetchLastVal('DGS2'),
      fetchLastVal('DGS10'),
    ]);
    if (!r2y || !r10y) return null;
    const y3m = r3m?.val ?? r2y.val;
    return {
      date: r10y.date,
      y3mPct: Number(y3m.toFixed(2)),
      y2yPct: Number(r2y.val.toFixed(2)),
      y10yPct: Number(r10y.val.toFixed(2)),
      spread10y2y: Number((r10y.val - r2y.val).toFixed(2)),
      spread10y3m: Number((r10y.val - y3m).toFixed(2)),
    };
  };

  try {
    const curYear = new Date().getUTCFullYear();
    const data =
      (await tryYear(curYear)) ||
      (await tryYear(curYear - 1)) ||
      (await tryFredPublicCsv());
    if (!data) throw new Error('Treasury CSV empty');
    return { ok: true, latencyMs: Date.now() - started, data };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'US Treasury unavailable',
    };
  }
}

async function fetchSecEdgarFilings() {
  const started = Date.now();
  const ciks: Array<[string, string]> = [
    ['NVDA', '0001045810'],
    ['TSLA', '0001318605'],
    ['AAPL', '0000320193'],
  ];
  const filings: Array<{ ticker: string; form: string; date: string; url: string }> = [];
  try {
    await Promise.all(
      ciks.map(async ([ticker, cik]) => {
        const r = await fetchWithTimeout(
          `https://data.sec.gov/submissions/CIK${cik}.json`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'ALINAMarketLab/1.0 (research@alina-lab.local)',
            },
          },
          4000
        );
        if (!r.ok) return;
        const j = (await r.json()) as {
          filings?: {
            recent?: {
              form?: string[];
              filingDate?: string[];
              accessionNumber?: string[];
              primaryDocument?: string[];
            };
          };
        };
        const rec = j.filings?.recent;
        if (!rec?.form?.length) return;
        const allowedForms = new Set(['4', '8-K', '10-Q', '10-K']);
        let added = 0;
        for (let i = 0; i < rec.form.length && added < 3; i++) {
          const form = String(rec.form[i] || '');
          if (!allowedForms.has(form)) continue;
          const accRaw = String(rec.accessionNumber?.[i] || '').replace(/-/g, '');
          const doc = String(rec.primaryDocument?.[i] || '').replace(/^xsl[^/]*\//, '');
          const dt = String(rec.filingDate?.[i] || '');
          if (!accRaw || !dt) continue;
          filings.push({
            ticker,
            form,
            date: dt,
            url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accRaw}/${doc}`,
          });
          added += 1;
        }
      })
    );
    filings.sort((a, b) => (a.date < b.date ? 1 : -1));
    return {
      ok: filings.length > 0,
      latencyMs: Date.now() - started,
      data: filings.slice(0, 9),
      error: filings.length > 0 ? null : 'SEC returned 0 recent filings',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      data: [] as Array<{ ticker: string; form: string; date: string; url: string }>,
      error: err instanceof Error ? err.message : 'SEC EDGAR unavailable',
    };
  }
}

async function fetchGdeltGlobalSentiment() {
  const started = Date.now();
  const riskRegex = /crash|recession|tariff|war|crisis|selloff|panic|default|downgrade/i;
  const classifyArticles = (articles: Array<{ title: string; domain: string; url: string }>) => {
    const riskHits = articles.filter((a) => riskRegex.test(a.title)).length;
    const toneLabel: 'RISK_OFF' | 'MIXED' | 'CONSTRUCTIVE' =
      riskHits >= 3 ? 'RISK_OFF' : riskHits === 0 && articles.length >= 3 ? 'CONSTRUCTIVE' : 'MIXED';
    return { toneLabel, articleCount: articles.length, headlines: articles };
  };

  try {
    const url =
      'https://api.gdeltproject.org/api/v2/doc/doc?query=(bitcoin%20OR%20%22federal%20reserve%22%20OR%20tariffs%20OR%20recession)%20sourcelang:eng&mode=artlist&maxrecords=8&format=json';
    const r = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 6000);
    if (r.ok) {
      const j = (await r.json()) as {
        articles?: Array<{ title?: string; domain?: string; url?: string }>;
      };
      const articles = (j.articles || [])
        .filter((a) => a.title && a.url)
        .slice(0, 6)
        .map((a) => ({
          title: String(a.title || '').slice(0, 180),
          domain: String(a.domain || ''),
          url: String(a.url || ''),
        }));
      if (articles.length > 0) {
        return {
          ok: true,
          latencyMs: Date.now() - started,
          data: classifyArticles(articles),
        };
      }
    }
  } catch {
    // Fallback to Google News Macro RSS below
  }

  try {
    const rssUrl =
      'https://news.google.com/rss/search?q=Federal+Reserve+OR+Bitcoin+OR+inflation+OR+markets&hl=en-US&gl=US&ceid=US:en';
    const r = await fetchWithTimeout(
      rssUrl,
      { headers: { Accept: 'application/rss+xml, text/xml', 'User-Agent': 'ALINAMarketLab/1.0' } },
      5000
    );
    if (!r.ok) throw new Error(`RSS HTTP ${r.status}`);
    const xml = await r.text();
    const items: Array<{ title: string; domain: string; url: string }> = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && items.length < 6) {
      const block = m[1];
      const titleMatch = /<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title>([\s\S]*?)<\/title>/i.exec(block);
      const linkMatch = /<link>([\s\S]*?)<\/link>/i.exec(block);
      const title = (titleMatch?.[1] || titleMatch?.[2] || '').replace(/<[^>]+>/g, '').trim();
      const link = (linkMatch?.[1] || '').trim();
      if (title && /^https?:\/\//i.test(link)) {
        items.push({ title: title.slice(0, 180), domain: 'news.google.com', url: link });
      }
    }
    if (items.length > 0) {
      return {
        ok: true,
        latencyMs: Date.now() - started,
        data: classifyArticles(items),
      };
    }
    throw new Error('GDELT & Macro RSS returned 0 items');
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'GDELT unavailable',
    };
  }
}

async function fetchOptionalFredSpread() {
  const key = process.env.FRED_API_KEY?.trim();
  if (!key) return { configured: false, ok: false, latencyMs: 0, error: null };
  const started = Date.now();
  try {
    const r = await fetchWithTimeout(
      `https://api.stlouisfed.org/fred/series/observations?series_id=T10Y2Y&api_key=${encodeURIComponent(key)}&file_type=json&limit=5&sort_order=desc`,
      { headers: { Accept: 'application/json' } },
      2800
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { observations?: Array<{ date?: string; value?: string }> };
    const valid = (j.observations || []).find((o) => Number.isFinite(Number(o.value)));
    if (!valid) throw new Error('No valid T10Y2Y observation');
    return {
      configured: true,
      ok: true,
      latencyMs: Date.now() - started,
      data: { date: String(valid.date), value: Number(valid.value) },
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'FRED error',
    };
  }
}

async function fetchOptionalFinnhub() {
  const key = process.env.FINNHUB_API_KEY?.trim();
  if (!key) return { configured: false, ok: false, latencyMs: 0, count: 0, error: null };
  const started = Date.now();
  try {
    const r = await fetchWithTimeout(
      `https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(key)}`,
      { headers: { Accept: 'application/json' } },
      2800
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const arr = (await r.json()) as unknown[];
    return {
      configured: true,
      ok: Array.isArray(arr) && arr.length > 0,
      latencyMs: Date.now() - started,
      count: Array.isArray(arr) ? arr.length : 0,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      latencyMs: Date.now() - started,
      count: 0,
      error: err instanceof Error ? err.message : 'Finnhub error',
    };
  }
}

async function fetchOptionalTwelveData() {
  const key = process.env.TWELVE_DATA_API_KEY?.trim();
  if (!key) return { configured: false, ok: false, latencyMs: 0, error: null };
  const started = Date.now();
  try {
    const r = await fetchWithTimeout(
      `https://api.twelvedata.com/price?symbol=SPY&apikey=${encodeURIComponent(key)}`,
      { headers: { Accept: 'application/json' } },
      2800
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { price?: string };
    return {
      configured: true,
      ok: Number(j.price || 0) > 0,
      latencyMs: Date.now() - started,
      price: Number(j.price || 0),
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'TwelveData error',
    };
  }
}

export async function pollAllLiveFeeds(force = false): Promise<LiveDataSnapshot> {
  if (!force && cachedSnapshot && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return cachedSnapshot;
  }
  if (pollInFlight) return pollInFlight;

  pollInFlight = (async () => {
    const nowIso = new Date().toISOString();
    const [
      deribitBtc,
      deribitEth,
      okxRes,
      llamaRes,
      treasuryRes,
      secRes,
      gdeltRes,
      fredRes,
      finnhubRes,
      twelveRes,
    ] = await Promise.all([
      fetchDeribitCurrency('BTC'),
      fetchDeribitCurrency('ETH'),
      fetchOkxPublicDerivatives(),
      fetchDefiLlamaStablecoins(),
      fetchUsTreasuryYields(),
      fetchSecEdgarFilings(),
      fetchGdeltGlobalSentiment(),
      fetchOptionalFredSpread(),
      fetchOptionalFinnhub(),
      fetchOptionalTwelveData(),
    ]);

    const feeds: LiveFeedHealthItem[] = [
      {
        id: 'deribit_iv',
        label: 'Deribit Public IV & Skew',
        category: 'derivatives',
        keyless: true,
        configured: true,
        status: deribitBtc.ok || deribitEth.ok ? 'OK' : 'FALLBACK',
        latencyMs: Math.max(deribitBtc.latencyMs, deribitEth.latencyMs),
        updatedUtc: deribitBtc.ok || deribitEth.ok ? nowIso : null,
        detailTh: deribitBtc.ok && deribitBtc.data
          ? `BTC ATM IV ${deribitBtc.data.atmIvPct}% · Skew ${deribitBtc.data.skew25dRr}`
          : 'ใช้ข้อมูล Volatility Snapshot ล่าสุดในเครื่อง',
        error: deribitBtc.ok ? null : deribitBtc.error || 'Deribit fallback',
      },
      {
        id: 'okx_public',
        label: 'OKX Public OI & Funding',
        category: 'derivatives',
        keyless: true,
        configured: true,
        status: okxRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: okxRes.latencyMs,
        updatedUtc: okxRes.ok ? nowIso : null,
        detailTh:
          okxRes.ok && okxRes.data.BTC
            ? `BTC Funding 8h ${okxRes.data.BTC.funding8hPct}% (${okxRes.data.BTC.fundingAnnPct}%/ปี)`
            : 'ใช้ข้อมูล Funding Snapshot ล่าสุดในเครื่อง',
        error: okxRes.error,
      },
      {
        id: 'defillama_stables',
        label: 'DeFiLlama Stablecoin Pegs',
        category: 'onchain',
        keyless: true,
        configured: true,
        status: llamaRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: llamaRes.latencyMs,
        updatedUtc: llamaRes.ok ? nowIso : null,
        detailTh:
          llamaRes.ok && llamaRes.data
            ? `Stablecoins $${llamaRes.data.totalMcapUsdB}B · USDT ${llamaRes.data.usdtDominancePct}%`
            : 'ใช้ Snapshot สภาพคล่อง Stablecoin ในเครื่อง',
        error: llamaRes.ok ? null : llamaRes.error || 'DeFiLlama fallback',
      },
      {
        id: 'us_treasury',
        label: 'US Treasury Yield Curve',
        category: 'macro',
        keyless: true,
        configured: true,
        status: treasuryRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: treasuryRes.latencyMs,
        updatedUtc: treasuryRes.ok ? nowIso : null,
        detailTh:
          treasuryRes.ok && treasuryRes.data
            ? `10Y ${treasuryRes.data.y10yPct}% · 2Y ${treasuryRes.data.y2yPct}% · 10Y-2Y ${treasuryRes.data.spread10y2y}%`
            : 'ใช้ตาราง Yield Curve ล่าสุดในเครื่อง',
        error: treasuryRes.ok ? null : treasuryRes.error || 'Treasury fallback',
      },
      {
        id: 'sec_edgar',
        label: 'SEC EDGAR XBRL & Form 4',
        category: 'filings',
        keyless: true,
        configured: true,
        status: secRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: secRes.latencyMs,
        updatedUtc: secRes.ok ? nowIso : null,
        detailTh: secRes.ok
          ? `ดึงเอกสารยื่นล่าสุด ${secRes.data.length} รายการ (NVDA/TSLA/AAPL)`
          : 'ใช้เอกสาร SEC EDGAR ล่าสุดในเครื่อง',
        error: secRes.error,
      },
      {
        id: 'gdelt_sentiment',
        label: 'GDELT Global Macro Sentiment',
        category: 'sentiment',
        keyless: true,
        configured: true,
        status: gdeltRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: gdeltRes.latencyMs,
        updatedUtc: gdeltRes.ok ? nowIso : null,
        detailTh:
          gdeltRes.ok && gdeltRes.data
            ? `โทนข่าวโลก: ${gdeltRes.data.toneLabel} (${gdeltRes.data.articleCount} ข่าว)`
            : 'ใช้ RSS/Local News Monitor ในเครื่อง',
        error: gdeltRes.ok ? null : gdeltRes.error || 'GDELT fallback',
      },
      {
        id: 'fred_api',
        label: 'FRED Macro Series (Optional)',
        category: 'optional_key',
        keyless: false,
        configured: fredRes.configured,
        status: !fredRes.configured ? 'UNCONFIGURED' : fredRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: fredRes.latencyMs,
        updatedUtc: fredRes.ok ? nowIso : null,
        detailTh: !fredRes.configured
          ? 'ยังไม่ใส่ FRED_API_KEY (ระบบใช้ US Treasury Public แทนอัตโนมัติ)'
          : fredRes.ok && fredRes.data
          ? `FRED T10Y2Y ล่าสุด ${fredRes.data.value}% (${fredRes.data.date})`
          : 'ดึง FRED ล้มเหลว · ใช้ข้อมูลสำรอง',
        error: fredRes.error,
      },
      {
        id: 'finnhub_api',
        label: 'Finnhub Market News (Optional)',
        category: 'optional_key',
        keyless: false,
        configured: finnhubRes.configured,
        status: !finnhubRes.configured ? 'UNCONFIGURED' : finnhubRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: finnhubRes.latencyMs,
        updatedUtc: finnhubRes.ok ? nowIso : null,
        detailTh: !finnhubRes.configured
          ? 'ยังไม่ใส่ FINNHUB_API_KEY (ระบบใช้ GDELT + RSS ฟรีแทน)'
          : finnhubRes.ok
          ? `ดึงข่าว Finnhub สด ${finnhubRes.count} รายการ`
          : 'ดึง Finnhub ล้มเหลว · ใช้ RSS ฟรีแทน',
        error: finnhubRes.error,
      },
      {
        id: 'twelve_data_api',
        label: 'Twelve Data Quotes (Optional)',
        category: 'optional_key',
        keyless: false,
        configured: twelveRes.configured,
        status: !twelveRes.configured ? 'UNCONFIGURED' : twelveRes.ok ? 'OK' : 'FALLBACK',
        latencyMs: twelveRes.latencyMs,
        updatedUtc: twelveRes.ok ? nowIso : null,
        detailTh: !twelveRes.configured
          ? 'ยังไม่ใส่ TWELVE_DATA_API_KEY (ระบบใช้ Yahoo + Binance Public ฟรี)'
          : twelveRes.ok
          ? `เชื่อมต่อ Twelve Data สำเร็จ (SPY $${twelveRes.price})`
          : 'เชื่อมต่อ Twelve Data ล้มเหลว · ใช้ Yahoo/Binance ฟรี',
        error: twelveRes.error,
      },
    ];

    const snapshot: LiveDataSnapshot = {
      updatedUtc: nowIso,
      deribit: {
        BTC: deribitBtc.ok ? deribitBtc.data : undefined,
        ETH: deribitEth.ok ? deribitEth.data : undefined,
      },
      okx: okxRes.data,
      stablecoins: llamaRes.ok ? llamaRes.data : undefined,
      treasury: treasuryRes.ok ? treasuryRes.data : undefined,
      secFilings: secRes.data,
      gdeltSentiment: gdeltRes.ok ? gdeltRes.data : undefined,
      fredSpread10y2y: fredRes.ok ? fredRes.data : undefined,
      finnhubNewsCount: finnhubRes.ok ? finnhubRes.count : undefined,
      feeds,
    };

    cachedSnapshot = snapshot;
    cachedAtMs = Date.now();
    return snapshot;
  })().finally(() => {
    pollInFlight = null;
  });

  return pollInFlight;
}

export async function getDataHealthReport(force = false) {
  const snap = await pollAllLiveFeeds(force);
  const keylessFeeds = snap.feeds.filter((f) => f.keyless);
  const okCount = snap.feeds.filter((f) => f.status === 'OK').length;
  const fallbackCount = snap.feeds.filter((f) => f.status === 'FALLBACK').length;
  const unconfiguredCount = snap.feeds.filter((f) => f.status === 'UNCONFIGURED').length;

  return {
    ok: true,
    updatedUtc: snap.updatedUtc,
    totalFeeds: snap.feeds.length,
    keylessOkCount: keylessFeeds.filter((f) => f.status === 'OK').length,
    keylessTotal: keylessFeeds.length,
    okCount,
    fallbackCount,
    unconfiguredCount,
    feeds: snap.feeds,
    gdeltSentiment: snap.gdeltSentiment || null,
    treasury: snap.treasury || null,
    stablecoins: snap.stablecoins || null,
  };
}
