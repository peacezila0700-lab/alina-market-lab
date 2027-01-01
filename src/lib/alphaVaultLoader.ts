/**
 * Server-side Real Institutional Alpha Vault Loader & Allowlisted Live RSS Poller.
 * Parses authentic datasets already on disk under /data/:
 * - Congress PTR trades (6,300+ rows)
 * - Dark Pool Index (DIX) & Dealer Gamma Exposure (GEX)
 * - Geopolitical Risk Index (GPR) + Thailand/US/China/Russia breakdown
 * - Economic Policy Uncertainty (EPU)
 * - OFR Financial Stress Index (5 sub-axes)
 * - Deribit BTC Options Chain & IV Term Structure (calculates Max Pain & Skew)
 * - EIA Weekly Crude Oil Inventory
 * - CFTC COT Institutional Positioning
 * - CoinMetrics BTC On-Chain (MVRV, Active Addresses, Exchange Netflow) & DeFiLlama TVL/Stablecoins
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  AlphaVaultSummaryInput,
  DataFreshnessItem,
  RawNewsInput,
  StablecoinPegStatus,
  UpcomingEventItem,
} from './omegaEngine.ts';
import {
  decodeHtmlEntities,
  extractGoogleNewsPublisher,
  isMarketRelevantNews,
} from './newsFactCheck.ts';

export interface CongressTradeRow {
  date: string;
  member: string;
  district: string;
  ticker: string;
  asset: string;
  side: 'BUY' | 'SELL';
  amountLow: number;
  amountHigh: number;
}

export interface DixGexPoint {
  date: string;
  price: number;
  dixPct: number;
  gexUsdM: number;
}

export interface DeribitTermPoint {
  expiryDt: string;
  dte: number;
  atmIvPct: number;
}

export interface CotInstrumentRow {
  instrument: string;
  contract: string;
  reportDate: string;
  openInterest: number;
  noncommNet: number;
  noncommNetPctOi: number;
  commNet: number;
}

export interface AlphaVaultPayload {
  updatedUtc: string;
  smartMoneyScore: number;
  summaryTh: string;
  datasetFreshness: DataFreshnessItem[];
  congress: {
    totalRows: number;
    latestDate: string;
    buyRatioPct: number;
    topBoughtTickers: Array<{ ticker: string; count: number }>;
    topSoldTickers: Array<{ ticker: string; count: number }>;
    recentTrades: CongressTradeRow[];
    searchQuery?: string;
    matchedCount?: number;
  };
  dixGex: {
    latestDate: string;
    dixPct: number | null;
    gexUsdM: number | null;
    spxPrice: number | null;
    spyRefPrice?: number | null;
    gammaRegimeTh: string;
    sourceNoteTh?: string;
    series: DixGexPoint[];
  };
  macroStress: {
    gprDate: string;
    gprGlobal: number | null;
    gprThreats: number | null;
    gprActs: number | null;
    gprCountries: Array<{ code: string; labelTh: string; score: number }>;
    epuDate: string;
    epuIndex: number | null;
    epuStaleWarningTh?: string;
    ofrDate: string;
    ofrFsi: number | null;
    ofrAxes: Array<{ axisTh: string; value: number }>;
  };
  deribitOptions: {
    underlyingUsd: number | null;
    liveSpotUsd?: number | null;
    spotMismatchNoteTh?: string;
    scannedContracts: number;
    maxPainUsd: number | null;
    putCallOiRatio: number | null;
    frontIvPct: number | null;
    backIvPct: number | null;
    termShapeTh: string;
    skewLabelTh: string;
    topCallWallUsd: number | null;
    topPutWallUsd: number | null;
    termStructure: DeribitTermPoint[];
  };
  eiaEnergy: {
    latestDate: string;
    crudeStocksKbbl: number | null;
    change4wKbbl: number | null;
    verdictTh: string;
  };
  cotPositioning: {
    latestDate: string;
    totalInstruments: number;
    rows: CotInstrumentRow[];
  };
  onChainCrypto: {
    btcDate: string;
    btcDataFresh: boolean;
    btcStaleWarningTh?: string;
    btcMvrv: number | null;
    mvrvZoneTh: string;
    activeAddresses: number | null;
    exchangeNetflowUsdM: number | null;
    defiDate: string;
    defiTvlUsdB: number | null;
    stablecoinTotalUsdB: number | null;
    usdtUsdB: number | null;
    usdcUsdB: number | null;
    fngDate: string;
    cryptoFearGreed: number | null;
  };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function readCsvLines(absPath: string): string[] {
  if (!fs.existsSync(absPath)) return [];
  try {
    const raw = absPath.endsWith('.gz')
      ? zlib.gunzipSync(fs.readFileSync(absPath)).toString('utf8')
      : fs.readFileSync(absPath, 'utf8');
    return raw.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  } catch {
    return [];
  }
}

let cachedVault: { ts: number; data: AlphaVaultPayload; allCongressTrades: CongressTradeRow[] } | null = null;

function computeDateFreshness(
  source: string,
  labelTh: string,
  dateStr: string | null | undefined,
  freshMaxHours = 96,
  agingMaxHours = 24 * 30
): DataFreshnessItem {
  if (!dateStr || dateStr === '—') {
    return { source, labelTh, updatedUtc: '—', ageHours: 9999, slaStatus: 'STALE' };
  }
  const normalized = /^\d{4}-\d{2}$/.test(dateStr) ? `${dateStr}-01T00:00:00Z` : dateStr;
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) {
    return { source, labelTh, updatedUtc: dateStr, ageHours: 9999, slaStatus: 'STALE' };
  }
  const ageHours = Math.max(0, Number(((Date.now() - parsed) / 3_600_000).toFixed(1)));
  const slaStatus: DataFreshnessItem['slaStatus'] =
    ageHours <= freshMaxHours ? 'FRESH' : ageHours <= agingMaxHours ? 'AGING' : 'STALE';
  return { source, labelTh, updatedUtc: dateStr, ageHours, slaStatus };
}

export function loadInstitutionalAlphaVault(
  rootDir: string,
  force = false,
  congressQuery?: string
): AlphaVaultPayload {
  const applyQuery = (base: AlphaVaultPayload, allRows: CongressTradeRow[]): AlphaVaultPayload => {
    const q = (congressQuery || '').trim().toLowerCase();
    if (!q) return base;
    const matched = allRows.filter(
      (r) =>
        r.ticker.toLowerCase().includes(q) ||
        r.member.toLowerCase().includes(q) ||
        r.asset.toLowerCase().includes(q) ||
        r.district.toLowerCase().includes(q)
    );
    return {
      ...base,
      congress: {
        ...base.congress,
        recentTrades: matched.slice(0, 60),
        searchQuery: q,
        matchedCount: matched.length,
      },
    };
  };

  if (!force && cachedVault && Date.now() - cachedVault.ts < 5 * 60_000) {
    return applyQuery(cachedVault.data, cachedVault.allCongressTrades);
  }

  // 1. Congress PTR Trades — scan ALL 6,365+ rows for accurate stats & full-history search
  const congLines = readCsvLines(path.resolve(rootDir, 'data', 'congress', 'congress_trades.csv'));
  const allCongressRows: CongressTradeRow[] = [];
  const buyCounts = new Map<string, number>();
  const sellCounts = new Map<string, number>();
  let buyTotal = 0;
  let sellTotal = 0;
  let latestCongDate = '—';

  if (congLines.length > 1) {
    for (let i = 1; i < congLines.length; i++) {
      const cols = splitCsvLine(congLines[i]);
      if (cols.length < 14) continue;
      const typeRaw = (cols[0] || '').toUpperCase();
      const side: 'BUY' | 'SELL' = typeRaw.startsWith('P') ? 'BUY' : 'SELL';
      const ticker = (cols[6] || '').replace(/[^A-Z0-9.-]/gi, '').toUpperCase();
      const date = cols[13] || cols[1] || '';
      const row: CongressTradeRow = {
        date,
        member: cols[8] || 'US Member',
        district: cols[9] || '',
        ticker: ticker || 'N/A',
        asset: (cols[5] || '').slice(0, 60),
        side,
        amountLow: Number(cols[3]) || 0,
        amountHigh: Number(cols[4]) || Number(cols[12]) || Number(cols[3]) || 0,
      };
      allCongressRows.push(row);
      if (side === 'BUY') {
        buyTotal += 1;
        if (ticker && ticker !== 'N/A') buyCounts.set(ticker, (buyCounts.get(ticker) || 0) + 1);
      } else {
        sellTotal += 1;
        if (ticker && ticker !== 'N/A') sellCounts.set(ticker, (sellCounts.get(ticker) || 0) + 1);
      }
    }
    allCongressRows.sort((a, b) => b.date.localeCompare(a.date));
    const nowUpperBoundMs = Date.now() + 24 * 3600_000;
    const validNonFutureRow = allCongressRows.find((r) => {
      const ts = Date.parse(r.date);
      return Number.isFinite(ts) && ts <= nowUpperBoundMs;
    });
    latestCongDate = validNonFutureRow?.date || allCongressRows[0]?.date || '—';
  }
  const recentTrades = allCongressRows.slice(0, 40);

  const congressBuyRatioPct =
    buyTotal + sellTotal > 0 ? Number(((buyTotal / (buyTotal + sellTotal)) * 100).toFixed(1)) : 50;
  const topBoughtTickers = Array.from(buyCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([ticker, count]) => ({ ticker, count }));
  const topSoldTickers = Array.from(sellCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([ticker, count]) => ({ ticker, count }));

  // Read home_bootstrap.json to reconcile newer live macro_state (DIX/GEX/OFR-FSI) when fresher than static CSVs
  let bootMacro: {
    generated_utc?: string;
    dix?: number;
    gex_usd_bn?: number;
    ofr_fsi?: number;
  } | null = null;
  try {
    const bootPath = path.resolve(rootDir, 'api', 'v1', 'home_bootstrap.json');
    if (fs.existsSync(bootPath)) {
      const b = JSON.parse(fs.readFileSync(bootPath, 'utf8'));
      if (b?.macro_state) {
        bootMacro = {
          generated_utc: b.generated_utc || b.bars_updated_utc,
          dix: Number.isFinite(Number(b.macro_state.dix)) ? Number(b.macro_state.dix) : undefined,
          gex_usd_bn: Number.isFinite(Number(b.macro_state.gex_usd_bn)) ? Number(b.macro_state.gex_usd_bn) : undefined,
          ofr_fsi: Number.isFinite(Number(b.macro_state.ofr_fsi)) ? Number(b.macro_state.ofr_fsi) : undefined,
        };
      }
    }
  } catch {
    bootMacro = null;
  }

  // 2. Dark Pool DIX & Gamma Exposure GEX (reconciled with newer bootstrap snapshot when available)
  const dixLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'dix_gex.csv'));
  const dixSeries: DixGexPoint[] = [];
  for (let i = Math.max(1, dixLines.length - 45); i < dixLines.length; i++) {
    const c = splitCsvLine(dixLines[i]);
    if (c.length < 4) continue;
    const price = Number(c[1]);
    const dixRaw = Number(c[2]);
    const gexRaw = Number(c[3]);
    if (!Number.isFinite(dixRaw) || !Number.isFinite(gexRaw)) continue;
    dixSeries.push({
      date: c[0],
      price: Number(price.toFixed(2)),
      dixPct: Number((dixRaw * 100).toFixed(2)),
      gexUsdM: Number((gexRaw / 1e6).toFixed(1)),
    });
  }
  const latestDixCsv = dixSeries[dixSeries.length - 1] || null;
  let effectiveDixDate = latestDixCsv?.date || '—';
  let effectiveDixPct = latestDixCsv?.dixPct ?? null;
  let effectiveGexUsdM = latestDixCsv?.gexUsdM ?? null;
  let dixSourceNoteTh = latestDixCsv ? `ข้อมูลรายวันจาก dix_gex.csv (${latestDixCsv.date})` : 'ไม่มีข้อมูล DIX/GEX';

  let bootSpyPrice: number | null = null;
  let bootBtcPrice: number | null = null;
  try {
    const hbPath = path.resolve(rootDir, 'api', 'v1', 'home_bootstrap.json');
    if (fs.existsSync(hbPath)) {
      const hb = JSON.parse(fs.readFileSync(hbPath, 'utf-8')) as {
        quotes?: { SPY?: { price?: number }; BTC?: { price?: number } };
      };
      if (Number.isFinite(Number(hb?.quotes?.SPY?.price))) {
        bootSpyPrice = Number(Number(hb.quotes!.SPY!.price).toFixed(2));
      }
      if (Number.isFinite(Number(hb?.quotes?.BTC?.price))) {
        bootBtcPrice = Number(Number(hb.quotes!.BTC!.price).toFixed(0));
      }
    }
  } catch {
    // ignore missing quotes
  }

  const bootDateStr = bootMacro?.generated_utc ? String(bootMacro.generated_utc).slice(0, 10) : '';
  const latestSpxPrice = latestDixCsv?.price ?? null;
  if (
    bootMacro &&
    bootDateStr &&
    (!latestDixCsv || bootDateStr > latestDixCsv.date) &&
    typeof bootMacro.dix === 'number' &&
    typeof bootMacro.gex_usd_bn === 'number'
  ) {
    effectiveDixDate = bootDateStr;
    effectiveDixPct = Number((bootMacro.dix * 100).toFixed(2));
    effectiveGexUsdM = Number((bootMacro.gex_usd_bn * 1000).toFixed(0));
    // Preserve SPX price scale on dixSeries instead of pushing SPY (~1/10 of SPX) onto the SPX curve
    dixSourceNoteTh = `ซิงก์ค่า DIX/GEX ล่าสุดตรงกับหน้าหลัก (${bootDateStr}${
      bootSpyPrice !== null ? ` · SPY Ref $${bootSpyPrice}` : ''
    }) · เส้นกราฟ S&P 500 รายวันถึง ${latestDixCsv?.date || '—'} ($${latestSpxPrice ?? '—'})`;
  }

  const latestDix =
    effectiveDixPct !== null && effectiveGexUsdM !== null
      ? { date: effectiveDixDate, price: latestSpxPrice ?? 0, dixPct: effectiveDixPct, gexUsdM: effectiveGexUsdM }
      : latestDixCsv;
  const gammaRegimeTh =
    latestDix === null
      ? 'ไม่มีข้อมูล GEX'
      : latestDix.gexUsdM < -300
      ? 'Negative Gamma แรง — Market Maker เร่งแรงเหวี่ยงทั้งขึ้นและลง (ระวังสวิงโหด)'
      : latestDix.gexUsdM < 0
      ? 'Negative Gamma อ่อน — ความผันผวนมีโอกาสเปิดกว้างขึ้น'
      : 'Positive Gamma — Market Maker ช่วยพยุงและกดความผันผวนให้นิ่ง';

  // 3. GPR, EPU & OFR Financial Stress Index
  const gprLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'gpr_monthly.csv'));
  let gprDate = '—';
  let gprGlobal: number | null = null;
  let gprThreats: number | null = null;
  let gprActs: number | null = null;
  const gprCountries: Array<{ code: string; labelTh: string; score: number }> = [];
  if (gprLines.length > 1) {
    const headers = splitCsvLine(gprLines[0]);
    const last = splitCsvLine(gprLines[gprLines.length - 1]);
    const colIdx = (name: string) => headers.indexOf(name);
    gprDate = last[0] || '—';
    gprGlobal = Number(last[colIdx('gpr')]) || null;
    gprThreats = Number(last[colIdx('gprt')]) || null;
    gprActs = Number(last[colIdx('gpra')]) || null;
    const countryDefs: Array<[string, string, string]> = [
      ['USA', 'สหรัฐฯ', 'gprc_usa'],
      ['RUS', 'รัสเซีย', 'gprc_rus'],
      ['UKR', 'ยูเครน', 'gprc_ukr'],
      ['ISR', 'อิสราเอล', 'gprc_isr'],
      ['CHN', 'จีน', 'gprc_chn'],
      ['TWN', 'ไต้หวัน', 'gprc_twn'],
      ['THA', 'ไทย', 'gprc_tha'],
    ];
    for (const [code, labelTh, key] of countryDefs) {
      const idx = colIdx(key);
      if (idx >= 0) {
        const val = Number(last[idx]);
        if (Number.isFinite(val)) gprCountries.push({ code, labelTh, score: Number(val.toFixed(2)) });
      }
    }
  }

  const epuLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'epu_us_monthly.csv'));
  let epuDate = '—';
  let epuIndex: number | null = null;
  for (let i = epuLines.length - 1; i >= 1; i--) {
    const c = splitCsvLine(epuLines[i]);
    const yr = Number(c[0]);
    const mo = Number(c[1]);
    const val = Number(c[2]);
    if (Number.isInteger(yr) && yr > 1980 && Number.isInteger(mo) && mo >= 1 && mo <= 12 && Number.isFinite(val)) {
      epuDate = `${yr}-${String(mo).padStart(2, '0')}`;
      epuIndex = Number(val.toFixed(1));
      break;
    }
  }

  const epuFresh = computeDateFreshness('epu_us_monthly', 'EPU US Policy Uncertainty', epuDate, 24 * 45, 24 * 90);
  const epuStaleWarningTh =
    epuFresh.slaStatus === 'STALE'
      ? `ข้อมูลเก่า (${epuDate} · มากกว่า ${Math.round(epuFresh.ageHours / (24 * 365))} ปี) — ใช้อ้างอิงเชิงประวัติศาสตร์เท่านั้น`
      : undefined;

  const ofrLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'ofr_fsi.csv'));
  let ofrDate = '—';
  let ofrFsi: number | null = null;
  const ofrAxes: Array<{ axisTh: string; value: number }> = [];
  if (ofrLines.length > 1) {
    const last = splitCsvLine(ofrLines[ofrLines.length - 1]);
    ofrDate = last[0] || '—';
    const fsi = Number(last[1]);
    if (Number.isFinite(fsi)) ofrFsi = Number(fsi.toFixed(2));
    const names = ['สินเชื่อ (Credit)', 'มูลค่าหุ้น (Equity)', 'สินทรัพย์ปลอดภัย (Safe)', 'แหล่งทุน (Funding)', 'ความผันผวน (Vol)'];
    for (let k = 0; k < names.length; k++) {
      const v = Number(last[2 + k]);
      if (Number.isFinite(v)) ofrAxes.push({ axisTh: names[k], value: Number(v.toFixed(2)) });
    }
  }
  if (bootMacro && bootDateStr && (!ofrDate || ofrDate === '—' || bootDateStr > ofrDate) && typeof bootMacro.ofr_fsi === 'number') {
    ofrDate = bootDateStr;
    ofrFsi = Number(bootMacro.ofr_fsi.toFixed(2));
  }

  // 4. Deribit BTC Options Term Structure & Chain Max Pain
  const termLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'deribit_btc_term_structure.csv'));
  const termStructure: DeribitTermPoint[] = [];
  for (let i = 1; i < termLines.length; i++) {
    const c = splitCsvLine(termLines[i]);
    if (c.length < 3) continue;
    const iv = Number(c[1]);
    const dte = Number(c[2]);
    if (Number.isFinite(iv) && Number.isFinite(dte)) {
      termStructure.push({ expiryDt: c[0], dte, atmIvPct: Number(iv.toFixed(1)) });
    }
  }
  termStructure.sort((a, b) => a.dte - b.dte);

  const chainLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'deribit_btc_chain_snapshot.csv'));
  let underlyingUsd: number | null = null;
  let totalCallOi = 0;
  let totalPutOi = 0;
  const strikeCallOi = new Map<number, number>();
  const strikePutOi = new Map<number, number>();
  const putIvs: number[] = [];
  const callIvs: number[] = [];

  for (let i = 1; i < chainLines.length; i++) {
    const c = splitCsvLine(chainLines[i]);
    if (c.length < 10) continue;
    const strike = Number(c[1]);
    const kind = (c[2] || '').toLowerCase();
    const iv = Number(c[3]);
    const oi = Number(c[4]);
    const und = Number(c[6]);
    const mny = Number(c[9]);
    if (Number.isFinite(und) && und > 0 && underlyingUsd === null) underlyingUsd = Number(und.toFixed(0));
    if (!Number.isFinite(strike) || !Number.isFinite(oi)) continue;
    if (kind === 'c') {
      totalCallOi += oi;
      strikeCallOi.set(strike, (strikeCallOi.get(strike) || 0) + oi);
      if (mny >= 1.05 && mny <= 1.2 && iv > 1 && iv < 250) callIvs.push(iv);
    } else if (kind === 'p') {
      totalPutOi += oi;
      strikePutOi.set(strike, (strikePutOi.get(strike) || 0) + oi);
      if (mny >= 0.8 && mny <= 0.95 && iv > 1 && iv < 250) putIvs.push(iv);
    }
  }

  // Max Pain calculation across unique strikes
  const allStrikes = Array.from(new Set([...strikeCallOi.keys(), ...strikePutOi.keys()])).sort((a, b) => a - b);
  let maxPainUsd: number | null = null;
  let minPainVal = Infinity;
  for (const testPrice of allStrikes) {
    let pain = 0;
    for (const [k, oi] of strikeCallOi.entries()) {
      if (testPrice > k) pain += (testPrice - k) * oi;
    }
    for (const [k, oi] of strikePutOi.entries()) {
      if (testPrice < k) pain += (k - testPrice) * oi;
    }
    if (pain < minPainVal) {
      minPainVal = pain;
      maxPainUsd = testPrice;
    }
  }

  const topCallWallUsd =
    Array.from(strikeCallOi.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const topPutWallUsd =
    Array.from(strikePutOi.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const avg = (arr: number[]) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0);
  const skewDiff = avg(putIvs) - avg(callIvs);
  const skewLabelTh =
    skewDiff > 3
      ? `Put Skew (+${skewDiff.toFixed(1)}% · ตลาดจ่ายแพงซื้อประกันขาลง)`
      : skewDiff < -3
      ? `Call Skew (${skewDiff.toFixed(1)}% · แรงเก็งกำไรขาขึ้นเด่น)`
      : 'Skew สมดุล (ไม่เอียงสุดโต่ง)';
  const frontIvPct = termStructure[0]?.atmIvPct ?? null;
  const backIvPct = termStructure[termStructure.length - 1]?.atmIvPct ?? null;
  const termShapeTh =
    frontIvPct !== null && backIvPct !== null
      ? frontIvPct > backIvPct + 3
        ? 'Backwardation (IV ใกล้แพงกว่าไกล — ตลาดตื่นตระหนกระยะสั้น)'
        : 'Contango ปกติ (IV ระยะไกลสูงกว่าระยะใกล้)'
      : 'ไม่มีข้อมูลเส้นโค้ง IV';

  // 5. EIA Crude Oil Stocks
  const eiaLines = readCsvLines(path.resolve(rootDir, 'data', 'alt', 'eia_crude_stocks_w.csv'));
  let eiaDate = '—';
  let crudeStocksKbbl: number | null = null;
  let change4wKbbl: number | null = null;
  if (eiaLines.length > 5) {
    const last = splitCsvLine(eiaLines[eiaLines.length - 1]);
    const prev4 = splitCsvLine(eiaLines[eiaLines.length - 5]);
    eiaDate = last[0] || '—';
    const vNow = Number(last[1]);
    const vPrev = Number(prev4[1]);
    if (Number.isFinite(vNow)) crudeStocksKbbl = Math.round(vNow);
    if (Number.isFinite(vNow) && Number.isFinite(vPrev)) change4wKbbl = Math.round(vNow - vPrev);
  }
  const eiaVerdictTh =
    change4wKbbl === null
      ? 'ยังไม่มีข้อมูลสต็อกน้ำมัน EIA'
      : change4wKbbl < 0
      ? `สต็อกน้ำมันดิบลดลง ${change4wKbbl.toLocaleString()} พันบาร์เรลใน 4 สัปดาห์ (หนุนราคาน้ำมัน/แรงกดดันเงินเฟ้อ)`
      : `สต็อกน้ำมันดิบเพิ่มขึ้น +${change4wKbbl.toLocaleString()} พันบาร์เรลใน 4 สัปดาห์ (ช่วยคลายแรงกดดันราคาพลังงาน)`;

  // 6. CFTC COT Weekly Positioning — scan ALL rows to capture every single instrument (all 24)
  const cotLines = readCsvLines(path.resolve(rootDir, 'data', 'cot', 'cot_weekly.csv'));
  const cotLatestByInst = new Map<string, CotInstrumentRow>();
  let latestCotDate = '—';
  if (cotLines.length > 1) {
    for (let i = 1; i < cotLines.length; i++) {
      const c = splitCsvLine(cotLines[i]);
      if (c.length < 12) continue;
      const inst = c[2];
      const rDate = c[0];
      if (!inst || !rDate) continue;
      const prev = cotLatestByInst.get(inst);
      if (!prev || rDate >= prev.reportDate) {
        cotLatestByInst.set(inst, {
          instrument: inst,
          contract: c[3] || inst,
          reportDate: rDate,
          openInterest: Math.round(Number(c[4]) || 0),
          noncommNet: Math.round(Number(c[7]) || 0),
          noncommNetPctOi: Number((Number(c[8]) || 0).toFixed(1)),
          commNet: Math.round(Number(c[11]) || 0),
        });
        if (rDate > latestCotDate || latestCotDate === '—') latestCotDate = rDate;
      }
    }
  }
  const cotRows = Array.from(cotLatestByInst.values()).sort((a, b) => b.openInterest - a.openInterest);

  // 7. On-Chain BTC (CoinMetrics) + DeFiLlama + Crypto Fear & Greed
  const cmLines = readCsvLines(path.resolve(rootDir, 'data', 'crypto_onchain', 'coinmetrics_btc.csv.gz'));
  let btcDate = '—';
  let btcMvrv: number | null = null;
  let activeAddresses: number | null = null;
  let exchangeNetflowUsdM: number | null = null;
  if (cmLines.length > 1) {
    const last = splitCsvLine(cmLines[cmLines.length - 1]);
    activeAddresses = Number.isFinite(Number(last[0])) ? Math.round(Number(last[0])) : null;
    btcMvrv = Number.isFinite(Number(last[1])) ? Number(Number(last[1]).toFixed(2)) : null;
    const flowIn = Number(last[4]);
    const flowOut = Number(last[5]);
    if (Number.isFinite(flowIn) && Number.isFinite(flowOut)) {
      exchangeNetflowUsdM = Number(((flowIn - flowOut) / 1e6).toFixed(1));
    }
    btcDate = last[11] || '—';
  }
  const mvrvZoneTh =
    btcMvrv === null
      ? 'ไม่มีข้อมูล MVRV'
      : btcMvrv < 1.1
      ? 'โซนสะสมถูกจัด (Undervalued · ใกล้ต้นทุนตลาด)'
      : btcMvrv < 2.2
      ? 'โซนสมดุลกลางรอบ (Fair Cycle Zone)'
      : 'โซนร้อนจัด/ฟองสบู่ (Overheated · เสี่ยงขายทำกำไร)';

  const dlLines = readCsvLines(path.resolve(rootDir, 'data', 'crypto_onchain', 'defillama_macro.csv.gz'));
  let defiDate = '—';
  let defiTvlUsdB: number | null = null;
  let stablecoinTotalUsdB: number | null = null;
  let usdtUsdB: number | null = null;
  let usdcUsdB: number | null = null;
  if (dlLines.length > 1) {
    const last = splitCsvLine(dlLines[dlLines.length - 1]);
    defiDate = last[0] || '—';
    stablecoinTotalUsdB = Number.isFinite(Number(last[1])) ? Number((Number(last[1]) / 1e9).toFixed(1)) : null;
    usdtUsdB = Number.isFinite(Number(last[2])) ? Number((Number(last[2]) / 1e9).toFixed(1)) : null;
    usdcUsdB = Number.isFinite(Number(last[3])) ? Number((Number(last[3]) / 1e9).toFixed(1)) : null;
    defiTvlUsdB = Number.isFinite(Number(last[4])) ? Number((Number(last[4]) / 1e9).toFixed(1)) : null;
  }

  const fngLines = readCsvLines(path.resolve(rootDir, 'data', 'crypto_onchain', 'crypto_fear_greed.csv'));
  let fngDate = '—';
  let cryptoFearGreed: number | null = null;
  if (fngLines.length > 1) {
    const last = splitCsvLine(fngLines[fngLines.length - 1]);
    fngDate = last[0] || '—';
    cryptoFearGreed = Number.isFinite(Number(last[1])) ? Math.round(Number(last[1])) : null;
  }

  const btcFresh = computeDateFreshness('coinmetrics_btc', 'CoinMetrics BTC On-Chain', btcDate, 24 * 7, 24 * 45);
  const btcDataFresh = btcFresh.slaStatus !== 'STALE';
  const btcStaleWarningTh =
    btcFresh.slaStatus === 'STALE'
      ? `ข้อมูล On-Chain BTC ในชุดไฟล์นี้หยุดที่วันที่ ${btcDate} (เก่ากว่า SLA — งดนำ MVRV/Netflow มาบวกคะแนนสด)`
      : btcFresh.slaStatus === 'AGING'
      ? `ข้อมูล On-Chain BTC ล่าสุดวันที่ ${btcDate} (AGING)`
      : undefined;

  // Composite Smart-Money Score (0..100) — only score live/non-stale on-chain signals
  let score = 50;
  if (latestDix && latestDix.dixPct >= 43) score += 10;
  if (latestDix && latestDix.gexUsdM < -300) score -= 8;
  if (ofrFsi !== null && ofrFsi < 0) score += 8;
  if (ofrFsi !== null && ofrFsi > 1.5) score -= 14;
  if (gprGlobal !== null && gprGlobal > 140) score -= 6;
  if (btcDataFresh && btcMvrv !== null && btcMvrv < 1.6) score += 8;
  if (btcDataFresh && exchangeNetflowUsdM !== null && exchangeNetflowUsdM < 0) score += 6; // Outflow = accumulation
  if (congressBuyRatioPct >= 52) score += 4;
  const smartMoneyScore = Math.max(10, Math.min(95, Math.round(score)));

  const summaryTh =
    `คลังข้อมูลสถาบันรวมคะแนน Smart Money ${smartMoneyScore}/100: ` +
    `Dark Pool DIX ${latestDix?.dixPct ?? '—'}% · GEX ${latestDix ? `$${latestDix.gexUsdM}M` : '—'} · ` +
    `OFR Stress ${ofrFsi ?? '—'} · GPR โลก ${gprGlobal?.toFixed(0) ?? '—'} · ` +
    `BTC MVRV ${btcMvrv ?? '—'}${btcDataFresh ? '' : ' (เก่ากว่า SLA)'} (Stablecoin Dry Powder $${stablecoinTotalUsdB ?? '—'}B)`;

  const spotMismatchNoteTh =
    underlyingUsd !== null &&
    bootBtcPrice !== null &&
    Math.abs(underlyingUsd - bootBtcPrice) / Math.max(1, bootBtcPrice) > 0.08
      ? `Deribit Options Snapshot นี้อ้างอิง BTC $${underlyingUsd.toLocaleString()} (ต่างจาก Spot ปัจจุบัน $${bootBtcPrice.toLocaleString()}) จึงใช้อ่านโครงสร้าง IV Curve / Put-Call Skew เชิงเปรียบเทียบ`
      : undefined;

  const datasetFreshness: DataFreshnessItem[] = [
    computeDateFreshness('dix_gex', 'Dark Pool DIX / Dealer GEX', latestDix?.date, 72, 24 * 30),
    computeDateFreshness('ofr_fsi', 'OFR Financial Stress Index', ofrDate, 72, 24 * 30),
    computeDateFreshness('cot_weekly', `CFTC COT (${cotRows.length} สินทรัพย์)`, latestCotDate, 24 * 10, 24 * 45),
    computeDateFreshness('congress_ptr', `US Congress PTR (${Math.max(0, congLines.length - 1)} แถว)`, latestCongDate, 24 * 14, 24 * 45),
    btcFresh,
    computeDateFreshness('epu_us_monthly', 'US Policy Uncertainty (EPU)', epuDate, 24 * 45, 24 * 90),
  ];

  const payload: AlphaVaultPayload = {
    updatedUtc: new Date().toISOString(),
    smartMoneyScore,
    summaryTh,
    datasetFreshness,
    congress: {
      totalRows: Math.max(0, congLines.length - 1),
      latestDate: latestCongDate,
      buyRatioPct: congressBuyRatioPct,
      topBoughtTickers,
      topSoldTickers,
      recentTrades,
    },
    dixGex: {
      latestDate: latestDix?.date || '—',
      dixPct: latestDix?.dixPct ?? null,
      gexUsdM: latestDix?.gexUsdM ?? null,
      spxPrice: latestSpxPrice,
      spyRefPrice: bootSpyPrice,
      gammaRegimeTh,
      sourceNoteTh: dixSourceNoteTh,
      series: dixSeries,
    },
    macroStress: {
      gprDate,
      gprGlobal: gprGlobal !== null ? Number(gprGlobal.toFixed(1)) : null,
      gprThreats: gprThreats !== null ? Number(gprThreats.toFixed(1)) : null,
      gprActs: gprActs !== null ? Number(gprActs.toFixed(1)) : null,
      gprCountries,
      epuDate,
      epuIndex,
      epuStaleWarningTh,
      ofrDate,
      ofrFsi,
      ofrAxes,
    },
    deribitOptions: {
      underlyingUsd,
      liveSpotUsd: bootBtcPrice,
      spotMismatchNoteTh,
      scannedContracts: Math.max(0, chainLines.length - 1),
      maxPainUsd,
      putCallOiRatio: totalCallOi > 0 ? Number((totalPutOi / totalCallOi).toFixed(2)) : null,
      frontIvPct,
      backIvPct,
      termShapeTh,
      skewLabelTh,
      topCallWallUsd,
      topPutWallUsd,
      termStructure,
    },
    eiaEnergy: {
      latestDate: eiaDate,
      crudeStocksKbbl,
      change4wKbbl,
      verdictTh: eiaVerdictTh,
    },
    cotPositioning: {
      latestDate: latestCotDate,
      totalInstruments: cotRows.length,
      rows: cotRows,
    },
    onChainCrypto: {
      btcDate,
      btcDataFresh,
      btcStaleWarningTh,
      btcMvrv,
      mvrvZoneTh,
      activeAddresses,
      exchangeNetflowUsdM,
      defiDate,
      defiTvlUsdB,
      stablecoinTotalUsdB,
      usdtUsdB,
      usdcUsdB,
      fngDate,
      cryptoFearGreed,
    },
  };

  cachedVault = { ts: Date.now(), data: payload, allCongressTrades: allCongressRows };
  return applyQuery(payload, allCongressRows);
}

export function toAlphaVaultSummary(vault: AlphaVaultPayload): AlphaVaultSummaryInput {
  return {
    smartMoneyScore: vault.smartMoneyScore,
    dixPct: vault.dixGex.dixPct,
    gexUsdM: vault.dixGex.gexUsdM,
    gprIndex: vault.macroStress.gprGlobal,
    ofrFsi: vault.macroStress.ofrFsi,
    btcMvrv: vault.onChainCrypto.btcMvrv,
    btcDataFresh: vault.onChainCrypto.btcDataFresh,
    optionsSkewLabel: vault.deribitOptions.skewLabelTh,
    congressBuyRatioPct: vault.congress.buyRatioPct,
  };
}

// Strict hardcoded allowlist of verified public financial, crypto & rumor-watch RSS feeds (Zero SSRF risk)
const ALLOWLISTED_RSS_FEEDS: Array<{ url: string; source: string; tier: number; credibility: number }> = [
  {
    url: 'https://www.theblock.co/rss.xml',
    source: 'The Block',
    tier: 2,
    credibility: 88,
  },
  {
    url: 'https://decrypt.co/feed',
    source: 'Decrypt',
    tier: 2,
    credibility: 84,
  },
  {
    url: 'https://cointelegraph.com/rss',
    source: 'Cointelegraph',
    tier: 2,
    credibility: 82,
  },
  {
    url: 'https://news.google.com/rss/search?q=bitcoin+OR+crypto+OR+quantum+OR+hack+OR+rumor+when:7d&hl=en-US&gl=US&ceid=US:en',
    source: 'Google News Crypto',
    tier: 2,
    credibility: 83,
  },
  {
    url: 'https://news.google.com/rss/search?q=(bitcoin+OR+crypto+OR+fed)+AND+(rumor+OR+denies+OR+debunk+OR+hoax+OR+fud+OR+quantum+OR+hack)+when:14d&hl=en-US&gl=US&ceid=US:en',
    source: 'Google News Rumor Watch',
    tier: 2,
    credibility: 82,
  },
  {
    url: 'https://news.google.com/rss/search?q=Federal+Reserve+OR+CPI+OR+gold+OR+tariff+stock+market+when:7d&hl=en-US&gl=US&ceid=US:en',
    source: 'Google News Macro',
    tier: 2,
    credibility: 85,
  },
  {
    url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    source: 'CNBC Markets',
    tier: 2,
    credibility: 85,
  },
  {
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    source: 'MarketWatch',
    tier: 2,
    credibility: 86,
  },
];

function stripXmlTags(s: string): string {
  const withoutTags = s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withoutTags);
}

export async function pollAllowlistedLiveNews(): Promise<{ items: RawNewsInput[]; liveFeedsCount: number }> {
  const results: RawNewsInput[] = [];
  let liveFeedsCount = 0;

  await Promise.all(
    ALLOWLISTED_RSS_FEEDS.map(async (feed) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      try {
        const resp = await fetch(feed.url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'ALINA-Market-Lab/2.1 (Research Reader)' },
        });
        if (!resp.ok) return;
        const xml = (await resp.text()).slice(0, 260_000);
        const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
        let added = 0;
        for (const block of itemMatches) {
          if (added >= 10) break;
          const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
          const linkM = block.match(/<link>([\s\S]*?)<\/link>/i);
          const pubM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
          const rawTitle = titleM ? stripXmlTags(titleM[1]) : '';
          const { cleanTitle, publisher } = extractGoogleNewsPublisher(rawTitle, feed.source);
          if (!isMarketRelevantNews(cleanTitle)) continue;

          const link = linkM ? stripXmlTags(linkM[1]) : undefined;
          const pubRaw = pubM ? stripXmlTags(pubM[1]) : '';
          const parsedMs = pubRaw ? Date.parse(pubRaw) : NaN;
          results.push({
            title: cleanTitle,
            source: publisher,
            tier: feed.tier,
            credibilityScore: feed.credibility,
            publishedIso: Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : new Date().toISOString(),
            link: link && /^https:\/\//i.test(link) ? link : undefined,
          });
          added += 1;
        }
        if (added > 0) liveFeedsCount += 1;
      } catch {
        // Silent graceful fallback to local real news if offline/blocked
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return { items: results, liveFeedsCount };
}

export function gatherLocalNewsAndEvents(rootDir: string): {
  rawItems: RawNewsInput[];
  upcoming48h: UpcomingEventItem[];
  stablecoinPegs: StablecoinPegStatus[];
  freshness: DataFreshnessItem[];
} {
  const apiDir = path.resolve(rootDir, 'api', 'v1');
  const rawItems: RawNewsInput[] = [];
  const upcoming48h: UpcomingEventItem[] = [];
  const stablecoinPegs: StablecoinPegStatus[] = [];
  const freshness: DataFreshnessItem[] = [];
  const nowMs = Date.now();

  const readJson = (rel: string): Record<string, any> | null => {
    const p = path.resolve(apiDir, rel);
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  };

  const trackFreshness = (source: string, labelTh: string, tsStr?: string) => {
    const ms = tsStr ? Date.parse(tsStr) : NaN;
    const validMs = Number.isFinite(ms) ? ms : nowMs - 48 * 3600_000;
    const ageHours = Number(Math.max(0, (nowMs - validMs) / 3600_000).toFixed(1));
    freshness.push({
      source,
      labelTh,
      updatedUtc: new Date(validMs).toISOString(),
      ageHours,
      slaStatus: ageHours <= 24 ? 'FRESH' : ageHours <= 96 ? 'AGING' : 'STALE',
    });
  };

  const boot = readJson('home_bootstrap.json');
  trackFreshness('home_bootstrap', 'ราคาตลาด & สภาวะหลัก (Bootstrap)', boot?.updated_utc || boot?.generated_utc);

  const hub = readJson('investment_hub.json');
  trackFreshness('investment_hub', 'พื้นฐานหุ้น & ข่าว 4 ระดับ', hub?.updated_utc || hub?.generated_utc);
  if (Array.isArray(hub?.news_4tier)) {
    for (const n of hub.news_4tier.slice(0, 35)) {
      if (!n?.title) continue;
      const cleanTitle = decodeHtmlEntities(String(n.title));
      if (!isMarketRelevantNews(cleanTitle)) continue;
      rawItems.push({
        title: cleanTitle,
        source: decodeHtmlEntities(String(n.source || 'News Feed')),
        tier: Number(n.tier) || 2,
        credibilityScore: Number(n.credibility_score) || 80,
        publishedIso: n.published ? String(n.published) : undefined,
        link: typeof n.link === 'string' && /^https?:\/\//i.test(n.link) ? n.link : undefined,
      });
    }
  }

  const attr = readJson('attribution.json');
  trackFreshness('attribution', 'สาเหตุราคาขยับ & ปฏิทิน 48 ชม.', attr?.updated_utc || attr?.generated_utc);
  if (Array.isArray(attr?.recent_high_impact_events)) {
    for (const ev of attr.recent_high_impact_events.slice(0, 12)) {
      const title = String(ev?.title || ev?.event || ev?.name || '');
      if (!title) continue;
      rawItems.push({
        title,
        source: String(ev?.source || 'Macro Calendar'),
        tier: 1,
        credibilityScore: 95,
        publishedIso: ev?.date || ev?.ts || attr?.updated_utc,
        categoryHint: 'STRUCTURAL_MACRO',
      });
    }
  }
  if (Array.isArray(attr?.upcoming_high_impact_48h)) {
    for (const up of attr.upcoming_high_impact_48h.slice(0, 8)) {
      const title = String(up?.title || up?.event || up?.name || '');
      if (!title) continue;
      upcoming48h.push({
        title,
        timeUtc: up?.time_utc || up?.date || undefined,
        impact: String(up?.impact || 'HIGH').toUpperCase() === 'MEDIUM' ? 'MEDIUM' : 'HIGH',
        assets: Array.isArray(up?.assets) ? up.assets : ['SPY', 'BTC', 'GOLD'],
        preEventGuidanceTh:
          'ลด Leverage และเลี่ยงตั้ง Stop แคบเกินไปในช่วง 2 ชม. ก่อน-หลังประกาศตัวเลข เพื่อกันแรงสะบัดสองทาง',
      });
    }
  }
  if (Array.isArray(attr?.stablecoin_depeg_alerts) && attr.stablecoin_depeg_alerts.length > 0) {
    for (const st of attr.stablecoin_depeg_alerts) {
      const px = Number(st?.price ?? 1);
      const bps = Math.round(Math.abs(px - 1) * 10000);
      stablecoinPegs.push({
        symbol: String(st?.symbol || 'USDT'),
        priceUsd: Number(px.toFixed(4)),
        deviationBps: bps,
        status: bps >= 50 ? 'DEPEG_ALERT' : bps >= 20 ? 'WATCH' : 'PEGGED',
      });
    }
  }

  const cat = readJson('catalysts.json');
  trackFreshness('catalysts', 'ตัวเร่งตลาด & บัญชีคำกล่าวอ้าง', cat?.generated_utc || cat?.updated_utc);
  if (Array.isArray(cat?.recent_claims)) {
    for (const cl of cat.recent_claims.slice(0, 10)) {
      const title = String(cl?.claim || cl?.headline || cl?.title || '');
      if (!title) continue;
      rawItems.push({
        title,
        source: String(cl?.source || 'Catalyst Ledger'),
        tier: 2,
        credibilityScore: 78,
        publishedIso: cl?.ts || cl?.date || cat?.generated_utc,
      });
    }
  }

  // Unify macro_calendar from home_bootstrap.json (preserves previous / consensus forecast / country / blackout_min)
  if (Array.isArray(boot?.macro_calendar)) {
    const seen = new Set(upcoming48h.map((u) => u.title.toLowerCase()));
    for (const ev of boot.macro_calendar.slice(0, 8)) {
      const title = String(ev?.event || ev?.title || '').trim();
      if (!title || seen.has(title.toLowerCase())) continue;
      seen.add(title.toLowerCase());
      upcoming48h.push({
        title,
        timeUtc: ev?.time_utc || ev?.date || undefined,
        impact: String(ev?.impact || 'HIGH').toUpperCase() === 'MEDIUM' ? 'MEDIUM' : 'HIGH',
        assets: ev?.country === 'US' ? ['SPY', 'QQQ', 'BTC', 'GOLD'] : ['SPY', 'GOLD', 'USDTHB'],
        previous: ev?.previous ? String(ev.previous) : undefined,
        forecast: ev?.consensus ? String(ev.consensus) : ev?.forecast ? String(ev.forecast) : undefined,
        country: ev?.country ? String(ev.country) : undefined,
        blackoutMin: Number.isFinite(Number(ev?.blackout_min)) ? Number(ev.blackout_min) : undefined,
        preEventGuidanceTh:
          ev?.note
            ? String(ev.note)
            : 'ลด Leverage และงดเปิดไม้ใหม่ช่วง Blackout ก่อน-หลังประกาศตัวเลข เพื่อกันแรงสะบัดสองทาง',
      });
    }
  }

  // Drop expired events older than 18 hours so calendar never shows stale Dec-10 events,
  // and synthesize rolling upcoming high-impact US macro schedule windows when static cache is stale.
  const freshUpcoming = upcoming48h.filter((ev) => {
    if (!ev.timeUtc) return false;
    const ms = Date.parse(ev.timeUtc);
    return Number.isFinite(ms) && ms >= nowMs - 18 * 3600_000;
  });

  if (freshUpcoming.length < 3) {
    const nowDate = new Date(nowMs);
    const nextWeekday = (targetDow: number, hourUtc: number, minuteUtc: number): string => {
      const d = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate(), hourUtc, minuteUtc, 0));
      let delta = (targetDow - d.getUTCDay() + 7) % 7;
      if (delta === 0 && d.getTime() <= nowMs) delta = 7;
      d.setUTCDate(d.getUTCDate() + delta);
      return d.toISOString();
    };
    const nextMonthDay = (dayOfMonth: number, hourUtc: number, minuteUtc: number): string => {
      let y = nowDate.getUTCFullYear();
      let m = nowDate.getUTCMonth();
      let d = new Date(Date.UTC(y, m, dayOfMonth, hourUtc, minuteUtc, 0));
      if (d.getTime() <= nowMs) {
        m += 1;
        if (m > 11) {
          m = 0;
          y += 1;
        }
        d = new Date(Date.UTC(y, m, dayOfMonth, hourUtc, minuteUtc, 0));
      }
      // Shift Sat/Sun to Monday
      if (d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 2);
      if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString();
    };

    const rollingDefaults: UpcomingEventItem[] = [
      {
        title: 'US Initial Jobless Claims (รายสัปดาห์)',
        timeUtc: nextWeekday(4, 13, 30),
        impact: 'MEDIUM',
        assets: ['SPY', 'QQQ', 'GOLD', 'BTC'],
        country: 'US',
        blackoutMin: 30,
        preEventGuidanceTh: 'ตัวเลขว่างงานรายสัปดาห์มักเขย่า Yield พันธบัตรและทองคำใน 15–30 นาทีแรก ควรลดขนาดไม้ก่อนประกาศ',
      },
      {
        title: 'US ISM Manufacturing PMI (ต้นเดือน)',
        timeUtc: nextMonthDay(2, 15, 0),
        impact: 'HIGH',
        assets: ['SPY', 'QQQ', 'GOLD', 'USDTHB'],
        country: 'US',
        blackoutMin: 45,
        preEventGuidanceTh: 'ตัวเลขภาคผลิตชี้วัดความเสี่ยงเศรษฐกิจชะลอตัว ระวังแรงเหวี่ยงหุ้นสหรัฐฯ และค่าเงินดอลลาร์',
      },
      {
        title: 'US Non-Farm Payrolls & Unemployment Rate (NFP)',
        timeUtc: nextMonthDay(5, 13, 30),
        impact: 'HIGH',
        assets: ['SPY', 'QQQ', 'BTC', 'GOLD', 'USDTHB'],
        country: 'US',
        blackoutMin: 60,
        preEventGuidanceTh: 'ข่าวแรงที่สุดของเดือน งดเปิดไม้ Leverage และขยายระยะ Stop ก่อนประกาศอย่างน้อย 60 นาที',
      },
      {
        title: 'US Consumer Price Index (CPI เงินเฟ้อ)',
        timeUtc: nextMonthDay(13, 13, 30),
        impact: 'HIGH',
        assets: ['BTC', 'SPY', 'QQQ', 'GOLD'],
        country: 'US',
        blackoutMin: 60,
        preEventGuidanceTh: 'ตัวเลขเงินเฟ้อกำหนดทิศทางดอกเบี้ย Fed โดยตรง หลีกเลี่ยงการไล่ราคาในแท่งแรกหลังประกาศ',
      },
    ];
    const seenFresh = new Set(freshUpcoming.map((x) => x.title.toLowerCase()));
    for (const item of rollingDefaults) {
      if (!seenFresh.has(item.title.toLowerCase())) {
        freshUpcoming.push(item);
      }
    }
    freshUpcoming.sort((a, b) => Date.parse(a.timeUtc || '') - Date.parse(b.timeUtc || ''));
  }

  upcoming48h.length = 0;
  upcoming48h.push(...freshUpcoming.slice(0, 8));

  // Enrich Stablecoin status from real derivatives_macro.json supply/flow metrics when no depeg alert is active
  if (stablecoinPegs.length === 0) {
    const deriv = readJson('derivatives_macro.json');
    const sc = deriv?.stablecoins;
    if (sc && Number.isFinite(Number(sc.total_mcap_usd_b))) {
      const chg7 = Number(sc.chg_7d_pct ?? 0);
      const flowNote = `รวม $${Number(sc.total_mcap_usd_b).toFixed(1)}B (${chg7 >= 0 ? '+' : ''}${chg7.toFixed(2)}% 7D · ${sc.flow_signal || 'FLAT'})`;
      stablecoinPegs.push(
        {
          symbol: 'USDT',
          priceUsd: 1.0,
          deviationBps: 0,
          status: 'PEGGED',
          sourceNote: `ครองตลาด ${Number(sc.usdt_dominance_pct ?? 62).toFixed(1)}% · ${flowNote}`,
        },
        {
          symbol: 'USDC',
          priceUsd: 1.0,
          deviationBps: 0,
          status: 'PEGGED',
          sourceNote: 'ไม่พบสัญญาณ Depeg ใน attribution.json',
        },
        {
          symbol: 'DAI',
          priceUsd: 1.0,
          deviationBps: 0,
          status: 'PEGGED',
          sourceNote: 'ไม่พบสัญญาณ Depeg ใน attribution.json',
        }
      );
    }
  }

  // Ensure baseline recurring macro calendar items if none in static snapshot
  if (upcoming48h.length === 0) {
    upcoming48h.push(
      {
        title: 'ติดตามตัวเลขเงินเฟ้อสหรัฐฯ (US CPI / PCE) & ท่าทีดอกเบี้ย Fed',
        impact: 'HIGH',
        assets: ['SPY', 'QQQ', 'TLT', 'BTC', 'GOLD'],
        preEventGuidanceTh: 'ลดขนาดไม้เทรดสั้นก่อนประกาศ 2 ชม. และรอแท่งเทียน 15–30 นาทีแรกนิ่งก่อนตัดสินใจ',
      },
      {
        title: 'รายงานสต็อกน้ำมันดิบสหรัฐฯ รายสัปดาห์ (EIA Weekly Petroleum)',
        impact: 'MEDIUM',
        assets: ['OIL', 'GOLD', 'USDTHB'],
        preEventGuidanceTh: 'จับตาผลต่อเงินเฟ้อและหุ้นพลังงานหากสต็อกลดแรงกว่าคาด',
      },
      {
        title: 'กระแสเงินเข้า-ออก Spot Bitcoin/Ethereum ETF สิ้นวันตลาดสหรัฐฯ',
        impact: 'HIGH',
        assets: ['BTC', 'ETH', 'IBIT'],
        preEventGuidanceTh: 'ใช้ยืนยันว่าแรงซื้อในวันมาจากเงินสถาบันจริงหรือเป็นแค่แรงเก็งกำไรระยะสั้น',
      }
    );
  }

  return { rawItems, upcoming48h, stablecoinPegs, freshness };
}
