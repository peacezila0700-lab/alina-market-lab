export type Mt5Symbol =
  | 'XAUUSD'
  | 'BTCUSD'
  | 'ETHUSD'
  | 'EURUSD'
  | 'GBPUSD'
  | 'USDJPY'
  | 'NAS100'
  | 'US500'
  | 'US30'
  | 'XAGUSD';

export type Mt5Category = 'METALS' | 'CRYPTO' | 'FOREX' | 'INDEX';
export type Mt5Side = 'BUY' | 'SELL';
export type Mt5TicketStatus = 'OPEN' | 'HIT_TP' | 'HIT_SL' | 'MANUAL_CLOSE' | 'TIME_STOP';
export type Mt5TicketSource = 'MANUAL' | 'PLAYBOOK_SCOUT' | 'GEMINI_PASTE' | 'EXPERIMENT_LAB';
export type Mt5MarketSession = 'ASIA' | 'LONDON' | 'NY_OVERLAP' | 'NY_LATE';
export type Mt5MarketRegime = 'TREND_UP' | 'TREND_DOWN' | 'SIDEWAYS_CHOP' | 'HIGH_VOL_STRESS';
export type Mt5ManagementPolicy = 'SET_AND_FORGET' | 'BE_AND_TRAIL' | 'TIME_STOP_48H';

export const MT5_SESSION_LABEL_TH: Record<Mt5MarketSession, string> = {
  ASIA: 'ช่วงเอเชีย (07:00–14:00 น.)',
  LONDON: 'ช่วงลอนดอน (14:00–20:00 น.)',
  NY_OVERLAP: 'ลอนดอน-นิวยอร์กซ้อน (20:00–00:00 น.)',
  NY_LATE: 'ช่วงปลายนิวยอร์ก (00:00–07:00 น.)',
};

export const MT5_REGIME_LABEL_TH: Record<Mt5MarketRegime, string> = {
  TREND_UP: 'เทรนด์ขาขึ้นชัด',
  TREND_DOWN: 'เทรนด์ขาลงชัด',
  SIDEWAYS_CHOP: 'ไซด์เวย์ / แกว่งกรอบ',
  HIGH_VOL_STRESS: 'ผันผวนสูง / ตึงเครียด',
};

export const MT5_MGMT_LABEL_TH: Record<Mt5ManagementPolicy, string> = {
  SET_AND_FORGET: 'ตั้ง SL/TP จบทีเดียว',
  BE_AND_TRAIL: 'กันทุน +1R & Trailing SL',
  TIME_STOP_48H: 'ตัดไม้ค้าง 48 ชม.',
};

export function classifyMt5MarketSession(isoOrMs: string | number = Date.now()): Mt5MarketSession {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs) || Date.now();
  const utcHour = new Date(ms).getUTCHours();
  if (utcHour >= 0 && utcHour < 7) return 'ASIA';
  if (utcHour >= 7 && utcHour < 13) return 'LONDON';
  if (utcHour >= 13 && utcHour < 17) return 'NY_OVERLAP';
  return 'NY_LATE';
}

export function classifyMt5MarketRegime(params: {
  return20dPct?: number | null;
  return5dPct?: number | null;
  avgDailyRangePct?: number | null;
  vix?: number | null;
}): Mt5MarketRegime {
  const vix = params.vix ?? null;
  const adr = params.avgDailyRangePct ?? 0;
  const r20 = params.return20dPct ?? 0;
  const r5 = params.return5dPct ?? 0;
  if ((vix != null && vix >= 25) || adr >= 3.2) return 'HIGH_VOL_STRESS';
  if (r20 >= 2.2 && r5 >= 0.3) return 'TREND_UP';
  if (r20 <= -2.2 && r5 <= -0.3) return 'TREND_DOWN';
  return 'SIDEWAYS_CHOP';
}

export interface Mt5InstrumentSpec {
  symbol: Mt5Symbol;
  nameTh: string;
  category: Mt5Category;
  /** Key used inside server live quotes map (e.g. GOLD, BTC, EURUSD) */
  quoteKey: string;
  /** Optional Yahoo symbol fallback if separate from quoteKey */
  yahooSymbol?: string;
  /** Units per 1.00 standard MT5 lot */
  contractSize: number;
  /** Quote currency for PnL conversion */
  quoteCurrency: 'USD' | 'JPY';
  decimals: number;
  /** Typical realistic MT5 spread in price units */
  defaultSpread: number;
  minLot: number;
  maxLot: number;
  lotStep: number;
}

export const MT5_INSTRUMENTS: Record<Mt5Symbol, Mt5InstrumentSpec> = {
  XAUUSD: {
    symbol: 'XAUUSD',
    nameTh: 'ทองคำ (Gold)',
    category: 'METALS',
    quoteKey: 'GOLD',
    yahooSymbol: 'GC=F',
    contractSize: 100,
    quoteCurrency: 'USD',
    decimals: 2,
    defaultSpread: 0.3,
    minLot: 0.01,
    maxLot: 20,
    lotStep: 0.01,
  },
  BTCUSD: {
    symbol: 'BTCUSD',
    nameTh: 'บิตคอยน์ (Bitcoin)',
    category: 'CRYPTO',
    quoteKey: 'BTC',
    contractSize: 1,
    quoteCurrency: 'USD',
    decimals: 2,
    defaultSpread: 25,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
  },
  ETHUSD: {
    symbol: 'ETHUSD',
    nameTh: 'อีเธอเรียม (Ethereum)',
    category: 'CRYPTO',
    quoteKey: 'ETH',
    contractSize: 1,
    quoteCurrency: 'USD',
    decimals: 2,
    defaultSpread: 1.8,
    minLot: 0.01,
    maxLot: 50,
    lotStep: 0.01,
  },
  EURUSD: {
    symbol: 'EURUSD',
    nameTh: 'ยูโร / ดอลลาร์',
    category: 'FOREX',
    quoteKey: 'EURUSD',
    yahooSymbol: 'EURUSD=X',
    contractSize: 100000,
    quoteCurrency: 'USD',
    decimals: 5,
    defaultSpread: 0.00012,
    minLot: 0.01,
    maxLot: 20,
    lotStep: 0.01,
  },
  GBPUSD: {
    symbol: 'GBPUSD',
    nameTh: 'ปอนด์ / ดอลลาร์',
    category: 'FOREX',
    quoteKey: 'GBPUSD',
    yahooSymbol: 'GBPUSD=X',
    contractSize: 100000,
    quoteCurrency: 'USD',
    decimals: 5,
    defaultSpread: 0.00015,
    minLot: 0.01,
    maxLot: 20,
    lotStep: 0.01,
  },
  USDJPY: {
    symbol: 'USDJPY',
    nameTh: 'ดอลลาร์ / เยน',
    category: 'FOREX',
    quoteKey: 'USDJPY',
    yahooSymbol: 'USDJPY=X',
    contractSize: 100000,
    quoteCurrency: 'JPY',
    decimals: 3,
    defaultSpread: 0.015,
    minLot: 0.01,
    maxLot: 20,
    lotStep: 0.01,
  },
  NAS100: {
    symbol: 'NAS100',
    nameTh: 'แนสแด็ก 100 (US Tech)',
    category: 'INDEX',
    quoteKey: 'NAS100',
    yahooSymbol: '^NDX',
    contractSize: 1,
    quoteCurrency: 'USD',
    decimals: 1,
    defaultSpread: 1.5,
    minLot: 0.01,
    maxLot: 50,
    lotStep: 0.01,
  },
  US500: {
    symbol: 'US500',
    nameTh: 'เอสแอนด์พี 500',
    category: 'INDEX',
    quoteKey: 'US500',
    yahooSymbol: '^GSPC',
    contractSize: 1,
    quoteCurrency: 'USD',
    decimals: 1,
    defaultSpread: 0.6,
    minLot: 0.01,
    maxLot: 50,
    lotStep: 0.01,
  },
  US30: {
    symbol: 'US30',
    nameTh: 'ดาวโจนส์ 30',
    category: 'INDEX',
    quoteKey: 'US30',
    yahooSymbol: '^DJI',
    contractSize: 1,
    quoteCurrency: 'USD',
    decimals: 1,
    defaultSpread: 2.5,
    minLot: 0.01,
    maxLot: 50,
    lotStep: 0.01,
  },
  XAGUSD: {
    symbol: 'XAGUSD',
    nameTh: 'แร่เงิน (Silver)',
    category: 'METALS',
    quoteKey: 'SILVER',
    yahooSymbol: 'SI=F',
    contractSize: 5000,
    quoteCurrency: 'USD',
    decimals: 3,
    defaultSpread: 0.03,
    minLot: 0.01,
    maxLot: 10,
    lotStep: 0.01,
  },
};

export const MT5_SYMBOL_LIST: Mt5Symbol[] = [
  'XAUUSD',
  'BTCUSD',
  'ETHUSD',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'NAS100',
  'US500',
  'US30',
  'XAGUSD',
];

export interface Mt5LotSizingInput {
  symbol: Mt5Symbol;
  side: Mt5Side;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  balanceUsd: number;
  riskPct: number;
  spreadOverride?: number;
}

export interface Mt5LotSizingResult {
  valid: boolean;
  symbol: Mt5Symbol;
  side: Mt5Side;
  lots: number;
  targetRiskUsd: number;
  actualRiskUsd: number;
  expectedRewardUsd: number;
  rrRatio: number;
  slDistance: number;
  tpDistance: number;
  spreadCostUsd: number;
  warningsTh: string[];
  errorTh: string | null;
}

export interface Mt5Ticket {
  id: string;
  symbol: Mt5Symbol;
  side: Mt5Side;
  status: Mt5TicketStatus;
  source: Mt5TicketSource;
  setupTypeTh: string;
  thesisTh: string;
  invalidationTh: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  lots: number;
  riskPct: number;
  riskUsd: number;
  plannedRr: number;
  openedAt: string;
  closedAt?: string;
  exitPrice?: number;
  currentPrice: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd?: number;
  rMultiple?: number;
  holdHours?: number;
  macroContextTh?: string;
  lessonTh?: string;
  experimentId?: string;
  experimentNameTh?: string;
  managementPolicy?: Mt5ManagementPolicy;
  initialStopLoss?: number;
  beMovedAt?: string;
  trailMoveCount?: number;
  beTriggerR?: number;
  trailTriggerR?: number;
  trailLockR?: number;
  timeStopHours?: number;
  paramVersion?: number;
  entrySession?: Mt5MarketSession;
  entryRegime?: Mt5MarketRegime;
  correlationClusterTh?: string;
  maxFavorableR?: number;
  maxAdverseR?: number;
  postCloseMaxR?: number;
  postCloseTrackedUntil?: string;
  leftOnTableR?: number;
  slSweptThenRan?: boolean;
  entrySnapshot?: {
    vix?: number | null;
    dfii10?: number | null;
    dxyChangePct?: number | null;
    paxgBasisPct?: number | null;
    paxgTakerBuyPct?: number | null;
    structureLabelTh?: string;
    isProbe?: boolean;
  };
}

export interface Mt5PlaybookCandidate {
  symbol: Mt5Symbol;
  action: 'BUY' | 'SELL' | 'WAIT';
  setupTypeTh: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  rrRatio: number;
  confidenceScore: number;
  macroFilterTh: string;
  thesisTh: string;
  invalidationTh: string;
  structureLabelTh: string;
  livePrice: number;
  change24hPct: number;
}

export interface Mt5PracticeLedgerState {
  accountName: string;
  initialBalanceUsd: number;
  balanceUsd: number;
  peakBalanceUsd: number;
  defaultRiskPct: number;
  autoScoutEnabled: boolean;
  allAssetsMode: boolean;
  maxConcurrentOpen: number;
  lastEvalUtc: string;
  evalCyclesCount: number;
  openTickets: Mt5Ticket[];
  closedTickets: Mt5Ticket[];
  playbookSignals: Mt5PlaybookCandidate[];
  lastScoutNoteTh: string;
}

export interface Mt5SymbolPerformance {
  symbol: Mt5Symbol;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlUsd: number;
  avgRMultiple: number;
}

export interface Mt5PerformanceSummary {
  initialBalanceUsd: number;
  balanceUsd: number;
  equityUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  openCount: number;
  totalClosed: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number | null;
  avgRMultiple: number;
  expectancyUsd: number;
  bySymbol: Mt5SymbolPerformance[];
  topLessonsTh: string[];
  reflectionForGeminiTh: string;
}

export interface Mt5LivePricePoint {
  price: number;
  change24hPct?: number;
  dayHigh?: number;
  dayLow?: number;
  source?: string;
}

export interface Mt5StructureInput {
  symbol: Mt5Symbol;
  livePrice: number;
  change24hPct: number;
  dayHigh?: number;
  dayLow?: number;
  high20d?: number;
  low20d?: number;
  high60d?: number;
  low60d?: number;
  ret5dPct?: number;
  ret20dPct?: number;
  avgDailyRangePct?: number;
}

export interface Mt5PlaybookContext {
  structures: Mt5StructureInput[];
  vix: number | null;
  fearGreedValue: number | null;
  dxyChangePct: number | null;
  blackoutActive: boolean;
  blackoutReasonTh?: string;
  openSymbols?: Mt5Symbol[];
  fredGoldBias?: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL';
  realYield10y?: number | null;
  paxgTakerBuyPct?: number | null;
  paxgIntradayTrend?: 'UP_1H' | 'DOWN_1H' | 'RANGE_1H' | null;
}

export function roundToDecimals(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function floorToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || step <= 0) return 0;
  return Math.floor(value / step + 1e-9) * step;
}

export function formatMt5Price(symbol: Mt5Symbol, value: number): string {
  const spec = MT5_INSTRUMENTS[symbol];
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: spec.decimals,
    maximumFractionDigits: spec.decimals,
  });
}

export function computeMt5PnlUsd(
  symbol: Mt5Symbol,
  side: Mt5Side,
  entryPrice: number,
  exitPrice: number,
  lots: number,
  spreadOverride?: number,
): number {
  const spec = MT5_INSTRUMENTS[symbol];
  if (
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(exitPrice) ||
    !Number.isFinite(lots) ||
    lots <= 0 ||
    entryPrice <= 0 ||
    exitPrice <= 0
  ) {
    return 0;
  }
  const spread = spreadOverride ?? spec.defaultSpread;
  const rawPriceDiff =
    side === 'BUY' ? exitPrice - entryPrice - spread : entryPrice - exitPrice - spread;
  if (spec.quoteCurrency === 'JPY') {
    return roundToDecimals((rawPriceDiff * lots * spec.contractSize) / Math.max(exitPrice, 1), 2);
  }
  return roundToDecimals(rawPriceDiff * lots * spec.contractSize, 2);
}

export function computeMt5LotSizing(input: Mt5LotSizingInput): Mt5LotSizingResult {
  const spec = MT5_INSTRUMENTS[input.symbol];
  const warningsTh: string[] = [];
  const spread = input.spreadOverride ?? spec.defaultSpread;
  const balanceUsd = Number.isFinite(input.balanceUsd) && input.balanceUsd > 0 ? input.balanceUsd : 10000;
  const riskPct = Number.isFinite(input.riskPct) && input.riskPct > 0 ? input.riskPct : 1;
  const targetRiskUsd = roundToDecimals(balanceUsd * (riskPct / 100), 2);

  const invalidNumbers =
    !Number.isFinite(input.entryPrice) ||
    !Number.isFinite(input.stopLoss) ||
    !Number.isFinite(input.takeProfit) ||
    input.entryPrice <= 0 ||
    input.stopLoss <= 0 ||
    input.takeProfit <= 0;

  if (invalidNumbers) {
    return {
      valid: false,
      symbol: input.symbol,
      side: input.side,
      lots: spec.minLot,
      targetRiskUsd,
      actualRiskUsd: 0,
      expectedRewardUsd: 0,
      rrRatio: 0,
      slDistance: 0,
      tpDistance: 0,
      spreadCostUsd: 0,
      warningsTh,
      errorTh: 'กรุณากรอกราคา Entry, Stop Loss และ Take Profit ให้ครบและมากกว่า 0',
    };
  }

  if (input.side === 'BUY') {
    if (input.stopLoss >= input.entryPrice) {
      return {
        valid: false,
        symbol: input.symbol,
        side: input.side,
        lots: spec.minLot,
        targetRiskUsd,
        actualRiskUsd: 0,
        expectedRewardUsd: 0,
        rrRatio: 0,
        slDistance: 0,
        tpDistance: 0,
        spreadCostUsd: 0,
        warningsTh,
        errorTh: 'ฝั่ง BUY ต้องตั้ง Stop Loss ต่ำกว่าราคา Entry',
      };
    }
    if (input.takeProfit <= input.entryPrice) {
      return {
        valid: false,
        symbol: input.symbol,
        side: input.side,
        lots: spec.minLot,
        targetRiskUsd,
        actualRiskUsd: 0,
        expectedRewardUsd: 0,
        rrRatio: 0,
        slDistance: 0,
        tpDistance: 0,
        spreadCostUsd: 0,
        warningsTh,
        errorTh: 'ฝั่ง BUY ต้องตั้ง Take Profit สูงกว่าราคา Entry',
      };
    }
  } else {
    if (input.stopLoss <= input.entryPrice) {
      return {
        valid: false,
        symbol: input.symbol,
        side: input.side,
        lots: spec.minLot,
        targetRiskUsd,
        actualRiskUsd: 0,
        expectedRewardUsd: 0,
        rrRatio: 0,
        slDistance: 0,
        tpDistance: 0,
        spreadCostUsd: 0,
        warningsTh,
        errorTh: 'ฝั่ง SELL ต้องตั้ง Stop Loss สูงกว่าราคา Entry',
      };
    }
    if (input.takeProfit >= input.entryPrice) {
      return {
        valid: false,
        symbol: input.symbol,
        side: input.side,
        lots: spec.minLot,
        targetRiskUsd,
        actualRiskUsd: 0,
        expectedRewardUsd: 0,
        rrRatio: 0,
        slDistance: 0,
        tpDistance: 0,
        spreadCostUsd: 0,
        warningsTh,
        errorTh: 'ฝั่ง SELL ต้องตั้ง Take Profit ต่ำกว่าราคา Entry',
      };
    }
  }

  const slDistance = roundToDecimals(Math.abs(input.entryPrice - input.stopLoss), spec.decimals);
  const tpDistance = roundToDecimals(Math.abs(input.takeProfit - input.entryPrice), spec.decimals);

  // Loss per 1.00 standard lot when Stop Loss is hit (including spread drag)
  const lossPerLotRaw = (slDistance + spread) * spec.contractSize;
  const lossPerLotUsd =
    spec.quoteCurrency === 'JPY' ? lossPerLotRaw / Math.max(input.stopLoss, 1) : lossPerLotRaw;

  const rewardPerLotRaw = Math.max(0, tpDistance - spread) * spec.contractSize;
  const rewardPerLotUsd =
    spec.quoteCurrency === 'JPY' ? rewardPerLotRaw / Math.max(input.takeProfit, 1) : rewardPerLotRaw;

  const rawLots = lossPerLotUsd > 0 ? targetRiskUsd / lossPerLotUsd : spec.minLot;
  let lots = floorToStep(rawLots, spec.lotStep);
  if (lots < spec.minLot) {
    lots = spec.minLot;
    warningsTh.push(
      `ระยะ SL กว้างกว่างบความเสี่ยงที่ตั้งไว้ ระบบจึงปัดเป็น Lot ขั้นต่ำ ${spec.minLot} (ความเสี่ยงจริงจะสูงกว่า ${riskPct}%)`,
    );
  }
  if (lots > spec.maxLot) {
    lots = spec.maxLot;
    warningsTh.push(`ขนาด Lot ถูกจำกัดสูงสุดไว้ที่ ${spec.maxLot} Lot เพื่อความปลอดภัย`);
  }
  lots = roundToDecimals(lots, 2);

  const actualRiskUsd = roundToDecimals(lots * lossPerLotUsd, 2);
  const expectedRewardUsd = roundToDecimals(lots * rewardPerLotUsd, 2);
  const rrRatio = actualRiskUsd > 0 ? roundToDecimals(expectedRewardUsd / actualRiskUsd, 2) : 0;
  const spreadCostRaw = spread * lots * spec.contractSize;
  const spreadCostUsd = roundToDecimals(
    spec.quoteCurrency === 'JPY' ? spreadCostRaw / Math.max(input.entryPrice, 1) : spreadCostRaw,
    2,
  );

  if (riskPct > 2) {
    warningsTh.push(`ตั้งเสี่ยง ${riskPct}% ต่อไม้สูงเกินเกณฑ์มาตรฐาน (แนะนำ 0.5% - 1.5% เพื่อกันพอร์ตแตก)`);
  }
  if (rrRatio < 1.5) {
    warningsTh.push(`อัตราส่วน R:R = 1:${rrRatio.toFixed(2)} ต่ำเกินไป (มาตรฐานตามตำราควรอย่างน้อย 1:2.0)`);
  } else if (rrRatio < 2.0) {
    warningsTh.push(`R:R = 1:${rrRatio.toFixed(2)} พอรับได้ แต่ถ้าได้ 1:2.0 ขึ้นไปจะสร้างแต้มต่อระยะยาวดีกว่า`);
  }

  return {
    valid: true,
    symbol: input.symbol,
    side: input.side,
    lots,
    targetRiskUsd,
    actualRiskUsd,
    expectedRewardUsd,
    rrRatio,
    slDistance,
    tpDistance,
    spreadCostUsd,
    warningsTh,
    errorTh: null,
  };
}

const SYMBOL_ALIASES: Array<[RegExp, Mt5Symbol]> = [
  [/(?:\b(?:XAUUSD|XAU\/USD|GOLD)\b|ทองคำ|ทอง)/i, 'XAUUSD'],
  [/(?:\b(?:XAGUSD|XAG\/USD|SILVER)\b|แร่เงิน)/i, 'XAGUSD'],
  [/(?:\b(?:BTCUSD|BTC\/USD|BTCUSDT|BITCOIN|BTC)\b|บิตคอยน์)/i, 'BTCUSD'],
  [/(?:\b(?:ETHUSD|ETH\/USD|ETHUSDT|ETHEREUM|ETH)\b|อีเธอเรียม)/i, 'ETHUSD'],
  [/\b(EURUSD|EUR\/USD)\b/i, 'EURUSD'],
  [/\b(GBPUSD|GBP\/USD)\b/i, 'GBPUSD'],
  [/\b(USDJPY|USD\/JPY)\b/i, 'USDJPY'],
  [/(?:\b(?:NAS100|USTEC|NDX|NASDAQ|QQQ)\b|แนสแด็ก)/i, 'NAS100'],
  [/\b(US500|SPX500|SP500|S&P\s?500|SPY)\b/i, 'US500'],
  [/(?:\b(?:US30|DJ30|DOW|DJI)\b|ดาวโจนส์)/i, 'US30'],
];

export interface ParsedGeminiTicket {
  ok: boolean;
  symbol?: Mt5Symbol;
  side?: Mt5Side;
  entryPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  thesisTh?: string;
  errorTh?: string;
}

function parseNumericToken(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').replace(/\$/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseGeminiTicketText(
  rawText: string,
  livePrices: Partial<Record<Mt5Symbol, number>> = {},
): ParsedGeminiTicket {
  const text = (rawText || '').trim();
  if (!text) {
    return { ok: false, errorTh: 'กรุณาวางข้อความแผนเทรดจาก Gemini ก่อนกดดึงค่า' };
  }

  let symbol: Mt5Symbol | undefined;
  for (const [pattern, mapped] of SYMBOL_ALIASES) {
    if (pattern.test(text)) {
      symbol = mapped;
      break;
    }
  }
  if (!symbol) {
    return {
      ok: false,
      errorTh: 'หาชื่อคู่เทรด MT5 ไม่เจอ (รองรับ XAUUSD, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY, NAS100, US500, US30, XAGUSD)',
    };
  }

  let side: Mt5Side | undefined;
  if (/\b(BUY|LONG|ซื้อ|ฝั่งขึ้น)\b/i.test(text) && !/\b(SELL|SHORT|ขาย|ฝั่งลง)\b/i.test(text)) {
    side = 'BUY';
  } else if (/\b(SELL|SHORT|ขาย|ฝั่งลง)\b/i.test(text) && !/\b(BUY|LONG|ซื้อ|ฝั่งขึ้น)\b/i.test(text)) {
    side = 'SELL';
  } else {
    // Look for explicit label first
    const sideMatch = text.match(/(?:ทิศทาง|Side|Action|คำสั่ง|Order)\s*[:\-=]?\s*(BUY|SELL|LONG|SHORT|ซื้อ|ขาย)/i);
    if (sideMatch) {
      const token = sideMatch[1].toUpperCase();
      side = token === 'SELL' || token === 'SHORT' || token === 'ขาย' ? 'SELL' : 'BUY';
    }
  }

  const entryMatch = text.match(
    /(?:Entry(?:\s*Price)?|จุดเข้า|ราคาเข้า|เข้า(?:ที่|ราคา)?)\s*[:\-=@]?\s*\$?([0-9][0-9,]*(?:\.[0-9]+)?)/i,
  );
  const slMatch = text.match(
    /(?:Stop\s*Loss|SL|จุดตัดขาดทุน|ตัดขาดทุน)\s*[:\-=@]?\s*\$?([0-9][0-9,]*(?:\.[0-9]+)?)/i,
  );
  const tpMatch = text.match(
    /(?:Take\s*Profit|TP\s*1?|เป้าหมาย|จุดทำกำไร|ทำกำไร)\s*[:\-=@]?\s*\$?([0-9][0-9,]*(?:\.[0-9]+)?)/i,
  );

  let entryPrice = entryMatch ? parseNumericToken(entryMatch[1]) ?? undefined : undefined;
  const stopLoss = slMatch ? parseNumericToken(slMatch[1]) ?? undefined : undefined;
  const takeProfit = tpMatch ? parseNumericToken(tpMatch[1]) ?? undefined : undefined;

  if (!entryPrice && livePrices[symbol] && livePrices[symbol]! > 0) {
    entryPrice = livePrices[symbol];
  }

  if (!side && entryPrice && stopLoss && takeProfit) {
    if (stopLoss < entryPrice && takeProfit > entryPrice) side = 'BUY';
    else if (stopLoss > entryPrice && takeProfit < entryPrice) side = 'SELL';
  }

  if (!side || !entryPrice || !stopLoss || !takeProfit) {
    return {
      ok: false,
      symbol,
      side,
      entryPrice,
      stopLoss,
      takeProfit,
      errorTh:
        'อ่านราคาไม่ครบ ต้องการอย่างน้อย: ชื่อคู่เทรด + BUY/SELL + Entry + SL + TP (เช่น "BUY XAUUSD Entry 3620 SL 3590 TP 3685")',
    };
  }

  const thesisMatch = text.match(/(?:เหตุผล|Thesis|Setup|แผน|เงื่อนไข)\s*[:\-=]\s*(.+)/i);
  const thesisTh = thesisMatch ? thesisMatch[1].trim().slice(0, 220) : 'แผนเทรดที่วางจาก Gemini App';

  return {
    ok: true,
    symbol,
    side,
    entryPrice,
    stopLoss,
    takeProfit,
    thesisTh,
  };
}

export function formatMt5CopyTicket(params: {
  symbol: Mt5Symbol;
  side: Mt5Side;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  lots: number;
  riskUsd: number;
  rrRatio: number;
  thesisTh?: string;
}): string {
  const { symbol, side, entryPrice, stopLoss, takeProfit, lots, riskUsd, rrRatio, thesisTh } = params;
  return [
    `=== MT5 TRADE TICKET (${symbol}) ===`,
    `Order:      ${side} ${symbol}`,
    `Volume:     ${lots.toFixed(2)} Lot`,
    `Entry:      ${formatMt5Price(symbol, entryPrice)}`,
    `Stop Loss:  ${formatMt5Price(symbol, stopLoss)}`,
    `Take Profit:${formatMt5Price(symbol, takeProfit)}`,
    `Risk/Reward:Risk $${riskUsd.toFixed(2)} | R:R 1:${rrRatio.toFixed(2)}`,
    thesisTh ? `Reason:     ${thesisTh}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function createInitialMt5Ledger(nowIso = new Date().toISOString()): Mt5PracticeLedgerState {
  return {
    accountName: 'MT5 Practice Desk (Demo $10,000)',
    initialBalanceUsd: 10000,
    balanceUsd: 10000,
    peakBalanceUsd: 10000,
    defaultRiskPct: 1.0,
    autoScoutEnabled: true,
    allAssetsMode: true,
    maxConcurrentOpen: 10,
    lastEvalUtc: nowIso,
    evalCyclesCount: 0,
    openTickets: [],
    closedTickets: [],
    playbookSignals: [],
    lastScoutNoteTh: 'ระบบหลังบ้านพร้อมเปิดไม้ทดลอง 10 แกนหลักครบ 10 สินทรัพย์ MT5 พร้อมตรวจ SL/TP และติดตามกำไรหลังปิดไม้อัตโนมัติ',
  };
}

function generateTicketLessonTh(ticket: Mt5Ticket, outcome: Mt5TicketStatus, holdHours: number): string {
  const rText =
    ticket.rMultiple != null
      ? `${ticket.rMultiple >= 0 ? '+' : ''}${ticket.rMultiple.toFixed(2)}R`
      : '0R';
  if (outcome === 'HIT_TP') {
    return `ชนเป้าหมาย TP (${rText}) ใน ${holdHours.toFixed(1)} ชม. — แผน ${ticket.setupTypeTh} สอดคล้องโครงสร้างราคาจริง ควรรักษาวินัย R:R 1:${ticket.plannedRr.toFixed(1)} แบบนี้ต่อ`;
  }
  if (outcome === 'TIME_STOP') {
    return `ตัดไม้ค้างนานตามกฎ Time-Stop (${rText}) หลังถือครบ ${holdHours.toFixed(1)} ชม. แต่ราคายังไม่วิ่งถึง +0.5R — ดึงทุนกลับมาใช้กับโอกาสที่โมเมนตัมชัดกว่า`;
  }
  if (outcome === 'HIT_SL') {
    if (ticket.beMovedAt && (ticket.rMultiple ?? -1) >= -0.05) {
      return `ชน Trailing/Breakeven SL (${rText}) หลังถือ ${holdHours.toFixed(1)} ชม. — การเลื่อน SL กันทุนช่วยรักษาเงินต้น/ล็อกกำไรได้สำเร็จเมื่อราคาวกกลับ`;
    }
    if (holdHours < 2) {
      return `โดน SL เร็วมากภายใน ${holdHours.toFixed(1)} ชม. (${rText}) — บ่งชี้ว่าเข้าสวนโมเมนตัมระยะสั้นหรือวาง SL แคบเกินระยะสวิงจริงของ ${ticket.symbol} รอบหน้าควรรอแท่งยืนยันหรือขยับ SL พ้นสวิงให้ชัด`;
    }
    return `โดนตัดขาดทุนตามแผน SL (${rText}) หลังถือ ${holdHours.toFixed(1)} ชม. — จำกัดขาดทุนได้ตามงบ ${ticket.riskPct}% แต่ควรทบทวนโครงสร้างแนวโน้มใหญ่ของ ${ticket.symbol} ก่อนเข้าซ้ำฝั่งเดิม`;
  }
  return `ปิดทำรายการด้วยมือ (${rText}) หลังถือ ${holdHours.toFixed(1)} ชม. — ควรบันทึกเหตุผลว่าปิดตามโครงสร้างเปลี่ยนหรือเพราะความกังวล`;
}

export function evaluateMt5Tickets(
  state: Mt5PracticeLedgerState,
  livePrices: Partial<Record<Mt5Symbol, Mt5LivePricePoint>>,
  nowIso = new Date().toISOString(),
): {
  nextState: Mt5PracticeLedgerState;
  settledTickets: Mt5Ticket[];
} {
  const nowMs = Date.parse(nowIso) || Date.now();
  let balanceUsd = state.balanceUsd;
  let peakBalanceUsd = Math.max(state.peakBalanceUsd, state.balanceUsd);
  const stillOpen: Mt5Ticket[] = [];
  const settledTickets: Mt5Ticket[] = [];

  for (const rawTicket of state.openTickets) {
    const spec = MT5_INSTRUMENTS[rawTicket.symbol];
    const quote = livePrices[rawTicket.symbol];
    const price = quote && Number.isFinite(quote.price) && quote.price > 0 ? quote.price : rawTicket.currentPrice;
    const high = quote?.dayHigh && Number.isFinite(quote.dayHigh) ? Math.max(quote.dayHigh, price) : price;
    const low = quote?.dayLow && Number.isFinite(quote.dayLow) ? Math.min(quote.dayLow, price) : price;

    const openedMs = Date.parse(rawTicket.openedAt) || nowMs;
    const holdHours = Math.max(0.05, (nowMs - openedMs) / 3_600_000);
    const useDayExtremes = holdHours >= 4;
    const checkHigh = useDayExtremes ? high : price;
    const checkLow = useDayExtremes ? low : price;

    // Active Trade Management (Breakeven + Trailing SL for BE_AND_TRAIL tickets)
    let ticket: Mt5Ticket = {
      ...rawTicket,
      initialStopLoss: rawTicket.initialStopLoss ?? rawTicket.stopLoss,
      entrySession: rawTicket.entrySession ?? classifyMt5MarketSession(rawTicket.openedAt),
    };
    const initialRiskDist = Math.abs(ticket.entryPrice - (ticket.initialStopLoss ?? ticket.stopLoss));
    const liveFavorableMove =
      ticket.side === 'BUY' ? price - ticket.entryPrice : ticket.entryPrice - price;
    const liveR = initialRiskDist > 0 ? liveFavorableMove / initialRiskDist : 0;

    // Track live MFE (Max Favorable Excursion in R) and MAE (Max Adverse Excursion in R)
    const favPriceMove =
      ticket.side === 'BUY' ? checkHigh - ticket.entryPrice : ticket.entryPrice - checkLow;
    const advPriceMove =
      ticket.side === 'BUY' ? checkLow - ticket.entryPrice : ticket.entryPrice - checkHigh;
    const peakFavR = initialRiskDist > 0 ? roundToDecimals(favPriceMove / initialRiskDist, 2) : 0;
    const peakAdvR = initialRiskDist > 0 ? roundToDecimals(advPriceMove / initialRiskDist, 2) : 0;
    const nextMaxFavorableR = roundToDecimals(Math.max(ticket.maxFavorableR ?? 0, peakFavR, liveR), 2);
    const nextMaxAdverseR = roundToDecimals(Math.min(ticket.maxAdverseR ?? 0, peakAdvR, liveR), 2);
    ticket = {
      ...ticket,
      maxFavorableR: nextMaxFavorableR,
      maxAdverseR: nextMaxAdverseR,
    };

    const beTriggerR = Number.isFinite(ticket.beTriggerR) && (ticket.beTriggerR ?? 0) > 0 ? ticket.beTriggerR! : 1.0;
    const trailTriggerR =
      Number.isFinite(ticket.trailTriggerR) && (ticket.trailTriggerR ?? 0) > beTriggerR
        ? ticket.trailTriggerR!
        : Math.max(beTriggerR + 0.6, 1.8);
    const trailLockR =
      Number.isFinite(ticket.trailLockR) && (ticket.trailLockR ?? 0) > 0 ? ticket.trailLockR! : 0.8;
    const timeStopHours =
      Number.isFinite(ticket.timeStopHours) && (ticket.timeStopHours ?? 0) >= 12 ? ticket.timeStopHours! : 48;

    if (ticket.managementPolicy === 'BE_AND_TRAIL' && initialRiskDist > 0) {
      const beBuffer = (spec?.defaultSpread ?? 0) * 1.2;
      if (liveR >= trailTriggerR) {
        const lockedSl =
          ticket.side === 'BUY'
            ? roundToDecimals(ticket.entryPrice + initialRiskDist * trailLockR, spec.decimals)
            : roundToDecimals(ticket.entryPrice - initialRiskDist * trailLockR, spec.decimals);
        const improves =
          ticket.side === 'BUY' ? lockedSl > ticket.stopLoss : lockedSl < ticket.stopLoss;
        if (improves) {
          ticket = {
            ...ticket,
            stopLoss: lockedSl,
            beMovedAt: ticket.beMovedAt || nowIso,
            trailMoveCount: (ticket.trailMoveCount ?? 0) + 1,
          };
        }
      } else if (liveR >= beTriggerR && !ticket.beMovedAt) {
        const beSl =
          ticket.side === 'BUY'
            ? roundToDecimals(ticket.entryPrice + beBuffer, spec.decimals)
            : roundToDecimals(ticket.entryPrice - beBuffer, spec.decimals);
        const improves =
          ticket.side === 'BUY' ? beSl > ticket.stopLoss : beSl < ticket.stopLoss;
        if (improves) {
          ticket = {
            ...ticket,
            stopLoss: beSl,
            beMovedAt: nowIso,
            trailMoveCount: (ticket.trailMoveCount ?? 0) + 1,
          };
        }
      }
    }

    let hitSl = false;
    let hitTp = false;
    if (ticket.side === 'BUY') {
      hitSl = checkLow <= ticket.stopLoss;
      hitTp = checkHigh >= ticket.takeProfit;
    } else {
      hitSl = checkHigh >= ticket.stopLoss;
      hitTp = checkLow <= ticket.takeProfit;
    }

    // Time-Stop rule: if held >= timeStopHours and still stagnant (< +0.5R), exit cleanly at live price
    const hitTimeStop =
      !hitSl &&
      !hitTp &&
      ticket.managementPolicy === 'TIME_STOP_48H' &&
      holdHours >= timeStopHours &&
      liveR < 0.5;

    // Conservative execution rule: if both SL and TP were touched in the same unseen window, assume SL hit first
    if (hitSl || hitTp || hitTimeStop) {
      const status: Mt5TicketStatus = hitSl ? 'HIT_SL' : hitTp ? 'HIT_TP' : 'TIME_STOP';
      const exitPrice = status === 'HIT_SL' ? ticket.stopLoss : status === 'HIT_TP' ? ticket.takeProfit : price;
      const realizedPnlUsd = computeMt5PnlUsd(
        ticket.symbol,
        ticket.side,
        ticket.entryPrice,
        exitPrice,
        ticket.lots,
      );
      const rMultiple =
        ticket.riskUsd > 0 ? roundToDecimals(realizedPnlUsd / ticket.riskUsd, 2) : 0;

      balanceUsd = roundToDecimals(balanceUsd + realizedPnlUsd, 2);
      peakBalanceUsd = Math.max(peakBalanceUsd, balanceUsd);

      const postCloseTrackedUntil = new Date(nowMs + 24 * 3_600_000).toISOString();
      const leftOnTableR = roundToDecimals(Math.max(0, nextMaxFavorableR - rMultiple), 2);
      const closed: Mt5Ticket = {
        ...ticket,
        status,
        closedAt: nowIso,
        exitPrice,
        currentPrice: exitPrice,
        unrealizedPnlUsd: 0,
        realizedPnlUsd,
        rMultiple,
        holdHours: roundToDecimals(holdHours, 2),
        postCloseMaxR: roundToDecimals(Math.max(nextMaxFavorableR, rMultiple), 2),
        postCloseTrackedUntil,
        leftOnTableR,
        slSweptThenRan: false,
      };
      closed.lessonTh = generateTicketLessonTh(closed, status, holdHours);
      settledTickets.push(closed);
    } else {
      const unrealizedPnlUsd = computeMt5PnlUsd(
        ticket.symbol,
        ticket.side,
        ticket.entryPrice,
        price,
        ticket.lots,
      );
      stillOpen.push({
        ...ticket,
        currentPrice: price,
        unrealizedPnlUsd,
        holdHours: roundToDecimals(holdHours, 2),
      });
    }
  }

  // Update 24h Post-Close Shadow Runner telemetry on recently closed tickets to detect early exits & tight-SL sweeps!
  const updatedPriorClosed = state.closedTickets.map((ct) => {
    const closedMs = Date.parse(ct.closedAt || '') || 0;
    const trackUntilMs = Date.parse(ct.postCloseTrackedUntil || '') || (closedMs > 0 ? closedMs + 24 * 3_600_000 : 0);
    if (!trackUntilMs || nowMs > trackUntilMs) return ct;
    const quote = livePrices[ct.symbol];
    if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) return ct;

    const initialSl = ct.initialStopLoss ?? ct.stopLoss;
    const initRiskDist = Math.abs(ct.entryPrice - initialSl);
    if (initRiskDist <= 0) return ct;

    const postPrice = quote.price;
    const postFavMove = ct.side === 'BUY' ? postPrice - ct.entryPrice : ct.entryPrice - postPrice;
    const postR = roundToDecimals(postFavMove / initRiskDist, 2);
    const nextPostMaxR = roundToDecimals(Math.max(ct.postCloseMaxR ?? ct.maxFavorableR ?? ct.rMultiple ?? 0, postR), 2);
    const realizedR = ct.rMultiple ?? 0;
    const nextLeftOnTableR = roundToDecimals(Math.max(0, nextPostMaxR - realizedR), 2);
    const isRealSlLoss = ct.status === 'HIT_SL' && realizedR <= -0.35;
    const slSweptThenRan = ct.slSweptThenRan || (isRealSlLoss && nextPostMaxR >= 1.5);

    if (
      nextPostMaxR === ct.postCloseMaxR &&
      nextLeftOnTableR === ct.leftOnTableR &&
      slSweptThenRan === ct.slSweptThenRan
    ) {
      return ct;
    }
    return {
      ...ct,
      postCloseMaxR: nextPostMaxR,
      postCloseTrackedUntil: ct.postCloseTrackedUntil || new Date(trackUntilMs).toISOString(),
      leftOnTableR: nextLeftOnTableR,
      slSweptThenRan,
    };
  });

  const nextClosed = [...settledTickets, ...updatedPriorClosed].slice(0, 240);

  return {
    nextState: {
      ...state,
      balanceUsd,
      peakBalanceUsd,
      lastEvalUtc: nowIso,
      evalCyclesCount: state.evalCyclesCount + 1,
      openTickets: stillOpen,
      closedTickets: nextClosed,
    },
    settledTickets,
  };
}

export function closeMt5TicketManually(
  state: Mt5PracticeLedgerState,
  ticketId: string,
  exitPrice: number,
  noteTh?: string,
  nowIso = new Date().toISOString(),
): { nextState: Mt5PracticeLedgerState; closedTicket: Mt5Ticket | null } {
  const idx = state.openTickets.findIndex((t) => t.id === ticketId);
  if (idx === -1) return { nextState: state, closedTicket: null };

  const ticket = state.openTickets[idx];
  const validExit = Number.isFinite(exitPrice) && exitPrice > 0 ? exitPrice : ticket.currentPrice;
  const nowMs = Date.parse(nowIso) || Date.now();
  const openedMs = Date.parse(ticket.openedAt) || nowMs;
  const holdHours = roundToDecimals(Math.max(0.05, (nowMs - openedMs) / 3_600_000), 2);
  const realizedPnlUsd = computeMt5PnlUsd(
    ticket.symbol,
    ticket.side,
    ticket.entryPrice,
    validExit,
    ticket.lots,
  );
  const rMultiple = ticket.riskUsd > 0 ? roundToDecimals(realizedPnlUsd / ticket.riskUsd, 2) : 0;
  const balanceUsd = roundToDecimals(state.balanceUsd + realizedPnlUsd, 2);
  const peakBalanceUsd = Math.max(state.peakBalanceUsd, balanceUsd);

  const closedTicket: Mt5Ticket = {
    ...ticket,
    status: 'MANUAL_CLOSE',
    closedAt: nowIso,
    exitPrice: validExit,
    currentPrice: validExit,
    unrealizedPnlUsd: 0,
    realizedPnlUsd,
    rMultiple,
    holdHours,
    postCloseMaxR: roundToDecimals(Math.max(ticket.maxFavorableR ?? 0, rMultiple), 2),
    postCloseTrackedUntil: new Date(nowMs + 24 * 3_600_000).toISOString(),
    leftOnTableR: roundToDecimals(Math.max(0, (ticket.maxFavorableR ?? 0) - rMultiple), 2),
    lessonTh: noteTh?.trim() || generateTicketLessonTh(
      { ...ticket, rMultiple },
      'MANUAL_CLOSE',
      holdHours,
    ),
  };

  const remainingOpen = state.openTickets.filter((t) => t.id !== ticketId);
  return {
    nextState: {
      ...state,
      balanceUsd,
      peakBalanceUsd,
      lastEvalUtc: nowIso,
      openTickets: remainingOpen,
      closedTickets: [closedTicket, ...state.closedTickets].slice(0, 240),
    },
    closedTicket,
  };
}

/**
 * Indicator-Free Institutional Discretionary Playbook Auto-Scout:
 * Strictly relies on 3 principles — NO RSI/MACD/Bollinger/indicator soup:
 * 1) Market Structure & Key Swing/Liquidity Levels (20D/60D High-Low + multi-day trend)
 * 2) Macro & Event Filter (VIX, DXY direction, Economic Blackout)
 * 3) Fixed Risk & Asymmetric R:R >= 2.0 (Structural Stop beyond swing + structural Target)
 */
export function generateMt5PlaybookCandidates(
  ctx: Mt5PlaybookContext,
): Mt5PlaybookCandidate[] {
  const vix = ctx.vix;
  const vixCrisis = vix != null && vix >= 30;
  const vixElevated = vix != null && vix >= 22 && vix < 30;
  const dxyUp = ctx.dxyChangePct != null && ctx.dxyChangePct >= 0.35;
  const dxyDown = ctx.dxyChangePct != null && ctx.dxyChangePct <= -0.35;

  const candidates: Mt5PlaybookCandidate[] = [];

  for (const s of ctx.structures) {
    const spec = MT5_INSTRUMENTS[s.symbol];
    const price = s.livePrice;
    if (!Number.isFinite(price) || price <= 0) continue;

    const rangePct = Math.max(
      0.35,
      s.avgDailyRangePct ??
        (spec.category === 'CRYPTO'
          ? 3.2
          : spec.category === 'METALS'
            ? 1.5
            : spec.category === 'INDEX'
              ? 1.2
              : 0.65),
    );
    const atrApprox = price * (rangePct / 100);
    const high20 = s.high20d && s.high20d > 0 ? s.high20d : price * (1 + (rangePct * 2.5) / 100);
    const low20 = s.low20d && s.low20d > 0 ? s.low20d : price * (1 - (rangePct * 2.5) / 100);
    const span20 = Math.max(high20 - low20, atrApprox * 1.5);
    const posIn20d = (price - low20) / span20; // 0 = at 20D low, 1 = at 20D high
    const ret5 = s.ret5dPct ?? s.change24hPct;
    const ret20 = s.ret20dPct ?? s.change24hPct * 2;

    let structureLabelTh = 'แกว่งในกรอบ (Range)';
    let bias: 'UP' | 'DOWN' | 'RANGE' = 'RANGE';
    if (ret20 >= rangePct * 1.5 && posIn20d >= 0.45) {
      bias = 'UP';
      structureLabelTh =
        ret5 < 0 ? 'ขาขึ้นกำลังย่อตัว (Uptrend Pullback)' : 'ขาขึ้นทำฐานสูงขึ้น (HH / HL Uptrend)';
    } else if (ret20 <= -rangePct * 1.5 && posIn20d <= 0.55) {
      bias = 'DOWN';
      structureLabelTh =
        ret5 > 0 ? 'ขาลงเด้งขึ้นทดสอบแนวต้าน (Bear Relief Bounce)' : 'ขาลงทำจุดต่ำลง (LH / LL Downtrend)';
    }

    // Macro alignment notes
    const macroNotes: string[] = [];
    if (ctx.blackoutActive) {
      macroNotes.push(`ติดช่วงข่าวใหญ่ (${ctx.blackoutReasonTh || 'Macro Blackout'})`);
    }
    if (vixCrisis) macroNotes.push(`VIX พุ่งสูง (${vix?.toFixed(1)}) ผันผวนวิกฤต`);
    else if (vixElevated) macroNotes.push(`VIX ระดับเฝ้าระวัง (${vix?.toFixed(1)}) ควรลด Lot ครึ่งหนึ่ง`);
    else if (vix != null) macroNotes.push(`VIX ปกติ (${vix.toFixed(1)})`);

    const inverseDxy =
      s.symbol === 'XAUUSD' || s.symbol === 'XAGUSD' || s.symbol === 'EURUSD' || s.symbol === 'GBPUSD';
    const directDxy = s.symbol === 'USDJPY';
    if (dxyUp && inverseDxy) macroNotes.push('DXY แข็งค่า (กดดันฝั่ง BUY)');
    if (dxyDown && inverseDxy) macroNotes.push('DXY อ่อนค่า (หนุนฝั่ง BUY)');
    if (dxyUp && directDxy) macroNotes.push('DXY แข็งค่า (หนุนฝั่ง BUY USDJPY)');
    if (dxyDown && directDxy) macroNotes.push('DXY อ่อนค่า (กดดัน USDJPY)');

    if ((s.symbol === 'XAUUSD' || s.symbol === 'XAGUSD') && ctx.realYield10y != null) {
      const biasLabel =
        ctx.fredGoldBias === 'TAILWIND'
          ? 'หนุนทอง'
          : ctx.fredGoldBias === 'HEADWIND'
            ? 'กดดันทอง'
            : 'สมดุล';
      macroNotes.push(`FRED DFII10 ${ctx.realYield10y.toFixed(2)}% (${biasLabel})`);
    }
    if (s.symbol === 'XAUUSD' && ctx.paxgTakerBuyPct != null) {
      macroNotes.push(
        `PAXG 1H ${ctx.paxgIntradayTrend || 'RANGE'} · Taker ซื้อ ${ctx.paxgTakerBuyPct.toFixed(1)}%`,
      );
    }

    const macroFilterTh = macroNotes.join(' · ') || 'สภาวะมหภาคปกติ ไม่มีข่าวแรงขวาง';

    // Default WAIT candidate if crisis / blackout
    if (ctx.blackoutActive || vixCrisis) {
      candidates.push({
        symbol: s.symbol,
        action: 'WAIT',
        setupTypeTh: 'ทับมือรอ (Macro Risk Gate)',
        entryPrice: roundToDecimals(price, spec.decimals),
        stopLoss: roundToDecimals(price - atrApprox, spec.decimals),
        takeProfit: roundToDecimals(price + atrApprox * 2, spec.decimals),
        rrRatio: 0,
        confidenceScore: 20,
        macroFilterTh,
        thesisTh: ctx.blackoutActive
          ? `งดออกไม้ชั่วคราวเพราะใกล้ประกาศตัวเลขสำคัญ (${ctx.blackoutReasonTh || 'High-Impact Event'}) ป้องกันโดนสะบัดกิน SL`
          : `VIX อยู่ที่ ${vix?.toFixed(1)} สูงเกินเกณฑ์ 30 ตลาดผันผวนแบบไร้โครงสร้าง ควรรอตลาดนิ่งก่อน`,
        invalidationTh: 'รอหลังข่าวจบและให้แท่งราคาสร้างฐานใหม่ชัดเจนก่อน',
        structureLabelTh,
        livePrice: price,
        change24hPct: s.change24hPct,
      });
      continue;
    }

    let action: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
    let setupTypeTh = 'ยังไม่เข้าจุดได้เปรียบ (Wait for Level)';
    let stopLoss = roundToDecimals(price - atrApprox, spec.decimals);
    let takeProfit = roundToDecimals(price + atrApprox * 2, spec.decimals);
    let confidenceScore = 45;
    let thesisTh = `ราคา ${s.symbol} อยู่กลางกรอบ 20 วัน (${Math.round(posIn20d * 100)}%) ยังไม่ถึงแนวรับ/แนวต้านสำคัญ จึงไม่ไล่ราคา`;
    let invalidationTh = `รอราคาย่อลงใกล้แนวรับ ${formatMt5Price(s.symbol, low20)} หรือเด้งทดสอบแนวต้าน ${formatMt5Price(s.symbol, high20)}`;

    // Setup A: Uptrend Pullback or Liquidity Sweep near 20D Support
    if (bias === 'UP' && posIn20d <= 0.72 && !(dxyUp && inverseDxy)) {
      action = 'BUY';
      setupTypeTh = 'ย่อรับตามเทรนด์ขาขึ้น (Structure Pullback BUY)';
      const structuralSl = Math.min(price - atrApprox * 0.9, Math.max(low20 - atrApprox * 0.2, price - atrApprox * 1.45));
      const slDist = Math.max(price - structuralSl, atrApprox * 0.75);
      stopLoss = roundToDecimals(price - slDist, spec.decimals);
      takeProfit = roundToDecimals(Math.max(high20 + atrApprox * 0.35, price + slDist * 2.2), spec.decimals);
      confidenceScore = vixElevated ? 64 : 74;
      if (dxyDown && inverseDxy) confidenceScore += 6;
      if (dxyUp && directDxy) confidenceScore += 6;
      if ((s.symbol === 'XAUUSD' || s.symbol === 'XAGUSD') && ctx.fredGoldBias === 'TAILWIND') confidenceScore += 5;
      if (s.symbol === 'XAUUSD' && (ctx.paxgTakerBuyPct ?? 50) >= 56) confidenceScore += 4;
      thesisTh = `โครงสร้าง 20 วันเป็นขาขึ้น (${ret20 >= 0 ? '+' : ''}${ret20.toFixed(1)}%) และราคายังไม่ไล่จุดสูงสุด จึงวางแผนซื้อรับโดยวาง SL ใต้ฐานสวิงและเป้าทำกำไรเกิน 2 เท่าของระยะเสี่ยง`;
      invalidationTh = `แผนเสียทันทีหากราคาหลุดแนวรับฐานสวิง ${formatMt5Price(s.symbol, stopLoss)}`;
    } else if (bias === 'DOWN' && posIn20d >= 0.28 && !(dxyDown && inverseDxy)) {
      action = 'SELL';
      setupTypeTh = 'เด้งขายตามเทรนด์ขาลง (Structure Rejection SELL)';
      const structuralSl = Math.max(price + atrApprox * 0.9, Math.min(high20 + atrApprox * 0.2, price + atrApprox * 1.45));
      const slDist = Math.max(structuralSl - price, atrApprox * 0.75);
      stopLoss = roundToDecimals(price + slDist, spec.decimals);
      takeProfit = roundToDecimals(Math.min(low20 - atrApprox * 0.35, price - slDist * 2.2), spec.decimals);
      confidenceScore = vixElevated ? 64 : 73;
      if (dxyUp && inverseDxy) confidenceScore += 6;
      if (dxyDown && directDxy) confidenceScore += 6;
      if ((s.symbol === 'XAUUSD' || s.symbol === 'XAGUSD') && ctx.fredGoldBias === 'HEADWIND') confidenceScore += 5;
      if (s.symbol === 'XAUUSD' && (ctx.paxgTakerBuyPct ?? 50) <= 44) confidenceScore += 4;
      thesisTh = `โครงสร้าง 20 วันเป็นขาลง (${ret20.toFixed(1)}%) จังหวะเด้งขึ้นเป็นโอกาสฝั่งขายตามเทรนด์หลัก วาง SL เหนือยอดสวิงเดิม`;
      invalidationTh = `แผนเสียทันทีหากราคาเบรกทะลุแนวต้านสวิง ${formatMt5Price(s.symbol, stopLoss)}`;
    } else if (bias === 'RANGE' && posIn20d <= 0.22 && s.change24hPct >= -rangePct * 1.2) {
      action = 'BUY';
      setupTypeTh = 'ซื้อขอบล่างกรอบสะสม (Range Liquidity Sweep BUY)';
      const slDist = Math.max(price - (low20 - atrApprox * 0.45), atrApprox * 0.7);
      stopLoss = roundToDecimals(price - slDist, spec.decimals);
      takeProfit = roundToDecimals(Math.max(low20 + span20 * 0.85, price + slDist * 2.15), spec.decimals);
      confidenceScore = 66;
      thesisTh = `ราคาลงมาทดสอบโซนขอบล่าง 20 วัน (${formatMt5Price(s.symbol, low20)}) ซึ่งเป็นจุดได้เปรียบ R:R สูงเมื่อเทียบกับขอบบนของกรอบ`;
      invalidationTh = `หลุดฐานล่าง ${formatMt5Price(s.symbol, stopLoss)} ถือว่าเบรกกรอบลงจริง ยอมคัทตามแผน`;
    } else if (bias === 'RANGE' && posIn20d >= 0.78 && s.change24hPct <= rangePct * 1.2) {
      action = 'SELL';
      setupTypeTh = 'ขายขอบบนกรอบต้าน (Range Liquidity Sweep SELL)';
      const slDist = Math.max(high20 + atrApprox * 0.45 - price, atrApprox * 0.7);
      stopLoss = roundToDecimals(price + slDist, spec.decimals);
      takeProfit = roundToDecimals(Math.min(high20 - span20 * 0.85, price - slDist * 2.15), spec.decimals);
      confidenceScore = 65;
      thesisTh = `ราคาชนโซนแนวต้าน 20 วัน (${formatMt5Price(s.symbol, high20)}) ระยะเสี่ยงแคบกว่าเป้าหมายกลับเข้ากลาง-ล่างกรอบเกิน 2 เท่า`;
      invalidationTh = `เบรกทะลุ ${formatMt5Price(s.symbol, stopLoss)} แปลว่าตลาดเลือกทางขึ้นจริง ยอมตัดขาดทุนทันที`;
    }

    // Enforce R:R >= 2.0 strictly before publishing BUY/SELL
    let rrRatio = 0;
    if (action === 'BUY' || action === 'SELL') {
      const sizing = computeMt5LotSizing({
        symbol: s.symbol,
        side: action,
        entryPrice: roundToDecimals(price, spec.decimals),
        stopLoss,
        takeProfit,
        balanceUsd: 10000,
        riskPct: 1,
      });
      rrRatio = sizing.rrRatio;
      if (!sizing.valid || rrRatio < 2.0) {
        action = 'WAIT';
        setupTypeTh = 'R:R ไม่ถึงเกณฑ์ 1:2 (คัดกรองออก)';
        confidenceScore = 38;
        thesisTh = `หลังหัก Spread จริงแล้ว R:R ได้แค่ 1:${rrRatio.toFixed(2)} ไม่คุ้มความเสี่ยงตามวินัยระบบ จึงสั่งรอ`;
      }
    }

    candidates.push({
      symbol: s.symbol,
      action,
      setupTypeTh,
      entryPrice: roundToDecimals(price, spec.decimals),
      stopLoss,
      takeProfit,
      rrRatio,
      confidenceScore: Math.min(92, confidenceScore),
      macroFilterTh,
      thesisTh,
      invalidationTh,
      structureLabelTh,
      livePrice: price,
      change24hPct: s.change24hPct,
    });
  }

  return candidates.sort((a, b) => {
    const aAct = a.action === 'WAIT' ? 0 : 1;
    const bAct = b.action === 'WAIT' ? 0 : 1;
    if (bAct !== aAct) return bAct - aAct;
    return b.confidenceScore - a.confidenceScore;
  });
}

export function summarizeMt5Performance(state: Mt5PracticeLedgerState): Mt5PerformanceSummary {
  const unrealizedPnlUsd = roundToDecimals(
    state.openTickets.reduce((sum, t) => sum + (Number.isFinite(t.unrealizedPnlUsd) ? t.unrealizedPnlUsd : 0), 0),
    2,
  );
  const equityUsd = roundToDecimals(state.balanceUsd + unrealizedPnlUsd, 2);
  const realizedPnlUsd = roundToDecimals(state.balanceUsd - state.initialBalanceUsd, 2);
  const netReturnPct =
    state.initialBalanceUsd > 0
      ? roundToDecimals(((equityUsd - state.initialBalanceUsd) / state.initialBalanceUsd) * 100, 2)
      : 0;
  const maxDrawdownPct =
    state.peakBalanceUsd > 0
      ? roundToDecimals(
          Math.max(0, ((state.peakBalanceUsd - Math.min(equityUsd, state.balanceUsd)) / state.peakBalanceUsd) * 100),
          2,
        )
      : 0;

  const closed = state.closedTickets;
  const totalClosed = closed.length;
  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let totalR = 0;
  let fastSlHits = 0;

  const symMap = new Map<Mt5Symbol, { trades: number; wins: number; losses: number; netPnl: number; sumR: number }>();

  for (const t of closed) {
    const pnl = t.realizedPnlUsd ?? 0;
    const r = t.rMultiple ?? 0;
    totalR += r;
    if (pnl > 0) {
      wins += 1;
      grossProfit += pnl;
    } else if (pnl < 0) {
      losses += 1;
      grossLoss += Math.abs(pnl);
      if (t.status === 'HIT_SL' && (t.holdHours ?? 99) < 2) fastSlHits += 1;
    }

    const row = symMap.get(t.symbol) ?? { trades: 0, wins: 0, losses: 0, netPnl: 0, sumR: 0 };
    row.trades += 1;
    if (pnl > 0) row.wins += 1;
    else if (pnl < 0) row.losses += 1;
    row.netPnl += pnl;
    row.sumR += r;
    symMap.set(t.symbol, row);
  }

  const winRatePct = totalClosed > 0 ? roundToDecimals((wins / totalClosed) * 100, 1) : 0;
  const profitFactor =
    grossLoss > 0
      ? roundToDecimals(grossProfit / grossLoss, 2)
      : grossProfit > 0
        ? 9.99
        : null;
  const avgRMultiple = totalClosed > 0 ? roundToDecimals(totalR / totalClosed, 2) : 0;
  const expectancyUsd = totalClosed > 0 ? roundToDecimals((grossProfit - grossLoss) / totalClosed, 2) : 0;

  const bySymbol: Mt5SymbolPerformance[] = Array.from(symMap.entries())
    .map(([symbol, row]) => ({
      symbol,
      trades: row.trades,
      wins: row.wins,
      losses: row.losses,
      winRatePct: row.trades > 0 ? roundToDecimals((row.wins / row.trades) * 100, 1) : 0,
      netPnlUsd: roundToDecimals(row.netPnl, 2),
      avgRMultiple: row.trades > 0 ? roundToDecimals(row.sumR / row.trades, 2) : 0,
    }))
    .sort((a, b) => b.netPnlUsd - a.netPnlUsd);

  const topLessonsTh: string[] = [];
  if (totalClosed === 0) {
    topLessonsTh.push(
      'ยังไม่มีไม้ที่ปิดจบครบวงจร — ระบบหลังบ้านกำลังเดินหน้าทดสอบแผนบนราคาสด MT5 เพื่อสะสมสถิติ Win Rate และ R-Multiple จริง',
    );
  } else {
    if (fastSlHits >= 2) {
      topLessonsTh.push(
        `พบโดน SL ไวภายใน < 2 ชม. จำนวน ${fastSlHits} ไม้ — ควรขยายระยะ Stop Loss ให้พ้นสวิงจริงและหลีกเลี่ยงการเข้าไล่ราคา`,
      );
    }
    const worst = bySymbol[bySymbol.length - 1];
    if (worst && worst.trades >= 2 && worst.netPnlUsd < 0) {
      topLessonsTh.push(
        `คู่ ${worst.symbol} ขาดทุนสะสม $${worst.netPnlUsd.toFixed(2)} (Win Rate ${worst.winRatePct}%) — ควรเพิ่มเงื่อนไขยืนยันโครงสร้างหรือลด Lot เฉพาะคู่นี้`,
      );
    }
    const best = bySymbol[0];
    if (best && best.trades >= 2 && best.netPnlUsd > 0) {
      topLessonsTh.push(
        `คู่ ${best.symbol} ทำผลงานเด่น +$${best.netPnlUsd.toFixed(2)} (เฉลี่ย ${best.avgRMultiple >= 0 ? '+' : ''}${best.avgRMultiple}R) — แนวทางโครงสร้างราคากับคู่นี้ได้ผลดี`,
      );
    }
    if (avgRMultiple < 0) {
      topLessonsTh.push(
        `ค่าเฉลี่ยต่อไม้ยังติดลบ (${avgRMultiple}R) — เข้มงวดเกณฑ์ R:R ≥ 1:2 และงดเข้าไม้ช่วงตลาดแกว่งไร้ทิศทาง`,
      );
    } else if (avgRMultiple >= 0.35) {
      topLessonsTh.push(
        `ค่าคาดหวังต่อไม้เป็นบวกชัดเจน (${avgRMultiple >= 0 ? '+' : ''}${avgRMultiple}R / Expectancy $${expectancyUsd.toFixed(2)}) — รักษาวินัยเสี่ยงคงที่ ${state.defaultRiskPct}% ต่อไป`,
      );
    }
  }

  // Pull up to 3 most recent concrete closed lessons
  for (const t of closed.slice(0, 3)) {
    if (t.lessonTh) {
      topLessonsTh.push(`[${t.symbol} ${t.side} · ${t.status}] ${t.lessonTh}`);
    }
  }

  const reflectionLines = [
    `- **บัญชีซ้อม MT5 (Server Forward-Test)**: Balance $${balanceFormatted(state.balanceUsd)} | Equity $${balanceFormatted(equityUsd)} (${netReturnPct >= 0 ? '+' : ''}${netReturnPct}%) | Max DD ${maxDrawdownPct}%`,
    `- **สถิติปิดไม้จริง**: ปิดแล้ว ${totalClosed} ไม้ (ชนะ ${wins} / แพ้ ${losses} · Win Rate ${winRatePct}%) | Profit Factor: ${profitFactor == null ? 'รอข้อมูล' : profitFactor} | Avg R: ${avgRMultiple >= 0 ? '+' : ''}${avgRMultiple}R`,
    `- **ไม้ที่เปิดค้างอยู่ (${state.openTickets.length} ไม้)**: ${
      state.openTickets.length === 0
        ? 'ไม่มี (พอร์ตว่างพร้อมรับจังหวะใหม่)'
        : state.openTickets
            .map(
              (t) =>
                `${t.side} ${t.symbol} ${t.lots}L @${formatMt5Price(t.symbol, t.entryPrice)} (SL ${formatMt5Price(t.symbol, t.stopLoss)} / TP ${formatMt5Price(t.symbol, t.takeProfit)} | ลอย ${t.unrealizedPnlUsd >= 0 ? '+' : ''}$${t.unrealizedPnlUsd.toFixed(2)})`,
            )
            .join('; ')
    }`,
    `- **บทเรียนที่ระบบสรุปไว้ให้ Gemini นำไปปรับปรุงแผนรอบนี้**:`,
    ...topLessonsTh.slice(0, 4).map((l) => `  - ${l}`),
  ];

  return {
    initialBalanceUsd: state.initialBalanceUsd,
    balanceUsd: state.balanceUsd,
    equityUsd,
    unrealizedPnlUsd,
    realizedPnlUsd,
    netReturnPct,
    maxDrawdownPct,
    openCount: state.openTickets.length,
    totalClosed,
    wins,
    losses,
    winRatePct,
    profitFactor,
    avgRMultiple,
    expectancyUsd,
    bySymbol,
    topLessonsTh: topLessonsTh.slice(0, 6),
    reflectionForGeminiTh: reflectionLines.join('\n'),
  };
}

function balanceFormatted(v: number): string {
  return Number.isFinite(v)
    ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
}
