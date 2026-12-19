/**
 * Long-Term Wealth, Core-Satellite, Auto-Rebalance, Thai Tax/FIRE,
 * Dividend Snowball, DCF Margin-of-Safety, and Risk-of-Ruin Quant Engine.
 */

export interface RebalanceAssetInput {
  symbol: string;
  labelTh: string;
  targetPct: number;
  currentValueThb: number;
}

export interface RebalanceActionRow {
  symbol: string;
  labelTh: string;
  currentPct: number;
  targetPct: number;
  driftPct: number;
  needsAction: boolean;
  action: 'BUY' | 'SELL' | 'HOLD';
  amountThb: number;
  postValueThb: number;
}

export interface RebalancePlanResult {
  totalBeforeThb: number;
  newDepositThb: number;
  totalAfterThb: number;
  thresholdPct: number;
  maxAbsDriftPct: number;
  rebalanceTriggered: boolean;
  rows: RebalanceActionRow[];
  summaryTh: string;
}

export interface PortfolioPreset {
  id: string;
  nameTh: string;
  styleTh: string;
  corePct: number;
  satellitePct: number;
  allocations: Array<{ symbol: string; labelTh: string; targetPct: number }>;
}

export const WEALTH_PRESETS: PortfolioPreset[] = [
  {
    id: 'thai_core_satellite',
    nameTh: 'พอร์ตไทยผสม Core-Satellite (80/20)',
    styleTh: 'มั่นคงระยะยาว 80% + เทรดทำรอบ/คริปโต 20%',
    corePct: 80,
    satellitePct: 20,
    allocations: [
      { symbol: 'SPY', labelTh: 'หุ้นโลก/S&P 500 (Core)', targetPct: 45 },
      { symbol: 'GOLD', labelTh: 'ทองคำ 96.5% กันเงินเฟ้อ', targetPct: 20 },
      { symbol: 'BOND', labelTh: 'พันธบัตรรัฐบาล/เงินสด', targetPct: 15 },
      { symbol: 'QQQ', labelTh: 'หุ้นเติบโต/AI (Satellite)', targetPct: 12 },
      { symbol: 'BTC', labelTh: 'คริปโต/บอทเทรด (Satellite)', targetPct: 8 },
    ],
  },
  {
    id: 'all_weather_dalio',
    nameTh: 'All-Weather (Ray Dalio)',
    styleTh: 'ทนทุกสภาพเศรษฐกิจ เงินเฟ้อ-เงินฝืด-วิกฤต',
    corePct: 100,
    satellitePct: 0,
    allocations: [
      { symbol: 'SPY', labelTh: 'หุ้นสหรัฐฯ/โลก', targetPct: 30 },
      { symbol: 'TLT', labelTh: 'พันธบัตรระยะยาว', targetPct: 40 },
      { symbol: 'IEF', labelTh: 'พันธบัตรระยะกลาง', targetPct: 15 },
      { symbol: 'GOLD', labelTh: 'ทองคำ', targetPct: 7.5 },
      { symbol: 'COMM', labelTh: 'สินค้าโภคภัณฑ์/พลังงาน', targetPct: 7.5 },
    ],
  },
  {
    id: 'taleb_barbell',
    nameTh: 'Barbell Strategy (Nassim Taleb)',
    styleTh: 'ปลอดภัยสุดขั้ว 85% + ลุ้นเติบโตสูง 15%',
    corePct: 85,
    satellitePct: 15,
    allocations: [
      { symbol: 'BOND', labelTh: 'ตั๋วเงินคลัง/พันธบัตรสั้น', targetPct: 70 },
      { symbol: 'GOLD', labelTh: 'ทองคำกันหางอ้วน', targetPct: 15 },
      { symbol: 'NVDA', labelTh: 'หุ้นเทคโนโลยีนำตลาด', targetPct: 10 },
      { symbol: 'BTC', labelTh: 'Bitcoin ความเสี่ยงสูง', targetPct: 5 },
    ],
  },
  {
    id: 'classic_60_40',
    nameTh: 'พอร์ตมาตรฐานโลก 60/40',
    styleTh: 'หุ้นเติบโต 60% คู่ตราสารหนี้ 40%',
    corePct: 100,
    satellitePct: 0,
    allocations: [
      { symbol: 'SPY', labelTh: 'ดัชนี S&P 500', targetPct: 60 },
      { symbol: 'BOND', labelTh: 'พันธบัตรรัฐบาล', targetPct: 40 },
    ],
  },
];

/** Auto-Rebalance Drift Calculator (supports fresh cash inflow to minimize taxable sells) */
export function computeRebalancePlan(
  assets: RebalanceAssetInput[],
  newDepositThb = 0,
  thresholdPct = 5
): RebalancePlanResult {
  const safeDeposit = Math.max(0, newDepositThb);
  const totalBeforeThb = assets.reduce((s, a) => s + Math.max(0, a.currentValueThb), 0);
  const totalAfterThb = totalBeforeThb + safeDeposit;
  const sumTarget = assets.reduce((s, a) => s + Math.max(0, a.targetPct), 0) || 100;

  const maxAbsDriftPctRaw = assets.reduce((mx, a) => {
    const curVal = Math.max(0, a.currentValueThb);
    const normTargetPct = (Math.max(0, a.targetPct) / sumTarget) * 100;
    const currentPct = totalBeforeThb > 0 ? (curVal / totalBeforeThb) * 100 : 0;
    return Math.max(mx, Math.abs(currentPct - normTargetPct));
  }, 0);
  const fullRebalanceTriggered = maxAbsDriftPctRaw >= thresholdPct;

  // When no asset exceeds thresholdPct and fresh cash arrives, deploy fresh cash strictly to underweight BUY targets (zero forced SELLs)
  const rawShortfalls = assets.map((a) => {
    const curVal = Math.max(0, a.currentValueThb);
    const normTargetPct = (Math.max(0, a.targetPct) / sumTarget) * 100;
    const targetValueAfter = (normTargetPct / 100) * totalAfterThb;
    return Math.max(0, targetValueAfter - curVal);
  });
  const totalBuyShortfall = rawShortfalls.reduce((s, v) => s + v, 0);

  let maxAbsDriftPct = 0;
  const rows: RebalanceActionRow[] = assets.map((a, idx) => {
    const curVal = Math.max(0, a.currentValueThb);
    const normTargetPct = (Math.max(0, a.targetPct) / sumTarget) * 100;
    const currentPct = totalBeforeThb > 0 ? (curVal / totalBeforeThb) * 100 : 0;
    const driftPct = Number((currentPct - normTargetPct).toFixed(2));
    if (Math.abs(driftPct) > maxAbsDriftPct) maxAbsDriftPct = Math.abs(driftPct);

    const targetValueAfter = (normTargetPct / 100) * totalAfterThb;
    let action: 'BUY' | 'SELL' | 'HOLD' = 'HOLD';
    let amountThb = 0;

    if (fullRebalanceTriggered) {
      const diffThb = Math.round(targetValueAfter - curVal);
      if (diffThb > 100) {
        action = 'BUY';
        amountThb = diffThb;
      } else if (diffThb < -100 && Math.abs(driftPct) >= thresholdPct) {
        action = 'SELL';
        amountThb = Math.abs(diffThb);
      }
    } else if (safeDeposit > 0 && totalBuyShortfall > 100) {
      const alloc = Math.round((rawShortfalls[idx] / totalBuyShortfall) * safeDeposit);
      if (alloc > 100) {
        action = 'BUY';
        amountThb = alloc;
      }
    }

    const postValueThb =
      action === 'BUY'
        ? Math.round(curVal + amountThb)
        : action === 'SELL'
        ? Math.max(0, Math.round(curVal - amountThb))
        : Math.round(curVal);

    return {
      symbol: a.symbol,
      labelTh: a.labelTh,
      currentPct: Number(currentPct.toFixed(1)),
      targetPct: Number(normTargetPct.toFixed(1)),
      driftPct,
      needsAction: action !== 'HOLD',
      action,
      amountThb,
      postValueThb,
    };
  });

  const buyCount = rows.filter((r) => r.action === 'BUY').length;
  const sellCount = rows.filter((r) => r.action === 'SELL').length;
  const rebalanceTriggered = fullRebalanceTriggered || (safeDeposit > 0 && buyCount > 0);

  const summaryTh = fullRebalanceTriggered
    ? `พบสัดส่วนเพี้ยนสูงสุด ${maxAbsDriftPct.toFixed(1)}% (เกณฑ์ ±${thresholdPct}%) — แนะนำปรับสมดุล: ซื้อเพิ่ม ${buyCount} รายการ · ขายทำกำไรลดเสี่ยง ${sellCount} รายการ`
    : safeDeposit > 0 && buyCount > 0
    ? `สัดส่วนยังอยู่ในกรอบ (เพี้ยนสูงสุด ${maxAbsDriftPct.toFixed(1)}% < ±${thresholdPct}%) — นำเงินใหม่ ${Math.round(safeDeposit).toLocaleString()} บ. กระจายซื้อเพิ่ม ${buyCount} รายการโดยไม่ต้องขายสินทรัพย์เดิมให้เสียภาษี/ค่าฟี`
    : `พอร์ตยังอยู่ในกรอบเป้าหมาย (เพี้ยนสูงสุด ${maxAbsDriftPct.toFixed(1)}% ต่ำกว่าเกณฑ์ ±${thresholdPct}%) ยังไม่ต้องเสียค่าธรรมเนียมปรับพอร์ต`;

  return {
    totalBeforeThb: Math.round(totalBeforeThb),
    newDepositThb: Math.round(safeDeposit),
    totalAfterThb: Math.round(totalAfterThb),
    thresholdPct,
    maxAbsDriftPct: Number(maxAbsDriftPct.toFixed(2)),
    rebalanceTriggered,
    rows,
    summaryTh,
  };
}

/** Real Thai Personal Income Tax brackets (Revenue Department progressive tiers) */
export function computeThaiIncomeTax(netTaxableIncomeThb: number): {
  taxThb: number;
  marginalRatePct: number;
} {
  const income = Math.max(0, netTaxableIncomeThb);
  const brackets: Array<[number, number]> = [
    [150_000, 0.0],
    [300_000, 0.05],
    [500_000, 0.1],
    [750_000, 0.15],
    [1_000_000, 0.2],
    [2_000_000, 0.25],
    [5_000_000, 0.3],
    [Infinity, 0.35],
  ];

  let tax = 0;
  let prevCap = 0;
  let marginalRate = 0;
  for (const [cap, rate] of brackets) {
    if (income > prevCap) {
      const taxableSlice = Math.min(income, cap) - prevCap;
      tax += taxableSlice * rate;
      marginalRate = rate * 100;
      prevCap = cap;
    } else {
      break;
    }
  }
  return { taxThb: Math.round(tax), marginalRatePct: marginalRate };
}

export interface ThaiFirePlanInput {
  initialCapitalThb: number;
  monthlyDcaThb: number;
  years: number;
  expectedNominalReturnPct: number;
  inflationPct: number;
  annualTaxableIncomeThb: number;
  rmfContributionThb: number;
  thaiEsgContributionThb: number;
  pvdOrGpfContributionThb?: number;
  annuityInsuranceThb?: number;
  escalateDcaWithInflation?: boolean;
  monthlyRetirementExpenseThb: number;
  safeWithdrawalRatePct: number; // e.g., 4.0% or 3.5%
  dividendYieldPct?: number;
}

export interface FireYearPoint {
  year: number;
  investedThb: number;
  nominalWealthThb: number;
  realWealthThb: number;
  bearShockWealthThb: number;
  annualDividendThb: number;
}

export interface ThaiFirePlanResult {
  taxBeforeThb: number;
  taxAfterThb: number;
  taxSavedAnnualThb: number;
  marginalRatePct: number;
  effectiveDeductibleThb: number;
  retirementBucketUsedThb: number;
  retirementBucketCapThb: number;
  thaiEsgAllowedThb: number;
  fireTargetRealThb: number;
  finalNominalThb: number;
  finalRealThb: number;
  finalBearShockThb: number;
  monthlyPassiveIncomeRealThb: number;
  fireReachedYear: number | null;
  yearlyTrajectory: FireYearPoint[];
  fxImpactNoteTh: string;
}

/** 30-Year Inflation-Adjusted FIRE + Thai RMF+PVD+GPF (500k combined cap) + ThaiESG (300k separate cap) + Bear Shock */
export function computeThaiTaxAndFirePlan(input: ThaiFirePlanInput): ThaiFirePlanResult {
  const years = Math.max(1, Math.min(40, Math.round(input.years)));
  const nomRate = Math.max(-5, Math.min(25, input.expectedNominalReturnPct)) / 100;
  const infRate = Math.max(0, Math.min(12, input.inflationPct)) / 100;
  const swr = Math.max(2, Math.min(8, input.safeWithdrawalRatePct)) / 100;
  const divYield = Math.max(0, Math.min(10, input.dividendYieldPct ?? 2.8)) / 100;

  // Thai Revenue Code: Combined retirement bucket (RMF + PVD/GPF + Retirement Annuity) <= 500,000 THB
  // RMF itself <= 30% of assessable income; ThaiESG is a SEPARATE bucket (<= 30% income & <= 300,000 THB)
  const income30Pct = Math.max(0, input.annualTaxableIncomeThb) * 0.3;
  const pvdGpf = Math.min(500_000, Math.max(0, input.pvdOrGpfContributionThb ?? 0));
  const annuity = Math.min(200_000, Math.min(Math.max(0, input.annualTaxableIncomeThb) * 0.15, Math.max(0, input.annuityInsuranceThb ?? 0)));
  const rmfRawAllowed = Math.min(Math.max(0, input.rmfContributionThb), income30Pct, 500_000);
  const retirementBucketCapThb = 500_000;
  const retirementBucketUsedThb = Math.min(retirementBucketCapThb, Math.round(rmfRawAllowed + pvdGpf + annuity));

  const esgCap = Math.min(300_000, income30Pct);
  const thaiEsgAllowedThb = Math.round(Math.min(Math.max(0, input.thaiEsgContributionThb), esgCap));
  const effectiveDeductibleThb = Math.round(retirementBucketUsedThb + thaiEsgAllowedThb);

  const before = computeThaiIncomeTax(input.annualTaxableIncomeThb);
  const after = computeThaiIncomeTax(Math.max(0, input.annualTaxableIncomeThb - effectiveDeductibleThb));
  const taxSavedAnnualThb = Math.max(0, before.taxThb - after.taxThb);

  // FIRE target in today's purchasing power
  const fireTargetRealThb = Math.round((input.monthlyRetirementExpenseThb * 12) / swr);

  let nominal = Math.max(0, input.initialCapitalThb);
  let bearWealth = nominal;
  let invested = nominal;
  let fireReachedYear: number | null = null;
  const yearlyTrajectory: FireYearPoint[] = [];

  for (let y = 1; y <= years; y++) {
    const dcaScale = input.escalateDcaWithInflation ? Math.pow(1 + infRate, y - 1) : 1;
    const annualContribution = Math.max(0, input.monthlyDcaThb) * 12 * dcaScale + taxSavedAnnualThb;
    invested += annualContribution;
    nominal = (nominal + annualContribution) * (1 + nomRate);

    // Sequence-of-returns stress: -30% crisis shock hits in year 3 and -22% in final 2 years
    const shockRate =
      y === 3 ? -0.3 : y === Math.max(4, years - 1) ? -0.22 : nomRate * 0.85;
    bearWealth = Math.max(0, (bearWealth + annualContribution) * (1 + shockRate));

    const deflator = Math.pow(1 + infRate, y);
    const realWealth = nominal / deflator;
    if (fireReachedYear === null && realWealth >= fireTargetRealThb) {
      fireReachedYear = y;
    }

    yearlyTrajectory.push({
      year: y,
      investedThb: Math.round(invested),
      nominalWealthThb: Math.round(nominal),
      realWealthThb: Math.round(realWealth),
      bearShockWealthThb: Math.round(bearWealth / deflator),
      annualDividendThb: Math.round(realWealth * divYield),
    });
  }

  const last = yearlyTrajectory[yearlyTrajectory.length - 1];
  const monthlyPassiveIncomeRealThb = Math.round(((last?.realWealthThb ?? 0) * swr) / 12);

  return {
    taxBeforeThb: before.taxThb,
    taxAfterThb: after.taxThb,
    taxSavedAnnualThb,
    marginalRatePct: before.marginalRatePct,
    effectiveDeductibleThb,
    retirementBucketUsedThb,
    retirementBucketCapThb,
    thaiEsgAllowedThb,
    fireTargetRealThb,
    finalNominalThb: last?.nominalWealthThb ?? 0,
    finalRealThb: last?.realWealthThb ?? 0,
    finalBearShockThb: last?.bearShockWealthThb ?? 0,
    monthlyPassiveIncomeRealThb,
    fireReachedYear,
    yearlyTrajectory,
    fxImpactNoteTh:
      'เพดานลดหย่อนเกษียณรวม (RMF+PVD/กบข.+บำนาญ) ≤ 500,000 บ. และ ThaiESG แยกเพดาน ≤ 300,000 บ. · หากลงทุนสกุล USD ควรกันทองคำ 96.5% หรือพันธบัตรบาท 20–30%',
  };
}

export interface RiskOfRuinResult {
  expectancyR: number;
  fullKellyPct: number;
  halfKellyPct: number;
  quarterKellyPct: number;
  riskOfRuin50Pct: number; // probability of losing 50% of capital
  maxConsecLoss95: number; // expected worst losing streak in 100 trades
  recommendedRiskPerTradePct: number;
  verdictTh: string;
}

/** Exact Kelly, Expectancy, and Risk-of-Ruin Quant Calculator for Traders */
export function computeRiskOfRuinAndKelly(params: {
  winRatePct: number;
  avgWinToLossRatio: number; // e.g., 1.8R
  riskPerTradePct: number; // e.g., 1.5%
}): RiskOfRuinResult {
  const p = Math.max(0.01, Math.min(0.99, params.winRatePct / 100));
  const q = 1 - p;
  const b = Math.max(0.1, params.avgWinToLossRatio);
  const f = Math.max(0.1, Math.min(25, params.riskPerTradePct)) / 100;

  const expectancyR = p * b - q;
  const fullKelly = Math.max(0, p - q / b);
  const fullKellyPct = Number((fullKelly * 100).toFixed(2));
  const halfKellyPct = Number((fullKellyPct * 0.5).toFixed(2));
  const quarterKellyPct = Number((fullKellyPct * 0.25).toFixed(2));

  // Exact asymmetric Risk of losing 50% of account via Lundberg characteristic root:
  // Solve p * a^(1 + b) - a + q = 0 for a in (0, 1); then RoR(U) = a^U where U = 0.50 / f
  const unitsToHalf = Math.max(1, 0.5 / f);
  let ror = 1;
  if (expectancyR > 0) {
    let lo = 1e-6;
    let hi = 1 - 1e-6;
    for (let iter = 0; iter < 50; iter++) {
      const mid = (lo + hi) / 2;
      const val = p * Math.pow(mid, 1 + b) - mid + q;
      if (val > 0) lo = mid;
      else hi = mid;
    }
    const rootA = (lo + hi) / 2;
    ror = Math.min(1, Math.max(0, Math.pow(rootA, unitsToHalf)));
  }

  // Expected max losing streak in 100 trades (95% confidence approximation)
  const maxConsecLoss95 = Math.max(1, Math.ceil(Math.log(100 * 0.95) / Math.max(0.01, -Math.log(q))));
  const recommendedRiskPerTradePct = Number(
    Math.min(2.0, Math.max(0.25, quarterKellyPct > 0 ? quarterKellyPct : 0.5)).toFixed(2)
  );

  let verdictTh = '';
  if (expectancyR <= 0) {
    verdictTh = 'กลยุทธ์นี้ค่าคาดหวังติดลบ (Negative Expectancy) — ยิ่งเทรดนานยิ่งหมดตัว ห้ามลงเงินจริงเด็ดขาด';
  } else if (params.riskPerTradePct > halfKellyPct && halfKellyPct > 0) {
    verdictTh = `เสี่ยงต่อไม้สูงเกิน Half-Kelly (${halfKellyPct}%) — โอกาสพอร์ตหดครึ่งหนึ่งอยู่ที่ ${(ror * 100).toFixed(1)}% ควรลดความเสี่ยงลงเหลือ ~${recommendedRiskPerTradePct}%`;
  } else {
    verdictTh = `โครงสร้างความเสี่ยงปลอดภัย (Expectancy +${expectancyR.toFixed(2)}R) · โอกาสพอร์ตหด 50% ต่ำมาก (${(ror * 100).toFixed(2)}%)`;
  }

  return {
    expectancyR: Number(expectancyR.toFixed(3)),
    fullKellyPct,
    halfKellyPct,
    quarterKellyPct,
    riskOfRuin50Pct: Number((ror * 100).toFixed(2)),
    maxConsecLoss95,
    recommendedRiskPerTradePct,
    verdictTh,
  };
}

// ==================== THAI GLOBAL INVESTOR TAX SHIELD ====================
export interface UsEstateVsUcitsInput {
  portfolioUsd: number;
  usdThb: number;
  years?: number;
  expectedPreTaxGrowthPct?: number;
  dividendYieldPct?: number;
}

export interface UsEstateVsUcitsResult {
  portfolioUsd: number;
  portfolioThb: number;
  usSitusExemptionUsd: number;
  taxableUsEstateUsd: number;
  usEstateTaxUsd: number;
  usEstateTaxThb: number;
  effectiveEstateRatePct: number;
  usDirectDivWhtPct: number; // 30% for Thai NRA
  ucitsDivWhtPct: number; // 15% US-Ireland treaty
  annualDivWhtSavedUsd: number;
  horizonYears: number;
  projectedUsDirectFinalUsd: number;
  projectedIrishUcitsFinalUsd: number;
  netAdvantageUcitsUsd: number;
  verdictTh: string;
}

/** Exact progressive US Estate Tax (IRC §2001/2101) for Non-Resident Aliens ($60k exemption) vs Irish UCITS (CSPX/VWRA) */
function calcUsNraEstateTaxUsd(grossUsSitusUsd: number): number {
  const exemption = 60_000;
  if (grossUsSitusUsd <= exemption) return 0;
  // Gross tentative tax minus $13,000 unified credit (covers $60,000 exemption)
  const brackets: Array<[number, number]> = [
    [10_000, 0.18],
    [20_000, 0.2],
    [40_000, 0.22],
    [60_000, 0.24],
    [80_000, 0.26],
    [100_000, 0.28],
    [150_000, 0.3],
    [250_000, 0.32],
    [500_000, 0.34],
    [750_000, 0.37],
    [1_000_000, 0.39],
    [Infinity, 0.4],
  ];
  let tentative = 0;
  let prev = 0;
  for (const [cap, rate] of brackets) {
    if (grossUsSitusUsd > prev) {
      tentative += (Math.min(grossUsSitusUsd, cap) - prev) * rate;
      prev = cap;
    } else break;
  }
  return Math.max(0, Math.round(tentative - 13_000));
}

export function computeUsEstateVsIrishUcits(input: UsEstateVsUcitsInput): UsEstateVsUcitsResult {
  const portfolioUsd = Math.max(0, input.portfolioUsd);
  const usdThb = Math.max(20, input.usdThb || 34.5);
  const years = Math.max(1, Math.min(40, Math.round(input.years ?? 15)));
  const growth = Math.max(0, Math.min(20, input.expectedPreTaxGrowthPct ?? 7.0)) / 100;
  const divYield = Math.max(0, Math.min(8, input.dividendYieldPct ?? 1.8)) / 100;

  const usEstateTaxUsd = calcUsNraEstateTaxUsd(portfolioUsd);
  const taxableUsEstateUsd = Math.max(0, portfolioUsd - 60_000);
  const effectiveEstateRatePct = portfolioUsd > 0 ? Number(((usEstateTaxUsd / portfolioUsd) * 100).toFixed(1)) : 0;

  const usDirectNetRate = growth + divYield * (1 - 0.3) - 0.0003; // SPY/VOO 30% WHT, 0.03% TER
  const ucitsNetRate = growth + divYield * (1 - 0.15) - 0.0007; // CSPX/VWRA 15% WHT, 0.07% TER

  const projectedUsDirectFinalUsd = Math.round(portfolioUsd * Math.pow(1 + usDirectNetRate, years));
  const projectedIrishUcitsFinalUsd = Math.round(portfolioUsd * Math.pow(1 + ucitsNetRate, years));
  const annualDivWhtSavedUsd = Math.round(portfolioUsd * divYield * (0.3 - 0.15));
  const netAdvantageUcitsUsd = Math.round(projectedIrishUcitsFinalUsd - projectedUsDirectFinalUsd);

  const verdictTh =
    portfolioUsd > 60_000
      ? `พอร์ตเกิน $60,000: หากถือ ETF สหรัฐฯ โดยตรง (SPY/QQQ) เสี่ยงภาษีมรดกสหรัฐฯ ทันที $${usEstateTaxUsd.toLocaleString()} (${effectiveEstateRatePct}%) + ภาษีปันผล 30% — การสลับไป Irish UCITS (CSPX/VWRA) ลดภาษีมรดกเป็น $0 และลดภาษีปันผลเหลือ 15% ประหยัด ~$${annualDivWhtSavedUsd.toLocaleString()}/ปี`
      : `พอร์ตยังไม่เกินเกณฑ์ $60,000 (${Math.round(60_000 * usdThb).toLocaleString()} บ.) ยังไม่ติดภาษีมรดกสหรัฐฯ แต่เริ่มใช้ Irish UCITS (CSPX/VWRA) เพื่อลดภาษีปันผลจาก 30% เหลือ 15% ได้ทันที`;

  return {
    portfolioUsd: Math.round(portfolioUsd),
    portfolioThb: Math.round(portfolioUsd * usdThb),
    usSitusExemptionUsd: 60_000,
    taxableUsEstateUsd: Math.round(taxableUsEstateUsd),
    usEstateTaxUsd,
    usEstateTaxThb: Math.round(usEstateTaxUsd * usdThb),
    effectiveEstateRatePct,
    usDirectDivWhtPct: 30,
    ucitsDivWhtPct: 15,
    annualDivWhtSavedUsd,
    horizonYears: years,
    projectedUsDirectFinalUsd,
    projectedIrishUcitsFinalUsd,
    netAdvantageUcitsUsd,
    verdictTh,
  };
}

export interface ThaiForeignRemittanceInput {
  daysInThailandThisYear: number;
  thaiDomesticTaxableIncomeThb: number;
  remittedPre2024SavingsThb: number;
  remittedPost2024PrincipalThb: number;
  remittedPost2024GainThb: number;
  foreignTaxAlreadyPaidThb: number;
}

export interface ThaiForeignRemittanceResult {
  isThaiTaxResident: boolean;
  exemptAmountThb: number;
  assessableForeignIncomeThb: number;
  thaiTaxBeforeRemitThb: number;
  thaiTaxAfterRemitThb: number;
  incrementalThaiTaxThb: number;
  foreignTaxCreditUsedThb: number;
  netPayableTaxThb: number;
  effectiveRemitTaxRatePct: number;
  verdictTh: string;
}

/**
 * Thai Revenue Code Section 41 (ป.161/2566 & ป.162/2566) + 180-Day Residency Planner:
 * - Pre-2024 accumulated overseas savings & original principal are exempt when documented.
 * - Post-2024 foreign capital gains / dividends remitted into Thailand are assessable ONLY if resident >= 180 days in the year of receipt/remittance.
 * - DTA foreign tax credit offsets incremental Thai progressive tax.
 */
export function computeThaiForeignRemittancePlan(
  input: ThaiForeignRemittanceInput
): ThaiForeignRemittanceResult {
  const days = Math.max(0, Math.min(366, Math.round(input.daysInThailandThisYear)));
  const isThaiTaxResident = days >= 180;

  const exemptPre = Math.max(0, input.remittedPre2024SavingsThb);
  const exemptPrincipal = Math.max(0, input.remittedPost2024PrincipalThb);
  const postGain = Math.max(0, input.remittedPost2024GainThb);
  const exemptAmountThb = Math.round(exemptPre + exemptPrincipal + (isThaiTaxResident ? 0 : postGain));
  const assessableForeignIncomeThb = isThaiTaxResident ? Math.round(postGain) : 0;

  const baseThai = computeThaiIncomeTax(input.thaiDomesticTaxableIncomeThb);
  const combinedThai = computeThaiIncomeTax(
    Math.max(0, input.thaiDomesticTaxableIncomeThb) + assessableForeignIncomeThb
  );
  const incrementalThaiTaxThb = Math.max(0, combinedThai.taxThb - baseThai.taxThb);
  const foreignTaxCreditUsedThb = Math.min(
    incrementalThaiTaxThb,
    Math.max(0, Math.round(input.foreignTaxAlreadyPaidThb))
  );
  const netPayableTaxThb = Math.max(0, incrementalThaiTaxThb - foreignTaxCreditUsedThb);
  const effectiveRemitTaxRatePct =
    assessableForeignIncomeThb > 0
      ? Number(((netPayableTaxThb / assessableForeignIncomeThb) * 100).toFixed(1))
      : 0;

  const verdictTh = !isThaiTaxResident
    ? `อยู่ในไทย ${days} วัน (< 180 วัน): ไม่ถือเป็นผู้มีถิ่นที่อยู่ทางภาษีปีนี้ — นำกำไรต่างประเทศเข้าไทยได้โดยไม่เสียภาษี ม.41 (${exemptAmountThb.toLocaleString()} บ.)`
    : assessableForeignIncomeThb === 0
    ? `เงินที่โอนกลับเป็นเงินออมก่อนปี 2567 / เงินต้นเดิมทั้งหมด (${exemptAmountThb.toLocaleString()} บ.) — เก็บหลักฐานโอนเงินต้นเพื่อยกเว้นภาษี ป.161/162`
    : `อยู่ในไทย ${days} วัน (>= 180 วัน): กำไรหลังปี 2567 ที่โอนเข้า ${assessableForeignIncomeThb.toLocaleString()} บ. ต้องยื่นรวม ภ.ง.ด.90 · ภาษีเพิ่มสุทธิหลังหักเครดิตภาษีต่างประเทศ = ${netPayableTaxThb.toLocaleString()} บ. (${effectiveRemitTaxRatePct}%)`;

  return {
    isThaiTaxResident,
    exemptAmountThb,
    assessableForeignIncomeThb,
    thaiTaxBeforeRemitThb: baseThai.taxThb,
    thaiTaxAfterRemitThb: combinedThai.taxThb,
    incrementalThaiTaxThb,
    foreignTaxCreditUsedThb,
    netPayableTaxThb,
    effectiveRemitTaxRatePct,
    verdictTh,
  };
}

