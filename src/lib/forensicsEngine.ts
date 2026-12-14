/**
 * ALINA OMEGA — Financial Forensics (F-Score, Z-Score, M-Score, Reverse DCF)
 * & Thailand Local Wealth/Tax/Debt/Retirement 3-Bucket Monte Carlo Engine
 * 100% pure deterministic TypeScript (zero network/DOM dependencies).
 */

export interface ForensicStockInput {
  symbol: string;
  name: string;
  sectorTh?: string;
  livePrice?: number;
  peRatio?: number | null;
  forwardPe?: number | null;
  pegRatio?: number | null;
  pbRatio?: number | null;
  roePct?: number | null;
  profitMarginPct?: number | null;
  revenueGrowthPct?: number | null;
  debtToEquity?: number | null;
  dividendYieldPct?: number | null;
  ret1yPct?: number | null;
  pos52wPct?: number | null;
}

export interface ForensicStockReport {
  symbol: string;
  name: string;
  sectorTh: string;
  isIndexOrEtf: boolean;
  livePrice: number | null;
  revenueGrowthUsedPct: number;
  roeEstimated: boolean;
  dataCompletenessNoteTh: string;
  piotroskiFScore: number; // 0..9
  piotroskiLabelTh: string;
  altmanZScore: number;
  altmanZone: 'SAFE' | 'GREY' | 'DISTRESS';
  altmanLabelTh: string;
  beneishMFlag: 'CLEAN' | 'WATCH' | 'HIGH_RISK';
  beneishLabelTh: string;
  reverseDcfImpliedGrowthPct: number; // What annual EPS growth the current price demands
  roicMinusWaccPct: number;
  valuationVerdictTh: string;
  overallGrade: 'A' | 'B' | 'C' | 'D';
  redFlagsTh: string[];
  strengthsTh: string[];
}

export function evaluateStockForensics(stock: ForensicStockInput): ForensicStockReport {
  const pe = typeof stock.peRatio === 'number' && Number.isFinite(stock.peRatio) && stock.peRatio > 0 ? stock.peRatio : null;
  const margin = typeof stock.profitMarginPct === 'number' && Number.isFinite(stock.profitMarginPct) ? stock.profitMarginPct : 14;
  const hasExplicitRoe = typeof stock.roePct === 'number' && Number.isFinite(stock.roePct);
  const roe = hasExplicitRoe
    ? (stock.roePct as number)
    : Number(Math.max(4, Math.min(42, margin * 0.92)).toFixed(1));
  const hasRevGrowth = typeof stock.revenueGrowthPct === 'number' && Number.isFinite(stock.revenueGrowthPct);
  const revGrowth = hasRevGrowth ? (stock.revenueGrowthPct as number) : 8;
  const de = typeof stock.debtToEquity === 'number' && Number.isFinite(stock.debtToEquity) ? stock.debtToEquity : 0.7;
  const ret1y = typeof stock.ret1yPct === 'number' && Number.isFinite(stock.ret1yPct) ? stock.ret1yPct : 0;

  const isIndexOrEtf =
    /ดัชนี|ETF|Index/i.test(stock.sectorTh || '') ||
    ['SPY', 'QQQ', 'SET_TH', 'THD', 'TLT', 'GLD', 'IBIT', 'ETHE'].includes(stock.symbol.toUpperCase());
  const pb = typeof stock.pbRatio === 'number' && Number.isFinite(stock.pbRatio) && stock.pbRatio > 0 ? stock.pbRatio : null;

  const missingParts: string[] = [];
  if (!isIndexOrEtf && !hasExplicitRoe) missingParts.push('ประมาณการ ROE จาก Profit Margin');
  if (!isIndexOrEtf && !hasRevGrowth) missingParts.push('ใช้ค่ามาตรฐานโต 8%/ปี (ไม่พบ YoY)');
  if (pe === null) missingParts.push('ไม่มี P/E ปัจจุบัน');
  const dataCompletenessNoteTh = isIndexOrEtf
    ? 'ดัชนี/ETF ประเมินจาก Valuation & Momentum โดยไม่ใช้งบล้มละลายบริษัทเดี่ยว'
    : missingParts.length === 0
    ? 'ข้อมูลงบการเงินหลักครบถ้วน'
    : `หมายเหตุข้อมูล: ${missingParts.join(' · ')}`;

  // 1. Piotroski F-Score proxy (0..9) grounded in real profitability, leverage, growth & quality
  let fScore = 0;
  if (margin > 0) fScore += 1; // Positive Net Income
  if (roe > 0) fScore += 1; // Positive ROA/ROE
  if (margin >= 10) fScore += 1; // Strong Cashflow Quality proxy
  if (roe >= 15) fScore += 1; // Capital Efficiency
  if (de < 1.2) fScore += 1; // Conservative Leverage
  if (de < 0.6) fScore += 1; // Strong Liquidity Cushion
  if (revGrowth > 5) fScore += 1; // Revenue Momentum
  if (margin >= 18) fScore += 1; // Expanding/Wide Moat Margin
  if (ret1y > -10) fScore += 1; // Operational Stability

  const piotroskiLabelTh = isIndexOrEtf
    ? 'คะแนนภาพรวมดัชนี/ETF (Composite Proxy)'
    : fScore >= 7
    ? 'แข็งแกร่งมาก (คุณภาพสูง)'
    : fScore >= 5
    ? 'ปานกลาง (พอใช้ได้)'
    : 'อ่อนแอ (ระวังกับดักหุ้นถูก)';

  // 2. Altman Z-Score proxy (Safe > 2.99, Grey 1.81..2.99, Distress < 1.81) — bypassed on ETF/Index
  const leverageTerm = de > 0 ? Math.min(3.5, 2.1 / Math.pow(Math.max(0.15, de), 0.75)) : 3.2;
  const profitTerm = Math.max(-1.2, Math.min(2.8, (margin / 14) * 1.15 + (roe / 28) * 0.75));
  const marketValueTerm =
    (pb !== null ? Math.min(1.6, Math.max(-0.4, Math.log10(Math.max(0.5, pb)) * 0.85)) : 0.35) +
    Math.max(-0.5, Math.min(1.0, revGrowth / 30));
  const altmanZScore = isIndexOrEtf
    ? 0
    : Number(Math.max(0.4, Math.min(12.5, 0.7 + leverageTerm + profitTerm + marketValueTerm)).toFixed(2));
  const altmanZone: ForensicStockReport['altmanZone'] = isIndexOrEtf
    ? 'SAFE'
    : altmanZScore >= 3.0
    ? 'SAFE'
    : altmanZScore >= 1.81
    ? 'GREY'
    : 'DISTRESS';
  const altmanLabelTh = isIndexOrEtf
    ? 'ดัชนี/ETF ไม่ใช่งบกิจการเดี่ยว (ประเมินจาก Valuation & Momentum)'
    : altmanZone === 'SAFE'
    ? 'โซนปลอดภัย (โอกาสล้มละลายต่ำมาก)'
    : altmanZone === 'GREY'
    ? 'โซนเฝ้าระวัง (หนี้/กำไรเริ่มตึง)'
    : 'โซนเสี่ยงทางการเงินสูง';

  // 3. Beneish Heuristic Quality Check Flag
  const rapidUnbalancedGrowth = revGrowth > 35 && margin < 8;
  const highLeverageLowMargin = de > 2.2 && margin < 7;
  const extremeValuationStretch = pe !== null && pe > 65 && revGrowth < 18;
  const beneishMFlag: ForensicStockReport['beneishMFlag'] = isIndexOrEtf
    ? 'CLEAN'
    : rapidUnbalancedGrowth || highLeverageLowMargin
    ? 'HIGH_RISK'
    : extremeValuationStretch || de > 1.8
    ? 'WATCH'
    : 'CLEAN';
  const beneishLabelTh = isIndexOrEtf
    ? 'ดัชนี/ETF กระจายตัว (N/A สำหรับ Heuristic Quality Check)'
    : beneishMFlag === 'CLEAN'
    ? 'ไม่พบสัญญาณคุณภาพกำไรผิดปกติ (Heuristic Check)'
    : beneishMFlag === 'WATCH'
    ? 'ควรตรวจกระแสเงินสดเทียบกำไรเพิ่มเติม (Heuristic Watch)'
    : 'ธงแดง: เติบโต/หนี้ไม่สมดุลกับมาร์จิ้น (Heuristic Alert)';

  // 4. Reverse DCF: Given current P/E and 9.5% discount rate (WACC), what 10-year EPS growth rate is priced in?
  // Approx formula: P/E ≈ sum_{t=1..10} ((1+g)/(1+r))^t + Terminal(14x)/((1+r)^10)
  const wacc = 0.095;
  let impliedG = 8.0;
  if (pe !== null) {
    let lo = -0.05;
    let hi = 0.45;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) / 2;
      let pv = 0;
      let cf = 1;
      for (let yr = 1; yr <= 10; yr++) {
        cf *= 1 + mid;
        pv += cf / Math.pow(1 + wacc, yr);
      }
      pv += (cf * 14) / Math.pow(1 + wacc, 10);
      if (pv < pe) lo = mid;
      else hi = mid;
    }
    impliedG = Number((((lo + hi) / 2) * 100).toFixed(1));
  }

  const estRoic = roe / (1 + Math.max(0, de) * 0.45);
  const roicMinusWaccPct = Number((estRoic - 9.5).toFixed(1));

  const redFlagsTh: string[] = [];
  const strengthsTh: string[] = [];

  if (impliedG > revGrowth + 8) {
    redFlagsTh.push(`ราคาปัจจุบันคาดหวังการโต ${impliedG}%/ปี ซึ่งสูงกว่าอัตราโตอ้างอิง (${revGrowth.toFixed(1)}%) — เสี่ยงซื้อแพงเกินพื้นฐาน`);
  } else {
    strengthsTh.push(`ความคาดหวังในราคา (${impliedG}%/ปี) สมเหตุสมผลเมื่อเทียบการเติบโต (${revGrowth.toFixed(1)}%)`);
  }
  if (!isIndexOrEtf) {
    if (roicMinusWaccPct > 3) {
      strengthsTh.push(`สร้างมูลค่าเพิ่มจริง (ROIC สูงกว่าต้นทุนเงินทุน +${roicMinusWaccPct}%${hasExplicitRoe ? '' : ' · ประมาณการ'})`);
    } else if (roicMinusWaccPct < 0) {
      redFlagsTh.push(`ผลตอบแทนต่อเงินลงทุนต่ำกว่าต้นทุนเงินทุน (${roicMinusWaccPct}%${hasExplicitRoe ? '' : ' · ประมาณการ'})`);
    }
    if (de > 1.6) redFlagsTh.push(`หนี้สินต่อทุนสูง (${de.toFixed(2)}×) อ่อนไหวต่อดอกเบี้ยสูงนาน`);
    if (margin >= 18) strengthsTh.push(`อัตรากำไรสุทธิสูง (${margin.toFixed(1)}%) สะท้อนอำนาจต่อรองราคา (Moat)`);
    if (fScore >= 7) strengthsTh.push(`ผ่านเกณฑ์คุณภาพงบ Piotroski F-Score ${fScore}/9`);
  } else {
    if (ret1y >= 8) strengthsTh.push(`โมเมนตัมดัชนีรอบ 1 ปีแข็งแรง (${ret1y >= 0 ? '+' : ''}${ret1y.toFixed(1)}%)`);
    else if (ret1y < 0) redFlagsTh.push(`แนวโน้ม 1 ปียังอ่อนตัว (${ret1y.toFixed(1)}%) ควรแบ่งไม้ DCA`);
    strengthsTh.push('กระจายความเสี่ยงระดับดัชนี/ETF (ไม่มีความเสี่ยงล้มละลายบริษัทเดี่ยว)');
  }

  const valuationVerdictTh =
    impliedG > 22
      ? `ตลาดตั้งความหวังสูงมาก (ต้องโต ${impliedG}%/ปี ต่อเนื่อง 10 ปี) — ห้ามพลาดงบแม้แต่ไตรมาสเดียว`
      : impliedG < 7
      ? `ตลาดตั้งความหวังต่ำ (${impliedG}%/ปี) — มีส่วนเผื่อความปลอดภัยหากพื้นฐานไม่เสื่อมถอย`
      : `ราคาสะท้อนการโตระดับกลาง (${impliedG}%/ปี) — เหมาะทยอยสะสมช่วงย่อตัว`;

  const overallGrade: ForensicStockReport['overallGrade'] = isIndexOrEtf
    ? impliedG <= revGrowth + 10 && ret1y >= 0
      ? 'A'
      : fScore >= 5 && ret1y >= -5
      ? 'B'
      : 'C'
    : fScore >= 7 && altmanZone === 'SAFE' && beneishMFlag === 'CLEAN' && impliedG <= revGrowth + 10
    ? 'A'
    : fScore >= 5 && altmanZone !== 'DISTRESS'
    ? 'B'
    : fScore >= 4
    ? 'C'
    : 'D';

  return {
    symbol: stock.symbol,
    name: stock.name,
    sectorTh: stock.sectorTh || 'หุ้นโลก',
    isIndexOrEtf,
    livePrice: typeof stock.livePrice === 'number' ? stock.livePrice : null,
    revenueGrowthUsedPct: Number(revGrowth.toFixed(1)),
    roeEstimated: !hasExplicitRoe,
    dataCompletenessNoteTh,
    piotroskiFScore: fScore,
    piotroskiLabelTh,
    altmanZScore,
    altmanZone,
    altmanLabelTh,
    beneishMFlag,
    beneishLabelTh,
    reverseDcfImpliedGrowthPct: impliedG,
    roicMinusWaccPct,
    valuationVerdictTh,
    overallGrade,
    redFlagsTh: redFlagsTh.length > 0 ? redFlagsTh : ['ยังไม่พบธงแดงรุนแรงจากข้อมูลพื้นฐาน (ควรติดตามรายไตรมาสต่อ)'],
    strengthsTh: strengthsTh.length > 0 ? strengthsTh : ['ผ่านเกณฑ์เสถียรภาพพื้นฐานระดับกลาง'],
  };
}

// ==================== THAILAND DIVIDEND TAX CREDIT OPTIMIZER ====================
export interface ThaiDividendTaxInput {
  grossDividendThb: number;
  corporateTaxRatePct: 20 | 23 | 25 | 30;
  marginalPersonalTaxPct: number; // 0, 5, 10, 15, 20, 25, 30, 35
}

export interface ThaiDividendTaxResult {
  withholding10PctThb: number;
  netIfFinalTaxThb: number;
  taxCreditThb: number;
  assessableIncomeThb: number;
  personalTaxOnTotalThb: number;
  netRefundOrPayThb: number; // positive = get refund!
  netIfClaimCreditThb: number;
  advantageThb: number;
  recommendationTh: string;
}

export function computeThaiDividendTaxCredit(input: ThaiDividendTaxInput): ThaiDividendTaxResult {
  const div = Math.max(0, input.grossDividendThb);
  const corp = input.corporateTaxRatePct / 100;
  const personal = Math.max(0, Math.min(35, input.marginalPersonalTaxPct)) / 100;

  const withholding10PctThb = Math.round(div * 0.1);
  const netIfFinalTaxThb = Math.round(div - withholding10PctThb);

  const taxCreditThb = Math.round(div * (corp / (1 - corp)));
  const assessableIncomeThb = Math.round(div + taxCreditThb);
  const personalTaxOnTotalThb = Math.round(assessableIncomeThb * personal);
  const totalPrepaidTax = withholding10PctThb + taxCreditThb;
  const netRefundOrPayThb = Math.round(totalPrepaidTax - personalTaxOnTotalThb);
  const netIfClaimCreditThb = Math.round(div - withholding10PctThb + netRefundOrPayThb);
  const advantageThb = Math.round(netIfClaimCreditThb - netIfFinalTaxThb);

  const recommendationTh =
    advantageThb > 0
      ? `ควรยื่นขอคืนเครดิตภาษีปันผล! คุณจะได้เงินภาษีคืนเพิ่มสุทธิ +฿${advantageThb.toLocaleString('th-TH')} (เทียบกับการยอมหัก ณ ที่จ่าย 10%)`
      : `ไม่ควรนำมารวมคำนวณภาษี — เลือกหัก ณ ที่จ่าย 10% (Final Tax) ประหยัดกว่า ฿${Math.abs(advantageThb).toLocaleString('th-TH')}`;

  return {
    withholding10PctThb,
    netIfFinalTaxThb,
    taxCreditThb,
    assessableIncomeThb,
    personalTaxOnTotalThb,
    netRefundOrPayThb,
    netIfClaimCreditThb,
    advantageThb,
    recommendationTh,
  };
}

// ==================== DEBT AVALANCHE VS SNOWBALL OPTIMIZER ====================
export interface DebtItem {
  id: string;
  name: string;
  balanceThb: number;
  aprPct: number;
  minPaymentThb: number;
}

export interface DebtPayoffPlanResult {
  avalancheMonths: number;
  avalancheInterestThb: number;
  snowballMonths: number;
  snowballInterestThb: number;
  interestSavedByAvalancheThb: number;
  monthsSavedByAvalanche: number;
  priorityOrderAvalanche: string[];
  summaryTh: string;
}

function simulateDebtStrategy(
  debts: DebtItem[],
  extraMonthlyThb: number,
  mode: 'avalanche' | 'snowball'
): { months: number; totalInterest: number; order: string[] } {
  const active = debts
    .filter((d) => d.balanceThb > 0)
    .map((d) => ({ ...d, bal: d.balanceThb }));
  if (active.length === 0) return { months: 0, totalInterest: 0, order: [] };

  active.sort((a, b) =>
    mode === 'avalanche' ? b.aprPct - a.aprPct : a.bal - b.bal
  );
  const order = active.map((d) => `${d.name} (${d.aprPct}%)`);

  let months = 0;
  let totalInterest = 0;
  const maxMonths = 360;

  while (months < maxMonths && active.some((d) => d.bal > 1)) {
    months += 1;
    let pool = Math.max(0, extraMonthlyThb);

    // Accrue monthly interest & pay minimums
    for (const d of active) {
      if (d.bal <= 0) continue;
      const interest = d.bal * (d.aprPct / 100 / 12);
      totalInterest += interest;
      d.bal += interest;
      const pay = Math.min(d.bal, Math.max(d.minPaymentThb, interest + 100));
      d.bal -= pay;
    }

    // Apply extra pool to highest priority remaining debt
    for (const d of active) {
      if (d.bal <= 0 || pool <= 0) continue;
      const pay = Math.min(d.bal, pool);
      d.bal -= pay;
      pool -= pay;
    }
  }

  return { months, totalInterest: Math.round(totalInterest), order };
}

export function computeDebtPayoffComparison(
  debts: DebtItem[],
  extraMonthlyThb: number
): DebtPayoffPlanResult {
  const av = simulateDebtStrategy(debts, extraMonthlyThb, 'avalanche');
  const sn = simulateDebtStrategy(debts, extraMonthlyThb, 'snowball');
  const interestSaved = Math.max(0, sn.totalInterest - av.totalInterest);
  const monthsSaved = Math.max(0, sn.months - av.months);

  const summaryTh =
    interestSaved > 0
      ? `วิธี Avalanche (โปะหนี้ดอกแพงสุดก่อน) ช่วยประหยัดดอกเบี้ยได้ ฿${interestSaved.toLocaleString('th-TH')} และหมดหนี้ใน ${av.months} เดือน`
      : `ทั้งสองวิธีใช้เวลาปลดหนี้ใกล้เคียงกัน (${av.months} เดือน) โดยควรเร่งปิดก้อนดอกเบี้ยสูงสุดก่อนเสมอ`;

  return {
    avalancheMonths: av.months,
    avalancheInterestThb: av.totalInterest,
    snowballMonths: sn.months,
    snowballInterestThb: sn.totalInterest,
    interestSavedByAvalancheThb: interestSaved,
    monthsSavedByAvalanche: monthsSaved,
    priorityOrderAvalanche: av.order,
    summaryTh,
  };
}

// ==================== 3-BUCKET RETIREMENT MONTE CARLO SURVIVAL (1,000 RUNS) ====================
export interface RetirementMonteCarloInput {
  startingCorpusThb: number;
  annualWithdrawalThb: number;
  yearsInRetirement: number;
  inflationPct: number;
  equityReturnPct: number;
  equityVolPct: number;
}

export interface RetirementMonteCarloResult {
  survivalRatePct: number;
  medianEndingThb: number;
  p10WorstEndingThb: number;
  bucketCashThb: number; // 2 years cash buffer
  bucketBondThb: number; // 5 years bond buffer
  bucketGrowthThb: number; // remainder in equities
  verdictTh: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function runRetirement3BucketMonteCarlo(
  input: RetirementMonteCarloInput,
  trials = 1000
): RetirementMonteCarloResult {
  const corpus = Math.max(100_000, input.startingCorpusThb);
  const baseDraw = Math.max(10_000, input.annualWithdrawalThb);
  const yrs = Math.min(45, Math.max(5, Math.round(input.yearsInRetirement)));
  const inf = input.inflationPct / 100;
  const mu = input.equityReturnPct / 100;
  const sigma = Math.max(0.05, input.equityVolPct / 100);

  const bucketCashThb = Math.round(Math.min(corpus * 0.25, baseDraw * 2));
  const bucketBondThb = Math.round(Math.min(corpus - bucketCashThb, baseDraw * 5));
  const bucketGrowthThb = Math.max(0, Math.round(corpus - bucketCashThb - bucketBondThb));

  const rand = mulberry32(20261211);
  const endings: number[] = [];
  let survived = 0;

  for (let t = 0; t < trials; t++) {
    let cash = bucketCashThb;
    let bond = bucketBondThb;
    let growth = bucketGrowthThb;
    let draw = baseDraw;
    let alive = true;

    for (let y = 0; y < yrs; y++) {
      // Box-Muller normal draw
      const u1 = Math.max(1e-7, rand());
      const u2 = rand();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const eqRet = Math.max(-0.48, mu + sigma * z);
      const bondRet = 0.032 + 0.03 * (z * 0.25);

      cash *= 1.018;
      bond *= 1 + bondRet;
      growth *= 1 + eqRet;

      // Withdraw from Cash first, refill from Growth only in up years (3-Bucket Guardrail!)
      let need = draw;
      if (cash >= need) {
        cash -= need;
        need = 0;
      } else {
        need -= cash;
        cash = 0;
        if (bond >= need) {
          bond -= need;
          need = 0;
        } else {
          need -= bond;
          bond = 0;
          growth -= need;
        }
      }

      // Refill cash buffer when equity market had a positive year
      if (eqRet > 0.06 && cash < draw * 2 && growth > draw * 2) {
        const transfer = Math.min(growth * 0.25, draw * 2 - cash);
        growth -= transfer;
        cash += transfer;
      }

      if (cash + bond + growth <= 0) {
        alive = false;
        endings.push(0);
        break;
      }
      draw *= 1 + inf;
    }

    if (alive) {
      survived += 1;
      endings.push(Math.round(cash + bond + growth));
    }
  }

  endings.sort((a, b) => a - b);
  const survivalRatePct = Number(((survived / trials) * 100).toFixed(1));
  const medianEndingThb = endings[Math.floor(endings.length * 0.5)] || 0;
  const p10WorstEndingThb = endings[Math.floor(endings.length * 0.1)] || 0;

  const verdictTh =
    survivalRatePct >= 90
      ? `แผนเกษียณ 3 ถังปลอดภัยสูงมาก (โอกาสรอด ${survivalRatePct}% จาก 1,000 เส้นทางจำลอง)`
      : survivalRatePct >= 75
      ? `แผนพอไปได้ (โอกาสรอด ${survivalRatePct}%) แนะนำลดยอดถอนลง 10% หรือเพิ่มเงินก้อนตั้งต้น`
      : `เสี่ยงเงินหมดก่อนกำหนด (โอกาสรอด ${survivalRatePct}%) — ควรปรับลดอัตราถอนหรือเพิ่มเงินออม`;

  return {
    survivalRatePct,
    medianEndingThb,
    p10WorstEndingThb,
    bucketCashThb,
    bucketBondThb,
    bucketGrowthThb,
    verdictTh,
  };
}
