import {
  classifyMt5MarketRegime,
  classifyMt5MarketSession,
  computeMt5LotSizing,
  formatMt5Price,
  MT5_INSTRUMENTS,
  MT5_REGIME_LABEL_TH,
  MT5_SESSION_LABEL_TH,
  roundToDecimals,
  type Mt5ManagementPolicy,
  type Mt5MarketRegime,
  type Mt5MarketSession,
  type Mt5PerformanceSummary,
  type Mt5PlaybookCandidate,
  type Mt5PlaybookContext,
  type Mt5PracticeLedgerState,
  type Mt5Side,
  type Mt5StructureInput,
  type Mt5Symbol,
  type Mt5Ticket,
} from './mt5DeskEngine.ts';
import type { ZeroKeyIntelPack } from './zeroKeyFeeds.ts';
import {
  evaluateShadowCanaries,
  type Mt5CusumDriftAlert,
  type Mt5QuantMetricsSummary,
  type Mt5ShadowCanaryRecord,
} from './mt5QuantAnalytics.ts';

export type Mt5ExperimentId =
  | 'EXP_CONTROL_BASELINE'
  | 'EXP_STRUCTURE_PULLBACK'
  | 'EXP_LIQUIDITY_SWEEP'
  | 'EXP_MACRO_CONFLUENCE'
  | 'EXP_ORDERFLOW_BREAKOUT'
  | 'EXP_RR_ASYMMETRY_3R'
  | 'EXP_VOL_SCALED_RISK'
  | 'EXP_MGMT_BREAKEVEN_TRAIL'
  | 'EXP_MGMT_TIME_STOP'
  | 'EXP_POST_NEWS_DRIFT'
  | 'EXP_MGMT_PARTIAL_CHANDELIER';

export interface Mt5ExperimentParams {
  slAtrMult: number;
  targetRr: number;
  riskPctScale: number;
  beTriggerR: number;
  trailTriggerR: number;
  trailLockR: number;
  timeStopHours: number;
  partialTpTriggerR?: number;
  chandelierAtrMult?: number;
  version: number;
  lastTunedUtc?: string;
  lastReasonTh?: string;
}

export interface Mt5CoreExperimentSpec {
  id: Mt5ExperimentId;
  shortNameTh: string;
  pillarTh: string;
  hypothesisTh: string;
  entryRuleTh: string;
  riskRuleTh: string;
  targetRr: number;
  managementPolicy: Mt5ManagementPolicy;
  isBaseline?: boolean;
  defaultParams: Omit<Mt5ExperimentParams, 'version' | 'lastTunedUtc' | 'lastReasonTh'>;
}

export const MT5_CORE_EXPERIMENTS: Mt5CoreExperimentSpec[] = [
  {
    id: 'EXP_CONTROL_BASELINE',
    shortNameTh: 'กลุ่มควบคุมพื้นฐาน (Control Baseline)',
    pillarTh: 'กลุ่มควบคุมวัด Alpha (Benchmark)',
    hypothesisTh: 'เข้าตามทิศทาง 20 วันแบบพื้นฐานไร้ตัวกรอง ตั้ง SL/TP ตายตัว 1:2 เพื่อเป็นไม้บรรทัดพิสูจน์ว่าอีก 9 แกนสร้าง Alpha เหนือค่าพื้นฐานได้จริงไหม',
    entryRuleTh: 'ตามทิศ 20D พื้นฐานโดยไม่กรองข่าว/Orderflow (ล็อกพารามิเตอร์คงที่เพื่อกันผลเพี้ยน)',
    riskRuleTh: 'เสี่ยงคงที่ 1.0% · เป้า R:R 1:2.0 · ไม่ปรับจูนทับ',
    targetRr: 2.0,
    managementPolicy: 'SET_AND_FORGET',
    isBaseline: true,
    defaultParams: {
      slAtrMult: 1.0,
      targetRr: 2.0,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_STRUCTURE_PULLBACK',
    shortNameTh: 'ย่อรับตามโครงสร้าง (HH/HL)',
    pillarTh: 'โครงสร้างราคา (Market Structure)',
    hypothesisTh: 'เข้าตามแนวโน้ม 20 วันช่วงย่อตัวโดยวาง SL ใต้/เหนือฐานสวิง ให้ค่าคาดหวังดีกว่าการไล่เบรก',
    entryRuleTh: 'เทรนด์ 20 วันชัด + ราคาอยู่โซนย่อตัว + SL ใต้ฐานสวิง',
    riskRuleTh: 'เสี่ยงคงที่ 1.0% · เป้า R:R ≥ 1:2.2',
    targetRr: 2.2,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 1.1,
      targetRr: 2.2,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_LIQUIDITY_SWEEP',
    shortNameTh: 'กวาดสภาพคล่องขอบกรอบ 20D',
    pillarTh: 'สภาพคล่อง & กรอบราคา (Liquidity)',
    hypothesisTh: 'ตลาดส่วนใหญ่แกว่งในกรอบ การดักกลับตัวที่ขอบบน/ล่าง 20D ด้วย SL แคบสร้าง R:R สูง',
    entryRuleTh: 'ราคาแตะขอบบน/ล่าง 20D (≤28% หรือ ≥72%) + SL นอกกรอบ + เล็งกลับเข้าฝั่งตรงข้าม',
    riskRuleTh: 'เสี่ยงคงที่ 1.0% · เป้า R:R ≥ 1:2.15',
    targetRr: 2.15,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 0.85,
      targetRr: 2.15,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_MACRO_CONFLUENCE',
    shortNameTh: 'มหภาคนำทาง (FRED + DXY)',
    pillarTh: 'กระแสเงินมหภาค (Macro Regime)',
    hypothesisTh: 'เปิดไม้เฉพาะทิศที่สอดคล้องกับ Real Yield (DFII10) และทิศทางดอลลาร์ (DXY) ช่วยลดการโดนสวนกระแสใหญ่',
    entryRuleTh: 'ทิศทางราคาสอดคล้องกับ FRED DFII10 / DXY / VIX โดยไม่ขัดกระแสเงินหลัก',
    riskRuleTh: 'เสี่ยงคงที่ 1.0% · เป้า R:R ≥ 1:2.2',
    targetRr: 2.2,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 1.1,
      targetRr: 2.2,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_ORDERFLOW_BREAKOUT',
    shortNameTh: 'โมเมนตัมเบรก & Orderflow',
    pillarTh: 'แรงเคาะซื้อขาย (Orderflow & Momentum)',
    hypothesisTh: 'ตามฝั่งที่มีแรงเคาะซื้อขายจริง (PAXG Taker / โมเมนตัม 24h-5D) เมื่อหลุดโซนสะสม',
    entryRuleTh: 'โมเมนตัม 24h/5D เด่นชัดหรือ PAXG Taker Buy/Sell ชัดเจน + SL 1.05× ATR',
    riskRuleTh: 'เสี่ยงคงที่ 1.0% · เป้า R:R ≥ 1:2.3',
    targetRr: 2.3,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 1.05,
      targetRr: 2.3,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_RR_ASYMMETRY_3R',
    shortNameTh: 'วินัยอสมมาตร R:R 1:3',
    pillarTh: 'คณิตศาสตร์ผลตอบแทน (Asymmetry)',
    hypothesisTh: 'แม้ Win Rate จะต่ำกว่า 40% แต่หากคุมเป้า R:R ≥ 1:3.0 และตัดขาดทุนไว พอร์ตจะเติบโตระยะยาวได้',
    entryRuleTh: 'ใช้โครงสร้างราคาหลักแต่ยืดเป้า Take Profit เป็น 3.0 เท่าของระยะ SL',
    riskRuleTh: 'เสี่ยงคงที่ 0.85% · เป้า R:R ≥ 1:3.0',
    targetRr: 3.0,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 0.9,
      targetRr: 3.0,
      riskPctScale: 0.85,
      beTriggerR: 1.2,
      trailTriggerR: 2.0,
      trailLockR: 1.0,
      timeStopHours: 60,
    },
  },
  {
    id: 'EXP_VOL_SCALED_RISK',
    shortNameTh: 'ลดไซซ์ตามความผันผวน (Vol-Sizing)',
    pillarTh: 'บริหารความเสี่ยง (Risk & Drawdown)',
    hypothesisTh: 'ลดความเสี่ยงเหลือ 0.5% เมื่อตลาดผันผวนสูง (VIX ≥ 22 หรือสวิงแรง) ช่วยคุม Max Drawdown และรอดช่วงตลาดเหวี่ยง',
    entryRuleTh: 'เข้าตามโครงสร้างราคาหลักพร้อมปรับขนาด Lot ลดลงครึ่งหนึ่งตามความผันผวนจริง',
    riskRuleTh: 'เสี่ยง 0.5% (ปรับตาม Vol) · เป้า R:R ≥ 1:2.2',
    targetRr: 2.2,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 1.15,
      targetRr: 2.2,
      riskPctScale: 0.5,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_MGMT_BREAKEVEN_TRAIL',
    shortNameTh: 'บริหารไม้: กันทุน +1R & Trailing SL',
    pillarTh: 'การจัดการไม้ (Active Management)',
    hypothesisTh: 'เลื่อน SL มาหน้าทุนเมื่อวิ่งถึง +1.0R และล็อกกำไร +0.8R ที่ +1.8R ช่วยลดไม้พลิกขาดทุน — และวัดผลเทียบว่าปิดกำไรไวเกินไปหรือไม่',
    entryRuleTh: 'เข้าตามโครงสร้างราคาหลัก + เลื่อน SL กันทุน/ตามเทรนด์อัตโนมัติ',
    riskRuleTh: 'เสี่ยง 1.0% · กันทุน +1R · ล็อก +0.8R ที่ +1.8R · เป้า 1:2.6',
    targetRr: 2.6,
    managementPolicy: 'BE_AND_TRAIL',
    defaultParams: {
      slAtrMult: 1.05,
      targetRr: 2.6,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_MGMT_TIME_STOP',
    shortNameTh: 'บริหารไม้: ตัดไม้ค้าง 48 ชม. (Time-Stop)',
    pillarTh: 'ประสิทธิภาพเวลา (Capital Velocity)',
    hypothesisTh: 'ไม้ที่ดีควรวิ่งชัดภายใน 48 ชม. หากถือครบ 48 ชม. แล้วยังไม่ถึง +0.5R ให้ปิดออกเพื่อปลดล็อกเงินทุนไปเข้าจังหวะที่คมกว่า',
    entryRuleTh: 'เข้าตามโครงสร้างราคาหลัก + ตัดออกอัตโนมัติถ้าถือครบ 48 ชม. และกำไรต่ำกว่า +0.5R',
    riskRuleTh: 'เสี่ยง 1.0% · Time-Stop 48h · เป้า R:R ≥ 1:2.3',
    targetRr: 2.3,
    managementPolicy: 'TIME_STOP_48H',
    defaultParams: {
      slAtrMult: 1.0,
      targetRr: 2.3,
      riskPctScale: 1.0,
      beTriggerR: 1.0,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_POST_NEWS_DRIFT',
    shortNameTh: 'ตามแรงส่งหลังข่าวใหญ่ (Post-News Drift)',
    pillarTh: 'แรงเฉื่อยหลังเหตุการณ์ (Event Drift)',
    hypothesisTh: 'หลังข่าวใหญ่หรือแรงขับเคลื่อนรายวันชัด ตลาดมักไหลต่อทิศเดิมอีก 1–3 วัน การตามแรงส่งด้วย SL หลังแท่งข่าวได้เปรียบกว่าการสวนข่าว',
    entryRuleTh: 'หลังผ่านช่วง Blackout หรือวันที่มีแรงวิ่ง 24h ชัด (>0.8% / 5D ต่อเนื่อง) เข้าตามทิศแรงส่งหลัก',
    riskRuleTh: 'เสี่ยง 0.85% · เป้า R:R ≥ 1:2.5',
    targetRr: 2.5,
    managementPolicy: 'SET_AND_FORGET',
    defaultParams: {
      slAtrMult: 1.15,
      targetRr: 2.5,
      riskPctScale: 0.85,
      beTriggerR: 1.1,
      trailTriggerR: 1.9,
      trailLockR: 0.85,
      timeStopHours: 48,
    },
  },
  {
    id: 'EXP_MGMT_PARTIAL_CHANDELIER',
    shortNameTh: 'บริหารไม้: แบ่งปิด 50% + Chandelier ATR',
    pillarTh: 'การล็อกกำไร & รันเทรนด์ (Scale-Out + ATR)',
    hypothesisTh: 'แบ่งปิด 50% เมื่อวิ่งถึง +1.25R เพื่อเก็บกำไรเข้ากระเป๋าก่อน แล้วปล่อยอีก 50% วิ่งยาวตาม Chandelier Stop (2.0× ATR) ช่วยลดอาการวิ่งเกือบถึงเป้าแล้ววกกลับกิน SL',
    entryRuleTh: 'เข้าตามโครงสร้างราคาหลัก + แบ่งปิด 50% ที่ +1.25R + ลาก Chandelier Stop ตามความผันผวนจริง',
    riskRuleTh: 'เสี่ยง 1.0% · แบ่งปิด 50% (+1.25R) · Chandelier 2.0× ATR · เป้าหลัก 1:3.2',
    targetRr: 3.2,
    managementPolicy: 'PARTIAL_TP_CHANDELIER',
    defaultParams: {
      slAtrMult: 1.05,
      targetRr: 3.2,
      riskPctScale: 1.0,
      beTriggerR: 1.25,
      trailTriggerR: 1.8,
      trailLockR: 0.8,
      timeStopHours: 60,
      partialTpTriggerR: 1.25,
      chandelierAtrMult: 2.0,
    },
  },
];

export const MT5_EXPERIMENT_MAP: Record<Mt5ExperimentId, Mt5CoreExperimentSpec> =
  Object.fromEntries(MT5_CORE_EXPERIMENTS.map((e) => [e.id, e])) as Record<
    Mt5ExperimentId,
    Mt5CoreExperimentSpec
  >;

export type Mt5CorrelationClusterKey = 'USD_SHORT' | 'USD_LONG' | 'RISK_ON' | 'RISK_OFF';

export interface Mt5CorrelationClusterSummary {
  cluster: Mt5CorrelationClusterKey;
  labelTh: string;
  riskPct: number;
  maxCapPct: number;
  exceedsCap: boolean;
  symbols: string[];
}

export interface Mt5CorrelationExposureAudit {
  maxClusterRiskPct: number;
  totalOpenRiskPct: number;
  cappedWarningTh: string | null;
  clusters: Mt5CorrelationClusterSummary[];
}

export interface Mt5SliceBreakdownRow {
  key: string;
  labelTh: string;
  openCount: number;
  closedCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  avgRMultiple: number;
  netPnlUsd: number;
}

export type Mt5ExecutionDiagnosisCode =
  | 'EXIT_TOO_EARLY'
  | 'BE_CHOKED_WINNER'
  | 'SL_TOO_TIGHT'
  | 'TIME_STOP_TOO_EARLY'
  | 'CONCEPT_WEAK_FILTER'
  | 'HOLD_STEADY';

export interface Mt5ParamTuningProposal {
  id: string;
  experimentId: Mt5ExperimentId;
  experimentNameTh: string;
  source: 'QUANT_DIAGNOSTIC' | 'GEMINI_AI';
  diagnosisCode: Mt5ExecutionDiagnosisCode;
  diagnosisLabelTh: string;
  rationaleTh: string;
  currentParams: Mt5ExperimentParams;
  proposedParams: Mt5ExperimentParams;
  deltaSummaryTh: string;
  evidenceStats: {
    closedCount: number;
    winRatePct: number;
    avgRMultiple: number;
    avgLeftOnTableR: number;
    slSweptCount: number;
    beChokedCount: number;
  };
  createdUtc: string;
  status: 'PENDING' | 'APPLIED' | 'REJECTED' | 'ROLLED_BACK';
  appliedUtc?: string;
}

export interface Mt5ParamTuningHistoryEntry {
  id: string;
  proposalId: string;
  experimentId: Mt5ExperimentId;
  experimentNameTh: string;
  source: 'QUANT_DIAGNOSTIC' | 'GEMINI_AI';
  diagnosisCode: Mt5ExecutionDiagnosisCode;
  rationaleTh: string;
  deltaSummaryTh: string;
  previousParams: Mt5ExperimentParams;
  nextParams: Mt5ExperimentParams;
  appliedUtc: string;
  rolledBackUtc?: string;
  preMetrics: {
    closedCount: number;
    avgRMultiple: number;
    winRatePct: number;
  };
}

export interface Mt5TuningStore {
  autoTuneEnabled: boolean;
  minClosedForAutoTune: number;
  paramsByExp: Record<Mt5ExperimentId, Mt5ExperimentParams>;
  pendingProposals: Mt5ParamTuningProposal[];
  history: Mt5ParamTuningHistoryEntry[];
  activeCanaries?: Mt5ShadowCanaryRecord[];
  completedCanaries?: Mt5ShadowCanaryRecord[];
  totalTrialsCount?: number;
  lastDiagnosticUtc?: string;
}

export interface Mt5ExperimentSetup {
  symbol: Mt5Symbol;
  side: Mt5Side;
  experimentId: Mt5ExperimentId;
  experimentNameTh: string;
  setupTypeTh: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskPct: number;
  rrRatio: number;
  lots: number;
  riskUsd: number;
  confidenceScore: number;
  isProbe: boolean;
  thesisTh: string;
  invalidationTh: string;
  macroFilterTh: string;
  structureLabelTh: string;
  livePrice: number;
  managementPolicy: Mt5ManagementPolicy;
  entrySession: Mt5MarketSession;
  entryRegime: Mt5MarketRegime;
  correlationClusterTh: string;
  beTriggerR: number;
  trailTriggerR: number;
  trailLockR: number;
  timeStopHours: number;
  partialTpTriggerR?: number;
  chandelierAtrMult?: number;
  atrAtEntry?: number;
  paramVersion: number;
  correlationCapped?: boolean;
}

export interface Mt5ExperimentLeaderboardRow {
  experimentId: Mt5ExperimentId;
  shortNameTh: string;
  pillarTh: string;
  hypothesisTh: string;
  targetRr: number;
  managementPolicy: Mt5ManagementPolicy;
  isBaseline: boolean;
  openCount: number;
  closedCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number | null;
  avgRMultiple: number;
  alphaVsBaselineR: number | null;
  expectancyUsd: number;
  netPnlUsd: number;
  unrealizedPnlUsd: number;
  fastSlCount: number;
  fastSlRatePct: number;
  avgLeftOnTableR: number;
  slSweptCount: number;
  beChokedCount: number;
  exitEfficiencyPct: number | null;
  activeParams: Mt5ExperimentParams;
  executionDiagnosisTh: string;
  verdict: 'PROMISING' | 'NEEDS_DATA' | 'WEAK';
  verdictTh: string;
}

const CLUSTER_LABEL_TH: Record<Mt5CorrelationClusterKey, string> = {
  USD_SHORT: 'เดิมพัน USD อ่อน (ทอง/เงิน/EUR/GBP ขึ้น · USDJPY ลง)',
  USD_LONG: 'เดิมพัน USD แข็ง (ทอง/เงิน/EUR/GBP ลง · USDJPY ขึ้น)',
  RISK_ON: 'สินทรัพย์เสี่ยงขาขึ้น (ดัชนีหุ้นสหรัฐ + คริปโต BUY)',
  RISK_OFF: 'สินทรัพย์เสี่ยงขาลง (ดัชนีหุ้นสหรัฐ + คริปโต SELL)',
};

export function classifyCorrelationCluster(symbol: Mt5Symbol, side: Mt5Side): {
  cluster: Mt5CorrelationClusterKey;
  labelTh: string;
} {
  if (symbol === 'XAUUSD' || symbol === 'XAGUSD' || symbol === 'EURUSD' || symbol === 'GBPUSD') {
    const cluster: Mt5CorrelationClusterKey = side === 'BUY' ? 'USD_SHORT' : 'USD_LONG';
    return { cluster, labelTh: CLUSTER_LABEL_TH[cluster] };
  }
  if (symbol === 'USDJPY') {
    const cluster: Mt5CorrelationClusterKey = side === 'BUY' ? 'USD_LONG' : 'USD_SHORT';
    return { cluster, labelTh: CLUSTER_LABEL_TH[cluster] };
  }
  const cluster: Mt5CorrelationClusterKey = side === 'BUY' ? 'RISK_ON' : 'RISK_OFF';
  return { cluster, labelTh: CLUSTER_LABEL_TH[cluster] };
}

export function computeCorrelationExposureAudit(
  openTickets: Array<{ symbol: Mt5Symbol; side: Mt5Side; riskPct: number }>,
  maxClusterRiskPct = 3.0,
): Mt5CorrelationExposureAudit {
  const agg: Record<Mt5CorrelationClusterKey, { riskPct: number; symbols: string[] }> = {
    USD_SHORT: { riskPct: 0, symbols: [] },
    USD_LONG: { riskPct: 0, symbols: [] },
    RISK_ON: { riskPct: 0, symbols: [] },
    RISK_OFF: { riskPct: 0, symbols: [] },
  };
  let totalOpenRiskPct = 0;
  for (const t of openTickets) {
    const { cluster } = classifyCorrelationCluster(t.symbol, t.side);
    const r = Number.isFinite(t.riskPct) ? Math.max(0, t.riskPct) : 0;
    agg[cluster].riskPct = roundToDecimals(agg[cluster].riskPct + r, 2);
    agg[cluster].symbols.push(`${t.side === 'BUY' ? '↑' : '↓'}${t.symbol}`);
    totalOpenRiskPct = roundToDecimals(totalOpenRiskPct + r, 2);
  }

  const clusters: Mt5CorrelationClusterSummary[] = (
    ['USD_SHORT', 'USD_LONG', 'RISK_ON', 'RISK_OFF'] as Mt5CorrelationClusterKey[]
  ).map((cluster) => ({
    cluster,
    labelTh: CLUSTER_LABEL_TH[cluster],
    riskPct: agg[cluster].riskPct,
    maxCapPct: maxClusterRiskPct,
    exceedsCap: agg[cluster].riskPct > maxClusterRiskPct + 0.05,
    symbols: agg[cluster].symbols,
  }));

  const hot = clusters.filter((c) => c.exceedsCap);
  const cappedWarningTh =
    hot.length > 0
      ? `เตือนความเสี่ยงซ้อนทิศเดียวกัน: ${hot.map((h) => `${h.cluster} ${h.riskPct.toFixed(2)}% > เพดาน ${maxClusterRiskPct.toFixed(1)}%`).join(' · ')} — ระบบจะลดไซซ์ไม้อื่นในกลุ่มเดียวกันอัตโนมัติ`
      : null;

  return {
    maxClusterRiskPct,
    totalOpenRiskPct,
    cappedWarningTh,
    clusters,
  };
}

export function createInitialMt5TuningStore(): Mt5TuningStore {
  const paramsByExp = {} as Record<Mt5ExperimentId, Mt5ExperimentParams>;
  for (const spec of MT5_CORE_EXPERIMENTS) {
    paramsByExp[spec.id] = {
      ...spec.defaultParams,
      version: 1,
    };
  }
  return {
    autoTuneEnabled: true,
    minClosedForAutoTune: 5,
    paramsByExp,
    pendingProposals: [],
    history: [],
    activeCanaries: [],
    completedCanaries: [],
    totalTrialsCount: 0,
  };
}

export function getActiveExperimentParams(
  expId: Mt5ExperimentId,
  tuningStore?: Mt5TuningStore | null,
): Mt5ExperimentParams {
  const spec = MT5_EXPERIMENT_MAP[expId] || MT5_EXPERIMENT_MAP.EXP_STRUCTURE_PULLBACK;
  const saved = tuningStore?.paramsByExp?.[expId];
  if (!saved) {
    return { ...spec.defaultParams, version: 1 };
  }
  return {
    slAtrMult: Number.isFinite(saved.slAtrMult) ? saved.slAtrMult : spec.defaultParams.slAtrMult,
    targetRr: Number.isFinite(saved.targetRr) ? saved.targetRr : spec.defaultParams.targetRr,
    riskPctScale: Number.isFinite(saved.riskPctScale) ? saved.riskPctScale : spec.defaultParams.riskPctScale,
    beTriggerR: Number.isFinite(saved.beTriggerR) ? saved.beTriggerR : spec.defaultParams.beTriggerR,
    trailTriggerR: Number.isFinite(saved.trailTriggerR) ? saved.trailTriggerR : spec.defaultParams.trailTriggerR,
    trailLockR: Number.isFinite(saved.trailLockR) ? saved.trailLockR : spec.defaultParams.trailLockR,
    timeStopHours: Number.isFinite(saved.timeStopHours) ? saved.timeStopHours : spec.defaultParams.timeStopHours,
    partialTpTriggerR:
      Number.isFinite(saved.partialTpTriggerR)
        ? saved.partialTpTriggerR
        : spec.defaultParams.partialTpTriggerR ?? 1.25,
    chandelierAtrMult:
      Number.isFinite(saved.chandelierAtrMult)
        ? saved.chandelierAtrMult
        : spec.defaultParams.chandelierAtrMult ?? 2.0,
    version: Math.max(1, Math.floor(saved.version || 1)),
    lastTunedUtc: saved.lastTunedUtc,
    lastReasonTh: saved.lastReasonTh,
  };
}

function clampVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Guardrail Clamper ("ค่อยๆ ปรับไปทีละนิด"):
 * - NEVER modifies `EXP_CONTROL_BASELINE` (keeps benchmark immutable).
 * - Bounds every single step delta so neither AI nor diagnostics can make wild jumps.
 */
export function clampTunedExperimentParams(
  expId: Mt5ExperimentId,
  current: Mt5ExperimentParams,
  deltas: {
    slAtrMultDelta?: number;
    targetRrDelta?: number;
    riskPctScaleDelta?: number;
    beTriggerRDelta?: number;
    trailTriggerRDelta?: number;
    trailLockRDelta?: number;
    timeStopHoursDelta?: number;
  },
): {
  changed: boolean;
  next: Mt5ExperimentParams;
  deltaSummaryTh: string;
} {
  if (expId === 'EXP_CONTROL_BASELINE') {
    return {
      changed: false,
      next: { ...current },
      deltaSummaryTh: 'ล็อกกลุ่มควบคุม (Baseline) ไม่ให้ปรับพารามิเตอร์เพื่อรักษาเกณฑ์วัด Alpha',
    };
  }

  const nextSl = roundToDecimals(
    clampVal(current.slAtrMult + clampVal(deltas.slAtrMultDelta ?? 0, -0.2, 0.2), 0.65, 2.2),
    2,
  );
  const nextRr = roundToDecimals(
    clampVal(current.targetRr + clampVal(deltas.targetRrDelta ?? 0, -0.35, 0.35), 1.8, 4.5),
    2,
  );
  const nextRiskScale = roundToDecimals(
    clampVal(current.riskPctScale + clampVal(deltas.riskPctScaleDelta ?? 0, -0.15, 0.15), 0.35, 1.25),
    2,
  );
  const nextBe = roundToDecimals(
    clampVal(current.beTriggerR + clampVal(deltas.beTriggerRDelta ?? 0, -0.25, 0.25), 0.75, 2.0),
    2,
  );
  const nextTrailTrigger = roundToDecimals(
    clampVal(
      current.trailTriggerR + clampVal(deltas.trailTriggerRDelta ?? 0, -0.3, 0.3),
      Math.max(nextBe + 0.4, 1.3),
      3.4,
    ),
    2,
  );
  const nextTrailLock = roundToDecimals(
    clampVal(
      current.trailLockR + clampVal(deltas.trailLockRDelta ?? 0, -0.2, 0.2),
      0.4,
      Math.max(0.5, nextTrailTrigger - 0.5),
    ),
    2,
  );
  const nextTimeStop = Math.round(
    clampVal(current.timeStopHours + clampVal(deltas.timeStopHoursDelta ?? 0, -12, 12), 24, 96),
  );

  const parts: string[] = [];
  if (nextSl !== current.slAtrMult) parts.push(`SL ${current.slAtrMult}× → ${nextSl}× ATR`);
  if (nextRr !== current.targetRr) parts.push(`เป้า TP 1:${current.targetRr} → 1:${nextRr}`);
  if (nextRiskScale !== current.riskPctScale) parts.push(`ตัวคูณเสี่ยง ${current.riskPctScale} → ${nextRiskScale}`);
  if (nextBe !== current.beTriggerR) parts.push(`กันทุน BE +${current.beTriggerR}R → +${nextBe}R`);
  if (nextTrailTrigger !== current.trailTriggerR) parts.push(`Trail +${current.trailTriggerR}R → +${nextTrailTrigger}R`);
  if (nextTrailLock !== current.trailLockR) parts.push(`ล็อกกำไร +${current.trailLockR}R → +${nextTrailLock}R`);
  if (nextTimeStop !== current.timeStopHours) parts.push(`Time-Stop ${current.timeStopHours}h → ${nextTimeStop}h`);

  if (parts.length === 0) {
    return { changed: false, next: { ...current }, deltaSummaryTh: 'คงพารามิเตอร์เดิม' };
  }

  return {
    changed: true,
    next: {
      ...current,
      slAtrMult: nextSl,
      targetRr: nextRr,
      riskPctScale: nextRiskScale,
      beTriggerR: nextBe,
      trailTriggerR: nextTrailTrigger,
      trailLockR: nextTrailLock,
      timeStopHours: nextTimeStop,
      version: current.version + 1,
    },
    deltaSummaryTh: parts.join(' · '),
  };
}

/**
 * Deterministic Execution Leak Detector:
 * Separates "Right Concept, Wrong Exit/SL Parameter" from "Weak Concept".
 * Specifically detects:
 * 1) EXIT_TOO_EARLY: Trades hit TP or closed early, then kept running significantly (+0.75R left on table).
 * 2) BE_CHOKED_WINNER: BE_AND_TRAIL trades reached +1R, got stopped at ~0R, then ran to >= +1.8R.
 * 3) SL_TOO_TIGHT: High rate of fast SL (<2h) or SL swept then reversed to >= +1.5R.
 * 4) TIME_STOP_TOO_EARLY: TIME_STOP trades closed stagnant, then broke out >= +1.2R within 24h.
 */
export function diagnoseExperimentExecution(
  expId: Mt5ExperimentId,
  closedTickets: Mt5Ticket[],
  currentParams: Mt5ExperimentParams,
  nowIso = new Date().toISOString(),
): {
  diagnosisCode: Mt5ExecutionDiagnosisCode;
  diagnosisLabelTh: string;
  avgLeftOnTableR: number;
  slSweptCount: number;
  beChokedCount: number;
  exitEfficiencyPct: number | null;
  proposal: Mt5ParamTuningProposal | null;
} {
  const spec = MT5_EXPERIMENT_MAP[expId];
  const closed = closedTickets.filter((t) => t.experimentId === expId);

  let sumLeft = 0;
  let leftSamples = 0;
  let slSweptCount = 0;
  let beChokedCount = 0;
  let timeStopEarlyCount = 0;
  let fastSlCount = 0;
  let wins = 0;
  let sumR = 0;
  let sumEfficiency = 0;
  let effSamples = 0;

  for (const t of closed) {
    const r = t.rMultiple ?? 0;
    sumR += r;
    if ((t.realizedPnlUsd ?? 0) > 0) wins += 1;
    const peakR = Math.max(t.postCloseMaxR ?? 0, t.maxFavorableR ?? 0, r);
    const leftR = Math.max(0, t.leftOnTableR ?? Math.max(0, peakR - r));

    if (peakR >= 0.5) {
      sumLeft += leftR;
      leftSamples += 1;
      if (r > 0 && peakR > 0) {
        sumEfficiency += Math.min(100, (r / peakR) * 100);
        effSamples += 1;
      }
    }
    if (t.slSweptThenRan) slSweptCount += 1;
    if (t.status === 'HIT_SL' && (t.holdHours ?? 99) < 2 && r <= -0.35) fastSlCount += 1;
    if (t.status === 'HIT_SL' && t.beMovedAt && r >= -0.15 && r <= 0.25 && peakR >= 1.6) {
      beChokedCount += 1;
    }
    if (t.status === 'TIME_STOP' && peakR >= 1.2 && r < 0.5) {
      timeStopEarlyCount += 1;
    }
  }

  const closedCount = closed.length;
  const winRatePct = closedCount > 0 ? roundToDecimals((wins / closedCount) * 100, 1) : 0;
  const avgRMultiple = closedCount > 0 ? roundToDecimals(sumR / closedCount, 2) : 0;
  const avgLeftOnTableR = leftSamples > 0 ? roundToDecimals(sumLeft / leftSamples, 2) : 0;
  const exitEfficiencyPct = effSamples > 0 ? roundToDecimals(sumEfficiency / effSamples, 1) : null;

  if (closedCount < 2) {
    return {
      diagnosisCode: 'HOLD_STEADY',
      diagnosisLabelTh: 'กำลังสะสมสถิติ MFE/หลังปิดไม้ (รออย่างน้อย 2 ไม้ปิดจบ)',
      avgLeftOnTableR,
      slSweptCount,
      beChokedCount,
      exitEfficiencyPct,
      proposal: null,
    };
  }

  const evidenceStats = {
    closedCount,
    winRatePct,
    avgRMultiple,
    avgLeftOnTableR,
    slSweptCount,
    beChokedCount,
  };

  let diagnosisCode: Mt5ExecutionDiagnosisCode = 'HOLD_STEADY';
  let diagnosisLabelTh = 'พารามิเตอร์ปัจจุบันสมดุล ยังไม่ต้องรีบปรับ';
  let rationaleTh = '';
  let deltas: Parameters<typeof clampTunedExperimentParams>[2] | null = null;

  // Priority 1: BE choked winners (concept right, BE moved too early)
  if (spec.managementPolicy === 'BE_AND_TRAIL' && beChokedCount >= 2) {
    diagnosisCode = 'BE_CHOKED_WINNER';
    diagnosisLabelTh = `แนวคิดถูก แต่เลื่อนกันทุนไวไป (โดนปัดเสมอแล้ววิ่งต่อ ${beChokedCount} ไม้)`;
    rationaleTh = `พบ ${beChokedCount} ไม้ที่เข้าถูกทางแต่โดนปัด Breakeven ที่ +${currentParams.beTriggerR}R แล้วราคาวิ่งต่อไปเกิน +1.6R — เสนอค่อยๆ ขยับจุดกันทุนให้หายใจได้มากขึ้นทีละนิด`;
    deltas = { beTriggerRDelta: 0.2, trailTriggerRDelta: 0.25 };
  }
  // Priority 2: Time-stop closed right before breakout
  else if (spec.managementPolicy === 'TIME_STOP_48H' && timeStopEarlyCount >= 2) {
    diagnosisCode = 'TIME_STOP_TOO_EARLY';
    diagnosisLabelTh = `แนวคิดถูก แต่ Time-Stop ตัดไวไป (ปิดแล้วพุ่งต่อ ${timeStopEarlyCount} ไม้)`;
    rationaleTh = `พบ ${timeStopEarlyCount} ไม้ที่โดนตัด Time-Stop ที่ ${currentParams.timeStopHours} ชม. แต่ราคาวิ่งทะลุ +1.2R ภายใน 24 ชม. ถัดมา — เสนอขยายเวลาถือเพิ่ม +12 ชม.`;
    deltas = { timeStopHoursDelta: 12 };
  }
  // Priority 3: Left significant profit on the table (TP too tight / closed too early)
  else if (avgLeftOnTableR >= 0.75 && (avgRMultiple >= 0.2 || wins >= Math.ceil(closedCount * 0.4))) {
    diagnosisCode = 'EXIT_TOO_EARLY';
    diagnosisLabelTh = `แนวคิดถูกแต่ปิดกำไรไวเกิน (เหลือกำไรทิ้งบนโต๊ะเฉลี่ย +${avgLeftOnTableR.toFixed(2)}R)`;
    rationaleTh = `ไม้ในแกน ${spec.shortNameTh} วิ่งถูกทางแต่ปิดจบก่อนปล่อยรัน ทำให้เสียโอกาสกำไรหลังปิดเฉลี่ย +${avgLeftOnTableR.toFixed(2)}R — เสนอค่อยๆ ขยับเป้า Take Profit ขึ้นทีละ +0.3R`;
    deltas = { targetRrDelta: 0.3 };
  }
  // Priority 4: SL too tight (swept then reversed to winner, or frequent <2h SL hits)
  else if (slSweptCount >= 2 || (fastSlCount >= 2 && fastSlCount / closedCount >= 0.4)) {
    diagnosisCode = 'SL_TOO_TIGHT';
    diagnosisLabelTh = `ทิศทางถูกแต่ SL แคบโดนสะบัด (กวาด SL แล้ววิ่งต่อ ${slSweptCount} ไม้ · SL ไว ${fastSlCount} ไม้)`;
    rationaleTh = `พบการโดนกวาด SL แล้วราคากลับไปวิ่งถูกทาง ${slSweptCount} ไม้ (และโดน SL ไว <2 ชม. ${fastSlCount} ไม้) — เสนอค่อยๆ ขยายระยะ SL เพิ่ม +0.15× ATR (ระบบจะลด Lot อัตโนมัติให้เสี่ยง $ เท่าเดิม)`;
    deltas = { slAtrMultDelta: 0.15 };
  }
  // Priority 5: Negative expectancy without execution leak -> reduce risk scale gently
  else if (closedCount >= 4 && avgRMultiple <= -0.35 && slSweptCount === 0 && avgLeftOnTableR < 0.4) {
    diagnosisCode = 'CONCEPT_WEAK_FILTER';
    diagnosisLabelTh = `ผลเฉลี่ยติดลบ (${avgRMultiple.toFixed(2)}R) โดยไม่ได้เกิดจาก SL แคบ — ควรลดไซซ์เสี่ยงชั่วคราว`;
    rationaleTh = `แกน ${spec.shortNameTh} ปิดครบ ${closedCount} ไม้แต่เฉลี่ย ${avgRMultiple.toFixed(2)}R และไม่ได้โดนกวาด SL แล้ววิ่งต่อ — เสนอค่อยๆ ลดตัวคูณความเสี่ยงลง -0.15 เพื่อปกป้องพอร์ตระหว่างเก็บตัวอย่างเพิ่ม`;
    deltas = { riskPctScaleDelta: -0.15 };
  }

  let proposal: Mt5ParamTuningProposal | null = null;
  if (deltas && !spec.isBaseline) {
    const clamped = clampTunedExperimentParams(expId, currentParams, deltas);
    if (clamped.changed) {
      proposal = {
        id: `tune_${expId}_${Date.parse(nowIso) || Date.now()}`,
        experimentId: expId,
        experimentNameTh: spec.shortNameTh,
        source: 'QUANT_DIAGNOSTIC',
        diagnosisCode,
        diagnosisLabelTh,
        rationaleTh,
        currentParams,
        proposedParams: {
          ...clamped.next,
          lastTunedUtc: nowIso,
          lastReasonTh: rationaleTh,
        },
        deltaSummaryTh: clamped.deltaSummaryTh,
        evidenceStats,
        createdUtc: nowIso,
        status: 'PENDING',
      };
    }
  }

  return {
    diagnosisCode,
    diagnosisLabelTh,
    avgLeftOnTableR,
    slSweptCount,
    beChokedCount,
    exitEfficiencyPct,
    proposal,
  };
}

export function applyParamTuningProposal(
  store: Mt5TuningStore,
  proposalId: string,
  nowIso = new Date().toISOString(),
  preMetricsOverride?: { closedCount: number; avgRMultiple: number; winRatePct: number },
): {
  ok: boolean;
  errorTh?: string;
  nextStore: Mt5TuningStore;
  appliedEntry?: Mt5ParamTuningHistoryEntry;
} {
  const idx = store.pendingProposals.findIndex((p) => p.id === proposalId && p.status === 'PENDING');
  if (idx === -1) {
    return { ok: false, errorTh: 'ไม่พบข้อเสนอปรับพารามิเตอร์ที่รออนุมัติ', nextStore: store };
  }
  const prop = store.pendingProposals[idx];
  if (prop.experimentId === 'EXP_CONTROL_BASELINE') {
    return { ok: false, errorTh: 'ห้ามปรับพารามิเตอร์ของกลุ่มควบคุม (Control Baseline)', nextStore: store };
  }

  const prevParams = getActiveExperimentParams(prop.experimentId, store);
  const nextParams: Mt5ExperimentParams = {
    ...prop.proposedParams,
    version: prevParams.version + 1,
    lastTunedUtc: nowIso,
    lastReasonTh: prop.rationaleTh,
  };

  const entry: Mt5ParamTuningHistoryEntry = {
    id: `hist_${prop.experimentId}_v${nextParams.version}_${Date.parse(nowIso) || Date.now()}`,
    proposalId: prop.id,
    experimentId: prop.experimentId,
    experimentNameTh: prop.experimentNameTh,
    source: prop.source,
    diagnosisCode: prop.diagnosisCode,
    rationaleTh: prop.rationaleTh,
    deltaSummaryTh: prop.deltaSummaryTh,
    previousParams: prevParams,
    nextParams,
    appliedUtc: nowIso,
    preMetrics: preMetricsOverride || {
      closedCount: prop.evidenceStats.closedCount,
      avgRMultiple: prop.evidenceStats.avgRMultiple,
      winRatePct: prop.evidenceStats.winRatePct,
    },
  };

  const nextPending = store.pendingProposals.map((p) =>
    p.id === proposalId
      ? { ...p, status: 'APPLIED' as const, appliedUtc: nowIso }
      : p.experimentId === prop.experimentId && p.status === 'PENDING'
        ? { ...p, status: 'REJECTED' as const }
        : p,
  );

  // Spawn an automatic Shadow A/B Canary comparing previous version (shadow) vs new version (live) over 6 trades
  const newCanary: Mt5ShadowCanaryRecord = {
    id: `canary_${prop.experimentId}_v${nextParams.version}_${Date.parse(nowIso) || Date.now()}`,
    historyId: entry.id,
    experimentId: prop.experimentId,
    experimentNameTh: prop.experimentNameTh,
    baselineVersion: prevParams.version,
    candidateVersion: nextParams.version,
    baselineParams: {
      slAtrMult: prevParams.slAtrMult,
      targetRr: prevParams.targetRr,
      beTriggerR: prevParams.beTriggerR,
      trailTriggerR: prevParams.trailTriggerR,
      trailLockR: prevParams.trailLockR,
      timeStopHours: prevParams.timeStopHours,
    },
    candidateParams: {
      slAtrMult: nextParams.slAtrMult,
      targetRr: nextParams.targetRr,
      beTriggerR: nextParams.beTriggerR,
      trailTriggerR: nextParams.trailTriggerR,
      trailLockR: nextParams.trailLockR,
      timeStopHours: nextParams.timeStopHours,
    },
    startedUtc: nowIso,
    targetPairedTrades: 6,
    pairs: [],
    status: 'ACTIVE',
    verdictTh: `เริ่มเทียบ A/B คู่ขนาน (0/6 ไม้): v${nextParams.version} จริง vs v${prevParams.version} เงา (Auto-Rollback หากแพ้)`,
  };
  const nextActiveCanaries = [
    newCanary,
    ...(store.activeCanaries || []).filter((c) => c.experimentId !== prop.experimentId),
  ].slice(0, 12);

  return {
    ok: true,
    appliedEntry: entry,
    nextStore: {
      ...store,
      paramsByExp: {
        ...store.paramsByExp,
        [prop.experimentId]: nextParams,
      },
      pendingProposals: nextPending.filter((p) => p.status === 'PENDING').slice(0, 20),
      history: [entry, ...store.history].slice(0, 60),
      activeCanaries: nextActiveCanaries,
      totalTrialsCount: (store.totalTrialsCount ?? store.history.length) + 1,
    },
  };
}

export function rollbackParamTuningHistory(
  store: Mt5TuningStore,
  historyId: string,
  nowIso = new Date().toISOString(),
): {
  ok: boolean;
  errorTh?: string;
  nextStore: Mt5TuningStore;
} {
  const entry = store.history.find((h) => h.id === historyId && !h.rolledBackUtc);
  if (!entry) {
    return { ok: false, errorTh: 'ไม่พบประวัติการปรับพารามิเตอร์ที่จะย้อนกลับ', nextStore: store };
  }
  const current = getActiveExperimentParams(entry.experimentId, store);
  const restored: Mt5ExperimentParams = {
    ...entry.previousParams,
    version: current.version + 1,
    lastTunedUtc: nowIso,
    lastReasonTh: `ย้อนกลับจากการปรับ v${entry.nextParams.version} (${entry.deltaSummaryTh})`,
  };

  return {
    ok: true,
    nextStore: {
      ...store,
      paramsByExp: {
        ...store.paramsByExp,
        [entry.experimentId]: restored,
      },
      history: store.history.map((h) => (h.id === historyId ? { ...h, rolledBackUtc: nowIso } : h)),
      activeCanaries: (store.activeCanaries || []).filter((c) => c.historyId !== historyId),
    },
  };
}

/**
 * Evaluates active Shadow A/B Canaries on settled trades and automatically rolls back
 * any tuned parameter version that underperforms its shadow baseline across the paired sample.
 */
export function processSettledTicketsForCanaries(
  store: Mt5TuningStore,
  settledTickets: Mt5Ticket[],
  nowIso = new Date().toISOString(),
): {
  nextStore: Mt5TuningStore;
  autoRolledBackIds: string[];
} {
  const active = store.activeCanaries || [];
  const completed = store.completedCanaries || [];
  if (active.length === 0 || settledTickets.length === 0) {
    return { nextStore: store, autoRolledBackIds: [] };
  }
  const evalRes = evaluateShadowCanaries(active, completed, settledTickets, nowIso);
  let working: Mt5TuningStore = {
    ...store,
    activeCanaries: evalRes.nextActive,
    completedCanaries: evalRes.nextCompleted,
  };
  const rolledIds: string[] = [];
  for (const histId of evalRes.autoRollbackHistoryIds) {
    const rb = rollbackParamTuningHistory(working, histId, nowIso);
    if (rb.ok) {
      working = rb.nextStore;
      rolledIds.push(histId);
    }
  }
  return { nextStore: working, autoRolledBackIds: rolledIds };
}

export function runDiagnosticScanForTuningStore(
  store: Mt5TuningStore,
  closedTickets: Mt5Ticket[],
  nowIso = new Date().toISOString(),
): {
  nextStore: Mt5TuningStore;
  newProposals: Mt5ParamTuningProposal[];
  autoApplied: Mt5ParamTuningHistoryEntry[];
} {
  const existingPendingByExp = new Set(
    store.pendingProposals.filter((p) => p.status === 'PENDING').map((p) => p.experimentId),
  );
  const nowMs = Date.parse(nowIso) || Date.now();
  let working: Mt5TuningStore = {
    ...store,
    paramsByExp: { ...store.paramsByExp },
    pendingProposals: [...store.pendingProposals],
    history: [...store.history],
    lastDiagnosticUtc: nowIso,
  };

  const newProposals: Mt5ParamTuningProposal[] = [];
  const autoApplied: Mt5ParamTuningHistoryEntry[] = [];

  for (const spec of MT5_CORE_EXPERIMENTS) {
    if (spec.isBaseline) continue;
    const current = getActiveExperimentParams(spec.id, working);
    const diag = diagnoseExperimentExecution(spec.id, closedTickets, current, nowIso);
    if (!diag.proposal) continue;

    // Rate-limit tuning per experiment: at most 1 auto-applied step every 24h
    const lastTunedMs = current.lastTunedUtc ? Date.parse(current.lastTunedUtc) : 0;
    const recentlyTuned = lastTunedMs > 0 && nowMs - lastTunedMs < 24 * 3_600_000;

    if (!existingPendingByExp.has(spec.id)) {
      working.pendingProposals.unshift(diag.proposal);
      newProposals.push(diag.proposal);
      existingPendingByExp.add(spec.id);

      if (
        working.autoTuneEnabled &&
        !recentlyTuned &&
        diag.proposal.evidenceStats.closedCount >= working.minClosedForAutoTune
      ) {
        const applied = applyParamTuningProposal(working, diag.proposal.id, nowIso);
        if (applied.ok && applied.appliedEntry) {
          working = applied.nextStore;
          autoApplied.push(applied.appliedEntry);
        }
      }
    }
  }

  working.pendingProposals = working.pendingProposals.filter((p) => p.status === 'PENDING').slice(0, 20);
  return { nextStore: working, newProposals, autoApplied };
}

export function ingestGeminiTuningProposals(
  store: Mt5TuningStore,
  aiProposals: Array<{
    experimentId: string;
    diagnosisCode?: string;
    rationaleTh: string;
    slAtrMultDelta?: number;
    targetRrDelta?: number;
    riskPctScaleDelta?: number;
    beTriggerRDelta?: number;
    trailTriggerRDelta?: number;
    trailLockRDelta?: number;
    timeStopHoursDelta?: number;
  }>,
  closedTickets: Mt5Ticket[],
  nowIso = new Date().toISOString(),
): {
  nextStore: Mt5TuningStore;
  addedProposals: Mt5ParamTuningProposal[];
  autoApplied: Mt5ParamTuningHistoryEntry[];
} {
  let working: Mt5TuningStore = {
    ...store,
    paramsByExp: { ...store.paramsByExp },
    pendingProposals: [...store.pendingProposals],
    history: [...store.history],
  };
  const addedProposals: Mt5ParamTuningProposal[] = [];
  const autoApplied: Mt5ParamTuningHistoryEntry[] = [];
  const nowMs = Date.parse(nowIso) || Date.now();

  for (const raw of aiProposals.slice(0, 4)) {
    const expId = raw.experimentId as Mt5ExperimentId;
    const spec = MT5_EXPERIMENT_MAP[expId];
    if (!spec || spec.isBaseline) continue;

    const current = getActiveExperimentParams(expId, working);
    const clamped = clampTunedExperimentParams(expId, current, {
      slAtrMultDelta: raw.slAtrMultDelta,
      targetRrDelta: raw.targetRrDelta,
      riskPctScaleDelta: raw.riskPctScaleDelta,
      beTriggerRDelta: raw.beTriggerRDelta,
      trailTriggerRDelta: raw.trailTriggerRDelta,
      trailLockRDelta: raw.trailLockRDelta,
      timeStopHoursDelta: raw.timeStopHoursDelta,
    });
    if (!clamped.changed) continue;

    const diag = diagnoseExperimentExecution(expId, closedTickets, current, nowIso);
    const closedForExp = closedTickets.filter((t) => t.experimentId === expId);
    const wins = closedForExp.filter((t) => (t.realizedPnlUsd ?? 0) > 0).length;
    const avgR =
      closedForExp.length > 0
        ? roundToDecimals(
            closedForExp.reduce((a, t) => a + (t.rMultiple ?? 0), 0) / closedForExp.length,
            2,
          )
        : 0;
    const allowedCodes: Mt5ExecutionDiagnosisCode[] = [
      'EXIT_TOO_EARLY',
      'BE_CHOKED_WINNER',
      'SL_TOO_TIGHT',
      'TIME_STOP_TOO_EARLY',
      'CONCEPT_WEAK_FILTER',
      'HOLD_STEADY',
    ];
    const code = allowedCodes.includes(raw.diagnosisCode as Mt5ExecutionDiagnosisCode)
      ? (raw.diagnosisCode as Mt5ExecutionDiagnosisCode)
      : diag.diagnosisCode;

    const proposal: Mt5ParamTuningProposal = {
      id: `aitune_${expId}_${nowMs}_${Math.random().toString(36).slice(2, 5)}`,
      experimentId: expId,
      experimentNameTh: spec.shortNameTh,
      source: 'GEMINI_AI',
      diagnosisCode: code,
      diagnosisLabelTh: `ข้อเสนอจาก Gemini AI (${code})`,
      rationaleTh: String(raw.rationaleTh || '').trim().slice(0, 320) || 'Gemini เสนอปรับพารามิเตอร์แบบค่อยเป็นค่อยไป',
      currentParams: current,
      proposedParams: {
        ...clamped.next,
        lastTunedUtc: nowIso,
        lastReasonTh: String(raw.rationaleTh || '').trim().slice(0, 260),
      },
      deltaSummaryTh: clamped.deltaSummaryTh,
      evidenceStats: {
        closedCount: closedForExp.length,
        winRatePct: closedForExp.length > 0 ? roundToDecimals((wins / closedForExp.length) * 100, 1) : 0,
        avgRMultiple: avgR,
        avgLeftOnTableR: diag.avgLeftOnTableR,
        slSweptCount: diag.slSweptCount,
        beChokedCount: diag.beChokedCount,
      },
      createdUtc: nowIso,
      status: 'PENDING',
    };

    // Replace older pending proposal for same experiment to keep queue clean
    working.pendingProposals = [
      proposal,
      ...working.pendingProposals.filter((p) => p.experimentId !== expId),
    ].slice(0, 20);
    addedProposals.push(proposal);

    const lastTunedMs = current.lastTunedUtc ? Date.parse(current.lastTunedUtc) : 0;
    const recentlyTuned = lastTunedMs > 0 && nowMs - lastTunedMs < 24 * 3_600_000;
    if (
      working.autoTuneEnabled &&
      !recentlyTuned &&
      closedForExp.length >= working.minClosedForAutoTune
    ) {
      const applied = applyParamTuningProposal(working, proposal.id, nowIso);
      if (applied.ok && applied.appliedEntry) {
        working = applied.nextStore;
        autoApplied.push(applied.appliedEntry);
      }
    }
  }

  return { nextStore: working, addedProposals, autoApplied };
}

function estimateAtr(s: Mt5StructureInput): number {
  const spec = MT5_INSTRUMENTS[s.symbol];
  const fallbackPct =
    spec.category === 'CRYPTO'
      ? 3.0
      : spec.category === 'METALS'
        ? 1.4
        : spec.category === 'INDEX'
          ? 1.15
          : 0.6;
  const pct = Math.max(0.35, s.avgDailyRangePct ?? fallbackPct);
  return Math.max(s.livePrice * (pct / 100), spec.defaultSpread * 6);
}

/**
 * Assigns every live MT5 symbol (all 10 pairs) across ALL 10 institutional trading experiments
 * (including Control Baseline, BE+Trail, Time-Stop 48h, and Post-News Drift), applies each
 * experiment's active tuned parameters, stamps Session & Regime, and enforces the 3.0%
 * directional Correlation Cluster Risk Cap.
 */
export function generateAllAssetExperimentSetups(
  ctx: Mt5PlaybookContext,
  playbookSignals: Mt5PlaybookCandidate[],
  balanceUsd = 10000,
  defaultRiskPct = 1.0,
  existingOpenTickets: Mt5Ticket[] = [],
  tuningStore?: Mt5TuningStore | null,
  nowIso = new Date().toISOString(),
  maxClusterRiskPct = 3.0,
): Mt5ExperimentSetup[] {
  const signalMap = new Map<Mt5Symbol, Mt5PlaybookCandidate>(
    playbookSignals.map((c) => [c.symbol, c]),
  );

  // Track experiment load so all 11 core experiments rotate evenly across the 10 live pairs
  const expCounts: Record<Mt5ExperimentId, number> = {
    EXP_CONTROL_BASELINE: 0,
    EXP_STRUCTURE_PULLBACK: 0,
    EXP_LIQUIDITY_SWEEP: 0,
    EXP_MACRO_CONFLUENCE: 0,
    EXP_ORDERFLOW_BREAKOUT: 0,
    EXP_RR_ASYMMETRY_3R: 0,
    EXP_VOL_SCALED_RISK: 0,
    EXP_MGMT_BREAKEVEN_TRAIL: 0,
    EXP_MGMT_TIME_STOP: 0,
    EXP_POST_NEWS_DRIFT: 0,
    EXP_MGMT_PARTIAL_CHANDELIER: 0,
  };
  for (const t of existingOpenTickets) {
    if (t.experimentId && t.experimentId in expCounts) {
      expCounts[t.experimentId as Mt5ExperimentId] += 1;
    }
  }

  // Track live directional cluster risk (USD_SHORT/USD_LONG/RISK_ON/RISK_OFF) against 3.0% cap
  const clusterRiskUsed: Record<Mt5CorrelationClusterKey, number> = {
    USD_SHORT: 0,
    USD_LONG: 0,
    RISK_ON: 0,
    RISK_OFF: 0,
  };
  for (const t of existingOpenTickets) {
    const { cluster } = classifyCorrelationCluster(t.symbol, t.side);
    clusterRiskUsed[cluster] = roundToDecimals(clusterRiskUsed[cluster] + (t.riskPct || 0), 2);
  }

  const entrySession = classifyMt5MarketSession(nowIso);
  const dxyUp = ctx.dxyChangePct != null && ctx.dxyChangePct >= 0.2;
  const dxyDown = ctx.dxyChangePct != null && ctx.dxyChangePct <= -0.2;
  const vixHigh = ctx.vix != null && ctx.vix >= 22;

  const setups: Mt5ExperimentSetup[] = [];

  for (const s of ctx.structures) {
    const spec = MT5_INSTRUMENTS[s.symbol];
    const price = s.livePrice;
    if (!Number.isFinite(price) || price <= 0) continue;

    const atr = estimateAtr(s);
    const high20 = s.high20d && s.high20d > 0 ? s.high20d : price + atr * 2.5;
    const low20 = s.low20d && s.low20d > 0 ? s.low20d : price - atr * 2.5;
    const span20 = Math.max(high20 - low20, atr * 1.6);
    const posIn20d = Math.max(0, Math.min(1, (price - low20) / span20));
    const ret5 = s.ret5dPct ?? s.change24hPct;
    const ret20 = s.ret20dPct ?? s.change24hPct * 2;
    const pb = signalMap.get(s.symbol);
    const entryRegime = classifyMt5MarketRegime({
      return20dPct: ret20,
      return5dPct: ret5,
      avgDailyRangePct: s.avgDailyRangePct,
      vix: ctx.vix,
    });

    const inverseDxy =
      s.symbol === 'XAUUSD' || s.symbol === 'XAGUSD' || s.symbol === 'EURUSD' || s.symbol === 'GBPUSD';
    const directDxy = s.symbol === 'USDJPY';

    // Determine primary directional bias from real structure + macro
    let side: Mt5Side;
    let isProbe = false;
    if (pb && (pb.action === 'BUY' || pb.action === 'SELL')) {
      side = pb.action;
    } else {
      isProbe = true;
      if (posIn20d <= 0.3) {
        side = 'BUY';
      } else if (posIn20d >= 0.7) {
        side = 'SELL';
      } else if (Math.abs(ret20) >= 0.5) {
        side = ret20 >= 0 ? 'BUY' : 'SELL';
      } else if (inverseDxy && (dxyDown || ctx.fredGoldBias === 'TAILWIND')) {
        side = 'BUY';
      } else if (inverseDxy && (dxyUp || ctx.fredGoldBias === 'HEADWIND')) {
        side = 'SELL';
      } else if (directDxy && dxyUp) {
        side = 'BUY';
      } else if (directDxy && dxyDown) {
        side = 'SELL';
      } else {
        side = ret5 >= 0 ? 'BUY' : 'SELL';
      }
    }

    // Strong load-balancing penalty (35) guarantees all 10 experiments receive 1 pair when opening 10 assets!
    const expScores: Array<{ id: Mt5ExperimentId; score: number }> = [
      {
        id: 'EXP_CONTROL_BASELINE',
        score: 20 - expCounts.EXP_CONTROL_BASELINE * 35,
      },
      {
        id: 'EXP_STRUCTURE_PULLBACK',
        score:
          (pb && pb.action !== 'WAIT' && pb.setupTypeTh.includes('เทรนด์') ? 28 : 15) +
          (Math.abs(ret20) >= 1.5 ? 8 : 0) -
          expCounts.EXP_STRUCTURE_PULLBACK * 35,
      },
      {
        id: 'EXP_LIQUIDITY_SWEEP',
        score:
          (posIn20d <= 0.3 || posIn20d >= 0.7 ? 26 : 13) +
          (pb?.setupTypeTh.includes('กรอบ') ? 8 : 0) -
          expCounts.EXP_LIQUIDITY_SWEEP * 35,
      },
      {
        id: 'EXP_MACRO_CONFLUENCE',
        score:
          (inverseDxy || directDxy ? 23 : 12) +
          (ctx.realYield10y != null || ctx.dxyChangePct != null ? 7 : 0) -
          expCounts.EXP_MACRO_CONFLUENCE * 35,
      },
      {
        id: 'EXP_ORDERFLOW_BREAKOUT',
        score:
          (s.symbol === 'XAUUSD' || spec.category === 'CRYPTO' || spec.category === 'INDEX' ? 22 : 12) +
          (Math.abs(s.change24hPct) >= 0.7 || ctx.paxgTakerBuyPct != null ? 7 : 0) -
          expCounts.EXP_ORDERFLOW_BREAKOUT * 35,
      },
      {
        id: 'EXP_RR_ASYMMETRY_3R',
        score: 19 + (Math.abs(ret20) >= 1.0 ? 6 : 0) - expCounts.EXP_RR_ASYMMETRY_3R * 35,
      },
      {
        id: 'EXP_VOL_SCALED_RISK',
        score:
          17 +
          (vixHigh || spec.category === 'CRYPTO' || (s.avgDailyRangePct ?? 0) >= 1.8 ? 9 : 3) -
          expCounts.EXP_VOL_SCALED_RISK * 35,
      },
      {
        id: 'EXP_MGMT_BREAKEVEN_TRAIL',
        score:
          19 +
          (entryRegime === 'TREND_UP' || entryRegime === 'TREND_DOWN' ? 7 : 2) -
          expCounts.EXP_MGMT_BREAKEVEN_TRAIL * 35,
      },
      {
        id: 'EXP_MGMT_TIME_STOP',
        score:
          18 +
          (entryRegime === 'SIDEWAYS_CHOP' ? 7 : 2) -
          expCounts.EXP_MGMT_TIME_STOP * 35,
      },
      {
        id: 'EXP_POST_NEWS_DRIFT',
        score:
          17 +
          (Math.abs(s.change24hPct) >= 0.75 || Math.abs(ret5) >= 1.2 ? 9 : 2) -
          expCounts.EXP_POST_NEWS_DRIFT * 35,
      },
      {
        id: 'EXP_MGMT_PARTIAL_CHANDELIER',
        score:
          20 +
          (entryRegime === 'TREND_UP' || entryRegime === 'TREND_DOWN' || spec.category === 'METALS' || spec.category === 'CRYPTO' ? 8 : 2) -
          expCounts.EXP_MGMT_PARTIAL_CHANDELIER * 35,
      },
    ];
    expScores.sort((a, b) => b.score - a.score);
    const chosenId = expScores[0].id;
    const expSpec = MT5_EXPERIMENT_MAP[chosenId];
    const activeParams = getActiveExperimentParams(chosenId, tuningStore);
    expCounts[chosenId] += 1;

    // For Control Baseline, strictly follow simple 20D trend direction (unfiltered benchmark)
    if (chosenId === 'EXP_CONTROL_BASELINE') {
      side = ret20 >= 0 ? 'BUY' : 'SELL';
    } else if (chosenId === 'EXP_POST_NEWS_DRIFT' && Math.abs(s.change24hPct) >= 0.35) {
      side = s.change24hPct >= 0 ? 'BUY' : 'SELL';
    }

    // Risk sizing per experiment (using active tuned riskPctScale)
    let riskPct = roundToDecimals(Math.max(0.35, defaultRiskPct * activeParams.riskPctScale), 2);
    if (vixHigh && chosenId !== 'EXP_CONTROL_BASELINE' && chosenId !== 'EXP_VOL_SCALED_RISK') {
      riskPct = roundToDecimals(Math.max(0.45, riskPct * 0.75), 2);
    }

    // Enforce Correlation & Directional Exposure Cap (3.0% per cluster)
    const { cluster, labelTh: correlationClusterTh } = classifyCorrelationCluster(s.symbol, side);
    let correlationCapped = false;
    const remainingClusterBudget = roundToDecimals(maxClusterRiskPct - clusterRiskUsed[cluster], 2);
    if (remainingClusterBudget < riskPct) {
      correlationCapped = true;
      riskPct = roundToDecimals(Math.max(0.35, Math.min(riskPct, Math.max(0.35, remainingClusterBudget))), 2);
    }
    clusterRiskUsed[cluster] = roundToDecimals(clusterRiskUsed[cluster] + riskPct, 2);

    // Compute structural Entry / SL / TP using active tuned parameters (slAtrMult & targetRr)
    const entryPrice = roundToDecimals(price, spec.decimals);
    const slDistRaw = Math.max(atr * activeParams.slAtrMult, spec.defaultSpread * 6);
    const targetMult = Math.max(activeParams.targetRr, 2.0) + 0.14; // spread buffer so net R:R >= target

    let stopLoss =
      side === 'BUY'
        ? roundToDecimals(entryPrice - slDistRaw, spec.decimals)
        : roundToDecimals(entryPrice + slDistRaw, spec.decimals);
    let takeProfit =
      side === 'BUY'
        ? roundToDecimals(entryPrice + slDistRaw * targetMult, spec.decimals)
        : roundToDecimals(entryPrice - slDistRaw * targetMult, spec.decimals);

    // Reuse playbook levels only when untouched v1 & non-custom target/baseline
    if (
      !isProbe &&
      pb &&
      pb.action === side &&
      pb.rrRatio >= 2.0 &&
      activeParams.version === 1 &&
      chosenId !== 'EXP_RR_ASYMMETRY_3R' &&
      chosenId !== 'EXP_CONTROL_BASELINE' &&
      chosenId !== 'EXP_MGMT_BREAKEVEN_TRAIL'
    ) {
      stopLoss = pb.stopLoss;
      takeProfit = pb.takeProfit;
    }

    let sizing = computeMt5LotSizing({
      symbol: s.symbol,
      side,
      entryPrice,
      stopLoss,
      takeProfit,
      balanceUsd,
      riskPct,
    });

    if (!sizing.valid || sizing.rrRatio < 2.0) {
      const safeSlDist = Math.max(slDistRaw, spec.defaultSpread * 8);
      const safeTpDist = safeSlDist * Math.max(activeParams.targetRr, 2.15) + spec.defaultSpread * 4;
      stopLoss =
        side === 'BUY'
          ? roundToDecimals(entryPrice - safeSlDist, spec.decimals)
          : roundToDecimals(entryPrice + safeSlDist, spec.decimals);
      takeProfit =
        side === 'BUY'
          ? roundToDecimals(entryPrice + safeTpDist, spec.decimals)
          : roundToDecimals(entryPrice - safeTpDist, spec.decimals);
      sizing = computeMt5LotSizing({
        symbol: s.symbol,
        side,
        entryPrice,
        stopLoss,
        takeProfit,
        balanceUsd,
        riskPct,
      });
    }

    if (!sizing.valid) continue;

    const structureLabelTh =
      pb?.structureLabelTh ||
      (ret20 >= 1.5
        ? 'โครงสร้างขาขึ้น 20D'
        : ret20 <= -1.5
          ? 'โครงสร้างขาลง 20D'
          : `แกว่งในกรอบ 20D (${Math.round(posIn20d * 100)}%)`);
    const macroFilterTh = pb?.macroFilterTh || 'สภาวะมหภาคปกติ';
    const capNote = correlationCapped
      ? ` · ลดไซซ์คุมกลุ่มสหสัมพันธ์ ${cluster} (${riskPct}%)`
      : '';

    const thesisTh = `[${expSpec.shortNameTh} v${activeParams.version}] ${side} ${s.symbol} · ${MT5_REGIME_LABEL_TH[entryRegime]} · 20D ${ret20 >= 0 ? '+' : ''}${ret20.toFixed(1)}% · R:R 1:${sizing.rrRatio.toFixed(2)}${capNote}`;
    const invalidationTh = `ตัดขาดทุนทันทีหากหลุดโครงสร้าง SL ${formatMt5Price(s.symbol, stopLoss)} (เสี่ยง $${sizing.actualRiskUsd.toFixed(2)})`;

    setups.push({
      symbol: s.symbol,
      side,
      experimentId: chosenId,
      experimentNameTh: expSpec.shortNameTh,
      setupTypeTh: `${expSpec.shortNameTh}${isProbe ? ' (Lab)' : ''}`,
      entryPrice,
      stopLoss,
      takeProfit,
      riskPct,
      rrRatio: sizing.rrRatio,
      lots: sizing.lots,
      riskUsd: sizing.actualRiskUsd,
      confidenceScore: isProbe ? 58 : pb?.confidenceScore ?? 72,
      isProbe,
      thesisTh,
      invalidationTh,
      macroFilterTh,
      structureLabelTh,
      livePrice: price,
      managementPolicy: expSpec.managementPolicy,
      entrySession,
      entryRegime,
      correlationClusterTh,
      beTriggerR: activeParams.beTriggerR,
      trailTriggerR: activeParams.trailTriggerR,
      trailLockR: activeParams.trailLockR,
      timeStopHours: activeParams.timeStopHours,
      partialTpTriggerR: activeParams.partialTpTriggerR ?? 1.25,
      chandelierAtrMult: activeParams.chandelierAtrMult ?? 2.0,
      atrAtEntry: roundToDecimals(atr, spec.decimals),
      paramVersion: activeParams.version,
      correlationCapped,
    });
  }

  return setups;
}

export function summarizeSessionBreakdown(
  openTickets: Mt5Ticket[],
  closedTickets: Mt5Ticket[],
): Mt5SliceBreakdownRow[] {
  const sessions: Mt5MarketSession[] = ['ASIA', 'LONDON', 'NY_OVERLAP', 'NY_LATE'];
  return sessions.map((sess) => {
    const open = openTickets.filter(
      (t) => (t.entrySession ?? classifyMt5MarketSession(t.openedAt)) === sess,
    );
    const closed = closedTickets.filter(
      (t) => (t.entrySession ?? classifyMt5MarketSession(t.openedAt)) === sess,
    );
    let wins = 0;
    let losses = 0;
    let sumR = 0;
    let netPnlUsd = 0;
    for (const t of closed) {
      const pnl = t.realizedPnlUsd ?? 0;
      netPnlUsd += pnl;
      sumR += t.rMultiple ?? 0;
      if (pnl > 0.01) wins += 1;
      else if (pnl < -0.01) losses += 1;
    }
    return {
      key: sess,
      labelTh: MT5_SESSION_LABEL_TH[sess],
      openCount: open.length,
      closedCount: closed.length,
      wins,
      losses,
      winRatePct: closed.length > 0 ? roundToDecimals((wins / closed.length) * 100, 1) : 0,
      avgRMultiple: closed.length > 0 ? roundToDecimals(sumR / closed.length, 2) : 0,
      netPnlUsd: roundToDecimals(netPnlUsd, 2),
    };
  });
}

export function summarizeRegimeBreakdown(
  openTickets: Mt5Ticket[],
  closedTickets: Mt5Ticket[],
): Mt5SliceBreakdownRow[] {
  const regimes: Mt5MarketRegime[] = ['TREND_UP', 'TREND_DOWN', 'SIDEWAYS_CHOP', 'HIGH_VOL_STRESS'];
  return regimes.map((reg) => {
    const open = openTickets.filter((t) => (t.entryRegime ?? 'SIDEWAYS_CHOP') === reg);
    const closed = closedTickets.filter((t) => (t.entryRegime ?? 'SIDEWAYS_CHOP') === reg);
    let wins = 0;
    let losses = 0;
    let sumR = 0;
    let netPnlUsd = 0;
    for (const t of closed) {
      const pnl = t.realizedPnlUsd ?? 0;
      netPnlUsd += pnl;
      sumR += t.rMultiple ?? 0;
      if (pnl > 0.01) wins += 1;
      else if (pnl < -0.01) losses += 1;
    }
    return {
      key: reg,
      labelTh: MT5_REGIME_LABEL_TH[reg],
      openCount: open.length,
      closedCount: closed.length,
      wins,
      losses,
      winRatePct: closed.length > 0 ? roundToDecimals((wins / closed.length) * 100, 1) : 0,
      avgRMultiple: closed.length > 0 ? roundToDecimals(sumR / closed.length, 2) : 0,
      netPnlUsd: roundToDecimals(netPnlUsd, 2),
    };
  });
}

/**
 * Computes transparent leaderboard across all 10 institutional trading experiments,
 * including Alpha vs Control Baseline (`EXP_CONTROL_BASELINE`), Execution Leak metrics
 * (`avgLeftOnTableR`, `slSweptCount`, `exitEfficiencyPct`), and active tuned parameters.
 */
export function summarizeExperimentsLeaderboard(
  openTickets: Mt5Ticket[],
  closedTickets: Mt5Ticket[],
  tuningStore?: Mt5TuningStore | null,
): Mt5ExperimentLeaderboardRow[] {
  // Compute Control Baseline avgR first so every experiment gets honest Alpha vs Baseline
  const baselineClosed = closedTickets.filter((t) => t.experimentId === 'EXP_CONTROL_BASELINE');
  const baselineAvgR =
    baselineClosed.length > 0
      ? roundToDecimals(
          baselineClosed.reduce((acc, t) => acc + (t.rMultiple ?? 0), 0) / baselineClosed.length,
          2,
        )
      : null;

  const rows: Mt5ExperimentLeaderboardRow[] = MT5_CORE_EXPERIMENTS.map((spec) => {
    const open = openTickets.filter((t) => t.experimentId === spec.id);
    const closed = closedTickets.filter((t) => t.experimentId === spec.id);
    const activeParams = getActiveExperimentParams(spec.id, tuningStore);
    const diag = diagnoseExperimentExecution(spec.id, closedTickets, activeParams);

    let wins = 0;
    let losses = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let totalR = 0;
    let fastSlCount = 0;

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
        if (t.status === 'HIT_SL' && (t.holdHours ?? 99) < 2) {
          fastSlCount += 1;
        }
      }
    }

    const closedCount = closed.length;
    const winRatePct = closedCount > 0 ? roundToDecimals((wins / closedCount) * 100, 1) : 0;
    const profitFactor =
      grossLoss > 0 ? roundToDecimals(grossProfit / grossLoss, 2) : grossProfit > 0 ? 9.99 : null;
    const avgRMultiple = closedCount > 0 ? roundToDecimals(totalR / closedCount, 2) : 0;
    const alphaVsBaselineR =
      !spec.isBaseline && closedCount > 0 && baselineAvgR != null
        ? roundToDecimals(avgRMultiple - baselineAvgR, 2)
        : null;
    const netPnlUsd = roundToDecimals(grossProfit - grossLoss, 2);
    const expectancyUsd = closedCount > 0 ? roundToDecimals(netPnlUsd / closedCount, 2) : 0;
    const unrealizedPnlUsd = roundToDecimals(
      open.reduce((acc, t) => acc + (Number.isFinite(t.unrealizedPnlUsd) ? t.unrealizedPnlUsd : 0), 0),
      2,
    );
    const fastSlRatePct = closedCount > 0 ? roundToDecimals((fastSlCount / closedCount) * 100, 1) : 0;

    let verdict: 'PROMISING' | 'NEEDS_DATA' | 'WEAK' = 'NEEDS_DATA';
    let verdictTh = open.length > 0 ? `กำลังทดสอบ (${open.length} ไม้เปิดอยู่)` : 'รอสะสมข้อมูลปิดไม้';

    if (closedCount >= 3) {
      if (avgRMultiple >= 0.25 && netPnlUsd > 0) {
        verdict = 'PROMISING';
        verdictTh = `ได้เปรียบเชิงสถิติ (+${avgRMultiple.toFixed(2)}R / ชนะ ${winRatePct.toFixed(0)}%)`;
      } else if (avgRMultiple <= -0.2 || netPnlUsd < 0) {
        verdict = 'WEAK';
        verdictTh = `ยังแพ้ตลาด (${avgRMultiple.toFixed(2)}R — ควรปรับพารามิเตอร์/ตัวกรอง)`;
      } else {
        verdict = 'NEEDS_DATA';
        verdictTh = `ใกล้เคียงจุดคุ้มทุน (${avgRMultiple.toFixed(2)}R — รอตัวอย่างเพิ่ม)`;
      }
    }

    return {
      experimentId: spec.id,
      shortNameTh: spec.shortNameTh,
      pillarTh: spec.pillarTh,
      hypothesisTh: spec.hypothesisTh,
      targetRr: activeParams.targetRr,
      managementPolicy: spec.managementPolicy,
      isBaseline: Boolean(spec.isBaseline),
      openCount: open.length,
      closedCount,
      wins,
      losses,
      winRatePct,
      profitFactor,
      avgRMultiple,
      alphaVsBaselineR,
      expectancyUsd,
      netPnlUsd,
      unrealizedPnlUsd,
      fastSlCount,
      fastSlRatePct,
      avgLeftOnTableR: diag.avgLeftOnTableR,
      slSweptCount: diag.slSweptCount,
      beChokedCount: diag.beChokedCount,
      exitEfficiencyPct: diag.exitEfficiencyPct,
      activeParams,
      executionDiagnosisTh: diag.diagnosisLabelTh,
      verdict,
      verdictTh,
    };
  });

  return rows.sort((a, b) => {
    if (b.closedCount > 0 && a.closedCount === 0) return 1;
    if (a.closedCount > 0 && b.closedCount === 0) return -1;
    if (b.avgRMultiple !== a.avgRMultiple) return b.avgRMultiple - a.avgRMultiple;
    return b.openCount - a.openCount;
  });
}

/**
 * Builds a compact, high-signal prompt for free-tier Gemini models covering all 10 experiments,
 * Alpha vs Baseline, Correlation Guard, Session/Regime slices, and Post-Close Left-on-Table leaks.
 */
export function buildGeminiResearchPrompt(params: {
  state: Mt5PracticeLedgerState;
  summary: Mt5PerformanceSummary;
  experimentsLeaderboard: Mt5ExperimentLeaderboardRow[];
  zeroKeyIntel: ZeroKeyIntelPack | null;
  macro: { vix: number | null; dxyChangePct: number | null; blackoutActive: boolean; blackoutReasonTh: string };
  quantMetrics?: Mt5QuantMetricsSummary | null;
  cusumDriftAlerts?: Mt5CusumDriftAlert[] | null;
}): string {
  const { state, summary, experimentsLeaderboard, zeroKeyIntel, macro, quantMetrics, cusumDriftAlerts } = params;

  const corr = computeCorrelationExposureAudit(state.openTickets);
  const sessions = summarizeSessionBreakdown(state.openTickets, state.closedTickets);
  const regimes = summarizeRegimeBreakdown(state.openTickets, state.closedTickets);

  const openLines = state.openTickets
    .slice(0, 12)
    .map(
      (t) =>
        `- ${t.side} ${t.symbol} | ${t.experimentNameTh || t.setupTypeTh} v${t.paramVersion ?? 1} [${t.entrySession ?? 'ASIA'}/${t.entryRegime ?? 'SIDEWAYS_CHOP'}] | Now ${t.currentPrice} SL ${t.stopLoss} TP ${t.takeProfit} | MFE +${(t.maxFavorableR ?? 0).toFixed(2)}R | Swap $${(t.accruedSwapUsd ?? 0).toFixed(2)} | Unreal $${t.unrealizedPnlUsd.toFixed(2)}`,
    )
    .join('\n');

  const closedLines = state.closedTickets
    .slice(0, 12)
    .map(
      (t) =>
        `- ${t.status} ${t.side} ${t.symbol} | ${t.experimentId || 'MANUAL'} | Net $${(t.realizedPnlUsd ?? 0).toFixed(2)} (Swap $${(t.accruedSwapUsd ?? 0).toFixed(2)}, Slip $${(t.estimatedSlippageUsd ?? 0).toFixed(2)}) (${t.rMultiple ?? 0}R) | PostClosePeak +${(t.postCloseMaxR ?? 0).toFixed(2)}R | LeftOnTable +${(t.leftOnTableR ?? 0).toFixed(2)}R${t.slSweptThenRan ? ' [SL_SWEPT_THEN_RAN]' : ''} | Hold ${t.holdHours ?? 0}h`,
    )
    .join('\n');

  const expLines = experimentsLeaderboard
    .map((e) => {
      const alphaStr =
        e.alphaVsBaselineR != null
          ? `Alpha ${e.alphaVsBaselineR >= 0 ? '+' : ''}${e.alphaVsBaselineR}R`
          : e.isBaseline
            ? 'BASELINE'
            : 'Alpha N/A';
      return `- ${e.experimentId} (${e.shortNameTh} v${e.activeParams.version}, SL ${e.activeParams.slAtrMult}x, TP 1:${e.activeParams.targetRr}): เปิด ${e.openCount} | ปิด ${e.closedCount} (W${e.wins}/L${e.losses}, WR ${e.winRatePct}%, Avg ${e.avgRMultiple}R, ${alphaStr}, LeftOnTable +${e.avgLeftOnTableR}R, SLSwept=${e.slSweptCount}, BEChoked=${e.beChokedCount})`;
    })
    .join('\n');

  const sessionLine = sessions
    .map((s) => `${s.key}:เปิด${s.openCount}/ปิด${s.closedCount}(${s.avgRMultiple}R)`)
    .join(' | ');
  const regimeLine = regimes
    .map((r) => `${r.key}:เปิด${r.openCount}/ปิด${r.closedCount}(${r.avgRMultiple}R)`)
    .join(' | ');
  const clusterLine = corr.clusters
    .filter((c) => c.riskPct > 0)
    .map((c) => `${c.cluster}=${c.riskPct.toFixed(2)}%/${c.maxCapPct}%`)
    .join(' | ');

  const macroLine = [
    macro.vix != null ? `VIX=${macro.vix.toFixed(1)}` : null,
    macro.dxyChangePct != null ? `DXY=${macro.dxyChangePct >= 0 ? '+' : ''}${macro.dxyChangePct.toFixed(2)}%` : null,
    zeroKeyIntel?.fred.dfii10 ? `FRED_DFII10=${zeroKeyIntel.fred.dfii10.latestValue.toFixed(2)}% (${zeroKeyIntel.fred.goldMacroBias})` : null,
    zeroKeyIntel?.fred.yieldCurve2s10s != null ? `2s10s=${zeroKeyIntel.fred.yieldCurve2s10s >= 0 ? '+' : ''}${zeroKeyIntel.fred.yieldCurve2s10s.toFixed(2)}%` : null,
    zeroKeyIntel?.fred.hySpread ? `HY_OAS=${zeroKeyIntel.fred.hySpread.latestValue.toFixed(2)}%` : null,
    zeroKeyIntel?.paxgGold
      ? `PAXG_1H=${zeroKeyIntel.paxgGold.intradayTrend} TakerBuy=${zeroKeyIntel.paxgGold.takerBuyPct.toFixed(1)}%`
      : null,
    zeroKeyIntel?.cryptoDerivatives ? `CryptoDeriv: ${zeroKeyIntel.cryptoDerivatives.summaryTh}` : null,
    zeroKeyIntel?.cftcCot ? `CFTC_COT(${zeroKeyIntel.cftcCot.reportDate}): ${zeroKeyIntel.cftcCot.summaryTh}` : null,
    macro.blackoutActive ? `BLACKOUT=${macro.blackoutReasonTh}` : 'NoBlackout',
  ]
    .filter(Boolean)
    .join(' | ');

  const quantLine = quantMetrics
    ? `สถิติ Quant: SQN=${quantMetrics.sqn ?? 'N/A'} | DSR=${quantMetrics.deflatedSharpeProbPct ?? 'N/A'}% (Trials=${quantMetrics.trialsCount}, Overfit=${quantMetrics.overfitRisk}) | Sortino=${quantMetrics.sortinoRatio ?? 'N/A'} | Ulcer=${quantMetrics.ulcerIndex} | PeakEdge=${quantMetrics.peakEdgeHorizon ?? 'รอข้อมูล'}${quantMetrics.monteCarlo ? ` | MC_RoR50=${quantMetrics.monteCarlo.riskOf50PctRuinPct}% P95DD=${quantMetrics.monteCarlo.p95WorstDrawdownPct}%` : ''}`
    : '';
  const driftLine =
    cusumDriftAlerts && cusumDriftAlerts.some((a) => a.status !== 'STABLE')
      ? `แจ้งเตือน CUSUM Drift: ${cusumDriftAlerts
          .filter((a) => a.status !== 'STABLE')
          .map((a) => `${a.experimentId}=${a.status}(CUSUM ${a.cusumScore})`)
          .join(' | ')}`
      : '';

  return [
    `ข้อมูลสดห้องทดลอง MT5 Practice Desk (รอบตรวจที่ ${state.evalCyclesCount}, อัปเดต ${state.lastEvalUtc}):`,
    `พอร์ตซ้อม: Equity $${summary.equityUsd.toFixed(2)} (ผลตอบแทน ${summary.netReturnPct}% · MaxDD ${summary.maxDrawdownPct}% · DailyDD ${summary.dailyDrawdownPct}% · KillSwitch=${summary.killSwitchStatus} · Swapสะสม $${summary.totalAccruedSwapUsd.toFixed(2)} · Slippage $${summary.totalEstimatedSlippageUsd.toFixed(2)} · ปิดแล้ว ${summary.totalClosed} ไม้ · WR ${summary.winRatePct}% · Avg ${summary.avgRMultiple}R)`,
    quantLine,
    driftLine,
    `มหภาค & Orderflow & Derivatives & COT สด: ${macroLine || 'ปกติ'}`,
    `ความเสี่ยงสหสัมพันธ์ (Correlation Cap ${corr.maxClusterRiskPct}%): ${clusterLine || 'ว่าง'}`,
    `แยกตามช่วงเวลาตลาด (Session): ${sessionLine}`,
    `แยกตามสภาวะตลาด (Regime): ${regimeLine}`,
    '',
    `ผลตารางการทดลอง 11 แกนหลักของการเทรด (รวม Baseline, BE+Trail, Time-Stop, Post-News Drift, Partial TP + Chandelier ATR):`,
    expLines,
    '',
    `ไม้เปิดอยู่ (${state.openTickets.length} คู่):`,
    openLines || '(ยังไม่มีไม้เปิดอยู่)',
    '',
    `ไม้ปิดจบล่าสุดพร้อมต้นทุน Swap/Slippage และตัววัดกำไรทิ้งบนโต๊ะ (Post-Close 24h Shadow Runner):`,
    closedLines || '(ยังไม่มีไม้ปิดจบ — ประเมินความเสี่ยงไม้เปิดค้างและสมมติฐานอย่างซื่อสัตย์)',
    '',
    `คำสั่ง: วิเคราะห์ข้อมูลจริงอย่างซื่อสัตย์ แยกแยะให้ชัดว่าแกนไหน "แนวคิดถูกแต่ปิดกำไรเร็วเกิน/SL แคบ/BE ไวไป" กับแกนไหนที่แนวคิดแพ้กลุ่มควบคุม (EXP_CONTROL_BASELINE) หรือกำลังเกิด CUSUM Drift แล้วส่งข้อเสนอปรับพารามิเตอร์ทีละนิดใน tuningProposals (ห้ามปรับ EXP_CONTROL_BASELINE และระวัง Multiple Testing Overfitting)`,
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}
