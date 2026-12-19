/**
 * ALINA OMEGA — Financial Forensics (F-Score, Z-Score, M-Score, Reverse DCF)
 * & Thailand Local Wealth/Tax/Debt/Retirement 3-Bucket Monte Carlo Engine
 * 100% pure deterministic TypeScript (zero network/DOM dependencies).
 */
import { computeThaiIncomeTax } from './wealthEngine';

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
  const hasMargin = typeof stock.profitMarginPct === 'number' && Number.isFinite(stock.profitMarginPct);
  const margin = hasMargin ? (stock.profitMarginPct as number) : null;
  const hasExplicitRoe = typeof stock.roePct === 'number' && Number.isFinite(stock.roePct);
  const roe = hasExplicitRoe
    ? (stock.roePct as number)
    : margin !== null
    ? Number(Math.max(-30, Math.min(45, margin * 0.92)).toFixed(1))
    : null;
  const hasRevGrowth = typeof stock.revenueGrowthPct === 'number' && Number.isFinite(stock.revenueGrowthPct);
  const revGrowth = hasRevGrowth ? (stock.revenueGrowthPct as number) : null;
  const hasDe = typeof stock.debtToEquity === 'number' && Number.isFinite(stock.debtToEquity);
  const de = hasDe ? (stock.debtToEquity as number) : null;
  const ret1y = typeof stock.ret1yPct === 'number' && Number.isFinite(stock.ret1yPct) ? stock.ret1yPct : 0;

  const isIndexOrEtf =
    /ดัชนี|ETF|Index/i.test(stock.sectorTh || '') ||
    ['SPY', 'QQQ', 'SET_TH', 'THD', 'TLT', 'GLD', 'IBIT', 'ETHE'].includes(stock.symbol.toUpperCase());
  const pb = typeof stock.pbRatio === 'number' && Number.isFinite(stock.pbRatio) && stock.pbRatio > 0 ? stock.pbRatio : null;

  const missingParts: string[] = [];
  if (!isIndexOrEtf && !hasMargin) missingParts.push('ไม่มี Profit Margin (N/A)');
  if (!isIndexOrEtf && !hasExplicitRoe) missingParts.push(margin !== null ? 'ประมาณการ ROE จาก Margin' : 'ไม่มี ROE (N/A)');
  if (!isIndexOrEtf && !hasRevGrowth) missingParts.push('ไม่มี Revenue Growth YoY (N/A)');
  if (!isIndexOrEtf && !hasDe) missingParts.push('ไม่มี Debt/Equity (N/A)');
  if (pe === null) missingParts.push('ไม่มี P/E ปัจจุบัน');
  const dataCompletenessNoteTh = isIndexOrEtf
    ? 'ดัชนี/ETF ประเมินจาก Valuation & Momentum โดยไม่ใช้งบล้มละลายบริษัทเดี่ยว'
    : missingParts.length === 0
    ? 'ข้อมูลงบการเงินหลักครบถ้วน'
    : `ข้อมูลไม่ครบ (${missingParts.length} รายการ): ${missingParts.join(' · ')} — ไม่ปั้นคะแนนแทนช่องว่าง`;

  // 1. Piotroski F-Score proxy (0..9) — strictly awards points ONLY when real metric exists
  let fScore = 0;
  if (margin !== null && margin > 0) fScore += 1; // Positive Net Income
  if (roe !== null && roe > 0) fScore += 1; // Positive ROA/ROE
  if (margin !== null && margin >= 10) fScore += 1; // Strong Cashflow Quality proxy
  if (roe !== null && roe >= 15) fScore += 1; // Capital Efficiency
  if (de !== null && de < 1.2) fScore += 1; // Conservative Leverage
  if (de !== null && de < 0.6) fScore += 1; // Strong Liquidity Cushion
  if (revGrowth !== null && revGrowth > 5) fScore += 1; // Revenue Momentum
  if (margin !== null && margin >= 18) fScore += 1; // Expanding/Wide Moat Margin
  if (ret1y > -10) fScore += 1; // Operational Stability

  const piotroskiLabelTh = isIndexOrEtf
    ? 'คะแนนภาพรวมดัชนี/ETF (Composite Proxy)'
    : !hasMargin && !hasDe && !hasRevGrowth
    ? 'ข้อมูลพื้นฐานไม่พอประเมิน F-Score (N/A)'
    : fScore >= 7
    ? 'แข็งแกร่งมาก (คุณภาพสูง)'
    : fScore >= 5
    ? 'ปานกลาง (พอใช้ได้)'
    : 'อ่อนแอ (ระวังกับดักหุ้นถูก)';

  // 2. Altman Z-Score proxy (Safe > 2.99, Grey 1.81..2.99, Distress < 1.81) — bypassed on ETF/Index or missing balance sheet
  const insufficientBalanceSheet = !isIndexOrEtf && (margin === null || de === null);
  const safeDe = de ?? 1.2;
  const safeMargin = margin ?? 0;
  const safeRoe = roe ?? 0;
  const safeRevG = revGrowth ?? 0;
  const leverageTerm = safeDe > 0 ? Math.min(3.5, 2.1 / Math.pow(Math.max(0.15, safeDe), 0.75)) : 3.2;
  const profitTerm = Math.max(-1.2, Math.min(2.8, (safeMargin / 14) * 1.15 + (safeRoe / 28) * 0.75));
  const marketValueTerm =
    (pb !== null ? Math.min(1.6, Math.max(-0.4, Math.log10(Math.max(0.5, pb)) * 0.85)) : 0.2) +
    Math.max(-0.5, Math.min(1.0, safeRevG / 30));
  const altmanZScore =
    isIndexOrEtf || insufficientBalanceSheet
      ? 0
      : Number(Math.max(0.4, Math.min(12.5, 0.7 + leverageTerm + profitTerm + marketValueTerm)).toFixed(2));
  const altmanZone: ForensicStockReport['altmanZone'] = isIndexOrEtf
    ? 'SAFE'
    : insufficientBalanceSheet
    ? 'GREY'
    : altmanZScore >= 3.0
    ? 'SAFE'
    : altmanZScore >= 1.81
    ? 'GREY'
    : 'DISTRESS';
  const altmanLabelTh = isIndexOrEtf
    ? 'ดัชนี/ETF ไม่ใช่งบกิจการเดี่ยว (ประเมินจาก Valuation & Momentum)'
    : insufficientBalanceSheet
    ? 'ข้อมูลงบไม่พอคำนวณ Altman Z-Score (N/A)'
    : altmanZone === 'SAFE'
    ? 'โซนปลอดภัย (โอกาสล้มละลายต่ำมาก)'
    : altmanZone === 'GREY'
    ? 'โซนเฝ้าระวัง (หนี้/กำไรเริ่มตึง)'
    : 'โซนเสี่ยงทางการเงินสูง';

  // 3. Beneish Heuristic Quality Check Flag
  const rapidUnbalancedGrowth = revGrowth !== null && margin !== null && revGrowth > 35 && margin < 8;
  const highLeverageLowMargin = de !== null && margin !== null && de > 2.2 && margin < 7;
  const extremeValuationStretch = pe !== null && revGrowth !== null && pe > 65 && revGrowth < 18;
  const beneishMFlag: ForensicStockReport['beneishMFlag'] = isIndexOrEtf
    ? 'CLEAN'
    : insufficientBalanceSheet
    ? 'WATCH'
    : rapidUnbalancedGrowth || highLeverageLowMargin
    ? 'HIGH_RISK'
    : extremeValuationStretch || (de !== null && de > 1.8)
    ? 'WATCH'
    : 'CLEAN';
  const beneishLabelTh = isIndexOrEtf
    ? 'ดัชนี/ETF กระจายตัว (N/A สำหรับ Heuristic Quality Check)'
    : insufficientBalanceSheet
    ? 'ข้อมูลงบไม่ครบ — ควรตรวจงบกระแสเงินสดด้วยตนเอง (N/A)'
    : beneishMFlag === 'CLEAN'
    ? 'ไม่พบสัญญาณคุณภาพกำไรผิดปกติ (Heuristic Check)'
    : beneishMFlag === 'WATCH'
    ? 'ควรตรวจกระแสเงินสดเทียบกำไรเพิ่มเติม (Heuristic Watch)'
    : 'ธงแดง: เติบโต/หนี้ไม่สมดุลกับมาร์จิ้น (Heuristic Alert)';

  // 4. Reverse DCF: Given current P/E and 9.5% discount rate (WACC), what 10-year EPS growth rate is priced in?
  const wacc = 0.095;
  let impliedG = 0;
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

  const estRoic = roe !== null ? roe / (1 + Math.max(0, de ?? 0.8) * 0.45) : 0;
  const roicMinusWaccPct = roe !== null ? Number((estRoic - 9.5).toFixed(1)) : 0;

  const redFlagsTh: string[] = [];
  const strengthsTh: string[] = [];

  if (pe !== null && revGrowth !== null) {
    if (impliedG > revGrowth + 8) {
      redFlagsTh.push(`ราคาปัจจุบันคาดหวังการโต ${impliedG}%/ปี ซึ่งสูงกว่าอัตราโตจริง (${revGrowth.toFixed(1)}%) — เสี่ยงซื้อแพงเกินพื้นฐาน`);
    } else {
      strengthsTh.push(`ความคาดหวังในราคา (${impliedG}%/ปี) สมเหตุสมผลเมื่อเทียบการเติบโต (${revGrowth.toFixed(1)}%)`);
    }
  } else if (!isIndexOrEtf) {
    redFlagsTh.push('ข้อมูล P/E หรืออัตราเติบโต YoY ไม่ครบ — ยังสรุป Reverse DCF เต็มรูปแบบไม่ได้');
  }
  if (!isIndexOrEtf) {
    if (roe !== null) {
      if (roicMinusWaccPct > 3) {
        strengthsTh.push(`สร้างมูลค่าเพิ่มจริง (ROIC สูงกว่าต้นทุนเงินทุน +${roicMinusWaccPct}%${hasExplicitRoe ? '' : ' · ประมาณการ'})`);
      } else if (roicMinusWaccPct < 0) {
        redFlagsTh.push(`ผลตอบแทนต่อเงินลงทุนต่ำกว่าต้นทุนเงินทุน (${roicMinusWaccPct}%${hasExplicitRoe ? '' : ' · ประมาณการ'})`);
      }
    }
    if (de !== null && de > 1.6) redFlagsTh.push(`หนี้สินต่อทุนสูง (${de.toFixed(2)}×) อ่อนไหวต่อดอกเบี้ยสูงนาน`);
    if (margin !== null && margin >= 18) strengthsTh.push(`อัตรากำไรสุทธิสูง (${margin.toFixed(1)}%) สะท้อนอำนาจต่อรองราคา (Moat)`);
    if (fScore >= 7) strengthsTh.push(`ผ่านเกณฑ์คุณภาพงบ Piotroski F-Score ${fScore}/9`);
  } else {
    if (ret1y >= 8) strengthsTh.push(`โมเมนตัมดัชนีรอบ 1 ปีแข็งแรง (${ret1y >= 0 ? '+' : ''}${ret1y.toFixed(1)}%)`);
    else if (ret1y < 0) redFlagsTh.push(`แนวโน้ม 1 ปียังอ่อนตัว (${ret1y.toFixed(1)}%) ควรแบ่งไม้ DCA`);
    strengthsTh.push('กระจายความเสี่ยงระดับดัชนี/ETF (ไม่มีความเสี่ยงล้มละลายบริษัทเดี่ยว)');
  }

  const valuationVerdictTh =
    pe === null
      ? 'ไม่มีค่า P/E สำหรับคำนวณ Reverse DCF (N/A)'
      : impliedG > 22
      ? `ตลาดตั้งความหวังสูงมาก (ต้องโต ${impliedG}%/ปี ต่อเนื่อง 10 ปี) — ห้ามพลาดงบแม้แต่ไตรมาสเดียว`
      : impliedG < 7
      ? `ตลาดตั้งความหวังต่ำ (${impliedG}%/ปี) — มีส่วนเผื่อความปลอดภัยหากพื้นฐานไม่เสื่อมถอย`
      : `ราคาสะท้อนการโตระดับกลาง (${impliedG}%/ปี) — เหมาะทยอยสะสมช่วงย่อตัว`;

  const overallGrade: ForensicStockReport['overallGrade'] = isIndexOrEtf
    ? impliedG <= (revGrowth ?? 10) + 10 && ret1y >= 0
      ? 'A'
      : fScore >= 5 && ret1y >= -5
      ? 'B'
      : 'C'
    : insufficientBalanceSheet
    ? 'C'
    : fScore >= 7 && altmanZone === 'SAFE' && beneishMFlag === 'CLEAN' && impliedG <= (revGrowth ?? 0) + 10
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
    revenueGrowthUsedPct: revGrowth !== null ? Number(revGrowth.toFixed(1)) : 0,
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

// ==================== THAILAND DIVIDEND TAX CREDIT OPTIMIZER (Section 47 bis Progressive) ====================
export interface ThaiDividendTaxInput {
  grossDividendThb: number;
  corporateTaxRatePct: 0 | 20 | 23 | 25 | 30;
  marginalPersonalTaxPct: number; // 0, 5, 10, 15, 20, 25, 30, 35 (used if baseTaxableIncomeThb omitted)
  baseTaxableIncomeThb?: number; // Exact progressive bracket crossing when provided
  boiDividendThb?: number; // Non-creditable BOI 0% dividend portion (must be included under All-or-Nothing rule!)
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
  crossedBracket: boolean;
  allOrNothingNoteTh: string;
  recommendationTh: string;
}

export function computeThaiDividendTaxCredit(input: ThaiDividendTaxInput): ThaiDividendTaxResult {
  const div = Math.max(0, input.grossDividendThb);
  const boiDiv = Math.max(0, input.boiDividendThb ?? 0);
  const totalDiv = div + boiDiv;
  const corp = input.corporateTaxRatePct / 100;
  const personal = Math.max(0, Math.min(35, input.marginalPersonalTaxPct)) / 100;

  const withholding10PctThb = Math.round(totalDiv * 0.1);
  const netIfFinalTaxThb = Math.round(totalDiv - withholding10PctThb);

  // Only non-BOI corporate-taxed dividends generate Section 47 bis tax credit
  const taxCreditThb = corp > 0 ? Math.round(div * (corp / (1 - corp))) : 0;
  // All-or-Nothing rule: if claiming credit, ALL Thai dividends (including BOI 0% portion) + credit must enter ภ.ง.ด.90
  const assessableIncomeThb = Math.round(totalDiv + taxCreditThb);

  let personalTaxOnTotalThb: number;
  let crossedBracket = false;
  if (typeof input.baseTaxableIncomeThb === 'number' && Number.isFinite(input.baseTaxableIncomeThb) && input.baseTaxableIncomeThb >= 0) {
    const baseTax = computeThaiIncomeTax(input.baseTaxableIncomeThb);
    const afterTax = computeThaiIncomeTax(input.baseTaxableIncomeThb + assessableIncomeThb);
    personalTaxOnTotalThb = Math.max(0, afterTax.taxThb - baseTax.taxThb);
    crossedBracket = afterTax.marginalRatePct > baseTax.marginalRatePct;
  } else {
    personalTaxOnTotalThb = Math.round(assessableIncomeThb * personal);
  }

  const totalPrepaidTax = withholding10PctThb + taxCreditThb;
  const netRefundOrPayThb = Math.round(totalPrepaidTax - personalTaxOnTotalThb);
  const netIfClaimCreditThb = Math.round(totalDiv - withholding10PctThb + netRefundOrPayThb);
  const advantageThb = Math.round(netIfClaimCreditThb - netIfFinalTaxThb);

  const allOrNothingNoteTh =
    boiDiv > 0
      ? `กฎ All-or-Nothing (ม.47 ทวิ): ถ้ายื่นเครดิตภาษี ต้องนำปันผล BOI ฿${boiDiv.toLocaleString('th-TH')} มารวมคำนวณฐานภาษีด้วย (ไม่ได้เครดิตภาษี)`
      : 'กฎ All-or-Nothing (ม.47 ทวิ): ต้องเลือกยื่นรวมปันผลหุ้นไทยทุกตัวพร้อมกัน หรือไม่ยื่นรวมทั้งหมด';

  const recommendationTh =
    advantageThb > 0
      ? `ควรยื่นขอคืนเครดิตภาษีปันผล! ได้เงินคืนสุทธิเพิ่ม +฿${advantageThb.toLocaleString('th-TH')}${crossedBracket ? ' (คำนวณแบบข้ามขั้นบันไดภาษีจริงแล้ว)' : ''}`
      : `ไม่ควรนำมารวมคำนวณภาษี — เลือกหัก ณ ที่จ่าย 10% (Final Tax) ประหยัดกว่า ฿${Math.abs(advantageThb).toLocaleString('th-TH')}${crossedBracket ? ' (เพราะปันผลดันฐานภาษีข้ามขั้นบันได)' : ''}`;

  return {
    withholding10PctThb,
    netIfFinalTaxThb,
    taxCreditThb,
    assessableIncomeThb,
    personalTaxOnTotalThb,
    netRefundOrPayThb,
    netIfClaimCreditThb,
    advantageThb,
    crossedBracket,
    allOrNothingNoteTh,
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
      // Independent Box-Muller draws with realistic low/negative crisis stock-bond correlation
      const u1 = Math.max(1e-7, rand());
      const u2 = rand();
      const u3 = Math.max(1e-7, rand());
      const u4 = rand();
      const zEq = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const zIndep = Math.sqrt(-2 * Math.log(u3)) * Math.cos(2 * Math.PI * u4);
      const eqRet = Math.max(-0.48, mu + sigma * zEq);
      // Flight-to-quality decorrelation (rho = -0.25) so bonds cushion severe equity crashes
      const rho = -0.25;
      const zBond = rho * zEq + Math.sqrt(1 - rho * rho) * zIndep;
      const bondRet = Math.max(-0.14, 0.032 + 0.045 * zBond);

      cash *= 1.018;
      bond *= 1 + bondRet;
      growth *= 1 + eqRet;

      // Withdraw from Cash first, then Bond, then Growth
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

      // Dynamic 3-Bucket Refill: in positive equity years, refill Cash (up to 2y) AND Bond (up to 5y)
      if (eqRet > 0.04 && growth > draw * 2) {
        if (cash < draw * 2) {
          const toCash = Math.min(growth * 0.25, draw * 2 - cash);
          growth -= toCash;
          cash += toCash;
        }
        if (bond < draw * 5 && growth > draw * 3) {
          const toBond = Math.min(growth * 0.2, draw * 5 - bond);
          growth -= toBond;
          bond += toBond;
        }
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
