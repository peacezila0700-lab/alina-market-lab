/**
 * Pure parsers & quantitative evaluators for verified Zero-Key Free Market Feeds:
 * - FRED CSV (DFII10, DGS10, DTWEXBGS, CPIAUCNS)
 * - Binance PAXGUSDT 1H Klines + aggTrades (Gold intraday structure, orderflow & Basis vs GC=F)
 * - Kraken XAUTUSD Daily OHLC cross-exchange gold check
 * - Frankfurter / ECB official FX reference rates (EURUSD, GBPUSD, USDJPY, USDTHB)
 * - Economic Calendar High-Impact Red-Folder Blackout Gate
 * - Yahoo Finance per-symbol RSS & SEC EDGAR recent 8-K/10-Q/10-K filings
 */

export interface FredSeriesPoint {
  date: string;
  value: number;
}

export interface FredSeriesSummary {
  id: string;
  latestDate: string;
  latestValue: number;
  prevValue: number | null;
  delta1: number | null;
  delta5: number | null;
  yoyPct: number | null;
}

export interface FredMacroGate {
  dfii10: FredSeriesSummary | null;
  dgs10: FredSeriesSummary | null;
  dgs2?: FredSeriesSummary | null;
  yieldCurve2s10s?: number | null;
  hySpread?: FredSeriesSummary | null;
  dtwexbgs: FredSeriesSummary | null;
  cpiaucns: FredSeriesSummary | null;
  goldMacroBias: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL';
  creditStressLabelTh?: string;
  summaryTh: string;
}

export interface BinanceKlineRow {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BinanceAggTradeRow {
  price: number;
  qty: number;
  isBuyerMaker: boolean;
  time: number;
}

export interface PaxgGoldIntradayTelemetry {
  paxgPrice: number;
  gcFuturesPrice: number | null;
  basisUsd: number | null;
  basisPct: number | null;
  basisWarningTh: string | null;
  high24h: number;
  low24h: number;
  high72h: number;
  low72h: number;
  atr1hUsd: number;
  intradayTrend: 'UP_1H' | 'DOWN_1H' | 'RANGE_1H';
  intradayTrendTh: string;
  takerBuyPct: number;
  buyVolUsd: number;
  sellVolUsd: number;
  netDeltaUsd: number;
  flowLabelTh: string;
  xautKrakenPrice?: number | null;
  xautDiffPct?: number | null;
}

export interface FrankfurterFxRates {
  date: string;
  EURUSD: number | null;
  GBPUSD: number | null;
  USDJPY: number | null;
  USDTHB: number | null;
}

export interface EconomicCalendarEvent {
  title: string;
  country: string;
  dateIso: string;
  impact: 'High' | 'Medium' | 'Low' | string;
  forecast?: string;
  previous?: string;
  minutesUntil: number;
}

export interface EconomicBlackoutResult {
  blackoutActive: boolean;
  blackoutReasonTh: string;
  activeEvent: EconomicCalendarEvent | null;
  upcomingHighImpact: EconomicCalendarEvent[];
}

export interface RssHeadlineItem {
  title: string;
  link: string;
  pubDate: string;
  source: string;
}

export interface SecFilingPulse {
  symbol: string;
  form: string;
  filingDate: string;
  description: string;
}

export interface CryptoDerivativesItem {
  symbol: 'BTCUSDT' | 'ETHUSDT';
  fundingRatePct: number;
  annualizedFundingPct: number;
  openInterestContracts: number | null;
  longShortRatio: number | null;
  squeezeBias: 'CROWDED_LONG' | 'CROWDED_SHORT' | 'BALANCED';
  source: string;
}

export interface CryptoDerivativesPulse {
  updatedUtc: string;
  items: CryptoDerivativesItem[];
  summaryTh: string;
}

export interface CftcCotMarketItem {
  marketKey: 'GOLD' | 'SILVER' | 'EUR' | 'JPY' | 'SP500' | 'BTC';
  labelTh: string;
  reportDate: string;
  nonCommLong: number;
  nonCommShort: number;
  netPosition: number;
  openInterest: number;
  netPctOfOi: number;
  bias: 'NET_LONG' | 'NET_SHORT' | 'NEUTRAL';
}

export interface CftcCotPulse {
  updatedUtc: string;
  reportDate: string;
  markets: CftcCotMarketItem[];
  summaryTh: string;
}

export interface ZeroKeyIntelPack {
  updatedUtc: string;
  sourcesOk: string[];
  fred: FredMacroGate;
  paxgGold: PaxgGoldIntradayTelemetry | null;
  fxReference: FrankfurterFxRates | null;
  calendar: EconomicBlackoutResult;
  headlines: RssHeadlineItem[];
  secFilings: SecFilingPulse[];
  cryptoDerivatives?: CryptoDerivativesPulse | null;
  cftcCot?: CftcCotPulse | null;
}

function roundNum(val: number, digits = 2): number {
  if (!Number.isFinite(val)) return 0;
  const p = Math.pow(10, digits);
  return Math.round(val * p) / p;
}

export function parseFredCsv(id: string, csvText: string): FredSeriesSummary | null {
  if (!csvText || !csvText.includes(',')) return null;
  const lines = csvText.trim().split(/\r?\n/);
  const points: FredSeriesPoint[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const [dateRaw, valRaw] = line.split(',');
    if (!dateRaw || !valRaw || valRaw === '.') continue;
    const num = Number(valRaw);
    if (Number.isFinite(num)) {
      points.push({ date: dateRaw.trim(), value: num });
    }
  }
  if (points.length === 0) return null;

  const latest = points[points.length - 1];
  const prev = points.length >= 2 ? points[points.length - 2] : null;
  const ago5 = points.length >= 6 ? points[points.length - 6] : null;
  const ago12 = points.length >= 13 ? points[points.length - 13] : null;

  const delta1 = prev ? roundNum(latest.value - prev.value, 3) : null;
  const delta5 = ago5 ? roundNum(latest.value - ago5.value, 3) : null;
  const yoyPct =
    id === 'CPIAUCNS' && ago12 && ago12.value > 0
      ? roundNum(((latest.value - ago12.value) / ago12.value) * 100, 2)
      : null;

  return {
    id,
    latestDate: latest.date,
    latestValue: roundNum(latest.value, 3),
    prevValue: prev ? roundNum(prev.value, 3) : null,
    delta1,
    delta5,
    yoyPct,
  };
}

export function evaluateFredMacroGate(input: {
  dfii10: FredSeriesSummary | null;
  dgs10: FredSeriesSummary | null;
  dgs2?: FredSeriesSummary | null;
  hySpread?: FredSeriesSummary | null;
  dtwexbgs: FredSeriesSummary | null;
  cpiaucns: FredSeriesSummary | null;
}): FredMacroGate {
  const { dfii10, dgs10, dgs2 = null, hySpread = null, dtwexbgs, cpiaucns } = input;
  let score = 0;
  const notes: string[] = [];

  if (dfii10) {
    notes.push(
      `Real Yield 10Y (DFII10) = ${dfii10.latestValue.toFixed(2)}%${
        dfii10.delta5 != null ? ` (${dfii10.delta5 >= 0 ? '+' : ''}${dfii10.delta5.toFixed(2)} ใน 5 วัน)` : ''
      }`,
    );
    if (dfii10.delta5 != null) {
      if (dfii10.delta5 <= -0.06) score += 1;
      else if (dfii10.delta5 >= 0.06) score -= 1;
    }
  }
  if (dgs10) {
    notes.push(`US10Y (DGS10) = ${dgs10.latestValue.toFixed(2)}%`);
  }
  const yieldCurve2s10s =
    dgs10 && dgs2 ? roundNum(dgs10.latestValue - dgs2.latestValue, 2) : null;
  if (yieldCurve2s10s != null) {
    notes.push(`Yield Curve 2s10s = ${yieldCurve2s10s >= 0 ? '+' : ''}${yieldCurve2s10s.toFixed(2)}%`);
  }
  let creditStressLabelTh = 'สินเชื่อปกติ';
  if (hySpread) {
    notes.push(`HY Credit OAS = ${hySpread.latestValue.toFixed(2)}%`);
    if (hySpread.latestValue >= 5.0) {
      creditStressLabelTh = `ตึงตัวสูง (HY ${hySpread.latestValue.toFixed(2)}%) — ระวัง Risk-Off`;
    } else if (hySpread.latestValue >= 4.0) {
      creditStressLabelTh = `เริ่มตึงตัว (HY ${hySpread.latestValue.toFixed(2)}%)`;
    } else {
      creditStressLabelTh = `ผ่อนคลาย (HY ${hySpread.latestValue.toFixed(2)}%)`;
    }
  }
  if (dtwexbgs) {
    notes.push(
      `Broad USD (DTWEXBGS) = ${dtwexbgs.latestValue.toFixed(2)}${
        dtwexbgs.delta5 != null ? ` (${dtwexbgs.delta5 >= 0 ? '+' : ''}${dtwexbgs.delta5.toFixed(2)})` : ''
      }`,
    );
    if (dtwexbgs.delta5 != null) {
      if (dtwexbgs.delta5 <= -0.4) score += 1;
      else if (dtwexbgs.delta5 >= 0.4) score -= 1;
    }
  }
  if (cpiaucns && cpiaucns.yoyPct != null) {
    notes.push(`US CPI YoY = ${cpiaucns.yoyPct.toFixed(2)}%`);
  }

  const goldMacroBias: FredMacroGate['goldMacroBias'] =
    score >= 1 ? 'TAILWIND' : score <= -1 ? 'HEADWIND' : 'NEUTRAL';

  const biasTh =
    goldMacroBias === 'TAILWIND'
      ? 'มหภาคหนุนทอง/ฝั่งสวนดอลลาร์ (Real Yield/USD อ่อนตัว)'
      : goldMacroBias === 'HEADWIND'
        ? 'มหภาคกดดันทอง/หนุนดอลลาร์แข็ง (Real Yield/USD เร่งตัว)'
        : 'มหภาค FRED อยู่ในโซนสมดุล';

  return {
    dfii10,
    dgs10,
    dgs2,
    yieldCurve2s10s,
    hySpread,
    dtwexbgs,
    cpiaucns,
    goldMacroBias,
    creditStressLabelTh,
    summaryTh: notes.length > 0 ? `${biasTh} · ${notes.join(' | ')}` : 'รอข้อมูล FRED CSV',
  };
}

export function parseBinanceKlines(raw: unknown): BinanceKlineRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: BinanceKlineRow[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 6) continue;
    const openTime = Number(item[0]);
    const open = Number(item[1]);
    const high = Number(item[2]);
    const low = Number(item[3]);
    const close = Number(item[4]);
    const volume = Number(item[5]);
    if (
      Number.isFinite(openTime) &&
      Number.isFinite(open) &&
      Number.isFinite(high) &&
      Number.isFinite(low) &&
      Number.isFinite(close) &&
      close > 0
    ) {
      rows.push({ openTime, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
    }
  }
  return rows;
}

export function parseBinanceAggTrades(raw: unknown): BinanceAggTradeRow[] {
  if (!Array.isArray(raw)) return [];
  const out: BinanceAggTradeRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const price = Number(rec.p);
    const qty = Number(rec.q);
    const isBuyerMaker = Boolean(rec.m);
    const time = Number(rec.T || 0);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(qty) && qty > 0) {
      out.push({ price, qty, isBuyerMaker, time });
    }
  }
  return out;
}

export function parseKrakenXautLastClose(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  const result = (raw as { result?: Record<string, unknown> }).result;
  if (!result || typeof result !== 'object') return null;
  for (const [k, v] of Object.entries(result)) {
    if (k === 'last' || !Array.isArray(v) || v.length === 0) continue;
    const lastRow = v[v.length - 1];
    if (Array.isArray(lastRow) && lastRow.length >= 5) {
      const close = Number(lastRow[4]);
      if (Number.isFinite(close) && close > 0) return roundNum(close, 2);
    }
  }
  return null;
}

export function computePaxgGoldIntradayTelemetry(
  klines1h: BinanceKlineRow[],
  aggTrades: BinanceAggTradeRow[],
  gcFuturesPrice: number | null,
  xautKrakenPrice: number | null = null,
): PaxgGoldIntradayTelemetry | null {
  if (klines1h.length < 6) return null;

  const latest = klines1h[klines1h.length - 1];
  const paxgPrice = roundNum(latest.close, 2);
  const last24 = klines1h.slice(-24);
  const last72 = klines1h.slice(-72);
  const high24h = roundNum(Math.max(...last24.map((b) => b.high)), 2);
  const low24h = roundNum(Math.min(...last24.map((b) => b.low)), 2);
  const high72h = roundNum(Math.max(...last72.map((b) => b.high)), 2);
  const low72h = roundNum(Math.min(...last72.map((b) => b.low)), 2);

  // 14-bar 1H ATR (True Range average)
  const atrWindow = klines1h.slice(-15);
  const trs: number[] = [];
  for (let i = 1; i < atrWindow.length; i += 1) {
    const cur = atrWindow[i];
    const prev = atrWindow[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close),
    );
    if (Number.isFinite(tr) && tr >= 0) trs.push(tr);
  }
  const atr1hUsd = trs.length > 0 ? roundNum(trs.reduce((a, b) => a + b, 0) / trs.length, 2) : 0;

  // Intraday 1H structure (compare first half vs second half of last 24h)
  const midIdx = Math.floor(last24.length / 2);
  const firstHalf = last24.slice(0, midIdx);
  const secondHalf = last24.slice(midIdx);
  const h1 = Math.max(...firstHalf.map((b) => b.high));
  const l1 = Math.min(...firstHalf.map((b) => b.low));
  const h2 = Math.max(...secondHalf.map((b) => b.high));
  const l2 = Math.min(...secondHalf.map((b) => b.low));

  let intradayTrend: PaxgGoldIntradayTelemetry['intradayTrend'] = 'RANGE_1H';
  let intradayTrendTh = '1H แกว่งสะสมในกรอบ (Range)';
  if (h2 > h1 && l2 > l1) {
    intradayTrend = 'UP_1H';
    intradayTrendTh = '1H โครงสร้างยกฐานสูงขึ้น (HH / HL)';
  } else if (h2 < h1 && l2 < l1) {
    intradayTrend = 'DOWN_1H';
    intradayTrendTh = '1H โครงสร้างทำยอดต่ำลง (LH / LL)';
  }

  // Orderflow from aggTrades: isBuyerMaker=false means Taker BUY (aggressive buyer hitting ask)
  let buyVolUsd = 0;
  let sellVolUsd = 0;
  for (const t of aggTrades) {
    const notional = t.price * t.qty;
    if (t.isBuyerMaker) sellVolUsd += notional;
    else buyVolUsd += notional;
  }
  const totalVol = buyVolUsd + sellVolUsd;
  const takerBuyPct = totalVol > 0 ? roundNum((buyVolUsd / totalVol) * 100, 1) : 50;
  const netDeltaUsd = roundNum(buyVolUsd - sellVolUsd, 0);

  let flowLabelTh = 'แรงซื้อ-ขายสมดุล';
  if (takerBuyPct >= 58) flowLabelTh = `แรงซื้อเคาะขวาเด่น (${takerBuyPct}%)`;
  else if (takerBuyPct <= 42) flowLabelTh = `แรงขายกดซ้ายเด่น (ซื้อ ${takerBuyPct}%)`;

  // Measure Basis vs GC=F explicitly (research discipline: never silently assume PAXG == XAUUSD)
  let basisUsd: number | null = null;
  let basisPct: number | null = null;
  let basisWarningTh: string | null = null;
  if (gcFuturesPrice && Number.isFinite(gcFuturesPrice) && gcFuturesPrice > 0) {
    basisUsd = roundNum(paxgPrice - gcFuturesPrice, 2);
    basisPct = roundNum((basisUsd / gcFuturesPrice) * 100, 2);
    if (Math.abs(basisPct) >= 0.65) {
      basisWarningTh = `ระวัง Basis PAXG vs GC=F ห่าง ${basisUsd >= 0 ? '+' : ''}$${basisUsd.toFixed(2)} (${basisPct >= 0 ? '+' : ''}${basisPct}%) — ใช้ PAXG ดูโครงสร้าง/โมเมนตัม แต่อ้างอิงราคาเข้า-SL จาก MT5 จริง`;
    }
  }

  const xautDiffPct =
    xautKrakenPrice && xautKrakenPrice > 0
      ? roundNum(((paxgPrice - xautKrakenPrice) / xautKrakenPrice) * 100, 2)
      : null;

  return {
    paxgPrice,
    gcFuturesPrice,
    basisUsd,
    basisPct,
    basisWarningTh,
    high24h,
    low24h,
    high72h,
    low72h,
    atr1hUsd,
    intradayTrend,
    intradayTrendTh,
    takerBuyPct,
    buyVolUsd: roundNum(buyVolUsd, 0),
    sellVolUsd: roundNum(sellVolUsd, 0),
    netDeltaUsd,
    flowLabelTh,
    xautKrakenPrice,
    xautDiffPct,
  };
}

export function computeFrankfurterFxRates(raw: unknown): FrankfurterFxRates | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as { date?: string; rates?: Record<string, number> };
  const r = rec.rates;
  if (!r || typeof r !== 'object') return null;
  const eur = Number(r.EUR);
  const gbp = Number(r.GBP);
  const jpy = Number(r.JPY);
  const thb = Number(r.THB);
  return {
    date: String(rec.date || ''),
    EURUSD: Number.isFinite(eur) && eur > 0 ? roundNum(1 / eur, 5) : null,
    GBPUSD: Number.isFinite(gbp) && gbp > 0 ? roundNum(1 / gbp, 5) : null,
    USDJPY: Number.isFinite(jpy) && jpy > 0 ? roundNum(jpy, 3) : null,
    USDTHB: Number.isFinite(thb) && thb > 0 ? roundNum(thb, 3) : null,
  };
}

const MAJOR_MT5_COUNTRIES = new Set(['USD', 'EUR', 'GBP', 'JPY']);

export function evaluateEconomicBlackout(
  rawEvents: unknown,
  nowMs = Date.now(),
  preWindowMin = 45,
  postWindowMin = 15,
): EconomicBlackoutResult {
  if (!Array.isArray(rawEvents)) {
    return {
      blackoutActive: false,
      blackoutReasonTh: '',
      activeEvent: null,
      upcomingHighImpact: [],
    };
  }

  const parsed: EconomicCalendarEvent[] = [];
  for (const item of rawEvents) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const impact = String(rec.impact || '');
    const country = String(rec.country || '').toUpperCase();
    const title = String(rec.title || '').trim();
    const dateIso = String(rec.date || '').trim();
    if (!title || !dateIso || impact.toLowerCase() !== 'high' || !MAJOR_MT5_COUNTRIES.has(country)) {
      continue;
    }
    const ts = Date.parse(dateIso);
    if (!Number.isFinite(ts)) continue;
    const minutesUntil = Math.round((ts - nowMs) / 60_000);
    if (minutesUntil >= -postWindowMin && minutesUntil <= 72 * 60) {
      parsed.push({
        title,
        country,
        dateIso,
        impact: 'High',
        forecast: rec.forecast ? String(rec.forecast) : undefined,
        previous: rec.previous ? String(rec.previous) : undefined,
        minutesUntil,
      });
    }
  }

  parsed.sort((a, b) => a.minutesUntil - b.minutesUntil);

  const activeEvent =
    parsed.find((e) => e.minutesUntil <= preWindowMin && e.minutesUntil >= -postWindowMin) || null;

  let blackoutReasonTh = '';
  if (activeEvent) {
    const timingTh =
      activeEvent.minutesUntil > 0
        ? `ในอีก ${activeEvent.minutesUntil} นาที`
        : `เพิ่งประกาศไป ${Math.abs(activeEvent.minutesUntil)} นาทีก่อน`;
    blackoutReasonTh = `ข่าวแดง [${activeEvent.country}] ${activeEvent.title} (${timingTh})`;
  }

  return {
    blackoutActive: Boolean(activeEvent),
    blackoutReasonTh,
    activeEvent,
    upcomingHighImpact: parsed.slice(0, 8),
  };
}

function decodeBasicXmlEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

export function parseYahooRssXml(xml: string, source = 'Yahoo RSS', limit = 8): RssHeadlineItem[] {
  if (!xml || !xml.includes('<item>')) return [];
  const items: RssHeadlineItem[] = [];
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  for (const block of blocks) {
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const title = titleMatch ? decodeBasicXmlEntities(titleMatch[1]) : '';
    if (!title) continue;
    items.push({
      title: title.slice(0, 180),
      link: linkMatch ? decodeBasicXmlEntities(linkMatch[1]) : '',
      pubDate: dateMatch ? decodeBasicXmlEntities(dateMatch[1]) : '',
      source,
    });
    if (items.length >= limit) break;
  }
  return items;
}

export function extractSecRecentFilings(
  symbol: string,
  submissionsJson: unknown,
  limit = 2,
): SecFilingPulse[] {
  if (!submissionsJson || typeof submissionsJson !== 'object') return [];
  const recent = (submissionsJson as { filings?: { recent?: Record<string, unknown[]> } }).filings?.recent;
  if (!recent) return [];
  const forms = Array.isArray(recent.form) ? recent.form : [];
  const dates = Array.isArray(recent.filingDate) ? recent.filingDate : [];
  const descs = Array.isArray(recent.primaryDocDescription) ? recent.primaryDocDescription : [];
  const out: SecFilingPulse[] = [];
  const interesting = new Set(['8-K', '10-Q', '10-K']);
  for (let i = 0; i < forms.length; i += 1) {
    const form = String(forms[i] || '');
    if (!interesting.has(form)) continue;
    out.push({
      symbol,
      form,
      filingDate: String(dates[i] || ''),
      description: String(descs[i] || form),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Evaluates free public Crypto Futures derivatives (Funding Rate, Open Interest, Long/Short Ratio)
 * to warn against overcrowded leverage squeezes on BTCUSD / ETHUSD.
 */
export function evaluateCryptoDerivativesPulse(
  items: Array<{
    symbol: 'BTCUSDT' | 'ETHUSDT';
    fundingRateRaw: number; // e.g. 0.0001 = 0.01% per 8h
    openInterestContracts?: number | null;
    longShortRatio?: number | null;
    source: string;
  }>,
  nowIso = new Date().toISOString(),
): CryptoDerivativesPulse | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const parsed: CryptoDerivativesItem[] = [];
  for (const it of items) {
    if (!Number.isFinite(it.fundingRateRaw)) continue;
    const fundingRatePct = roundNum(it.fundingRateRaw * 100, 4);
    const annualizedFundingPct = roundNum(fundingRatePct * 3 * 365, 1);
    const lsr =
      it.longShortRatio != null && Number.isFinite(it.longShortRatio) && it.longShortRatio > 0
        ? roundNum(it.longShortRatio, 2)
        : null;
    let squeezeBias: CryptoDerivativesItem['squeezeBias'] = 'BALANCED';
    if (fundingRatePct >= 0.03 || (lsr != null && lsr >= 1.9)) {
      squeezeBias = 'CROWDED_LONG';
    } else if (fundingRatePct <= -0.015 || (lsr != null && lsr <= 0.65)) {
      squeezeBias = 'CROWDED_SHORT';
    }
    parsed.push({
      symbol: it.symbol,
      fundingRatePct,
      annualizedFundingPct,
      openInterestContracts:
        it.openInterestContracts != null && Number.isFinite(it.openInterestContracts)
          ? roundNum(it.openInterestContracts, 1)
          : null,
      longShortRatio: lsr,
      squeezeBias,
      source: it.source,
    });
  }
  if (parsed.length === 0) return null;

  const summaryParts = parsed.map((p) => {
    const tag =
      p.squeezeBias === 'CROWDED_LONG'
        ? 'Long แน่นเสี่ยงโดนบีบ'
        : p.squeezeBias === 'CROWDED_SHORT'
          ? 'Short แน่นเสี่ยง Short Squeeze'
          : 'สมดุล';
    return `${p.symbol.replace('USDT', '')} Fund ${p.fundingRatePct >= 0 ? '+' : ''}${p.fundingRatePct.toFixed(4)}%${p.longShortRatio ? ` L/S ${p.longShortRatio}` : ''} (${tag})`;
  });

  return {
    updatedUtc: nowIso,
    items: parsed,
    summaryTh: summaryParts.join(' · '),
  };
}

/**
 * Parses official CFTC Socrata Legacy Futures COT JSON (`jun7-fc8e.json`) into clean Non-Commercial
 * (Large Speculators / Funds) Net Positioning across Gold, Silver, EUR, JPY, S&P 500, and Bitcoin.
 */
export function parseCftcCotJson(rawRows: unknown, nowIso = new Date().toISOString()): CftcCotPulse | null {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return null;

  const matchers: Array<{
    key: CftcCotMarketItem['marketKey'];
    labelTh: string;
    regex: RegExp;
  }> = [
    { key: 'GOLD', labelTh: 'ทองคำ (COMEX Gold)', regex: /^GOLD\s*-\s*COMMODITY EXCHANGE/i },
    { key: 'SILVER', labelTh: 'แร่เงิน (COMEX Silver)', regex: /^SILVER\s*-\s*COMMODITY EXCHANGE/i },
    { key: 'EUR', labelTh: 'ยูโร (CME Euro FX)', regex: /^EURO FX\s*-\s*CHICAGO MERCANTILE/i },
    { key: 'JPY', labelTh: 'เยน (CME Japanese Yen)', regex: /^JAPANESE YEN\s*-\s*CHICAGO MERCANTILE/i },
    { key: 'SP500', labelTh: 'S&P 500 (E-Mini)', regex: /^E-MINI S&P 500/i },
    { key: 'BTC', labelTh: 'Bitcoin (CME)', regex: /^BITCOIN\s*-\s*CHICAGO MERCANTILE/i },
  ];

  const found = new Map<CftcCotMarketItem['marketKey'], CftcCotMarketItem>();

  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const name = String(rec.market_and_exchange_names || '').trim();
    if (!name) continue;
    const reportDate = String(rec.report_date_as_yyyy_mm_dd || '').slice(0, 10);
    const nonCommLong = Number(rec.noncomm_positions_long_all);
    const nonCommShort = Number(rec.noncomm_positions_short_all);
    const openInterest = Number(rec.open_interest_all);
    if (!Number.isFinite(nonCommLong) || !Number.isFinite(nonCommShort) || !Number.isFinite(openInterest) || openInterest <= 0) {
      continue;
    }

    for (const m of matchers) {
      if (!m.regex.test(name)) continue;
      const existing = found.get(m.key);
      if (existing && existing.reportDate >= reportDate) continue;
      const netPosition = Math.round(nonCommLong - nonCommShort);
      const netPctOfOi = roundNum((netPosition / openInterest) * 100, 1);
      const bias: CftcCotMarketItem['bias'] =
        netPctOfOi >= 5 ? 'NET_LONG' : netPctOfOi <= -5 ? 'NET_SHORT' : 'NEUTRAL';
      found.set(m.key, {
        marketKey: m.key,
        labelTh: m.labelTh,
        reportDate,
        nonCommLong: Math.round(nonCommLong),
        nonCommShort: Math.round(nonCommShort),
        netPosition,
        openInterest: Math.round(openInterest),
        netPctOfOi,
        bias,
      });
    }
  }

  const markets = Array.from(found.values());
  if (markets.length === 0) return null;
  const latestDate = markets.map((m) => m.reportDate).sort().reverse()[0] || nowIso.slice(0, 10);
  const summaryTh = markets
    .slice(0, 4)
    .map(
      (m) =>
        `${m.marketKey} ${m.netPosition >= 0 ? 'Net Long' : 'Net Short'} ${Math.abs(m.netPosition).toLocaleString()} (${m.netPctOfOi >= 0 ? '+' : ''}${m.netPctOfOi}% OI)`,
    )
    .join(' · ');

  return {
    updatedUtc: nowIso,
    reportDate: latestDate,
    markets,
    summaryTh,
  };
}
