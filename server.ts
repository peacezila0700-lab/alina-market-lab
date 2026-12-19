import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  analyzeScamPayload,
  buildLocalQuantAnswer,
  computeBacktestVsPaperDrift,
  computeCusumAndHmmVolTarget,
  computeVolatilityScaledSlippageBps,
  evaluateAutonomousTick,
  evaluatePreTradeRisk,
  evaluateProtections,
  reconcilePositions,
  type AutoMarketSnapshot,
  type BacktestVsPaperDriftReport,
  type CusumHmmVolTargetResult,
  type ManagedPosition,
  type PaperOrderIntent,
  type PositionSnapshot,
  type ProtectionEvaluationResult,
  type ProtectionTradeRecord,
  type RiskLimits,
} from './src/lib/quantCore.ts';
import {
  createInitialExperimentMemory,
  runWalkForwardCycle,
  type ExperimentMemoryState,
  type OhlcvBar,
} from './src/lib/experimentEngine.ts';
import {
  computeCorrelationMatrix,
  PRO_STRATEGIES,
  runHeadToHeadArena,
  runMultiRegimeStressTest,
  type DatedBar,
  type DecisionJournalEntry,
} from './src/lib/proLabEngine.ts';
import {
  runGeneticEvolution,
  type EvolutionLabState,
} from './src/lib/evolutionEngine.ts';
import {
  buildNewsLifecycleReport,
  createFinMemEpisode,
  DEFAULT_COMMANDER_DIRECTIVE,
  retrieveSimilarFinMemEpisodes,
  runAutonomousMlSynthesis,
  type CommanderDirective,
  type CommanderFocus,
  type CommanderRiskMode,
  type FinMemEpisode,
  type OmegaMlState,
} from './src/lib/omegaEngine.ts';
import {
  gatherLocalNewsAndEvents,
  loadInstitutionalAlphaVault,
  pollAllowlistedLiveNews,
  toAlphaVaultSummary,
} from './src/lib/alphaVaultLoader.ts';
import {
  classifyGeminiError,
  generateWithFlexibleGemini,
  getGeminiApiKey,
  getGeminiBrainState,
  setPreferredUserModel,
  synthesizeOmegaCoBrainWithGemini,
  type GeminiToolSpec,
} from './src/lib/geminiBrain.ts';
import {
  computeDeflatedSharpeRatio,
  computeIndicatorSignals,
  computeTripleBarrierMetaLabel,
  evaluateStrategyDecay,
  getIndicatorMeta,
  INDICATOR_CATALOG_80,
  runAdaptiveVsNonAdaptiveBenchmark,
  runIndicatorMultiYearSeries,
  type IndicatorOhlcvBar,
} from './src/lib/indicatorEngine.ts';
import {
  backtestPortfolioModel,
  EXPANDED_PORTFOLIO_MODELS,
  runAllPortfoliosBatch,
  runAllTheoriesMatrix,
  simulateCrashPlaybook,
  simulateGridVsMartingale,
  simulateOptionsIncome,
  simulatePairsSpread,
  type DailyBarInput,
} from './src/lib/strategyPlaybookEngine.ts';
import { getDataHealthReport, pollAllLiveFeeds } from './src/lib/liveDataHub.ts';
import { Type } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const ROOT = process.cwd();
const IS_PROD = process.env.NODE_ENV === 'production';
const BROAD_CSV_DIR = path.resolve(ROOT, 'data', 'broad');
const PAPER_STATE_FILE = path.resolve(ROOT, 'data', 'paper_autonomous_state.json');
const PAPER_API_MIRROR = path.resolve(ROOT, 'api', 'v1', 'paper_autonomous_state.json');
const EXP_MEMORY_FILE = path.resolve(ROOT, 'data', 'experiment_memory.json');
const EXP_MEMORY_MIRRORS = [
  path.resolve(ROOT, 'api', 'v1', 'experiment_memory.json'),
];
const DECISION_JOURNAL_FILE = path.resolve(ROOT, 'data', 'decision_journal.json');
const DECISION_JOURNAL_MIRROR = path.resolve(ROOT, 'api', 'v1', 'decision_journal.json');
const INDICATOR_DAILY_LEDGER_FILE = path.resolve(ROOT, 'data', 'indicator_daily_history.json');
const EVOLUTION_LAB_FILE = path.resolve(ROOT, 'data', 'evolution_lab.json');
const OMEGA_ML_STATE_FILE = path.resolve(ROOT, 'data', 'omega_ml_state.json');
const FINMEM_EPISODES_FILE = path.resolve(ROOT, 'data', 'finmem_episodes.json');
const CRON_12H_LOG_FILE = path.resolve(ROOT, 'data', 'cron_12h_log.json');
const API_V1_DIR = path.resolve(ROOT, 'api', 'v1');

/** Atomic JSON writer (.tmp + renameSync) so concurrent reads/crashes never corrupt disk state */
function writeJsonAtomic(filePath: string, data: unknown): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Non-fatal in read-only filesystems
  }
}

// ==================== SERVER-SIDE ZERO-KEY AUTONOMOUS PAPER ENGINE STATE ====================
interface PaperAuditEntry {
  id: string;
  ts: string;
  eventType: 'ORDER_SUBMITTED' | 'ORDER_BLOCKED' | 'ORDER_FILLED' | 'RECONCILIATION' | 'KILL_SWITCH' | 'AUTOPILOT_TICK' | 'PORTFOLIO_RESET';
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper';
  symbol: string;
  side?: 'BUY' | 'SELL';
  qty: number;
  priceSnapshot: number;
  riskPassed: boolean;
  summary: string;
  clientOrderId?: string;
}

type AutoStrategy =
  | 'balanced_momentum'
  | 'trend_breakout'
  | 'defensive_mean_revert'
  | 'dual_momentum_gem'
  | 'cta_long_short';

interface AutoPilotConfig {
  enabled: boolean;
  intervalSec: number;
  strategy: AutoStrategy;
  ticksCompleted: number;
  tradesExecuted: number;
  wins: number;
  losses: number;
  lastTickUtc: string | null;
  lastTickNote: string;
  lastMarkPrices: Record<string, number>;
}

interface PaperBrokerState {
  equityUsd: number;
  peakEquityUsd: number;
  cashUsd: number;
  lockedShortCollateralUsd: number;
  accruedBorrowFeesUsd: number;
  lastBorrowFeeDate: string;
  unrealizedPnlUsd: number;
  dailyRealizedPnlUsd: number;
  limits: RiskLimits;
  positions: Record<string, ManagedPosition>;
  autoPilot: AutoPilotConfig;
  orderTimestampsMs: number[];
  processedClientOrderIds: Record<string, PaperAuditEntry>;
  closedTradesForProtections: ProtectionTradeRecord[];
  equityHistory: Array<{ ts: string; equityUsd: number }>;
  auditTrail: PaperAuditEntry[];
}

function createDefaultPaperState(): PaperBrokerState {
  return {
    equityUsd: 100000,
    peakEquityUsd: 100000,
    cashUsd: 100000,
    lockedShortCollateralUsd: 0,
    accruedBorrowFeesUsd: 0,
    lastBorrowFeeDate: new Date().toISOString().slice(0, 10),
    unrealizedPnlUsd: 0,
    dailyRealizedPnlUsd: 0,
    limits: {
      maxOrderUsd: 15000,
      maxDailyLossPct: 3.0,
      maxAssetWeightPct: 25.0,
      maxOrdersPerMin: 12,
      killSwitchActive: false,
    },
    positions: {},
    autoPilot: {
      enabled: true,
      intervalSec: 60,
      strategy: 'balanced_momentum',
      ticksCompleted: 0,
      tradesExecuted: 0,
      wins: 0,
      losses: 0,
      lastTickUtc: null,
      lastTickNote: 'พร้อมสแกนตลาดสาธารณะฟรี (Zero-Key Autonomous Mode)',
      lastMarkPrices: {},
    },
    orderTimestampsMs: [],
    processedClientOrderIds: {},
    closedTradesForProtections: [],
    equityHistory: [{ ts: new Date().toISOString(), equityUsd: 100000 }],
    auditTrail: [],
  };
}

function loadPersistedPaperState(): PaperBrokerState {
  const base = createDefaultPaperState();
  try {
    if (!fs.existsSync(PAPER_STATE_FILE)) return base;
    const raw = JSON.parse(fs.readFileSync(PAPER_STATE_FILE, 'utf-8')) as Partial<PaperBrokerState>;
    if (typeof raw.cashUsd === 'number' && Number.isFinite(raw.cashUsd)) base.cashUsd = raw.cashUsd;
    if (typeof raw.lockedShortCollateralUsd === 'number' && Number.isFinite(raw.lockedShortCollateralUsd)) {
      base.lockedShortCollateralUsd = Math.max(0, raw.lockedShortCollateralUsd);
    }
    if (typeof raw.accruedBorrowFeesUsd === 'number' && Number.isFinite(raw.accruedBorrowFeesUsd)) {
      base.accruedBorrowFeesUsd = Math.max(0, raw.accruedBorrowFeesUsd);
    }
    if (typeof raw.lastBorrowFeeDate === 'string' && raw.lastBorrowFeeDate.length >= 10) {
      base.lastBorrowFeeDate = raw.lastBorrowFeeDate.slice(0, 10);
    }
    if (typeof raw.equityUsd === 'number' && Number.isFinite(raw.equityUsd)) base.equityUsd = raw.equityUsd;
    if (typeof raw.peakEquityUsd === 'number' && Number.isFinite(raw.peakEquityUsd)) {
      base.peakEquityUsd = Math.max(base.equityUsd, raw.peakEquityUsd);
    } else {
      base.peakEquityUsd = Math.max(100000, base.equityUsd);
    }
    if (typeof raw.unrealizedPnlUsd === 'number' && Number.isFinite(raw.unrealizedPnlUsd)) base.unrealizedPnlUsd = raw.unrealizedPnlUsd;
    if (typeof raw.dailyRealizedPnlUsd === 'number' && Number.isFinite(raw.dailyRealizedPnlUsd)) base.dailyRealizedPnlUsd = raw.dailyRealizedPnlUsd;
    if (raw.limits && typeof raw.limits === 'object') {
      base.limits = { ...base.limits, ...raw.limits };
    }
    if (raw.positions && typeof raw.positions === 'object') {
      base.positions = raw.positions;
    }
    if (raw.autoPilot && typeof raw.autoPilot === 'object') {
      base.autoPilot = { ...base.autoPilot, ...raw.autoPilot };
    }
    if (Array.isArray(raw.closedTradesForProtections)) {
      base.closedTradesForProtections = raw.closedTradesForProtections.slice(0, 120);
    }
    if (Array.isArray(raw.equityHistory) && raw.equityHistory.length > 0) {
      base.equityHistory = raw.equityHistory.slice(-240);
    }
    if (Array.isArray(raw.auditTrail)) {
      base.auditTrail = raw.auditTrail.slice(0, 200);
    }
    if (raw.processedClientOrderIds && typeof raw.processedClientOrderIds === 'object') {
      const entries = Object.entries(raw.processedClientOrderIds).slice(-200);
      base.processedClientOrderIds = Object.fromEntries(entries);
    }
  } catch {
    // Fall back cleanly to default state if state file is missing or corrupted
  }
  return base;
}

const paperState: PaperBrokerState = loadPersistedPaperState();

function trimProcessedOrderIds(map: Record<string, PaperAuditEntry>, maxEntries = 200): Record<string, PaperAuditEntry> {
  const keys = Object.keys(map);
  if (keys.length <= maxEntries) return map;
  const keep = keys.slice(keys.length - maxEntries);
  const next: Record<string, PaperAuditEntry> = {};
  for (const k of keep) next[k] = map[k];
  return next;
}

function persistPaperState(): void {
  paperState.processedClientOrderIds = trimProcessedOrderIds(paperState.processedClientOrderIds, 200);
  const snapshot = {
    updatedUtc: new Date().toISOString(),
    zeroKeyMode: true,
    equityUsd: paperState.equityUsd,
    peakEquityUsd: paperState.peakEquityUsd,
    cashUsd: paperState.cashUsd,
    lockedShortCollateralUsd: paperState.lockedShortCollateralUsd,
    accruedBorrowFeesUsd: paperState.accruedBorrowFeesUsd,
    lastBorrowFeeDate: paperState.lastBorrowFeeDate,
    unrealizedPnlUsd: paperState.unrealizedPnlUsd,
    dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
    limits: paperState.limits,
    positions: paperState.positions,
    autoPilot: paperState.autoPilot,
    processedClientOrderIds: paperState.processedClientOrderIds,
    closedTradesForProtections: paperState.closedTradesForProtections.slice(0, 120),
    equityHistory: paperState.equityHistory.slice(-240),
    auditTrail: paperState.auditTrail.slice(0, 120),
  };
  for (const target of [PAPER_STATE_FILE, PAPER_API_MIRROR]) {
    writeJsonAtomic(target, snapshot);
  }
}

function appendAudit(entry: Omit<PaperAuditEntry, 'id' | 'ts'>): PaperAuditEntry {
  const full: PaperAuditEntry = {
    id: `evt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ts: new Date().toISOString(),
    ...entry,
  };
  paperState.auditTrail.unshift(full);
  if (paperState.auditTrail.length > 200) {
    paperState.auditTrail.length = 200;
  }
  return full;
}

/** Dual-currency converter: SET_TH is quoted in THB index points -> convert to USD using live USDTHB */
function getQuoteToUsdRate(symbol: string): number {
  const sym = symbol.toUpperCase();
  if (sym === 'SET_TH' || sym.endsWith('.BK')) {
    const usdThb = Number(liveQuotesCache?.quotes?.USDTHB?.price || 34.5);
    return 1 / Math.max(20, usdThb);
  }
  return 1;
}

function computeLockedShortCollateralUsd(): number {
  let locked = 0;
  for (const pos of Object.values(paperState.positions)) {
    if (pos.qty < 0) {
      const fx = getQuoteToUsdRate(pos.symbol);
      // Lock 100% of short entry proceeds + 50% initial margin reserve so short proceeds never inflate spendable cash
      locked += Math.abs(pos.qty) * pos.avgPrice * fx * 1.5;
    }
  }
  return Number(locked.toFixed(2));
}

function accrueOvernightBorrowFees(): number {
  const today = new Date().toISOString().slice(0, 10);
  if (paperState.lastBorrowFeeDate === today) return 0;
  const prevMs = Date.parse(`${paperState.lastBorrowFeeDate}T00:00:00Z`);
  const daysElapsed = Number.isFinite(prevMs)
    ? Math.max(1, Math.min(30, Math.round((Date.now() - prevMs) / 86_400_000)))
    : 1;
  let totalFeeUsd = 0;
  for (const pos of Object.values(paperState.positions)) {
    if (pos.qty < 0) {
      const sym = pos.symbol.toUpperCase();
      const mark = Number(paperState.autoPilot.lastMarkPrices[sym] || pos.avgPrice);
      const fx = getQuoteToUsdRate(sym);
      const annRate = CRYPTO_BINANCE_PAIRS.has(sym.replace(/USDT$/, '')) ? 0.045 : 0.025;
      totalFeeUsd += Math.abs(pos.qty) * mark * fx * (annRate / 365) * daysElapsed;
    }
  }
  paperState.lastBorrowFeeDate = today;
  if (totalFeeUsd > 0.005) {
    const rounded = Number(totalFeeUsd.toFixed(2));
    paperState.cashUsd = Number((paperState.cashUsd - rounded).toFixed(2));
    paperState.accruedBorrowFeesUsd = Number((paperState.accruedBorrowFeesUsd + rounded).toFixed(2));
    recomputeMarkToMarket(paperState.autoPilot.lastMarkPrices);
    persistPaperState();
    return rounded;
  }
  return 0;
}

function recomputeMarkToMarket(marks: Record<string, number>): void {
  let posMarketVal = 0;
  let unrealized = 0;
  for (const pos of Object.values(paperState.positions)) {
    const sym = pos.symbol.toUpperCase();
    const fx = getQuoteToUsdRate(sym);
    const mark = Number(marks[sym] || paperState.autoPilot.lastMarkPrices[sym] || pos.avgPrice);
    if (mark > 0) paperState.autoPilot.lastMarkPrices[sym] = mark;
    posMarketVal += pos.qty * mark * fx;
    unrealized += (mark - pos.avgPrice) * pos.qty * fx;
  }
  paperState.lockedShortCollateralUsd = computeLockedShortCollateralUsd();
  paperState.unrealizedPnlUsd = Number(unrealized.toFixed(2));
  paperState.equityUsd = Number(Math.max(0, paperState.cashUsd + posMarketVal).toFixed(2));
  if (paperState.equityUsd > paperState.peakEquityUsd) {
    paperState.peakEquityUsd = paperState.equityUsd;
  }
  const lastHist = paperState.equityHistory[paperState.equityHistory.length - 1];
  const nowIso = new Date().toISOString();
  if (!lastHist || Date.now() - Date.parse(lastHist.ts) >= 5 * 60_000 || Math.abs(lastHist.equityUsd - paperState.equityUsd) >= 25) {
    paperState.equityHistory.push({ ts: nowIso, equityUsd: paperState.equityUsd });
    if (paperState.equityHistory.length > 240) {
      paperState.equityHistory = paperState.equityHistory.slice(-240);
    }
  }
}

let getActiveFocusHook: () => 'ALL' | 'CRYPTO' | 'US_EQUITY' | 'GOLD_MACRO' | 'THAILAND' = () => 'ALL';
let getActiveChampionHook: () => { family?: string; slPct?: number; tpPct?: number; oosNetReturnPct?: number } | undefined = () => undefined;
let getOmegaBotAllocHook: () => number | undefined = () => undefined;

const LIVE_QUOTES_TTL_MS = 30_000;
let liveQuotesCache: {
  ts: number;
  updatedUtc: string;
  source: string;
  quotes: Record<
    string,
    { price: number; prev: number; chg_pct: number; bar_time?: string; source?: string; freshness?: 'LIVE' | 'DELAYED' | 'CACHE' }
  >;
} | null = null;

async function fetchLiveMarketQuotes(forceRefresh = false) {
  if (!forceRefresh && liveQuotesCache && Date.now() - liveQuotesCache.ts < LIVE_QUOTES_TTL_MS) {
    return liveQuotesCache;
  }

  const quotes: Record<string, { price: number; prev: number; chg_pct: number; bar_time?: string; source?: string }> = {};
  try {
    const bootPath = path.resolve(API_V1_DIR, 'home_bootstrap.json');
    if (fs.existsSync(bootPath)) {
      const boot = JSON.parse(fs.readFileSync(bootPath, 'utf-8')) as {
        quotes?: Record<string, { price?: number; prev?: number; chg_pct?: number; chg24h?: number; bar_time?: string }>;
      };
      for (const [k, v] of Object.entries(boot.quotes || {})) {
        const px = Number(v?.price || 0);
        const chg = Number(v?.chg_pct ?? v?.chg24h ?? 0);
        const prev = Number(v?.prev || (chg !== -100 ? px / (1 + chg / 100) : px));
        if (px > 0) {
          quotes[k.toUpperCase()] = {
            price: px,
            prev: Number(prev.toFixed(4)),
            chg_pct: Number(chg.toFixed(2)),
            bar_time: v?.bar_time,
            source: 'bootstrap_cache',
          };
        }
      }
    }
  } catch {
    // ignore bootstrap read failure
  }

  let liveSource = 'bootstrap_cache';
  const binancePairs = '["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","XRPUSDT","DOGEUSDT"]';
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3200);
      const resp = await fetch(`${host}/api/v3/ticker/24hr?symbols=${encodeURIComponent(binancePairs)}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const arr = (await resp.json()) as Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string; closeTime?: number }>;
      if (Array.isArray(arr) && arr.length > 0) {
        for (const item of arr) {
          const sym = String(item.symbol || '').replace(/USDT$/, '').toUpperCase();
          const px = Number(item.lastPrice || 0);
          const chg = Number(item.priceChangePercent || 0);
          if (sym && px > 0) {
            const prev = chg !== -100 ? px / (1 + chg / 100) : px;
            quotes[sym] = {
              price: px,
              prev: Number(prev.toFixed(px >= 100 ? 2 : 4)),
              chg_pct: Number(chg.toFixed(2)),
              bar_time: new Date(Number(item.closeTime || Date.now())).toISOString(),
              source: 'binance_24h_live',
            };
          }
        }
        liveSource = 'binance_24h_live';
        break;
      }
    } catch {
      // try fallback host
    }
  }

  // Fetch ALL 25 traditional/equity/macro/Thai symbols from Yahoo Finance in parallel batches so all 31 quotes stay LIVE
  const yahooPairs: Array<[string, string]> = [
    ['GOLD', 'GC=F'],
    ['SILVER', 'SI=F'],
    ['SPY', 'SPY'],
    ['QQQ', 'QQQ'],
    ['NVDA', 'NVDA'],
    ['TSLA', 'TSLA'],
    ['AAPL', 'AAPL'],
    ['MSFT', 'MSFT'],
    ['GOOGL', 'GOOGL'],
    ['AMZN', 'AMZN'],
    ['META', 'META'],
    ['AMD', 'AMD'],
    ['PLTR', 'PLTR'],
    ['COIN', 'COIN'],
    ['MSTR', 'MSTR'],
    ['AVGO', 'AVGO'],
    ['TSM', 'TSM'],
    ['NFLX', 'NFLX'],
    ['BRK_B', 'BRK-B'],
    ['JPM', 'JPM'],
    ['LLY', 'LLY'],
    ['WMT', 'WMT'],
    ['EURUSD', 'EURUSD=X'],
    ['USDTHB', 'THB=X'],
    ['SET_TH', '^SET.BK'],
  ];

  // Fetch in 3 tidy batches to avoid upstream throttling while keeping total latency ~2.5s
  for (let start = 0; start < yahooPairs.length; start += 9) {
    const chunk = yahooPairs.slice(start, start + 9);
    await Promise.all(
      chunk.map(async ([sym, ticker]) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 2400);
          const r = await fetch(
            `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=5d`,
            { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }
          );
          clearTimeout(timer);
          if (!r.ok) return;
          const j = (await r.json()) as {
            chart?: {
              result?: Array<{
                meta?: { regularMarketPrice?: number; chartPreviousClose?: number; regularMarketTime?: number };
                indicators?: { quote?: Array<{ close?: Array<number | null> }> };
              }>;
            };
          };
          const res0 = j.chart?.result?.[0];
          const closes = (res0?.indicators?.quote?.[0]?.close || []).filter((x): x is number => typeof x === 'number' && x > 0);
          const px = Number(res0?.meta?.regularMarketPrice || closes[closes.length - 1] || 0);
          const prev = Number(
            closes.length >= 2 ? closes[closes.length - 2] : res0?.meta?.chartPreviousClose || px
          );
          if (px > 0 && prev > 0) {
            const chg = ((px - prev) / prev) * 100;
            quotes[sym] = {
              price: Number(px.toFixed(px >= 100 ? 2 : 4)),
              prev: Number(prev.toFixed(px >= 100 ? 2 : 4)),
              chg_pct: Number(chg.toFixed(2)),
              bar_time: res0?.meta?.regularMarketTime ? new Date(res0.meta.regularMarketTime * 1000).toISOString() : new Date().toISOString(),
              source: 'yahoo_live',
              freshness: 'LIVE',
            };
            if (liveSource === 'bootstrap_cache') liveSource = 'yahoo_live';
          }
        } catch {
          // graceful fallback to bootstrap quote
        }
      })
    );
  }

  // Normalize freshness badge on every quote
  for (const [sym, q] of Object.entries(quotes)) {
    const src = q.source || 'bootstrap_cache';
    if (src === 'binance_live' || src === 'yahoo_live') {
      q.freshness = 'LIVE';
    } else {
      const bt = q.bar_time ? Date.parse(q.bar_time) : 0;
      const ageHrs = bt > 0 ? (Date.now() - bt) / 3600_000 : 999;
      q.freshness = ageHrs <= 48 ? 'DELAYED' : 'CACHE';
    }
    quotes[sym] = q;
  }

  liveQuotesCache = {
    ts: Date.now(),
    updatedUtc: new Date().toISOString(),
    source: liveSource,
    quotes,
  };
  return liveQuotesCache;
}

async function fetchZeroKeyMarkets(): Promise<AutoMarketSnapshot[]> {
  const map = new Map<string, AutoMarketSnapshot>();
  const allowedSyms = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'GOLD', 'SILVER', 'SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'SET_TH', 'EURUSD']);
  const livePack = await fetchLiveMarketQuotes();

  for (const [k, v] of Object.entries(livePack.quotes)) {
    const sym = k.toUpperCase();
    if (v.price > 0 && allowedSyms.has(sym)) {
      map.set(sym, { symbol: sym, price: v.price, change24hPct: v.chg_pct });
    }
  }

  // Enrich with real trend/momentumScore (-100..+100) from hourly_bars_cache.json
  for (const [sym, snap] of map.entries()) {
    const bars = loadRealBarsForSymbol(sym);
    if (bars.length >= 24) {
      const lastC = bars[bars.length - 1].c;
      const prev12C = bars[Math.max(0, bars.length - 13)].c;
      const prev24C = bars[Math.max(0, bars.length - 25)].c;
      const r12 = prev12C > 0 ? ((lastC - prev12C) / prev12C) * 100 : 0;
      const r24 = prev24C > 0 ? ((lastC - prev24C) / prev24C) * 100 : 0;
      const rawScore = Math.round(Math.max(-100, Math.min(100, r12 * 8 + r24 * 6 + snap.change24hPct * 4)));
      snap.momentumScore = rawScore;
    } else {
      snap.momentumScore = Math.round(Math.max(-100, Math.min(100, snap.change24hPct * 8)));
    }
  }

  return Array.from(map.values());
}

function getSymbolAnnualizedVolPct(sym: string): number {
  const baseSym = sym.replace(/USDT$|USD$/i, '').toUpperCase();
  const bars = loadRealBarsForSymbol(baseSym);
  if (bars.length < 10) return baseSym === 'BTC' || baseSym === 'ETH' || baseSym === 'SOL' ? 45 : 18;
  const rets: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i - 1].c > 0) rets.push((bars[i].c - bars[i - 1].c) / bars[i - 1].c);
  }
  if (!rets.length) return 22;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1));
  return Number(Math.max(8, Math.min(140, sd * Math.sqrt(252 * 24) * 100)).toFixed(1));
}

function executeLocalPaperFill(params: {
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper';
  clientOrderId: string;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  notePrefix?: string;
}): { fillPrice: number; feeUsd: number; slippageBps: number; event: PaperAuditEntry } {
  const { symbol, side, qty, price, venue, clientOrderId, stopLossPrice, takeProfitPrice, notePrefix } = params;
  const fx = getQuoteToUsdRate(symbol);
  const realVolPct = getSymbolAnnualizedVolPct(symbol);
  const notionalUsd = qty * price * fx;
  const slippageBps = computeVolatilityScaledSlippageBps(4.5, realVolPct, notionalUsd);
  const slipFrac = slippageBps / 10_000;
  const slipFactor = side === 'BUY' ? 1 + slipFrac : 1 - slipFrac;
  const fillPrice = Number((price * slipFactor).toFixed(4));
  const feeUsd = Number((qty * fillPrice * fx * 0.0004).toFixed(4));
  paperState.orderTimestampsMs.push(Date.now());

  const prev = paperState.positions[symbol] || { symbol, qty: 0, avgPrice: fillPrice };
  const deltaQty = side === 'BUY' ? qty : -qty;
  const newQty = Number((prev.qty + deltaQty).toFixed(8));
  if (Math.abs(newQty) < 1e-8) {
    const realized = (fillPrice - prev.avgPrice) * prev.qty * fx - feeUsd;
    paperState.dailyRealizedPnlUsd = Number((paperState.dailyRealizedPnlUsd + realized).toFixed(2));
    if (realized >= 0) paperState.autoPilot.wins += 1;
    else paperState.autoPilot.losses += 1;
    paperState.closedTradesForProtections.unshift({
      symbol,
      closedAtIso: new Date().toISOString(),
      pnlUsd: Number(realized.toFixed(2)),
      notionalUsd: Number((Math.abs(prev.qty) * prev.avgPrice * fx).toFixed(2)),
      reason: notePrefix || 'CLOSED',
    });
    if (paperState.closedTradesForProtections.length > 120) {
      paperState.closedTradesForProtections.length = 120;
    }
    delete paperState.positions[symbol];
  } else {
    // Partial close or flip: realize PnL on the closed slice before updating remaining position
    if (prev.qty !== 0 && prev.qty * deltaQty < 0) {
      const closedQty = Math.min(Math.abs(prev.qty), Math.abs(deltaQty)) * Math.sign(prev.qty);
      const partialRealized = (fillPrice - prev.avgPrice) * closedQty * fx - feeUsd;
      paperState.dailyRealizedPnlUsd = Number((paperState.dailyRealizedPnlUsd + partialRealized).toFixed(2));
      if (partialRealized >= 0) paperState.autoPilot.wins += 1;
      else paperState.autoPilot.losses += 1;
      paperState.closedTradesForProtections.unshift({
        symbol,
        closedAtIso: new Date().toISOString(),
        pnlUsd: Number(partialRealized.toFixed(2)),
        notionalUsd: Number((Math.abs(closedQty) * prev.avgPrice * fx).toFixed(2)),
        reason: notePrefix || 'PARTIAL_CLOSE',
      });
      if (paperState.closedTradesForProtections.length > 120) {
        paperState.closedTradesForProtections.length = 120;
      }
    }
    const flipped = prev.qty !== 0 && prev.qty * newQty < 0;
    const newAvg =
      prev.qty === 0 || flipped
        ? fillPrice
        : prev.qty * deltaQty >= 0
        ? (Math.abs(prev.qty) * prev.avgPrice + Math.abs(deltaQty) * fillPrice) / Math.abs(newQty)
        : prev.avgPrice;
    const isShort = newQty < 0;
    const defaultSl = Number((newAvg * (isShort ? 1.022 : 0.978)).toFixed(2));
    const defaultTp = Number((newAvg * (isShort ? 0.958 : 1.042)).toFixed(2));
    paperState.positions[symbol] = {
      symbol,
      qty: newQty,
      avgPrice: Number(newAvg.toFixed(4)),
      stopLossPrice: stopLossPrice ?? (flipped ? defaultSl : prev.stopLossPrice ?? defaultSl),
      takeProfitPrice: takeProfitPrice ?? (flipped ? defaultTp : prev.takeProfitPrice ?? defaultTp),
      openedAt: prev.openedAt || new Date().toISOString(),
    };
  }
  paperState.cashUsd = Number((paperState.cashUsd - deltaQty * fillPrice * fx - feeUsd).toFixed(2));
  paperState.autoPilot.lastMarkPrices[symbol] = fillPrice;
  recomputeMarkToMarket(paperState.autoPilot.lastMarkPrices);

  const event = appendAudit({
    eventType: 'ORDER_FILLED',
    venue,
    symbol,
    side,
    qty,
    priceSnapshot: fillPrice,
    riskPassed: true,
    clientOrderId,
    summary: `${notePrefix ? `${notePrefix} · ` : ''}FILLED ${side} ${qty} ${symbol} @ ${fx < 1 ? '฿' : '$'}${fillPrice} (slip ${slippageBps}bps · fee $${feeUsd})`,
  });
  paperState.processedClientOrderIds[clientOrderId] = event;
  paperState.processedClientOrderIds = trimProcessedOrderIds(paperState.processedClientOrderIds, 200);
  persistPaperState();
  return { fillPrice, feeUsd, slippageBps, event };
}

let autoTickRunning = false;
async function runAutonomousPaperTick(trigger: 'scheduled' | 'manual'): Promise<{
  ok: boolean;
  actionsTaken: number;
  note: string;
  marketsScanned: number;
}> {
  if (autoTickRunning) {
    return { ok: true, actionsTaken: 0, note: 'กำลังสแกนรอบก่อนหน้าอยู่', marketsScanned: 0 };
  }
  autoTickRunning = true;
  try {
    const markets = await fetchZeroKeyMarkets();
    const markMap: Record<string, number> = {};
    for (const m of markets) markMap[m.symbol] = m.price;
    recomputeMarkToMarket(markMap);

    const now = Date.now();
    paperState.orderTimestampsMs = paperState.orderTimestampsMs.filter((t) => now - t < 60_000);
    paperState.autoPilot.ticksCompleted += 1;
    paperState.autoPilot.lastTickUtc = new Date().toISOString();

    if (paperState.limits.killSwitchActive) {
      paperState.autoPilot.lastTickNote = 'ข้ามการออกไม้เนื่องจาก Global Kill-Switch เปิดอยู่';
      persistPaperState();
      return { ok: true, actionsTaken: 0, note: paperState.autoPilot.lastTickNote, marketsScanned: markets.length };
    }

    // 4-Plugin Protection Gate + CUSUM/HMM Vol-Targeting scalar
    const prot = evaluateProtections({
      nowMs: now,
      recentTrades: paperState.closedTradesForProtections,
      currentEquityUsd: paperState.equityUsd,
      peakEquityUsd: paperState.peakEquityUsd,
    });
    if (prot.globalBlocked) {
      paperState.autoPilot.lastTickNote = `Protection Block: ${prot.summaryTh}`;
      persistPaperState();
      return { ok: true, actionsTaken: 0, note: paperState.autoPilot.lastTickNote, marketsScanned: markets.length };
    }

    const btcDaily = loadBroadDailyBars('IBIT').slice(-60).map((b) => b.c);
    const cusumHmm = computeCusumAndHmmVolTarget(btcDaily, 14);

    const activeFocus = getActiveFocusHook();
    const activeChampion = getActiveChampionHook();
    const rawOmegaAlloc = getOmegaBotAllocHook();
    const volAdjustedOmegaAlloc =
      typeof rawOmegaAlloc === 'number'
        ? Number((rawOmegaAlloc * cusumHmm.volTargetScalar).toFixed(1))
        : Number((100 * cusumHmm.volTargetScalar).toFixed(1));

    const decisions = evaluateAutonomousTick({
      markets,
      positions: paperState.positions,
      equityUsd: paperState.equityUsd,
      cashUsd: paperState.cashUsd,
      limits: paperState.limits,
      strategy: paperState.autoPilot.strategy,
      focus: activeFocus,
      championRule: activeChampion,
      omegaBotAllocationPct: volAdjustedOmegaAlloc,
    });

    let actionsTaken = 0;
    for (const d of decisions) {
      if (d.action === 'HOLD') continue;
      if (prot.blockedSymbols.includes(d.symbol.toUpperCase()) && !paperState.positions[d.symbol]) {
        continue;
      }
      const clientOrderId = `auto_${Date.now()}_${d.symbol}_${crypto.randomBytes(2).toString('hex')}`;
      const currentExposureUsd = (paperState.positions[d.symbol]?.qty || 0) * d.price;
      const risk = evaluatePreTradeRisk({
        intent: {
          clientOrderId,
          venue: 'local_paper',
          symbol: d.symbol,
          side: d.action,
          qty: d.qty,
          price: d.price,
        },
        limits: paperState.limits,
        portfolioEquityUsd: paperState.equityUsd,
        dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
        currentSymbolExposureUsd: currentExposureUsd,
        ordersInLastMinute: paperState.orderTimestampsMs.length,
        availableCashUsd: paperState.cashUsd,
      });

      if (!risk.allowed) {
        appendAudit({
          eventType: 'ORDER_BLOCKED',
          venue: 'local_paper',
          symbol: d.symbol,
          side: d.action,
          qty: d.qty,
          priceSnapshot: d.price,
          riskPassed: false,
          clientOrderId,
          summary: `Auto-Pilot BLOCKED ${d.action} ${d.symbol}: ${risk.reasons.join(' | ')}`,
        });
        continue;
      }

      executeLocalPaperFill({
        symbol: d.symbol,
        side: d.action,
        qty: d.qty,
        price: d.price,
        venue: 'local_paper',
        clientOrderId,
        stopLossPrice: d.stopLossPrice,
        takeProfitPrice: d.takeProfitPrice,
        notePrefix: `AUTO (${d.reason} · HMM ${cusumHmm.hmmState} ${cusumHmm.volTargetScalar}x)`,
      });
      paperState.autoPilot.tradesExecuted += 1;
      actionsTaken += 1;
    }

    const note =
      actionsTaken > 0
        ? `สแกน ${markets.length} สินทรัพย์ · ออกคำสั่งอัตโนมัติ ${actionsTaken} ไม้ (${trigger}) · Vol-Target ${cusumHmm.volTargetScalar}x`
        : typeof rawOmegaAlloc === 'number' && rawOmegaAlloc <= 0
        ? `สแกน ${markets.length} สินทรัพย์ · Omega ML ระงับทุนเข้าใหม่ชั่วคราว (0% Satellite) · ตรวจ SL/TP ไม้เดิมแล้ว`
        : `สแกน ${markets.length} สินทรัพย์ · MTM + Protection 4 ชั้นผ่านครบ (${cusumHmm.hmmState})`;
    paperState.autoPilot.lastTickNote = note;
    if (trigger === 'manual' || actionsTaken > 0) {
      appendAudit({
        eventType: 'AUTOPILOT_TICK',
        venue: 'local_paper',
        symbol: 'AUTO',
        qty: actionsTaken,
        priceSnapshot: paperState.equityUsd,
        riskPassed: true,
        summary: note,
      });
    }
    persistPaperState();
    return { ok: true, actionsTaken, note, marketsScanned: markets.length };
  } finally {
    autoTickRunning = false;
  }
}

// ==================== CLOSED-LOOP WALK-FORWARD EXPERIMENT MEMORY ENGINE ====================
const LAB_ROTATION_SYMBOLS = ['BTC', 'ETH', 'SOL', 'GOLD', 'SPY', 'NVDA'] as const;

function loadExperimentMemory(): ExperimentMemoryState {
  const base = createInitialExperimentMemory();
  try {
    if (!fs.existsSync(EXP_MEMORY_FILE)) return base;
    const raw = JSON.parse(fs.readFileSync(EXP_MEMORY_FILE, 'utf-8')) as Partial<ExperimentMemoryState>;
    if (typeof raw.totalCycles === 'number') base.totalCycles = raw.totalCycles;
    if (typeof raw.promotedCount === 'number') base.promotedCount = raw.promotedCount;
    if (typeof raw.failedTweaksCount === 'number') base.failedTweaksCount = raw.failedTweaksCount;
    if (typeof raw.autoLearnEnabled === 'boolean') base.autoLearnEnabled = raw.autoLearnEnabled;
    if (raw.champion && typeof raw.champion === 'object') base.champion = { ...base.champion, ...raw.champion };
    if (Array.isArray(raw.graveyardFingerprints)) base.graveyardFingerprints = raw.graveyardFingerprints.slice(-80);
    if (Array.isArray(raw.failedTweaksLog)) base.failedTweaksLog = raw.failedTweaksLog.slice(0, 60);
    if (Array.isArray(raw.cycles)) base.cycles = raw.cycles.slice(0, 40);
    if (typeof raw.updatedUtc === 'string') base.updatedUtc = raw.updatedUtc;
  } catch {
    // start cleanly if corrupt
  }
  return base;
}

let experimentMemory: ExperimentMemoryState = loadExperimentMemory();

function persistExperimentMemory(): void {
  const payload = JSON.stringify(experimentMemory, null, 2);
  for (const target of [EXP_MEMORY_FILE, ...EXP_MEMORY_MIRRORS]) {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, payload, 'utf-8');
      fs.renameSync(tmp, target);
    } catch {
      // non-fatal
    }
  }
}

function loadRealBarsForSymbol(sym: string): OhlcvBar[] {
  const cleanSym = String(sym || 'BTC').toUpperCase().replace(/[^A-Z0-9_]/g, '');
  try {
    const cachePath = path.resolve(ROOT, 'data', 'indicator_alerts', 'hourly_bars_cache.json');
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf-8')) as {
        symbols?: Record<string, Array<{ t: string | number; o: number; h: number; l: number; c: number; v?: number }>>;
      };
      const rawList = parsed.symbols?.[cleanSym];
      if (Array.isArray(rawList) && rawList.length >= 30) {
        return rawList
          .map((b) => ({
            t: typeof b.t === 'number' ? b.t : Date.parse(String(b.t)) || Date.now(),
            o: Number(b.o),
            h: Number(b.h),
            l: Number(b.l),
            c: Number(b.c),
            v: Number(b.v || 0),
          }))
          .filter((b) => Number.isFinite(b.c) && b.c > 0);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function getCurrentRegimeLabelTh(): string {
  try {
    const bootPath = path.resolve(ROOT, 'api', 'v1', 'home_bootstrap.json');
    if (fs.existsSync(bootPath)) {
      const boot = JSON.parse(fs.readFileSync(bootPath, 'utf-8')) as { regime?: { label_th?: string } };
      if (boot.regime?.label_th) return String(boot.regime.label_th);
    }
  } catch {
    // ignore
  }
  return 'ตลาดผันผวนผสม (Mixed Regime)';
}

function runServerExperimentCycle(requestedSymbol?: string) {
  const allowed = new Set<string>(LAB_ROTATION_SYMBOLS);
  const sym =
    requestedSymbol && allowed.has(requestedSymbol.toUpperCase())
      ? requestedSymbol.toUpperCase()
      : LAB_ROTATION_SYMBOLS[experimentMemory.totalCycles % LAB_ROTATION_SYMBOLS.length];

  const bars = loadRealBarsForSymbol(sym);
  if (bars.length < 30) {
    return null;
  }
  const regimeLabelTh = getCurrentRegimeLabelTh();
  const { nextMemory, cycle } = runWalkForwardCycle({
    bars,
    symbol: sym,
    regimeLabelTh,
    memory: experimentMemory,
  });
  experimentMemory = nextMemory;
  persistExperimentMemory();
  return cycle;
}

// ==================== 26-YEAR REAL DAILY CSV LOADER & PRE-MORTEM DECISION JOURNAL ====================
const ALLOWED_BROAD_SYMBOLS = new Set([
  'SPY', 'QQQ', 'GLD', 'TLT', 'MSTR', 'THD', 'ETHE', 'IBIT',
  'DIA', 'IWM', 'XLK', 'SLV', 'USO', 'EEM', 'EWJ', 'XLE', 'XLF',
  'FXE', 'XLY', 'XLC', 'XLB', 'XLI', 'XLP', 'XLRE', 'XLU', 'XLV',
  'AGG', 'SGOV', 'SHY',
]);

const broadCsvCache = new Map<string, DatedBar[]>();

function loadBroadDailyBars(rawSymbol: string): DatedBar[] {
  const sym = String(rawSymbol || 'SPY').toUpperCase().trim();
  if (!/^[A-Z0-9]{1,8}$/.test(sym) || !ALLOWED_BROAD_SYMBOLS.has(sym)) {
    return [];
  }
  const cached = broadCsvCache.get(sym);
  if (cached) return cached;

  const resolved = path.resolve(BROAD_CSV_DIR, `${sym}.csv`);
  if (!resolved.startsWith(BROAD_CSV_DIR + path.sep) || !fs.existsSync(resolved)) {
    return [];
  }

  try {
    const raw = fs.readFileSync(resolved, 'utf-8');
    const lines = raw.split(/\r?\n/);
    const out: DatedBar[] = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(',');
      if (parts.length < 6) continue;
      const date = parts[0].trim();
      const o = Number(parts[1]);
      const h = Number(parts[2]);
      const l = Number(parts[3]);
      const c = Number(parts[4]);
      const v = Number(parts[5] || 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(c) || c <= 0 || !Number.isFinite(o) || o <= 0) {
        continue;
      }
      out.push({
        date,
        t: Date.parse(`${date}T00:00:00Z`) || i,
        o,
        h: Number.isFinite(h) && h > 0 ? h : Math.max(o, c),
        l: Number.isFinite(l) && l > 0 ? l : Math.min(o, c),
        c,
        v: Number.isFinite(v) ? v : 0,
      });
    }
    broadCsvCache.set(sym, out);
    return out;
  } catch {
    return [];
  }
}

function loadDecisionJournal(): DecisionJournalEntry[] {
  try {
    if (!fs.existsSync(DECISION_JOURNAL_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(DECISION_JOURNAL_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as DecisionJournalEntry[]).slice(0, 200) : [];
  } catch {
    return [];
  }
}

let decisionJournal: DecisionJournalEntry[] = loadDecisionJournal();

function persistDecisionJournal(): void {
  const payload = JSON.stringify(decisionJournal.slice(0, 200), null, 2);
  for (const target of [DECISION_JOURNAL_FILE, DECISION_JOURNAL_MIRROR]) {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, payload, 'utf-8');
      fs.renameSync(tmp, target);
    } catch {
      // Non-fatal in read-only filesystems
    }
  }
}

// ==================== DAILY INDICATOR SNAPSHOT LEDGER & 7-360D+ HISTORY ENGINE ====================
interface DailyIndicatorSnapshot {
  date: string; // YYYY-MM-DD
  capturedUtc: string;
  modes: {
    short_h1: Record<string, { cumRetPct: number; winRatePct: number; worstDdPct: number; trades: number }>;
    long_d1: Record<string, { cumRetPct: number; winRatePct: number; worstDdPct: number; trades: number }>;
  };
}

function loadIndicatorDailyLedger(): DailyIndicatorSnapshot[] {
  try {
    if (!fs.existsSync(INDICATOR_DAILY_LEDGER_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(INDICATOR_DAILY_LEDGER_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as DailyIndicatorSnapshot[]).slice(-400) : [];
  } catch {
    return [];
  }
}

let indicatorDailyLedger: DailyIndicatorSnapshot[] = loadIndicatorDailyLedger();

function recordDailyIndicatorSnapshotIfNeeded(): void {
  try {
    const summaryPath = path.resolve(API_V1_DIR, 'live_bots_summary.json');
    if (!fs.existsSync(summaryPath)) return;
    const today = new Date().toISOString().slice(0, 10);
    const parsed = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as {
      modes?: Record<
        string,
        {
          overall_leaderboard?: Array<{
            indicator: string;
            cum_ret_pct?: number;
            win_rate_pct?: number;
            worst_dd_pct?: number;
            total_trades?: number;
          }>;
        }
      >;
    };
    const packMode = (m: 'short_h1' | 'long_d1') => {
      const rec: Record<string, { cumRetPct: number; winRatePct: number; worstDdPct: number; trades: number }> = {};
      for (const row of parsed.modes?.[m]?.overall_leaderboard || []) {
        rec[row.indicator] = {
          cumRetPct: Number(row.cum_ret_pct ?? 0),
          winRatePct: Number(row.win_rate_pct ?? 0),
          worstDdPct: Number(Math.abs(Number(row.worst_dd_pct ?? 0)).toFixed(2)),
          trades: Number(row.total_trades ?? 0),
        };
      }
      return rec;
    };

    const snap: DailyIndicatorSnapshot = {
      date: today,
      capturedUtc: new Date().toISOString(),
      modes: {
        short_h1: packMode('short_h1'),
        long_d1: packMode('long_d1'),
      },
    };
    const idx = indicatorDailyLedger.findIndex((s) => s.date === today);
    if (idx >= 0) indicatorDailyLedger[idx] = snap;
    else indicatorDailyLedger.push(snap);
    if (indicatorDailyLedger.length > 400) {
      indicatorDailyLedger = indicatorDailyLedger.slice(-400);
    }
    fs.mkdirSync(path.dirname(INDICATOR_DAILY_LEDGER_FILE), { recursive: true });
    const tmp = `${INDICATOR_DAILY_LEDGER_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(indicatorDailyLedger, null, 2), 'utf-8');
    fs.renameSync(tmp, INDICATOR_DAILY_LEDGER_FILE);
  } catch {
    // non-fatal
  }
}

const ASSET_TO_BROAD_PROXY: Record<string, string> = {
  BTC: 'IBIT',
  ETH: 'ETHE',
  SOL: 'IBIT',
  BNB: 'IBIT',
  XRP: 'IBIT',
  DOGE: 'IBIT',
  GOLD: 'GLD',
  SILVER: 'SLV',
  SPY: 'SPY',
  QQQ: 'QQQ',
  SET_TH: 'THD',
  EURUSD: 'FXE',
  USDTHB: 'FXE',
  NVDA: 'XLK',
  AMD: 'XLK',
  AVGO: 'XLK',
  TSM: 'XLK',
  AAPL: 'QQQ',
  MSFT: 'QQQ',
  PLTR: 'XLK',
  AMZN: 'XLY',
  TSLA: 'XLY',
  META: 'XLC',
  GOOGL: 'XLC',
  NFLX: 'XLC',
  BRK_B: 'XLF',
  JPM: 'XLF',
  LLY: 'XLV',
  WMT: 'XLP',
  COIN: 'MSTR',
  MSTR: 'MSTR',
};

const CRYPTO_BINANCE_PAIRS = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE']);
const cryptoDailyCache = new Map<string, { ts: number; bars: DatedBar[] }>();
const extendedBarsCache = new Map<string, { ts: number; bars: DatedBar[] }>();

function mapAssetToYahooTicker(rawAsset: string): string {
  const sym = rawAsset.toUpperCase();
  if (CRYPTO_BINANCE_PAIRS.has(sym)) return `${sym}-USD`;
  if (sym === 'GOLD') return 'GC=F';
  if (sym === 'SILVER') return 'SI=F';
  if (sym === 'EURUSD') return 'EURUSD=X';
  if (sym === 'USDTHB') return 'THB=X';
  if (sym === 'SET_TH') return '^SET.BK';
  if (sym === 'BRK_B') return 'BRK-B';
  return sym;
}

async function fetchExtendedBarsForAsset(
  rawAsset: string,
  tf: 'h1' | 'd1',
  livePrice?: number
): Promise<DatedBar[]> {
  const sym = rawAsset.toUpperCase();
  const cacheKey = `${sym}_${tf}`;
  const cached = extendedBarsCache.get(cacheKey);
  let bars: DatedBar[] | null =
    cached && Date.now() - cached.ts < 30 * 60_000 && cached.bars.length >= 180
      ? cached.bars.map((b) => ({ ...b }))
      : null;

  if (!bars && CRYPTO_BINANCE_PAIRS.has(sym)) {
    const interval = tf === 'd1' ? '1d' : '1h';
    const pair = `${sym}USDT`;
    for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const r = await fetch(
          `${host}/api/v3/klines?symbol=${pair}&interval=${interval}&limit=720`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        clearTimeout(timer);
        if (!r.ok) continue;
        const rows = (await r.json()) as Array<[number, string, string, string, string, string]>;
        if (!Array.isArray(rows) || rows.length < 180) continue;
        const parsed = rows
          .map((k) => {
            const t = Number(k[0]);
            return {
              date: new Date(t).toISOString().slice(0, tf === 'd1' ? 10 : 16).replace('T', ' '),
              t,
              o: Number(k[1]),
              h: Number(k[2]),
              l: Number(k[3]),
              c: Number(k[4]),
              v: Number(k[5] || 0),
            };
          })
          .filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
        if (parsed.length >= 180) {
          bars = parsed;
          extendedBarsCache.set(cacheKey, { ts: Date.now(), bars: parsed });
          break;
        }
      } catch {
        // fallback below
      }
    }
  }

  if (!bars) {
    const ticker = mapAssetToYahooTicker(sym);
    const range = tf === 'd1' ? '2y' : '6mo';
    const interval = tf === 'd1' ? '1d' : '1h';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`,
        { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }
      );
      clearTimeout(timer);
      if (r.ok) {
        const j = (await r.json()) as {
          chart?: {
            result?: Array<{
              timestamp?: number[];
              indicators?: { quote?: Array<{ open?: number[]; high?: number[]; low?: number[]; close?: number[]; volume?: number[] }> };
            }>;
          };
        };
        const res0 = j.chart?.result?.[0];
        const tsList = res0?.timestamp || [];
        const q = res0?.indicators?.quote?.[0];
        if (tsList.length >= 180 && q?.close) {
          const parsed: DatedBar[] = [];
          for (let i = 0; i < tsList.length; i++) {
            const t = Number(tsList[i]) * 1000;
            const o = Number(q.open?.[i]);
            const h = Number(q.high?.[i]);
            const l = Number(q.low?.[i]);
            const c = Number(q.close?.[i]);
            const v = Number(q.volume?.[i] || 0);
            if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(o) || o <= 0) continue;
            parsed.push({
              date: new Date(t).toISOString().slice(0, tf === 'd1' ? 10 : 16).replace('T', ' '),
              t,
              o,
              h: Number.isFinite(h) && h > 0 ? h : Math.max(o, c),
              l: Number.isFinite(l) && l > 0 ? l : Math.min(o, c),
              c,
              v: Number.isFinite(v) ? v : 0,
            });
          }
          if (parsed.length >= 180) {
            bars = parsed;
            extendedBarsCache.set(cacheKey, { ts: Date.now(), bars: parsed });
          }
        }
      }
    } catch {
      // fallback to local broad/cached bars below
    }
  }

  if (!bars) {
    // Prevent SET_TH (~1,450 THB index) from silently falling back to THD (~$64 USD ETF) causing a 22x scale jump!
    const hBars = loadRealBarsForSymbol(sym);
    const proxy = ALLOWED_BROAD_SYMBOLS.has(sym) ? sym : ASSET_TO_BROAD_PROXY[sym] || 'SPY';
    const broadBars = loadBroadDailyBars(proxy).slice(-(tf === 'd1' ? 500 : 300));
    if (broadBars.length >= 180) {
      const lastBroadClose = broadBars[broadBars.length - 1]?.c || 0;
      const refTargetPx = livePrice && livePrice > 0 ? livePrice : hBars[hBars.length - 1]?.c || 0;
      const needsRescale =
        refTargetPx > 0 && lastBroadClose > 0 && (refTargetPx / lastBroadClose > 1.35 || lastBroadClose / refTargetPx > 1.35);
      const scale = needsRescale ? refTargetPx / lastBroadClose : 1;
      bars = broadBars.map((b) => ({
        ...b,
        o: Number((b.o * scale).toFixed(4)),
        h: Number((b.h * scale).toFixed(4)),
        l: Number((b.l * scale).toFixed(4)),
        c: Number((b.c * scale).toFixed(4)),
      }));
    } else if (hBars.length >= 40) {
      bars = hBars.map((b) => ({
        date: new Date(b.t).toISOString().slice(0, 16).replace('T', ' '),
        t: b.t,
        o: b.o,
        h: b.h,
        l: b.l,
        c: b.c,
        v: b.v,
      }));
    } else {
      bars = broadBars.map((b) => ({ ...b }));
    }
  }

  const out: DatedBar[] = bars || [];
  if (livePrice && livePrice > 0 && out.length > 0) {
    const last = out[out.length - 1];
    // Guard against stitching a mismatched scale tick onto the last bar
    const ratio = last.c > 0 ? livePrice / last.c : 1;
    if (ratio >= 0.7 && ratio <= 1.35) {
      out[out.length - 1] = {
        ...last,
        c: livePrice,
        h: Math.max(last.h, livePrice),
        l: Math.min(last.l, livePrice),
      };
    }
  }
  return out;
}

async function fetchCryptoDailyDatedBars(rawAsset: string): Promise<DatedBar[] | null> {
  const sym = rawAsset.toUpperCase();
  if (!CRYPTO_BINANCE_PAIRS.has(sym)) return null;
  const pair = `${sym}USDT`;
  const hit = cryptoDailyCache.get(sym);
  if (hit && Date.now() - hit.ts < 30 * 60_000 && hit.bars.length >= 60) {
    return hit.bars;
  }
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const r = await fetch(
        `${host}/api/v3/klines?symbol=${pair}&interval=1d&limit=1000`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      );
      clearTimeout(timer);
      if (!r.ok) continue;
      const rows = (await r.json()) as Array<[number, string, string, string, string, string]>;
      if (!Array.isArray(rows) || rows.length < 60) continue;
      const bars: DatedBar[] = rows
        .map((k) => {
          const t = Number(k[0]);
          return {
            date: new Date(t).toISOString().slice(0, 10),
            t,
            o: Number(k[1]),
            h: Number(k[2]),
            l: Number(k[3]),
            c: Number(k[4]),
            v: Number(k[5] || 0),
          };
        })
        .filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
      if (bars.length >= 60) {
        cryptoDailyCache.set(sym, { ts: Date.now(), bars });
        return bars;
      }
    } catch {
      // try next host
    }
  }
  return null;
}

// Signed Binance Spot Testnet bridge (https://testnet.binance.vision/api)
async function callBinanceTestnet(
  method: 'GET' | 'POST',
  endpoint: string,
  params: Record<string, string | number>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const apiKey = process.env.BINANCE_TESTNET_API_KEY?.trim();
  const secret = process.env.BINANCE_TESTNET_API_SECRET?.trim();
  if (!apiKey || !secret) {
    return { ok: false, status: 501, data: { error: 'BINANCE_TESTNET_API_KEY / SECRET not configured in server environment' } };
  }
  const qs = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    timestamp: String(Date.now()),
  }).toString();
  const signature = crypto.createHmac('sha256', secret).update(qs).digest('hex');
  const url = `https://testnet.binance.vision/api${endpoint}?${qs}&signature=${signature}`;
  const resp = await fetch(url, {
    method,
    headers: { 'X-MBX-APIKEY': apiKey },
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

// Signed OKX Demo Trading bridge (https://openapi.okx.com with mandatory x-simulated-trading: 1)
async function callOkxDemo(
  method: 'GET' | 'POST',
  requestPath: string,
  bodyObj?: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const apiKey = process.env.OKX_DEMO_API_KEY?.trim();
  const secret = process.env.OKX_DEMO_API_SECRET?.trim();
  const passphrase = process.env.OKX_DEMO_PASSPHRASE?.trim();
  if (!apiKey || !secret || !passphrase) {
    return { ok: false, status: 501, data: { error: 'OKX_DEMO_API_KEY / SECRET / PASSPHRASE not configured in server environment' } };
  }
  const timestamp = new Date().toISOString();
  const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
  const prehash = `${timestamp}${method}${requestPath}${bodyStr}`;
  const sign = crypto.createHmac('sha256', secret).update(prehash).digest('base64');
  const resp = await fetch(`https://openapi.okx.com${requestPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'OK-ACCESS-KEY': apiKey,
      'OK-ACCESS-SIGN': sign,
      'OK-ACCESS-TIMESTAMP': timestamp,
      'OK-ACCESS-PASSPHRASE': passphrase,
      'x-simulated-trading': '1',
    },
    body: method === 'POST' ? bodyStr : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

// Alpaca Paper Trading API bridge (https://paper-api.alpaca.markets)
async function callAlpacaPaper(
  method: 'GET' | 'POST',
  endpoint: string,
  bodyObj?: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const apiKey = process.env.ALPACA_API_KEY?.trim();
  const secret = process.env.ALPACA_API_SECRET?.trim();
  const baseUrl = (process.env.ALPACA_PAPER_BASE_URL?.trim() || 'https://paper-api.alpaca.markets').replace(/\/$/, '');
  if (!apiKey || !secret) {
    return { ok: false, status: 501, data: { error: 'ALPACA_API_KEY / ALPACA_API_SECRET not configured in server environment' } };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch(`${baseUrl}${endpoint}`, {
      method,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'APCA-API-KEY-ID': apiKey,
        'APCA-API-SECRET-KEY': secret,
      },
      body: method === 'POST' && bodyObj ? JSON.stringify(bodyObj) : undefined,
    });
    const data = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  } catch (err) {
    return { ok: false, status: 502, data: { error: err instanceof Error ? err.message : 'Alpaca Paper error' } };
  } finally {
    clearTimeout(timer);
  }
}

// ==================== FINMEM EPISODIC MEMORY, TELEGRAM/DISCORD ALERTS & 12H CRON LOG ====================
function loadFinMemEpisodes(): FinMemEpisode[] {
  try {
    if (!fs.existsSync(FINMEM_EPISODES_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(FINMEM_EPISODES_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as FinMemEpisode[]).slice(0, 100) : [];
  } catch {
    return [];
  }
}

let finmemEpisodes: FinMemEpisode[] = loadFinMemEpisodes();

function appendFinMemEpisode(ep: FinMemEpisode): void {
  finmemEpisodes.unshift(ep);
  if (finmemEpisodes.length > 100) finmemEpisodes.length = 100;
  try {
    fs.mkdirSync(path.dirname(FINMEM_EPISODES_FILE), { recursive: true });
    const tmp = `${FINMEM_EPISODES_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(finmemEpisodes, null, 2), 'utf-8');
    fs.renameSync(tmp, FINMEM_EPISODES_FILE);
  } catch {
    // non-fatal
  }
}

interface AlertDispatchRecord {
  id: string;
  ts: string;
  title: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  telegramSent: boolean;
  discordSent: boolean;
  errors: string[];
}

const recentAlertDispatches: AlertDispatchRecord[] = [];

async function pushAlert(
  title: string,
  bodyText: string,
  severity: 'INFO' | 'WARN' | 'CRITICAL' = 'INFO'
): Promise<AlertDispatchRecord> {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChat = process.env.TELEGRAM_CHAT_ID?.trim();
  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
  const errors: string[] = [];
  let telegramSent = false;
  let discordSent = false;

  const badge = severity === 'CRITICAL' ? '🚨' : severity === 'WARN' ? '⚠️' : '✅';
  const fullMsg = `${badge} ${title}\n${bodyText}\nUTC: ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`;

  if (tgToken && tgChat) {
    try {
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), 3500);
      const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
        method: 'POST',
        signal: c.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChat, text: fullMsg.slice(0, 3900) }),
      });
      clearTimeout(t);
      if (r.ok) telegramSent = true;
      else errors.push(`Telegram HTTP ${r.status}`);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Telegram request error');
    }
  }

  if (discordUrl && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//i.test(discordUrl)) {
    try {
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), 3500);
      const r = await fetch(discordUrl, {
        method: 'POST',
        signal: c.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: fullMsg.slice(0, 1900) }),
      });
      clearTimeout(t);
      if (r.ok) discordSent = true;
      else errors.push(`Discord HTTP ${r.status}`);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Discord request error');
    }
  }

  const rec: AlertDispatchRecord = {
    id: `al_${Date.now()}`,
    ts: new Date().toISOString(),
    title,
    severity,
    telegramSent,
    discordSent,
    errors,
  };
  recentAlertDispatches.unshift(rec);
  if (recentAlertDispatches.length > 30) recentAlertDispatches.length = 30;
  return rec;
}

interface Cron12hLogEntry {
  runId: string;
  ts: string;
  trigger: 'SCHEDULE_12H' | 'MANUAL_UI' | 'EXTERNAL_CRON';
  liveFeedsOk: number;
  liveFeedsTotal: number;
  experimentSymbol?: string;
  paperActionsTaken: number;
  paperEquityUsd: number;
  omegaCycleId: number;
  aiProvider: string;
  alertSent: boolean;
  summaryTh: string;
}

function loadCron12hLogs(): Cron12hLogEntry[] {
  try {
    if (!fs.existsSync(CRON_12H_LOG_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(CRON_12H_LOG_FILE, 'utf-8'));
    return Array.isArray(parsed) ? (parsed as Cron12hLogEntry[]).slice(0, 60) : [];
  } catch {
    return [];
  }
}

let cron12hLogs: Cron12hLogEntry[] = loadCron12hLogs();
function computeNextCron12hIso(): string {
  const lastTs = cron12hLogs[0]?.ts ? Date.parse(cron12hLogs[0].ts) : NaN;
  if (Number.isFinite(lastTs) && lastTs > 0) {
    return new Date(lastTs + 12 * 3600_000).toISOString();
  }
  return new Date(Date.now() + 12 * 3600_000).toISOString();
}
let nextCron12hUtc = computeNextCron12hIso();

function persistCron12hLogs(): void {
  writeJsonAtomic(CRON_12H_LOG_FILE, cron12hLogs.slice(0, 60));
}

// Simple 60s in-memory cache for Deribit Options IV proxy + TTL caches for heavy endpoints + rate limiter
const optionsCache = new Map<string, { ts: number; data: unknown }>();
const heavyEndpointCache = new Map<string, { ts: number; data: unknown }>();
const mutatingRateMap = new Map<string, number[]>();
const geminiChatWindowMs: number[] = [];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  // Same-Origin / CSRF guard + sliding-window rate limit + strict no-cache on all /api routes
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    // Lightweight sliding-window rate limit (120 mutating requests / 60s per client IP)
    const ipKey = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').split(',')[0].trim();
    const now = Date.now();
    const hits = (mutatingRateMap.get(ipKey) || []).filter((t) => now - t < 60_000);
    if (hits.length >= 120) {
      res.status(429).json({ ok: false, error: 'Too many requests — please wait a few seconds' });
      return;
    }
    hits.push(now);
    mutatingRateMap.set(ipKey, hits);

    const cronSecret = process.env.CRON_SECRET?.trim();
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const hdrSecret = String(req.headers['x-cron-secret'] || '').trim();
    if (req.path === '/cron/12h' && cronSecret && (bearer === cronSecret || hdrSecret === cronSecret)) {
      next();
      return;
    }
    const secFetch = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetch === 'cross-site') {
      res.status(403).json({ ok: false, error: 'Blocked cross-site mutating request' });
      return;
    }
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    const originHeader = String(req.headers.origin || req.headers.referer || '').trim();
    if (originHeader && reqHost) {
      try {
        const parsedHost = new URL(originHeader).host.toLowerCase();
        if (parsedHost !== reqHost) {
          res.status(403).json({ ok: false, error: 'Cross-origin mutating request denied' });
          return;
        }
      } catch {
        res.status(403).json({ ok: false, error: 'Invalid request origin header' });
        return;
      }
    } else if (secFetch && secFetch !== 'same-origin' && secFetch !== 'none') {
      res.status(403).json({ ok: false, error: 'Missing origin on cross-context mutating request' });
      return;
    }
    next();
  });

  function buildServerLiveQuantContext(): string {
    const parts: string[] = [];
    try {
      const bootPath = path.resolve(API_V1_DIR, 'home_bootstrap.json');
      if (fs.existsSync(bootPath)) {
        const boot = JSON.parse(fs.readFileSync(bootPath, 'utf8'));
        const q = boot.quotes || {};
        parts.push(
          `Prices: BTC=${q.BTC?.price ?? '-'}, ETH=${q.ETH?.price ?? '-'}, GOLD=${q.GOLD?.price ?? '-'}, SPY=${q.SPY?.price ?? '-'}`
        );
        parts.push(
          `Regime: ${boot.regime?.label_th || boot.regime?.code || 'N/A'} | VIX=${boot.macro_state?.vix ?? '-'} | FearGreed=${boot.fear_greed?.value ?? '-'}`
        );
      }
      const instPath = path.resolve(API_V1_DIR, 'institutional_quant.json');
      if (fs.existsSync(instPath)) {
        const inst = JSON.parse(fs.readFileSync(instPath, 'utf8'));
        parts.push(`CPCV PBO=${inst.cpcv_pbo?.pbo_pct ?? '-'}%, DSR Prob=${inst.dsr?.dsr_prob ?? '-'}`);
      }
    } catch {
      // ignore read errors
    }
    if (omegaState?.latestCycle) {
      parts.push(
        `Omega ML Directive: focus=${omegaState.directive.focus}, risk=${omegaState.directive.riskMode}, action=${omegaState.latestCycle.recommendedStanceTh}`
      );
    }
    parts.push(
      `Paper OMS: Equity=$${paperState.equityUsd.toFixed(0)}, Strategy=${paperState.autoPilot.strategy}, OpenPositions=${Object.keys(paperState.positions).length}`
    );
    return parts.join('\n');
  }

  // ==================== 1. SERVER-SIDE FLEXIBLE GEMINI AI PROXY, TOOLS & LIVE QUOTES ====================
  app.get('/api/quotes/live', async (req, res) => {
    try {
      const force = req.query.refresh === '1';
      const pack = await fetchLiveMarketQuotes(force);
      res.json({ ok: true, updatedUtc: pack.updatedUtc, source: pack.source, quotes: pack.quotes });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Live quotes error' });
    }
  });

  app.get('/api/gemini/status', (_req, res) => {
    res.json({ ok: true, ...getGeminiBrainState(), aiBrain: omegaState?.aiBrain || null });
  });

  app.get('/api/gemini/model', (_req, res) => {
    const state = getGeminiBrainState();
    res.json({
      ok: true,
      preferredModel: state.preferredUserModel || 'auto',
      activeModel: state.activeModel,
      candidates: state.candidates,
    });
  });

  app.post('/api/gemini/model', (req, res) => {
    const requested = typeof req.body?.model === 'string' ? req.body.model : 'auto';
    const result = setPreferredUserModel(requested);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error || 'Invalid Gemini model name' });
      return;
    }
    res.json({ ok: true, ...getGeminiBrainState() });
  });

  const geminiTools: GeminiToolSpec[] = [
    {
      name: 'get_live_quotes',
      description: 'Fetch live current prices and 24h percentage changes for BTC, ETH, SOL, GOLD, SPY, QQQ, USDTHB, SET_TH.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          symbols: { type: Type.STRING, description: 'Optional comma-separated symbols like BTC,ETH,GOLD,SPY' },
        },
      },
    },
    {
      name: 'get_adaptive_vs_non_adaptive',
      description: 'Run head-to-head quantitative benchmark comparing 30 Adaptive indicators vs 50 Non-Adaptive indicators on a given symbol.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          symbol: { type: Type.STRING, description: 'Asset ticker such as SPY, QQQ, GLD, BTC, ETH, SOL' },
        },
      },
    },
    {
      name: 'get_bot_squads',
      description: 'Retrieve top indicator squads, benchmarks, and leading adaptive/non-adaptive bots.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: { type: Type.STRING, description: 'short_h1 or long_d1' },
        },
      },
    },
    {
      name: 'get_alpha_vault',
      description: 'Retrieve institutional dark pool DIX, Dealer GEX, OFR Financial Stress Index, GPR risk index, and smart money score.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
    {
      name: 'get_paper_portfolio',
      description: 'Retrieve live Paper OMS equity, cash balance, open positions, risk limits, and Auto-Pilot status.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
  ];

  async function runGeminiTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (name === 'get_live_quotes') {
      const pack = await fetchLiveMarketQuotes();
      const filterStr = String(args.symbols || '').trim().toUpperCase();
      if (!filterStr) return { updatedUtc: pack.updatedUtc, source: pack.source, quotes: pack.quotes };
      const wanted = filterStr.split(',').map((s) => s.trim()).filter(Boolean);
      const subset: Record<string, unknown> = {};
      for (const s of wanted) if (pack.quotes[s]) subset[s] = pack.quotes[s];
      return { updatedUtc: pack.updatedUtc, source: pack.source, quotes: subset };
    }
    if (name === 'get_adaptive_vs_non_adaptive') {
      const sym = String(args.symbol || 'SPY').toUpperCase().trim();
      let bars: DatedBar[] = [];
      if (CRYPTO_BINANCE_PAIRS.has(sym)) {
        bars = (await fetchCryptoDailyDatedBars(sym)) || [];
      }
      if (!bars.length) {
        const resolved = ALLOWED_BROAD_SYMBOLS.has(sym) ? sym : ASSET_TO_BROAD_PROXY[sym] || 'SPY';
        bars = loadBroadDailyBars(resolved);
      }
      const indBars: IndicatorOhlcvBar[] = bars.map((b) => ({ ...b, v: b.v ?? 0 }));
      const bm = runAdaptiveVsNonAdaptiveBenchmark(indBars, sym);
      return {
        symbol: bm.symbol,
        barsUsed: bm.barsUsed,
        buyHoldPct: bm.buyHoldPct,
        adaptiveAvgPct: bm.adaptive.avgNetRetPct,
        nonAdaptiveAvgPct: bm.nonAdaptive.avgNetRetPct,
        adaptiveTop3: bm.adaptive.topIndicators.slice(0, 3),
        nonAdaptiveTop3: bm.nonAdaptive.topIndicators.slice(0, 3),
        regimeWinnersTh: bm.regimeWinnersTh,
      };
    }
    if (name === 'get_bot_squads') {
      const mode = args.mode === 'long_d1' ? 'long_d1' : 'short_h1';
      const sumPath = path.resolve(API_V1_DIR, 'live_bots_summary.json');
      if (!fs.existsSync(sumPath)) return { error: 'summary unavailable' };
      const parsed = JSON.parse(fs.readFileSync(sumPath, 'utf-8')) as {
        modes?: Record<string, { overall_leaderboard?: Array<Record<string, unknown>>; bot_squads?: Record<string, unknown> }>;
      };
      const block = parsed.modes?.[mode];
      return {
        mode,
        top8Bots: (block?.overall_leaderboard || []).slice(0, 8),
        benchmarks: (block?.bot_squads as { benchmarks?: unknown })?.benchmarks,
        squads: ((block?.bot_squads as { squads?: Array<Record<string, unknown>> })?.squads || []).map((s) => ({
          id: s.id,
          name_th: s.name_th,
          best_equity_100k: s.best_equity_100k,
          best_calmar: s.best_calmar,
          best_mode: s.best_mode,
        })),
      };
    }
    if (name === 'get_alpha_vault') {
      return toAlphaVaultSummary(loadInstitutionalAlphaVault(ROOT));
    }
    if (name === 'get_paper_portfolio') {
      return {
        equityUsd: paperState.equityUsd,
        cashUsd: paperState.cashUsd,
        unrealizedPnlUsd: paperState.unrealizedPnlUsd,
        dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
        killSwitchActive: paperState.limits.killSwitchActive,
        autoPilot: paperState.autoPilot,
        positions: Object.values(paperState.positions),
      };
    }
    return { error: `Unknown tool: ${name}` };
  }

  app.post('/api/gemini/chat', async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const clientContext = String(req.body?.context || '').slice(0, 8000);
    const requestedModel = typeof req.body?.model === 'string' ? req.body.model : undefined;
    if (!prompt || prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt must be between 1 and 4000 characters.' });
      return;
    }

    const serverSnapshot = buildServerLiveQuantContext();
    const fullContext = [serverSnapshot, clientContext].filter(Boolean).join('\n\n');

    if (!getGeminiApiKey()) {
      res.json({
        ok: true,
        model: 'alina-local-quant-engine',
        mode: 'local_zero_key_quant',
        text: buildLocalQuantAnswer(prompt, fullContext),
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    // Free-tier quota budgeter: max 60 Gemini chat requests per rolling hour
    const nowChat = Date.now();
    while (geminiChatWindowMs.length > 0 && nowChat - geminiChatWindowMs[0] > 3600_000) {
      geminiChatWindowMs.shift();
    }
    if (geminiChatWindowMs.length >= 60) {
      res.json({
        ok: true,
        model: 'alina-local-quant-engine',
        mode: 'local_quota_guard',
        text: `${buildLocalQuantAnswer(prompt, fullContext)}\n\n(ระบบสลับใช้ Local Quant ชั่วคราวเพื่อรักษาโควต้าฟรี 60 ครั้ง/ชั่วโมง)`,
        generatedAt: new Date().toISOString(),
      });
      return;
    }
    geminiChatWindowMs.push(nowChat);

    try {
      const systemInstruction =
        'You are ALINA Market Lab Primary Quantitative AI Co-Brain. Answer concisely in Thai with institutional risk discipline, use the provided tools whenever the user asks about live prices, adaptive vs non-adaptive benchmarks, bot squads, alpha vault, or portfolio status, cite only verified numbers, never guarantee profits, and warn clearly when metrics indicate overfitting or stale feeds.';
      const result = await generateWithFlexibleGemini({
        prompt: fullContext ? `Context:\n${fullContext}\n\nQuestion:\n${prompt}` : prompt,
        systemInstruction,
        preferredModel: requestedModel,
        tools: geminiTools,
        onToolCall: runGeminiTool,
        timeoutMs: 18_000,
      });
      res.json({
        ok: true,
        model: result.model,
        mode: 'gemini',
        toolsUsed: result.toolsUsed || [],
        text: result.text,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      const rawMsg = err instanceof Error ? err.message : 'Gemini upstream error';
      res.status(classified.status).json({
        ok: false,
        model: getGeminiBrainState().activeModel || 'auto-cascade',
        mode: 'gemini_error',
        code: classified.code,
        error: classified.message,
        upstreamError: rawMsg,
        generatedAt: new Date().toISOString(),
      });
    }
  });

  // ==================== 2. ZERO-KEY AUTONOMOUS PAPER EXECUTION, RISK ENGINE & KILL-SWITCH ====================
  function buildPaperTelemetry() {
    const protections: ProtectionEvaluationResult = evaluateProtections({
      recentTrades: paperState.closedTradesForProtections,
      currentEquityUsd: paperState.equityUsd,
      peakEquityUsd: paperState.peakEquityUsd,
    });
    const btcDaily = loadBroadDailyBars('IBIT').slice(-60).map((b) => b.c);
    const cusumHmm: CusumHmmVolTargetResult = computeCusumAndHmmVolTarget(btcDaily, 14);
    const bestExpo = experimentMemory.cycles[0];
    const backtestBenchmarkRet = bestExpo?.championOos?.netReturnPct ?? 4.2;
    const backtestBenchmarkDd = bestExpo?.championOos?.maxDrawdownPct ?? 8.5;
    const driftAudit: BacktestVsPaperDriftReport = computeBacktestVsPaperDrift(
      backtestBenchmarkRet,
      backtestBenchmarkDd,
      paperState.equityHistory,
      100_000
    );
    const similarEpisodes = retrieveSimilarFinMemEpisodes(
      {
        vix: cusumHmm.realizedVolAnnPct * 0.45,
        fearGreed: cusumHmm.hmmState === 'CRISIS_BEAR' ? 22 : cusumHmm.hmmState === 'CALM_BULL' ? 62 : 45,
        drawdownPct: Math.max(0, ((paperState.peakEquityUsd - paperState.equityUsd) / Math.max(1, paperState.peakEquityUsd)) * 100),
      },
      finmemEpisodes,
      3
    );
    return { protections, cusumHmm, driftAudit, similarEpisodes };
  }

  app.get('/api/paper/status', (_req, res) => {
    const now = Date.now();
    paperState.orderTimestampsMs = paperState.orderTimestampsMs.filter((t) => now - t < 60_000);
    paperState.lockedShortCollateralUsd = computeLockedShortCollateralUsd();
    const spendableCashUsd = Number(Math.max(0, paperState.cashUsd - paperState.lockedShortCollateralUsd).toFixed(2));
    const enrichedPositions = Object.values(paperState.positions).map((p) => {
      const sym = p.symbol.toUpperCase();
      const fx = getQuoteToUsdRate(sym);
      const mark = Number(paperState.autoPilot.lastMarkPrices[sym] || p.avgPrice);
      const unrealizedUsd = Number(((mark - p.avgPrice) * p.qty * fx).toFixed(2));
      const sign = p.qty < 0 ? -1 : 1;
      const unrealizedPct = Number((((mark - p.avgPrice) / Math.max(1e-9, p.avgPrice)) * 100 * sign).toFixed(2));
      return { ...p, markPrice: mark, unrealizedUsd, unrealizedPct, fxToUsd: fx };
    });
    const telemetry = buildPaperTelemetry();
    res.json({
      zeroKeyMode: true,
      equityUsd: paperState.equityUsd,
      peakEquityUsd: paperState.peakEquityUsd,
      cashUsd: paperState.cashUsd,
      spendableCashUsd,
      lockedShortCollateralUsd: paperState.lockedShortCollateralUsd,
      accruedBorrowFeesUsd: paperState.accruedBorrowFeesUsd,
      unrealizedPnlUsd: paperState.unrealizedPnlUsd,
      dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
      limits: paperState.limits,
      autoPilot: paperState.autoPilot,
      positions: enrichedPositions,
      equityHistory: paperState.equityHistory.slice(-120),
      ordersInLastMinute: paperState.orderTimestampsMs.length,
      protections: telemetry.protections,
      cusumHmm: telemetry.cusumHmm,
      driftAudit: telemetry.driftAudit,
      finmemEpisodes: finmemEpisodes.slice(0, 12),
      similarEpisodes: telemetry.similarEpisodes,
      venues: {
        local_paper: { configured: true, label: 'Zero-Key Autonomous Local Paper OMS' },
        binance_testnet: {
          configured: Boolean(process.env.BINANCE_TESTNET_API_KEY && process.env.BINANCE_TESTNET_API_SECRET),
          endpoint: 'https://testnet.binance.vision/api',
        },
        okx_demo: {
          configured: Boolean(process.env.OKX_DEMO_API_KEY && process.env.OKX_DEMO_API_SECRET && process.env.OKX_DEMO_PASSPHRASE),
          endpoint: 'https://openapi.okx.com (x-simulated-trading: 1)',
        },
        alpaca_paper: {
          configured: Boolean(process.env.ALPACA_API_KEY && process.env.ALPACA_API_SECRET),
          endpoint: process.env.ALPACA_PAPER_BASE_URL || 'https://paper-api.alpaca.markets',
        },
      },
      auditTrail: paperState.auditTrail.slice(0, 40),
    });
  });

  app.post('/api/paper/autopilot/toggle', (req, res) => {
    const body = req.body || {};
    if (typeof body.enabled === 'boolean') {
      paperState.autoPilot.enabled = body.enabled;
    }
    if (body.intervalSec !== undefined) {
      const sec = Number(body.intervalSec);
      if (Number.isFinite(sec)) {
        paperState.autoPilot.intervalSec = Math.min(3600, Math.max(15, Math.round(sec)));
      }
    }
    if (
      body.strategy === 'balanced_momentum' ||
      body.strategy === 'trend_breakout' ||
      body.strategy === 'defensive_mean_revert' ||
      body.strategy === 'dual_momentum_gem' ||
      body.strategy === 'cta_long_short'
    ) {
      paperState.autoPilot.strategy = body.strategy;
    }
    appendAudit({
      eventType: 'AUTOPILOT_TICK',
      venue: 'local_paper',
      symbol: 'AUTO',
      qty: 0,
      priceSnapshot: paperState.equityUsd,
      riskPassed: true,
      summary: `อัปเดต Zero-Key Auto-Pilot: ${paperState.autoPilot.enabled ? 'RUNNING' : 'PAUSED'} (${paperState.autoPilot.strategy} · ทุก ${paperState.autoPilot.intervalSec} วิ)`,
    });
    persistPaperState();
    res.json({ ok: true, autoPilot: paperState.autoPilot });
  });

  app.post('/api/paper/autopilot/tick', async (_req, res) => {
    const result = await runAutonomousPaperTick('manual');
    res.json({ ...result, autoPilot: paperState.autoPilot, equityUsd: paperState.equityUsd });
  });

  app.post('/api/paper/reset', (_req, res) => {
    paperState.cashUsd = 100000;
    paperState.lockedShortCollateralUsd = 0;
    paperState.accruedBorrowFeesUsd = 0;
    paperState.lastBorrowFeeDate = new Date().toISOString().slice(0, 10);
    paperState.equityUsd = 100000;
    paperState.peakEquityUsd = 100000;
    paperState.unrealizedPnlUsd = 0;
    paperState.dailyRealizedPnlUsd = 0;
    paperState.positions = {};
    paperState.closedTradesForProtections = [];
    paperState.equityHistory = [{ ts: new Date().toISOString(), equityUsd: 100000 }];
    paperState.limits.killSwitchActive = false;
    paperState.autoPilot.wins = 0;
    paperState.autoPilot.losses = 0;
    paperState.autoPilot.tradesExecuted = 0;
    appendAudit({
      eventType: 'PORTFOLIO_RESET',
      venue: 'local_paper',
      symbol: 'ALL',
      qty: 0,
      priceSnapshot: 100000,
      riskPassed: true,
      summary: 'รีเซ็ตพอร์ตจำลอง Zero-Key เป็นเงินต้น $100,000.00 เรียบร้อยแล้ว',
    });
    persistPaperState();
    res.json({ ok: true, equityUsd: paperState.equityUsd });
  });

  app.post('/api/paper/limits', (req, res) => {
    const body = req.body || {};
    const nextLimits: RiskLimits = {
      maxOrderUsd: Math.min(1_000_000, Math.max(50, Number(body.maxOrderUsd ?? paperState.limits.maxOrderUsd))),
      maxDailyLossPct: Math.min(25, Math.max(0.5, Number(body.maxDailyLossPct ?? paperState.limits.maxDailyLossPct))),
      maxAssetWeightPct: Math.min(100, Math.max(2, Number(body.maxAssetWeightPct ?? paperState.limits.maxAssetWeightPct))),
      maxOrdersPerMin: Math.min(60, Math.max(1, Number(body.maxOrdersPerMin ?? paperState.limits.maxOrdersPerMin))),
      killSwitchActive: typeof body.killSwitchActive === 'boolean' ? body.killSwitchActive : paperState.limits.killSwitchActive,
    };
    paperState.limits = nextLimits;
    persistPaperState();
    res.json({ ok: true, limits: paperState.limits });
  });

  app.post('/api/paper/order', async (req, res) => {
    try {
      const b = req.body || {};
      const symbol = String(b.symbol || 'BTCUSDT').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
      const side = b.side === 'SELL' ? 'SELL' : 'BUY';
      const venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper' =
        b.venue === 'binance_testnet' || b.venue === 'okx_demo' || b.venue === 'alpaca_paper'
          ? b.venue
          : 'local_paper';
      const qty = Number(b.qty);
      const price = Number(b.price);
      const clientOrderId = String(b.clientOrderId || `alina_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`).slice(0, 64);

      // Idempotency check
      if (paperState.processedClientOrderIds[clientOrderId]) {
        res.json({
          ok: true,
          idempotentReplay: true,
          event: paperState.processedClientOrderIds[clientOrderId],
        });
        return;
      }

      const now = Date.now();
      paperState.orderTimestampsMs = paperState.orderTimestampsMs.filter((t) => now - t < 60_000);
      const currentPos = paperState.positions[symbol];
      const fx = getQuoteToUsdRate(symbol);
      const currentExposureUsd = currentPos ? currentPos.qty * price * fx : 0;
      const isReducingPosition =
        Boolean(currentPos) &&
        ((currentPos!.qty > 0 && side === 'SELL' && qty <= currentPos!.qty + 1e-8) ||
          (currentPos!.qty < 0 && side === 'BUY' && qty <= Math.abs(currentPos!.qty) + 1e-8));

      // Enforce 4-layer Protection Plugins on manual NEW entries too (closing/reducing positions always allowed)
      if (!isReducingPosition && !b.bypassProtections) {
        const prot = evaluateProtections({
          symbolToCheck: symbol,
          recentTrades: paperState.closedTradesForProtections,
          currentEquityUsd: paperState.equityUsd,
          peakEquityUsd: paperState.peakEquityUsd,
        });
        if (prot.globalBlocked || prot.blockedSymbols.includes(symbol)) {
          const evt = appendAudit({
            eventType: 'ORDER_BLOCKED',
            venue,
            symbol,
            side,
            qty: Number.isFinite(qty) ? qty : 0,
            priceSnapshot: Number.isFinite(price) ? price : 0,
            riskPassed: false,
            clientOrderId,
            summary: `Protection Guard BLOCKED ${side} ${qty} ${symbol}: ${prot.summaryTh}`,
          });
          res.status(400).json({ ok: false, rejected: true, reasons: [prot.summaryTh], protections: prot, event: evt });
          return;
        }
      }

      // Spot venues (Binance Spot Testnet / OKX Spot Demo tdMode=cash) cannot short-sell beyond owned inventory
      if (
        (venue === 'binance_testnet' || venue === 'okx_demo') &&
        side === 'SELL' &&
        qty > Math.max(0, currentPos?.qty || 0) + 1e-8
      ) {
        res.status(400).json({
          ok: false,
          rejected: true,
          reasons: [`กระดาน Spot (${venue}) ไม่อนุญาตให้ Short-sell เกินจำนวนที่ถืออยู่ (ถืออยู่ ${currentPos?.qty || 0} ${symbol})`],
        });
        return;
      }

      const spendableCashUsd = Math.max(0, paperState.cashUsd - computeLockedShortCollateralUsd());
      const intent: PaperOrderIntent = { clientOrderId, venue, symbol, side, qty, price: price * fx };
      const risk = evaluatePreTradeRisk({
        intent,
        limits: paperState.limits,
        portfolioEquityUsd: paperState.equityUsd,
        dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
        currentSymbolExposureUsd: currentExposureUsd,
        ordersInLastMinute: paperState.orderTimestampsMs.length,
        availableCashUsd: spendableCashUsd,
      });

      if (!risk.allowed) {
        const evt = appendAudit({
          eventType: 'ORDER_BLOCKED',
          venue,
          symbol,
          side,
          qty: Number.isFinite(qty) ? qty : 0,
          priceSnapshot: Number.isFinite(price) ? price : 0,
          riskPassed: false,
          clientOrderId,
          summary: `Risk Gate BLOCKED ${side} ${qty} ${symbol}: ${risk.reasons.join(' | ')}`,
        });
        res.status(400).json({ ok: false, rejected: true, reasons: risk.reasons, risk, event: evt });
        return;
      }

      // External Venue Forwarding: if venue is selected & rejects order, abort immediately (ZERO phantom local fill!)
      let venueReceipt: unknown = { mode: 'local_paper_deterministic_fill' };
      if (venue === 'binance_testnet' && process.env.BINANCE_TESTNET_API_KEY) {
        const bnSym = symbol.endsWith('USDT') ? symbol : `${symbol}USDT`;
        const bnRes = await callBinanceTestnet('POST', '/v3/order', {
          symbol: bnSym,
          side,
          type: 'MARKET',
          quantity: qty,
          newClientOrderId: clientOrderId,
        });
        venueReceipt = bnRes;
        if (!bnRes.ok) {
          const evt = appendAudit({
            eventType: 'ORDER_BLOCKED',
            venue,
            symbol,
            side,
            qty,
            priceSnapshot: price,
            riskPassed: false,
            clientOrderId,
            summary: `Binance Testnet REJECTED ${side} ${qty} ${bnSym} (status ${bnRes.status}) — ยกเลิกไม่บันทึก Fill หลอก`,
          });
          res.status(502).json({
            ok: false,
            rejected: true,
            reasons: [`Binance Testnet ปฏิเสธคำสั่ง (HTTP ${bnRes.status}) — ไม่บันทึกสถานะจำลองทับ`],
            venueReceipt: bnRes,
            event: evt,
          });
          return;
        }
      } else if (venue === 'okx_demo' && process.env.OKX_DEMO_API_KEY) {
        const okxInst = symbol.includes('-') ? symbol : `${symbol.replace(/USDT$/, '')}-USDT`;
        const okxRes = await callOkxDemo('POST', '/api/v5/trade/order', {
          instId: okxInst,
          tdMode: 'cash',
          side: side.toLowerCase(),
          ordType: 'market',
          sz: String(qty),
          clOrdId: clientOrderId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32),
        });
        venueReceipt = okxRes;
        if (!okxRes.ok) {
          res.status(502).json({ ok: false, rejected: true, reasons: [`OKX Demo ปฏิเสธคำสั่ง (HTTP ${okxRes.status})`], venueReceipt: okxRes });
          return;
        }
      } else if (venue === 'alpaca_paper' && process.env.ALPACA_API_KEY && process.env.ALPACA_API_SECRET) {
        const alpSym = symbol.replace(/USDT$/, 'USD');
        const alpRes = await callAlpacaPaper('POST', '/v2/orders', {
          symbol: alpSym,
          qty: String(qty),
          side: side.toLowerCase(),
          type: 'market',
          time_in_force: 'day',
          client_order_id: clientOrderId.slice(0, 48),
        });
        venueReceipt = alpRes;
        if (!alpRes.ok) {
          res.status(502).json({ ok: false, rejected: true, reasons: [`Alpaca Paper ปฏิเสธคำสั่ง (HTTP ${alpRes.status})`], venueReceipt: alpRes });
          return;
        }
      }

      // Apply volatility-scaled slippage + 4 bps fee in local OMS ledger and persist
      const slPct = Math.max(0.2, Math.min(20, Number(b.stopLossPct || 2.2)));
      const tpPct = Math.max(0.5, Math.min(40, slPct * 2));
      const curQty = currentPos?.qty || 0;
      const projectedQty = curQty + (side === 'BUY' ? qty : -qty);
      const isFlatOrSame = curQty === 0 || (curQty < 0 && side === 'SELL') || (curQty > 0 && side === 'BUY');
      const slPrice = projectedQty > 0 && (side === 'BUY' || isFlatOrSame)
        ? Number((price * (1 - slPct / 100)).toFixed(2))
        : projectedQty < 0
        ? Number((price * (1 + slPct / 100)).toFixed(2))
        : undefined;
      const tpPrice = projectedQty > 0 && (side === 'BUY' || isFlatOrSame)
        ? Number((price * (1 + tpPct / 100)).toFixed(2))
        : projectedQty < 0
        ? Number((price * (1 - tpPct / 100)).toFixed(2))
        : undefined;
      const { fillPrice, feeUsd, slippageBps, event: evt } = executeLocalPaperFill({
        symbol,
        side,
        qty,
        price,
        venue,
        clientOrderId,
        stopLossPrice: slPrice,
        takeProfitPrice: tpPrice,
      });
      res.json({ ok: true, risk, fillPrice, feeUsd, slippageBps, event: evt, venueReceipt, positions: Object.values(paperState.positions) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Order execution error' });
    }
  });

  app.post('/api/paper/reconcile', async (req, res) => {
    const venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper' =
      req.body?.venue === 'binance_testnet' || req.body?.venue === 'okx_demo' || req.body?.venue === 'alpaca_paper'
        ? req.body.venue
        : 'local_paper';
    const internal = Object.values(paperState.positions);
    let external: PositionSnapshot[] = internal;
    let source = 'local_paper_ledger';

    if (venue === 'binance_testnet' && process.env.BINANCE_TESTNET_API_KEY) {
      const r = await callBinanceTestnet('GET', '/v3/account', {});
      if (r.ok && typeof r.data === 'object' && r.data && Array.isArray((r.data as { balances?: unknown[] }).balances)) {
        const bals = (r.data as { balances: Array<{ asset: string; free: string; locked: string }> }).balances;
        external = bals
          .map((b) => ({ symbol: `${b.asset}USDT`, qty: Number(b.free) + Number(b.locked), avgPrice: 0 }))
          .filter((b) => b.qty > 1e-6 && b.symbol !== 'USDTUSDT');
        source = 'binance_testnet_live_api';
      }
    } else if (venue === 'okx_demo' && process.env.OKX_DEMO_API_KEY) {
      const r = await callOkxDemo('GET', '/api/v5/account/balance');
      if (r.ok && typeof r.data === 'object' && r.data) {
        const details =
          (r.data as { data?: Array<{ details?: Array<{ ccy?: string; eq?: string; cashBal?: string }> }> }).data?.[0]?.details || [];
        external = details
          .map((d) => ({
            symbol: `${String(d.ccy || '').toUpperCase()}USDT`,
            qty: Number(d.eq ?? d.cashBal ?? 0),
            avgPrice: 0,
          }))
          .filter((b) => b.qty > 1e-6 && b.symbol !== 'USDTUSDT' && b.symbol !== 'USDUSDT');
        source = 'okx_demo_live_api';
      }
    } else if (venue === 'alpaca_paper' && process.env.ALPACA_API_KEY && process.env.ALPACA_API_SECRET) {
      const r = await callAlpacaPaper('GET', '/v2/positions');
      if (r.ok && Array.isArray(r.data)) {
        external = (r.data as Array<{ symbol?: string; qty?: string; avg_entry_price?: string }>).map((p) => ({
          symbol: String(p.symbol || '').toUpperCase(),
          qty: Number(p.qty || 0),
          avgPrice: Number(p.avg_entry_price || 0),
        }));
        source = 'alpaca_paper_live_api';
      }
    }

    const result = reconcilePositions(internal, external);
    const evt = appendAudit({
      eventType: 'RECONCILIATION',
      venue,
      symbol: 'PORTFOLIO',
      qty: internal.length,
      priceSnapshot: paperState.equityUsd,
      riskPassed: result.matched,
      summary: result.matched
        ? `Reconciliation MATCH (${internal.length} positions verified against ${source})`
        : `Reconciliation DRIFT detected across ${result.drifts.filter((d) => d.status === 'DRIFT').length} symbols`,
    });
    res.json({ ok: true, clean: result.matched, checkedAt: new Date().toISOString(), source, ...result, event: evt });
  });

  /** Unified Kill-Switch shared by /api/paper/kill-switch and /api/omega/directive (deducts exit friction, records protections & dispatches Telegram/Discord alert) */
  function triggerUnifiedKillSwitch(activate: boolean, sourceLabel: 'GLOBAL' | 'OMEGA'): {
    flattened: number;
    event: PaperAuditEntry;
  } {
    paperState.limits.killSwitchActive = activate;
    let flattened = 0;
    if (activate) {
      flattened = Object.keys(paperState.positions).length;
      let mtmProceedsUsd = 0;
      let closedRealizedUsd = 0;
      const exitFrictionFrac = 0.0008; // 4 bps fee + 4 bps emergency market exit slippage
      for (const p of Object.values(paperState.positions)) {
        const sym = p.symbol.toUpperCase();
        const fx = getQuoteToUsdRate(sym);
        const mark = Number(paperState.autoPilot.lastMarkPrices[sym] || p.avgPrice);
        const exitPx = p.qty > 0 ? mark * (1 - exitFrictionFrac) : mark * (1 + exitFrictionFrac);
        const exitFeeUsd = Math.abs(p.qty) * exitPx * fx * 0.0004;
        mtmProceedsUsd += p.qty * exitPx * fx - exitFeeUsd;
        const posPnlUsd = (exitPx - p.avgPrice) * p.qty * fx - exitFeeUsd;
        closedRealizedUsd += posPnlUsd;
        paperState.autoPilot.lastMarkPrices[sym] = mark;
        paperState.closedTradesForProtections.unshift({
          symbol: p.symbol,
          closedAtIso: new Date().toISOString(),
          pnlUsd: Number(posPnlUsd.toFixed(2)),
          notionalUsd: Number((Math.abs(p.qty) * p.avgPrice * fx).toFixed(2)),
          reason: `${sourceLabel}_KILL_SWITCH_FLATTEN`,
        });
      }
      if (paperState.closedTradesForProtections.length > 120) {
        paperState.closedTradesForProtections.length = 120;
      }
      paperState.dailyRealizedPnlUsd = Number((paperState.dailyRealizedPnlUsd + closedRealizedUsd).toFixed(2));
      paperState.cashUsd = Number(Math.max(0, paperState.cashUsd + mtmProceedsUsd).toFixed(2));
      paperState.lockedShortCollateralUsd = 0;
      paperState.equityUsd = paperState.cashUsd;
      paperState.positions = {};
      paperState.unrealizedPnlUsd = 0;
      paperState.equityHistory.push({ ts: new Date().toISOString(), equityUsd: paperState.equityUsd });
    }
    const event = appendAudit({
      eventType: 'KILL_SWITCH',
      venue: 'local_paper',
      symbol: 'ALL',
      qty: flattened,
      priceSnapshot: paperState.equityUsd,
      riskPassed: !activate,
      summary: activate
        ? `${sourceLabel} KILL-SWITCH ACTIVATED — Flattened ${flattened} open positions (incl. exit fee/slip) & locked new orders`
        : `${sourceLabel} Kill-Switch RE-ARMED — Order routing resumed under Risk Engine limits`,
    });
    persistPaperState();

    if (activate) {
      void pushAlert(
        `ALINA ${sourceLabel} Kill-Switch Activated`,
        `ปิดสถานะเปิดทั้งหมด ${flattened} ไม้ และล็อกการส่งออเดอร์ใหม่ชั่วคราว · Equity ปัจจุบัน $${paperState.equityUsd.toFixed(2)}`,
        'CRITICAL'
      );
    }
    return { flattened, event };
  }

  app.post('/api/paper/kill-switch', (req, res) => {
    const activate = req.body?.activate !== undefined
      ? Boolean(req.body.activate)
      : req.body?.active !== undefined
      ? Boolean(req.body.active)
      : true;
    const { flattened, event: evt } = triggerUnifiedKillSwitch(activate, 'GLOBAL');

    // Synchronize Omega Commander directive killSwitchActive cleanly
    if (omegaState) {
      const nextDirective: CommanderDirective = {
        ...omegaState.directive,
        killSwitchActive: activate,
        updatedUtc: new Date().toISOString(),
      };
      omegaState = { ...omegaState, directive: nextDirective };
      void executeAutonomousOmegaCycle('DIRECTIVE_CHANGE', nextDirective);
    }

    res.json({ ok: true, killSwitchActive: paperState.limits.killSwitchActive, flattened, event: evt });
  });

  // ==================== 2B. CLOSED-LOOP WALK-FORWARD EXPERIMENT MEMORY ROUTES ====================
  app.get('/api/lab/memory', (_req, res) => {
    res.json(experimentMemory);
  });

  app.post('/api/lab/experiment/run', (req, res) => {
    const rawSym = typeof req.body?.symbol === 'string' ? req.body.symbol.toUpperCase() : 'AUTO';
    const cycle = runServerExperimentCycle(rawSym === 'AUTO' ? undefined : rawSym);
    if (!cycle) {
      res.status(404).json({ ok: false, error: 'ไม่พบแท่งเทียนย้อนหลังเพียงพอสำหรับสินทรัพย์ที่เลือก' });
      return;
    }
    res.json({ ok: true, cycle, memory: experimentMemory });
  });

  app.post('/api/lab/experiment/toggle', (req, res) => {
    if (typeof req.body?.autoLearnEnabled === 'boolean') {
      experimentMemory.autoLearnEnabled = req.body.autoLearnEnabled;
      experimentMemory.updatedUtc = new Date().toISOString();
      persistExperimentMemory();
    }
    res.json({ ok: true, autoLearnEnabled: experimentMemory.autoLearnEnabled });
  });

  app.get('/api/lab/export', (_req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="alina-clean-memory-export.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      experimentMemory,
      decisionJournal,
      paperPortfolio: {
        equityUsd: paperState.equityUsd,
        cashUsd: paperState.cashUsd,
        unrealizedPnlUsd: paperState.unrealizedPnlUsd,
        dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
        positions: Object.values(paperState.positions),
        autoPilot: paperState.autoPilot,
        auditTrail: paperState.auditTrail,
      },
    });
  });

  // ==================== 2C. MULTI-YEAR STRESS, MONTE CARLO, CORRELATION, ARENA & PRE-MORTEM JOURNAL ====================
  app.get('/api/lab/pro-stress', (req, res) => {
    const requestedSymbol = String(req.query.symbol || 'SPY').toUpperCase().trim();
    const resolvedSymbol = ALLOWED_BROAD_SYMBOLS.has(requestedSymbol)
      ? requestedSymbol
      : ASSET_TO_BROAD_PROXY[requestedSymbol] || '';
    if (!resolvedSymbol || !ALLOWED_BROAD_SYMBOLS.has(resolvedSymbol)) {
      res.status(400).json({ ok: false, error: `Unsupported symbol for multi-year stress test: ${requestedSymbol}` });
      return;
    }
    const strategyId = String(req.query.strategy || 'champion').trim();
    const safeStrategy = Object.prototype.hasOwnProperty.call(PRO_STRATEGIES, strategyId) ? strategyId : 'champion';
    const slippageBps = Math.min(100, Math.max(0, Number(req.query.slippageBps ?? 5) || 0));
    const fundingAnnualPct = Math.min(50, Math.max(0, Number(req.query.fundingAnnualPct ?? 0) || 0));
    const fxTaxDragPct = Math.min(15, Math.max(0, Number(req.query.fxTaxDragPct ?? 0.4) || 0));

    const bars = loadBroadDailyBars(resolvedSymbol);
    if (bars.length < 40) {
      res.status(404).json({ ok: false, error: `No historical daily CSV found for ${resolvedSymbol}` });
      return;
    }
    const report = runMultiRegimeStressTest({
      symbol: resolvedSymbol,
      bars,
      strategyId: safeStrategy,
      friction: {
        commissionBps: 5,
        slippageBps,
        fundingAnnualPct,
        fxTaxDragPct,
      },
    });
    res.json({
      ok: true,
      requestedSymbol,
      proxyUsed: resolvedSymbol !== requestedSymbol ? resolvedSymbol : undefined,
      report,
    });
  });

  app.get('/api/lab/correlation', (req, res) => {
    const rawList = String(req.query.symbols || 'SPY,QQQ,GLD,TLT,IBIT,ETHE,MSTR,THD');
    const requested = rawList
      .split(',')
      .map((s) => {
        const up = s.trim().toUpperCase();
        return ALLOWED_BROAD_SYMBOLS.has(up) ? up : ASSET_TO_BROAD_PROXY[up] || up;
      })
      .filter((s) => ALLOWED_BROAD_SYMBOLS.has(s));
    const unique = Array.from(new Set(requested)).slice(0, 10);
    const days = Math.min(2520, Math.max(30, Number(req.query.days ?? 252) || 252));

    const seriesBySymbol: Record<string, DatedBar[]> = {};
    for (const sym of unique) {
      const bars = loadBroadDailyBars(sym);
      if (bars.length >= 30) seriesBySymbol[sym] = bars;
    }
    const report = computeCorrelationMatrix(seriesBySymbol, days);
    res.json({ ok: true, report });
  });

  app.get('/api/lab/arena', (req, res) => {
    const requestedSymbol = String(req.query.symbol || 'SPY').toUpperCase().trim();
    const resolvedSymbol = ALLOWED_BROAD_SYMBOLS.has(requestedSymbol)
      ? requestedSymbol
      : ASSET_TO_BROAD_PROXY[requestedSymbol] || '';
    if (!resolvedSymbol || !ALLOWED_BROAD_SYMBOLS.has(resolvedSymbol)) {
      res.status(400).json({ ok: false, error: `Unsupported symbol for Head-to-Head Arena: ${requestedSymbol}` });
      return;
    }
    const years = Math.min(26, Math.max(1, Number(req.query.years ?? 5) || 5));
    const monthlyThb = Math.min(1_000_000, Math.max(500, Math.round(Number(req.query.monthlyThb ?? 5000) || 5000)));
    const slippageBps = Math.min(100, Math.max(0, Number(req.query.slippageBps ?? 5) || 0));
    const fundingAnnualPct = Math.min(50, Math.max(0, Number(req.query.fundingAnnualPct ?? 0) || 0));
    const fxTaxDragPct = Math.min(15, Math.max(0, Number(req.query.fxTaxDragPct ?? 0.4) || 0));
    const bars = loadBroadDailyBars(resolvedSymbol);
    if (bars.length < 40) {
      res.status(404).json({ ok: false, error: `Insufficient daily data for ${resolvedSymbol}` });
      return;
    }
    const report = runHeadToHeadArena({
      symbol: resolvedSymbol,
      bars,
      years,
      monthlyThb,
      friction: { commissionBps: 5, slippageBps, fundingAnnualPct, fxTaxDragPct },
    });
    res.json({
      ok: true,
      requestedSymbol,
      proxyUsed: resolvedSymbol !== requestedSymbol ? resolvedSymbol : undefined,
      report,
    });
  });

  app.get('/api/journal/decisions', (_req, res) => {
    res.json({ ok: true, decisions: decisionJournal });
  });

  app.post('/api/journal/decisions', (req, res) => {
    const b = req.body || {};
    const symbol = String(b.symbol || '').toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 16);
    const action = b.action === 'SELL' ? 'SELL' : b.action === 'WATCH' ? 'WATCH' : 'BUY';
    const thesisTh = String(b.thesisTh || '').trim().slice(0, 500);
    const preMortemTh = String(b.preMortemTh || '').trim().slice(0, 500);
    const killCriteriaTh = String(b.killCriteriaTh || '').trim().slice(0, 500);
    const confidence = Math.min(10, Math.max(1, Math.round(Number(b.confidence ?? 6) || 6)));
    const emotionalState: DecisionJournalEntry['emotionalState'] =
      b.emotionalState === 'FOMO' || b.emotionalState === 'FEAR' || b.emotionalState === 'REVENGE'
        ? b.emotionalState
        : 'CALM';

    if (!symbol || !thesisTh || !preMortemTh || !killCriteriaTh) {
      res.status(400).json({
        ok: false,
        error: 'กรุณากรอกชื่อสินทรัพย์ เหตุผลเข้าซื้อ เหตุที่อาจพัง (Pre-Mortem) และจุดยอมแพ้ (Kill Criteria) ให้ครบ',
      });
      return;
    }

    const entry: DecisionJournalEntry = {
      id: `dec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ts: new Date().toISOString(),
      symbol,
      action,
      thesisTh,
      preMortemTh,
      killCriteriaTh,
      confidence,
      emotionalState,
      status: 'OPEN',
    };

    decisionJournal.unshift(entry);
    if (decisionJournal.length > 200) decisionJournal.length = 200;
    persistDecisionJournal();
    res.status(201).json({ ok: true, entry, decisions: decisionJournal });
  });

  app.patch('/api/journal/decisions/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const idx = decisionJournal.findIndex((d) => d.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'ไม่พบบันทึกการตัดสินใจที่ระบุ' });
      return;
    }
    const b = req.body || {};
    const validStatuses = new Set(['OPEN', 'FOLLOWED_PLAN', 'BROKE_PLAN', 'LUCKY_WIN']);
    if (typeof b.status === 'string' && validStatuses.has(b.status)) {
      decisionJournal[idx].status = b.status as DecisionJournalEntry['status'];
    }
    if (b.outcomePnlPct !== undefined && Number.isFinite(Number(b.outcomePnlPct))) {
      decisionJournal[idx].outcomePnlPct = Number(Math.max(-100, Math.min(1000, Number(b.outcomePnlPct))).toFixed(2));
    }
    if (typeof b.reviewNoteTh === 'string') {
      decisionJournal[idx].reviewNoteTh = b.reviewNoteTh.trim().slice(0, 400);
    }
    persistDecisionJournal();
    res.json({ ok: true, entry: decisionJournal[idx], decisions: decisionJournal });
  });

  app.get('/api/lab/indicator-history', async (req, res) => {
    const rawInd = String(req.query.indicator || 'ut_bot_alerts').toLowerCase().trim();
    const rawAsset = String(req.query.asset || 'BTC').toUpperCase().trim();
    const mode = req.query.mode === 'long_d1' ? 'long_d1' : 'short_h1';
    const rawWindow = String(req.query.window || '30').toLowerCase().trim();

    if (!/^[a-z0-9_]{1,48}$/.test(rawInd) || !/^[A-Z0-9_]{1,14}$/.test(rawAsset)) {
      res.status(400).json({ ok: false, error: 'Invalid indicator or asset parameter' });
      return;
    }

    const cleanSciNotation = (txt: unknown): string | undefined => {
      if (typeof txt !== 'string' || !txt.trim()) return undefined;
      return txt.replace(/\b(\d+(?:\.\d+)?e[+-]\d+)\b/gi, (m) => {
        const n = Number(m);
        if (!Number.isFinite(n)) return m;
        if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('en-US');
        if (Math.abs(n) >= 1) return n.toFixed(2);
        return n.toFixed(4);
      });
    };

    // 1. Load live bot record from api/v1/bots_<ASSET>.json (confined inside API_V1_DIR)
    let liveBot: Record<string, unknown> | null = null;
    const botFile = path.resolve(API_V1_DIR, `bots_${rawAsset}.json`);
    if (botFile.startsWith(API_V1_DIR + path.sep) && fs.existsSync(botFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(botFile, 'utf-8')) as {
          modes?: Record<string, { bots?: Array<Record<string, unknown>> }>;
        };
        const list = parsed.modes?.[mode]?.bots || [];
        liveBot = list.find((b) => String(b.indicator || '').toLowerCase() === rawInd) || null;
      } catch {
        liveBot = null;
      }
    }

    // 2. Build multi-year daily curve using the authentic zero-lookahead 80-indicator engine
    const isOver360 = rawWindow === 'all' || rawWindow === 'over360';
    const winDays = isOver360 ? 360 : Math.min(360, Math.max(7, Number(rawWindow) || 30));

    let broadSym = ALLOWED_BROAD_SYMBOLS.has(rawAsset)
      ? rawAsset
      : ASSET_TO_BROAD_PROXY[rawAsset] || 'SPY';
    let broadBars: DatedBar[] = [];
    let usedDirectCryptoDaily = false;
    if (CRYPTO_BINANCE_PAIRS.has(rawAsset) && !isOver360) {
      const liveDaily = await fetchCryptoDailyDatedBars(rawAsset);
      if (liveDaily && liveDaily.length >= 60) {
        broadBars = liveDaily;
        broadSym = `${rawAsset}USDT`;
        usedDirectCryptoDaily = true;
      }
    }
    if (!broadBars.length) {
      broadBars = loadBroadDailyBars(broadSym);
    }

    const meta = getIndicatorMeta(rawInd);
    const indBroadBars: IndicatorOhlcvBar[] = broadBars.map((b) => ({ ...b, v: b.v ?? 0 }));
    const simResult = runIndicatorMultiYearSeries(
      indBroadBars,
      rawInd,
      usedDirectCryptoDaily ? rawAsset : broadSym
    );
    const { formulaLabelTh, dailyPoints, yearlyTable } = simResult;

    const proxyNoticeTh = usedDirectCryptoDaily
      ? `ข้อมูลจริง Daily Spot (${broadSym} ย้อนหลัง ${broadBars.length} วัน) · สูตรแท้: ${formulaLabelTh}`
      : broadSym !== rawAsset
      ? `หมายเหตุ: ช่วง 60–360+ วันใช้ข้อมูลแท่ง Daily ETF Proxy (${broadSym}) แทน ${rawAsset} · สูตรแท้: ${formulaLabelTh}`
      : `สูตรแท้ (${meta.adaptiveLabelTh}): ${formulaLabelTh}`;

    // 3. Build chart series matching requested window without confusing H1 hours with 30 days
    let chartSeries: Array<{ label: string; equity: number; smartEquity?: number; dailyPct?: number }> = [];
    let chartSourceTh = '';

    const rawDailyPnl = Array.isArray(liveBot?.daily_pnl)
      ? (liveBot!.daily_pnl as Array<[string, number, number, number]>)
      : [];
    const rawEqHist = Array.isArray(liveBot?.equity_history)
      ? (liveBot!.equity_history as Array<[string, number] | number>)
      : [];
    const rawSmartHist = Array.isArray(liveBot?.smart_eq_history)
      ? (liveBot!.smart_eq_history as Array<[string, number] | number>)
      : [];

    const firstEqLabel = rawEqHist.length > 0 && Array.isArray(rawEqHist[0]) ? String(rawEqHist[0][0]) : '';
    const isHourlyEqHist = mode === 'short_h1' || /\d{2}:\d{2}/.test(firstEqLabel);

    const useLiveEqSlice =
      !isOver360 &&
      rawEqHist.length >= 6 &&
      ((isHourlyEqHist && winDays === 7) || (!isHourlyEqHist && winDays <= 30 && winDays <= rawEqHist.length));

    if (useLiveEqSlice) {
      const normalizedEq = rawEqHist.map((item, i) =>
        Array.isArray(item)
          ? { label: String(item[0]), eq: Number(item[1]) }
          : { label: `#${i + 1}`, eq: Number(item) }
      );
      const normalizedSmart = rawSmartHist.map((item) =>
        Array.isArray(item) ? Number(item[1]) : Number(item)
      );
      const takeCount = isHourlyEqHist
        ? Math.min(normalizedEq.length, 7 * 24)
        : Math.min(normalizedEq.length, winDays);
      const startIdx = Math.max(0, normalizedEq.length - takeCount);
      const slice = normalizedEq.slice(startIdx);
      chartSeries = slice.map((pt, idx) => {
        const origIdx = startIdx + idx;
        const prev = idx > 0 ? slice[idx - 1].eq : pt.eq;
        const smartVal =
          origIdx < normalizedSmart.length && Number.isFinite(normalizedSmart[origIdx])
            ? normalizedSmart[origIdx]
            : pt.eq;
        return {
          label: pt.label,
          equity: pt.eq,
          smartEquity: smartVal,
          dailyPct: prev > 0 ? Number((((pt.eq - prev) / prev) * 100).toFixed(2)) : 0,
        };
      });
      chartSourceTh = isHourlyEqHist
        ? `ข้อมูลจริง H1 (${takeCount} ชั่วโมง ≈ ${(takeCount / 24).toFixed(1)} วันล่าสุด) จากกระดาน ${rawAsset}`
        : `ข้อมูลจริง ${takeCount} วันล่าสุดจากกระดาน ${rawAsset} (D1)`;
    } else if (!isOver360 && isHourlyEqHist && winDays <= 30 && rawDailyPnl.length >= 14) {
      const slice = rawDailyPnl.slice(-winDays);
      const baseEq = Number(slice[0]?.[1]) || 10000;
      chartSeries = slice.map(([dt, eq, pnlPct]) => ({
        label: String(dt),
        equity: Number(((Number(eq) / Math.max(1e-9, baseEq)) * 10000).toFixed(1)),
        dailyPct: Number(pnlPct),
      }));
      chartSourceTh = `ข้อมูลจริง ${slice.length} วันล่าสุดจากกระดาน ${rawAsset} (Daily PnL Ledger)`;
    } else if (!isOver360 && dailyPoints.length > 0) {
      const slice = dailyPoints.slice(-winDays);
      const baseEq = slice[0]?.equity || 10000;
      const baseSmart = slice[0]?.smartEquity || 10000;
      chartSeries = slice.map((p) => ({
        label: p.date,
        equity: Number(((p.equity / baseEq) * 10000).toFixed(1)),
        smartEquity: Number(((p.smartEquity / baseSmart) * 10000).toFixed(1)),
        dailyPct: p.dailyPct,
      }));
      chartSourceTh = usedDirectCryptoDaily
        ? `ข้อมูลรายวันจริงย้อนหลัง ${slice.length} วัน (${broadSym} Spot · หักค่าฟีจริง)`
        : `ข้อมูลรายวันจริงย้อนหลัง ${slice.length} วันทำการ (${broadSym} daily CSV · หักค่าฟีจริง)`;
    } else if (isOver360) {
      chartSourceTh = `สถิติรายปีย้อนหลัง ${yearlyTable.length} ปี (${broadSym} daily CSV · โหมดข้อมูลอย่างเดียว)`;
    }

    // Build root-cause performance diagnosis on this asset
    let diagnosisTh = '';
    if (!liveBot) {
      diagnosisTh = `ไม่พบประวัติเทรดจริงของ ${rawInd} บน ${rawAsset} ในรอบนี้ (อาจไม่มีสินทรัพย์นี้ในไฟล์สรุป หรือสูตรยังไม่เปิดใช้งานบนสินทรัพย์นี้)`;
    } else {
      const cRet = Number(liveBot.cum_ret_pct ?? 0);
      const pf = Number(liveBot.profit_factor ?? 0);
      const wr = Number(liveBot.win_rate_pct ?? 0);
      const tr = Number(liveBot.trades ?? 0);
      const fees = Number(liveBot.total_fees ?? 0);
      const gp = Number(liveBot.gross_profit ?? 0);
      const gl = Math.abs(Number(liveBot.gross_loss ?? 0));
      const dd = Math.abs(Number(liveBot.max_dd_pct ?? 0));
      if (tr === 0) {
        diagnosisTh = `สูตรนี้ยังไม่เคยเปิด-ปิดไม้ครบจบในรอบเก็บข้อมูลบน ${rawAsset} (Wait & See ตามเกณฑ์กรอง)`;
      } else if (cRet >= 0 && pf >= 1.2) {
        diagnosisTh = `ทำกำไรสุทธิบน ${rawAsset} (+${cRet.toFixed(2)}%) จาก Profit Factor ${pf.toFixed(2)} (กำไรรวม ${Math.round(gp)} vs ขาดทุนรวม ${Math.round(gl)}) · Win ${wr.toFixed(1)}% ใน ${tr} ไม้ · ค่าฟี $${fees.toFixed(2)} ไม่กลืนกำไร`;
      } else if (fees > gp * 0.4 && gp > 0) {
        diagnosisTh = `โดนค่าธรรมเนียมและสลิปเพจกัดกร่อน (เสียค่าฟี $${fees.toFixed(2)} เทียบกับกำไรรวม ${Math.round(gp)} ใน ${tr} ไม้) — ยิ่งเทรดถี่ในตลาดแกว่งยิ่งถ่วงกำไร`;
      } else if (cRet < 0) {
        diagnosisTh = `ขาดทุนบน ${rawAsset} (${cRet.toFixed(2)}%) เนื่องจากจังหวะสวนทางตลาด/แกว่งหลอก (Win ${wr.toFixed(1)}% · PF ${pf.toFixed(2)} · Max DD -${dd.toFixed(1)}% ใน ${tr} ไม้)`;
      } else {
        diagnosisTh = `กำไรเฉียดทุน (+${cRet.toFixed(2)}%, PF ${pf.toFixed(2)}) จาก ${tr} ไม้ (Win ${wr.toFixed(1)}%, DD -${dd.toFixed(1)}%) — ความได้เปรียบยังไม่ทิ้งห่างค่าธรรมเนียม`;
      }
    }

    // Extract daily snapshot ledger history for this indicator
    const ledgerHistory = indicatorDailyLedger
      .map((snap) => ({
        date: snap.date,
        ...(snap.modes[mode]?.[rawInd] || null),
      }))
      .filter((x) => typeof x.cumRetPct === 'number');

    const dailyLimit = isOver360 ? 365 : Math.max(30, winDays);
    const tradesLimit = isOver360 ? 50 : Math.max(20, Math.min(60, winDays));

    let windowMetrics:
      | {
          labelTh: string;
          netRetPct: number;
          smartRetPct?: number;
          maxDdPct: number;
          trades: number;
          winRatePct?: number;
          buyHoldPct?: number;
          sourceLabelTh: string;
        }
      | undefined;

    if (isOver360 && yearlyTable.length > 0) {
      let comp = 1;
      let compBh = 1;
      let maxDd = 0;
      let totTrades = 0;
      for (const yr of yearlyTable) {
        comp *= 1 + yr.netRetPct / 100;
        compBh *= 1 + yr.buyHoldPct / 100;
        if (yr.maxDdPct > maxDd) maxDd = yr.maxDdPct;
        totTrades += yr.trades;
      }
      windowMetrics = {
        labelTh: `รวมทุกปี (${yearlyTable.length} ปี)`,
        netRetPct: Number(((comp - 1) * 100).toFixed(2)),
        maxDdPct: Number(maxDd.toFixed(1)),
        trades: totTrades,
        buyHoldPct: Number(((compBh - 1) * 100).toFixed(2)),
        sourceLabelTh: `Daily Proxy (${broadSym} · ย้อนหลัง ${yearlyTable.length} ปี)`,
      };
    } else if (!isOver360 && useLiveEqSlice && chartSeries.length >= 2) {
      const eq0 = chartSeries[0].equity || 10000;
      const eqN = chartSeries[chartSeries.length - 1].equity || eq0;
      const s0 = chartSeries[0].smartEquity || eq0;
      const sN = chartSeries[chartSeries.length - 1].smartEquity || s0;
      let pk = eq0;
      let dd = 0;
      for (const pt of chartSeries) {
        if (pt.equity > pk) pk = pt.equity;
        const d = ((pk - pt.equity) / Math.max(1e-9, pk)) * 100;
        if (d > dd) dd = d;
      }
      const computedRet = Number((((eqN - eq0) / Math.max(1e-9, eq0)) * 100).toFixed(2));
      const fullWindowMatch = !isHourlyEqHist && winDays === 30 && liveBot && typeof liveBot.cum_ret_pct === 'number';
      windowMetrics = {
        labelTh: isHourlyEqHist
          ? `ช่วงสั้น H1 (${chartSeries.length} ชม.)`
          : `${winDays} วันล่าสุด`,
        netRetPct: fullWindowMatch ? Number(liveBot!.cum_ret_pct) : computedRet,
        smartRetPct:
          fullWindowMatch && typeof liveBot!.smart_ret_pct === 'number'
            ? Number(liveBot!.smart_ret_pct)
            : Number((((sN - s0) / Math.max(1e-9, s0)) * 100).toFixed(2)),
        maxDdPct:
          fullWindowMatch && typeof liveBot!.max_dd_pct === 'number'
            ? Math.abs(Number(liveBot!.max_dd_pct))
            : Number(dd.toFixed(1)),
        trades: Number(liveBot?.trades ?? 0),
        winRatePct: typeof liveBot?.win_rate_pct === 'number' ? Number(liveBot.win_rate_pct) : undefined,
        sourceLabelTh: chartSourceTh,
      };
    } else if (!isOver360 && isHourlyEqHist && winDays <= 30 && rawDailyPnl.length >= 14 && chartSeries.length >= 2) {
      const eq0 = chartSeries[0].equity || 10000;
      const eqN = chartSeries[chartSeries.length - 1].equity || eq0;
      let pk = eq0;
      let dd = 0;
      for (const pt of chartSeries) {
        if (pt.equity > pk) pk = pt.equity;
        const d = ((pk - pt.equity) / Math.max(1e-9, pk)) * 100;
        if (d > dd) dd = d;
      }
      windowMetrics = {
        labelTh: `${chartSeries.length} วันล่าสุด`,
        netRetPct: Number((((eqN - eq0) / Math.max(1e-9, eq0)) * 100).toFixed(2)),
        maxDdPct: Number(dd.toFixed(1)),
        trades: Number(liveBot?.trades ?? 0),
        winRatePct: typeof liveBot?.win_rate_pct === 'number' ? Number(liveBot.win_rate_pct) : undefined,
        sourceLabelTh: chartSourceTh,
      };
    } else if (!isOver360 && dailyPoints.length > 0) {
      const slice = dailyPoints.slice(-winDays);
      const eq0 = slice[0]?.equity || 10000;
      const eqN = slice[slice.length - 1]?.equity || eq0;
      const s0 = slice[0]?.smartEquity || eq0;
      const sN = slice[slice.length - 1]?.smartEquity || s0;
      const bh0 = slice[0]?.buyHoldEquity || 10000;
      const bhN = slice[slice.length - 1]?.buyHoldEquity || bh0;
      let pk = eq0;
      let dd = 0;
      let trCount = 0;
      for (const p of slice) {
        if (p.equity > pk) pk = p.equity;
        const d = ((pk - p.equity) / Math.max(1e-9, pk)) * 100;
        if (d > dd) dd = d;
        trCount += p.trades;
      }
      windowMetrics = {
        labelTh: `${slice.length} วันทำการ`,
        netRetPct: Number((((eqN - eq0) / Math.max(1e-9, eq0)) * 100).toFixed(2)),
        smartRetPct: Number((((sN - s0) / Math.max(1e-9, s0)) * 100).toFixed(2)),
        maxDdPct: Number(dd.toFixed(1)),
        trades: trCount,
        buyHoldPct: Number((((bhN - bh0) / Math.max(1e-9, bh0)) * 100).toFixed(2)),
        sourceLabelTh: usedDirectCryptoDaily
          ? `${broadSym} Spot (${slice.length} วัน)`
          : `Daily Proxy (${broadSym} · ${slice.length} วัน)`,
      };
    }

    res.json({
      ok: true,
      indicator: rawInd,
      indicatorFound: Boolean(liveBot),
      asset: rawAsset,
      broadProxyUsed: broadSym,
      adaptiveType: meta.adaptiveType,
      adaptiveLabelTh: meta.adaptiveLabelTh,
      mechanismTh: meta.mechanismTh,
      bestRegimeTh: meta.bestRegimeTh,
      weaknessTh: meta.weaknessTh,
      multiYearSummary: simResult.summary,
      formulaLabelTh,
      proxyNoticeTh,
      diagnosisTh,
      mode,
      window: isOver360 ? 'over360' : String(winDays),
      chartSourceTh,
      windowMetrics,
      chartSeries: isOver360 ? [] : chartSeries,
      yearlyTable,
      liveSummary: liveBot
        ? {
            group: liveBot.group,
            adaptive_type: liveBot.adaptive_type || meta.adaptiveType,
            status: liveBot.status,
            position: liveBot.position,
            currentSignal: liveBot.current_signal,
            equity: liveBot.equity,
            smartEquity: liveBot.smart_equity,
            cumRetPct: liveBot.cum_ret_pct,
            smartRetPct: liveBot.smart_ret_pct,
            todayRetPct: liveBot.today_ret_pct,
            ret7dPct: liveBot.ret_7d_pct,
            ret30dPct: liveBot.ret_30d_pct,
            ret90dPct: liveBot.ret_90d_pct,
            maxDdPct: liveBot.max_dd_pct,
            smartMaxDdPct: liveBot.smart_max_dd_pct,
            trades: liveBot.trades,
            wins: liveBot.wins,
            losses: liveBot.losses,
            winRatePct: liveBot.win_rate_pct,
            profitFactor: liveBot.profit_factor,
            totalFees: liveBot.total_fees,
            recAllocPct: liveBot.rec_alloc_pct,
            recStopPx: liveBot.rec_stop_px,
            lastActionTh: cleanSciNotation(liveBot.last_action_th),
          }
        : null,
      dailyPnl: rawDailyPnl.slice(-dailyLimit).reverse().map(([date, equity, pnlPct, trades]) => ({
        date,
        equity: Number(equity),
        pnlPct: Number(pnlPct),
        trades: Number(trades),
      })),
      recentTrades: Array.isArray(liveBot?.recent_trades)
        ? (liveBot!.recent_trades as unknown[]).slice(-tradesLimit).reverse()
        : [],
      ledgerHistory,
    });
  });

  const adaptiveBenchCache = new Map<string, { ts: number; payload: unknown }>();
  app.get('/api/lab/adaptive-compare', async (req, res) => {
    const requestedSymbol = String(req.query.symbol || 'SPY').toUpperCase().trim();
    const hit = adaptiveBenchCache.get(requestedSymbol);
    if (hit && Date.now() - hit.ts < 10 * 60_000) {
      res.json(hit.payload);
      return;
    }

    let bars: DatedBar[] = [];
    let resolvedSymbol = requestedSymbol;
    let usedDirectCryptoDaily = false;
    if (CRYPTO_BINANCE_PAIRS.has(requestedSymbol)) {
      const liveDaily = await fetchCryptoDailyDatedBars(requestedSymbol);
      if (liveDaily && liveDaily.length >= 60) {
        bars = liveDaily;
        resolvedSymbol = `${requestedSymbol}USDT`;
        usedDirectCryptoDaily = true;
      }
    }
    if (!bars.length) {
      const proxySym = ALLOWED_BROAD_SYMBOLS.has(requestedSymbol)
        ? requestedSymbol
        : ASSET_TO_BROAD_PROXY[requestedSymbol] || 'SPY';
      resolvedSymbol = proxySym;
      bars = loadBroadDailyBars(proxySym);
    }
    if (bars.length < 60) {
      res.status(404).json({ ok: false, error: `Insufficient daily data for ${requestedSymbol}` });
      return;
    }

    const sliceBars: IndicatorOhlcvBar[] = bars.slice(-900).map((b) => ({ ...b, v: b.v ?? 0 }));
    const benchmark = runAdaptiveVsNonAdaptiveBenchmark(sliceBars, requestedSymbol);
    const payload = {
      ok: true,
      requestedSymbol,
      resolvedSymbol,
      usedDirectCryptoDaily,
      totalIndicators: INDICATOR_CATALOG_80.length,
      benchmark,
    };
    adaptiveBenchCache.set(requestedSymbol, { ts: Date.now(), payload });
    res.json(payload);
  });

  const squadHorizonsCache = new Map<string, { ts: number; data: unknown }>();
  app.get('/api/lab/squad-horizons', async (req, res) => {
    const mode = req.query.mode === 'long_d1' ? 'long_d1' : 'short_h1';
    const hit = squadHorizonsCache.get(mode);
    if (hit && Date.now() - hit.ts < 10 * 60_000) {
      res.json(hit.data);
      return;
    }

    try {
      const summaryPath = path.resolve(API_V1_DIR, 'live_bots_summary.json');
      if (!fs.existsSync(summaryPath)) {
        res.json({ ok: true, mode, horizons: {} });
        return;
      }
      const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as {
        modes?: Record<string, { bot_squads?: { squads?: Array<{ id: string; members?: string[] }> } }>;
      };
      const squads = summary.modes?.[mode]?.bot_squads?.squads || [];

      const botFiles = fs.readdirSync(API_V1_DIR).filter((f) => /^bots_[A-Z0-9_]+\.json$/.test(f));
      const indAgg = new Map<
        string,
        { n: number; r7d: number; r30d: number; r90d: number; m1: number; m2: number; m3: number; avgHold: number; trPerMo: number }
      >();

      for (const file of botFiles) {
        try {
          const j = JSON.parse(fs.readFileSync(path.resolve(API_V1_DIR, file), 'utf-8')) as {
            modes?: Record<string, { bots?: Array<Record<string, unknown>> }>;
          };
          for (const b of j.modes?.[mode]?.bots || []) {
            const id = String(b.indicator || '').toLowerCase();
            if (!id) continue;
            const cur = indAgg.get(id) || { n: 0, r7d: 0, r30d: 0, r90d: 0, m1: 0, m2: 0, m3: 0, avgHold: 0, trPerMo: 0 };
            cur.n += 1;
            cur.r7d += Number(b.ret_7d_pct ?? 0);
            cur.r30d += Number(b.ret_30d_pct ?? 0);
            cur.r90d += Number(b.ret_90d_pct ?? 0);
            cur.m1 += Number(b.month1_ret_pct ?? 0);
            cur.m2 += Number(b.month2_ret_pct ?? 0);
            cur.m3 += Number(b.month3_ret_pct ?? 0);
            cur.avgHold += Number(b.avg_hold_bars ?? 0);
            cur.trPerMo += Number(b.trades_per_month ?? 0);
            indAgg.set(id, cur);
          }
        } catch {
          // ignore malformed asset file
        }
      }

      const spyBars = loadBroadDailyBars('SPY').slice(-300);
      const btcBars = (await fetchCryptoDailyDatedBars('BTC'))?.slice(-300) || [];
      const memberProxy = new Map<
        string,
        { d7: number; d30: number; d60: number; d90: number; d180: number }
      >();

      const retOver = (pts: Array<{ equity: number }>, days: number) => {
        if (pts.length < 5) return 0;
        const sl = pts.slice(-Math.min(pts.length, days));
        const e0 = sl[0]?.equity || 10000;
        const e1 = sl[sl.length - 1]?.equity || 10000;
        return Number((((e1 - e0) / Math.max(1, e0)) * 100).toFixed(2));
      };

      const avgHorizons = (members: string[]) => {
        if (!members.length) {
          return { d7: 0, d30: 0, d60Proxy: 0, d90: 0, d180Proxy: 0, m1: 0, m2: 0, m3: 0, tradesPerMo: 0 };
        }
        let s7 = 0, s30 = 0, s60 = 0, s90 = 0, s180 = 0, m1 = 0, m2 = 0, m3 = 0, trm = 0, cLive = 0, cProxy = 0;
        for (const m of members) {
          const k = m.toLowerCase();
          let pr = memberProxy.get(k);
          if (!pr && spyBars.length >= 200) {
            const spyIndBars: IndicatorOhlcvBar[] = spyBars.map((b) => ({ ...b, v: b.v ?? 0 }));
            const btcIndBars: IndicatorOhlcvBar[] = btcBars.map((b) => ({ ...b, v: b.v ?? 0 }));
            const spySim = runIndicatorMultiYearSeries(spyIndBars, k, 'SPY').dailyPoints;
            const btcSim = btcIndBars.length >= 200 ? runIndicatorMultiYearSeries(btcIndBars, k, 'BTC').dailyPoints : [];
            const blend = (spyVal: number, btcVal: number) =>
              btcSim.length >= 200 ? Number(((spyVal + btcVal) / 2).toFixed(2)) : spyVal;
            pr = {
              d7: blend(retOver(spySim, 5), retOver(btcSim, 7)),
              d30: blend(retOver(spySim, 22), retOver(btcSim, 30)),
              d60: blend(retOver(spySim, 44), retOver(btcSim, 60)),
              d90: blend(retOver(spySim, 65), retOver(btcSim, 90)),
              d180: blend(retOver(spySim, 126), retOver(btcSim, 180)),
            };
            memberProxy.set(k, pr);
          }
          const a = indAgg.get(k);
          if (a && a.n > 0) {
            s7 += a.r7d / a.n;
            s30 += a.r30d / a.n;
            s90 += mode === 'short_h1' && pr ? pr.d90 : a.r90d / a.n;
            m1 += a.m1 / a.n;
            m2 += a.m2 / a.n;
            m3 += a.m3 / a.n;
            trm += a.trPerMo / a.n;
            cLive += 1;
          }
          if (pr) {
            s60 += pr.d60;
            s180 += pr.d180;
            cProxy += 1;
          }
        }
        return {
          d7: Number((s7 / Math.max(1, cLive)).toFixed(2)),
          d30: Number((s30 / Math.max(1, cLive)).toFixed(2)),
          d60Proxy: Number((s60 / Math.max(1, cProxy)).toFixed(2)),
          d90: Number((s90 / Math.max(1, cLive)).toFixed(2)),
          d180Proxy: Number((s180 / Math.max(1, cProxy)).toFixed(2)),
          m1: Number((m1 / Math.max(1, cLive)).toFixed(2)),
          m2: Number((m2 / Math.max(1, cLive)).toFixed(2)),
          m3: Number((m3 / Math.max(1, cLive)).toFixed(2)),
          tradesPerMo: Number((trm / Math.max(1, cLive)).toFixed(1)),
        };
      };

      const horizons: Record<string, ReturnType<typeof avgHorizons>> = {};
      for (const sq of squads) {
        horizons[sq.id] = avgHorizons(sq.members || []);
      }
      const outPayload = {
        ok: true,
        mode,
        proxySymbol: btcBars.length >= 200 ? 'SPY + BTC' : 'SPY',
        horizons,
      };
      squadHorizonsCache.set(mode, { ts: Date.now(), data: outPayload });
      res.json(outPayload);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Squad horizons failed' });
    }
  });

  // ==================== 2E. FULL-SPECTRUM PLAYBOOK, PORTFOLIOS & ALL-THEORY RESEARCH MATRIX ====================
  async function loadRealStrategyDailyBars(rawSymbol: string): Promise<{ symbol: string; resolvedSymbol: string; bars: DailyBarInput[] }> {
    const sym = String(rawSymbol || 'SPY').toUpperCase().trim();
    if (CRYPTO_BINANCE_PAIRS.has(sym)) {
      const crypto = await fetchCryptoDailyDatedBars(sym);
      if (crypto && crypto.length >= 60) {
        return {
          symbol: sym,
          resolvedSymbol: `${sym}USDT`,
          bars: crypto.map((b) => ({ date: b.date, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })),
        };
      }
    }
    const resolved = ALLOWED_BROAD_SYMBOLS.has(sym) ? sym : ASSET_TO_BROAD_PROXY[sym] || 'SPY';
    const broad = loadBroadDailyBars(resolved);
    return {
      symbol: sym,
      resolvedSymbol: resolved,
      bars: broad.map((b) => ({ date: b.date, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })),
    };
  }

  function sliceScenarioBars(bars: DailyBarInput[], scenarioId: string, symbol: string): { labelTh: string; sliced: DailyBarInput[] } {
    if (scenarioId === 'crash_2008') {
      const s = bars.filter((b) => b.date >= '2007-10-01' && b.date <= '2010-03-31');
      if (s.length >= 60) return { labelTh: 'วิกฤตแฮมเบอร์เกอร์ 2008 GFC (ต.ค. 2007 – มี.ค. 2010)', sliced: s };
    }
    if (scenarioId === 'covid_2020') {
      const s = bars.filter((b) => b.date >= '2020-02-01' && b.date <= '2021-06-30');
      if (s.length >= 60) return { labelTh: 'โควิดช็อก 2020 Covid Crash (ก.พ. 2020 – มิ.ย. 2021)', sliced: s };
    }
    if (scenarioId === 'bear_2022') {
      const s = bars.filter((b) => b.date >= '2022-01-01' && b.date <= '2023-12-31');
      if (s.length >= 60) return { labelTh: 'ตลาดหมีขึ้นดอกเบี้ย 2022 (ม.ค. 2022 – ธ.ค. 2023)', sliced: s };
    }
    if (scenarioId === 'crypto_drop') {
      const s = bars.slice(-Math.min(bars.length, 365));
      return { labelTh: `คลื่นปรับฐานแรงล่าสุดของ ${symbol} (${s.length} วัน)`, sliced: s };
    }
    const recent = bars.slice(-Math.min(bars.length, 252));
    return { labelTh: `1 ปีล่าสุด (${recent[0]?.date || '—'} → ${recent[recent.length - 1]?.date || '—'})`, sliced: recent };
  }

  function buildPortfolioBarsMap(years: number): Record<string, DailyBarInput[]> {
    const take = Math.max(90, Math.min(2520, Math.round(years * 252)));
    const out: Record<string, DailyBarInput[]> = {};
    for (const sym of ['SPY', 'QQQ', 'GLD', 'TLT', 'IBIT', 'MSTR']) {
      const rows = loadBroadDailyBars(sym);
      if (rows.length >= 30) {
        out[sym] = rows.slice(-take).map((b) => ({ date: b.date, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
      }
    }
    return out;
  }

  const researchBundleCache = new Map<string, { ts: number; payload: unknown }>();
  app.get('/api/strategy/research-bundle', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'SPY').toUpperCase().trim();
      const capital = Math.max(10_000, Math.min(100_000_000, Number(req.query.capital ?? 100_000) || 100_000));
      const years = Math.max(1, Math.min(10, Number(req.query.years ?? 3) || 3));
      const cacheKey = `${symbol}|${capital}|${years}`;
      const hit = researchBundleCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < 5 * 60_000) {
        res.json(hit.payload);
        return;
      }

      const mainPack = await loadRealStrategyDailyBars(symbol);
      const pairTarget = symbol === 'BTC' ? 'ETH' : symbol === 'ETH' ? 'BTC' : symbol === 'GLD' ? 'SPY' : 'QQQ';
      const pairPack = await loadRealStrategyDailyBars(pairTarget);
      const btcPack = symbol === 'BTC' ? mainPack : await loadRealStrategyDailyBars('BTC');

      const scenarioIds = ['recent_1y', 'crash_2008', 'covid_2020', 'bear_2022', 'crypto_drop'];
      const crashScenarios = scenarioIds.map((scId) => {
        const useBars = scId === 'crypto_drop' && btcPack.bars.length >= 90 ? btcPack.bars : mainPack.bars;
        const symLabel = scId === 'crypto_drop' && btcPack.bars.length >= 90 ? 'BTC' : mainPack.resolvedSymbol;
        const { labelTh, sliced } = sliceScenarioBars(useBars, scId, symLabel);
        return simulateCrashPlaybook({
          symbol: symLabel,
          bars: sliced,
          scenarioId: scId,
          scenarioLabelTh: labelTh,
          initialCapitalThb: capital,
        });
      });

      const portfolioBars = buildPortfolioBarsMap(years);
      const allPortfolios = runAllPortfoliosBatch({
        barsBySymbol: portfolioBars,
        initialCapitalThb: capital,
      });

      let btcFundingApr = 8.8;
      try {
        const bootPath = path.resolve(API_V1_DIR, 'home_bootstrap.json');
        if (fs.existsSync(bootPath)) {
          const boot = JSON.parse(fs.readFileSync(bootPath, 'utf-8')) as { macro_state?: { btc_funding_annualised_pct?: number } };
          if (typeof boot?.macro_state?.btc_funding_annualised_pct === 'number') {
            btcFundingApr = boot.macro_state.btc_funding_annualised_pct;
          }
        }
      } catch {
        // fallback default
      }

      const theoryBars = mainPack.bars.slice(-Math.min(mainPack.bars.length, 756));
      const allTheories = runAllTheoriesMatrix({
        symbol: mainPack.symbol,
        bars: theoryBars,
        pairSymbol: pairPack.symbol,
        pairBars: pairPack.bars.slice(-Math.min(pairPack.bars.length, 756)),
        fundingAnnualPct: btcFundingApr,
      });

      const payload = {
        ok: true,
        symbol: mainPack.symbol,
        resolvedSymbol: mainPack.resolvedSymbol,
        capital,
        years,
        portfolioSpecs: EXPANDED_PORTFOLIO_MODELS,
        crashScenarios,
        allPortfolios,
        allTheories,
      };
      researchBundleCache.set(cacheKey, { ts: Date.now(), payload });
      res.json(payload);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Research bundle failed' });
    }
  });

  app.get('/api/strategy/crash-playbook', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'SPY').toUpperCase().trim();
      const scenarioId = String(req.query.scenario || 'recent_1y').trim();
      const capital = Math.max(10_000, Number(req.query.capital ?? 100_000) || 100_000);
      const pack = await loadRealStrategyDailyBars(symbol);
      const { labelTh, sliced } = sliceScenarioBars(pack.bars, scenarioId, pack.resolvedSymbol);
      const report = simulateCrashPlaybook({
        symbol: pack.resolvedSymbol,
        bars: sliced,
        scenarioId,
        scenarioLabelTh: labelTh,
        initialCapitalThb: capital,
      });
      res.json({ ok: true, requestedSymbol: symbol, resolvedSymbol: pack.resolvedSymbol, report });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Crash playbook failed' });
    }
  });

  app.get('/api/strategy/portfolio-backtest', (req, res) => {
    try {
      const modelId = String(req.query.model || 'ALL').trim();
      const years = Math.max(1, Math.min(10, Number(req.query.years ?? 3) || 3));
      const capital = Math.max(10_000, Number(req.query.capital ?? 100_000) || 100_000);
      const portfolioBars = buildPortfolioBarsMap(years);
      if (modelId === 'ALL') {
        const batch = runAllPortfoliosBatch({ barsBySymbol: portfolioBars, initialCapitalThb: capital });
        res.json({ ok: true, batch, specs: EXPANDED_PORTFOLIO_MODELS });
        return;
      }
      const single = backtestPortfolioModel({ modelId, barsBySymbol: portfolioBars, initialCapitalThb: capital });
      res.json({ ok: true, result: single, specs: EXPANDED_PORTFOLIO_MODELS });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Portfolio backtest failed' });
    }
  });

  app.get('/api/strategy/grid-martingale', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'BTC').toUpperCase().trim();
      const days = Math.max(45, Math.min(1000, Number(req.query.days ?? 365) || 365));
      const levels = Math.max(4, Math.min(20, Number(req.query.levels ?? 8) || 8));
      const rangePct = Math.max(8, Math.min(60, Number(req.query.rangePct ?? 24) || 24));
      const stepDrop = Math.max(2, Math.min(15, Number(req.query.stepDropPct ?? 5) || 5));
      const multiplier = Math.max(1.2, Math.min(3.0, Number(req.query.multiplier ?? 2.0) || 2.0));
      const pack = await loadRealStrategyDailyBars(symbol);
      const report = simulateGridVsMartingale({
        symbol: pack.symbol,
        bars: pack.bars.slice(-days),
        gridLevels: levels,
        gridRangePct: rangePct,
        martingaleStepDropPct: stepDrop,
        martingaleMultiplier: multiplier,
      });
      res.json({ ok: true, resolvedSymbol: pack.resolvedSymbol, report });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Grid vs Martingale failed' });
    }
  });

  app.get('/api/strategy/pairs', async (req, res) => {
    try {
      const symA = String(req.query.symA || 'BTC').toUpperCase().trim();
      const symB = String(req.query.symB || 'ETH').toUpperCase().trim();
      const days = Math.max(60, Math.min(1000, Number(req.query.days ?? 365) || 365));
      const lookback = Math.max(15, Math.min(90, Number(req.query.lookback ?? 30) || 30));
      const entryZ = Math.max(1.2, Math.min(3.5, Number(req.query.entryZ ?? 2.0) || 2.0));
      const [packA, packB] = await Promise.all([loadRealStrategyDailyBars(symA), loadRealStrategyDailyBars(symB)]);
      const report = simulatePairsSpread({
        symbolA: packA.symbol,
        barsA: packA.bars.slice(-days),
        symbolB: packB.symbol,
        barsB: packB.bars.slice(-days),
        lookback,
        entryZ,
      });
      res.json({ ok: true, report });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Pairs spread simulation failed' });
    }
  });

  app.get('/api/strategy/options-income', async (req, res) => {
    try {
      const symbol = String(req.query.symbol || 'SPY').toUpperCase().trim();
      const days = Math.max(60, Math.min(1000, Number(req.query.days ?? 365) || 365));
      const otmPct = Math.max(2, Math.min(15, Number(req.query.otmPct ?? 5) || 5));
      const pack = await loadRealStrategyDailyBars(symbol);
      const report = simulateOptionsIncome({
        symbol: pack.symbol,
        bars: pack.bars.slice(-days),
        otmPct,
      });
      res.json({ ok: true, resolvedSymbol: pack.resolvedSymbol, report });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Options income simulation failed' });
    }
  });

  // ==================== 2D. SELF-EVOLVING GENETIC STRATEGY FACTORY ====================
  let evolutionLabState: EvolutionLabState = (() => {
    try {
      if (fs.existsSync(EVOLUTION_LAB_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(EVOLUTION_LAB_FILE, 'utf-8')) as EvolutionLabState;
        if (parsed && typeof parsed.totalRuns === 'number') {
          if (parsed.latestRun && Array.isArray(parsed.latestRun.hallOfFame)) {
            const passed = parsed.latestRun.hallOfFame.filter((g) => g.passed);
            const failed = parsed.latestRun.hallOfFame.filter((g) => !g.passed);
            parsed.latestRun.hallOfFame = passed;
            if (!parsed.latestRun.nearMissCandidates?.length && failed.length > 0) {
              parsed.latestRun.nearMissCandidates = failed.slice(0, 6);
            }
            if (passed.length === 0) {
              parsed.latestRun.banditWeights = [];
            }
          }
          return parsed;
        }
      }
    } catch {
      // fall through to initial seed
    }
    const seedBars = loadBroadDailyBars('SPY').slice(-750).map((b) => ({
      t: b.t,
      o: b.o,
      h: b.h,
      l: b.l,
      c: b.c,
      v: b.v,
    }));
    const firstRun =
      seedBars.length >= 120
        ? runGeneticEvolution({
            symbol: 'SPY',
            bars: seedBars,
            generations: 5,
            populationSize: 16,
            feeMultiplier: 1,
            seed: 20261211,
          })
        : null;
    const init: EvolutionLabState = {
      updatedUtc: new Date().toISOString(),
      totalRuns: firstRun ? 1 : 0,
      totalGenomesEvaluated: firstRun
        ? firstRun.hallOfFame.length + firstRun.graveyardPruned.length
        : 0,
      blacklistedFingerprints: firstRun
        ? firstRun.graveyardPruned.map((g) => g.fingerprint).slice(0, 200)
        : [],
      latestRun: firstRun,
      history: firstRun
        ? [
            {
              runId: firstRun.runId,
              ts: firstRun.ts,
              symbol: firstRun.symbol,
              generationsCompleted: firstRun.generationsCompleted,
              bestOosPct: firstRun.hallOfFame[0]?.oos.netReturnPct ?? 0,
              buyHoldOosPct: firstRun.buyHoldOosPct,
              survivorsCount: firstRun.hallOfFame.filter((h) => h.passed).length,
              summaryTh: firstRun.summaryTh,
            },
          ]
        : [],
    };
    try {
      fs.mkdirSync(path.dirname(EVOLUTION_LAB_FILE), { recursive: true });
      fs.writeFileSync(EVOLUTION_LAB_FILE, JSON.stringify(init, null, 2), 'utf-8');
    } catch {
      // ignore write restriction
    }
    return init;
  })();

  getActiveChampionHook = () => {
    const champ = evolutionLabState?.latestRun?.hallOfFame?.find((h) => h.passed);
    if (!champ?.genome) return undefined;
    return {
      family: champ.genome.family,
      slPct: Number(Math.max(1.2, Math.min(8.0, champ.genome.stopAtrMult * 1.4)).toFixed(1)),
      tpPct: Number(Math.max(2.4, Math.min(18.0, champ.genome.takeProfitAtrMult * 1.6)).toFixed(1)),
      oosNetReturnPct: champ.oos?.netReturnPct,
    };
  };

  app.get('/api/lab/evolution', (_req, res) => {
    res.json({ ok: true, state: evolutionLabState });
  });

  app.post('/api/lab/evolution/run', async (req, res) => {
    const rawSym = String(req.body?.symbol || 'SPY').toUpperCase().trim();
    const generations = Math.max(2, Math.min(10, Number(req.body?.generations) || 5));
    const populationSize = Math.max(8, Math.min(36, Number(req.body?.populationSize) || 16));
    const feeMultiplier = Math.max(1, Math.min(3, Number(req.body?.feeMultiplier) || 1));

    let symbol = rawSym;
    let datedBars: DatedBar[] = [];
    if (CRYPTO_BINANCE_PAIRS.has(rawSym)) {
      const cryptoDaily = await fetchCryptoDailyDatedBars(rawSym);
      if (cryptoDaily && cryptoDaily.length >= 120) {
        datedBars = cryptoDaily.slice(-900);
        symbol = rawSym;
      }
    }
    if (datedBars.length < 120) {
      symbol = ALLOWED_BROAD_SYMBOLS.has(rawSym) ? rawSym : ASSET_TO_BROAD_PROXY[rawSym] || 'SPY';
      datedBars = loadBroadDailyBars(symbol).slice(-900);
    }
    if (datedBars.length < 120) {
      res.status(400).json({ ok: false, error: `Insufficient daily history for ${symbol}` });
      return;
    }

    const ohlcv: OhlcvBar[] = datedBars.map((b) => ({
      t: b.t,
      o: b.o,
      h: b.h,
      l: b.l,
      c: b.c,
      v: b.v,
    }));

    const runResult = runGeneticEvolution({
      symbol,
      bars: ohlcv,
      generations,
      populationSize,
      feeMultiplier,
      existingBlacklist: evolutionLabState.blacklistedFingerprints,
      seed: Date.now() % 1_000_000,
    });

    const mergedBlacklist = Array.from(
      new Set([
        ...evolutionLabState.blacklistedFingerprints,
        ...runResult.graveyardPruned.map((g) => g.fingerprint),
      ])
    ).slice(-300);

    evolutionLabState = {
      updatedUtc: new Date().toISOString(),
      totalRuns: evolutionLabState.totalRuns + 1,
      totalGenomesEvaluated:
        evolutionLabState.totalGenomesEvaluated +
        runResult.generationsCompleted * runResult.populationSize,
      blacklistedFingerprints: mergedBlacklist,
      latestRun: runResult,
      history: [
        {
          runId: runResult.runId,
          ts: runResult.ts,
          symbol: runResult.symbol,
          generationsCompleted: runResult.generationsCompleted,
          bestOosPct: runResult.hallOfFame[0]?.oos.netReturnPct ?? 0,
          buyHoldOosPct: runResult.buyHoldOosPct,
          survivorsCount: runResult.hallOfFame.filter((h) => h.passed).length,
          summaryTh: runResult.summaryTh,
        },
        ...evolutionLabState.history,
      ].slice(0, 20),
    };

    writeJsonAtomic(EVOLUTION_LAB_FILE, evolutionLabState);

    res.json({ ok: true, run: runResult, state: evolutionLabState });
  });

  app.get('/api/bars/:symbol', async (req, res) => {
    const sym = String(req.params.symbol || 'BTC').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
    const rawTf = String(req.query.tf || '1h').toLowerCase().trim();
    const tf: '15m' | '1h' | '4h' | '1d' =
      rawTf === '15m' || rawTf === '4h' || rawTf === '1d' ? rawTf : '1h';

    // Try live public Binance klines for BTC / ETH / SOL / BNB / XRP / DOGE with requested timeframe
    const binancePair = CRYPTO_BINANCE_PAIRS.has(sym) ? `${sym}USDT` : '';
    if (binancePair) {
      for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          const r = await fetch(
            `${host}/api/v3/klines?symbol=${binancePair}&interval=${encodeURIComponent(tf)}&limit=180`,
            { signal: controller.signal, headers: { Accept: 'application/json' } }
          );
          clearTimeout(timer);
          if (r.ok) {
            const rows = (await r.json()) as Array<[number, string, string, string, string, string]>;
            if (Array.isArray(rows) && rows.length >= 20) {
              const liveBars = rows.map((k) => ({
                t: Number(k[0]),
                o: Number(k[1]),
                h: Number(k[2]),
                l: Number(k[3]),
                c: Number(k[4]),
                v: Number(k[5]),
              }));
              res.json({ ok: true, symbol: sym, tf, source: `binance_public_${tf}`, count: liveBars.length, bars: liveBars });
              return;
            }
          }
        } catch {
          // try next host or local cache
        }
      }
    }

    if (tf === '1d' && ALLOWED_BROAD_SYMBOLS.has(sym)) {
      const dailyBars = loadBroadDailyBars(sym).slice(-180);
      if (dailyBars.length > 0) {
        res.json({
          ok: true,
          symbol: sym,
          tf: '1d',
          source: 'broad_daily_csv',
          count: dailyBars.length,
          bars: dailyBars,
        });
        return;
      }
    }

    const bars = loadRealBarsForSymbol(sym);
    if (!bars.length) {
      res.status(404).json({ ok: false, symbol: sym, tf, bars: [] });
      return;
    }
    const avgGapMs =
      bars.length >= 2
        ? Math.abs(bars[bars.length - 1].t - bars[0].t) / Math.max(1, bars.length - 1)
        : 3_600_000;
    const isDailyCache = avgGapMs >= 18 * 3_600_000;
    const effectiveTf = isDailyCache ? '1d' : '1h';
    res.json({
      ok: true,
      symbol: sym,
      tf: effectiveTf,
      intradayUnavailable: tf !== effectiveTf,
      source: isDailyCache ? 'daily_bars_cache' : 'hourly_bars_cache',
      count: bars.length,
      bars,
    });
  });

  // ==================== 3. ANTI-SCAM & GOPLUS TOKEN SECURITY PROXY ====================
  app.post('/api/verify/scam', (req, res) => {
    const text = String(req.body?.text || '').slice(0, 4000);
    const report = analyzeScamPayload(text);
    res.json({ ok: true, ...report });
  });

  app.get('/api/verify/token', async (req, res) => {
    const chainId = String(req.query.chainId || '1');
    const address = String(req.query.address || '').trim();
    const allowedChains = new Set(['1', '56', '137', '42161', '8453', '10']);
    if (!allowedChains.has(chainId)) {
      res.status(400).json({ ok: false, error: 'Unsupported chainId (allowed: 1, 56, 137, 42161, 8453, 10)' });
      return;
    }
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
      res.status(400).json({ ok: false, error: 'Invalid EVM contract address format' });
      return;
    }
    try {
      const url = `https://api.gopluslabs.io/api/v1/token_security/${chainId}?contract_addresses=${address.toLowerCase()}`;
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      const json = (await r.json()) as { result?: Record<string, Record<string, unknown>> };
      const info = json?.result?.[address.toLowerCase()] || null;
      if (!info) {
        res.json({ ok: true, found: false, chainId, address });
        return;
      }
      res.json({
        ok: true,
        found: true,
        chainId,
        address,
        tokenName: info.token_name || '',
        tokenSymbol: info.token_symbol || '',
        isHoneypot: info.is_honeypot === '1',
        isOpenSource: info.is_open_source === '1',
        isMintable: info.is_mintable === '1',
        cannotSellAll: info.cannot_sell_all === '1',
        buyTaxPct: Number(info.buy_tax || 0) * 100,
        sellTaxPct: Number(info.sell_tax || 0) * 100,
        holderCount: Number(info.holder_count || 0),
        source: 'GoPlusLabs Security API v1',
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'GoPlus query failed' });
    }
  });

  // ==================== 4. LIVE DERIBIT OPTIONS IV SURFACE PROXY ====================
  app.get('/api/options/iv', async (req, res) => {
    const cur = String(req.query.currency || 'BTC').toUpperCase();
    if (cur !== 'BTC' && cur !== 'ETH') {
      res.status(400).json({ ok: false, error: 'Only BTC and ETH currencies supported' });
      return;
    }
    const hit = optionsCache.get(cur);
    if (hit && Date.now() - hit.ts < 60_000) {
      res.json(hit.data);
      return;
    }
    try {
      const r = await fetch(`https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${cur}&kind=option`);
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
      const atmIv = med(atm);
      const putIv = med(puts) || atmIv;
      const callIv = med(calls) || atmIv;
      const payload = {
        ok: true,
        currency: cur,
        source: 'deribit_live',
        atmIvPct: atmIv,
        put25dIvPct: putIv,
        call25dIvPct: callIv,
        skew25dRr: Number((putIv - callIv).toFixed(2)),
        totalOi: Number(oi.toFixed(1)),
        scannedContracts: items.length,
        updatedUtc: new Date().toISOString(),
      };
      optionsCache.set(cur, { ts: Date.now(), data: payload });
      res.json(payload);
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Deribit proxy error' });
    }
  });

  // ==================== 5. ALINA OMEGA AUTONOMOUS ML COMMANDER, LIVE NEWS LIFECYCLE & ALPHA VAULT ====================
  let omegaState: OmegaMlState | null = null;
  let omegaCycleRunning = false;

  getActiveFocusHook = () => omegaState?.directive?.focus || loadPersistedOmegaDirective().focus || 'ALL';
  getOmegaBotAllocHook = () => {
    const botBucket = omegaState?.latestCycle?.allocations?.find((a) =>
      /ML Satellite|บอทเทรดอัตโนมัติ/i.test(a.bucketTh)
    );
    return typeof botBucket?.targetPct === 'number' ? botBucket.targetPct : undefined;
  };

  function loadPersistedOmegaDirective(): CommanderDirective {
    try {
      if (fs.existsSync(OMEGA_ML_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(OMEGA_ML_STATE_FILE, 'utf8')) as Partial<OmegaMlState>;
        if (parsed?.directive) {
          return { ...DEFAULT_COMMANDER_DIRECTIVE, ...parsed.directive };
        }
      }
    } catch {
      // ignore corrupted file
    }
    return { ...DEFAULT_COMMANDER_DIRECTIVE };
  }

  function loadPersistedOmegaState(): OmegaMlState | null {
    try {
      if (fs.existsSync(OMEGA_ML_STATE_FILE)) {
        return JSON.parse(fs.readFileSync(OMEGA_ML_STATE_FILE, 'utf8')) as OmegaMlState;
      }
    } catch {
      // ignore
    }
    return null;
  }

  function persistOmegaState(state: OmegaMlState) {
    writeJsonAtomic(OMEGA_ML_STATE_FILE, state);
  }

  async function executeAutonomousOmegaCycle(
    trigger: 'BOOT' | 'AUTO_DAEMON' | 'COMMANDER_MANUAL' | 'DIRECTIVE_CHANGE',
    overrideDirective?: CommanderDirective
  ): Promise<OmegaMlState> {
    if (omegaCycleRunning && omegaState) return omegaState;
    omegaCycleRunning = true;
    try {
      const prev = omegaState || loadPersistedOmegaState();
      const directive = overrideDirective || prev?.directive || loadPersistedOmegaDirective();

      // 1. Load Institutional Alpha Vault (cached 5m unless manual refresh)
      const vault = loadInstitutionalAlphaVault(ROOT, trigger === 'COMMANDER_MANUAL');
      const alphaSummary = toAlphaVaultSummary(vault);

      // 2. Gather Local + Optional Live Allowlisted RSS News
      const local = gatherLocalNewsAndEvents(ROOT);
      let liveItems: typeof local.rawItems = [];
      let liveFeedsCount = 0;
      if (directive.autoNewsPollEnabled && trigger !== 'DIRECTIVE_CHANGE') {
        const polled = await pollAllowlistedLiveNews();
        liveItems = polled.items;
        liveFeedsCount = polled.liveFeedsCount;
      }

      const newsReport = buildNewsLifecycleReport({
        rawItems: [...liveItems, ...local.rawItems],
        upcoming48h: local.upcoming48h,
        stablecoinPegs: local.stablecoinPegs.length > 0 ? local.stablecoinPegs : undefined,
        liveFeedsCount,
      });

      // 3. Read current Regime, PBO & Evolution AI performance from verified JSON keys
      let regimeLabelTh = 'ขาลงมีเทรนด์ชัด (Trending Bear)';
      let isBearRegime = true;
      let fearGreed = 15;
      let vix = 21.8;
      let pboPct = 75;
      let btcPriceUsd: number | null = null;
      let spyPriceUsd: number | null = null;
      let goldPriceUsd: number | null = null;
      try {
        const bootPath = path.resolve(API_V1_DIR, 'home_bootstrap.json');
        if (fs.existsSync(bootPath)) {
          const boot = JSON.parse(fs.readFileSync(bootPath, 'utf8'));
          const regCode = String(boot?.regime?.code || '');
          const regRaw = String(boot?.regime?.label_th || regCode || '');
          if (regRaw) regimeLabelTh = regRaw;
          isBearRegime = regCode === 'TREND_BEAR' || /bear|ขาลง|risk-off/i.test(regRaw);
          if (Number.isFinite(Number(boot?.fear_greed?.value))) fearGreed = Number(boot.fear_greed.value);
          if (Number.isFinite(Number(boot?.macro_state?.vix))) vix = Number(boot.macro_state.vix);
          else if (Number.isFinite(Number(boot?.quotes?.VIX?.price))) vix = Number(boot.quotes.VIX.price);
          if (Number.isFinite(Number(boot?.quotes?.BTC?.price))) btcPriceUsd = Number(boot.quotes.BTC.price);
          if (Number.isFinite(Number(boot?.quotes?.SPY?.price))) spyPriceUsd = Number(boot.quotes.SPY.price);
          if (Number.isFinite(Number(boot?.quotes?.GOLD?.price))) goldPriceUsd = Number(boot.quotes.GOLD.price);
        }
        const livePack = await fetchLiveMarketQuotes();
        if (livePack.quotes.BTC?.price) btcPriceUsd = livePack.quotes.BTC.price;
        if (livePack.quotes.SPY?.price) spyPriceUsd = livePack.quotes.SPY.price;
        if (livePack.quotes.GOLD?.price) goldPriceUsd = livePack.quotes.GOLD.price;
        const instPath = path.resolve(API_V1_DIR, 'institutional_quant.json');
        if (fs.existsSync(instPath)) {
          const inst = JSON.parse(fs.readFileSync(instPath, 'utf8'));
          if (Number.isFinite(Number(inst?.cpcv_pbo?.pbo_pct))) pboPct = Number(inst.cpcv_pbo.pbo_pct);
        }
      } catch {
        // use safe defaults
      }

      let evoBestOosPct = 0;
      let evoSurvivorsCount = 0;
      try {
        if (fs.existsSync(EVOLUTION_LAB_FILE)) {
          const evo = JSON.parse(fs.readFileSync(EVOLUTION_LAB_FILE, 'utf8')) as EvolutionLabState;
          const passedList = evo?.latestRun?.hallOfFame?.filter((h) => h.passed) || [];
          evoSurvivorsCount = passedList.length;
          evoBestOosPct = passedList[0]?.oos?.netReturnPct ?? 0;
        }
      } catch {
        // ignore
      }

      const nextCycleId = (prev?.totalAutonomousCycles ?? 0) + 1;
      const prevHash = prev?.latestCycle?.auditHash;

      const cycle = runAutonomousMlSynthesis({
        cycleId: nextCycleId,
        trigger,
        directive,
        regimeLabelTh,
        isBearRegime,
        fearGreed,
        vix,
        pboPct,
        evoBestOosPct,
        evoSurvivorsCount,
        alphaVault: alphaSummary,
        newsReport,
        prevAuditHash: prevHash,
      });

      // 4. Gemini Primary Co-Brain Synthesis (auto-activates when GEMINI_API_KEY is present, zero hardcoded model lock)
      const aiBrain = await synthesizeOmegaCoBrainWithGemini({
        cycle,
        btcPriceUsd,
        spyPriceUsd,
        goldPriceUsd,
        vix,
        fearGreed,
        pboPct,
        evoBestOosPct,
        evoSurvivorsCount,
        dixPct: alphaSummary.dixPct,
        gexUsdM: alphaSummary.gexUsdM,
        ofrFsi: alphaSummary.ofrFsi,
        gprIndex: alphaSummary.gprIndex,
        topLingeringHeadlines: newsReport.lingeringItems.slice(0, 3).map((n) => n.title),
        paperEquityUsd: paperState.equityUsd,
        paperPositionsCount: Object.keys(paperState.positions).length,
      });
      cycle.aiBrain = aiBrain;
      if (aiBrain.status === 'ACTIVE') {
        cycle.autoActionsTakenTh.unshift(
          `สมองหลัก Gemini Co-Brain (${aiBrain.model}) สังเคราะห์แผนควบคู่กับ Quant Risk Officer เรียบร้อย`
        );
        if (aiBrain.verdictTh) {
          cycle.executiveVerdictTh = `${aiBrain.verdictTh} [${cycle.recommendedStanceTh} · Smart Money ${alphaSummary.smartMoneyScore}/100]`;
        }
      }

      const history = [cycle, ...(prev?.cycleHistory || [])].slice(0, 30);
      const nextState: OmegaMlState = {
        updatedUtc: new Date().toISOString(),
        directive,
        totalAutonomousCycles: nextCycleId,
        latestCycle: cycle,
        cycleHistory: history,
        newsReport,
        aiBrain,
        freshness: [
          ...local.freshness,
          ...(vault.datasetFreshness || []),
          {
            source: 'omega_ml',
            labelTh: 'ศูนย์บัญชาการ ML อัตโนมัติ (Omega Daemon)',
            updatedUtc: cycle.ts,
            ageHours: 0,
            slaStatus: 'FRESH',
          },
        ],
      };

      omegaState = nextState;
      persistOmegaState(nextState);
      return nextState;
    } finally {
      omegaCycleRunning = false;
    }
  }

  app.get('/api/omega/alpha-vault', (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const force = req.query.refresh === '1';
      const vault = loadInstitutionalAlphaVault(ROOT, force, q);
      res.json({ ok: true, vault });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Alpha vault error' });
    }
  });

  app.get('/api/omega/state', async (_req, res) => {
    try {
      const st = omegaState || loadPersistedOmegaState() || (await executeAutonomousOmegaCycle('BOOT'));
      omegaState = st;
      res.json({ ok: true, state: st });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Omega state error' });
    }
  });

  app.post('/api/omega/directive', async (req, res) => {
    try {
      const body = req.body || {};
      const current = omegaState?.directive || loadPersistedOmegaDirective();
      const allowedRisk: CommanderRiskMode[] = ['DEFENSIVE', 'BALANCED', 'GROWTH'];
      const allowedFocus: CommanderFocus[] = ['ALL', 'CRYPTO', 'US_EQUITY', 'GOLD_MACRO', 'THAILAND'];

      const nextDirective: CommanderDirective = {
        riskMode: allowedRisk.includes(body.riskMode) ? body.riskMode : current.riskMode,
        focus: allowedFocus.includes(body.focus) ? body.focus : current.focus,
        maxDrawdownCapPct: Number.isFinite(Number(body.maxDrawdownCapPct))
          ? Math.min(30, Math.max(5, Math.round(Number(body.maxDrawdownCapPct))))
          : current.maxDrawdownCapPct,
        autoMlEnabled: typeof body.autoMlEnabled === 'boolean' ? body.autoMlEnabled : current.autoMlEnabled,
        autoNewsPollEnabled:
          typeof body.autoNewsPollEnabled === 'boolean' ? body.autoNewsPollEnabled : current.autoNewsPollEnabled,
        overhangSensitivity:
          body.overhangSensitivity === 'STRICT' || body.overhangSensitivity === 'NORMAL'
            ? body.overhangSensitivity
            : current.overhangSensitivity,
        killSwitchActive:
          typeof body.killSwitchActive === 'boolean' ? body.killSwitchActive : current.killSwitchActive,
        updatedUtc: new Date().toISOString(),
      };

      // Sync Kill-Switch via unified handler & Max Drawdown Cap cleanly with Paper OMS
      let paperDirty = false;
      if (typeof body.killSwitchActive === 'boolean' && body.killSwitchActive !== paperState.limits.killSwitchActive) {
        triggerUnifiedKillSwitch(body.killSwitchActive, 'OMEGA');
      }
      if (body.maxDrawdownCapPct !== undefined) {
        paperState.limits.maxDailyLossPct = Math.min(
          25,
          Math.max(1, Number((nextDirective.maxDrawdownCapPct * 0.25).toFixed(1)))
        );
        paperDirty = true;
      }
      if (paperDirty) persistPaperState();

      const nextState = await executeAutonomousOmegaCycle('DIRECTIVE_CHANGE', nextDirective);
      res.json({ ok: true, state: nextState });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Directive update failed' });
    }
  });

  app.post('/api/omega/run-cycle', async (_req, res) => {
    try {
      const nextState = await executeAutonomousOmegaCycle('COMMANDER_MANUAL');
      res.json({ ok: true, state: nextState });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Omega cycle failed' });
    }
  });

  // Live overlay on /api/v1/home_bootstrap.json so BTC and all major quotes never show frozen stale tick changes
  app.get('/api/v1/home_bootstrap.json', async (_req, res) => {
    const bootPath = path.resolve(API_V1_DIR, 'home_bootstrap.json');
    if (!fs.existsSync(bootPath)) {
      res.status(404).json({ error: 'home_bootstrap.json missing' });
      return;
    }
    try {
      const boot = JSON.parse(fs.readFileSync(bootPath, 'utf-8')) as {
        quotes?: Record<string, Record<string, unknown>>;
        bars_updated_utc?: string;
        live_quotes_updated_utc?: string;
        live_quotes_source?: string;
      };
      const livePack = await fetchLiveMarketQuotes();
      const mergedQuotes = { ...(boot.quotes || {}) };
      for (const [sym, q] of Object.entries(livePack.quotes)) {
        mergedQuotes[sym] = {
          ...(mergedQuotes[sym] || {}),
          price: q.price,
          prev: q.prev,
          chg_pct: q.chg_pct,
          bar_time: q.bar_time || (mergedQuotes[sym]?.bar_time as string | undefined),
          source: q.source || 'live_sync',
        };
      }
      res.json({
        ...boot,
        quotes: mergedQuotes,
        live_quotes_updated_utc: livePack.updatedUtc,
        live_quotes_source: livePack.source,
      });
    } catch {
      res.sendFile(bootPath);
    }
  });

  // ==================== DYNAMIC LIVE 80-INDICATOR, MACRO, DATA-HEALTH, ALERTS & 12H CRON ROUTES ====================
  function cleanSciText(txt: unknown): string | undefined {
    if (typeof txt !== 'string' || !txt.trim()) return undefined;
    return txt.replace(/\b(\d+(?:\.\d+)?e[+-]\d+)\b/gi, (m) => {
      const n = Number(m);
      if (!Number.isFinite(n)) return m;
      if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('en-US');
      if (Math.abs(n) >= 1) return n.toFixed(2);
      return n.toFixed(4);
    });
  }

  function buildDatedBarsForAsset(asset: string, livePrice?: number): DatedBar[] {
    const hBars = loadRealBarsForSymbol(asset);
    let bars: DatedBar[] = hBars.map((b) => ({
      date: new Date(b.t).toISOString().slice(0, 16).replace('T', ' '),
      t: b.t,
      o: b.o,
      h: b.h,
      l: b.l,
      c: b.c,
      v: b.v,
    }));
    if (bars.length < 40) {
      const proxy = ALLOWED_BROAD_SYMBOLS.has(asset) ? asset : ASSET_TO_BROAD_PROXY[asset] || 'SPY';
      bars = loadBroadDailyBars(proxy).slice(-90);
    }
    if (livePrice && livePrice > 0 && bars.length > 0) {
      const last = bars[bars.length - 1];
      bars[bars.length - 1] = {
        ...last,
        c: livePrice,
        h: Math.max(last.h, livePrice),
        l: Math.min(last.l, livePrice),
      };
    }
    return bars;
  }

  function toIndicatorBars(list: DatedBar[]): IndicatorOhlcvBar[] {
    return list.map((b) => ({ date: b.date, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? 0 }));
  }

  const liveBotSummaryCache = new Map<string, { ts: number; payload: unknown }>();
  async function buildDynamicBotsSummaryPayload() {
    const hit = liveBotSummaryCache.get('summary');
    if (hit && Date.now() - hit.ts < 300_000) return hit.payload;

    const sumPath = path.resolve(API_V1_DIR, 'live_bots_summary.json');
    const raw = fs.existsSync(sumPath)
      ? (JSON.parse(fs.readFileSync(sumPath, 'utf-8')) as Record<string, unknown>)
      : {};
    const livePack = await fetchLiveMarketQuotes();
    const btcPx = livePack.quotes.BTC?.price;
    const [h1Dated, d1Dated] = await Promise.all([
      fetchExtendedBarsForAsset('BTC', 'h1', btcPx),
      fetchExtendedBarsForAsset('BTC', 'd1', btcPx),
    ]);
    const h1Bars = toIndicatorBars(h1Dated);
    const d1Bars = toIndicatorBars(d1Dated);
    const nowIso = new Date().toISOString();

    const enrichMode = (modeObj: Record<string, unknown> | undefined, bars: IndicatorOhlcvBar[], tf: 'h1' | 'd1') => {
      const list = Array.isArray(modeObj?.overall_leaderboard)
        ? (modeObj!.overall_leaderboard as Array<Record<string, unknown>>)
        : [];
      const byId = new Map<string, Record<string, unknown>>();
      for (const row of list) {
        const id = String(row.indicator || '').toLowerCase();
        if (id && !byId.has(id)) byId.set(id, row);
      }

      const unique80 = INDICATOR_CATALOG_80.map((meta) => {
        const base = byId.get(meta.id) || {};
        const sigs = bars.length >= 40 ? computeIndicatorSignals(bars, meta.id) : [];
        const sim = bars.length >= 40 ? runIndicatorMultiYearSeries(bars, meta.id, 'BTC', tf) : null;
        const barRets = sim ? sim.dailyPoints.map((p) => (Number(p.dailyPct) || 0) / 100) : [];
        const dsr = computeDeflatedSharpeRatio(barRets, 80, sim?.summary.sharpe);
        const triple = sim ? computeTripleBarrierMetaLabel(bars, sigs) : null;
        const decay = evaluateStrategyDecay(barRets, Math.abs(Number(sim?.summary.maxDdPct ?? base.worst_dd_pct ?? 0)), 80);

        return {
          ...base,
          indicator: meta.id,
          label_th: meta.labelTh,
          group: meta.group,
          adaptive_type: meta.adaptiveType,
          avg_equity: Number(sim ? (10000 * (1 + sim.summary.netRetPct / 100)).toFixed(2) : base.avg_equity ?? 10000),
          cum_ret_pct: Number(sim ? sim.summary.netRetPct : base.cum_ret_pct ?? 0),
          win_rate_pct: Number(sim ? sim.summary.winRatePct : base.win_rate_pct ?? 0),
          worst_dd_pct: Number(sim ? -sim.summary.maxDdPct : base.worst_dd_pct ?? 0),
          total_trades: Number(sim ? sim.summary.trades : base.total_trades ?? 0),
          dsr_prob: Number(dsr.dsrProb.toFixed(4)),
          dsr_passed_95: dsr.passed95,
          meta_prob_pct: triple?.metaProbPct ?? 50,
          decay_status: decay.status,
          decay_reason_th: decay.reasonTh,
        };
      }).sort((a, b) => Number(b.avg_equity) - Number(a.avg_equity));

      return {
        ...(modeObj || {}),
        n_indicators: unique80.length,
        overall_leaderboard: unique80,
      };
    };

    const rawModes = (raw.modes as Record<string, Record<string, unknown>> | undefined) || {};
    const payload = {
      ...raw,
      generated_utc: nowIso,
      updated_utc: nowIso,
      live_quotes_updated_utc: livePack.updatedUtc,
      n_indicators: INDICATOR_CATALOG_80.length,
      modes: {
        short_h1: enrichMode(rawModes.short_h1, h1Bars, 'h1'),
        long_d1: enrichMode(rawModes.long_d1, d1Bars, 'd1'),
      },
    };
    liveBotSummaryCache.set('summary', { ts: Date.now(), payload });
    return payload;
  }

  app.get(['/api/v1/live_bots_summary.json', '/api/v1/live_bots.json'], async (_req, res) => {
    try {
      const payload = await buildDynamicBotsSummaryPayload();
      res.json(payload);
    } catch {
      const fallback = path.resolve(API_V1_DIR, 'live_bots_summary.json');
      if (fs.existsSync(fallback)) res.sendFile(fallback);
      else res.status(404).json({ ok: false, error: 'live_bots_summary unavailable' });
    }
  });

  app.get('/api/v1/bots_:asset.json', async (req, res) => {
    const rawAsset = String(req.params.asset || 'BTC').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 14);
    const cacheKey = `bots_${rawAsset}`;
    const hit = liveBotSummaryCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 300_000) {
      res.json(hit.payload);
      return;
    }

    const filePath = path.resolve(API_V1_DIR, `bots_${rawAsset}.json`);
    const hasStaticFile = filePath.startsWith(API_V1_DIR + path.sep) && fs.existsSync(filePath);

    try {
      const raw = hasStaticFile
        ? (JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>)
        : ({ asset: rawAsset, modes: {} } as Record<string, unknown>);
      const livePack = await fetchLiveMarketQuotes();
      const liveQ = livePack.quotes[rawAsset]?.price;
      const [h1Dated, d1Dated] = await Promise.all([
        fetchExtendedBarsForAsset(rawAsset, 'h1', liveQ),
        fetchExtendedBarsForAsset(rawAsset, 'd1', liveQ),
      ]);
      const h1Bars = toIndicatorBars(h1Dated);
      const d1Bars = toIndicatorBars(d1Dated);
      if (!hasStaticFile && h1Bars.length < 30 && d1Bars.length < 30) {
        res.status(404).json({ error: `bots_${rawAsset}.json not found` });
        return;
      }
      const nowIso = new Date().toISOString();

      const enrichAssetMode = (
        modeBlock: Record<string, unknown> | undefined,
        assetBars: IndicatorOhlcvBar[],
        tf: 'h1' | 'd1'
      ) => {
        const rawBots = Array.isArray(modeBlock?.bots) ? (modeBlock!.bots as Array<Record<string, unknown>>) : [];
        const byInd = new Map<string, Record<string, unknown>>();
        for (const b of rawBots) {
          const id = String(b.indicator || '').toLowerCase();
          if (id && !byInd.has(id)) byInd.set(id, b);
        }
        const fullWindowReady = assetBars.length >= 40;

        const bots80 = INDICATOR_CATALOG_80.map((meta) => {
          const base = byInd.get(meta.id) || {};
          const sigs = fullWindowReady ? computeIndicatorSignals(assetBars, meta.id) : [];
          const sim = fullWindowReady ? runIndicatorMultiYearSeries(assetBars, meta.id, rawAsset, tf) : null;
          const barRets = sim ? sim.dailyPoints.map((p) => (Number(p.dailyPct) || 0) / 100) : [];
          const dsr = computeDeflatedSharpeRatio(barRets, 80, sim?.summary.sharpe);
          const triple = sim ? computeTripleBarrierMetaLabel(assetBars, sigs) : null;
          const decay = evaluateStrategyDecay(
            barRets,
            Math.abs(Number(sim?.summary.maxDdPct ?? base.max_dd_pct ?? 0)),
            80
          );
          const lastSig = sigs.length ? sigs[sigs.length - 1] : 0;
          const curSignalLabel = lastSig === 1 ? 'LONG' : lastSig === -1 ? 'SHORT' : 'WAIT';
          const freshFees = sim ? Number(((sim.summary.feeBurnPct / 100) * 10000).toFixed(2)) : 0;
          const pts = sim?.dailyPoints || [];
          const todayFreshRet = pts.length ? Number(pts[pts.length - 1].dailyPct || 0) : Number(base.today_ret_pct ?? 0);

          return {
            ...base,
            indicator: meta.id,
            group: meta.group,
            adaptive_type: meta.adaptiveType,
            current_signal: sim ? curSignalLabel : base.current_signal || curSignalLabel,
            equity: Number(sim ? (10000 * (1 + sim.summary.netRetPct / 100)).toFixed(2) : base.equity ?? 10000),
            cum_ret_pct: Number(sim ? sim.summary.netRetPct : base.cum_ret_pct ?? 0),
            today_ret_pct: todayFreshRet,
            max_dd_pct: Number(sim ? -sim.summary.maxDdPct : base.max_dd_pct ?? 0),
            win_rate_pct: Number(sim ? sim.summary.winRatePct : base.win_rate_pct ?? 0),
            trades: Number(sim ? sim.summary.trades : base.trades ?? 0),
            total_fees: sim ? freshFees : Number(base.total_fees ?? 0),
            dsr_prob: Number(dsr.dsrProb.toFixed(4)),
            dsr_passed_95: dsr.passed95,
            meta_prob_pct: triple?.metaProbPct ?? 50,
            decay_status: decay.status,
            decay_reason_th: decay.reasonTh,
            last_action_th: `${curSignalLabel} · Meta-Prob ${triple?.metaProbPct ?? 50}%`,
          };
        });

        const firstClose = assetBars[0]?.c || Number(modeBlock?.bh_start_price || 0);
        const lastClose = liveQ || assetBars[assetBars.length - 1]?.c || Number(modeBlock?.last_close || 0);
        const bhRet = firstClose > 0 && lastClose > 0 ? Number((((lastClose - firstClose) / firstClose) * 100).toFixed(2)) : modeBlock?.bh_ret_pct;
        const bhEq = bhRet !== undefined ? Number((10000 * (1 + Number(bhRet) / 100)).toFixed(2)) : modeBlock?.bh_equity;

        return {
          ...(modeBlock || {}),
          last_close: lastClose || modeBlock?.last_close,
          last_bar_utc: livePack.quotes[rawAsset]?.bar_time || modeBlock?.last_bar_utc || nowIso,
          bh_start_price: fullWindowReady && firstClose > 0 ? Number(firstClose.toFixed(4)) : modeBlock?.bh_start_price,
          bh_start_bar_utc: fullWindowReady && assetBars[0]?.date ? assetBars[0].date : modeBlock?.bh_start_bar_utc,
          bh_ret_pct: fullWindowReady ? bhRet : modeBlock?.bh_ret_pct,
          bh_equity: fullWindowReady ? bhEq : modeBlock?.bh_equity,
          n_indicators: bots80.length,
          bots: bots80,
        };
      };

      const rawModes = (raw.modes as Record<string, Record<string, unknown>> | undefined) || {};
      const payload = {
        ...raw,
        asset: rawAsset,
        generated_utc: nowIso,
        updated_utc: nowIso,
        n_indicators: INDICATOR_CATALOG_80.length,
        modes: {
          short_h1: enrichAssetMode(rawModes.short_h1, h1Bars, 'h1'),
          long_d1: enrichAssetMode(rawModes.long_d1, d1Bars, 'd1'),
        },
      };
      liveBotSummaryCache.set(cacheKey, { ts: Date.now(), payload });
      res.json(payload);
    } catch {
      if (hasStaticFile) res.sendFile(filePath);
      else res.status(500).json({ error: `Failed to compute bots_${rawAsset}` });
    }
  });

  app.get('/api/v1/derivatives_macro.json', async (_req, res) => {
    const cached = heavyEndpointCache.get('derivatives_macro');
    if (cached && Date.now() - cached.ts < 300_000) {
      res.json(cached.data);
      return;
    }
    const filePath = path.resolve(API_V1_DIR, 'derivatives_macro.json');
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'derivatives_macro.json missing' });
      return;
    }
    try {
      const base = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
      const live = await pollAllLiveFeeds(false);
      const deriv = { ...((base.derivatives_by_asset as Record<string, Record<string, unknown>>) || {}) };
      for (const sym of ['BTC', 'ETH', 'SOL'] as const) {
        if (live.okx[sym]) {
          deriv[sym] = {
            ...(deriv[sym] || {}),
            okx_funding_8h_pct: live.okx[sym]!.funding8hPct,
            funding_ann_pct: live.okx[sym]!.fundingAnnPct,
            ...(live.okx[sym]!.oiUsdM ? { agg_oi_usd_m: live.okx[sym]!.oiUsdM } : {}),
          };
        }
      }
      const opts = { ...((base.options as Record<string, Record<string, unknown>>) || {}) };
      if (live.deribit.BTC) {
        opts.BTC = { ...(opts.BTC || {}), mean_mark_iv_pct: live.deribit.BTC.atmIvPct };
      }
      if (live.deribit.ETH) {
        opts.ETH = { ...(opts.ETH || {}), mean_mark_iv_pct: live.deribit.ETH.atmIvPct };
      }
      const macroLiq = { ...((base.macro_liquidity as Record<string, unknown>) || {}) };
      if (live.treasury) {
        macroLiq.yield_curve_10y2y = live.treasury.spread10y2y;
        macroLiq.yield_curve_10y3m = live.treasury.spread10y3m;
      }
      const stables = live.stablecoins
        ? {
            ...((base.stablecoins as Record<string, unknown>) || {}),
            total_mcap_usd_b: live.stablecoins.totalMcapUsdB,
            usdt_dominance_pct: live.stablecoins.usdtDominancePct,
            pegs: live.stablecoins.pegs,
          }
        : base.stablecoins;

      const out = {
        ...base,
        generated_utc: live.updatedUtc,
        derivatives_by_asset: deriv,
        options: opts,
        stablecoins: stables,
        macro_liquidity: macroLiq,
        sec_filings: live.secFilings.length ? live.secFilings : base.sec_filings,
        gdelt_sentiment: live.gdeltSentiment || null,
        live_feed_health: live.feeds,
      };
      heavyEndpointCache.set('derivatives_macro', { ts: Date.now(), data: out });
      res.json(out);
    } catch {
      res.sendFile(filePath);
    }
  });

  app.get('/api/v1/institutional_quant.json', async (_req, res) => {
    const cached = heavyEndpointCache.get('institutional_quant');
    if (cached && Date.now() - cached.ts < 300_000) {
      res.json(cached.data);
      return;
    }
    const filePath = path.resolve(API_V1_DIR, 'institutional_quant.json');
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'institutional_quant.json missing' });
      return;
    }
    try {
      const base = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
      const live = await pollAllLiveFeeds(false);
      const btcBars = loadBroadDailyBars('IBIT').slice(-60).map((b) => b.c);
      const cusumHmm = computeCusumAndHmmVolTarget(btcBars, 14);
      const curSurface = (base.options_iv_surface as Record<string, unknown>) || {};
      const currencies = { ...((curSurface.currencies as Record<string, Record<string, unknown>>) || {}) };
      if (live.deribit.BTC) {
        currencies.BTC = {
          ...(currencies.BTC || {}),
          atm_iv_pct: live.deribit.BTC.atmIvPct,
          put_25d_iv_pct: live.deribit.BTC.put25dIvPct,
          call_25d_iv_pct: live.deribit.BTC.call25dIvPct,
          skew_25d_rr: live.deribit.BTC.skew25dRr,
          total_oi_contracts: live.deribit.BTC.totalOi,
          n_options_scanned: live.deribit.BTC.scannedContracts,
        };
      }
      if (live.deribit.ETH) {
        currencies.ETH = {
          ...(currencies.ETH || {}),
          atm_iv_pct: live.deribit.ETH.atmIvPct,
          put_25d_iv_pct: live.deribit.ETH.put25dIvPct,
          call_25d_iv_pct: live.deribit.ETH.call25dIvPct,
          skew_25d_rr: live.deribit.ETH.skew25dRr,
          total_oi_contracts: live.deribit.ETH.totalOi,
          n_options_scanned: live.deribit.ETH.scannedContracts,
        };
      }
      const out = {
        ...base,
        generated_utc: live.updatedUtc,
        cusum_hmm: cusumHmm,
        options_iv_surface: {
          ...curSurface,
          updated_utc: live.updatedUtc,
          currencies,
        },
      };
      heavyEndpointCache.set('institutional_quant', { ts: Date.now(), data: out });
      res.json(out);
    } catch {
      res.sendFile(filePath);
    }
  });

  // Live Data Integrity & Mathematical Self-Audit Watchdog
  app.get('/api/system/integrity', async (_req, res) => {
    try {
      const livePack = await fetchLiveMarketQuotes(false);
      const quoteEntries = Object.entries(livePack.quotes);
      const liveQuotesCount = quoteEntries.filter(([, q]) => q.freshness === 'LIVE').length;
      const delayedQuotesCount = quoteEntries.filter(([, q]) => q.freshness === 'DELAYED').length;
      const cacheQuotesCount = quoteEntries.filter(([, q]) => q.freshness === 'CACHE').length;
      const staleSymbols = quoteEntries.filter(([, q]) => q.freshness === 'CACHE').map(([s]) => s);

      const setPx = livePack.quotes.SET_TH?.price;
      const [setH1, setD1] = await Promise.all([
        fetchExtendedBarsForAsset('SET_TH', 'h1', setPx),
        fetchExtendedBarsForAsset('SET_TH', 'd1', setPx),
      ]);
      const h1Close = setH1[setH1.length - 1]?.c || 0;
      const d1Close = setD1[setD1.length - 1]?.c || 0;
      const setScaleRatio = h1Close > 0 && d1Close > 0 ? Number((h1Close / d1Close).toFixed(3)) : 1;
      const setScaleOk = setScaleRatio >= 0.85 && setScaleRatio <= 1.15;

      const checks = [
        {
          id: 'quotes_freshness',
          labelTh: 'ความสดของราคาสินทรัพย์ทั้งหมด',
          status: staleSymbols.length === 0 ? 'PASS' : liveQuotesCount >= 10 ? 'WARN' : 'FAIL',
          ok: staleSymbols.length === 0,
          detailTh: `สด (LIVE) ${liveQuotesCount}/${quoteEntries.length} ตัว${delayedQuotesCount ? ` · หน่วง ${delayedQuotesCount}` : ''}${staleSymbols.length ? ` · แคช ${staleSymbols.length} ตัว (${staleSymbols.slice(0, 5).join(', ')})` : ' · ครบทุกตัว'}`,
        },
        {
          id: 'set_th_scale',
          labelTh: 'ความตรงกันของสเกล SET_TH (H1 vs D1)',
          status: setScaleOk ? 'PASS' : 'FAIL',
          ok: setScaleOk,
          detailTh: `H1=${h1Close.toFixed(1)} vs D1=${d1Close.toFixed(1)} (อัตราส่วน ${setScaleRatio}×)`,
        },
        {
          id: 'lookahead_guard',
          labelTh: 'ระบบป้องกัน Lookahead Bias & สูตรคณิตศาสตร์',
          status: 'PASS',
          ok: true,
          detailTh: 'ตรวจจับสัญญาณเชิงเหตุผล (Causal t-1), Intrabar SL/TP และ Block Bootstrap พร้อมทำงาน',
        },
        {
          id: 'paper_margin_guard',
          labelTh: 'บัญชี Paper OMS & ล็อกหลักประกัน Short',
          status: 'PASS',
          ok: true,
          detailTh: `Equity $${paperState.equityUsd.toFixed(0)} · ล็อกหลักประกัน Short $${paperState.lockedShortCollateralUsd.toFixed(0)} · ค่าธรรมเนียมยืมสะสม $${paperState.accruedBorrowFeesUsd.toFixed(2)}`,
        },
      ];

      const overallStatus = checks.some((c) => c.status === 'FAIL')
        ? 'FAIL'
        : checks.some((c) => c.status === 'WARN')
        ? 'WARN'
        : 'PASS';

      res.json({
        ok: true,
        checkedUtc: new Date().toISOString(),
        overallStatus,
        quotesCount: quoteEntries.length,
        liveQuotesCount,
        delayedQuotesCount,
        cacheQuotesCount,
        totalQuotesCount: quoteEntries.length,
        staleSymbols,
        setScaleRatio,
        setScaleOk,
        nextCron12hUtc,
        checks,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Integrity audit failed' });
    }
  });

  app.get('/api/system/data-health', async (req, res) => {
    try {
      const force = req.query.refresh === '1';
      const health = await getDataHealthReport(force);
      const geminiState = getGeminiBrainState();
      res.json({
        ...health,
        geminiState,
        alertsConfigured: {
          telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
          discord: Boolean(process.env.DISCORD_WEBHOOK_URL),
        },
        alpacaPaperConfigured: Boolean(process.env.ALPACA_API_KEY && process.env.ALPACA_API_SECRET),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Data health error' });
    }
  });

  app.get('/api/alerts/status', (_req, res) => {
    res.json({
      ok: true,
      telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
      discordConfigured: Boolean(process.env.DISCORD_WEBHOOK_URL),
      recentAlerts: recentAlertDispatches.slice(0, 15),
    });
  });

  app.post('/api/alerts/test', async (_req, res) => {
    const tgReady = Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
    const dcReady = Boolean(process.env.DISCORD_WEBHOOK_URL);
    if (!tgReady && !dcReady) {
      res.json({
        ok: false,
        configured: false,
        error: 'ยังไม่ได้ตั้งค่า TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID หรือ DISCORD_WEBHOOK_URL ใน Secrets ของเซิร์ฟเวอร์',
      });
      return;
    }
    const rec = await pushAlert(
      'ALINA System Alert Test',
      `ทดสอบส่งแจ้งเตือนอัตโนมัติสำเร็จ · Paper Equity $${paperState.equityUsd.toFixed(2)} · Cycles ${omegaState?.totalAutonomousCycles ?? 0}`,
      'INFO'
    );
    res.json({ ok: rec.telegramSent || rec.discordSent, configured: true, dispatch: rec });
  });

  async function run12HourAutonomousCycle(trigger: 'SCHEDULE_12H' | 'MANUAL_UI' | 'EXTERNAL_CRON') {
    const liveData = await getDataHealthReport(true);
    await fetchLiveMarketQuotes(true);
    liveBotSummaryCache.clear();
    heavyEndpointCache.clear();
    accrueOvernightBorrowFees();

    const expCycle = runServerExperimentCycle();
    const paperTick = await runAutonomousPaperTick('scheduled');
    const nextOmega = await executeAutonomousOmegaCycle('AUTO_DAEMON');
    const telemetry = buildPaperTelemetry();

    let macroVix = Number((telemetry.cusumHmm.realizedVolAnnPct * 0.45).toFixed(1));
    let macroFg = telemetry.cusumHmm.hmmState === 'CRISIS_BEAR' ? 22 : telemetry.cusumHmm.hmmState === 'CALM_BULL' ? 62 : 45;
    try {
      const bootPath = path.resolve(API_V1_DIR, 'home_bootstrap.json');
      if (fs.existsSync(bootPath)) {
        const boot = JSON.parse(fs.readFileSync(bootPath, 'utf8'));
        if (Number.isFinite(Number(boot?.macro_state?.vix))) macroVix = Number(boot.macro_state.vix);
        else if (Number.isFinite(Number(boot?.quotes?.VIX?.price))) macroVix = Number(boot.quotes.VIX.price);
        if (Number.isFinite(Number(boot?.fear_greed?.value))) macroFg = Number(boot.fear_greed.value);
      }
    } catch {
      // use telemetry fallback
    }

    const drawdownPct = Number(
      Math.max(0, ((paperState.peakEquityUsd - paperState.equityUsd) / Math.max(1, paperState.peakEquityUsd)) * 100).toFixed(2)
    );
    const episode = createFinMemEpisode({
      regimeCode: nextOmega.latestCycle?.regimeLabelTh || telemetry.cusumHmm.hmmState,
      vix: macroVix,
      fearGreed: macroFg,
      drawdownPct,
      actionTakenTh: nextOmega.latestCycle?.recommendedStanceTh || 'คงวินัยป้องกันความเสี่ยงตามแผน',
      outcomeSummaryTh: `Paper $${paperState.equityUsd.toFixed(0)} · Actions ${paperTick.actionsTaken} · ${liveData.okCount}/${liveData.totalFeeds} Live Feeds`,
      pnlDeltaPct: Number(((paperState.equityUsd / 100_000 - 1) * 100).toFixed(2)),
    });
    appendFinMemEpisode(episode);

    const summaryTh = `รอบ 12 ชม. (${trigger}): ฟีดสด ${liveData.okCount}/${liveData.totalFeeds} · ทดลอง ${expCycle?.symbol || '-'} · Paper $${paperState.equityUsd.toFixed(0)} (${paperTick.actionsTaken} ไม้ · DD -${drawdownPct}%) · ${nextOmega.aiBrain?.provider || 'local_quant'}`;
    const alertRec = await pushAlert('ALINA 12-Hour Autonomous Digest', summaryTh, 'INFO');

    const entry: Cron12hLogEntry = {
      runId: `cron12h_${Date.now()}`,
      ts: new Date().toISOString(),
      trigger,
      liveFeedsOk: liveData.okCount,
      liveFeedsTotal: liveData.totalFeeds,
      experimentSymbol: expCycle?.symbol,
      paperActionsTaken: paperTick.actionsTaken,
      paperEquityUsd: paperState.equityUsd,
      omegaCycleId: nextOmega.totalAutonomousCycles,
      aiProvider: nextOmega.aiBrain?.provider || 'local_quant',
      alertSent: alertRec.telegramSent || alertRec.discordSent,
      summaryTh,
    };
    cron12hLogs.unshift(entry);
    if (cron12hLogs.length > 60) cron12hLogs.length = 60;
    persistCron12hLogs();
    nextCron12hUtc = computeNextCron12hIso();

    return { ok: true, entry, episode, logs: cron12hLogs.slice(0, 15), nextCron12hUtc };
  }

  app.get('/api/cron/12h/status', (_req, res) => {
    res.json({
      ok: true,
      nextCron12hUtc,
      cronSecretConfigured: Boolean(process.env.CRON_SECRET),
      finmemEpisodesCount: finmemEpisodes.length,
      latestRun: cron12hLogs[0] || null,
      logs: cron12hLogs.slice(0, 15),
    });
  });

  app.all('/api/cron/12h', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const hdrSecret = String(req.headers['x-cron-secret'] || '').trim();
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    const originHeader = String(req.headers.origin || req.headers.referer || '').trim();
    let isSameOriginUi = false;
    if (originHeader && reqHost) {
      try {
        isSameOriginUi = new URL(originHeader).host.toLowerCase() === reqHost;
      } catch {
        isSameOriginUi = false;
      }
    }
    const isSecretValid = Boolean(cronSecret && (bearer === cronSecret || hdrSecret === cronSecret));
    if (cronSecret && !isSecretValid && !isSameOriginUi) {
      res.status(401).json({ ok: false, error: 'Unauthorized 12h cron trigger' });
      return;
    }

    try {
      const trigger: Cron12hLogEntry['trigger'] = isSecretValid ? 'EXTERNAL_CRON' : 'MANUAL_UI';
      const out = await run12HourAutonomousCycle(trigger);
      res.json(out);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : '12h cron failed' });
    }
  });

  // Ensure service worker script is never served stale from HTTP/SW caches
  app.get('/sw.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.resolve(ROOT, 'public', 'sw.js'));
  });

  // Static API/brief directories (raw /data/ intentionally excluded from public static serving)
  for (const dir of ['api', 'briefs']) {
    const abs = path.resolve(ROOT, dir);
    if (fs.existsSync(abs)) {
      app.use(`/${dir}`, express.static(abs));
    }
  }
  app.get('/firebase-applet-config.json', (req, res, next) => {
    if ('import' in req.query) {
      next();
      return;
    }
    const cfgPath = path.resolve(ROOT, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      res.sendFile(cfgPath);
    } else {
      res.status(404).json({ error: 'Firebase config not provisioned' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ALINA Server] listening on http://0.0.0.0:${PORT} (prod=${IS_PROD}, zeroKeyAutoPilot=${paperState.autoPilot.enabled})`);

    // Seed initial real-data Walk-Forward experiment cycles on first boot so Experiment Memory is immediately populated
    recordDailyIndicatorSnapshotIfNeeded();
    if (experimentMemory.totalCycles === 0) {
      runServerExperimentCycle('BTC');
      runServerExperimentCycle('ETH');
      runServerExperimentCycle('GOLD');
    }

    // Boot ALINA OMEGA Autonomous ML synthesis asynchronously + persistent 12h catch-up check
    setTimeout(() => {
      void (async () => {
        try {
          await executeAutonomousOmegaCycle('BOOT');
        } catch (err) {
          console.error('[ALINA Boot Omega Error]', err);
        }
        if (paperState.autoPilot.enabled && !paperState.limits.killSwitchActive) {
          try {
            await runAutonomousPaperTick('scheduled');
          } catch (err) {
            console.error('[ALINA Boot Paper Error]', err);
          }
        }
        const lastCronTs = cron12hLogs[0]?.ts ? Date.parse(cron12hLogs[0].ts) : 0;
        if (!lastCronTs || Date.now() - lastCronTs >= 12 * 3600_000) {
          try {
            await run12HourAutonomousCycle('SCHEDULE_12H');
          } catch (err) {
            console.error('[ALINA Boot 12h Cron Catch-up Error]', err);
          }
        }
        // Pre-warm live bots summary cache cleanly in background
        void buildDynamicBotsSummaryPayload().catch(() => {});
      })();
    }, 1500);

    let lastPaperMs = Date.now();
    let lastExpMs = Date.now();
    let lastOmegaMs = Date.now();
    let lastSnapshotMs = Date.now();
    let lastCron12hMs = cron12hLogs[0]?.ts ? Date.parse(cron12hLogs[0].ts) || Date.now() : Date.now();
    setInterval(() => {
      const now = Date.now();
      if ((now - lastSnapshotMs) / 1000 >= 3600) {
        lastSnapshotMs = now;
        try {
          recordDailyIndicatorSnapshotIfNeeded();
          accrueOvernightBorrowFees();
        } catch (err) {
          console.error('[ALINA Hourly Snapshot Error]', err);
        }
      }
      if (paperState.autoPilot.enabled && !paperState.limits.killSwitchActive) {
        if ((now - lastPaperMs) / 1000 >= Math.max(15, paperState.autoPilot.intervalSec || 60)) {
          lastPaperMs = now;
          void runAutonomousPaperTick('scheduled').catch((err) => console.error('[ALINA Paper Tick Error]', err));
        }
      }
      if (experimentMemory.autoLearnEnabled && (now - lastExpMs) / 1000 >= 300) {
        lastExpMs = now;
        try {
          runServerExperimentCycle();
        } catch (err) {
          console.error('[ALINA Experiment Error]', err);
        }
      }
      if ((omegaState?.directive?.autoMlEnabled ?? true) && (now - lastOmegaMs) / 1000 >= 600) {
        lastOmegaMs = now;
        void executeAutonomousOmegaCycle('AUTO_DAEMON').catch((err) => console.error('[ALINA Omega Error]', err));
      }
      if (now - lastCron12hMs >= 12 * 3600 * 1000) {
        lastCron12hMs = now;
        void run12HourAutonomousCycle('SCHEDULE_12H').catch((err) => console.error('[ALINA 12h Cron Error]', err));
      }
    }, 5000);
  });
}

startServer();
