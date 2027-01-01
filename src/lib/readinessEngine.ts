/**
 * ALINA Phase 3 — 4-Stage Live Readiness Evaluator, AI Strict Risk Triage,
 * and Post-Trade Attribution Engine.
 *
 * Pure deterministic TypeScript module (zero browser/Node I/O) for full unit testability.
 * Strict policy: AI is strictly advisory (News/Risk Triage + Post-Trade Attribution)
 * and MUST NEVER issue autonomous trade orders or override deterministic Risk Gates.
 */

import type {
  CoreEngineABacktest,
  CoreEnginesData,
  PaperStatusResponse,
} from './apiClient.ts';
import type { OmegaMlState } from './omegaEngine.ts';

export interface TradeJournalItem {
  id: string;
  symbol: string;
  side: string;
  engine: string;
  entryTime?: string;
  exitTime?: string;
  holdHours: number;
  qty: number;
  expectedEntryPx: number;
  fillEntryPx: number;
  expectedExitPx: number;
  fillExitPx: number;
  slippageBps: number;
  feeUsd: number;
  maePct: number;
  mfePct: number;
  netPnlUsd: number;
  netPnlPct: number;
  entryReason: string;
  regimeAtEntry: string;
  exitReason: string;
}

export interface AttributionBucket {
  key: string;
  count: number;
  wins: number;
  winRatePct: number;
  netPnlUsd: number;
  avgNetPnlPct: number;
}

export type DriftStatus = 'INSUFFICIENT_SAMPLE' | 'ALIGNED' | 'MONITOR' | 'DRIFT_ALERT';

export interface TradeAttributionReport {
  totalClosed: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number;
  totalNetPnlUsd: number;
  totalFeesUsd: number;
  avgHoldHours: number;
  avgMaePct: number;
  avgMfePct: number;
  avgSlippageBps: number;
  byRegime: AttributionBucket[];
  byExitReason: AttributionBucket[];
  bySymbol: AttributionBucket[];
  backtestWinRatePct: number | null;
  winRateDriftPct: number | null;
  driftStatus: DriftStatus;
  diagnosisTh: string;
}

export type AiTriageRiskLevel = 'CLEAR' | 'CAUTION_SIZE_HALF' | 'EVENT_BLACKOUT_HOLD';

export interface AiTriageReport {
  advisoryOnly: true;
  canPlaceOrders: false;
  policyTh: string;
  riskLevel: AiTriageRiskLevel;
  riskLabelTh: string;
  suggestedMaxExposurePct: 0 | 50 | 100;
  overhangScore: number | null;
  engineARegime: string;
  killSwitchActive: boolean;
  topHeadlines: string[];
  aiBrainNoteTh: string;
  summaryTh: string;
}

export interface ReadinessCheckItem {
  id: string;
  labelTh: string;
  passed: boolean;
  detailTh: string;
}

export interface ReadinessStageCard {
  stage: 1 | 2 | 3 | 4;
  titleTh: string;
  subtitleTh: string;
  status: 'PASSED' | 'IN_PROGRESS' | 'LOCKED';
  statusLabelTh: string;
  checks: ReadinessCheckItem[];
  progressPct: number;
  progressLabelTh: string;
}

export interface FourStageReadinessReport {
  currentStage: 1 | 2 | 3 | 4;
  stage1: ReadinessStageCard;
  stage2: ReadinessStageCard;
  stage3: ReadinessStageCard;
  stage4: ReadinessStageCard;
  overallVerdictTh: string;
  attribution: TradeAttributionReport;
  aiTriage: AiTriageReport;
}

export const STAGE2_TARGET_TRADES = 30;
export const STAGE2_TARGET_DAYS = 30;
export const SLIPPAGE_DRIFT_LIMIT_BPS = 6.0;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input || '';
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _m;
    })
    .replace(/&#([0-9]+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _m;
    })
    .replace(/&([a-zA-Z]+);/g, (m, name: string) => {
      const hit = NAMED_HTML_ENTITIES[name.toLowerCase()];
      return hit !== undefined ? hit : m;
    });
}

function round(val: number, digits = 2): number {
  if (!Number.isFinite(val)) return 0;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function normalizeJournalRow(raw: Record<string, unknown>, idx: number): TradeJournalItem {
  const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || d);
  const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
  return {
    id: str(raw.id, `tr_${idx}`),
    symbol: str(raw.symbol, 'UNKNOWN').toUpperCase(),
    side: str(raw.side, 'LONG').toUpperCase(),
    engine: str(raw.engine, 'ENGINE_A_TREND_VOL'),
    entryTime: str(raw.entryTime) || undefined,
    exitTime: str(raw.exitTime) || undefined,
    holdHours: num(raw.holdHours),
    qty: num(raw.qty),
    expectedEntryPx: num(raw.expectedEntryPx),
    fillEntryPx: num(raw.fillEntryPx),
    expectedExitPx: num(raw.expectedExitPx),
    fillExitPx: num(raw.fillExitPx),
    slippageBps: num(raw.slippageBps),
    feeUsd: num(raw.feeUsd),
    maePct: num(raw.maePct),
    mfePct: num(raw.mfePct),
    netPnlUsd: num(raw.netPnlUsd),
    netPnlPct: num(raw.netPnlPct),
    entryReason: str(raw.entryReason),
    regimeAtEntry: str(raw.regimeAtEntry, 'UNKNOWN'),
    exitReason: str(raw.exitReason, 'UNKNOWN'),
  };
}

export function extractTradeJournal(paper: PaperStatusResponse | null): TradeJournalItem[] {
  const rows = paper?.closedTradesJournal;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r, i) => normalizeJournalRow(r, i));
}

function groupBuckets(
  journal: TradeJournalItem[],
  keyFn: (item: TradeJournalItem) => string
): AttributionBucket[] {
  const map = new Map<string, { count: number; wins: number; netPnlUsd: number; sumPct: number }>();
  for (const item of journal) {
    const key = keyFn(item) || 'UNKNOWN';
    const cur = map.get(key) || { count: 0, wins: 0, netPnlUsd: 0, sumPct: 0 };
    cur.count += 1;
    if (item.netPnlUsd > 0) cur.wins += 1;
    cur.netPnlUsd += item.netPnlUsd;
    cur.sumPct += item.netPnlPct;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .map(([key, v]) => ({
      key,
      count: v.count,
      wins: v.wins,
      winRatePct: round((v.wins / Math.max(1, v.count)) * 100, 1),
      netPnlUsd: round(v.netPnlUsd, 2),
      avgNetPnlPct: round(v.sumPct / Math.max(1, v.count), 2),
    }))
    .sort((a, b) => b.count - a.count || b.netPnlUsd - a.netPnlUsd);
}

export function analyzeTradeJournalAttribution(
  journal: TradeJournalItem[],
  backtest1x?: CoreEngineABacktest | null
): TradeAttributionReport {
  const totalClosed = journal.length;
  const btWr =
    backtest1x && typeof backtest1x.win_rate_pct === 'number'
      ? round(backtest1x.win_rate_pct, 1)
      : null;

  if (totalClosed === 0) {
    return {
      totalClosed: 0,
      wins: 0,
      losses: 0,
      winRatePct: 0,
      profitFactor: 0,
      totalNetPnlUsd: 0,
      totalFeesUsd: 0,
      avgHoldHours: 0,
      avgMaePct: 0,
      avgMfePct: 0,
      avgSlippageBps: 0,
      byRegime: [],
      byExitReason: [],
      bySymbol: [],
      backtestWinRatePct: btWr,
      winRateDriftPct: null,
      driftStatus: 'INSUFFICIENT_SAMPLE',
      diagnosisTh:
        'ยังไม่มีไม้ที่ปิดจบใน Trade Journal — ระบบจะบันทึกอัตโนมัติทันทีเมื่อ Engine A ออกจากโหมดพักเงินสดและปิดไม้แรก',
    };
  }

  let wins = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let totalNetPnlUsd = 0;
  let totalFeesUsd = 0;
  let sumHold = 0;
  let sumMae = 0;
  let sumMfe = 0;
  let sumSlip = 0;

  for (const t of journal) {
    if (t.netPnlUsd > 0) {
      wins += 1;
      grossWin += t.netPnlUsd;
    } else if (t.netPnlUsd < 0) {
      grossLoss += Math.abs(t.netPnlUsd);
    }
    totalNetPnlUsd += t.netPnlUsd;
    totalFeesUsd += t.feeUsd;
    sumHold += t.holdHours;
    sumMae += t.maePct;
    sumMfe += t.mfePct;
    sumSlip += t.slippageBps;
  }

  const losses = totalClosed - wins;
  const winRatePct = round((wins / totalClosed) * 100, 1);
  const profitFactor =
    grossLoss > 1e-9 ? round(Math.min(grossWin / grossLoss, 99), 2) : grossWin > 0 ? 10 : 0;
  const avgHoldHours = round(sumHold / totalClosed, 1);
  const avgMaePct = round(sumMae / totalClosed, 2);
  const avgMfePct = round(sumMfe / totalClosed, 2);
  const avgSlippageBps = round(sumSlip / totalClosed, 2);
  const winRateDriftPct = btWr !== null ? round(winRatePct - btWr, 1) : null;

  let driftStatus: DriftStatus = 'INSUFFICIENT_SAMPLE';
  let diagnosisTh = '';
  if (totalClosed < 10) {
    driftStatus = 'INSUFFICIENT_SAMPLE';
    diagnosisTh = `เก็บได้ ${totalClosed}/10 ไม้ (ยังไม่พอวัด Drift เทียบ Backtest) · PF ${profitFactor.toFixed(2)} · Slippage เฉลี่ย ${avgSlippageBps.toFixed(1)} bps`;
  } else {
    const wrDropSevere = winRateDriftPct !== null && winRateDriftPct <= -15;
    const wrDropMild = winRateDriftPct !== null && winRateDriftPct <= -8;
    const slipHigh = avgSlippageBps > SLIPPAGE_DRIFT_LIMIT_BPS;
    const slipSevere = avgSlippageBps > SLIPPAGE_DRIFT_LIMIT_BPS * 1.5;

    if (wrDropSevere || slipSevere || profitFactor < 0.75) {
      driftStatus = 'DRIFT_ALERT';
      diagnosisTh = `⚠️ ตรวจพบ Drift สูง: WR ${winRatePct}% (เทียบ BT ${btWr ?? '—'}%), PF ${profitFactor.toFixed(2)}, Slippage ${avgSlippageBps.toFixed(1)} bps — ควรหยุดก่อนขยับเงินจริง`;
    } else if (wrDropMild || slipHigh || profitFactor < 1.0) {
      driftStatus = 'MONITOR';
      diagnosisTh = `เฝ้าระวัง Drift ปานกลาง: WR ${winRatePct}% (เทียบ BT ${btWr ?? '—'}%), PF ${profitFactor.toFixed(2)}, Slippage ${avgSlippageBps.toFixed(1)} bps`;
    } else {
      driftStatus = 'ALIGNED';
      diagnosisTh = `✅ ผล Paper สอดคล้องกับ Backtest (WR ${winRatePct}% vs BT ${btWr ?? '—'}%, PF ${profitFactor.toFixed(2)}, Slippage ${avgSlippageBps.toFixed(1)} bps)`;
    }
  }

  return {
    totalClosed,
    wins,
    losses,
    winRatePct,
    profitFactor,
    totalNetPnlUsd: round(totalNetPnlUsd, 2),
    totalFeesUsd: round(totalFeesUsd, 2),
    avgHoldHours,
    avgMaePct,
    avgMfePct,
    avgSlippageBps,
    byRegime: groupBuckets(journal, (t) => t.regimeAtEntry),
    byExitReason: groupBuckets(journal, (t) => t.exitReason),
    bySymbol: groupBuckets(journal, (t) => t.symbol),
    backtestWinRatePct: btWr,
    winRateDriftPct,
    driftStatus,
    diagnosisTh,
  };
}

export function buildAiTriageReport(
  coreEngines: CoreEnginesData | null,
  omega: OmegaMlState | null,
  paper: PaperStatusResponse | null
): AiTriageReport {
  const regime = coreEngines?.engine_a?.live_signals?.regime || 'UNKNOWN';
  const overhangRaw = omega?.newsReport?.overhangPressureScore;
  const overhangScore =
    typeof overhangRaw === 'number' && Number.isFinite(overhangRaw)
      ? Math.round(overhangRaw)
      : null;
  const killSwitchActive = Boolean(paper?.limits?.killSwitchActive);

  const rawHeadlines = [
    ...(omega?.newsReport?.breakingAndActiveItems || []),
    ...(omega?.newsReport?.lingeringItems || []),
  ];
  const topHeadlines = rawHeadlines
    .map((h) => decodeHtmlEntities(h.title || '').trim())
    .filter((t): t is string => Boolean(t))
    .slice(0, 3);

  let riskLevel: AiTriageRiskLevel = 'CLEAR';
  let riskLabelTh = 'ปกติ (อนุญาตขนาดเต็มตาม Engine A)';
  let suggestedMaxExposurePct: 0 | 50 | 100 = 100;
  const reasons: string[] = [];

  if (killSwitchActive) {
    riskLevel = 'EVENT_BLACKOUT_HOLD';
    riskLabelTh = 'ล็อกหยุดฉุกเฉิน (Kill-Switch Active)';
    suggestedMaxExposurePct = 0;
    reasons.push('Kill-Switch เปิดอยู่');
  } else if (overhangScore !== null && overhangScore >= 70) {
    riskLevel = 'EVENT_BLACKOUT_HOLD';
    riskLabelTh = 'พักรับความเสี่ยง (ข่าวลบค้างแรงมาก)';
    suggestedMaxExposurePct = 0;
    reasons.push(`News Overhang ${overhangScore}/100 >= 70`);
  } else if (regime === 'HIGH_VOL_CRISIS' || (overhangScore !== null && overhangScore >= 45)) {
    riskLevel = 'CAUTION_SIZE_HALF';
    riskLabelTh = 'ระวังตัว / จำกัดขนาดไม่เกิน 50%';
    suggestedMaxExposurePct = 50;
    if (regime === 'HIGH_VOL_CRISIS') reasons.push('Engine A อยู่ในสภาวะ HIGH_VOL_CRISIS');
    if (overhangScore !== null && overhangScore >= 45) reasons.push(`News Overhang ${overhangScore}/100`);
  }

  const aiBrainNoteTh =
    omega?.aiBrain?.riskWarningTh ||
    omega?.aiBrain?.verdictTh ||
    'ใช้โหมดคัดกรองเชิงกฎเกณฑ์ (Zero-Key Deterministic Triage) — ไม่มี LLM ออกคำสั่งเทรด';

  const summaryTh =
    reasons.length > 0
      ? `${riskLabelTh} (${reasons.join(' · ')}) — เพดานแนะนำไม่เกิน ${suggestedMaxExposurePct}%`
      : 'ไม่พบสัญญาณข่าวลบค้างแรงหรือ Kill-Switch — ปล่อยให้ Engine A คุมสัญญาณตามกฎปกติ';

  return {
    advisoryOnly: true,
    canPlaceOrders: false,
    policyTh:
      'AI ทำหน้าที่เฉพาะคัดกรองข่าว/ความเสี่ยง (Triage) และสรุปหลังเทรด (Attribution) — ห้ามส่งคำสั่งซื้อขายอัตโนมัติแทน Engine A/Risk Gate',
    riskLevel,
    riskLabelTh,
    suggestedMaxExposurePct,
    overhangScore,
    engineARegime: regime,
    killSwitchActive,
    topHeadlines,
    aiBrainNoteTh,
    summaryTh,
  };
}

export function evaluateFourStageReadiness(
  coreEngines: CoreEnginesData | null,
  paper: PaperStatusResponse | null,
  omega: OmegaMlState | null
): FourStageReadinessReport {
  const ea = coreEngines?.engine_a;
  const g1 = ea?.stage1_gates;
  const bt1 = ea?.backtest_1x;
  const bt2 = ea?.backtest_2x;
  const wf = ea?.walk_forward;
  const pl = ea?.parameter_plateau;

  const journal = extractTradeJournal(paper);
  const attribution = analyzeTradeJournalAttribution(journal, bt1);
  const aiTriage = buildAiTriageReport(coreEngines, omega, paper);

  // STAGE 1: Backtest Gate
  const s1Checks: ReadinessCheckItem[] = [
    {
      id: 's1_years',
      labelTh: 'ข้อมูลย้อนหลัง ≥ 2 ปี',
      passed: Boolean(g1?.min_years_2),
      detailTh: bt1 ? `${bt1.years_tested} ปี (${bt1.date_start} → ${bt1.date_end})` : 'รอข้อมูล',
    },
    {
      id: 's1_trades',
      labelTh: 'จำนวนไม้ทดสอบ ≥ 100 ไม้',
      passed: Boolean(g1?.min_trades_100),
      detailTh: bt1 ? `${bt1.n_trades} ไม้` : 'รอข้อมูล',
    },
    {
      id: 's1_cost2x',
      labelTh: 'รอดค่าฟี 2× (กำไรบวก & Sharpe > 0.30)',
      passed: Boolean(g1?.cost_2x_positive),
      detailTh: bt2 ? `Ret ${bt2.total_ret_pct >= 0 ? '+' : ''}${bt2.total_ret_pct}% · Sh ${bt2.sharpe}` : 'รอข้อมูล',
    },
    {
      id: 's1_wf',
      labelTh: '5-Fold Walk-Forward OOS (≥ 60% บวก & Sh > 0.20)',
      passed: Boolean(g1?.wf_oos_positive),
      detailTh: wf ? `${wf.positive_fold_pct}% บวก · Mean Sh ${wf.mean_oos_sharpe}` : 'รอข้อมูล',
    },
    {
      id: 's1_plateau',
      labelTh: '3×3 Parameter Stability Plateau (≥ 70%)',
      passed: Boolean(g1?.plateau_stable),
      detailTh: pl ? `${pl.positive_ratio_pct}% (Sh ${pl.min_neighbor_sharpe}–${pl.max_neighbor_sharpe})` : 'รอข้อมูล',
    },
  ];
  const s1Count = s1Checks.filter((c) => c.passed).length;
  const s1Passed = Boolean(g1?.stage1_passed) && s1Count === 5;
  const stage1: ReadinessStageCard = {
    stage: 1,
    titleTh: 'Stage 1 — Backtest Gate',
    subtitleTh: 'พิสูจน์ Edge ย้อนหลังแบบ Causal & รอดค่าฟี 2×',
    status: s1Passed ? 'PASSED' : 'IN_PROGRESS',
    statusLabelTh: s1Passed ? 'ผ่าน 5/5' : `ยังไม่ผ่าน (${s1Count}/5)`,
    checks: s1Checks,
    progressPct: round((s1Count / 5) * 100, 0),
    progressLabelTh: `${s1Count}/5 เกณฑ์`,
  };

  // STAGE 2: Forward Paper Trading 30-60d
  const jsProgress = paper?.journalSummary?.stage2Progress;
  const closedTrades = Math.max(attribution.totalClosed, jsProgress?.closedTrades ?? 0);
  const daysTracked = jsProgress?.daysTracked ?? 0;
  const pfNow = attribution.totalClosed > 0 ? attribution.profitFactor : (paper?.journalSummary?.profitFactor ?? 0);
  const tradesOk = closedTrades >= STAGE2_TARGET_TRADES;
  const daysOk = daysTracked >= STAGE2_TARGET_DAYS;
  const driftOk = attribution.driftStatus !== 'DRIFT_ALERT';
  const pfOk = closedTrades === 0 ? false : pfNow >= 1.0;

  const s2Checks: ReadinessCheckItem[] = [
    {
      id: 's2_trades',
      labelTh: `ไม้ปิดจริงใน Paper ≥ ${STAGE2_TARGET_TRADES} ไม้`,
      passed: tradesOk,
      detailTh: `${closedTrades}/${STAGE2_TARGET_TRADES} ไม้`,
    },
    {
      id: 's2_days',
      labelTh: `ระยะเวลาติดตาม ≥ ${STAGE2_TARGET_DAYS} วัน`,
      passed: daysOk,
      detailTh: `${daysTracked}/${STAGE2_TARGET_DAYS} วัน`,
    },
    {
      id: 's2_drift',
      labelTh: 'ไม่มี Drift Alert เทียบ Backtest',
      passed: driftOk && closedTrades >= 10,
      detailTh:
        closedTrades < 10
          ? `รอครบ 10 ไม้เพื่อวัด Drift (${closedTrades}/10)`
          : attribution.driftStatus,
    },
    {
      id: 's2_pf',
      labelTh: 'Profit Factor ≥ 1.00 หลังหักค่าฟีจริง',
      passed: pfOk,
      detailTh: closedTrades > 0 ? `PF ${pfNow.toFixed(2)}` : 'ยังไม่มีไม้ปิด',
    },
  ];
  const s2Passed = s1Passed && tradesOk && daysOk && driftOk && pfOk;
  const s2Pct = round(
    Math.min(
      100,
      ((Math.min(closedTrades, STAGE2_TARGET_TRADES) / STAGE2_TARGET_TRADES) * 50 +
        (Math.min(daysTracked, STAGE2_TARGET_DAYS) / STAGE2_TARGET_DAYS) * 50)
    ),
    0
  );
  const stage2: ReadinessStageCard = {
    stage: 2,
    titleTh: 'Stage 2 — Forward Paper (30–60 วัน)',
    subtitleTh: 'เก็บสถิติไม้ปิดจริงจาก Engine A + MAE/MFE + Drift',
    status: !s1Passed ? 'LOCKED' : s2Passed ? 'PASSED' : 'IN_PROGRESS',
    statusLabelTh: !s1Passed ? 'ล็อกรอ Stage 1' : s2Passed ? 'ผ่านแล้ว' : 'กำลังเก็บสถิติ',
    checks: s2Checks,
    progressPct: s2Pct,
    progressLabelTh: `ไม้ ${closedTrades}/${STAGE2_TARGET_TRADES} · วัน ${daysTracked}/${STAGE2_TARGET_DAYS}`,
  };

  // STAGE 3: Exchange Demo / Testnet
  const venues = paper?.venues || {};
  const externalConfigured = Boolean(
    venues.binance_testnet?.configured ||
      venues.okx_demo?.configured ||
      venues.alpaca_paper?.configured
  );
  const ksClear = !paper?.limits?.killSwitchActive;
  const s3Checks: ReadinessCheckItem[] = [
    {
      id: 's3_venue',
      labelTh: 'เชื่อมบัญชี Demo / Testnet อย่างน้อย 1 แห่ง',
      passed: externalConfigured,
      detailTh: externalConfigured
        ? 'เชื่อม Testnet/Demo พร้อมใช้งาน'
        : 'ยังไม่ตั้งคีย์ (Binance Testnet / OKX Demo / Alpaca Paper)',
    },
    {
      id: 's3_ks',
      labelTh: 'Risk Gate & Kill-Switch ปกติ (ไม่ติดล็อก)',
      passed: ksClear,
      detailTh: ksClear ? 'ป้องกันปกติ' : 'Kill-Switch เปิดอยู่',
    },
  ];
  const s3Passed = s2Passed && externalConfigured && ksClear;
  const s3Count = s3Checks.filter((c) => c.passed).length;
  const stage3: ReadinessStageCard = {
    stage: 3,
    titleTh: 'Stage 3 — Exchange Demo / Testnet',
    subtitleTh: 'ทดสอบส่งคำสั่งจริงผ่าน Unified Broker Adapter (เงินปลอม)',
    status: !s2Passed ? 'LOCKED' : s3Passed ? 'PASSED' : 'IN_PROGRESS',
    statusLabelTh: !s2Passed ? 'ล็อกรอ Stage 2' : s3Passed ? 'ผ่านแล้ว' : `รอตั้งค่า (${s3Count}/2)`,
    checks: s3Checks,
    progressPct: round((s3Count / 2) * 100, 0),
    progressLabelTh: `${s3Count}/2 เกณฑ์`,
  };

  // STAGE 4: Tiny Live ($10-$50) — hard locked until Stages 1-3 ALL pass
  const s4Unlocked = s1Passed && s2Passed && s3Passed;
  const s4Checks: ReadinessCheckItem[] = [
    { id: 's4_cap', labelTh: 'เพดานออเดอร์ ≤ $50 (Micro Live)', passed: false, detailTh: 'บังคับโดย TinyLiveGuardAdapter' },
    { id: 's4_sl', labelTh: 'บังคับ Stop-Loss ทุกไม้ BUY', passed: true, detailTh: 'ATR 2.5× Trailing Stop' },
    { id: 's4_nowithdraw', labelTh: 'API Key ห้ามเปิดสิทธิ์ Withdraw', passed: true, detailTh: 'Read + Spot Trade + IP Whitelist เท่านั้น' },
    { id: 's4_optin', labelTh: 'ต้องเปิด ALINA_ENABLE_TINY_LIVE=1 เอง', passed: false, detailTh: 'Opt-in แยกต่างหาก ไม่มี Auto-Unlock' },
  ];
  const stage4: ReadinessStageCard = {
    stage: 4,
    titleTh: 'Stage 4 — Tiny Live ($10–$50)',
    subtitleTh: 'เงินจริงขนาดจิ๋วภายใต้ TinyLiveGuardAdapter เท่านั้น',
    status: s4Unlocked ? 'IN_PROGRESS' : 'LOCKED',
    statusLabelTh: s4Unlocked ? 'ปลดล็อก (รอ Opt-In)' : 'ล็อกปลอดภัย (Hard Lock)',
    checks: s4Checks,
    progressPct: s4Unlocked ? 50 : 0,
    progressLabelTh: s4Unlocked ? 'พร้อม Opt-In ขนาด $10–$50' : 'ต้องผ่าน Stage 1–3 ครบก่อน',
  };

  const currentStage: 1 | 2 | 3 | 4 = !s1Passed ? 1 : !s2Passed ? 2 : !s3Passed ? 3 : 4;
  const overallVerdictTh = !s1Passed
    ? `Stage 1 ยังไม่ครบ (${s1Count}/5) — ห้ามขยับไปเงินจริง`
    : !s2Passed
      ? `ผ่าน Stage 1 แล้ว (5/5) · ปัจจุบันอยู่ Stage 2 (เก็บไม้ Paper ${closedTrades}/${STAGE2_TARGET_TRADES}, ${daysTracked}/${STAGE2_TARGET_DAYS} วัน)`
      : !s3Passed
        ? 'ผ่าน Stage 1–2 แล้ว · ขั้นต่อไปเชื่อม Testnet / Demo (Stage 3)'
        : 'ผ่านครบ Stage 1–3 · พร้อมพิจารณา Tiny Live ($10–$50) แบบ Manual Opt-In';

  return {
    currentStage,
    stage1,
    stage2,
    stage3,
    stage4,
    overallVerdictTh,
    attribution,
    aiTriage,
  };
}
