/**
 * ALINA OMEGA — Autonomous Machine Learning Commander, News Lifecycle & Half-Life Decay Engine
 * Pure deterministic TypeScript module (zero browser/Node I/O) for full unit testability.
 */
import {
  classifyNewsVerification,
  decodeHtmlEntities,
  type NewsVerificationStatus,
} from './newsFactCheck.ts';

export type CommanderRiskMode = 'DEFENSIVE' | 'BALANCED' | 'GROWTH';
export type CommanderFocus = 'ALL' | 'CRYPTO' | 'US_EQUITY' | 'GOLD_MACRO' | 'THAILAND';
export type OverhangSensitivity = 'STRICT' | 'NORMAL';

export interface CommanderDirective {
  riskMode: CommanderRiskMode;
  focus: CommanderFocus;
  maxDrawdownCapPct: number;
  autoMlEnabled: boolean;
  autoNewsPollEnabled: boolean;
  overhangSensitivity: OverhangSensitivity;
  killSwitchActive: boolean;
  updatedUtc: string;
}

export const DEFAULT_COMMANDER_DIRECTIVE: CommanderDirective = {
  riskMode: 'BALANCED',
  focus: 'ALL',
  maxDrawdownCapPct: 12,
  autoMlEnabled: true,
  autoNewsPollEnabled: true,
  overhangSensitivity: 'STRICT',
  killSwitchActive: false,
  updatedUtc: new Date().toISOString(),
};

export type NewsLifecycleStage = 'BREAKING' | 'ACTIVE' | 'LINGERING' | 'PRICED_IN' | 'EXPIRED';
export type NewsCategory = 'STRUCTURAL_MACRO' | 'GEOPOLITICAL' | 'REGULATORY_ETF' | 'EARNINGS_FUNDAMENTAL' | 'FLASH_MARKET';

export interface RawNewsInput {
  id?: string;
  title: string;
  source: string;
  tier?: number;
  credibilityScore?: number;
  publishedIso?: string;
  link?: string;
  categoryHint?: NewsCategory;
  affectedAssets?: string[];
  sentimentHint?: 'BULLISH' | 'BEARISH' | 'MIXED' | 'NEUTRAL';
}

export interface ClassifiedNewsItem {
  id: string;
  title: string;
  source: string;
  tier: number;
  credibilityScore: number;
  publishedIso: string;
  ageHours: number;
  category: NewsCategory;
  categoryLabelTh: string;
  stage: NewsLifecycleStage;
  stageLabelTh: string;
  halfLifeHours: number;
  remainingImpactPct: number; // 0..100 exponential decay
  pricedInPct: number; // 0..100 estimated absorption
  sentiment: 'BULLISH' | 'BEARISH' | 'MIXED' | 'NEUTRAL';
  affectedAssets: string[];
  causeEffectTh: string;
  invalidationTriggerTh: string;
  verificationStatus: NewsVerificationStatus;
  verificationLabelTh: string;
  factCheckNoteTh: string;
  aiSummaryTh?: string;
  link?: string;
}

export interface DominoChain {
  id: string;
  triggerTh: string;
  firstOrderTh: string;
  secondOrderTh: string;
  affectedAssets: string[];
  netBias: 'BULLISH' | 'BEARISH' | 'VOLATILE';
  strengthPct: number;
}

export interface UpcomingEventItem {
  title: string;
  timeUtc?: string;
  impact: 'HIGH' | 'MEDIUM';
  assets: string[];
  preEventGuidanceTh: string;
  previous?: string;
  forecast?: string;
  country?: string;
  blackoutMin?: number;
}

export interface StablecoinPegStatus {
  symbol: string;
  priceUsd: number;
  deviationBps: number;
  status: 'PEGGED' | 'WATCH' | 'DEPEG_ALERT';
  sourceNote?: string;
}

export interface AiNewsDigestSummary {
  provider: 'gemini' | 'local_rules';
  model: string;
  status: 'ACTIVE' | 'STANDBY_NO_KEY' | 'FALLBACK_ERROR';
  headlineTh: string;
  rumorAlertTh?: string;
  curatedCount: number;
  updatedUtc: string;
}

export interface NewsLifecycleReport {
  updatedUtc: string;
  totalTracked: number;
  breakingCount: number;
  activeCount: number;
  lingeringOverhangCount: number;
  pricedInCount: number;
  expiredCount: number;
  rumorAndDebunkCount: number;
  officialVerifiedCount: number;
  dailyDiffSummaryTh: string;
  overhangPressureScore: number; // 0..100 (higher = heavier lingering macro drag)
  items: ClassifiedNewsItem[];
  lingeringItems: ClassifiedNewsItem[];
  breakingAndActiveItems: ClassifiedNewsItem[];
  expiredOrPricedInItems: ClassifiedNewsItem[];
  rumorAndDebunkItems: ClassifiedNewsItem[];
  dominoChains: DominoChain[];
  upcoming48h: UpcomingEventItem[];
  stablecoinPegs: StablecoinPegStatus[];
  liveFeedsCount: number;
  aiNewsDigest?: AiNewsDigestSummary;
}

export interface AlphaVaultSummaryInput {
  smartMoneyScore: number; // 0..100
  dixPct: number | null;
  gexUsdM: number | null;
  gprIndex: number | null;
  ofrFsi: number | null;
  btcMvrv: number | null;
  btcDataFresh?: boolean;
  optionsSkewLabel: string;
  congressBuyRatioPct: number | null;
}

export interface AiBrainSummary {
  provider: 'gemini' | 'groq' | 'openrouter' | 'local_quant';
  model: string;
  status: 'ACTIVE' | 'STANDBY_NO_KEY' | 'FALLBACK_ERROR';
  verdictTh?: string;
  tacticalBiasTh?: string;
  riskWarningTh?: string;
  bullNoteTh?: string;
  bearNoteTh?: string;
  lastError?: string;
  updatedUtc: string;
}

export interface MultiAgentOpinion {
  agent: 'BULL_AGENT' | 'BEAR_AGENT' | 'RISK_OFFICER';
  nameTh: string;
  stance: 'BUY' | 'HOLD' | 'REDUCE' | 'HEDGE';
  confidencePct: number;
  rationaleTh: string;
  keySignals: string[];
}

export interface AutonomousMlAllocation {
  bucketTh: string;
  targetPct: number;
  instruments: string;
  roleTh: string;
}

export interface AutonomousMlCycleRecord {
  cycleId: number;
  ts: string;
  trigger: 'BOOT' | 'AUTO_DAEMON' | 'COMMANDER_MANUAL' | 'DIRECTIVE_CHANGE';
  directiveSnapshot: CommanderDirective;
  regimeLabelTh: string;
  metaLabelConfidencePct: number; // López de Prado meta-labeling score 0..100
  conceptDriftStatus: 'STABLE' | 'MILD_DRIFT' | 'HIGH_DRIFT';
  recommendedStance: 'DEFENSIVE_CASH' | 'SELECTIVE_ACCUMULATE' | 'BALANCED_CORE' | 'TREND_DEPLOY';
  recommendedStanceTh: string;
  executiveVerdictTh: string;
  invalidationRuleTh: string;
  smartMoneyScore: number;
  overhangPressureScore: number;
  agents: MultiAgentOpinion[];
  allocations: AutonomousMlAllocation[];
  autoActionsTakenTh: string[];
  aiBrain?: AiBrainSummary;
  auditHash: string;
}

export interface DataFreshnessItem {
  source: string;
  labelTh: string;
  updatedUtc: string;
  ageHours: number;
  slaStatus: 'FRESH' | 'AGING' | 'STALE';
}

export interface OmegaMlState {
  updatedUtc: string;
  directive: CommanderDirective;
  totalAutonomousCycles: number;
  latestCycle: AutonomousMlCycleRecord | null;
  cycleHistory: AutonomousMlCycleRecord[];
  newsReport: NewsLifecycleReport;
  freshness: DataFreshnessItem[];
  aiBrain?: AiBrainSummary;
}

const STRUCTURAL_KEYWORDS = [
  'fed', 'fomc', 'interest rate', 'inflation', 'cpi', 'pce', 'tariff', 'trade war',
  'debt ceiling', 'recession', 'yield curve', 'qt', 'qe', 'liquidity', 'central bank',
  'ดอกเบี้ย', 'เงินเฟ้อ', 'ภาษีนำเข้า', 'กนง', 'สภาพคล่อง', 'ถดถอย',
];

const GEO_KEYWORDS = [
  'war', 'sanction', 'missile', 'iran', 'israel', 'ukraine', 'russia', 'taiwan',
  'china', 'oil', 'opec', 'strait', 'conflict', 'military', 'geopolit',
  'สงคราม', 'คว่ำบาตร', 'ตะวันออกกลาง', 'น้ำมัน', 'ภูมิรัฐศาสตร์',
];

const REG_KEYWORDS = [
  'sec', 'etf', 'lawsuit', 'regulation', 'antitrust', 'ban', 'approval', 'halving',
  'stablecoin', 'cbdc', 'tax', 'congress', 'senate', 'ก.ล.ต', 'กฎหมาย',
];

const EARNINGS_KEYWORDS = [
  'earnings', 'revenue', 'guidance', 'quarter', 'q1', 'q2', 'q3', 'q4', 'eps',
  'capex', 'buyback', 'dividend', 'margin', 'งบ', 'ผลประกอบการ', 'กำไร', 'ปันผล',
];

const BEARISH_WORDS = [
  'crash', 'drop', 'fall', 'plunge', 'slump', 'warn', 'risk', 'fear', 'war', 'tariff',
  'lawsuit', 'hack', 'depeg', 'inflation', 'recession', 'cut', 'miss', 'downgrade',
  'selloff', 'liquidation', 'default', 'ร่วง', 'เสี่ยง', 'วิกฤต', 'ขาดทุน', 'สงคราม', 'หดตัว',
];

const BULLISH_WORDS = [
  'surge', 'rally', 'beat', 'record', 'approve', 'inflow', 'growth', 'upgrade',
  'breakout', 'easing', 'rate cut', 'stimulus', 'adoption', 'buyback', 'พุ่ง',
  'เติบโต', 'อนุมัติ', 'ไหลเข้า', 'ฟื้นตัว', 'กำไรโต',
];

function simpleDeterministicHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 14);
}

function detectCategory(text: string, hint?: NewsCategory): { cat: NewsCategory; labelTh: string; halfLifeHours: number } {
  const lower = text.toLowerCase();
  const cat: NewsCategory = hint
    ? hint
    : GEO_KEYWORDS.some((k) => lower.includes(k))
    ? 'GEOPOLITICAL'
    : STRUCTURAL_KEYWORDS.some((k) => lower.includes(k))
    ? 'STRUCTURAL_MACRO'
    : REG_KEYWORDS.some((k) => lower.includes(k))
    ? 'REGULATORY_ETF'
    : EARNINGS_KEYWORDS.some((k) => lower.includes(k))
    ? 'EARNINGS_FUNDAMENTAL'
    : 'FLASH_MARKET';

  switch (cat) {
    case 'STRUCTURAL_MACRO':
      return { cat, labelTh: 'มหภาค/ดอกเบี้ย/สภาพคล่อง', halfLifeHours: 1080 }; // 45 days half-life
    case 'GEOPOLITICAL':
      return { cat, labelTh: 'ภูมิรัฐศาสตร์/สงคราม/พลังงาน', halfLifeHours: 1440 }; // 60 days half-life
    case 'REGULATORY_ETF':
      return { cat, labelTh: 'กฎหมาย/ก.ล.ต./ETF', halfLifeHours: 720 }; // 30 days half-life
    case 'EARNINGS_FUNDAMENTAL':
      return { cat, labelTh: 'งบการเงิน/พื้นฐานบริษัท', halfLifeHours: 360 }; // 15 days half-life
    default:
      return { cat, labelTh: 'ข่าวรายวัน/อารมณ์ตลาด', halfLifeHours: 24 }; // 1 day half-life
  }
}

function detectAssets(text: string, existing?: string[]): string[] {
  if (existing && existing.length > 0) return existing.slice(0, 4);
  const lower = text.toLowerCase();
  const hits: string[] = [];
  if (/\bbtc\b|bitcoin|คริปโต/.test(lower)) hits.push('BTC');
  if (/\beth\b|ethereum/.test(lower)) hits.push('ETH');
  if (/gold|xau|ทองคำ/.test(lower)) hits.push('GOLD');
  if (/oil|crude|opec|น้ำมัน|iran|israel|war/.test(lower)) hits.push('OIL');
  if (/fed|fomc|yield|bond|treasury|cpi|inflation|ดอกเบี้ย/.test(lower)) hits.push('SPY', 'TLT');
  if (/nvda|nvidia|ai|chip|semiconductor|tsm/.test(lower)) hits.push('NVDA', 'QQQ');
  if (/thai|set|baht|ธปท|กนง|ไทย/.test(lower)) hits.push('SET_TH', 'USDTHB');
  if (hits.length === 0) hits.push('SPY', 'GLOBAL');
  return Array.from(new Set(hits)).slice(0, 4);
}

function detectSentiment(text: string, hint?: RawNewsInput['sentimentHint']): 'BULLISH' | 'BEARISH' | 'MIXED' | 'NEUTRAL' {
  if (hint) return hint;
  const lower = text.toLowerCase();
  const bull = BULLISH_WORDS.filter((w) => lower.includes(w)).length;
  const bear = BEARISH_WORDS.filter((w) => lower.includes(w)).length;
  if (bull > 0 && bear > 0) return 'MIXED';
  if (bear > bull) return 'BEARISH';
  if (bull > bear) return 'BULLISH';
  return 'NEUTRAL';
}

function buildCauseEffectPair(cat: NewsCategory, sentiment: ClassifiedNewsItem['sentiment'], assets: string[]): {
  causeEffectTh: string;
  invalidationTriggerTh: string;
} {
  const assetList = assets.join(', ');
  if (cat === 'STRUCTURAL_MACRO') {
    return {
      causeEffectTh:
        sentiment === 'BEARISH'
          ? `กดดันต้นทุนการเงินและอัตราคิดลด (Discount Rate) ส่งผลลบต่อหุ้นเติบโตและคริปโต (${assetList}) จนกว่าตัวเลขเงินเฟ้อจะชะลอจริง`
          : `หนุนสภาพคล่องและความคาดหวังลดดอกเบี้ย ช่วยพยุงมูลค่าสินทรัพย์เสี่ยงและทองคำ (${assetList})`,
      invalidationTriggerTh: 'ยกเลิกสมมติฐานหากรายงาน CPI/PCE หรือแถลงการณ์ Fed รอบถัดไปพลิกทิศชัดเจน',
    };
  }
  if (cat === 'GEOPOLITICAL') {
    return {
      causeEffectTh: `เพิ่มค่าพรีเมียมความเสี่ยงโลก (Risk Premium) ดันแรงซื้อสินทรัพย์หลบภัยอย่างทองคำ/พลังงาน และกดดันหุ้นเสี่ยงสูง (${assetList})`,
      invalidationTriggerTh: 'หมดแรงกดทับเมื่อมีข้อตกลงหยุดยิง/ผ่อนคลายมาตรการคว่ำบาตรและราคาน้ำมันถอยต่ำกว่าค่าเฉลี่ย 20 วัน',
    };
  }
  if (cat === 'REGULATORY_ETF') {
    return {
      causeEffectTh: `เปลี่ยนโครงสร้างกระแสเงินสถาบันระยะกลาง-ยาวในกลุ่ม ${assetList} ส่งผลต่อสภาพคล่องต่อเนื่องหลายสัปดาห์`,
      invalidationTriggerTh: 'สิ้นสุดผลกระทบเมื่อมีคำตัดสินทางการฉบับสุดท้ายหรือเงินไหลเข้า-ออก ETF นิ่งเกิน 10 วันทำการ',
    };
  }
  if (cat === 'EARNINGS_FUNDAMENTAL') {
    return {
      causeEffectTh: `ปรับฐานคาดการณ์กำไร (EPS Revision) ของกลุ่ม ${assetList} ต่อเนื่องจนถึงรอบงบไตรมาสถัดไป`,
      invalidationTriggerTh: 'ตลาดซึมซับครบเมื่อราคาแกว่งออกข้างเกิน 15 วันและนักวิเคราะห์หยุดปรับประมาณการ',
    };
  }
  return {
    causeEffectTh: `กระตุ้นความผันผวนระยะสั้นใน ${assetList} — เหมาะใช้ระวังจังหวะเข้าออกมากกว่าการเปลี่ยนแผนลงทุนหลัก`,
    invalidationTriggerTh: 'หมดฤทธิ์อัตโนมัติภายใน 24–48 ชั่วโมงหากไม่มีข่าวทางการระดับ 1 มายืนยันต่อ',
  };
}

export function classifyNewsItem(raw: RawNewsInput, nowMs: number): ClassifiedNewsItem {
  const parsedTs = raw.publishedIso ? Date.parse(raw.publishedIso) : NaN;
  const hasValidDate = Number.isFinite(parsedTs) && parsedTs > 0;
  // Never fabricate a fake "12h ago BREAKING" timestamp when source date is missing/corrupt
  const pubMs = hasValidDate ? parsedTs : nowMs - 24 * 120 * 3600_000;
  const ageHours = hasValidDate ? Math.max(0.1, Number(((nowMs - pubMs) / 3600_000).toFixed(1))) : 9999;
  const { cat, labelTh, halfLifeHours } = detectCategory(raw.title, raw.categoryHint);
  const remainingImpactPct = hasValidDate
    ? Math.round(Math.max(2, Math.min(100, 100 * Math.pow(0.5, ageHours / halfLifeHours))))
    : 5;
  const pricedInPct = hasValidDate
    ? Math.round(Math.max(5, Math.min(98, 100 - remainingImpactPct * 0.85)))
    : 95;
  const sentiment = detectSentiment(raw.title, raw.sentimentHint);
  const affectedAssets = detectAssets(raw.title, raw.affectedAssets);

  let stage: NewsLifecycleStage;
  let stageLabelTh: string;
  if (!hasValidDate) {
    stage = 'EXPIRED';
    stageLabelTh = 'ไม่ระบุเวลาข่าว (Undated)';
  } else if (ageHours <= 18) {
    stage = 'BREAKING';
    stageLabelTh = 'ข่าวสดใหม่ (Breaking)';
  } else if (ageHours <= 72 && remainingImpactPct >= 45) {
    stage = 'ACTIVE';
    stageLabelTh = 'กำลังมีผลต่อราคา (Active)';
  } else if (
    (cat === 'STRUCTURAL_MACRO' || cat === 'GEOPOLITICAL' || cat === 'REGULATORY_ETF') &&
    remainingImpactPct >= 28
  ) {
    stage = 'LINGERING';
    stageLabelTh = 'ข่าวเก่าที่ยังมีฤทธิ์ (Overhang)';
  } else if (remainingImpactPct >= 18) {
    stage = 'PRICED_IN';
    stageLabelTh = 'ตลาดเริ่มซึมซับแล้ว (Priced-In)';
  } else {
    stage = 'EXPIRED';
    stageLabelTh = 'หมดฤทธิ์แล้ว (Expired)';
  }

  const cleanTitle = decodeHtmlEntities(raw.title).trim();
  const cleanSource = decodeHtmlEntities(raw.source || 'Market Feed').trim();
  const tier = raw.tier ?? 2;
  const { causeEffectTh, invalidationTriggerTh } = buildCauseEffectPair(cat, sentiment, affectedAssets);
  const verification = classifyNewsVerification({
    title: cleanTitle,
    source: cleanSource,
    tier,
  });
  const id = raw.id || `news_${simpleDeterministicHash(`${cleanTitle}|${cleanSource}`)}`;

  return {
    id,
    title: cleanTitle,
    source: cleanSource,
    tier,
    credibilityScore: raw.credibilityScore ?? 82,
    publishedIso: hasValidDate ? new Date(pubMs).toISOString() : '',
    ageHours,
    category: cat,
    categoryLabelTh: labelTh,
    stage,
    stageLabelTh,
    halfLifeHours,
    remainingImpactPct,
    pricedInPct,
    sentiment,
    affectedAssets,
    causeEffectTh,
    invalidationTriggerTh,
    verificationStatus: verification.status,
    verificationLabelTh: verification.labelTh,
    factCheckNoteTh: verification.noteTh,
    link: raw.link,
  };
}

export function buildNewsLifecycleReport(params: {
  rawItems: RawNewsInput[];
  upcoming48h?: UpcomingEventItem[];
  stablecoinPegs?: StablecoinPegStatus[];
  nowMs?: number;
  liveFeedsCount?: number;
}): NewsLifecycleReport {
  const nowMs = params.nowMs ?? Date.now();
  const seen = new Set<string>();
  const classified: ClassifiedNewsItem[] = [];

  for (const r of params.rawItems) {
    const key = r.title.trim().toLowerCase().slice(0, 72);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    classified.push(classifyNewsItem(r, nowMs));
  }

  classified.sort((a, b) => b.remainingImpactPct - a.remainingImpactPct || a.ageHours - b.ageHours);

  const breakingItems = classified.filter((x) => x.stage === 'BREAKING');
  const activeItems = classified.filter((x) => x.stage === 'ACTIVE');
  const lingeringItems = classified.filter((x) => x.stage === 'LINGERING');
  const pricedInItems = classified.filter((x) => x.stage === 'PRICED_IN');
  const expiredItems = classified.filter((x) => x.stage === 'EXPIRED');
  const rumorAndDebunkItems = classified.filter(
    (x) => x.verificationStatus === 'UNVERIFIED_RUMOR' || x.verificationStatus === 'DEBUNKED_DENIED'
  );
  const officialVerifiedCount = classified.filter((x) => x.verificationStatus === 'OFFICIAL_VERIFIED').length;

  // Overhang pressure score reflects weight of bearish/mixed structural lingering narratives
  const overhangRaw = lingeringItems.reduce((acc, item) => {
    const mult = item.sentiment === 'BEARISH' ? 1.3 : item.sentiment === 'MIXED' ? 0.95 : 0.4;
    return acc + (item.remainingImpactPct / 100) * 18 * mult;
  }, 0);
  const overhangPressureScore = Math.round(Math.max(5, Math.min(98, overhangRaw)));

  const dailyDiffSummaryTh =
    `ข่าวสด/กำลังมีผล ${breakingItems.length + activeItems.length} เรื่อง · ` +
    `ข่าวลือ/ถูกปฏิเสธ ${rumorAndDebunkItems.length} เรื่อง · ` +
    `ข่าวเก่าที่ยังมีฤทธิ์ (Overhang) ${lingeringItems.length} เรื่อง (แรงกดทับ ${overhangPressureScore}/100)`;

  // Synthesize cause-effect domino chains from real classified themes
  const dominoChains: DominoChain[] = [];
  const hasMacro = classified.some((x) => x.category === 'STRUCTURAL_MACRO' && x.remainingImpactPct >= 25);
  const hasGeo = classified.some((x) => x.category === 'GEOPOLITICAL' && x.remainingImpactPct >= 25);
  const hasReg = classified.some((x) => x.category === 'REGULATORY_ETF' && x.remainingImpactPct >= 25);
  const hasEarn = classified.some((x) => x.category === 'EARNINGS_FUNDAMENTAL' && x.remainingImpactPct >= 25);

  if (hasMacro) {
    dominoChains.push({
      id: 'domino_macro',
      triggerTh: 'ทิศทางดอกเบี้ย เงินเฟ้อ & สภาพคล่อง Fed',
      firstOrderTh: 'อัตราผลตอบแทนพันธบัตร (Bond Yield 10Y) และดัชนีดอลลาร์ขยับทันที',
      secondOrderTh: 'กดดัน/หนุนมูลค่าหุ้นเติบโต (QQQ/NVDA) และกระแสเงินเข้าคริปโต (BTC) ในกรอบ 2–8 สัปดาห์',
      affectedAssets: ['SPY', 'QQQ', 'TLT', 'BTC'],
      netBias: overhangPressureScore >= 55 ? 'BEARISH' : 'VOLATILE',
      strengthPct: Math.min(95, Math.max(45, overhangPressureScore + 12)),
    });
  }
  if (hasGeo) {
    dominoChains.push({
      id: 'domino_geo',
      triggerTh: 'ความตึงเครียดภูมิรัฐศาสตร์ / ภาษีนำเข้า / พลังงาน',
      firstOrderTh: 'ราคาน้ำมันดิบและค่าพรีเมียมความเสี่ยงโลกดีดตัว เพิ่มความผันผวนข้ามตลาด',
      secondOrderTh: 'แรงซื้อทองคำ (GOLD/ทองไทย 96.5%) แข็งแกร่งขึ้น ขณะที่ต้นทุนโลจิสติกส์กดดันมาร์จิ้นหุ้นอุตสาหกรรม',
      affectedAssets: ['GOLD', 'OIL', 'SPY', 'USDTHB'],
      netBias: 'VOLATILE',
      strengthPct: 76,
    });
  }
  if (hasReg) {
    dominoChains.push({
      id: 'domino_reg',
      triggerTh: 'นโยบายกำกับดูแล ก.ล.ต. / กระแสเงิน Spot ETF',
      firstOrderTh: 'เปลี่ยนแปลงกระแสเงินไหลเข้า-ออกของสถาบันใน BTC/ETH ETF โดยตรง',
      secondOrderTh: 'กระทบสภาพคล่องตลาด Altcoin และค่าเบี้ย Options Skew ในช่วง 1–4 สัปดาห์',
      affectedAssets: ['BTC', 'ETH', 'COIN', 'MSTR'],
      netBias: 'VOLATILE',
      strengthPct: 68,
    });
  }
  if (hasEarn || dominoChains.length < 3) {
    const earnItems = classified.filter((x) => x.category === 'EARNINGS_FUNDAMENTAL' && x.remainingImpactPct >= 20);
    const earnBull = earnItems.filter((x) => x.sentiment === 'BULLISH').length;
    const earnBear = earnItems.filter((x) => x.sentiment === 'BEARISH').length;
    const earnBias: DominoChain['netBias'] =
      earnBull > earnBear ? 'BULLISH' : earnBear > earnBull ? 'BEARISH' : 'VOLATILE';
    const earnStrength = earnItems.length
      ? Math.min(92, Math.max(40, Math.round(earnItems.reduce((s, x) => s + x.remainingImpactPct, 0) / earnItems.length)))
      : 50;
    dominoChains.push({
      id: 'domino_earnings',
      triggerTh: 'งบการเงิน Big Tech & รอบลงทุน AI Capex',
      firstOrderTh: 'นักวิเคราะห์ปรับประมาณการกำไร (EPS Revision) ของกลุ่มชิปและคลาวด์',
      secondOrderTh: 'กำหนดทิศทางกระแสเงินหมุนกลุ่ม (Sector Rotation) ระหว่าง Tech vs Value/Defensive',
      affectedAssets: ['NVDA', 'MSFT', 'TSM', 'QQQ'],
      netBias: earnBias,
      strengthPct: earnStrength,
    });
  }

  return {
    updatedUtc: new Date(nowMs).toISOString(),
    totalTracked: classified.length,
    breakingCount: breakingItems.length,
    activeCount: activeItems.length,
    lingeringOverhangCount: lingeringItems.length,
    pricedInCount: pricedInItems.length,
    expiredCount: expiredItems.length,
    rumorAndDebunkCount: rumorAndDebunkItems.length,
    officialVerifiedCount,
    dailyDiffSummaryTh,
    overhangPressureScore,
    items: classified,
    lingeringItems,
    breakingAndActiveItems: [...breakingItems, ...activeItems],
    expiredOrPricedInItems: [...pricedInItems, ...expiredItems],
    rumorAndDebunkItems,
    dominoChains,
    upcoming48h: params.upcoming48h || [],
    stablecoinPegs: params.stablecoinPegs || [
      { symbol: 'USDT', priceUsd: 1.0, deviationBps: 0, status: 'PEGGED', sourceNote: 'ไม่มีสัญญาณ Depeg (รอฟีดราคาสด)' },
      { symbol: 'USDC', priceUsd: 1.0, deviationBps: 0, status: 'PEGGED', sourceNote: 'ไม่มีสัญญาณ Depeg (รอฟีดราคาสด)' },
      { symbol: 'DAI', priceUsd: 1.0, deviationBps: 0, status: 'PEGGED', sourceNote: 'ไม่มีสัญญาณ Depeg (รอฟีดราคาสด)' },
    ],
    liveFeedsCount: params.liveFeedsCount ?? 0,
  };
}

export function runAutonomousMlSynthesis(input: {
  cycleId: number;
  trigger: AutonomousMlCycleRecord['trigger'];
  directive: CommanderDirective;
  regimeLabelTh: string;
  isBearRegime: boolean;
  fearGreed: number;
  vix: number;
  pboPct: number;
  evoBestOosPct: number;
  evoSurvivorsCount: number;
  alphaVault: AlphaVaultSummaryInput;
  newsReport: NewsLifecycleReport;
  prevAuditHash?: string;
}): AutonomousMlCycleRecord {
  const {
    directive,
    regimeLabelTh,
    isBearRegime,
    fearGreed,
    vix,
    pboPct,
    evoBestOosPct,
    evoSurvivorsCount,
    alphaVault,
    newsReport,
  } = input;

  const overhangPenalty =
    directive.overhangSensitivity === 'STRICT'
      ? newsReport.overhangPressureScore * 0.45
      : newsReport.overhangPressureScore * 0.25;

  const btcIsFresh = alphaVault.btcDataFresh !== false;
  // 1. Bull Agent (Opportunities & Contrarian Accumulation)
  const bullScore = Math.max(
    18,
    Math.min(
      92,
      Math.round(
        42 +
          (fearGreed <= 25 ? 20 : 0) +
          (alphaVault.smartMoneyScore - 50) * 0.55 +
          (evoSurvivorsCount > 0 ? 10 : -8) +
          (btcIsFresh && alphaVault.btcMvrv !== null && alphaVault.btcMvrv < 1.6 ? 12 : 0)
      )
    )
  );
  const bullSignals: string[] = [];
  if (fearGreed <= 25) bullSignals.push(`อารมณ์ตลาดกลัวจัด (${fearGreed}/100) มักใกล้โซนทยอยสะสมของดี`);
  if (alphaVault.dixPct !== null && alphaVault.dixPct >= 43) {
    bullSignals.push(`Dark Pool DIX อยู่ที่ ${alphaVault.dixPct.toFixed(1)}% สะท้อนแรงเก็บของสถาบัน`);
  }
  if (alphaVault.btcMvrv !== null && alphaVault.btcMvrv < 1.7) {
    bullSignals.push(
      btcIsFresh
        ? `On-Chain BTC MVRV อยู่ที่ ${alphaVault.btcMvrv.toFixed(2)} ยังไม่เข้าเขตฟองสบู่`
        : `On-Chain BTC MVRV ล่าสุดในไฟล์ (${alphaVault.btcMvrv.toFixed(2)}) เป็นข้อมูลย้อนหลัง (STALE — ไม่นับรวมเป็นคะแนนสด)`
    );
  }
  if (evoSurvivorsCount > 0) {
    bullSignals.push(`โรงงานยีน AI พบ ${evoSurvivorsCount} สูตรรอดด่าน OOS (เด่นสุด ${evoBestOosPct >= 0 ? '+' : ''}${evoBestOosPct.toFixed(2)}%)`);
  }
  if (bullSignals.length === 0) bullSignals.push('เน้นถือสินทรัพย์แกนหลัก (Core) และรอจังหวะเทรนด์กลับตัวชัด');

  // 2. Bear Agent (Lingering News Overhang, Negative Gamma & Overfit Risk)
  const bearScore = Math.max(
    22,
    Math.min(
      95,
      Math.round(
        35 +
          (isBearRegime ? 22 : 0) +
          (pboPct > 65 ? 16 : 0) +
          (alphaVault.gexUsdM !== null && alphaVault.gexUsdM < 0 ? 12 : 0) +
          overhangPenalty * 0.55
      )
    )
  );
  const bearSignals: string[] = [];
  if (isBearRegime) bearSignals.push(`โครงสร้างเทรนด์หลักอยู่ฝั่งลง (${regimeLabelTh}) เสี่ยงติดดอยหากไล่ซื้อไม้ใหญ่`);
  if (newsReport.lingeringOverhangCount > 0) {
    bearSignals.push(`มีข่าวเก่าที่ยังมีฤทธิ์กดทับตลาดค้างอยู่ ${newsReport.lingeringOverhangCount} เรื่อง (แรงกดทับ ${newsReport.overhangPressureScore}/100)`);
  }
  if (alphaVault.gexUsdM !== null && alphaVault.gexUsdM < 0) {
    bearSignals.push(`Dealer Gamma (GEX) ติดลบ ($${alphaVault.gexUsdM.toFixed(0)}M) ตลาดพร้อมเหวี่ยงแรงทั้งสองทาง`);
  }
  if (pboPct >= 60) {
    bearSignals.push(`โอกาสสูตรฟิตอดีตหลอก (PBO) สูง ${pboPct.toFixed(1)}% ห้ามปล่อยบอทเต็มกำลัง`);
  }

  // 3. Risk Officer (López de Prado Meta-Labeling & Concept Drift Guard)
  const conceptDriftStatus: AutonomousMlCycleRecord['conceptDriftStatus'] =
    pboPct >= 75 || (vix >= 28 && isBearRegime)
      ? 'HIGH_DRIFT'
      : pboPct >= 55 || vix >= 20
      ? 'MILD_DRIFT'
      : 'STABLE';

  const rawMetaConfidence = Math.round(
    Math.max(
      15,
      Math.min(
        94,
        62 +
          (alphaVault.smartMoneyScore - 50) * 0.4 -
          (pboPct > 65 ? 18 : 0) -
          overhangPenalty * 0.45 -
          (directive.killSwitchActive ? 40 : 0)
      )
    )
  );

  const riskSignals: string[] = [
    `เพดานย่อลึกสุดที่คุณกำหนด: -${directive.maxDrawdownCapPct}% (โหมด ${directive.riskMode})`,
    `สถานะความเสถียรโมเดล (Concept Drift): ${
      conceptDriftStatus === 'HIGH_DRIFT' ? 'ผันผวนสูง — ลดขนาดไม้บอท' : conceptDriftStatus === 'MILD_DRIFT' ? 'เฝ้าระวัง — ใช้ครึ่งขนาด' : 'เสถียรปกติ'
    }`,
    `ความมั่นใจหลังผ่าน Meta-Labeling Filter: ${rawMetaConfidence}%`,
  ];

  // Determine Final Stance & Auto Allocation guided by Commander Directive
  let recommendedStance: AutonomousMlCycleRecord['recommendedStance'];
  let recommendedStanceTh: string;
  if (directive.killSwitchActive) {
    recommendedStance = 'DEFENSIVE_CASH';
    recommendedStanceTh = 'ล็อกความปลอดภัยสูงสุด (Kill-Switch ทำงาน)';
  } else if (directive.riskMode === 'DEFENSIVE' || (isBearRegime && bearScore >= 72)) {
    recommendedStance = 'DEFENSIVE_CASH';
    recommendedStanceTh = 'ตั้งรับรักษาเงินต้น · เน้นเงินสด/พันธบัตร/ทองคำ';
  } else if (fearGreed <= 25 && bullScore >= 58) {
    recommendedStance = 'SELECTIVE_ACCUMULATE';
    recommendedStanceTh = 'ทยอยสะสมแบบแบ่งไม้ (DCA Core) + ลดสัดส่วนเทรดสั้น';
  } else if (!isBearRegime && rawMetaConfidence >= 65 && directive.riskMode === 'GROWTH') {
    recommendedStance = 'TREND_DEPLOY';
    recommendedStanceTh = 'เดินหน้าตามเทรนด์อย่างมีวินัย + คุมความเสี่ยงต่อไม้';
  } else {
    recommendedStance = 'BALANCED_CORE';
    recommendedStanceTh = 'สมดุล Core-Satellite · รอสัญญาณยืนยันชัดเจน';
  }

  // Dynamic Allocation Table genuinely driven by Risk Mode + Regime + maxDrawdownCapPct + Focus
  let cashBondPct = directive.riskMode === 'DEFENSIVE' ? 45 : directive.riskMode === 'GROWTH' ? 15 : 28;
  if (isBearRegime) cashBondPct += 10;
  // Tighter maxDrawdownCapPct (e.g. 5–10%) increases cash/bond cushion; looser cap (16–30%) reduces cash drag
  const ddAdjustment = Math.round((12 - directive.maxDrawdownCapPct) * 1.4);
  cashBondPct += ddAdjustment;
  if (directive.focus === 'THAILAND') cashBondPct += 6;
  if (directive.focus === 'CRYPTO') cashBondPct -= 4;
  if (directive.killSwitchActive) cashBondPct = 75;
  cashBondPct = Math.min(80, Math.max(10, cashBondPct));

  let goldPct = directive.killSwitchActive ? 20 : alphaVault.gprIndex && alphaVault.gprIndex > 130 ? 22 : 17;
  if (!directive.killSwitchActive) {
    if (directive.focus === 'GOLD_MACRO') goldPct = Math.min(38, goldPct + 14);
    else if (directive.focus === 'CRYPTO') goldPct = Math.max(8, goldPct - 5);
    else if (directive.focus === 'THAILAND') goldPct = Math.min(28, goldPct + 4);
  }
  const remPct = Math.max(5, 100 - cashBondPct - goldPct);
  const ddBotCap = directive.maxDrawdownCapPct <= 8 ? 10 : directive.maxDrawdownCapPct <= 14 ? 18 : 25;
  const focusBotBoost = directive.focus === 'CRYPTO' ? 1.2 : directive.focus === 'GOLD_MACRO' ? 0.75 : 1;
  const noOosSandboxMode = !directive.killSwitchActive && evoSurvivorsCount <= 0;
  const botSuspended =
    directive.killSwitchActive ||
    (noOosSandboxMode && (directive.riskMode === 'DEFENSIVE' || rawMetaConfidence < 40));
  const botPct = botSuspended
    ? 0
    : noOosSandboxMode
    ? Math.min(8, Math.max(4, Math.round(ddBotCap * 0.45)))
    : Math.min(ddBotCap, Math.max(5, Math.round(remPct * (rawMetaConfidence / 180) * focusBotBoost)));
  const coreEquityPct = Math.max(5, remPct - botPct);

  const focusInstruments: Record<CommanderFocus, { core: string; sat: string }> = {
    ALL: { core: 'SPY / หุ้นพื้นฐานแข็งแรง / กองทุนดัชนีโลก', sat: 'บอทยีน AI ที่ผ่าน OOS (BTC/SPY/QQQ)' },
    CRYPTO: { core: 'BTC Spot (DCA) / ETH', sat: 'บอทยีน AI บน IBIT / BTC / ETH' },
    US_EQUITY: { core: 'SPY / QQQ / หุ้น F-Score สูง', sat: 'บอทเทรดโมเมนตัมหุ้นสหรัฐฯ' },
    GOLD_MACRO: { core: 'ทองคำ 96.5% / GLD / พันธบัตร TLT', sat: 'บอทตามเทรนด์สินค้าโภคภัณฑ์ & ค่าเงิน' },
    THAILAND: { core: 'RMF / ThaiESG / หุ้นไทยปันผลสูง / DR', sat: 'ทองไทย 96.5% + พอร์ต Satellite กระจายเสี่ยง' },
  };

  const botRoleTh = directive.killSwitchActive
    ? 'ปิดสวิตช์ฉุกเฉิน 0% ตามคำสั่งผู้บัญชาการ'
    : botSuspended
    ? 'ระงับทุน 0% ชั่วคราว (ตั้งรับ DEFENSIVE / ความมั่นใจต่ำ และยังไม่มีสายพันธุ์ OOS)'
    : noOosSandboxMode
    ? 'โหมด Paper Sandbox (จำกัดขนาด 4–8% เพื่อเก็บสถิติจริงระหว่างรอสูตรผ่านด่าน OOS)'
    : 'รันเฉพาะสายพันธุ์ที่ผ่านด่าน Purged OOS + Meta-Labeling เท่านั้น';

  const allocations: AutonomousMlAllocation[] = [
    {
      bucketTh: 'แกนลงทุนระยะยาว (Core Growth)',
      targetPct: coreEquityPct,
      instruments: focusInstruments[directive.focus].core,
      roleTh: 'สร้างความมั่งคั่งทบต้นระยะยาวโดยไม่แกว่งตามข่าวรายวัน',
    },
    {
      bucketTh: 'ทองคำ & กันเงินเฟ้อ/สงคราม',
      targetPct: goldPct,
      instruments: 'ทองคำแท่ง 96.5% / GLD',
      roleTh: 'พยุงพอร์ตเมื่อความเสี่ยงภูมิรัฐศาสตร์ (GPR) หรือข่าวเก่ากดดันตลาด',
    },
    {
      bucketTh: 'เงินสด พันธบัตร & กระสุนรอช้อน',
      targetPct: cashBondPct,
      instruments: 'พันธบัตรรัฐบาล / ออมทรัพย์ดอกเบี้ยสูง / FCD',
      roleTh: `คุม Drawdown ไม่ให้เกินเพดาน -${directive.maxDrawdownCapPct}% และเตรียมซื้อตอนตลาดลดราคา`,
    },
    {
      bucketTh: 'พอร์ตเทรดอัตโนมัติ (ML Satellite)',
      targetPct: botPct,
      instruments: focusInstruments[directive.focus].sat,
      roleTh: botRoleTh,
    },
  ];

  const autoActionsTakenTh: string[] = [
    `ประเมินวงจรชีวิตข่าว ${newsReport.totalTracked} รายการ: แยกข่าวเก่าที่ยังมีฤทธิ์ ${newsReport.lingeringOverhangCount} เรื่องออกจากข่าวหมดอายุ ${newsReport.expiredCount} เรื่อง`,
    `สังเคราะห์ข้อมูลกองทุนจริง (DIX/GEX/GPR/OFR-FSI/COT/MVRV/Options) ได้คะแนน Smart Money ${alphaVault.smartMoneyScore}/100`,
    botSuspended && !directive.killSwitchActive
      ? 'ระงับทุนบอท ML 0% ชั่วคราว เนื่องจากโหมดตั้งรับและยังไม่พบสายพันธุ์ OOS'
      : noOosSandboxMode
      ? `ลดน้ำหนักบอทเข้าสู่ Paper Sandbox (${botPct}%) เพื่อทดสอบ Paper จริงระหว่างรอสายพันธุ์ OOS ใหม่`
      : conceptDriftStatus === 'HIGH_DRIFT'
      ? `ลดน้ำหนักบอทอัตโนมัติเหลือ ${botPct}% เนื่องจากตรวจพบ Concept Drift / PBO สูง`
      : `ปรับสัดส่วนพอร์ตอัตโนมัติตามคำสั่งผู้บัญชาการ (${directive.riskMode} · โฟกัส ${directive.focus})`,
  ];

  const executiveVerdictTh =
    `ระบบ ML อัตโนมัติประเมินภาพรวมอยู่ในโหมด "${recommendedStanceTh}" ` +
    `(คะแนน Smart Money ${alphaVault.smartMoneyScore}/100 · แรงกดทับข่าวเก่า ${newsReport.overhangPressureScore}/100 · ความมั่นใจ Meta-Labeling ${rawMetaConfidence}%) — ` +
    `แนะนำคงเงินสด/พันธบัตร ${cashBondPct}% ทองคำ ${goldPct}% ลงทุนระยะยาว ${coreEquityPct}% และ${
      botPct === 0
        ? 'ระงับการจัดสรรเงินให้บอท (0%)'
        : noOosSandboxMode
        ? `จัดสรร Sandbox Paper จำกัดความเสี่ยง ${botPct}%`
        : `จัดสรรให้บอทที่ผ่านด่าน OOS เพียง ${botPct}%`
    }`;

  const overhangConditionTh =
    newsReport.overhangPressureScore >= 35
      ? `(1) ข่าวเก่า Overhang คลี่คลายจนแรงกดทับลดต่ำกว่า 35/100 (ปัจจุบัน ${newsReport.overhangPressureScore}/100)`
      : newsReport.overhangPressureScore >= 15
      ? `(1) ข่าวเก่า Overhang แรงขึ้นเกิน 40/100 หรือซาลงเหลือ <10/100 (ปัจจุบัน ${newsReport.overhangPressureScore}/100)`
      : `(1) มีข่าวเชิงโครงสร้าง/ความตึงเครียดใหม่ดันแรงกดทับเกิน 35/100 (ปัจจุบัน ${newsReport.overhangPressureScore}/100)`;

  const invalidationRuleTh =
    `ระบบจะปรับแผนใหม่อัตโนมัติทันทีหาก: ${overhangConditionTh}, ` +
    `(2) ${(alphaVault.gexUsdM ?? 0) < 0 ? 'Dealer GEX พลิกกลับเป็นบวก' : 'Dealer GEX พลิกเป็นลบ'}พร้อม VIX ${vix >= 18 ? '< 18' : '> 24'}, ` +
    `หรือ (3) Drawdown พอร์ตแตะ -${directive.maxDrawdownCapPct}%`;

  const agents: MultiAgentOpinion[] = [
    {
      agent: 'BULL_AGENT',
      nameTh: 'ตัวแทนฝั่งโอกาส (Bull Agent)',
      stance: bullScore >= 60 ? 'BUY' : 'HOLD',
      confidencePct: bullScore,
      rationaleTh: 'มองหาโซนมูลค่าถูกจากความกลัวสุดขีด แรงแอบเก็บ Dark Pool และสายพันธุ์ AI ที่รอดด่าน OOS',
      keySignals: bullSignals,
    },
    {
      agent: 'BEAR_AGENT',
      nameTh: 'ตัวแทนฝั่งความเสี่ยง (Bear Agent)',
      stance: bearScore >= 68 ? 'HEDGE' : 'REDUCE',
      confidencePct: bearScore,
      rationaleTh: 'จับตาข่าวเก่าที่ยังไม่จบ แรงเหวี่ยง Negative Gamma และกับดักสูตรที่ฟิตอดีตหลอก',
      keySignals: bearSignals,
    },
    {
      agent: 'RISK_OFFICER',
      nameTh: 'ผู้คุมความเสี่ยง (Meta-Labeling Risk Officer)',
      stance: directive.killSwitchActive || bearScore > bullScore + 12 ? 'REDUCE' : 'HOLD',
      confidencePct: rawMetaConfidence,
      rationaleTh: 'คุมเพดานขาดทุนตามทิศทางที่คุณกำหนด กรองสัญญาณปลอม และจัดสรรสัดส่วนเงิน 4 ถังอัตโนมัติ',
      keySignals: riskSignals,
    },
  ];

  const ts = new Date().toISOString();
  const auditHash = simpleDeterministicHash(
    `${input.prevAuditHash || 'GENESIS'}|${input.cycleId}|${ts}|${recommendedStance}|${rawMetaConfidence}|${alphaVault.smartMoneyScore}`
  );

  return {
    cycleId: input.cycleId,
    ts,
    trigger: input.trigger,
    directiveSnapshot: { ...directive },
    regimeLabelTh,
    metaLabelConfidencePct: rawMetaConfidence,
    conceptDriftStatus,
    recommendedStance,
    recommendedStanceTh,
    executiveVerdictTh,
    invalidationRuleTh,
    smartMoneyScore: alphaVault.smartMoneyScore,
    overhangPressureScore: newsReport.overhangPressureScore,
    agents,
    allocations,
    autoActionsTakenTh,
    auditHash,
  };
}

// ==================== FINMEM LAYERED EPISODIC MEMORY ====================
export interface FinMemEpisode {
  id: string;
  ts: string;
  regimeCode: string;
  vix: number;
  fearGreed: number;
  drawdownPct: number;
  actionTakenTh: string;
  outcomeSummaryTh: string;
  pnlDeltaPct: number;
}

export function createFinMemEpisode(params: {
  regimeCode: string;
  vix: number;
  fearGreed: number;
  drawdownPct: number;
  actionTakenTh: string;
  outcomeSummaryTh: string;
  pnlDeltaPct: number;
  ts?: string;
}): FinMemEpisode {
  const ts = params.ts || new Date().toISOString();
  const id = `mem_${simpleDeterministicHash(`${ts}|${params.regimeCode}|${params.actionTakenTh}`)}`;
  return {
    id,
    ts,
    regimeCode: params.regimeCode,
    vix: Number(params.vix.toFixed(1)),
    fearGreed: Math.round(params.fearGreed),
    drawdownPct: Number(params.drawdownPct.toFixed(2)),
    actionTakenTh: params.actionTakenTh,
    outcomeSummaryTh: params.outcomeSummaryTh,
    pnlDeltaPct: Number(params.pnlDeltaPct.toFixed(2)),
  };
}

export function retrieveSimilarFinMemEpisodes(
  current: { vix: number; fearGreed: number; drawdownPct: number; regimeCode?: string },
  episodes: FinMemEpisode[],
  topK = 3
): Array<FinMemEpisode & { similarityPct: number }> {
  return episodes
    .map((ep) => {
      const dv = (ep.vix - current.vix) / 10;
      const df = (ep.fearGreed - current.fearGreed) / 25;
      const dd = (ep.drawdownPct - current.drawdownPct) / 6;
      const regimePenalty = current.regimeCode && ep.regimeCode !== current.regimeCode ? 0.45 : 0;
      const dist = Math.sqrt(dv * dv + df * df + dd * dd + regimePenalty);
      const similarityPct = Math.round(Math.max(10, Math.min(99, 100 * Math.exp(-0.55 * dist))));
      return { ...ep, similarityPct };
    })
    .sort((a, b) => b.similarityPct - a.similarityPct)
    .slice(0, Math.max(1, topK));
}

