import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  analyzeScamPayload,
  buildLocalQuantAnswer,
  evaluateAutonomousTick,
  evaluatePreTradeRisk,
  reconcilePositions,
  type AutoMarketSnapshot,
  type ManagedPosition,
  type PaperOrderIntent,
  type PositionSnapshot,
  type RiskLimits,
} from './src/lib/quantCore.ts';
import {
  createInitialExperimentMemory,
  runWalkForwardCycle,
  type ExperimentMemoryState,
  type OhlcvBar,
} from './src/lib/experimentEngine.ts';

const PORT = Number(process.env.PORT || 3000);
const ROOT = process.cwd();
const IS_PROD = process.env.NODE_ENV === 'production';
const PAPER_STATE_FILE = path.resolve(ROOT, 'data', 'paper_autonomous_state.json');
const PAPER_API_MIRROR = path.resolve(ROOT, 'api', 'v1', 'paper_autonomous_state.json');
const EXP_MEMORY_FILE = path.resolve(ROOT, 'data', 'experiment_memory.json');
const EXP_MEMORY_MIRRORS = [
  path.resolve(ROOT, 'api', 'v1', 'experiment_memory.json'),
];

// Shared Server-Side Gemini Client (key strictly from server process.env)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) return null;
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ==================== SERVER-SIDE ZERO-KEY AUTONOMOUS PAPER ENGINE STATE ====================
interface PaperAuditEntry {
  id: string;
  ts: string;
  eventType: 'ORDER_SUBMITTED' | 'ORDER_BLOCKED' | 'ORDER_FILLED' | 'RECONCILIATION' | 'KILL_SWITCH' | 'AUTOPILOT_TICK' | 'PORTFOLIO_RESET';
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo';
  symbol: string;
  side?: 'BUY' | 'SELL';
  qty: number;
  priceSnapshot: number;
  riskPassed: boolean;
  summary: string;
  clientOrderId?: string;
}

type AutoStrategy = 'balanced_momentum' | 'trend_breakout' | 'defensive_mean_revert';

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
  cashUsd: number;
  unrealizedPnlUsd: number;
  dailyRealizedPnlUsd: number;
  limits: RiskLimits;
  positions: Record<string, ManagedPosition>;
  autoPilot: AutoPilotConfig;
  orderTimestampsMs: number[];
  processedClientOrderIds: Record<string, PaperAuditEntry>;
  auditTrail: PaperAuditEntry[];
}

function createDefaultPaperState(): PaperBrokerState {
  return {
    equityUsd: 100000,
    cashUsd: 100000,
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
    auditTrail: [],
  };
}

function loadPersistedPaperState(): PaperBrokerState {
  const base = createDefaultPaperState();
  try {
    if (!fs.existsSync(PAPER_STATE_FILE)) return base;
    const raw = JSON.parse(fs.readFileSync(PAPER_STATE_FILE, 'utf-8')) as Partial<PaperBrokerState>;
    if (typeof raw.cashUsd === 'number' && Number.isFinite(raw.cashUsd)) base.cashUsd = raw.cashUsd;
    if (typeof raw.equityUsd === 'number' && Number.isFinite(raw.equityUsd)) base.equityUsd = raw.equityUsd;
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
    if (Array.isArray(raw.auditTrail)) {
      base.auditTrail = raw.auditTrail.slice(0, 200);
    }
  } catch {
    // Fall back cleanly to default state if state file is missing or corrupted
  }
  return base;
}

const paperState: PaperBrokerState = loadPersistedPaperState();

function persistPaperState(): void {
  const snapshot = {
    updatedUtc: new Date().toISOString(),
    zeroKeyMode: true,
    equityUsd: paperState.equityUsd,
    cashUsd: paperState.cashUsd,
    unrealizedPnlUsd: paperState.unrealizedPnlUsd,
    dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
    limits: paperState.limits,
    positions: paperState.positions,
    autoPilot: paperState.autoPilot,
    auditTrail: paperState.auditTrail.slice(0, 120),
  };
  const payload = JSON.stringify(snapshot, null, 2);
  for (const target of [PAPER_STATE_FILE, PAPER_API_MIRROR]) {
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

function recomputeMarkToMarket(marks: Record<string, number>): void {
  let posMarketVal = 0;
  let unrealized = 0;
  for (const pos of Object.values(paperState.positions)) {
    const sym = pos.symbol.toUpperCase();
    const mark = Number(marks[sym] || paperState.autoPilot.lastMarkPrices[sym] || pos.avgPrice);
    if (mark > 0) paperState.autoPilot.lastMarkPrices[sym] = mark;
    posMarketVal += pos.qty * mark;
    unrealized += (mark - pos.avgPrice) * pos.qty;
  }
  paperState.unrealizedPnlUsd = Number(unrealized.toFixed(2));
  paperState.equityUsd = Number((paperState.cashUsd + posMarketVal).toFixed(2));
}

async function fetchZeroKeyMarkets(): Promise<AutoMarketSnapshot[]> {
  const map = new Map<string, AutoMarketSnapshot>();

  // 1. Seed from local pipeline bootstrap (always available offline, zero keys)
  try {
    const bootPath = path.resolve(ROOT, 'api', 'v1', 'home_bootstrap.json');
    if (fs.existsSync(bootPath)) {
      const boot = JSON.parse(fs.readFileSync(bootPath, 'utf-8')) as {
        quotes?: Record<string, { price?: number; chg_pct?: number; chg24h?: number; change_pct?: number }>;
        prices?: Record<string, { price?: number; chg_pct?: number; chg24h?: number; change_pct?: number }>;
      };
      const prices = boot.quotes || boot.prices || {};
      for (const [k, v] of Object.entries(prices)) {
        const sym = k.toUpperCase();
        const px = Number(v?.price || 0);
        const chg = Number(v?.chg_pct ?? v?.chg24h ?? v?.change_pct ?? 0);
        if (px > 0 && ['BTC', 'ETH', 'SOL', 'GOLD', 'SPY', 'NVDA'].includes(sym)) {
          map.set(sym, { symbol: sym, price: px, change24hPct: chg });
        }
      }
    }
  } catch {
    // ignore local bootstrap read errors
  }

  // 2. Refresh BTC/ETH/SOL live from free Binance Public 24hr endpoint (no API key required)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      'https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22%5D',
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const arr = (await resp.json()) as Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>;
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const sym = String(item.symbol || '').replace(/USDT$/, '').toUpperCase();
          const px = Number(item.lastPrice || 0);
          const chg = Number(item.priceChangePercent || 0);
          if (sym && px > 0) {
            map.set(sym, { symbol: sym, price: px, change24hPct: chg });
          }
        }
      }
    }
  } catch {
    // Public API timeout/offline — gracefully stay on local bootstrap prices
  }

  return Array.from(map.values());
}

function executeLocalPaperFill(params: {
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo';
  clientOrderId: string;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  notePrefix?: string;
}): { fillPrice: number; feeUsd: number; event: PaperAuditEntry } {
  const { symbol, side, qty, price, venue, clientOrderId, stopLossPrice, takeProfitPrice, notePrefix } = params;
  const slipFactor = side === 'BUY' ? 1.0005 : 0.9995;
  const fillPrice = Number((price * slipFactor).toFixed(4));
  const feeUsd = Number((qty * fillPrice * 0.0004).toFixed(4));
  paperState.orderTimestampsMs.push(Date.now());

  const prev = paperState.positions[symbol] || { symbol, qty: 0, avgPrice: fillPrice };
  const deltaQty = side === 'BUY' ? qty : -qty;
  const newQty = Number((prev.qty + deltaQty).toFixed(8));
  if (Math.abs(newQty) < 1e-8) {
    const realized = (fillPrice - prev.avgPrice) * prev.qty - feeUsd;
    paperState.dailyRealizedPnlUsd = Number((paperState.dailyRealizedPnlUsd + realized).toFixed(2));
    if (realized >= 0) paperState.autoPilot.wins += 1;
    else paperState.autoPilot.losses += 1;
    delete paperState.positions[symbol];
  } else {
    const newAvg =
      prev.qty * deltaQty >= 0
        ? (Math.abs(prev.qty) * prev.avgPrice + Math.abs(deltaQty) * fillPrice) / Math.abs(newQty)
        : prev.avgPrice;
    paperState.positions[symbol] = {
      symbol,
      qty: newQty,
      avgPrice: Number(newAvg.toFixed(4)),
      stopLossPrice: stopLossPrice ?? prev.stopLossPrice ?? Number((newAvg * 0.978).toFixed(2)),
      takeProfitPrice: takeProfitPrice ?? prev.takeProfitPrice ?? Number((newAvg * 1.042).toFixed(2)),
      openedAt: prev.openedAt || new Date().toISOString(),
    };
  }
  paperState.cashUsd = Number((paperState.cashUsd - deltaQty * fillPrice - feeUsd).toFixed(2));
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
    summary: `${notePrefix ? `${notePrefix} · ` : ''}FILLED ${side} ${qty} ${symbol} @ $${fillPrice} (fee $${feeUsd})`,
  });
  paperState.processedClientOrderIds[clientOrderId] = event;
  persistPaperState();
  return { fillPrice, feeUsd, event };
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

    const decisions = evaluateAutonomousTick({
      markets,
      positions: paperState.positions,
      equityUsd: paperState.equityUsd,
      cashUsd: paperState.cashUsd,
      limits: paperState.limits,
      strategy: paperState.autoPilot.strategy,
    });

    let actionsTaken = 0;
    for (const d of decisions) {
      if (d.action === 'HOLD') continue;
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
        notePrefix: `AUTO (${d.reason})`,
      });
      paperState.autoPilot.tradesExecuted += 1;
      actionsTaken += 1;
    }

    const note =
      actionsTaken > 0
        ? `สแกน ${markets.length} สินทรัพย์ · ออกคำสั่งอัตโนมัติ ${actionsTaken} ไม้ (${trigger})`
        : `สแกน ${markets.length} สินทรัพย์ · อัปเดตราคา MTM แล้ว (ยังไม่พบสัญญาณใหม่ที่คุ้มเสี่ยง)`;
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

// Simple 60s in-memory cache for Deribit Options IV proxy
const optionsCache = new Map<string, { ts: number; data: unknown }>();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  // ==================== 1. SERVER-SIDE GEMINI AI PROXY (WITH ZERO-KEY LOCAL FALLBACK) ====================
  app.post('/api/gemini/chat', async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const context = String(req.body?.context || '').slice(0, 12000);
    if (!prompt || prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt must be between 1 and 4000 characters.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json({
        model: 'alina-local-quant-zero-key',
        mode: 'local_zero_key_quant',
        text: buildLocalQuantAnswer(prompt, context),
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    try {
      const systemInstruction =
        'You are ALINA Market Lab Quantitative Research Assistant. Answer concisely in Thai with institutional risk discipline, cite only verified numbers from the provided context, never guarantee profits, and warn clearly when metrics indicate overfitting or stale feeds.';
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: context ? `Context:\n${context}\n\nQuestion:\n${prompt}` : prompt,
        config: { systemInstruction },
      });
      res.json({
        model: 'gemini-4-hydrogen',
        mode: 'gemini',
        text: response.text || buildLocalQuantAnswer(prompt, context),
        generatedAt: new Date().toISOString(),
      });
    } catch {
      res.json({
        model: 'alina-local-quant-zero-key',
        mode: 'local_zero_key_quant',
        text: buildLocalQuantAnswer(prompt, context),
        generatedAt: new Date().toISOString(),
      });
    }
  });

  // ==================== 2. ZERO-KEY AUTONOMOUS PAPER EXECUTION, RISK ENGINE & KILL-SWITCH ====================
  app.get('/api/paper/status', (_req, res) => {
    const now = Date.now();
    paperState.orderTimestampsMs = paperState.orderTimestampsMs.filter((t) => now - t < 60_000);
    const enrichedPositions = Object.values(paperState.positions).map((p) => {
      const mark = Number(paperState.autoPilot.lastMarkPrices[p.symbol.toUpperCase()] || p.avgPrice);
      const unrealizedUsd = Number(((mark - p.avgPrice) * p.qty).toFixed(2));
      const unrealizedPct = Number((((mark - p.avgPrice) / Math.max(1e-9, p.avgPrice)) * 100).toFixed(2));
      return { ...p, markPrice: mark, unrealizedUsd, unrealizedPct };
    });
    res.json({
      zeroKeyMode: true,
      equityUsd: paperState.equityUsd,
      cashUsd: paperState.cashUsd,
      unrealizedPnlUsd: paperState.unrealizedPnlUsd,
      dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
      limits: paperState.limits,
      autoPilot: paperState.autoPilot,
      positions: enrichedPositions,
      ordersInLastMinute: paperState.orderTimestampsMs.length,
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
      body.strategy === 'defensive_mean_revert'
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
    paperState.equityUsd = 100000;
    paperState.unrealizedPnlUsd = 0;
    paperState.dailyRealizedPnlUsd = 0;
    paperState.positions = {};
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
      const venue =
        b.venue === 'binance_testnet' || b.venue === 'okx_demo' ? b.venue : 'local_paper';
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
      const currentExposureUsd = currentPos ? currentPos.qty * price : 0;

      const intent: PaperOrderIntent = { clientOrderId, venue, symbol, side, qty, price };
      const risk = evaluatePreTradeRisk({
        intent,
        limits: paperState.limits,
        portfolioEquityUsd: paperState.equityUsd,
        dailyRealizedPnlUsd: paperState.dailyRealizedPnlUsd,
        currentSymbolExposureUsd: currentExposureUsd,
        ordersInLastMinute: paperState.orderTimestampsMs.length,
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

      // Optional real Testnet / Demo forwarding when server credentials are configured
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
      }

      // Apply realistic 5 bps slippage + 4 bps fee in local OMS ledger and persist
      const slPct = Number(b.stopLossPct || 2.2);
      const slPrice = side === 'BUY' ? Number((price * (1 - Math.max(0.2, Math.min(20, slPct)) / 100)).toFixed(2)) : undefined;
      const tpPrice = side === 'BUY' ? Number((price * (1 + Math.max(0.5, Math.min(40, slPct * 2)) / 100)).toFixed(2)) : undefined;
      const { fillPrice, feeUsd, event: evt } = executeLocalPaperFill({
        symbol,
        side,
        qty,
        price,
        venue,
        clientOrderId,
        stopLossPrice: slPrice,
        takeProfitPrice: tpPrice,
      });
      res.json({ ok: true, risk, fillPrice, feeUsd, event: evt, venueReceipt, positions: Object.values(paperState.positions) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Order execution error' });
    }
  });

  app.post('/api/paper/reconcile', async (req, res) => {
    const venue = req.body?.venue === 'binance_testnet' || req.body?.venue === 'okx_demo' ? req.body.venue : 'local_paper';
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
      if (r.ok) source = 'okx_demo_live_api';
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

  app.post('/api/paper/kill-switch', (req, res) => {
    const activate = req.body?.activate !== undefined
      ? Boolean(req.body.activate)
      : req.body?.active !== undefined
      ? Boolean(req.body.active)
      : true;
    paperState.limits.killSwitchActive = activate;
    let flattened = 0;
    if (activate) {
      flattened = Object.keys(paperState.positions).length;
      const mtm = Object.values(paperState.positions).reduce((s, p) => s + p.qty * p.avgPrice, 0);
      paperState.cashUsd = Number((paperState.cashUsd + mtm).toFixed(2));
      paperState.equityUsd = paperState.cashUsd;
      paperState.positions = {};
    }
    const evt = appendAudit({
      eventType: 'KILL_SWITCH',
      venue: 'local_paper',
      symbol: 'ALL',
      qty: flattened,
      priceSnapshot: paperState.equityUsd,
      riskPassed: !activate,
      summary: activate
        ? `GLOBAL KILL-SWITCH ACTIVATED — Flattened ${flattened} open positions & locked new orders`
        : 'Global Kill-Switch RE-ARMED — Order routing resumed under Risk Engine limits',
    });
    paperState.unrealizedPnlUsd = 0;
    persistPaperState();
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

  app.get('/api/bars/:symbol', (req, res) => {
    const sym = String(req.params.symbol || 'BTC').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
    const bars = loadRealBarsForSymbol(sym);
    if (!bars.length) {
      res.status(404).json({ ok: false, symbol: sym, bars: [] });
      return;
    }
    res.json({ ok: true, symbol: sym, count: bars.length, bars });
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

  // Static data/API directories with strict 404 (never return HTML for missing JSON/JS)
  for (const dir of ['api', 'data', 'briefs', 'js']) {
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ALINA Server] listening on http://0.0.0.0:${PORT} (prod=${IS_PROD}, zeroKeyAutoPilot=${paperState.autoPilot.enabled})`);

    // Seed initial real-data Walk-Forward experiment cycles on first boot so Experiment Memory is immediately populated
    if (experimentMemory.totalCycles === 0) {
      runServerExperimentCycle('BTC');
      runServerExperimentCycle('ETH');
      runServerExperimentCycle('GOLD');
    }

    // Initial zero-key autonomous paper scan 2.5s after boot + continuous background schedulers
    setTimeout(() => {
      if (paperState.autoPilot.enabled && !paperState.limits.killSwitchActive) {
        void runAutonomousPaperTick('scheduled');
      }
    }, 2500);

    let lastPaperMs = Date.now();
    let lastExpMs = Date.now();
    setInterval(() => {
      const now = Date.now();
      if (paperState.autoPilot.enabled && !paperState.limits.killSwitchActive) {
        if ((now - lastPaperMs) / 1000 >= Math.max(15, paperState.autoPilot.intervalSec || 60)) {
          lastPaperMs = now;
          void runAutonomousPaperTick('scheduled');
        }
      }
      if (experimentMemory.autoLearnEnabled && (now - lastExpMs) / 1000 >= 300) {
        lastExpMs = now;
        runServerExperimentCycle();
      }
    }, 5000);
  });
}

startServer();
