import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type {
  AiBrainSummary,
  AiNewsDigestSummary,
  AutonomousMlCycleRecord,
  ClassifiedNewsItem,
} from './omegaEngine.ts';
import {
  buildDeterministicRumorCheck,
  decodeHtmlEntities,
  type FactCheckCitation,
  type NewsVerificationStatus,
  type RumorFactCheckResult,
  type TrackedHeadlineLike,
} from './newsFactCheck.ts';

export interface GeminiFunctionCall {
  name?: string;
  args?: Record<string, unknown>;
}

export interface CopilotChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CopilotTradePlan {
  symbol: string;
  side: 'BUY' | 'SELL';
  entryPriceUsd: number;
  stopLossUsd: number;
  takeProfitUsd: number;
  suggestedQty: number;
  suggestedNotionalUsd: number;
  riskPctOfEquity: number;
  riskRewardRatio: number;
  rationaleTh: string;
  riskGatePassed: boolean;
  riskGateNoteTh: string;
}

export interface GeminiInteractionStepLike {
  type?: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  content?: Array<{
    type?: string;
    text?: string;
    annotations?: Array<{
      type?: string;
      url?: string;
      title?: string;
    }>;
  }>;
}

export interface GeminiInteractionResponseLike {
  output_text?: string;
  steps?: GeminiInteractionStepLike[];
}

export interface GeminiClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: unknown;
      config?: Record<string, unknown>;
    }) => Promise<{ text?: string; functionCalls?: GeminiFunctionCall[] }>;
    list?: (params?: Record<string, unknown>) => Promise<
      AsyncIterable<{
        name?: string;
        supportedActions?: string[];
        supportedGenerationMethods?: string[];
      }>
    >;
  };
  interactions?: {
    create: (params: Record<string, unknown>) => Promise<GeminiInteractionResponseLike>;
  };
}

export interface GeminiToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface OmegaCoBrainContext {
  cycle: AutonomousMlCycleRecord;
  btcPriceUsd: number | null;
  spyPriceUsd: number | null;
  goldPriceUsd: number | null;
  vix: number;
  fearGreed: number;
  pboPct: number;
  evoBestOosPct: number;
  evoSurvivorsCount: number;
  dixPct: number | null;
  gexUsdM: number | null;
  ofrFsi: number | null;
  gprIndex: number | null;
  topLingeringHeadlines: string[];
  paperEquityUsd?: number;
  paperPositionsCount?: number;
}

// Active non-deprecated free-tier-first text models (per @google/genai active catalog)
export const DEFAULT_ACTIVE_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

// Free-tier-safe default models for Interactions API (ai.interactions.create)
export const INTERACTIONS_ACTIVE_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

// Paid-tier active text models (available via model discovery or explicit user selection)
export const PAID_ACTIVE_MODELS = [
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
] as const;

const DEPRECATED_OR_NON_TEXT_PAT =
  /(1\.5|2\.0|^gemini-pro$|embedding|imagen|veo|tts|transcribe|live|audio|image|aqa|bisheng|robotics|computer-use|customtools|decision|lyria|genie)/i;

const TOKEN_ACCIDENT_PAT = /^(AQ\.|AIza)[A-Za-z0-9_-]{8,}/;

let cachedDiscovery: {
  keyTag: string;
  ts: number;
  models: string[];
} | null = null;

let lastWorkingModel: string | null = null;
let preferredUserModel: string | null = null;

export function resetGeminiDiscoveryCache(): void {
  cachedDiscovery = null;
  lastWorkingModel = null;
}

export function getGeminiApiKey(): string | null {
  const k = process.env.GEMINI_API_KEY?.trim() || process.env.API_KEY?.trim() || '';
  return k.length > 0 ? k : null;
}

export function getGeminiConfigWarningTh(): string | null {
  const rawModel = process.env.GEMINI_MODEL?.trim() || '';
  if (rawModel && TOKEN_ACCIDENT_PAT.test(rawModel)) {
    return 'ตรวจพบค่าโทเค็น/คีย์ถูกใส่ไว้ในตัวแปร GEMINI_MODEL แทน GEMINI_API_KEY — กรุณาย้ายคีย์ไปใส่ใน Settings > Secrets ชื่อ GEMINI_API_KEY แล้วเว้น GEMINI_MODEL เป็น auto';
  }
  if (!getGeminiApiKey()) {
    return 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Settings > Secrets — ระบบกำลังใช้สมอง Quant ภายในเครื่องอยู่';
  }
  return null;
}

export function getPreferredEnvModel(): string | null {
  const raw = process.env.GEMINI_MODEL?.trim() || '';
  if (!raw || raw.toLowerCase() === 'auto') return null;
  if (TOKEN_ACCIDENT_PAT.test(raw) || DEPRECATED_OR_NON_TEXT_PAT.test(raw)) return null;
  return raw.replace(/^models\//i, '');
}

export function getPreferredUserModel(): string | null {
  return preferredUserModel;
}

export function setPreferredUserModel(rawModel: string | null | undefined): {
  ok: boolean;
  preferredModel: string | null;
  error?: string;
} {
  const clean = normalizeModelName(rawModel || '');
  if (!clean || clean.toLowerCase() === 'auto') {
    preferredUserModel = null;
    return { ok: true, preferredModel: null };
  }
  if (TOKEN_ACCIDENT_PAT.test(clean)) {
    return { ok: false, preferredModel: preferredUserModel, error: 'ค่าที่ส่งมาเป็นรูปแบบ API Key ไม่ใช่ชื่อโมเดล Gemini' };
  }
  if (DEPRECATED_OR_NON_TEXT_PAT.test(clean)) {
    return { ok: false, preferredModel: preferredUserModel, error: `โมเดล ${clean} เป็นรุ่นปลดระวางหรือไม่ใช่โมเดลข้อความ` };
  }
  if (!/^[a-zA-Z0-9._-]{4,64}$/.test(clean) || !clean.toLowerCase().startsWith('gemini-')) {
    return { ok: false, preferredModel: preferredUserModel, error: 'ชื่อโมเดลต้องขึ้นต้นด้วย gemini- (เช่น gemini-4-hydrogen หรือ auto)' };
  }
  preferredUserModel = clean;
  return { ok: true, preferredModel: clean };
}

export function createGeminiClient(apiKey: string): GeminiClientLike {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  }) as unknown as GeminiClientLike;
}

function normalizeModelName(raw: string): string {
  return String(raw || '').trim().replace(/^models\//i, '');
}

function rankDiscoveredModel(name: string): number {
  const n = name.toLowerCase();
  if (n === 'gemini-4-hydrogen') return 100;
  if (n === 'gemini-3.5-flash-lite') return 95;
  if (n.startsWith('gemini-4-') && !n.includes('carbon') && !n.includes('argon')) return 90;
  if (n.startsWith('gemini-4-')) return 85;
  if (n.startsWith('gemini-3.5-')) return 80;
  if (n.startsWith('gemini-3-') && n.includes('flash')) return 75;
  if (n.startsWith('gemini-3-')) return 70;
  if (n.startsWith('gemini-2.5-') && n.includes('flash')) return 65;
  if (n.startsWith('gemini-2.5-')) return 60;
  if (n.startsWith('gemini-')) return 40;
  return 0;
}

export function classifyGeminiError(err: unknown): {
  status: number;
  code: string;
  message: string;
  retryNextModel: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err || 'Unknown Gemini error');
  const lower = msg.toLowerCase();
  const statusHint =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 0;

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || statusHint === 401) {
    return {
      status: 400,
      code: 'API_KEY_INVALID',
      message: 'API Key ไม่ถูกต้อง กรุณาตรวจสอบ GEMINI_API_KEY ใน Settings > Secrets',
      retryNextModel: false,
    };
  }
  if (statusHint === 400 || lower.includes('invalid_argument') || (lower.includes('thinking') && lower.includes('not supported'))) {
    return {
      status: 400,
      code: 'INVALID_ARGUMENT',
      message: msg,
      retryNextModel: true,
    };
  }
  if (
    statusHint === 404 ||
    lower.includes('not_found') ||
    lower.includes('is not found') ||
    lower.includes('not supported') ||
    lower.includes('deprecated')
  ) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: msg,
      retryNextModel: true,
    };
  }
  if (statusHint === 403 || lower.includes('permission_denied')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message: 'สิทธิ์ของ API Key ไม่สามารถเรียกโมเดลนี้ได้ กรุณาตรวจสอบคีย์ใน Settings > Secrets',
      retryNextModel: true,
    };
  }
  if (statusHint === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: 'โควตา API เต็มหรือโมเดลต้องใช้คีย์แบบ Paid tier — กำลังลองสลับโมเดลสำรองให้',
      retryNextModel: true,
    };
  }
  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: msg,
    retryNextModel: true,
  };
}

export async function resolveGeminiModels(
  ai: GeminiClientLike,
  preferredEnvModel = getPreferredEnvModel()
): Promise<string[]> {
  const candidates: string[] = [];
  const pushUnique = (name: string | null | undefined) => {
    const clean = normalizeModelName(name || '');
    if (!clean || !clean.toLowerCase().startsWith('gemini-')) return;
    if (TOKEN_ACCIDENT_PAT.test(clean) || DEPRECATED_OR_NON_TEXT_PAT.test(clean)) return;
    if (!candidates.includes(clean)) candidates.push(clean);
  };

  if (preferredUserModel) pushUnique(preferredUserModel);
  if (preferredEnvModel) pushUnique(preferredEnvModel);
  if (lastWorkingModel) pushUnique(lastWorkingModel);

  const keyTag = (getGeminiApiKey() || 'injected').slice(-6);
  const now = Date.now();
  let discovered: string[] = [];

  if (cachedDiscovery && cachedDiscovery.keyTag === keyTag && now - cachedDiscovery.ts < 600_000) {
    discovered = cachedDiscovery.models;
  } else if (typeof ai.models.list === 'function') {
    try {
      const pager = await Promise.race([
        ai.models.list({ pageSize: 50 }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('list models timeout')), 3500)),
      ]);
      const found: string[] = [];
      for await (const m of pager) {
        const clean = normalizeModelName(m?.name || '');
        if (!clean || !clean.toLowerCase().startsWith('gemini-')) continue;
        if (DEPRECATED_OR_NON_TEXT_PAT.test(clean)) continue;
        const actions = m?.supportedActions || m?.supportedGenerationMethods || [];
        if (Array.isArray(actions) && actions.length > 0) {
          const supportsGen = actions.some((a) => String(a).toLowerCase().includes('generatecontent'));
          if (!supportsGen) continue;
        }
        found.push(clean);
      }
      discovered = Array.from(new Set(found)).sort(
        (a, b) => rankDiscoveredModel(b) - rankDiscoveredModel(a)
      );
      cachedDiscovery = { keyTag, ts: now, models: discovered };
    } catch {
      // Safe fallback to curated active non-deprecated candidates when list() is unavailable
    }
  }

  for (const m of discovered) pushUnique(m);
  for (const m of DEFAULT_ACTIVE_MODELS) pushUnique(m);
  return candidates;
}

export async function generateWithFlexibleGemini(
  params: {
    prompt: string;
    systemInstruction?: string;
    responseMimeType?: string;
    responseSchema?: unknown;
    preferredModel?: string | null;
    tools?: GeminiToolSpec[];
    onToolCall?: (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown;
    timeoutMs?: number;
  },
  clientOverride?: GeminiClientLike
): Promise<{ text: string; model: string; toolsUsed?: string[] }> {
  let ai = clientOverride;
  if (!ai) {
    const key = getGeminiApiKey();
    if (!key) {
      throw Object.assign(new Error('GEMINI_API_KEY is not configured'), { status: 400, code: 'NO_API_KEY' });
    }
    ai = createGeminiClient(key);
  }

  const baseCandidates = await resolveGeminiModels(ai);
  const cleanOverride = normalizeModelName(params.preferredModel || '');
  const candidates =
    cleanOverride && cleanOverride.toLowerCase().startsWith('gemini-') && !DEPRECATED_OR_NON_TEXT_PAT.test(cleanOverride)
      ? [cleanOverride, ...baseCandidates.filter((m) => m !== cleanOverride)]
      : baseCandidates;

  const timeoutMs = params.timeoutMs ?? 15_000;
  let lastClassified: ReturnType<typeof classifyGeminiError> | null = null;

  for (const model of candidates) {
    const buildConfig = (withThinking: boolean, withTools: boolean): Record<string, unknown> => {
      const cfg: Record<string, unknown> = {};
      if (params.systemInstruction) cfg.systemInstruction = params.systemInstruction;
      if (params.responseMimeType) cfg.responseMimeType = params.responseMimeType;
      if (params.responseSchema) cfg.responseSchema = params.responseSchema;
      if (withTools && params.tools && params.tools.length > 0 && params.onToolCall) {
        cfg.tools = [{ functionDeclarations: params.tools }];
      }
      if (withThinking && /^gemini-(3|4)/i.test(model) && !/lite/i.test(model)) {
        cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      return cfg;
    };

    const runWithModel = async (withThinking: boolean, withTools: boolean) => {
      const toolsUsed: string[] = [];
      let contents: unknown = params.prompt;
      const cfg = buildConfig(withThinking, withTools);

      for (let hop = 0; hop < 4; hop++) {
        const response = await Promise.race([
          ai!.models.generateContent({
            model,
            contents,
            config: cfg,
          }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Gemini request timeout')), timeoutMs)),
        ]);

        const fCalls = Array.isArray(response.functionCalls) ? response.functionCalls : [];
        if (fCalls.length > 0 && withTools && params.onToolCall) {
          const modelParts: Array<Record<string, unknown>> = [];
          const responseParts: Array<Record<string, unknown>> = [];
          for (const fc of fCalls) {
            const fname = String(fc.name || '').trim();
            if (!fname) continue;
            toolsUsed.push(fname);
            const fargs = fc.args && typeof fc.args === 'object' ? fc.args : {};
            const toolResult = await params.onToolCall(fname, fargs);
            modelParts.push({ functionCall: { name: fname, args: fargs } });
            responseParts.push({
              functionResponse: {
                name: fname,
                response: { result: toolResult },
              },
            });
          }
          const prevTurns = Array.isArray(contents)
            ? (contents as Array<Record<string, unknown>>)
            : [{ role: 'user', parts: [{ text: params.prompt }] }];
          contents = [
            ...prevTurns,
            { role: 'model', parts: modelParts },
            { role: 'user', parts: responseParts },
          ];
          continue;
        }

        const text = (response.text || '').trim();
        if (!text) throw new Error(`Model ${model} returned empty output`);
        return { text, toolsUsed };
      }
      throw new Error(`Model ${model} exceeded maximum tool-calling hops`);
    };

    try {
      const result = await runWithModel(true, Boolean(params.tools?.length && params.onToolCall));
      lastWorkingModel = model;
      return { text: result.text, model, toolsUsed: result.toolsUsed };
    } catch (err) {
      const classified = classifyGeminiError(err);
      // If thinkingConfig or tools aren't accepted by a specific discovered model, retry once cleanly without thinkingConfig (and without tools if needed)
      if (classified.code === 'INVALID_ARGUMENT' && /thinking|tool|function/i.test(classified.message)) {
        try {
          const disableTools = /tool|function/i.test(classified.message);
          const retryRes = await runWithModel(
            false,
            disableTools ? false : Boolean(params.tools?.length && params.onToolCall)
          );
          lastWorkingModel = model;
          return { text: retryRes.text, model, toolsUsed: retryRes.toolsUsed };
        } catch (retryErr) {
          lastClassified = classifyGeminiError(retryErr);
          if (!lastClassified.retryNextModel) {
            throw Object.assign(new Error(lastClassified.message), lastClassified);
          }
          continue;
        }
      }

      lastClassified = classified;
      if (!classified.retryNextModel) {
        throw Object.assign(new Error(classified.message), classified);
      }
    }
  }

  const finalErr = lastClassified || {
    status: 502,
    code: 'NO_WORKING_MODEL',
    message: 'ไม่พบโมเดล Gemini ที่ตอบกลับได้ในขณะนี้',
  };
  throw Object.assign(new Error(finalErr.message), finalErr);
}

// ==================== QUOTA BUDGETER & MULTI-LLM FAILOVER ====================
const GEMINI_MAX_RPM = 10;
const GEMINI_MAX_RPD = 200;

export class QuotaBudgeter {
  private readonly maxRpm: number;
  private readonly maxRpd: number;
  private minuteTimestamps: number[] = [];
  private dayKey = new Date().toISOString().slice(0, 10);
  private dayCount = 0;

  constructor(maxRpm = GEMINI_MAX_RPM, maxRpd = GEMINI_MAX_RPD) {
    this.maxRpm = maxRpm;
    this.maxRpd = maxRpd;
  }

  private roll(nowMs: number) {
    const today = new Date(nowMs).toISOString().slice(0, 10);
    if (today !== this.dayKey) {
      this.dayKey = today;
      this.dayCount = 0;
    }
    this.minuteTimestamps = this.minuteTimestamps.filter((ts) => nowMs - ts < 60_000);
  }

  canConsume(nowMs = Date.now()): boolean {
    this.roll(nowMs);
    return this.minuteTimestamps.length < this.maxRpm && this.dayCount < this.maxRpd;
  }

  consume(nowMs = Date.now()): boolean {
    if (!this.canConsume(nowMs)) return false;
    this.minuteTimestamps.push(nowMs);
    this.dayCount += 1;
    return true;
  }

  getStats(nowMs = Date.now()) {
    this.roll(nowMs);
    return {
      rpmUsed: this.minuteTimestamps.length,
      rpmLimit: this.maxRpm,
      rpdUsed: this.dayCount,
      rpdLimit: this.maxRpd,
      dayKey: this.dayKey,
      available: this.minuteTimestamps.length < this.maxRpm && this.dayCount < this.maxRpd,
    };
  }
}

export const geminiQuotaBudgeter = new QuotaBudgeter();

async function callOpenAiCompatibleJson(params: {
  url: string;
  apiKey: string;
  model: string;
  systemInstruction: string;
  prompt: string;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 8000);
  try {
    const resp = await fetch(params.url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
        ...(params.extraHeaders || {}),
      },
      body: JSON.stringify({
        model: params.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.prompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json?.choices?.[0]?.message?.content?.trim() || '';
    if (!text) throw new Error('Empty response from fallback provider');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function tryGroqOpenRouterFallback(
  prompt: string,
  systemInstruction: string,
  fallbackVerdict: string,
  nowIso: string
): Promise<AiBrainSummary | null> {
  const providers: Array<{
    provider: 'groq' | 'openrouter';
    key: string;
    url: string;
    model: string;
    extraHeaders?: Record<string, string>;
  }> = [];

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    providers.push({
      provider: 'groq',
      key: groqKey,
      url: 'https://api.groq.com/openai/v1/chat/completions',
      model: 'llama-3.3-70b-versatile',
    });
  }
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    providers.push({
      provider: 'openrouter',
      key: openRouterKey,
      url: 'https://openrouter.ai/api/v1/chat/completions',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      extraHeaders: { 'X-Title': 'ALINA Market Lab' },
    });
  }

  for (const p of providers) {
    try {
      const raw = await callOpenAiCompatibleJson({
        url: p.url,
        apiKey: p.key,
        model: p.model,
        systemInstruction: `${systemInstruction} Return JSON with keys: verdictTh, tacticalBiasTh, riskWarningTh, bullNoteTh, bearNoteTh.`,
        prompt,
        extraHeaders: p.extraHeaders,
      });
      const cleanJson = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleanJson) as Partial<{
        verdictTh: string;
        tacticalBiasTh: string;
        riskWarningTh: string;
        bullNoteTh: string;
        bearNoteTh: string;
      }>;
      return {
        provider: p.provider,
        model: p.model,
        status: 'ACTIVE',
        verdictTh: String(parsed.verdictTh || fallbackVerdict).slice(0, 420),
        tacticalBiasTh: String(parsed.tacticalBiasTh || '').slice(0, 320),
        riskWarningTh: String(parsed.riskWarningTh || '').slice(0, 320),
        bullNoteTh: String(parsed.bullNoteTh || '').slice(0, 260),
        bearNoteTh: String(parsed.bearNoteTh || '').slice(0, 260),
        updatedUtc: nowIso,
      };
    } catch {
      // Try next failover provider
    }
  }
  return null;
}

export async function synthesizeOmegaCoBrainWithGemini(
  ctx: OmegaCoBrainContext,
  clientOverride?: GeminiClientLike
): Promise<AiBrainSummary> {
  const nowIso = new Date().toISOString();
  const systemInstruction =
    'ตอบเป็น JSON ตาม Schema เท่านั้น ห้ามใส่ markdown ครอบ ใช้ภาษาไทยระดับผู้จัดการกองทุนที่เข้าใจง่ายและไม่อวยสินทรัพย์ บทบาทของคุณคือคัดกรองข่าว/ความเสี่ยง (News & Risk Triage) และสรุปหลังเทรด (Post-Trade Attribution) เท่านั้น ห้ามออกคำสั่งซื้อขายอัตโนมัติแทน Engine A หรือ Risk Gate';
  const prompt = [
    'คุณคือ ALINA Primary Co-Brain (บทบาท: Advisory News/Risk Triage & Post-Trade Analyst เท่านั้น — ห้ามสั่งออกออเดอร์เอง)',
    'วิเคราะห์ภาพตลาดและคลังสถาบันล่าสุดต่อไปนี้ แล้วสรุปเป็นภาษาไทยที่คมชัด ตรงไปตรงมา:',
    `- คำสั่งผู้บัญชาการ: Risk=${ctx.cycle.directiveSnapshot.riskMode}, Focus=${ctx.cycle.directiveSnapshot.focus}, MaxDD=-${ctx.cycle.directiveSnapshot.maxDrawdownCapPct}%, KillSwitch=${ctx.cycle.directiveSnapshot.killSwitchActive}`,
    `- สถานะตลาด: BTC=$${ctx.btcPriceUsd ?? 'N/A'}, SPY=$${ctx.spyPriceUsd ?? 'N/A'}, GOLD=$${ctx.goldPriceUsd ?? 'N/A'}, VIX=${ctx.vix}, Fear&Greed=${ctx.fearGreed}/100`,
    `- Quant Engine: Regime="${ctx.cycle.regimeLabelTh}", Stance="${ctx.cycle.recommendedStanceTh}", MetaConfidence=${ctx.cycle.metaLabelConfidencePct}%, CPCV PBO=${ctx.pboPct}%, ConceptDrift=${ctx.cycle.conceptDriftStatus}`,
    `- Evolution Factory: Survivors=${ctx.evoSurvivorsCount}, Best OOS=${ctx.evoBestOosPct}%`,
    `- Institutional AlphaVault: SmartMoney=${ctx.cycle.smartMoneyScore}/100, DIX=${ctx.dixPct ?? 'N/A'}%, GEX=$${ctx.gexUsdM ?? 'N/A'}M, OFR-FSI=${ctx.ofrFsi ?? 'N/A'}, GPR=${ctx.gprIndex ?? 'N/A'}`,
    `- News Overhang Score: ${ctx.cycle.overhangPressureScore}/100 (${ctx.topLingeringHeadlines.slice(0, 3).join(' | ') || 'ไม่มีข่าวค้างแรง'})`,
    `- Paper Portfolio: Equity=$${ctx.paperEquityUsd ?? 100000}, OpenPositions=${ctx.paperPositionsCount ?? 0}`,
    'ห้ามแนะนำให้ฝ่าฝืน Kill-Switch หรือ MaxDD Cap เด็ดขาด และห้ามออกคำสั่งซื้อขายอัตโนมัติ (หน้าที่สั่งเทรดเป็นของ Engine A + Deterministic Risk Gate เท่านั้น)',
  ].join('\n');

  const hasGemini = Boolean(clientOverride || getGeminiApiKey());
  const quotaAllowed = clientOverride ? true : geminiQuotaBudgeter.canConsume();

  if (!hasGemini || !quotaAllowed) {
    const failover = await tryGroqOpenRouterFallback(prompt, systemInstruction, ctx.cycle.executiveVerdictTh, nowIso);
    if (failover) return failover;
    return {
      provider: 'local_quant',
      model: 'local-quant-deterministic',
      status: hasGemini ? 'FALLBACK_ERROR' : 'STANDBY_NO_KEY',
      verdictTh: hasGemini
        ? 'โควตา Gemini ครบเพดานรอบนี้ — สมอง Quant ในเครื่องรับช่วงต่อเพื่อไม่ให้เสียโควตา'
        : 'กำลังทำงานด้วยสมอง Quant เชิงคณิตศาสตร์ในเครื่อง (พร้อมยกระดับเป็น Gemini/Groq/OpenRouter ทันทีเมื่อใส่ Key)',
      updatedUtc: nowIso,
    };
  }

  try {
    if (!clientOverride) geminiQuotaBudgeter.consume();
    const res = await generateWithFlexibleGemini(
      {
        prompt,
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verdictTh: { type: Type.STRING, description: 'สรุปคำตัดสินหลักสั้นกระชับ 1-2 ประโยค' },
            tacticalBiasTh: { type: Type.STRING, description: 'กลยุทธ์เชิงปฏิบัติและสินทรัพย์เด่น 1 ประโยค' },
            riskWarningTh: { type: Type.STRING, description: 'ความเสี่ยงหางอ้วนหรือจุดระวังสำคัญ 1 ประโยค' },
            bullNoteTh: { type: Type.STRING, description: 'มุมมองฝั่งโอกาส 1 ประโยค' },
            bearNoteTh: { type: Type.STRING, description: 'มุมมองฝั่งความเสี่ยง 1 ประโยค' },
          },
          required: ['verdictTh', 'tacticalBiasTh', 'riskWarningTh', 'bullNoteTh', 'bearNoteTh'],
        },
        timeoutMs: 9000,
      },
      clientOverride
    );

    const parsed = JSON.parse(res.text) as Partial<{
      verdictTh: string;
      tacticalBiasTh: string;
      riskWarningTh: string;
      bullNoteTh: string;
      bearNoteTh: string;
    }>;

    return {
      provider: 'gemini',
      model: res.model,
      status: 'ACTIVE',
      verdictTh: String(parsed.verdictTh || ctx.cycle.executiveVerdictTh).slice(0, 420),
      tacticalBiasTh: String(parsed.tacticalBiasTh || '').slice(0, 320),
      riskWarningTh: String(parsed.riskWarningTh || '').slice(0, 320),
      bullNoteTh: String(parsed.bullNoteTh || '').slice(0, 260),
      bearNoteTh: String(parsed.bearNoteTh || '').slice(0, 260),
      updatedUtc: nowIso,
    };
  } catch (err) {
    const failover = await tryGroqOpenRouterFallback(prompt, systemInstruction, ctx.cycle.executiveVerdictTh, nowIso);
    if (failover) return failover;
    const msg = err instanceof Error ? err.message : String(err);
    return {
      provider: 'local_quant',
      model: lastWorkingModel || 'local-quant-fallback',
      status: 'FALLBACK_ERROR',
      verdictTh: 'Gemini Co-Brain ขัดข้องชั่วคราว — เครื่องยนต์ Quant ในเครื่องรับช่วงต่อให้อัตโนมัติ',
      lastError: msg.slice(0, 240),
      updatedUtc: nowIso,
    };
  }
}

export function getGeminiBrainState() {
  const hasKey = Boolean(getGeminiApiKey());
  const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasOpenRouterKey = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const envModel = getPreferredEnvModel();
  const discovered = cachedDiscovery?.models || [];
  const candidates = Array.from(
    new Set([
      ...(preferredUserModel ? [preferredUserModel] : []),
      ...(envModel ? [envModel] : []),
      ...(lastWorkingModel ? [lastWorkingModel] : []),
      ...discovered,
      ...DEFAULT_ACTIVE_MODELS,
    ])
  );
  return {
    configured: hasKey || hasGroqKey || hasOpenRouterKey,
    hasKey,
    hasGroqKey,
    hasOpenRouterKey,
    quota: geminiQuotaBudgeter.getStats(),
    activeModel: lastWorkingModel,
    lastWorkingModel,
    preferredUserModel,
    preferredEnvModel: envModel,
    envModel,
    configWarningTh: getGeminiConfigWarningTh(),
    discoveredModels: discovered,
    candidates,
    mode: hasKey ? ('gemini_primary' as const) : hasGroqKey ? ('groq_failover' as const) : hasOpenRouterKey ? ('openrouter_failover' as const) : ('local_quant' as const),
  };
}

// ==================== INTERACTIONS API: NEWS CURATION & RUMOR FACT-CHECKING ====================

function extractInteractionTextAndCitations(interaction: GeminiInteractionResponseLike): {
  text: string;
  citations: FactCheckCitation[];
} {
  let text = typeof interaction.output_text === 'string' ? interaction.output_text.trim() : '';
  const citations: FactCheckCitation[] = [];
  const seenUrls = new Set<string>();

  for (const step of interaction.steps ?? []) {
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (block?.type === 'text') {
        if (!text && typeof block.text === 'string') {
          text += block.text;
        }
        for (const ann of block.annotations ?? []) {
          if (ann?.type === 'url_citation' && typeof ann.url === 'string' && /^https?:\/\//i.test(ann.url)) {
            if (seenUrls.has(ann.url)) continue;
            seenUrls.add(ann.url);
            let sourceHost = 'Web Source';
            try {
              sourceHost = new URL(ann.url).hostname.replace(/^www\./, '');
            } catch {
              // ignore malformed hostname
            }
            citations.push({
              title: decodeHtmlEntities(ann.title || sourceHost).slice(0, 140),
              source: sourceHost,
              url: ann.url,
            });
          }
        }
      }
    }
  }

  return { text: text.trim(), citations: citations.slice(0, 6) };
}

function parseJsonObjectSafe<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeVerificationStatus(raw: unknown): NewsVerificationStatus {
  const s = String(raw || '').toUpperCase().trim();
  if (s === 'OFFICIAL_VERIFIED') return 'OFFICIAL_VERIFIED';
  if (s === 'DEBUNKED_DENIED') return 'DEBUNKED_DENIED';
  if (s === 'UNVERIFIED_RUMOR') return 'UNVERIFIED_RUMOR';
  return 'DEVELOPING_REPORT';
}

function verificationLabelFor(status: NewsVerificationStatus): string {
  switch (status) {
    case 'OFFICIAL_VERIFIED':
      return 'ยืนยันทางการ';
    case 'DEBUNKED_DENIED':
      return 'ข่าวลือ / ถูกปฏิเสธแล้ว';
    case 'UNVERIFIED_RUMOR':
      return 'ข่าวลือ / ยังไม่ยืนยัน';
    default:
      return 'รายงานตลาด';
  }
}

/**
 * Fact-checks a market rumor or headline claim using Gemini Interactions API
 * with live Google Search grounding when GEMINI_API_KEY is configured, and
 * falls back cleanly to our deterministic rule/headline engine otherwise.
 */
export async function factCheckRumorWithGemini(
  params: {
    claim: string;
    trackedHeadlines?: TrackedHeadlineLike[];
    timeoutMs?: number;
  },
  clientOverride?: GeminiClientLike
): Promise<RumorFactCheckResult> {
  const claim = decodeHtmlEntities(params.claim).trim().slice(0, 420);
  const tracked = params.trackedHeadlines ?? [];
  const fallbackBase = buildDeterministicRumorCheck(claim, tracked);

  let ai = clientOverride;
  if (!ai) {
    const key = getGeminiApiKey();
    if (!key) {
      return {
        ...fallbackBase,
        noteTh:
          getGeminiConfigWarningTh() ||
          'กำลังตรวจด้วยฐานข้อมูลข่าวสดและกฎแยกข่าวลือภายในเครื่อง (ตั้งค่า GEMINI_API_KEY ใน Settings > Secrets เพื่อเปิด Google Search Grounding อัตโนมัติ)',
      };
    }
    if (!geminiQuotaBudgeter.canConsume()) {
      return {
        ...fallbackBase,
        noteTh: 'โควตา AI รอบนี้ถึงเพดาน — ใช้ระบบตรวจข่าวลือภายในเครื่องแทนชั่วคราว',
      };
    }
    ai = createGeminiClient(key);
  }

  if (!ai.interactions || typeof ai.interactions.create !== 'function') {
    return fallbackBase;
  }

  const systemInstruction = [
    'คุณคือหัวหน้านักสืบข่าวการเงินและคริปโต (Market Rumor Fact-Checker) ของ ALINA Market Lab',
    'ภารกิจ: ตรวจสอบข้อเท็จจริงจากเว็บจริงผ่าน Google Search เพื่อแยก "ข่าวทางการที่ยืนยันแล้ว" ออกจาก "ข่าวลือ/FUD/ข่าวที่ถูกปฏิเสธแล้ว"',
    'ตอบกลับเป็น JSON object เท่านั้น (ห้ามมีข้อความอื่นนอก JSON) ด้วยโครงสร้าง:',
    '{"verdict":"OFFICIAL_VERIFIED|DEBUNKED_DENIED|UNVERIFIED_RUMOR|DEVELOPING_REPORT","confidencePct":0-100,"summaryTh":"สรุปฟันธงภาษาไทย 1-2 ประโยค","truthVsRumorTh":"แยกข้อเท็จจริง vs สิ่งที่คนลือกัน 1-2 ประโยค","marketImpactTh":"อธิบายว่าข่าวนี้ทำให้ราคาเหวี่ยงยังไงและควรระวังอะไร","verifyNextStepsTh":["จุดเช็กที่ 1","จุดเช็กที่ 2"]}',
    'ยึดความจริงเท่านั้น หากต้นทางหรือผู้เชี่ยวชาญปฏิเสธแล้วให้ใช้ DEBUNKED_DENIED และห้ามกุข่าว',
  ].join('\n');

  const relatedContext =
    fallbackBase.matchedHeadlines.length > 0
      ? `\nพาดหัวล่าสุดในฟีดระบบที่เกี่ยวข้อง:\n${fallbackBase.matchedHeadlines
          .map((h, i) => `${i + 1}. [${h.source}] ${h.title}`)
          .join('\n')}`
      : '';

  const input = `ช่วยตรวจสอบข้อเท็จจริงของข่าว/ข่าวลือตลาดนี้:\n"${claim}"${relatedContext}`;

  const modelCandidates = Array.from(
    new Set([
      ...(preferredUserModel ? [preferredUserModel] : []),
      ...(getPreferredEnvModel() ? [getPreferredEnvModel()!] : []),
      ...INTERACTIONS_ACTIVE_MODELS,
    ])
  );

  const timeoutMs = params.timeoutMs ?? 12_000;
  if (!clientOverride) geminiQuotaBudgeter.consume();

  for (const model of modelCandidates) {
    try {
      const interaction = await Promise.race([
        ai.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          tools: [{ type: 'google_search' }],
          store: false,
        }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Gemini fact-check timeout')), timeoutMs)),
      ]);

      const { text, citations } = extractInteractionTextAndCitations(interaction);
      const parsed = parseJsonObjectSafe<{
        verdict?: string;
        confidencePct?: number;
        summaryTh?: string;
        truthVsRumorTh?: string;
        marketImpactTh?: string;
        verifyNextStepsTh?: string[];
      }>(text);

      if (!parsed || !parsed.summaryTh) {
        continue;
      }

      const verdict = normalizeVerificationStatus(parsed.verdict);
      const confidencePct = Number.isFinite(Number(parsed.confidencePct))
        ? Math.max(30, Math.min(99, Math.round(Number(parsed.confidencePct))))
        : fallbackBase.confidencePct;

      lastWorkingModel = model;
      return {
        claim,
        verdict,
        verdictLabelTh: verificationLabelFor(verdict),
        confidencePct,
        summaryTh: String(parsed.summaryTh).slice(0, 460),
        truthVsRumorTh: String(parsed.truthVsRumorTh || fallbackBase.truthVsRumorTh).slice(0, 460),
        marketImpactTh: String(parsed.marketImpactTh || fallbackBase.marketImpactTh).slice(0, 380),
        verifyNextStepsTh:
          Array.isArray(parsed.verifyNextStepsTh) && parsed.verifyNextStepsTh.length > 0
            ? parsed.verifyNextStepsTh.slice(0, 4).map((s) => String(s).slice(0, 180))
            : fallbackBase.verifyNextStepsTh,
        matchedHeadlines: fallbackBase.matchedHeadlines,
        webCitations: citations,
        engine: 'gemini_grounded',
        model,
        checkedUtc: new Date().toISOString(),
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (!classified.retryNextModel) break;
    }
  }

  return {
    ...fallbackBase,
    noteTh: 'เรียก Gemini Search Grounding ไม่สำเร็จชั่วคราว — แสดงผลจากระบบตรวจข่าวลือภายในเครื่องแทน',
  };
}

/**
 * Curates a live news batch via Gemini Interactions API structured JSON output,
 * returning refined verification statuses, concise Thai impact summaries, and a top digest.
 */
export async function curateNewsBatchWithGemini(
  items: ClassifiedNewsItem[],
  clientOverride?: GeminiClientLike
): Promise<{
  digest: AiNewsDigestSummary;
  updatesById: Record<
    string,
    {
      verificationStatus: NewsVerificationStatus;
      verificationLabelTh: string;
      factCheckNoteTh: string;
      aiSummaryTh: string;
    }
  >;
}> {
  const nowIso = new Date().toISOString();
  const rumorItems = items.filter(
    (x) => x.verificationStatus === 'UNVERIFIED_RUMOR' || x.verificationStatus === 'DEBUNKED_DENIED'
  );

  const localFallbackDigest: AiNewsDigestSummary = {
    provider: 'local_rules',
    model: 'local-news-verifier-v1',
    status: getGeminiApiKey() || clientOverride ? 'FALLBACK_ERROR' : 'STANDBY_NO_KEY',
    headlineTh:
      rumorItems.length > 0
        ? `ระบบตรวจพบข่าวลือ/คำปฏิเสธ ${rumorItems.length} เรื่องจากทั้งหมด ${items.length} ข่าวที่คัดกรองแล้ว — กดแท็บ "ข่าวลือ & ถูกปฏิเสธ" เพื่อเช็กก่อนเทรด`
        : `คัดกรองข่าวการเงินและคริปโตสด ${items.length} เรื่อง (ตัดข่าวไลฟ์สไตล์ออกอัตโนมัติ)`,
    rumorAlertTh: rumorItems[0] ? `จับตา: ${rumorItems[0].title}` : undefined,
    curatedCount: items.length,
    updatedUtc: nowIso,
  };

  if (items.length === 0) {
    return { digest: localFallbackDigest, updatesById: {} };
  }

  let ai = clientOverride;
  if (!ai) {
    const key = getGeminiApiKey();
    if (!key || !geminiQuotaBudgeter.canConsume()) {
      return { digest: localFallbackDigest, updatesById: {} };
    }
    ai = createGeminiClient(key);
  }

  if (!ai.interactions || typeof ai.interactions.create !== 'function') {
    return { digest: localFallbackDigest, updatesById: {} };
  }

  // Prioritize rumors/debunks + freshest breaking items (up to 8 headlines to stay compact & fast)
  const sample = [
    ...rumorItems.slice(0, 3),
    ...items.filter((x) => !rumorItems.some((r) => r.id === x.id)).slice(0, 5),
  ].slice(0, 8);

  const schema = {
    type: 'object',
    properties: {
      headlineTh: { type: 'string' },
      rumorAlertTh: { type: 'string' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            verificationStatus: { type: 'string' },
            factCheckNoteTh: { type: 'string' },
            aiSummaryTh: { type: 'string' },
          },
          required: ['id', 'verificationStatus', 'factCheckNoteTh', 'aiSummaryTh'],
        },
      },
    },
    required: ['headlineTh', 'items'],
  };

  const systemInstruction =
    'คุณคือบรรณาธิการข่าวการเงินและคริปโต แยกข่าวทางการ (OFFICIAL_VERIFIED), ข่าวลือที่ถูกปฏิเสธแล้ว (DEBUNKED_DENIED), ข่าวลือยังไม่ยืนยัน (UNVERIFIED_RUMOR), และรายงานตลาดทั่วไป (DEVELOPING_REPORT) สรุปผลกระทบต่อราคาเป็นภาษาไทยสั้นคมชัด ตอบตาม JSON schema เท่านั้น';

  const input = [
    'คัดกรองและสรุปพาดหัวข่าวตลาดล่าสุดต่อไปนี้:',
    ...sample.map(
      (n, idx) =>
        `${idx + 1}. id="${n.id}" | source="${n.source}" (tier ${n.tier}) | title="${n.title}"`
    ),
  ].join('\n');

  const modelCandidates = Array.from(
    new Set([
      ...(preferredUserModel ? [preferredUserModel] : []),
      ...(getPreferredEnvModel() ? [getPreferredEnvModel()!] : []),
      ...INTERACTIONS_ACTIVE_MODELS,
    ])
  );

  if (!clientOverride) geminiQuotaBudgeter.consume();

  for (const model of modelCandidates) {
    try {
      const interaction = await Promise.race([
        ai.interactions.create({
          model,
          input,
          system_instruction: systemInstruction,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
          store: false,
        }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Gemini news curation timeout')), 10_000)),
      ]);

      const { text } = extractInteractionTextAndCitations(interaction);
      const parsed = parseJsonObjectSafe<{
        headlineTh?: string;
        rumorAlertTh?: string;
        items?: Array<{
          id?: string;
          verificationStatus?: string;
          factCheckNoteTh?: string;
          aiSummaryTh?: string;
        }>;
      }>(text);

      if (!parsed || !parsed.headlineTh) continue;

      const updatesById: Record<
        string,
        {
          verificationStatus: NewsVerificationStatus;
          verificationLabelTh: string;
          factCheckNoteTh: string;
          aiSummaryTh: string;
        }
      > = {};

      for (const row of parsed.items ?? []) {
        if (!row?.id) continue;
        const st = normalizeVerificationStatus(row.verificationStatus);
        updatesById[String(row.id)] = {
          verificationStatus: st,
          verificationLabelTh: verificationLabelFor(st),
          factCheckNoteTh: String(row.factCheckNoteTh || '').slice(0, 260),
          aiSummaryTh: String(row.aiSummaryTh || '').slice(0, 260),
        };
      }

      lastWorkingModel = model;
      return {
        digest: {
          provider: 'gemini',
          model,
          status: 'ACTIVE',
          headlineTh: String(parsed.headlineTh).slice(0, 320),
          rumorAlertTh: parsed.rumorAlertTh ? String(parsed.rumorAlertTh).slice(0, 240) : undefined,
          curatedCount: Object.keys(updatesById).length || sample.length,
          updatedUtc: nowIso,
        },
        updatesById,
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (!classified.retryNextModel) break;
    }
  }

  return { digest: localFallbackDigest, updatesById: {} };
}

/**
 * Multi-turn Trading Copilot powered by Gemini Interactions API (ai.interactions.create)
 * using stateless step replay (store: false) + custom function calling tools.
 */
function toLowercaseJsonSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
  const rec = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] = toLowercaseJsonSchema(pv);
      }
      out[k] = props;
    } else if (k === 'items' && v && typeof v === 'object') {
      out[k] = toLowercaseJsonSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function runCopilotInteractionsChat(
  params: {
    prompt: string;
    history?: CopilotChatTurn[];
    systemInstruction: string;
    preferredModel?: string | null;
    tools?: GeminiToolSpec[];
    onToolCall?: (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown;
    timeoutMs?: number;
  },
  clientOverride?: GeminiClientLike
): Promise<{ text: string; model: string; toolsUsed: string[]; citations: FactCheckCitation[] }> {
  let ai = clientOverride;
  if (!ai) {
    const key = getGeminiApiKey();
    if (!key) {
      throw Object.assign(new Error('GEMINI_API_KEY is not configured'), { status: 400, code: 'NO_API_KEY' });
    }
    ai = createGeminiClient(key);
  }

  // Fallback gracefully if mock client only supports models.generateContent
  if (!ai.interactions || typeof ai.interactions.create !== 'function') {
    const res = await generateWithFlexibleGemini(
      {
        prompt: params.prompt,
        systemInstruction: params.systemInstruction,
        preferredModel: params.preferredModel,
        tools: params.tools,
        onToolCall: params.onToolCall,
        timeoutMs: params.timeoutMs,
      },
      ai
    );
    return { text: res.text, model: res.model, toolsUsed: res.toolsUsed || [], citations: [] };
  }

  const cleanOverride = normalizeModelName(params.preferredModel || '');
  const modelCandidates = Array.from(
    new Set([
      ...(cleanOverride && cleanOverride.startsWith('gemini-') && !DEPRECATED_OR_NON_TEXT_PAT.test(cleanOverride)
        ? [cleanOverride]
        : []),
      ...(preferredUserModel ? [preferredUserModel] : []),
      ...(getPreferredEnvModel() ? [getPreferredEnvModel()!] : []),
      ...INTERACTIONS_ACTIVE_MODELS,
    ])
  );

  const interactionTools = (params.tools || []).map((t) => ({
    type: 'function' as const,
    name: t.name,
    description: t.description,
    parameters: toLowercaseJsonSchema(t.parameters),
  }));

  const priorTurns = (params.history || [])
    .slice(-8)
    .filter((t) => t && typeof t.text === 'string' && t.text.trim().length > 0)
    .map((t) =>
      t.role === 'user'
        ? { type: 'user_input', content: [{ type: 'text', text: t.text.trim().slice(0, 2000) }] }
        : { type: 'model_output', content: [{ type: 'text', text: t.text.trim().slice(0, 2400) }] }
    );

  const timeoutMs = params.timeoutMs ?? 20_000;
  let lastClassified: ReturnType<typeof classifyGeminiError> | null = null;

  for (const model of modelCandidates) {
    try {
      const toolsUsed: string[] = [];
      let conversationSteps: Array<Record<string, unknown>> = [
        ...priorTurns,
        { type: 'user_input', content: [{ type: 'text', text: params.prompt }] },
      ];

      for (let hop = 0; hop < 4; hop++) {
        const reqBody: Record<string, unknown> = {
          model,
          input: conversationSteps,
          system_instruction: params.systemInstruction,
          store: false,
        };
        if (interactionTools.length > 0 && params.onToolCall) {
          reqBody.tools = interactionTools;
        }
        if (/^gemini-(helium|4-)/i.test(model)) {
          reqBody.generation_config = { thinking_level: 'low' };
        }

        const interaction = await Promise.race([
          ai.interactions.create(reqBody),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Gemini copilot timeout')), timeoutMs)),
        ]);

        const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
        const functionCalls = steps.filter((s) => s?.type === 'function_call' && s?.name);

        if (functionCalls.length > 0 && params.onToolCall) {
          const resultSteps: Array<Record<string, unknown>> = [];
          for (const fc of functionCalls) {
            const fname = String(fc.name || '').trim();
            if (!fname) continue;
            toolsUsed.push(fname);
            const fargs = fc.arguments && typeof fc.arguments === 'object' ? fc.arguments : {};
            const output = await params.onToolCall(fname, fargs);
            resultSteps.push({
              type: 'function_result',
              call_id: fc.id || `${fname}_${hop}`,
              name: fname,
              result: JSON.stringify(output),
            });
          }
          conversationSteps = [
            ...conversationSteps,
            ...(steps as Array<Record<string, unknown>>),
            ...resultSteps,
          ];
          continue;
        }

        const { text, citations } = extractInteractionTextAndCitations(interaction);
        if (!text) throw new Error(`Model ${model} returned empty copilot output`);
        lastWorkingModel = model;
        return { text, model, toolsUsed, citations };
      }
      throw new Error(`Model ${model} exceeded tool-calling hops`);
    } catch (err) {
      const classified = classifyGeminiError(err);
      lastClassified = classified;
      if (!classified.retryNextModel) {
        throw Object.assign(new Error(classified.message), classified);
      }
    }
  }

  const finalErr = lastClassified || {
    status: 502,
    code: 'NO_WORKING_MODEL',
    message: 'ไม่พบโมเดล Gemini ที่ตอบกลับได้ในขณะนี้',
  };
  throw Object.assign(new Error(finalErr.message), finalErr);
}


