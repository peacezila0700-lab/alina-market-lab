import { GoogleGenAI } from '@google/genai';
import { classifyGeminiError, getGeminiApiKey } from './geminiBrain.ts';
import {
  classifyMt5MarketSession,
  MT5_REGIME_LABEL_TH,
  MT5_SESSION_LABEL_TH,
  type Mt5MarketRegime,
  type Mt5MarketSession,
  type Mt5PerformanceSummary,
  type Mt5PracticeLedgerState,
  type Mt5Ticket,
} from './mt5DeskEngine.ts';
import {
  buildGeminiResearchPrompt,
  MT5_CORE_EXPERIMENTS,
  type Mt5ExperimentLeaderboardRow,
} from './mt5Experiments.ts';
import type { Mt5CusumDriftAlert, Mt5QuantMetricsSummary } from './mt5QuantAnalytics.ts';
import type { ZeroKeyIntelPack } from './zeroKeyFeeds.ts';

/**
 * Full verified Free-Tier text model ladder ordered STRICTLY from STRONGEST -> LIGHTEST
 * (verified directly from ai.google.dev/gemini-api/docs/pricing).
 * Paid-only models (`gemini-4-carbon`, `gemini-4-neon`, `gemini-4-argon`, `gemini-3.1-pro-preview`,
 * image/video/music/TTS/live/embedding) and deprecated models (`gemini-1.5-*`, `gemini-2.0-*`,
 * `gemini-pro`) are strictly excluded.
 *
 * IMPORTANT ROUTING POLICY:
 * - Always try the STRONGEST available model first on every single run.
 * - Fallback to a lighter model is TEMPORARY ONLY (while a stronger model is in 429/403 cooldown).
 * - Never permanently stick to a weaker fallback model; once cooldown expires, immediately jump
 *   back to the strongest model (`gemini-helium` -> `gemini-4-hydrogen` -> ...).
 */
export const MT5_FREE_TIER_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite',
  'gemma-4',
] as const;

export type Mt5FreeTierModel = (typeof MT5_FREE_TIER_MODELS)[number];

export type Mt5ReportHorizon = 'CYCLE_30M' | 'WEEKLY_7D' | 'MONTHLY_30D' | 'BIMONTHLY_60D';

export const MT5_ROLLUP_HORIZON_DAYS: Record<Exclude<Mt5ReportHorizon, 'CYCLE_30M'>, number> = {
  WEEKLY_7D: 7,
  MONTHLY_30D: 30,
  BIMONTHLY_60D: 60,
};

export const MT5_HORIZON_LABEL_TH: Record<Mt5ReportHorizon, string> = {
  CYCLE_30M: 'สรุปรอบสด (30 นาที)',
  WEEKLY_7D: 'สรุปเจาะลึกรายสัปดาห์ (7 วัน)',
  MONTHLY_30D: 'สรุปเจาะลึกราย 1 เดือน (30 วัน)',
  BIMONTHLY_60D: 'สรุปเจาะลึกราย 2 เดือน (60 วัน)',
};

const PAID_OR_BLOCKED_PAT =
  /(carbon|neon|argon|pro-preview|^gemini-[0-9.]+-pro|1\.5|2\.0|^gemini-pro$|embedding|imagen|veo|tts|transcribe|live|audio|image|banana|omni|genie|lyria|decision|robotics|aqa|bisheng|computer-use|customtools)/i;

const INTERACTIONS_THINKING_SUPPORTED = new Set<string>([
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
]);

export interface Mt5ModelCooldownEntry {
  untilMs: number;
  reasonCode: string;
  noteTh: string;
}

export interface Mt5AiWatchlistCall {
  symbol: string;
  action: 'BUY' | 'SELL' | 'WAIT';
  thesisTh: string;
}

export interface Mt5WindowExperimentAuditRow {
  experimentId: string;
  shortNameTh: string;
  closedCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  avgRMultiple: number;
  netPnlUsd: number;
  fastSlCount: number;
}

export interface Mt5WindowSymbolAuditRow {
  symbol: string;
  closedCount: number;
  wins: number;
  losses: number;
  netPnlUsd: number;
  avgRMultiple: number;
}

export interface Mt5AiTuningProposalRaw {
  experimentId: string;
  diagnosisCode: string;
  rationaleTh: string;
  slAtrMultDelta?: number;
  targetRrDelta?: number;
  riskPctScaleDelta?: number;
  beTriggerRDelta?: number;
  trailTriggerRDelta?: number;
  trailLockRDelta?: number;
  timeStopHoursDelta?: number;
}

export interface Mt5WindowSliceAuditRow {
  key: string;
  labelTh: string;
  closedCount: number;
  wins: number;
  losses: number;
  avgRMultiple: number;
  netPnlUsd: number;
}

/**
 * Deterministic, immutable ground-truth ledger audit computed directly from raw tickets
 * inside [windowStartUtc, windowEndUtc]. Prevents numeric drift across 7D / 30D / 60D rollups.
 */
export interface Mt5WindowGroundTruthAudit {
  horizon: Mt5ReportHorizon;
  windowDays: number;
  windowStartUtc: string;
  windowEndUtc: string;
  closedCount: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number;
  netPnlUsd: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  profitFactor: number | null;
  avgRMultiple: number;
  expectancyUsd: number;
  maxConsecutiveLosses: number;
  avgHoldHours: number;
  fastSlCount: number;
  avgLeftOnTableR?: number;
  slSweptCount?: number;
  alphaVsBaselineNote?: string;
  openCount: number;
  openUnrealizedPnlUsd: number;
  equityUsd: number;
  byExperiment: Mt5WindowExperimentAuditRow[];
  bySymbol: Mt5WindowSymbolAuditRow[];
  bySession?: Mt5WindowSliceAuditRow[];
  byRegime?: Mt5WindowSliceAuditRow[];
}

export interface Mt5AiResearchReport {
  id: string;
  generatedUtc: string;
  trigger: 'AUTO_DAEMON' | 'MANUAL_UI';
  horizon: Mt5ReportHorizon;
  modelUsed: string;
  transportUsed?: 'interactions' | 'generateContent';
  headlineTh: string;
  executiveSummaryTh: string;
  detailedAuditTh?: string;
  continuityVsPriorTh?: string;
  regimeShiftNotesTh?: string;
  bestExperimentTh: string;
  worstExperimentTh: string;
  mistakesAndFixesTh: string[];
  parameterTweaksTh: string[];
  tuningProposals?: Mt5AiTuningProposalRaw[];
  topWatchlistCalls: Mt5AiWatchlistCall[];
  dataHealthNoteTh: string;
  groundTruthAudit?: Mt5WindowGroundTruthAudit;
  ledgerSnapshot: {
    equityUsd: number;
    openCount: number;
    closedCount: number;
    winRatePct: number;
    avgRMultiple: number;
    netReturnPct: number;
  };
}

export interface Mt5AiQuotaState {
  dayKeyUtc: string;
  callsToday: number;
  dailyCap: number;
  autoIntervalMinutes: number;
  manualCooldownSec: number;
  lastCallAtMs: number;
  lastAutoCallAtMs: number;
  cooldownUntilMs: number;
  lastModelUsed: string | null;
  discoveredFreeModels?: string[];
  lastDiscoveryAtMs?: number;
  modelCooldowns?: Record<string, Mt5ModelCooldownEntry>;
  lastRollupAtMs?: Partial<Record<Exclude<Mt5ReportHorizon, 'CYCLE_30M'>, number>>;
  lastErrorCode: string | null;
  lastErrorTh: string | null;
}

export interface Mt5AiResearchStore {
  autoReportEnabled: boolean;
  quota: Mt5AiQuotaState;
  reports: Mt5AiResearchReport[];
  rollups: Mt5AiResearchReport[];
}

export interface Mt5ModelPoolItemStatus {
  model: string;
  rank: number;
  state: 'PRIMARY_NEXT' | 'READY' | 'COOLDOWN_429' | 'UNAVAILABLE_PROJECT';
  cooldownRemainingMin: number;
  noteTh: string;
}

export interface Mt5RollupScheduleStatus {
  horizon: Exclude<Mt5ReportHorizon, 'CYCLE_30M'>;
  labelTh: string;
  windowDays: number;
  lastRunUtc: string | null;
  nextDueUtc: string;
  isDueNow: boolean;
  archivedCount: number;
}

export interface InteractionsClientLike {
  interactions?: {
    create: (params: Record<string, unknown>) => Promise<{ output_text?: string }>;
  };
  models?: {
    generateContent?: (params: {
      model: string;
      contents: unknown;
      config?: Record<string, unknown>;
    }) => Promise<{ text?: string }>;
    list?: (params?: Record<string, unknown>) => Promise<
      AsyncIterable<{
        name?: string;
        supportedActions?: string[];
        supportedGenerationMethods?: string[];
      }>
    >;
  };
}

export const MT5_RESEARCH_REPORT_SCHEMA = {
  type: 'object',
  properties: {
    headlineTh: { type: 'string' },
    executiveSummaryTh: { type: 'string' },
    detailedAuditTh: { type: 'string' },
    continuityVsPriorTh: { type: 'string' },
    regimeShiftNotesTh: { type: 'string' },
    bestExperimentTh: { type: 'string' },
    worstExperimentTh: { type: 'string' },
    mistakesAndFixesTh: {
      type: 'array',
      items: { type: 'string' },
    },
    parameterTweaksTh: {
      type: 'array',
      items: { type: 'string' },
    },
    tuningProposals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          experimentId: { type: 'string' },
          diagnosisCode: {
            type: 'string',
            enum: [
              'EXIT_TOO_EARLY',
              'BE_CHOKED_WINNER',
              'SL_TOO_TIGHT',
              'TIME_STOP_TOO_EARLY',
              'CONCEPT_WEAK_FILTER',
              'HOLD_STEADY',
            ],
          },
          rationaleTh: { type: 'string' },
          slAtrMultDelta: { type: 'number' },
          targetRrDelta: { type: 'number' },
          riskPctScaleDelta: { type: 'number' },
          beTriggerRDelta: { type: 'number' },
          trailTriggerRDelta: { type: 'number' },
          trailLockRDelta: { type: 'number' },
          timeStopHoursDelta: { type: 'number' },
        },
        required: ['experimentId', 'diagnosisCode', 'rationaleTh'],
      },
    },
    topWatchlistCalls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          symbol: { type: 'string' },
          action: { type: 'string', enum: ['BUY', 'SELL', 'WAIT'] },
          thesisTh: { type: 'string' },
        },
        required: ['symbol', 'action', 'thesisTh'],
      },
    },
    dataHealthNoteTh: { type: 'string' },
  },
  required: [
    'headlineTh',
    'executiveSummaryTh',
    'detailedAuditTh',
    'bestExperimentTh',
    'worstExperimentTh',
    'mistakesAndFixesTh',
    'parameterTweaksTh',
    'topWatchlistCalls',
    'dataHealthNoteTh',
  ],
};

const RESEARCH_SYSTEM_INSTRUCTION = `คุณคือหัวหน้าทีมวิจัยการเทรดเชิงระบบ (Quantitative & Discretionary Trading Research Analyst) ประจำโต๊ะ MT5 Practice Desk
หน้าที่ของคุณคือวิเคราะห์และตรวจสอบข้อมูลจริงจากการทดลอง 11 แกนหลัก (กลุ่มควบคุม Baseline, โครงสร้างราคา, สภาพคล่องขอบกรอบ, มหภาค FRED 2s10s/HY OAS/DXY, โมเมนตัม/Orderflow+Crypto Deriv, วินัย R:R 1:3, ลดไซซ์ตาม Vol, กันทุน BE+Trail, ตัดไม้ค้าง Time-Stop 48h, ตามแรงส่งหลังข่าว Post-News Drift, และแบ่งปิดทำกำไร 50% + Chandelier ATR Trailing) โดยไม่ใช้อินดิเคเตอร์ล้าหลัง
กฎเหล็กป้องกันค่าคลาดเคลื่อนและการปรับจูนแบบค่อยเป็นค่อยไป (Anti-Drift & Iterative Tuning Rules):
1. ยึดเฉพาะตัวเลข Ground-Truth ที่เซิร์ฟเวอร์คำนวณส่งมาให้เท่านั้น ห้ามแต่งตัวเลข ห้ามประมาณค่าใหม่เอง และห้ามเปลี่ยนตัวเลข Win Rate / Avg R / Net PnL / SQN / DSR / Swap / Slippage / LeftOnTableR ที่ให้มา
2. แยกแยะให้ชัดเจนระหว่าง "แนวคิดถูกแต่ปิดกำไรเร็วเกิน / SL แคบโดนสะบัดแล้ววิ่งต่อ / BE ไวไป" กับ "แนวคิดแพ้กลุ่มควบคุม EXP_CONTROL_BASELINE หรือติดสัญญาณ CUSUM Drift/Overfitting" แล้วส่งข้อเสนอปรับพารามิเตอร์ทีละนิดใน tuningProposals (เช่น targetRrDelta +0.25, slAtrMultDelta +0.15, beTriggerRDelta +0.20) ห้ามปรับ EXP_CONTROL_BASELINE เด็ดขาด
3. อธิบายให้ละเอียด ชัดเจน เป็นเหตุเป็นผลในฟิลด์ detailedAuditTh โดยอ้างอิงตัวเลขจริงรายแกน รายสินทรัพย์ ราย Session ราย Regime และต้นทุน Swap/Slippage เพื่อกลับมาตรวจย้อนหลังรายสัปดาห์ ราย 1 เดือน และราย 2 เดือนได้โดยไม่คลาดเคลื่อน
4. ถ้ายังไม่มีไม้ปิดจบ หรือจำนวนตัวอย่างยังน้อย (< 30 ไม้ตามมาตรฐาน SQN/DSR หรือ < 5 ไม้ในกรอบเวลานั้น) ให้ระบุตรงๆ อย่างซื่อสัตย์ และให้ tuningProposals เป็น [] จนกว่าจะมีหลักฐานพอ
5. ตอบเป็นภาษาไทยและส่งคืนเป็น JSON ที่ตรงตาม Schema เท่านั้น`;

const JSON_CONTRACT_REMINDER = `ส่งคืนเฉพาะ JSON object เดียวเท่านั้น (ห้ามมีคำอธิบายนอก JSON) โดยมีคีย์ครบดังนี้:
{"headlineTh":"...","executiveSummaryTh":"...","detailedAuditTh":"...","continuityVsPriorTh":"...","regimeShiftNotesTh":"...","bestExperimentTh":"...","worstExperimentTh":"...","mistakesAndFixesTh":["..."],"parameterTweaksTh":["..."],"tuningProposals":[{"experimentId":"EXP_STRUCTURE_PULLBACK","diagnosisCode":"EXIT_TOO_EARLY","rationaleTh":"...","targetRrDelta":0.25}],"topWatchlistCalls":[{"symbol":"XAUUSD","action":"BUY|SELL|WAIT","thesisTh":"..."}],"dataHealthNoteTh":"..."}`;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function utcDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function isEligibleFreeTierModelName(rawName: string): boolean {
  const clean = String(rawName || '').trim().replace(/^models\//i, '').toLowerCase();
  if (!clean) return false;
  if (!(clean.startsWith('gemini-') || clean.startsWith('gemma-'))) return false;
  if (PAID_OR_BLOCKED_PAT.test(clean)) return false;
  return true;
}

export function rankFreeTierModel(name: string): number {
  const n = name.toLowerCase();
  if (n === 'gemini-helium') return 1000;
  if (n === 'gemini-4-hydrogen') return 960;
  if (n === 'gemini-3.8-flash') return 920;
  if (n === 'gemini-3.6-flash') return 880;
  if (n === 'gemini-3.5-flash-lite') return 840;
  if (n === 'gemini-3.1-flash-lite') return 800;
  if (n === 'gemini-2.5-flash-lite') return 720;
  if (n === 'gemma-4') return 600;
  if (n.includes('helium')) return 990;
  if (n.includes('hydrogen')) return 950;
  if (n.startsWith('gemini-4-') && n.includes('flash')) return 900;
  if (n.startsWith('gemini-3.8-') && n.includes('flash')) return 890;
  if (n.startsWith('gemini-3.6-') && n.includes('flash')) return 860;
  if (n.startsWith('gemini-3.5-') && n.includes('flash')) return 820;
  if (n.startsWith('gemini-3.') && n.includes('flash')) return 780;
  if (n.startsWith('gemini-3-') && n.includes('flash')) return 760;
  if (n.startsWith('gemini-2.5-') && n.includes('flash-lite')) return 710;
  if (n.startsWith('gemini-2.5-') && n.includes('flash')) return 700;
  if (n.startsWith('gemma-4')) return 590;
  if (n.startsWith('gemma-3')) return 560;
  if (n.startsWith('gemma-')) return 520;
  return 400;
}

export function createInitialMt5ResearchStore(nowMs = Date.now()): Mt5AiResearchStore {
  return {
    autoReportEnabled: true,
    quota: {
      dayKeyUtc: utcDayKey(nowMs),
      callsToday: 0,
      dailyCap: 36,
      autoIntervalMinutes: 30,
      manualCooldownSec: 45,
      lastCallAtMs: 0,
      lastAutoCallAtMs: 0,
      cooldownUntilMs: 0,
      lastModelUsed: null,
      discoveredFreeModels: [],
      lastDiscoveryAtMs: 0,
      modelCooldowns: {},
      lastRollupAtMs: {},
      lastErrorCode: null,
      lastErrorTh: null,
    },
    reports: [],
    rollups: [],
  };
}

export function pruneExpiredModelCooldowns(
  cooldowns: Record<string, Mt5ModelCooldownEntry> | undefined,
  nowMs = Date.now(),
): Record<string, Mt5ModelCooldownEntry> {
  if (!cooldowns) return {};
  const next: Record<string, Mt5ModelCooldownEntry> = {};
  for (const [model, entry] of Object.entries(cooldowns)) {
    if (entry && Number.isFinite(entry.untilMs) && entry.untilMs > nowMs) {
      next[model] = entry;
    }
  }
  return next;
}

export function normalizeQuotaForToday(quota: Mt5AiQuotaState, nowMs = Date.now()): Mt5AiQuotaState {
  const today = utcDayKey(nowMs);
  const activeModelCooldowns = pruneExpiredModelCooldowns(quota.modelCooldowns, nowMs);
  if (quota.dayKeyUtc !== today) {
    // New UTC day resets daily RPD counters & clears 429 cooldowns so strongest model resumes immediately
    const carryOver: Record<string, Mt5ModelCooldownEntry> = {};
    for (const [model, entry] of Object.entries(activeModelCooldowns)) {
      if (entry.reasonCode !== 'RATE_LIMITED' && entry.reasonCode !== 'RESOURCE_EXHAUSTED') {
        carryOver[model] = entry;
      }
    }
    return {
      ...quota,
      dayKeyUtc: today,
      callsToday: 0,
      cooldownUntilMs: 0,
      modelCooldowns: carryOver,
      discoveredFreeModels: Array.isArray(quota.discoveredFreeModels) ? quota.discoveredFreeModels : [],
      lastRollupAtMs: quota.lastRollupAtMs || {},
    };
  }
  return {
    ...quota,
    modelCooldowns: activeModelCooldowns,
    discoveredFreeModels: Array.isArray(quota.discoveredFreeModels) ? quota.discoveredFreeModels : [],
    lastRollupAtMs: quota.lastRollupAtMs || {},
  };
}

/**
 * STRICT STRONGEST-FIRST candidate ordering:
 * - Always ranks from strongest free model (`gemini-helium`) down to lightest (`gemma-4`).
 * - Skips ONLY models currently in temporary cooldown (`429` = 30m, `403/404` = 6h).
 * - NEVER sticks permanently to a weaker fallback model; the instant a stronger model's
 *   cooldown expires, it automatically returns to #1 on the next run!
 */
export function buildOrderedFreeTierCandidates(
  quota: Mt5AiQuotaState,
  nowMs = Date.now(),
): string[] {
  const activeCooldowns = pruneExpiredModelCooldowns(quota.modelCooldowns, nowMs);
  const discovered = (quota.discoveredFreeModels || []).filter(isEligibleFreeTierModelName);
  const mergedSet = new Set<string>([...MT5_FREE_TIER_MODELS, ...discovered]);

  return Array.from(mergedSet)
    .sort((a, b) => rankFreeTierModel(b) - rankFreeTierModel(a))
    .filter((m) => !activeCooldowns[m]);
}

export function buildMt5ModelPoolStatus(
  quota: Mt5AiQuotaState,
  nowMs = Date.now(),
): Mt5ModelPoolItemStatus[] {
  const normalized = normalizeQuotaForToday(quota, nowMs);
  const cooldowns = normalized.modelCooldowns || {};
  const discovered = (normalized.discoveredFreeModels || []).filter(isEligibleFreeTierModelName);
  const allModels = Array.from(new Set<string>([...MT5_FREE_TIER_MODELS, ...discovered])).sort(
    (a, b) => rankFreeTierModel(b) - rankFreeTierModel(a),
  );
  const firstReady = allModels.find((m) => !cooldowns[m] || cooldowns[m].untilMs <= nowMs) || null;

  return allModels.map((model, idx) => {
    const cd = cooldowns[model];
    if (cd && cd.untilMs > nowMs) {
      const remMin = Math.max(1, Math.ceil((cd.untilMs - nowMs) / 60_000));
      const isQuota = cd.reasonCode === 'RATE_LIMITED' || cd.reasonCode === 'RESOURCE_EXHAUSTED';
      return {
        model,
        rank: idx + 1,
        state: isQuota ? 'COOLDOWN_429' : 'UNAVAILABLE_PROJECT',
        cooldownRemainingMin: remMin,
        noteTh: cd.noteTh,
      };
    }
    if (model === firstReady) {
      return {
        model,
        rank: idx + 1,
        state: 'PRIMARY_NEXT',
        cooldownRemainingMin: 0,
        noteTh: 'รุ่นแรงสุดที่พร้อม — ยิงตัวนี้ก่อนรอบถัดไปเสมอ',
      };
    }
    return {
      model,
      rank: idx + 1,
      state: 'READY',
      cooldownRemainingMin: 0,
      noteTh: discovered.includes(model)
        ? 'สำรองชั่วคราว (พบเปิดบนคีย์นี้)'
        : 'สำรองชั่วคราวเมื่อรุ่นบนติดพัก',
    };
  });
}

function getLedgerStartMs(state: Mt5PracticeLedgerState, nowMs: number): number {
  let earliest = Number.POSITIVE_INFINITY;
  for (const t of [...state.closedTickets, ...state.openTickets]) {
    const ts = Date.parse(t.openedAt || t.closedAt || '');
    if (Number.isFinite(ts) && ts < earliest) earliest = ts;
  }
  if (Number.isFinite(earliest)) return earliest;
  const lastEval = Date.parse(state.lastEvalUtc || '');
  return Number.isFinite(lastEval) ? lastEval : nowMs;
}

/**
 * Deterministic Zero-Drift Ledger Audit for any horizon (30m cycle, 7D, 30D, 60D).
 * Computes every single figure directly from raw persisted closed + open tickets so
 * multi-week and multi-month summaries NEVER suffer from LLM rounding/memory drift.
 */
export function computeWindowGroundTruthAudit(params: {
  state: Mt5PracticeLedgerState;
  summary: Mt5PerformanceSummary;
  horizon: Mt5ReportHorizon;
  nowMs?: number;
}): Mt5WindowGroundTruthAudit {
  const nowMs = params.nowMs ?? Date.now();
  const windowDays =
    params.horizon === 'CYCLE_30M'
      ? 1
      : MT5_ROLLUP_HORIZON_DAYS[params.horizon];
  const windowStartMs =
    params.horizon === 'CYCLE_30M'
      ? getLedgerStartMs(params.state, nowMs)
      : nowMs - windowDays * 86_400_000;

  const ticketsInWindow: Mt5Ticket[] =
    params.horizon === 'CYCLE_30M'
      ? [...params.state.closedTickets]
      : params.state.closedTickets.filter((t) => {
          const ts = Date.parse(t.closedAt || t.openedAt || '');
          return Number.isFinite(ts) && ts >= windowStartMs && ts <= nowMs;
        });

  // Chronological order for accurate max consecutive losses
  const chrono = [...ticketsInWindow].sort(
    (a, b) => Date.parse(a.closedAt || a.openedAt) - Date.parse(b.closedAt || b.openedAt),
  );

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let netPnlUsd = 0;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let sumR = 0;
  let sumHold = 0;
  let fastSlCount = 0;
  let curLossStreak = 0;
  let maxConsecutiveLosses = 0;

  const expAgg = new Map<
    string,
    {
      experimentId: string;
      shortNameTh: string;
      closedCount: number;
      wins: number;
      losses: number;
      sumR: number;
      netPnlUsd: number;
      fastSlCount: number;
    }
  >();
  for (const spec of MT5_CORE_EXPERIMENTS) {
    expAgg.set(spec.id, {
      experimentId: spec.id,
      shortNameTh: spec.shortNameTh,
      closedCount: 0,
      wins: 0,
      losses: 0,
      sumR: 0,
      netPnlUsd: 0,
      fastSlCount: 0,
    });
  }

  const symAgg = new Map<
    string,
    { symbol: string; closedCount: number; wins: number; losses: number; netPnlUsd: number; sumR: number }
  >();

  for (const t of chrono) {
    const pnl = Number(t.realizedPnlUsd ?? 0);
    const r = Number(t.rMultiple ?? 0);
    const hold = Number(t.holdHours ?? 0);
    netPnlUsd += pnl;
    sumR += r;
    sumHold += hold;

    if (pnl > 0.01) {
      wins += 1;
      grossProfitUsd += pnl;
      curLossStreak = 0;
    } else if (pnl < -0.01) {
      losses += 1;
      grossLossUsd += Math.abs(pnl);
      curLossStreak += 1;
      if (curLossStreak > maxConsecutiveLosses) maxConsecutiveLosses = curLossStreak;
    } else {
      breakevens += 1;
      curLossStreak = 0;
    }

    const isFastSl = t.status === 'HIT_SL' && hold < 2;
    if (isFastSl) fastSlCount += 1;

    const expKey = t.experimentId || 'UNASSIGNED';
    if (!expAgg.has(expKey)) {
      expAgg.set(expKey, {
        experimentId: expKey,
        shortNameTh: t.experimentNameTh || t.setupTypeTh || expKey,
        closedCount: 0,
        wins: 0,
        losses: 0,
        sumR: 0,
        netPnlUsd: 0,
        fastSlCount: 0,
      });
    }
    const eRow = expAgg.get(expKey)!;
    eRow.closedCount += 1;
    if (pnl > 0.01) eRow.wins += 1;
    else if (pnl < -0.01) eRow.losses += 1;
    eRow.sumR += r;
    eRow.netPnlUsd += pnl;
    if (isFastSl) eRow.fastSlCount += 1;

    if (!symAgg.has(t.symbol)) {
      symAgg.set(t.symbol, {
        symbol: t.symbol,
        closedCount: 0,
        wins: 0,
        losses: 0,
        netPnlUsd: 0,
        sumR: 0,
      });
    }
    const sRow = symAgg.get(t.symbol)!;
    sRow.closedCount += 1;
    if (pnl > 0.01) sRow.wins += 1;
    else if (pnl < -0.01) sRow.losses += 1;
    sRow.netPnlUsd += pnl;
    sRow.sumR += r;
  }

  const closedCount = chrono.length;
  const winRatePct = closedCount > 0 ? round2((wins / closedCount) * 100) : 0;
  const avgRMultiple = closedCount > 0 ? round2(sumR / closedCount) : 0;
  const expectancyUsd = closedCount > 0 ? round2(netPnlUsd / closedCount) : 0;
  const avgHoldHours = closedCount > 0 ? round2(sumHold / closedCount) : 0;
  const profitFactor =
    grossLossUsd > 0.01
      ? round2(grossProfitUsd / grossLossUsd)
      : grossProfitUsd > 0.01
      ? 99.9
      : null;

  const openUnrealizedPnlUsd = round2(
    params.state.openTickets.reduce((acc, t) => acc + Number(t.unrealizedPnlUsd || 0), 0),
  );

  const byExperiment: Mt5WindowExperimentAuditRow[] = Array.from(expAgg.values())
    .filter((r) => r.closedCount > 0 || MT5_CORE_EXPERIMENTS.some((c) => c.id === r.experimentId))
    .map((r) => ({
      experimentId: r.experimentId,
      shortNameTh: r.shortNameTh,
      closedCount: r.closedCount,
      wins: r.wins,
      losses: r.losses,
      winRatePct: r.closedCount > 0 ? round2((r.wins / r.closedCount) * 100) : 0,
      avgRMultiple: r.closedCount > 0 ? round2(r.sumR / r.closedCount) : 0,
      netPnlUsd: round2(r.netPnlUsd),
      fastSlCount: r.fastSlCount,
    }))
    .sort((a, b) => b.netPnlUsd - a.netPnlUsd || b.avgRMultiple - a.avgRMultiple);

  const bySymbol: Mt5WindowSymbolAuditRow[] = Array.from(symAgg.values())
    .map((s) => ({
      symbol: s.symbol,
      closedCount: s.closedCount,
      wins: s.wins,
      losses: s.losses,
      netPnlUsd: round2(s.netPnlUsd),
      avgRMultiple: s.closedCount > 0 ? round2(s.sumR / s.closedCount) : 0,
    }))
    .sort((a, b) => b.netPnlUsd - a.netPnlUsd);

  // Deterministic Session & Regime slices + Left-on-Table & Alpha vs Baseline
  const sessList: Mt5MarketSession[] = ['ASIA', 'LONDON', 'NY_OVERLAP', 'NY_LATE'];
  const bySession: Mt5WindowSliceAuditRow[] = sessList.map((sess) => {
    const rows = chrono.filter((t) => (t.entrySession ?? classifyMt5MarketSession(t.openedAt)) === sess);
    const w = rows.filter((t) => (t.realizedPnlUsd ?? 0) > 0.01).length;
    const l = rows.filter((t) => (t.realizedPnlUsd ?? 0) < -0.01).length;
    const pnl = rows.reduce((a, t) => a + (t.realizedPnlUsd ?? 0), 0);
    const rSum = rows.reduce((a, t) => a + (t.rMultiple ?? 0), 0);
    return {
      key: sess,
      labelTh: MT5_SESSION_LABEL_TH[sess],
      closedCount: rows.length,
      wins: w,
      losses: l,
      avgRMultiple: rows.length > 0 ? round2(rSum / rows.length) : 0,
      netPnlUsd: round2(pnl),
    };
  });

  const regList: Mt5MarketRegime[] = ['TREND_UP', 'TREND_DOWN', 'SIDEWAYS_CHOP', 'HIGH_VOL_STRESS'];
  const byRegime: Mt5WindowSliceAuditRow[] = regList.map((reg) => {
    const rows = chrono.filter((t) => (t.entryRegime ?? 'SIDEWAYS_CHOP') === reg);
    const w = rows.filter((t) => (t.realizedPnlUsd ?? 0) > 0.01).length;
    const l = rows.filter((t) => (t.realizedPnlUsd ?? 0) < -0.01).length;
    const pnl = rows.reduce((a, t) => a + (t.realizedPnlUsd ?? 0), 0);
    const rSum = rows.reduce((a, t) => a + (t.rMultiple ?? 0), 0);
    return {
      key: reg,
      labelTh: MT5_REGIME_LABEL_TH[reg],
      closedCount: rows.length,
      wins: w,
      losses: l,
      avgRMultiple: rows.length > 0 ? round2(rSum / rows.length) : 0,
      netPnlUsd: round2(pnl),
    };
  });

  const leftSamples = chrono.filter((t) => (t.leftOnTableR ?? 0) > 0);
  const avgLeftOnTableR =
    leftSamples.length > 0
      ? round2(leftSamples.reduce((a, t) => a + (t.leftOnTableR ?? 0), 0) / leftSamples.length)
      : 0;
  const slSweptCount = chrono.filter((t) => t.slSweptThenRan).length;
  const baselineRow = byExperiment.find((e) => e.experimentId === 'EXP_CONTROL_BASELINE');
  const alphaVsBaselineNote =
    baselineRow && baselineRow.closedCount > 0
      ? `กลุ่มควบคุม (Baseline) ปิด ${baselineRow.closedCount} ไม้ เฉลี่ย ${baselineRow.avgRMultiple}R vs พอร์ตรวม ${avgRMultiple}R (Alpha รวม ${round2(avgRMultiple - baselineRow.avgRMultiple)}R)`
      : 'กลุ่มควบคุม (Baseline) ยังไม่มีไม้ปิดจบในกรอบเวลานี้';

  return {
    horizon: params.horizon,
    windowDays,
    windowStartUtc: new Date(windowStartMs).toISOString(),
    windowEndUtc: new Date(nowMs).toISOString(),
    closedCount,
    wins,
    losses,
    breakevens,
    winRatePct,
    netPnlUsd: round2(netPnlUsd),
    grossProfitUsd: round2(grossProfitUsd),
    grossLossUsd: round2(grossLossUsd),
    profitFactor,
    avgRMultiple,
    expectancyUsd,
    maxConsecutiveLosses,
    avgHoldHours,
    fastSlCount,
    avgLeftOnTableR,
    slSweptCount,
    alphaVsBaselineNote,
    openCount: params.state.openTickets.length,
    openUnrealizedPnlUsd,
    equityUsd: round2(params.summary.equityUsd),
    byExperiment,
    bySymbol,
    bySession,
    byRegime,
  };
}

export function buildRollupScheduleStatus(
  store: Mt5AiResearchStore,
  state: Mt5PracticeLedgerState,
  nowMs = Date.now(),
): Mt5RollupScheduleStatus[] {
  const accountStartMs = getLedgerStartMs(state, nowMs);
  const lastMap = store.quota.lastRollupAtMs || {};
  const rollups = Array.isArray(store.rollups) ? store.rollups : [];
  const horizons: Array<Exclude<Mt5ReportHorizon, 'CYCLE_30M'>> = [
    'WEEKLY_7D',
    'MONTHLY_30D',
    'BIMONTHLY_60D',
  ];

  return horizons.map((horizon) => {
    const windowDays = MT5_ROLLUP_HORIZON_DAYS[horizon];
    const intervalMs = windowDays * 86_400_000;
    const lastMs = Number(lastMap[horizon] || 0);
    const anchorMs = lastMs > 0 ? lastMs : accountStartMs;
    const nextDueMs = anchorMs + intervalMs;
    return {
      horizon,
      labelTh: MT5_HORIZON_LABEL_TH[horizon],
      windowDays,
      lastRunUtc: lastMs > 0 ? new Date(lastMs).toISOString() : null,
      nextDueUtc: new Date(nextDueMs).toISOString(),
      isDueNow: nowMs >= nextDueMs,
      archivedCount: rollups.filter((r) => r.horizon === horizon).length,
    };
  });
}

/**
 * Checks whether any long-horizon periodic rollup (60D -> 30D -> 7D) is due right now.
 * Returns null if none is due yet (so regular 30m cycle runs normally).
 */
export function getDueRollupHorizon(
  store: Mt5AiResearchStore,
  state: Mt5PracticeLedgerState,
  nowMs = Date.now(),
): Exclude<Mt5ReportHorizon, 'CYCLE_30M'> | null {
  const schedules = buildRollupScheduleStatus(store, state, nowMs);
  // Check largest horizon first so 60D/30D audits take priority when due
  for (const h of ['BIMONTHLY_60D', 'MONTHLY_30D', 'WEEKLY_7D'] as const) {
    const match = schedules.find((s) => s.horizon === h);
    if (match?.isDueNow) return h;
  }
  return null;
}

export function buildDetailedRollupPrompt(params: {
  horizon: Mt5ReportHorizon;
  audit: Mt5WindowGroundTruthAudit;
  state: Mt5PracticeLedgerState;
  summary: Mt5PerformanceSummary;
  experimentsLeaderboard: Mt5ExperimentLeaderboardRow[];
  zeroKeyIntel: ZeroKeyIntelPack | null;
  macro: { vix: number | null; dxyChangePct: number | null; blackoutActive: boolean; blackoutReasonTh: string };
  priorReport: Mt5AiResearchReport | null;
  quantMetrics?: Mt5QuantMetricsSummary | null;
  cusumDriftAlerts?: Mt5CusumDriftAlert[];
}): string {
  const {
    horizon,
    audit,
    state,
    summary,
    experimentsLeaderboard,
    zeroKeyIntel,
    macro,
    priorReport,
    quantMetrics,
    cusumDriftAlerts,
  } = params;

  if (horizon === 'CYCLE_30M') {
    const basePrompt = buildGeminiResearchPrompt({
      state,
      summary,
      experimentsLeaderboard,
      zeroKeyIntel,
      macro,
      quantMetrics,
      cusumDriftAlerts,
    });
    const priorAnchor = priorReport
      ? `\nบริบทสรุปรอบก่อนหน้า (ใช้อ้างอิงความต่อเนื่องเท่านั้น ห้ามใช้แทนตัวเลขสด): [${priorReport.generatedUtc.slice(0, 16)}] ${priorReport.headlineTh} | ปรับจูนก่อนหน้า: ${priorReport.parameterTweaksTh.slice(0, 2).join('; ') || 'ไม่มี'}`
      : '';
    return `${basePrompt}${priorAnchor}\n\nเน้นฟิลด์ detailedAuditTh ให้เขียนอธิบายละเอียดเป็นข้อๆ โดยอ้างอิงตัวเลขจริงทุกตัวที่ให้ไว้เพื่อไม่ให้ค่าคลาดเคลื่อน`;
  }

  const windowStartMs = Date.parse(audit.windowStartUtc);
  const windowTickets = state.closedTickets
    .filter((t) => {
      const ts = Date.parse(t.closedAt || t.openedAt || '');
      return Number.isFinite(ts) && ts >= windowStartMs;
    })
    .slice(0, 35);

  const ticketLines = windowTickets
    .map(
      (t) =>
        `- [${(t.closedAt || '').slice(0, 16)}] ${t.status} ${t.side} ${t.symbol} | ${t.experimentNameTh || t.setupTypeTh} | PnL $${(t.realizedPnlUsd ?? 0).toFixed(2)} (${t.rMultiple ?? 0}R) | Hold ${t.holdHours ?? 0}h`,
    )
    .join('\n');

  const expAuditLines = audit.byExperiment
    .map(
      (e) =>
        `- ${e.shortNameTh}: ปิด ${e.closedCount} ไม้ (ชนะ ${e.wins}/แพ้ ${e.losses}, WR ${e.winRatePct}%, Avg ${e.avgRMultiple}R, Net $${e.netPnlUsd.toFixed(2)}, SLไว<2h=${e.fastSlCount})`,
    )
    .join('\n');

  const symAuditLines = audit.bySymbol
    .map(
      (s) =>
        `- ${s.symbol}: ปิด ${s.closedCount} ไม้ (ชนะ ${s.wins}/แพ้ ${s.losses}, Avg ${s.avgRMultiple}R, Net $${s.netPnlUsd.toFixed(2)})`,
    )
    .join('\n');

  const priorSection = priorReport
    ? `สมมติฐานจากรอบสรุปก่อนหน้า (ใช้เทียบความต่อเนื่องเท่านั้น ห้ามแก้ตัวเลข Ground-Truth):
- วันที่ ${priorReport.generatedUtc} (${priorReport.horizon}): ${priorReport.headlineTh}
- ข้อเสนอปรับจูนรอบก่อน: ${priorReport.parameterTweaksTh.join(' | ') || 'ไม่มี'}
- แกนเด่นรอบก่อน: ${priorReport.bestExperimentTh}`
    : 'สมมติฐานก่อนหน้า: ยังไม่มีฉบับก่อนหน้าในคลัง (ฉบับนี้คือฐานอ้างอิงชุดแรกของกรอบเวลานี้)';

  const macroSummary = [
    macro.vix != null ? `VIX=${macro.vix.toFixed(1)}` : null,
    macro.dxyChangePct != null ? `DXY=${macro.dxyChangePct >= 0 ? '+' : ''}${macro.dxyChangePct.toFixed(2)}%` : null,
    zeroKeyIntel?.fred.dfii10 ? `FRED_DFII10=${zeroKeyIntel.fred.dfii10.latestValue.toFixed(2)}%` : null,
    zeroKeyIntel?.paxgGold ? `PAXG_TakerBuy=${zeroKeyIntel.paxgGold.takerBuyPct.toFixed(1)}%` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return [
    `=== รายงานตรวจสอบเจาะลึกประจำงวด: ${MT5_HORIZON_LABEL_TH[horizon]} ===`,
    `ช่วงเวลา Ground-Truth (UTC): ${audit.windowStartUtc} ถึง ${audit.windowEndUtc} (${audit.windowDays} วัน)`,
    '',
    `[ตัวเลข Ground-Truth คำนวณตรงจากฐานข้อมูลดิบ — ห้ามแก้ไขหรือคลาดเคลื่อนแม้แต่จุดทศนิยมเดียว]`,
    `- Equity ปัจจุบัน: $${audit.equityUsd.toFixed(2)} | ไม้เปิดค้างอยู่ ${audit.openCount} ไม้ (Unrealized $${audit.openUnrealizedPnlUsd.toFixed(2)})`,
    `- ไม้ปิดจบในช่วง ${audit.windowDays} วัน: ${audit.closedCount} ไม้ (ชนะ ${audit.wins} / แพ้ ${audit.losses} / เสมอ ${audit.breakevens})`,
    `- Win Rate: ${audit.winRatePct}% | Net PnL ช่วงนี้: $${audit.netPnlUsd.toFixed(2)} (Gross Profit $${audit.grossProfitUsd.toFixed(2)} / Gross Loss $${audit.grossLossUsd.toFixed(2)})`,
    `- Profit Factor: ${audit.profitFactor ?? 'N/A'} | Avg R-Multiple: ${audit.avgRMultiple}R | Expectancy: $${audit.expectancyUsd.toFixed(2)}/ไม้`,
    `- แพ้ติดกันสูงสุด (Max Consecutive Losses): ${audit.maxConsecutiveLosses} ไม้ | ถือเฉลี่ย: ${audit.avgHoldHours} ชม. | โดน SL ไว (<2 ชม.): ${audit.fastSlCount} ไม้`,
    `- ตัวชี้วัดการรั่วไหลของจุดออก: กำไรทิ้งบนโต๊ะเฉลี่ย +${audit.avgLeftOnTableR ?? 0}R | โดนกวาด SL แล้ววิ่งถูกทาง ${audit.slSweptCount ?? 0} ไม้`,
    `- เทียบกลุ่มควบคุม: ${audit.alphaVsBaselineNote || 'รอข้อมูล'}`,
    `- ต้นทุนแฝงรวม (Swap/Slippage): Swap $${(summary.totalAccruedSwapUsd ?? 0).toFixed(2)} | Slippage -$${(summary.totalEstimatedSlippageUsd ?? 0).toFixed(2)}`,
    ...(quantMetrics
      ? [
          `- สถิติเชิงปริมาณ (Quant Validation): SQN=${quantMetrics.sqn ?? 'N/A'} (${quantMetrics.sqnGradeTh}) | DSR=${quantMetrics.deflatedSharpeProbPct != null ? `${quantMetrics.deflatedSharpeProbPct}%` : 'N/A'} (${quantMetrics.overfitNoteTh}) | Ulcer=${quantMetrics.ulcerIndex}% | MC Risk-of-20%DD=${quantMetrics.monteCarlo ? `${quantMetrics.monteCarlo.riskOf20PctDdPct}%` : 'N/A'}`,
        ]
      : []),
    ...(cusumDriftAlerts && cusumDriftAlerts.some((a) => a.status !== 'STABLE')
      ? [
          `- เตือน CUSUM Regime Drift: ${cusumDriftAlerts
            .filter((a) => a.status !== 'STABLE')
            .map((a) => `${a.experimentId}(${a.status}, score=${a.cusumScore})`)
            .join(' | ')}`,
        ]
      : []),
    `- บริบทมหภาคปัจจุบัน: ${macroSummary || 'ปกติ'}`,
    '',
    `[ตาราง Ground-Truth แยกรายการทดลอง 11 แกนในช่วง ${audit.windowDays} วัน]`,
    expAuditLines || '(ยังไม่มีไม้ปิดจบในกรอบเวลานี้)',
    '',
    `[ตาราง Ground-Truth แยกราย Session และ Regime]`,
    `Sessions: ${(audit.bySession || []).map((s) => `${s.key}:${s.closedCount}ไม้(${s.avgRMultiple}R)`).join(' | ') || 'ไม่มี'}`,
    `Regimes: ${(audit.byRegime || []).map((r) => `${r.key}:${r.closedCount}ไม้(${r.avgRMultiple}R)`).join(' | ') || 'ไม่มี'}`,
    '',
    `[ตาราง Ground-Truth แยกรายสินทรัพย์ MT5 ในช่วง ${audit.windowDays} วัน]`,
    symAuditLines || '(ยังไม่มีไม้ปิดจบในกรอบเวลานี้)',
    '',
    `[บันทึกไม้ปิดจบล่าสุดในงวดนี้ (${windowTickets.length} ไม้)]`,
    ticketLines || '(ยังไม่มีไม้ปิดจบในงวดนี้ — ให้อธิบายตรงๆ ว่าตัวอย่างยังไม่พอ และประเมินจากไม้ที่เปิดค้างอยู่ + โครงสร้างตลาดปัจจุบัน)',
    '',
    priorSection,
    '',
    `คำสั่งสำคัญสำหรับงวด ${MT5_HORIZON_LABEL_TH[horizon]}:`,
    `1. เขียนฟิลด์ detailedAuditTh อย่างละเอียด (4-7 ประเด็นชัดเจน) ระบุตัวเลข Ground-Truth ทุกตัวตรงเป๊ะเพื่อเก็บเป็นหลักฐานอ้างอิงระยะยาวไม่ให้ค่าคลาดเคลื่อน`,
    `2. วิเคราะห์เชิงลึกใน continuityVsPriorTh ว่าผลงวดนี้ดีขึ้นหรือแย่ลงกว่าสมมติฐานงวดก่อนเพราะอะไร และคำแนะนำรอบก่อนใช้ได้จริงหรือไม่`,
    `3. วิเคราะห์การเปลี่ยนสภาวะตลาดใน regimeShiftNotesTh (ความผันผวน, Real Yield, ทิศทางดอลลาร์, พฤติกรรมโดน SL ไว, Session/Regime ไหนเด่น)`,
    `4. ระบุ parameterTweaksTh และ tuningProposals แบบค่อยเป็นค่อยไป (เช่น ปิดกำไรเร็วเกินไปให้ขยับ targetRrDelta +0.25, โดนสะบัด SL แล้ววิ่งต่อให้ขยับ slAtrMultDelta +0.15) โดยห้ามปรับ EXP_CONTROL_BASELINE`,
  ].join('\n');
}

export function checkGeminiQuotaGate(
  store: Mt5AiResearchStore,
  trigger: 'AUTO_DAEMON' | 'MANUAL_UI',
  nowMs = Date.now(),
): { allowed: boolean; reasonCode?: string; reasonTh?: string; waitSeconds?: number } {
  const q = normalizeQuotaForToday(store.quota, nowMs);

  if (trigger === 'AUTO_DAEMON' && !store.autoReportEnabled) {
    return {
      allowed: false,
      reasonCode: 'AUTO_DISABLED',
      reasonTh: 'ปิดการสร้างรายงาน AI อัตโนมัติอยู่',
    };
  }

  if (q.cooldownUntilMs > nowMs) {
    const waitSeconds = Math.ceil((q.cooldownUntilMs - nowMs) / 1000);
    return {
      allowed: false,
      reasonCode: 'CIRCUIT_BREAKER_COOLDOWN',
      reasonTh: `ทุกโมเดลฟรีในสายสำรองติดโควต้า 429 ชั่วคราว — พักระบบอีก ${Math.ceil(waitSeconds / 60)} นาที`,
      waitSeconds,
    };
  }

  if (q.callsToday >= q.dailyCap) {
    return {
      allowed: false,
      reasonCode: 'DAILY_CAP_REACHED',
      reasonTh: `ใช้งานครบโควต้าปลอดภัยประจำวันแล้ว (${q.callsToday}/${q.dailyCap} รอบ) ระบบจะเริ่มใหม่พรุ่งนี้ 00:00 UTC อัตโนมัติ`,
    };
  }

  if (trigger === 'AUTO_DAEMON') {
    const intervalMs = Math.max(15, q.autoIntervalMinutes) * 60_000;
    const elapsed = nowMs - Math.max(q.lastAutoCallAtMs, q.lastCallAtMs);
    if (q.lastCallAtMs > 0 && elapsed < intervalMs) {
      const waitSeconds = Math.ceil((intervalMs - elapsed) / 1000);
      return {
        allowed: false,
        reasonCode: 'AUTO_INTERVAL_WAIT',
        reasonTh: `ยังไม่ถึงรอบสรุปอัตโนมัติถัดไป (รออีก ${Math.ceil(waitSeconds / 60)} นาที)`,
        waitSeconds,
      };
    }
  } else {
    const manualMs = Math.max(15, q.manualCooldownSec) * 1000;
    const elapsed = nowMs - q.lastCallAtMs;
    if (q.lastCallAtMs > 0 && elapsed < manualMs) {
      const waitSeconds = Math.ceil((manualMs - elapsed) / 1000);
      return {
        allowed: false,
        reasonCode: 'MANUAL_COOLDOWN',
        reasonTh: `กรุณารออีก ${waitSeconds} วินาทีก่อนกดสร้างรายงานรอบใหม่ (ป้องกันโควต้าฟรี 429)`,
        waitSeconds,
      };
    }
  }

  return { allowed: true };
}

function createDefaultInteractionsClient(apiKey: string): InteractionsClientLike {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  }) as unknown as InteractionsClientLike;
}

export async function discoverKeyFreeTierModels(
  client: InteractionsClientLike,
): Promise<string[]> {
  if (!client.models || typeof client.models.list !== 'function') {
    return [];
  }
  try {
    const pager = await Promise.race([
      client.models.list({ pageSize: 100 }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('models.list timeout')), 4000)),
    ]);
    const found: string[] = [];
    for await (const m of pager) {
      const clean = String(m?.name || '').trim().replace(/^models\//i, '');
      if (!isEligibleFreeTierModelName(clean)) continue;
      const actions = m?.supportedActions || m?.supportedGenerationMethods || [];
      if (Array.isArray(actions) && actions.length > 0) {
        const supportsTextGen = actions.some((a) => {
          const low = String(a).toLowerCase();
          return low.includes('generatecontent') || low.includes('createinteraction') || low.includes('interaction');
        });
        if (!supportsTextGen) continue;
      }
      found.push(clean);
    }
    return Array.from(new Set(found)).sort((a, b) => rankFreeTierModel(b) - rankFreeTierModel(a));
  } catch {
    return [];
  }
}

export async function probeFreeTierGeminiKey(params: {
  store: Mt5AiResearchStore;
  nowMs?: number;
  apiKeyOverride?: string | null;
  clientOverride?: InteractionsClientLike;
}): Promise<{
  ok: boolean;
  reasonCode?: string;
  messageTh: string;
  discoveredFreeModels: string[];
  readyModels: string[];
  nextStore: Mt5AiResearchStore;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const baseStore: Mt5AiResearchStore = {
    ...params.store,
    quota: normalizeQuotaForToday(params.store.quota, nowMs),
    reports: [...params.store.reports],
    rollups: Array.isArray(params.store.rollups) ? [...params.store.rollups] : [],
  };

  const apiKey = params.apiKeyOverride !== undefined ? params.apiKeyOverride : getGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      reasonCode: 'NO_API_KEY',
      messageTh:
        'ยังไม่ได้ใส่คีย์ฟรี GEMINI_API_KEY — กรุณาไปที่ Settings > Secrets แล้วเพิ่มชื่อ GEMINI_API_KEY จาก Google AI Studio จากนั้นกดสแกนอีกครั้ง',
      discoveredFreeModels: [],
      readyModels: [],
      nextStore: baseStore,
    };
  }

  const client = params.clientOverride ?? createDefaultInteractionsClient(apiKey);
  const discovered = await discoverKeyFreeTierModels(client);

  const nextQuota: Mt5AiQuotaState = {
    ...baseStore.quota,
    discoveredFreeModels: discovered,
    lastDiscoveryAtMs: nowMs,
    modelCooldowns: pruneExpiredModelCooldowns(baseStore.quota.modelCooldowns, nowMs),
  };
  const readyModels = buildOrderedFreeTierCandidates(nextQuota, nowMs);
  const nextStore: Mt5AiResearchStore = {
    ...baseStore,
    quota: nextQuota,
  };

  const messageTh =
    discovered.length > 0
      ? `สแกนคีย์สำเร็จ: พบโมเดลฟรี ${discovered.length} รุ่น (${discovered.slice(0, 5).join(', ')}) — ระบบจะยิงเรียงจากแรงสุด (${readyModels[0]}) ลงไปเสมอ และสลับชั่วคราวเฉพาะตอนติดพัก`
      : `เชื่อมต่อคีย์แล้ว — ระบบจะยิงเรียงจากแรงสุดในสายโมเดลฟรี ${readyModels.length} รุ่น (${readyModels.slice(0, 4).join(' → ')}...) อัตโนมัติ`;

  return {
    ok: true,
    messageTh,
    discoveredFreeModels: discovered,
    readyModels,
    nextStore,
  };
}

function extractBalancedJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return raw.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function parseReportJson(
  rawText: string,
): Omit<
  Mt5AiResearchReport,
  'id' | 'generatedUtc' | 'trigger' | 'horizon' | 'modelUsed' | 'transportUsed' | 'groundTruthAudit' | 'ledgerSnapshot'
> | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;
  const cleaned = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const obj = JSON.parse(candidate);
      return obj && typeof obj === 'object' && !Array.isArray(obj)
        ? (obj as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  const extracted = extractBalancedJsonObject(cleaned);
  const parsed = tryParse(cleaned) ?? (extracted ? tryParse(extracted) : null);
  if (!parsed) return null;

  const headlineTh = String(parsed.headlineTh || '').trim();
  const executiveSummaryTh = String(parsed.executiveSummaryTh || '').trim();
  if (!headlineTh || !executiveSummaryTh) return null;

  const toStringArr = (v: unknown, max = 6): string[] =>
    Array.isArray(v)
      ? v
          .map((x) => String(x || '').trim())
          .filter(Boolean)
          .slice(0, max)
      : [];

  const rawCalls = Array.isArray(parsed.topWatchlistCalls) ? parsed.topWatchlistCalls : [];
  const topWatchlistCalls: Mt5AiWatchlistCall[] = rawCalls
    .slice(0, 4)
    .map((item) => {
      const obj = (item || {}) as Record<string, unknown>;
      const rawAct = String(obj.action || 'WAIT').toUpperCase();
      const action: 'BUY' | 'SELL' | 'WAIT' =
        rawAct === 'BUY' || rawAct === 'SELL' ? rawAct : 'WAIT';
      return {
        symbol: String(obj.symbol || 'XAUUSD').toUpperCase().slice(0, 12),
        action,
        thesisTh: String(obj.thesisTh || '').trim().slice(0, 300),
      };
    })
    .filter((c) => c.thesisTh.length > 0);

  const detailedAuditTh = String(parsed.detailedAuditTh || '').trim().slice(0, 2600);
  const continuityVsPriorTh = String(parsed.continuityVsPriorTh || '').trim().slice(0, 900);
  const regimeShiftNotesTh = String(parsed.regimeShiftNotesTh || '').trim().slice(0, 900);

  const rawTuning = Array.isArray(parsed.tuningProposals) ? parsed.tuningProposals : [];
  const toOptNum = (v: unknown): number | undefined => {
    const n = Number(v);
    return Number.isFinite(n) && n !== 0 ? n : undefined;
  };
  const tuningProposals: Mt5AiTuningProposalRaw[] = rawTuning
    .slice(0, 4)
    .map((item) => {
      const obj = (item || {}) as Record<string, unknown>;
      return {
        experimentId: String(obj.experimentId || '').trim().toUpperCase().slice(0, 48),
        diagnosisCode: String(obj.diagnosisCode || 'HOLD_STEADY').trim().toUpperCase().slice(0, 32),
        rationaleTh: String(obj.rationaleTh || '').trim().slice(0, 320),
        slAtrMultDelta: toOptNum(obj.slAtrMultDelta),
        targetRrDelta: toOptNum(obj.targetRrDelta),
        riskPctScaleDelta: toOptNum(obj.riskPctScaleDelta),
        beTriggerRDelta: toOptNum(obj.beTriggerRDelta),
        trailTriggerRDelta: toOptNum(obj.trailTriggerRDelta),
        trailLockRDelta: toOptNum(obj.trailLockRDelta),
        timeStopHoursDelta: toOptNum(obj.timeStopHoursDelta),
      };
    })
    .filter((p) => p.experimentId.startsWith('EXP_') && p.rationaleTh.length > 0);

  return {
    headlineTh: headlineTh.slice(0, 200),
    executiveSummaryTh: executiveSummaryTh.slice(0, 1100),
    ...(detailedAuditTh ? { detailedAuditTh } : {}),
    ...(continuityVsPriorTh ? { continuityVsPriorTh } : {}),
    ...(regimeShiftNotesTh ? { regimeShiftNotesTh } : {}),
    bestExperimentTh: String(parsed.bestExperimentTh || 'กำลังสะสมผลทดลอง').trim().slice(0, 360),
    worstExperimentTh: String(parsed.worstExperimentTh || 'ยังไม่มีแกนที่แพ้ชัดเจน').trim().slice(0, 360),
    mistakesAndFixesTh: toStringArr(parsed.mistakesAndFixesTh, 5),
    parameterTweaksTh: toStringArr(parsed.parameterTweaksTh, 5),
    ...(tuningProposals.length > 0 ? { tuningProposals } : {}),
    topWatchlistCalls,
    dataHealthNoteTh: String(parsed.dataHealthNoteTh || 'ฟีดราคาสดทำงานปกติ').trim().slice(0, 280),
  };
}

async function invokeSingleFreeModel(
  client: InteractionsClientLike,
  model: string,
  prompt: string,
  isDeepRollup: boolean,
): Promise<{ text: string; transport: 'interactions' | 'generateContent' }> {
  const isGemma = model.toLowerCase().startsWith('gemma-');
  const isLegacyLite = model.toLowerCase().startsWith('gemini-2.5-');

  if (!isGemma && !isLegacyLite && client.interactions && typeof client.interactions.create === 'function') {
    const req: Record<string, unknown> = {
      model,
      input: prompt,
      system_instruction: RESEARCH_SYSTEM_INSTRUCTION,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: MT5_RESEARCH_REPORT_SCHEMA,
      },
    };
    if (INTERACTIONS_THINKING_SUPPORTED.has(model.toLowerCase())) {
      req.generation_config = model.toLowerCase().includes('flash-lite')
        ? { thinking_level: isDeepRollup ? 'low' : 'minimal' }
        : { thinking_level: isDeepRollup ? 'medium' : 'low' };
    }
    try {
      const interaction = await client.interactions.create(req);
      return {
        text: interaction?.output_text || '',
        transport: 'interactions',
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      const canFallbackTransport =
        (classified.status === 400 || classified.status === 404) &&
        client.models &&
        typeof client.models.generateContent === 'function';
      if (!canFallbackTransport) {
        throw err;
      }
    }
  }

  if (client.models && typeof client.models.generateContent === 'function') {
    if (isGemma) {
      const combinedPrompt = `${RESEARCH_SYSTEM_INSTRUCTION}\n\n${JSON_CONTRACT_REMINDER}\n\n${prompt}`;
      const res = await client.models.generateContent({
        model,
        contents: combinedPrompt,
        config: { temperature: 0.2 },
      });
      return {
        text: res?.text || '',
        transport: 'generateContent',
      };
    }

    const res = await client.models.generateContent({
      model,
      contents: `${prompt}\n\n${JSON_CONTRACT_REMINDER}`,
      config: {
        systemInstruction: RESEARCH_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });
    return {
      text: res?.text || '',
      transport: 'generateContent',
    };
  }

  if (client.interactions && typeof client.interactions.create === 'function') {
    const interaction = await client.interactions.create({
      model,
      input: `${prompt}\n\n${JSON_CONTRACT_REMINDER}`,
      system_instruction: RESEARCH_SYSTEM_INSTRUCTION,
      store: false,
    });
    return {
      text: interaction?.output_text || '',
      transport: 'interactions',
    };
  }

  throw new Error(`No compatible Gemini client transport available for ${model}`);
}

export interface RunMt5GeminiResearchResult {
  ok: boolean;
  skipped?: boolean;
  reasonCode?: string;
  errorTh?: string;
  report?: Mt5AiResearchReport;
  horizon?: Mt5ReportHorizon;
  attemptedModels?: string[];
  nextStore: Mt5AiResearchStore;
}

/**
 * Strongest-First Free-Tier Autonomous Research & Multi-Horizon Periodic Audit Engine:
 * - ALWAYS starts from the STRONGEST available free model (`gemini-helium` -> `gemini-4-hydrogen`
 *   -> `gemini-3.8-flash` -> ... -> `gemma-4`). Fallback is strictly temporary during per-model cooldown.
 * - Supports 4 horizons: `CYCLE_30M` (rolling 30-min updates) + permanent zero-drift periodic audits
 *   for `WEEKLY_7D` (7 days), `MONTHLY_30D` (30 days), and `BIMONTHLY_60D` (60 days).
 * - Embeds immutable deterministic `groundTruthAudit` numbers computed directly from raw tickets
 *   into every saved report so multi-month summaries never drift.
 */
export async function runMt5GeminiResearchReport(params: {
  store: Mt5AiResearchStore;
  trigger: 'AUTO_DAEMON' | 'MANUAL_UI';
  horizon?: Mt5ReportHorizon;
  state: Mt5PracticeLedgerState;
  summary: Mt5PerformanceSummary;
  experimentsLeaderboard: Mt5ExperimentLeaderboardRow[];
  zeroKeyIntel: ZeroKeyIntelPack | null;
  macro: { vix: number | null; dxyChangePct: number | null; blackoutActive: boolean; blackoutReasonTh: string };
  quantMetrics?: Mt5QuantMetricsSummary | null;
  cusumDriftAlerts?: Mt5CusumDriftAlert[];
  nowMs?: number;
  apiKeyOverride?: string | null;
  clientOverride?: InteractionsClientLike;
  retryDelayMs?: number;
}): Promise<RunMt5GeminiResearchResult> {
  const nowMs = params.nowMs ?? Date.now();
  const baseStore: Mt5AiResearchStore = {
    ...params.store,
    quota: normalizeQuotaForToday(params.store.quota, nowMs),
    reports: Array.isArray(params.store.reports) ? [...params.store.reports] : [],
    rollups: Array.isArray(params.store.rollups) ? [...params.store.rollups] : [],
  };

  const apiKey = params.apiKeyOverride !== undefined ? params.apiKeyOverride : getGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      skipped: params.trigger === 'AUTO_DAEMON',
      reasonCode: 'NO_API_KEY',
      errorTh:
        'ยังไม่ได้ใส่คีย์ฟรี GEMINI_API_KEY — กรุณาไปที่ Settings > Secrets แล้วเพิ่มชื่อ GEMINI_API_KEY จาก Google AI Studio (ฟรี) ระบบจะเริ่มวิเคราะห์และทำรายงานให้อัตโนมัติทันที',
      nextStore: baseStore,
    };
  }

  // Determine horizon: explicit caller request, or if AUTO_DAEMON automatically prioritize due 60D/30D/7D rollups!
  const dueAutoRollup =
    !params.horizon && params.trigger === 'AUTO_DAEMON'
      ? getDueRollupHorizon(baseStore, params.state, nowMs)
      : null;
  const horizon: Mt5ReportHorizon = params.horizon || dueAutoRollup || 'CYCLE_30M';
  const isDeepRollup = horizon !== 'CYCLE_30M';

  const gate = checkGeminiQuotaGate(baseStore, params.trigger, nowMs);
  if (!gate.allowed) {
    return {
      ok: false,
      skipped: true,
      reasonCode: gate.reasonCode,
      errorTh: gate.reasonTh,
      horizon,
      nextStore: baseStore,
    };
  }

  const client = params.clientOverride ?? createDefaultInteractionsClient(apiKey);

  // Refresh free-tier model auto-discovery every 30 min (zero generation quota cost)
  let discoveredFreeModels = baseStore.quota.discoveredFreeModels || [];
  let lastDiscoveryAtMs = baseStore.quota.lastDiscoveryAtMs || 0;
  if (nowMs - lastDiscoveryAtMs > 30 * 60_000) {
    const freshDiscovered = await discoverKeyFreeTierModels(client);
    if (freshDiscovered.length > 0) {
      discoveredFreeModels = freshDiscovered;
    }
    lastDiscoveryAtMs = nowMs;
  }

  const workingQuota: Mt5AiQuotaState = {
    ...baseStore.quota,
    discoveredFreeModels,
    lastDiscoveryAtMs,
    modelCooldowns: pruneExpiredModelCooldowns(baseStore.quota.modelCooldowns, nowMs),
    lastRollupAtMs: { ...(baseStore.quota.lastRollupAtMs || {}) },
  };

  // STRICT strongest-first order (never pinned to weaker fallback!)
  const candidates = buildOrderedFreeTierCandidates(workingQuota, nowMs);
  if (candidates.length === 0) {
    const nextStore: Mt5AiResearchStore = {
      ...baseStore,
      quota: {
        ...workingQuota,
        cooldownUntilMs: Math.max(workingQuota.cooldownUntilMs, nowMs + 15 * 60_000),
        lastErrorCode: 'ALL_FREE_MODELS_COOLDOWN',
        lastErrorTh:
          'โมเดลฟรีทั้งหมดในสายสำรองกำลังอยู่ในช่วงพักป้องกันโควต้า — ระบบจะกลับมาลองรุ่นแรงสุดอัตโนมัติเมื่อครบเวลาพัก',
      },
    };
    return {
      ok: false,
      skipped: true,
      reasonCode: 'ALL_FREE_MODELS_COOLDOWN',
      errorTh: nextStore.quota.lastErrorTh || undefined,
      horizon,
      attemptedModels: [],
      nextStore,
    };
  }

  // Deterministic Zero-Drift Ground-Truth Audit straight from raw ledger tickets
  const groundTruthAudit = computeWindowGroundTruthAudit({
    state: params.state,
    summary: params.summary,
    horizon,
    nowMs,
  });

  const priorReport = isDeepRollup
    ? baseStore.rollups.find((r) => r.horizon === horizon) || baseStore.rollups[0] || baseStore.reports[0] || null
    : baseStore.reports[0] || null;

  const prompt = buildDetailedRollupPrompt({
    horizon,
    audit: groundTruthAudit,
    state: params.state,
    summary: params.summary,
    experimentsLeaderboard: params.experimentsLeaderboard,
    zeroKeyIntel: params.zeroKeyIntel,
    macro: params.macro,
    priorReport,
    quantMetrics: params.quantMetrics,
    cusumDriftAlerts: params.cusumDriftAlerts,
  });

  const modelCooldowns: Record<string, Mt5ModelCooldownEntry> = {
    ...(workingQuota.modelCooldowns || {}),
  };
  const attemptedModels: string[] = [];
  let lastErrCode = 'GEMINI_CALL_FAILED';
  let lastErrMsg = 'เรียก Gemini API ไม่สำเร็จ';
  let rateLimitHits = 0;
  let invalidKeyHit = false;
  const retryDelayMs = params.retryDelayMs ?? (params.clientOverride ? 0 : 450);

  for (let i = 0; i < candidates.length; i += 1) {
    const model = candidates[i];
    if (i > 0 && retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
    attemptedModels.push(model);

    try {
      const { text, transport } = await invokeSingleFreeModel(client, model, prompt, isDeepRollup);
      const parsed = parseReportJson(text);
      if (!parsed) {
        lastErrCode = 'INVALID_JSON_OUTPUT';
        lastErrMsg = `โมเดล ${model} ส่งรูปแบบ JSON ไม่ครบ กำลังสลับรุ่นสำรองถัดไป`;
        continue;
      }

      const report: Mt5AiResearchReport = {
        id: `airep_${horizon.toLowerCase()}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        generatedUtc: new Date(nowMs).toISOString(),
        trigger: params.trigger,
        horizon,
        modelUsed: model,
        transportUsed: transport,
        ...parsed,
        groundTruthAudit,
        ledgerSnapshot: {
          equityUsd: params.summary.equityUsd,
          openCount: params.summary.openCount,
          closedCount: params.summary.totalClosed,
          winRatePct: params.summary.winRatePct,
          avgRMultiple: params.summary.avgRMultiple,
          netReturnPct: params.summary.netReturnPct,
        },
      };

      delete modelCooldowns[model];

      const nextLastRollupAtMs = { ...(workingQuota.lastRollupAtMs || {}) };
      if (isDeepRollup) {
        nextLastRollupAtMs[horizon] = nowMs;
      }

      const nextReports = isDeepRollup
        ? baseStore.reports
        : [report, ...baseStore.reports].slice(0, 40);
      const nextRollups = isDeepRollup
        ? [report, ...baseStore.rollups].slice(0, 60)
        : baseStore.rollups;

      const nextStore: Mt5AiResearchStore = {
        ...baseStore,
        quota: {
          ...workingQuota,
          callsToday: workingQuota.callsToday + 1,
          lastCallAtMs: nowMs,
          lastAutoCallAtMs: params.trigger === 'AUTO_DAEMON' ? nowMs : workingQuota.lastAutoCallAtMs,
          cooldownUntilMs: 0,
          lastModelUsed: model,
          modelCooldowns,
          lastRollupAtMs: nextLastRollupAtMs,
          lastErrorCode: null,
          lastErrorTh: null,
        },
        reports: nextReports,
        rollups: nextRollups,
      };

      return {
        ok: true,
        report,
        horizon,
        attemptedModels,
        nextStore,
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      lastErrCode = classified.code;
      lastErrMsg = classified.message;

      if (classified.code === 'API_KEY_INVALID') {
        invalidKeyHit = true;
        break;
      }

      const isRateLimited =
        classified.status === 429 ||
        classified.code === 'RATE_LIMITED' ||
        classified.code === 'RESOURCE_EXHAUSTED' ||
        /429|quota|exhausted|rate limit/i.test(classified.message);

      if (isRateLimited) {
        rateLimitHits += 1;
        // Temporary 30-min cooldown ONLY for this model; once expired, strongest model automatically resumes!
        modelCooldowns[model] = {
          untilMs: nowMs + 30 * 60_000,
          reasonCode: 'RATE_LIMITED',
          noteTh: 'ติดโควต้า 429 ชั่วคราว — พัก 30 นาทีแล้วดีดกลับมาใช้รุ่นนี้ต่ออัตโนมัติ',
        };
      } else if (
        classified.status === 404 ||
        classified.status === 403 ||
        classified.code === 'MODEL_NOT_FOUND' ||
        classified.code === 'PERMISSION_DENIED'
      ) {
        modelCooldowns[model] = {
          untilMs: nowMs + 6 * 60 * 60_000,
          reasonCode: classified.code,
          noteTh: 'คีย์นี้ยังไม่เปิดสิทธิ์รุ่นนี้ — ข้ามชั่วคราว 6 ชม.',
        };
      }

      if (!classified.retryNextModel) {
        break;
      }
    }
  }

  const allExhausted = !invalidKeyHit && rateLimitHits > 0;
  const nextStore: Mt5AiResearchStore = {
    ...baseStore,
    quota: {
      ...workingQuota,
      modelCooldowns,
      cooldownUntilMs: allExhausted ? nowMs + 15 * 60_000 : workingQuota.cooldownUntilMs,
      lastErrorCode: lastErrCode,
      lastErrorTh: invalidKeyHit
        ? 'API Key ไม่ถูกต้อง — กรุณาตรวจ GEMINI_API_KEY ใน Settings > Secrets'
        : allExhausted
        ? `ลองครบสายโมเดลฟรี ${attemptedModels.length} รุ่นแล้วติดโควต้า 429 ทั้งหมด — เปิดโหมดพัก 15 นาทีแล้วดีดกลับรุ่นแรงสุดอัตโนมัติ`
        : `ลองครบ ${attemptedModels.length} รุ่นแล้วยังไม่สำเร็จ: ${lastErrMsg}`,
    },
  };

  return {
    ok: false,
    reasonCode: lastErrCode,
    errorTh: nextStore.quota.lastErrorTh || lastErrMsg,
    horizon,
    attemptedModels,
    nextStore,
  };
}
