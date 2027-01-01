/**
 * ALINA Auto Guard, Rumor Impact Replay & Auto Portfolio X-Ray Engine
 * Pure, zero-I/O TypeScript module for 100% deterministic unit testing.
 */
import type { ClassifiedNewsItem } from './omegaEngine.ts';
import type { NewsVerificationStatus } from './newsFactCheck.ts';

// ==================== 1. AUTO ALERT WATCHDOG ====================

export type AutoAlertRuleType =
  | 'PRICE_BELOW'
  | 'PRICE_ABOVE'
  | 'CHANGE_24H_DROP'
  | 'VIX_ABOVE'
  | 'FNG_BELOW'
  | 'FNG_ABOVE'
  | 'RUMOR_KEYWORD';

export type AutoAlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface AutoAlertRule {
  id: string;
  labelTh: string;
  type: AutoAlertRuleType;
  symbol?: string; // e.g., BTC, ETH, GOLD, SPY
  threshold?: number; // price, %, VIX, or F&G score
  keyword?: string; // for RUMOR_KEYWORD
  severity: AutoAlertSeverity;
  enabled: boolean;
  isBuiltInAuto: boolean;
  createdUtc: string;
}

export interface TriggeredAutoAlert {
  id: string;
  ruleId: string;
  ruleLabelTh: string;
  severity: AutoAlertSeverity;
  titleTh: string;
  detailTh: string;
  metricValue?: string;
  symbol?: string;
  triggeredUtc: string;
  acknowledged: boolean;
  autoBotPaused?: boolean;
}

export interface AutoGuardState {
  updatedUtc: string;
  autoEnabled: boolean;
  autoPauseBotOnCritical: boolean;
  lastScanUtc: string;
  totalScans: number;
  rules: AutoAlertRule[];
  alerts: TriggeredAutoAlert[];
}

export interface AutoGuardMarketSnapshot {
  quotes: Record<string, { price?: number; chg_pct?: number }>;
  vix?: number | null;
  fearGreed?: number | null;
  newsItems: ClassifiedNewsItem[];
  nowIso?: string;
}

export function createDefaultAutoGuardState(nowIso = new Date().toISOString()): AutoGuardState {
  return {
    updatedUtc: nowIso,
    autoEnabled: true,
    autoPauseBotOnCritical: true,
    lastScanUtc: nowIso,
    totalScans: 0,
    rules: [
      {
        id: 'auto_btc_drop',
        labelTh: 'BTC ร่วงแรงเกิน -5% ใน 24 ชม.',
        type: 'CHANGE_24H_DROP',
        symbol: 'BTC',
        threshold: -5,
        severity: 'CRITICAL',
        enabled: true,
        isBuiltInAuto: true,
        createdUtc: nowIso,
      },
      {
        id: 'auto_vix_spike',
        labelTh: 'ดัชนีความกลัว VIX พุ่งเกิน 25',
        type: 'VIX_ABOVE',
        threshold: 25,
        severity: 'WARNING',
        enabled: true,
        isBuiltInAuto: true,
        createdUtc: nowIso,
      },
      {
        id: 'auto_fng_extreme_fear',
        labelTh: 'อารมณ์ตลาดกลัวสุดขีด (Fear & Greed ≤ 15)',
        type: 'FNG_BELOW',
        threshold: 15,
        severity: 'INFO',
        enabled: true,
        isBuiltInAuto: true,
        createdUtc: nowIso,
      },
      {
        id: 'auto_rumor_crypto_security',
        labelTh: 'จับข่าวลือ/คำปฏิเสธด้านควอนตัม แฮก หรือข่าวปั่นคริปโต',
        type: 'RUMOR_KEYWORD',
        keyword: 'quantum|hack|breach|rumor|denies|depeg|insolvent|fud|sec',
        severity: 'WARNING',
        enabled: true,
        isBuiltInAuto: true,
        createdUtc: nowIso,
      },
    ],
    alerts: [],
  };
}

function stableAlertKey(ruleId: string, discriminator: string): string {
  const clean = `${ruleId}_${discriminator}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 64);
  return `alrt_${clean}`;
}

export function evaluateAutoGuardRules(
  state: AutoGuardState,
  snap: AutoGuardMarketSnapshot
): {
  nextState: AutoGuardState;
  newlyTriggered: TriggeredAutoAlert[];
  shouldAutoPauseBot: boolean;
} {
  const nowIso = snap.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const dayTag = nowIso.slice(0, 10);

  if (!state.autoEnabled) {
    return {
      nextState: { ...state, lastScanUtc: nowIso },
      newlyTriggered: [],
      shouldAutoPauseBot: false,
    };
  }

  const existingIds = new Set(state.alerts.map((a) => a.id));
  const newlyTriggered: TriggeredAutoAlert[] = [];

  for (const rule of state.rules) {
    if (!rule.enabled) continue;

    if (rule.type === 'PRICE_BELOW' && rule.symbol && Number.isFinite(rule.threshold)) {
      const px = snap.quotes[rule.symbol]?.price;
      if (typeof px === 'number' && Number.isFinite(px) && px > 0 && px <= rule.threshold!) {
        const id = stableAlertKey(rule.id, dayTag);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: rule.severity,
            symbol: rule.symbol,
            titleTh: `${rule.symbol} แตะต่ำกว่าแนวเฝ้าระวัง $${rule.threshold!.toLocaleString('en-US')}`,
            detailTh: `ราคาสด ${rule.symbol} อยู่ที่ $${px.toLocaleString('en-US', { maximumFractionDigits: 2 })} ต่ำกว่าเกณฑ์ $${rule.threshold!.toLocaleString('en-US')} ที่ตั้งไว้`,
            metricValue: `$${px.toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    } else if (rule.type === 'PRICE_ABOVE' && rule.symbol && Number.isFinite(rule.threshold)) {
      const px = snap.quotes[rule.symbol]?.price;
      if (typeof px === 'number' && Number.isFinite(px) && px >= rule.threshold!) {
        const id = stableAlertKey(rule.id, dayTag);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: rule.severity,
            symbol: rule.symbol,
            titleTh: `${rule.symbol} ทะลุแนวต้านเป้าหมาย $${rule.threshold!.toLocaleString('en-US')}`,
            detailTh: `ราคาสด ${rule.symbol} อยู่ที่ $${px.toLocaleString('en-US', { maximumFractionDigits: 2 })} สูงกว่าเกณฑ์ $${rule.threshold!.toLocaleString('en-US')}`,
            metricValue: `$${px.toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    } else if (rule.type === 'CHANGE_24H_DROP' && rule.symbol && Number.isFinite(rule.threshold)) {
      const q = snap.quotes[rule.symbol];
      const chg = q?.chg_pct;
      if (typeof chg === 'number' && Number.isFinite(chg) && chg <= rule.threshold!) {
        const id = stableAlertKey(rule.id, dayTag);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: rule.severity,
            symbol: rule.symbol,
            titleTh: `เตือนแรงเทขาย: ${rule.symbol} ร่วง ${chg.toFixed(2)}% ใน 24 ชม.`,
            detailTh: `ราคา ${rule.symbol} ปรับลงแรงเกินเกณฑ์ ${rule.threshold}% — ระวังแรงเหวี่ยงกวาด Stop-Loss และตรวจสอบข่าวต้นเหตุก่อนช้อน`,
            metricValue: `${chg.toFixed(2)}%`,
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    } else if (rule.type === 'VIX_ABOVE' && Number.isFinite(rule.threshold)) {
      const vix = snap.vix;
      if (typeof vix === 'number' && Number.isFinite(vix) && vix >= rule.threshold!) {
        const id = stableAlertKey(rule.id, dayTag);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: vix >= 30 ? 'CRITICAL' : rule.severity,
            symbol: 'VIX',
            titleTh: `ความผันผวนโลกพุ่ง: VIX อยู่ที่ ${vix.toFixed(1)}`,
            detailTh: `ดัชนี VIX สูงกว่าเกณฑ์ ${rule.threshold} บ่งชี้ภาวะตลาดตึงเครียด ควรลดขนาดไม้และกันเงินสดเพิ่ม`,
            metricValue: `VIX ${vix.toFixed(1)}`,
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    } else if (rule.type === 'FNG_BELOW' && Number.isFinite(rule.threshold)) {
      const fng = snap.fearGreed;
      if (typeof fng === 'number' && Number.isFinite(fng) && fng <= rule.threshold!) {
        const id = stableAlertKey(rule.id, dayTag);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: rule.severity,
            symbol: 'F&G',
            titleTh: `โซนกลัวสุดขีด (Fear & Greed ${fng}/100)`,
            detailTh: `ตลาดเข้าสู่ภาวะแพนิกหนัก (≤ ${rule.threshold}) — ห้ามใช้ Leverage สูง แต่เริ่มเข้าใกล้โซนทยอยแบ่งไม้สะสมของดี`,
            metricValue: `${fng}/100`,
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    } else if (rule.type === 'FNG_ABOVE' && Number.isFinite(rule.threshold)) {
      const fng = snap.fearGreed;
      if (typeof fng === 'number' && Number.isFinite(fng) && fng >= rule.threshold!) {
        const id = stableAlertKey(rule.id, dayTag);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: rule.severity,
            symbol: 'F&G',
            titleTh: `โซนโลภจัด (Fear & Greed ${fng}/100)`,
            detailTh: `ความโลภสูงเกินเกณฑ์ ${rule.threshold} เสี่ยงแรงเทขายทำกำไรฉับพลัน ควรเลี่ยงการไล่ราคา`,
            metricValue: `${fng}/100`,
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    } else if (rule.type === 'RUMOR_KEYWORD') {
      const keywords = String(rule.keyword || '')
        .split('|')
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length >= 2);
      const matchingNews = snap.newsItems.filter((n) => {
        const isRumor =
          n.verificationStatus === 'UNVERIFIED_RUMOR' ||
          n.verificationStatus === 'DEBUNKED_DENIED';
        const isFresh = n.ageHours <= 72;
        if (!isFresh) return false;
        const lower = n.title.toLowerCase();
        const kwMatch = keywords.length === 0 || keywords.some((k) => lower.includes(k));
        return isRumor && kwMatch;
      });
      for (const hit of matchingNews.slice(0, 2)) {
        const id = stableAlertKey(rule.id, hit.id);
        if (!existingIds.has(id)) {
          newlyTriggered.push({
            id,
            ruleId: rule.id,
            ruleLabelTh: rule.labelTh,
            severity: rule.severity,
            symbol: hit.affectedAssets[0] || 'BTC',
            titleTh: `[${hit.verificationLabelTh}] ${hit.title.slice(0, 110)}`,
            detailTh: `ตรวจพบจาก ${hit.source} (${hit.affectedAssets.join(', ')}) — ${hit.factCheckNoteTh}`,
            metricValue: hit.affectedAssets[0] || 'MARKET',
            triggeredUtc: nowIso,
            acknowledged: false,
          });
          existingIds.add(id);
        }
      }
    }
  }

  const shouldAutoPauseBot =
    state.autoPauseBotOnCritical &&
    newlyTriggered.some((a) => a.severity === 'CRITICAL');

  if (shouldAutoPauseBot) {
    for (const a of newlyTriggered) {
      if (a.severity === 'CRITICAL') a.autoBotPaused = true;
    }
  }

  // Keep newest 40 alerts, drop very old acknowledged alerts (> 14 days)
  const merged = [...newlyTriggered, ...state.alerts]
    .filter((a) => {
      const ts = Date.parse(a.triggeredUtc);
      return !Number.isFinite(ts) || nowMs - ts < 14 * 24 * 3600_000;
    })
    .slice(0, 40);

  return {
    nextState: {
      ...state,
      updatedUtc: nowIso,
      lastScanUtc: nowIso,
      totalScans: state.totalScans + 1,
      alerts: merged,
    },
    newlyTriggered,
    shouldAutoPauseBot,
  };
}

// ==================== 2. AUTO RUMOR IMPACT REPLAY LEDGER ====================

export type RumorOutcomeCode =
  | 'TRACKING_LIVE'
  | 'NO_MAJOR_IMPACT'
  | 'FUD_DUMP_ACTIVE'
  | 'PANIC_DIP_REBOUND'
  | 'BULLISH_SURGE';

export interface RumorReplayEntry {
  id: string;
  headline: string;
  source: string;
  verdict: NewsVerificationStatus;
  verdictLabelTh: string;
  origin: 'AUTO_FEED' | 'USER_FACT_CHECK';
  primaryAsset: string; // BTC, ETH, SPY, GOLD
  detectedUtc: string;
  priceAtDetectUsd: number;
  latestPriceUsd: number;
  moveNowPct: number;
  move1hPct: number | null;
  move24hPct: number | null;
  move7dPct: number | null;
  minMoveObservedPct: number;
  maxMoveObservedPct: number;
  outcomeCode: RumorOutcomeCode;
  outcomeLabelTh: string;
  link?: string;
}

export interface RumorReplayStats {
  totalTracked: number;
  debunkedOrRumorCount: number;
  avgMoveNowPct: number;
  fakeOutOrMutedPct: number; // % of rumors where market barely moved or rebounded after dip
  summaryTh: string;
}

export interface RumorReplayLedger {
  updatedUtc: string;
  entries: RumorReplayEntry[];
  stats: RumorReplayStats;
}

export function createEmptyRumorReplayLedger(nowIso = new Date().toISOString()): RumorReplayLedger {
  return {
    updatedUtc: nowIso,
    entries: [],
    stats: {
      totalTracked: 0,
      debunkedOrRumorCount: 0,
      avgMoveNowPct: 0,
      fakeOutOrMutedPct: 0,
      summaryTh: 'กำลังสะสมสถิติราคาเทียบกับข่าวลือและคำปฏิเสธจากฟีดสดอัตโนมัติ',
    },
  };
}

function pickPrimaryAssetForHeadline(text: string, fallbackAssets?: string[]): string {
  if (fallbackAssets && fallbackAssets.length > 0) {
    const first = fallbackAssets[0];
    if (['BTC', 'ETH', 'GOLD', 'SPY', 'QQQ', 'NVDA', 'SOL'].includes(first)) return first;
  }
  const lower = text.toLowerCase();
  if (/bitcoin|\bbtc\b|บิตคอยน์|satoshi|secp256k1|usdt|tether|binance|crypto/.test(lower)) return 'BTC';
  if (/ethereum|\beth\b|lido|validator|vitalik/.test(lower)) return 'ETH';
  if (/gold|xau|ทอง/.test(lower)) return 'GOLD';
  if (/nvidia|nvda|ai chip|openai/.test(lower)) return 'BTC';
  return 'SPY';
}

function classifyRumorOutcome(entry: {
  elapsedHours: number;
  moveNowPct: number;
  minMoveObservedPct: number;
}): { code: RumorOutcomeCode; labelTh: string } {
  const { elapsedHours, moveNowPct, minMoveObservedPct } = entry;
  if (minMoveObservedPct <= -2.0 && moveNowPct >= minMoveObservedPct + 1.5 && moveNowPct > -1.0) {
    return {
      code: 'PANIC_DIP_REBOUND',
      labelTh: 'ทุบหลอกแล้วดีดกลับ (Fake-out)',
    };
  }
  if (moveNowPct <= -2.0) {
    return {
      code: 'FUD_DUMP_ACTIVE',
      labelTh: 'แรงขายกดราคาต่อเนื่อง',
    };
  }
  if (moveNowPct >= 2.0) {
    return {
      code: 'BULLISH_SURGE',
      labelTh: 'ตลาดสวนขึ้น/รับข่าวบวก',
    };
  }
  if (elapsedHours >= 1) {
    return {
      code: 'NO_MAJOR_IMPACT',
      labelTh: 'ตลาดนิ่ง / ไม่หลงกลข่าวลือ',
    };
  }
  return {
    code: 'TRACKING_LIVE',
    labelTh: 'กำลังเก็บราคาสด (Auto)',
  };
}

function stableEntryId(headline: string): string {
  let h = 2166136261;
  const s = headline.trim().toLowerCase().slice(0, 120);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `rr_${(h >>> 0).toString(16)}`;
}

export function updateRumorReplayLedger(params: {
  ledger: RumorReplayLedger;
  quotes: Record<string, { price?: number }>;
  newsItems?: ClassifiedNewsItem[];
  manualRecord?: {
    headline: string;
    source: string;
    verdict: NewsVerificationStatus;
    verdictLabelTh: string;
    link?: string;
  };
  nowIso?: string;
}): RumorReplayLedger {
  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const map = new Map<string, RumorReplayEntry>();
  for (const e of params.ledger.entries) {
    map.set(e.id, { ...e });
  }

  const getPrice = (sym: string): number => {
    const px = params.quotes[sym]?.price ?? params.quotes.BTC?.price ?? params.quotes.SPY?.price ?? 0;
    return typeof px === 'number' && Number.isFinite(px) && px > 0 ? px : 0;
  };

  // 1. Auto-capture rumor/debunk items from live news feed
  for (const n of params.newsItems || []) {
    if (n.verificationStatus !== 'UNVERIFIED_RUMOR' && n.verificationStatus !== 'DEBUNKED_DENIED') {
      continue;
    }
    const id = stableEntryId(n.title);
    if (map.has(id)) continue;
    const primaryAsset = pickPrimaryAssetForHeadline(n.title, n.affectedAssets);
    const px = getPrice(primaryAsset);
    if (px <= 0) continue;
    map.set(id, {
      id,
      headline: n.title,
      source: n.source,
      verdict: n.verificationStatus,
      verdictLabelTh: n.verificationLabelTh,
      origin: 'AUTO_FEED',
      primaryAsset,
      detectedUtc: nowIso,
      priceAtDetectUsd: px,
      latestPriceUsd: px,
      moveNowPct: 0,
      move1hPct: null,
      move24hPct: null,
      move7dPct: null,
      minMoveObservedPct: 0,
      maxMoveObservedPct: 0,
      outcomeCode: 'TRACKING_LIVE',
      outcomeLabelTh: 'กำลังเก็บราคาสด (Auto)',
      link: n.link,
    });
  }

  // 2. Auto-capture claims checked by user in Rumor Fact-Checker
  if (params.manualRecord && params.manualRecord.headline.trim().length >= 4) {
    const m = params.manualRecord;
    const id = stableEntryId(m.headline);
    if (!map.has(id)) {
      const primaryAsset = pickPrimaryAssetForHeadline(m.headline);
      const px = getPrice(primaryAsset);
      if (px > 0) {
        map.set(id, {
          id,
          headline: m.headline.trim(),
          source: m.source,
          verdict: m.verdict,
          verdictLabelTh: m.verdictLabelTh,
          origin: 'USER_FACT_CHECK',
          primaryAsset,
          detectedUtc: nowIso,
          priceAtDetectUsd: px,
          latestPriceUsd: px,
          moveNowPct: 0,
          move1hPct: null,
          move24hPct: null,
          move7dPct: null,
          minMoveObservedPct: 0,
          maxMoveObservedPct: 0,
          outcomeCode: 'TRACKING_LIVE',
          outcomeLabelTh: 'กำลังเก็บราคาสด (Auto)',
          link: m.link,
        });
      }
    }
  }

  // 3. Auto-grade every tracked entry against current live quotes
  const entries = Array.from(map.values())
    .map((entry) => {
      const livePx = getPrice(entry.primaryAsset) || entry.latestPriceUsd;
      const basePx = entry.priceAtDetectUsd > 0 ? entry.priceAtDetectUsd : livePx;
      const moveNowPct =
        basePx > 0 ? Number((((livePx - basePx) / basePx) * 100).toFixed(2)) : 0;
      const detectedMs = Date.parse(entry.detectedUtc) || nowMs;
      const elapsedHours = Math.max(0, (nowMs - detectedMs) / 3600_000);

      const move1hPct = entry.move1hPct !== null ? entry.move1hPct : elapsedHours >= 1 ? moveNowPct : null;
      const move24hPct = entry.move24hPct !== null ? entry.move24hPct : elapsedHours >= 24 ? moveNowPct : null;
      const move7dPct = entry.move7dPct !== null ? entry.move7dPct : elapsedHours >= 168 ? moveNowPct : null;
      const minMoveObservedPct = Number(Math.min(entry.minMoveObservedPct, moveNowPct).toFixed(2));
      const maxMoveObservedPct = Number(Math.max(entry.maxMoveObservedPct, moveNowPct).toFixed(2));

      const outcome = classifyRumorOutcome({ elapsedHours, moveNowPct, minMoveObservedPct });

      return {
        ...entry,
        latestPriceUsd: livePx,
        moveNowPct,
        move1hPct,
        move24hPct,
        move7dPct,
        minMoveObservedPct,
        maxMoveObservedPct,
        outcomeCode: outcome.code,
        outcomeLabelTh: outcome.labelTh,
      };
    })
    .sort((a, b) => Date.parse(b.detectedUtc) - Date.parse(a.detectedUtc))
    .slice(0, 50);

  const totalTracked = entries.length;
  const debunkedOrRumorCount = entries.filter(
    (e) => e.verdict === 'DEBUNKED_DENIED' || e.verdict === 'UNVERIFIED_RUMOR'
  ).length;
  const avgMoveNowPct =
    totalTracked > 0
      ? Number((entries.reduce((s, e) => s + e.moveNowPct, 0) / totalTracked).toFixed(2))
      : 0;
  const mutedOrRebound = entries.filter(
    (e) => e.outcomeCode === 'PANIC_DIP_REBOUND' || e.outcomeCode === 'NO_MAJOR_IMPACT'
  ).length;
  const fakeOutOrMutedPct = totalTracked > 0 ? Math.round((mutedOrRebound / totalTracked) * 100) : 0;

  const summaryTh =
    totalTracked > 0
      ? `ระบบบันทึกอัตโนมัติแล้ว ${totalTracked} เหตุการณ์ (ข่าวลือ/ถูกปฏิเสธ ${debunkedOrRumorCount} เรื่อง) · ราคาขยับเฉลี่ย ${avgMoveNowPct >= 0 ? '+' : ''}${avgMoveNowPct.toFixed(2)}%`
      : 'ระบบพร้อมบันทึกข่าวลือและราคาอัตโนมัติทันทีที่มีข่าวลือใหม่หรือเมื่อคุณกดตรวจข่าว';

  return {
    updatedUtc: nowIso,
    entries,
    stats: {
      totalTracked,
      debunkedOrRumorCount,
      avgMoveNowPct,
      fakeOutOrMutedPct,
      summaryTh,
    },
  };
}

// ==================== 3. AUTO PORTFOLIO X-RAY & STRESS CHECK ====================

export type PortfolioBucketId = 'us_equity' | 'thai_equity' | 'gold' | 'crypto' | 'cash_bond';

export interface PortfolioXRayInput {
  usEquityAmount: number;
  thaiEquityAmount: number;
  goldAmount: number;
  cryptoAmount: number;
  cashBondAmount: number;
  regimeCode?: string; // TREND_BULL | TREND_BEAR | VOLATILE_SHOCK | RANGE_CHOP
  vix?: number | null;
}

export interface CrisisStressProjection {
  id: string;
  nameTh: string;
  periodLabel: string;
  portfolioDrawdownPct: number;
  estimatedLossAmount: number;
  remainingAmount: number;
  survivabilityTh: string;
}

export interface RebalanceActionRow {
  bucket: PortfolioBucketId;
  labelTh: string;
  currentPct: number;
  targetPct: number;
  deltaPct: number;
  deltaAmount: number;
  actionTh: string;
}

export interface PortfolioXRayReport {
  totalAmount: number;
  healthScore: number; // 0..100
  gradeLabelTh: string;
  gradeTone: 'emerald' | 'amber' | 'rose';
  regimeAdviceTh: string;
  weights: Record<PortfolioBucketId, number>;
  warningsTh: string[];
  strengthsTh: string[];
  stressScenarios: CrisisStressProjection[];
  rebalancePlan: RebalanceActionRow[];
}

const BUCKET_LABELS_TH: Record<PortfolioBucketId, string> = {
  us_equity: 'หุ้นสหรัฐฯ / โลก (SPY/QQQ)',
  thai_equity: 'หุ้นไทย (SET / กองทุนไทย)',
  gold: 'ทองคำ (Gold 96.5% / Spot)',
  crypto: 'คริปโต (BTC / ETH / Alt)',
  cash_bond: 'เงินสด / พันธบัตรระยะสั้น',
};

// Historical empirical peak-to-trough stress shocks per asset class
const HISTORICAL_SHOCKS: Array<{
  id: string;
  nameTh: string;
  periodLabel: string;
  shocks: Record<PortfolioBucketId, number>;
}> = [
  {
    id: 'gfc_2008',
    nameTh: 'วิกฤตแฮมเบอร์เกอร์ (2008 GFC)',
    periodLabel: '2008–2009',
    shocks: { us_equity: -0.51, thai_equity: -0.54, gold: +0.05, crypto: -0.75, cash_bond: +0.02 },
  },
  {
    id: 'covid_2020',
    nameTh: 'โควิดช็อกฉับพลัน (2020 Crash)',
    periodLabel: 'มี.ค. 2020',
    shocks: { us_equity: -0.34, thai_equity: -0.36, gold: -0.04, crypto: -0.52, cash_bond: +0.01 },
  },
  {
    id: 'rates_2022',
    nameTh: 'ตลาดหมีดอกเบี้ยขาขึ้น (2022 Bear)',
    periodLabel: '2022',
    shocks: { us_equity: -0.25, thai_equity: -0.11, gold: -0.01, crypto: -0.64, cash_bond: +0.02 },
  },
  {
    id: 'crypto_winter',
    nameTh: 'คริปโตหน้าหนาว (-65% + หุ้นย่อ)',
    periodLabel: 'Shock จำลอง',
    shocks: { us_equity: -0.15, thai_equity: -0.10, gold: +0.06, crypto: -0.65, cash_bond: +0.02 },
  },
];

function getRegimeTargetWeights(
  regimeCode?: string,
  vix?: number | null
): { targets: Record<PortfolioBucketId, number>; adviceTh: string } {
  const highStress = (typeof vix === 'number' && vix >= 25) || regimeCode === 'VOLATILE_SHOCK';
  if (highStress) {
    return {
      targets: { us_equity: 20, thai_equity: 10, gold: 25, crypto: 5, cash_bond: 40 },
      adviceTh:
        'สภาวะผันผวนแรง/ช็อก — ระบบปรับเป้าระมัดระวังอัตโนมัติ (ถือเงินสด+ทองคำรวม 65% ลดคริปโตเหลือ 5%)',
    };
  }
  if (regimeCode === 'TREND_BEAR') {
    return {
      targets: { us_equity: 25, thai_equity: 10, gold: 25, crypto: 10, cash_bond: 30 },
      adviceTh:
        'ตลาดหลักฝั่งขาลง (Trend Bear) — เน้นกันกระแทกด้วยเงินสด 30% + ทองคำ 25% และคุมคริปโตไม่เกิน 10%',
    };
  }
  if (regimeCode === 'TREND_BULL') {
    return {
      targets: { us_equity: 40, thai_equity: 10, gold: 15, crypto: 20, cash_bond: 15 },
      adviceTh:
        'ตลาดขาขึ้นชัดเจน (Trend Bull) — ให้น้ำหนักสินทรัพย์เติบโต (หุ้น+คริปโต 60%) พร้อมกันชนทองคำและเงินสด 30%',
    };
  }
  return {
    targets: { us_equity: 30, thai_equity: 10, gold: 20, crypto: 15, cash_bond: 25 },
    adviceTh:
      'ตลาดแกว่งออกข้าง — จัดพอร์ตสมดุลทุกสภาพอากาศ (หุ้น 40% / ทองคำ 20% / คริปโต 15% / เงินสด 25%)',
  };
}

export function computePortfolioXRay(input: PortfolioXRayInput): PortfolioXRayReport {
  const clean = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const amounts: Record<PortfolioBucketId, number> = {
    us_equity: clean(input.usEquityAmount),
    thai_equity: clean(input.thaiEquityAmount),
    gold: clean(input.goldAmount),
    crypto: clean(input.cryptoAmount),
    cash_bond: clean(input.cashBondAmount),
  };

  const totalAmount = Object.values(amounts).reduce((a, b) => a + b, 0);
  const safeTotal = totalAmount > 0 ? totalAmount : 1;

  const weights: Record<PortfolioBucketId, number> = {
    us_equity: Number(((amounts.us_equity / safeTotal) * 100).toFixed(1)),
    thai_equity: Number(((amounts.thai_equity / safeTotal) * 100).toFixed(1)),
    gold: Number(((amounts.gold / safeTotal) * 100).toFixed(1)),
    crypto: Number(((amounts.crypto / safeTotal) * 100).toFixed(1)),
    cash_bond: Number(((amounts.cash_bond / safeTotal) * 100).toFixed(1)),
  };

  const { targets, adviceTh } = getRegimeTargetWeights(input.regimeCode, input.vix);

  const warningsTh: string[] = [];
  const strengthsTh: string[] = [];
  let score = 84;

  // Risk & diversification diagnostics
  const maxSingleWeight = Math.max(...Object.values(weights));
  if (totalAmount <= 0) {
    score = 50;
    warningsTh.push('ยังไม่มียอดสินทรัพย์สำหรับวิเคราะห์ กรุณาใส่จำนวนเงินอย่างน้อย 1 หมวด');
  } else {
    if (weights.crypto > 35) {
      score -= 22;
      warningsTh.push(
        `คริปโตสูงถึง ${weights.crypto}% เสี่ยงพอร์ตติดลบเกิน -25% หากเจอข่าวลือหรือตลาดหมีคริปโต`
      );
    } else if (weights.crypto > 20 && (input.regimeCode === 'TREND_BEAR' || (input.vix ?? 0) >= 22)) {
      score -= 12;
      warningsTh.push(
        `ถือคริปโต ${weights.crypto}% ในช่วงตลาดขาลง/VIX สูง — ควรทยอยลดน้ำหนักหรือกันเงินสดเพิ่ม`
      );
    }

    if (maxSingleWeight >= 65 && weights.cash_bond < 65) {
      score -= 18;
      warningsTh.push(`พอร์ตกระจุกตัวในสินทรัพย์เดียวถึง ${maxSingleWeight}% ขาดการกระจายความเสี่ยง`);
    }

    const safeHavenPct = weights.gold + weights.cash_bond;
    if (safeHavenPct < 15) {
      score -= 16;
      warningsTh.push(
        `เกราะป้องกัน (ทองคำ + เงินสด) มีเพียง ${safeHavenPct.toFixed(1)}% หากตลาดพังจะไม่มีกระสุนไว้ช้อนของถูก`
      );
    } else if (safeHavenPct >= 25 && safeHavenPct <= 65) {
      score += 6;
      strengthsTh.push(
        `มีเกราะทองคำ + เงินสดรวม ${safeHavenPct.toFixed(1)}% ช่วยลดแรงกระแทกและมีกระสุนรับวิกฤต`
      );
    }

    if (weights.cash_bond >= 80) {
      score -= 10;
      warningsTh.push(
        `ถือเงินสดสูงถึง ${weights.cash_bond}% ปลอดภัยจากตลาดร่วงแต่เสี่ยงแพ้เงินเฟ้อระยะยาว`
      );
    }

    const activeBuckets = Object.values(weights).filter((w) => w >= 5).length;
    if (activeBuckets >= 3) {
      score += 6;
      strengthsTh.push(`กระจายการลงทุนครบ ${activeBuckets} กลุ่มสินทรัพย์ที่ไม่เคลื่อนไหวทางเดียวกันทั้งหมด`);
    }
  }

  // Historical crisis projections
  const stressScenarios: CrisisStressProjection[] = HISTORICAL_SHOCKS.map((sc) => {
    const pct =
      (weights.us_equity / 100) * sc.shocks.us_equity +
      (weights.thai_equity / 100) * sc.shocks.thai_equity +
      (weights.gold / 100) * sc.shocks.gold +
      (weights.crypto / 100) * sc.shocks.crypto +
      (weights.cash_bond / 100) * sc.shocks.cash_bond;
    const ddPct = Number((pct * 100).toFixed(1));
    const estLoss = Math.round(totalAmount * pct);
    const remaining = Math.max(0, Math.round(totalAmount + estLoss));
    const survivabilityTh =
      ddPct >= -12
        ? 'แกร่งมาก — แผลตื้น คุมอารมณ์ได้สบาย'
        : ddPct >= -25
        ? 'พอรับไหว — เจ็บระดับกลางแต่ฟื้นตัวได้'
        : 'อันตราย — ติดลบหนัก เสี่ยงถอดใจขายก้นเหว';
    return {
      id: sc.id,
      nameTh: sc.nameTh,
      periodLabel: sc.periodLabel,
      portfolioDrawdownPct: ddPct,
      estimatedLossAmount: estLoss,
      remainingAmount: remaining,
      survivabilityTh,
    };
  });

  const worstDd = Math.min(...stressScenarios.map((s) => s.portfolioDrawdownPct));
  if (worstDd < -35) score -= 12;
  else if (worstDd >= -18 && totalAmount > 0) {
    score += 5;
    strengthsTh.push(`ผลทดสอบวิกฤตโหดสุดติดลบเพียง ${worstDd.toFixed(1)}% ถือว่าคุมความเสี่ยงได้ดี`);
  }

  const healthScore = Math.max(15, Math.min(98, Math.round(score)));
  const gradeLabelTh =
    healthScore >= 75
      ? 'สุขภาพพอร์ตแกร่งและสมดุล'
      : healthScore >= 55
      ? 'พอใช้ได้ — ควรปรับสมดุลบางจุด'
      : 'เสี่ยงสูงเกินไป — ควรลดการกระจุกตัว';
  const gradeTone: PortfolioXRayReport['gradeTone'] =
    healthScore >= 75 ? 'emerald' : healthScore >= 55 ? 'amber' : 'rose';

  const rebalancePlan: RebalanceActionRow[] = (Object.keys(BUCKET_LABELS_TH) as PortfolioBucketId[]).map(
    (bucket) => {
      const currentPct = weights[bucket];
      const targetPct = targets[bucket];
      const deltaPct = Number((targetPct - currentPct).toFixed(1));
      const deltaAmount = Math.round((deltaPct / 100) * totalAmount);
      const actionTh =
        Math.abs(deltaPct) < 3
          ? 'ใกล้เคียงเป้าหมายแล้ว (คงไว้)'
          : deltaPct > 0
          ? `ทยอยเพิ่ม +${deltaPct.toFixed(1)}%`
          : `ลดน้ำหนัก ${deltaPct.toFixed(1)}%`;
      return {
        bucket,
        labelTh: BUCKET_LABELS_TH[bucket],
        currentPct,
        targetPct,
        deltaPct,
        deltaAmount,
        actionTh,
      };
    }
  );

  return {
    totalAmount,
    healthScore,
    gradeLabelTh,
    gradeTone,
    regimeAdviceTh: adviceTh,
    weights,
    warningsTh,
    strengthsTh,
    stressScenarios,
    rebalancePlan,
  };
}
