/**
 * Pure Causal Explanation & Profit/Loss Proportion Narrator (Thai-First).
 * Converts raw backtest metrics of indicators, trading theories, portfolio models,
 * and crisis replays into plain-language trade counts, profit/loss shares,
 * peak/trough metrics, and concrete WHY-it-worked / WHY-it-failed explanations.
 */

import type { HonestStrategyRow } from './experimentEngine';
import type {
  CrashPlaybookReport,
  PortfolioBacktestResult,
  TradingTheoryRow,
} from './strategyPlaybookEngine';

export interface CausalBrief {
  headlineTh: string;
  winTrades: number;
  lossTrades: number;
  winSharePct: number;
  lossSharePct: number;
  netProfitLabelTh: string;
  peakOrDdLabelTh: string;
  reasonsWhyTh: string[];
  strengthRegimeTh: string;
  weaknessOrTrapTh: string;
}

export function buildIndicatorCausalBrief(bot: HonestStrategyRow): CausalBrief {
  const trades = Math.max(0, Math.round(bot.trades || 0));
  const rawWin = Number.isFinite(bot.winRatePct) ? Math.max(0, Math.min(100, Number(bot.winRatePct))) : 0;
  const winTrades = trades > 0 ? Math.round((trades * rawWin) / 100) : 0;
  const lossTrades = Math.max(0, trades - winTrades);
  const winSharePct = trades > 0 ? Number(((winTrades / trades) * 100).toFixed(1)) : 0;
  const lossSharePct = trades > 0 ? Number((100 - winSharePct).toFixed(1)) : 0;

  const net = Number(bot.netReturnPct || 0);
  const dd = Math.abs(Number(bot.maxDrawdownPct || 0));
  const feePct = Math.abs(Number(bot.effectiveFeePct ?? 0));
  const pf = Number.isFinite(bot.profitFactor) ? Number(bot.profitFactor) : undefined;
  const isAdaptive = bot.adaptiveType === 'adaptive';

  let headlineTh = '';
  if (net >= 15 && bot.stress2xPass) {
    headlineTh = `สูตรนี้ทำกำไรสุทธิ +${net.toFixed(1)}% และยังรอดแม้โดนค่าฟี 2 เท่า`;
  } else if (net > 0 && !bot.stress2xPass) {
    headlineTh = `เห็นบวก +${net.toFixed(1)}% แต่กำไรต่อไม้บางเกินไป พอโดนค่าฟี 2 เท่าพลิกขาดทุน`;
  } else if (net <= -15) {
    headlineTh = `ขาดทุนหนัก ${net.toFixed(1)}% มักโดนตลาดแกว่งหลอกเข้า-ออกถี่จนกินทุน`;
  } else {
    headlineTh = `ผลตอบแทนสุทธิ ${net >= 0 ? '+' : ''}${net.toFixed(1)}% ใกล้จุดคุ้มทุนหรือแกว่งแพ้ค่าธรรมเนียม`;
  }

  const reasonsWhyTh: string[] = [];

  if (trades === 0) {
    reasonsWhyTh.push('ไม่มีการออกไม้ในช่วงข้อมูลนี้ เพราะเงื่อนไขสัญญาณเข้มงวดเกินไปหรือแท่งเทียนไม่เข้าเกณฑ์');
  } else if (trades >= 120) {
    reasonsWhyTh.push(
      `ออกไม้ถี่ถึง ${trades} ครั้ง ทำให้โดนค่าธรรมเนียมและสเปรดสะสมราว ${feePct.toFixed(1)}% กัดกินกำไรเวลาตลาดไม่วิ่งเป็นเทรนด์ชัด`
    );
  } else if (trades < 20) {
    reasonsWhyTh.push(
      `ออกไม้น้อยเพียง ${trades} ครั้ง (ต่ำกว่า 20–30 ไม้) ผลกำไร/ขาดทุนอาจเกิดจากจังหวะบังเอิญไม่กี่ไม้มากกว่าความแม่นยำระยะยาว`
    );
  } else {
    reasonsWhyTh.push(
      `ออกไม้สมดุล ${trades} ครั้ง (ชนะ ${winTrades} ไม้ / แพ้ ${lossTrades} ไม้) ช่วยกระจายตัวอย่างสถิติโดยไม่เสียค่าฟีมากเกินไป`
    );
  }

  if (net > 0 && rawWin < 46 && (pf === undefined || pf >= 1.0)) {
    reasonsWhyTh.push(
      `แม้ความแม่นยำ ${rawWin.toFixed(0)}% จะต่ำกว่าครึ่ง แต่ได้กำไรสุทธิเพราะสไตล์ตามเทรนด์ตัดขาดทุนไวและปล่อยไม้ชนะวิ่งกินคำใหญ่${pf ? ` (Profit Factor ${pf.toFixed(2)})` : ''}`
    );
  } else if (net <= 0 && rawWin >= 55) {
    reasonsWhyTh.push(
      `อัตราชนะสูงถึง ${rawWin.toFixed(0)}% แต่ยังขาดทุนสุทธิ เพราะไม้ที่แพ้มักค้างขาดทุนก้อนโตกว่าไม้ที่ได้กำไรหลายครั้งรวมกัน`
    );
  } else if (pf !== undefined && pf >= 1.4) {
    reasonsWhyTh.push(
      `สัดส่วนกำไรรวมต่อขาดทุนรวมอยู่ที่ ${pf.toFixed(2)} เท่า แสดงว่ามูลค่าไม้ชนะชดเชยไม้แพ้ได้สบาย`
    );
  } else if (pf !== undefined && pf < 1 && net <= 0) {
    reasonsWhyTh.push(
      `สัดส่วนกำไรต่อขาดทุนเพียง ${pf.toFixed(2)} เท่า (< 1.0) ทำให้รวมทุกไม้แล้วยังคืนเงินตลาดมากกว่าที่เก็บได้`
    );
  }

  if (dd >= 30) {
    reasonsWhyTh.push(
      `จุดย่อลึกสุด (Max Drawdown) สูงถึง -${dd.toFixed(1)}% แปลว่าช่วงตลาดผิดทางมีการถือกินลึกหรือถัว/ปล่อยลากนานเกินไป`
    );
  } else if (dd <= 12 && trades > 0) {
    reasonsWhyTh.push(
      `คุมแผลลึกสุด (Max DD) ไว้เพียง -${dd.toFixed(1)}% ช่วยให้พอร์ตไม่ต้องใช้กำไรทบต้นมหาศาลเพื่อกลับมาราคาทุน`
    );
  }

  if (bot.diagnosisTh) {
    reasonsWhyTh.push(bot.diagnosisTh);
  }

  const strengthRegimeTh = isAdaptive
    ? `ปรับระยะความไวอัตโนมัติตามความผันผวน (Adaptive) — ทำงานได้ดีในหมวด ${bot.category} เมื่อเกิดแนวโน้มต่อเนื่อง`
    : `สูตรพารามิเตอร์คงที่ในหมวด ${bot.category} — ชัดเจนไม่สลับไปมาเมื่อตลาดมีทิศทางตรงกับสูตร`;

  let weaknessOrTrapTh = `ระวังช่วงตลาดแกว่งออกข้างไร้ทิศทาง (Sideways Chop) ซึ่งมักเกิดสัญญาณหลอกติดกัน`;
  if (bot.decayStatus === 'QUARANTINED') {
    weaknessOrTrapTh = 'สถิติช่วงล่าสุดแผ่วลงชัดเจนจนระบบสั่งพักใช้ (Quarantined) ไม่ควรนำไปลงเงินจริงก่อนทดสอบซ้ำ';
  } else if (!bot.stress2xPass) {
    weaknessOrTrapTh = 'กำไรสุทธิเปราะบางต่อค่าคอมมิชชั่นและ Slippage จริง หากสภาพคล่องตลาดลดลงผลลัพธ์จะพลิกติดลบ';
  }

  return {
    headlineTh,
    winTrades,
    lossTrades,
    winSharePct,
    lossSharePct,
    netProfitLabelTh: `${net >= 0 ? '+' : ''}${net.toFixed(2)}%`,
    peakOrDdLabelTh: `-${dd.toFixed(2)}%`,
    reasonsWhyTh,
    strengthRegimeTh,
    weaknessOrTrapTh,
  };
}

export function buildTheoryCausalBrief(t: TradingTheoryRow): CausalBrief {
  const trades = Math.max(0, Math.round(t.trades || 0));
  const rawWin = Number.isFinite(t.winRatePct) ? Math.max(0, Math.min(100, t.winRatePct)) : 0;
  const winTrades = trades > 0 ? Math.round((trades * rawWin) / 100) : 0;
  const lossTrades = Math.max(0, trades - winTrades);
  const winSharePct = trades > 0 ? Number(((winTrades / trades) * 100).toFixed(1)) : 0;
  const lossSharePct = trades > 0 ? Number((100 - winSharePct).toFixed(1)) : 0;

  const isBlownUp = t.maxDrawdownPct >= 95 || t.statusTh.includes('แตก');
  const reasonsWhyTh: string[] = [t.mechanismTh];

  if (isBlownUp) {
    reasonsWhyTh.push(
      `พอร์ตเกิดภาวะเงินหมดหน้าตัก (DD -${t.maxDrawdownPct.toFixed(1)}%) เพราะหลักการทบไม้แบบเพิ่มขนาดเป็นทวีคูณเมื่อราคาวิ่งสวนทางยาวเกินสายป่านจะรับไหว`
    );
  } else if (t.netReturnPct > 0 && t.maxDrawdownPct <= 12) {
    reasonsWhyTh.push(
      `ทำกำไรรวม +${t.netReturnPct.toFixed(1)}% (CAGR ${t.cagrPct.toFixed(1)}%/ปี) พร้อมคุมย่อลึกสุดแค่ -${t.maxDrawdownPct.toFixed(1)}% จึงได้ค่าคุ้มเสี่ยง Sharpe ${t.sharpe.toFixed(2)}`
    );
  } else if (t.netReturnPct < 0) {
    reasonsWhyTh.push(
      `ผลตอบแทนติดลบ ${t.netReturnPct.toFixed(1)}% จากการย่อลึกสุด -${t.maxDrawdownPct.toFixed(1)}% ในช่วงตลาดไม่เอื้อต่อจังหวะถือแบบ ${t.horizonTh}`
    );
  } else {
    reasonsWhyTh.push(
      `ทำผลตอบแทนรวม +${t.netReturnPct.toFixed(1)}% (${t.cagrPct.toFixed(1)}%/ปี) บนรอบถือ ${t.horizonTh} โดยมีจุดย่อลึกสุด -${t.maxDrawdownPct.toFixed(1)}%`
    );
  }

  if (trades > 0) {
    reasonsWhyTh.push(
      `ออกทั้งหมด ${trades} ไม้ ชนะ ${winTrades} ไม้ (${winSharePct.toFixed(0)}%) และแพ้ ${lossTrades} ไม้ (${lossSharePct.toFixed(0)}%) · ผ่านด่านสถิติ DSR ${(t.dsrProb * 100).toFixed(0)}%`
    );
  }

  return {
    headlineTh: `${t.nameTh} — ${t.statusTh}`,
    winTrades,
    lossTrades,
    winSharePct,
    lossSharePct,
    netProfitLabelTh: `${t.netReturnPct >= 0 ? '+' : ''}${t.netReturnPct.toFixed(1)}%`,
    peakOrDdLabelTh: `-${t.maxDrawdownPct.toFixed(1)}%`,
    reasonsWhyTh,
    strengthRegimeTh: `เหมาะกับสภาวะที่ตรงตามหมวด ${t.familyTh} (รอบการถือ ${t.horizonTh})`,
    weaknessOrTrapTh: isBlownUp
      ? 'ความเสี่ยงแตกพอร์ต 100% หากเจอแนวโน้มขาลงลากยาวโดยไม่ตัดขาดทุน'
      : `หากตลาดย้อนทิศหรือเกิด Drawdown -${t.maxDrawdownPct.toFixed(1)}% ต้องอดทนต่อช่วงต่ำกว่าทุนหรือเตรียมแผนป้องกันความเสี่ยง`,
  };
}

export function buildPortfolioCausalBrief(m: PortfolioBacktestResult, subtitleTh?: string): CausalBrief {
  const weights = m.latestWeightsPct
    ? Object.entries(m.latestWeightsPct).sort((a, b) => b[1] - a[1])
    : [];
  const topWeight = weights[0];
  const reasonsWhyTh: string[] = [];
  if (subtitleTh) reasonsWhyTh.push(subtitleTh);
  if (topWeight) {
    reasonsWhyTh.push(
      `น้ำหนักหลักกระจุกที่ ${topWeight[0]} (${topWeight[1]}%) ร่วมกับสินทรัพย์ตัวอื่นรวม ${weights.length} ตัว จึงได้ผลตอบแทนรวม ${m.netReturnPct >= 0 ? '+' : ''}${m.netReturnPct.toFixed(1)}% (CAGR ${m.cagrPct.toFixed(1)}%/ปี)`
    );
  }
  if (m.maxDrawdownPct <= 15) {
    reasonsWhyTh.push(
      `การกระจายสินทรัพย์ที่ไม่วิ่งทิศเดียวกันช่วยลดแรงเหวี่ยง ทำให้ย่อลึกสุดเหลือเพียง -${m.maxDrawdownPct.toFixed(1)}% (Calmar ${m.calmar.toFixed(2)})`
    );
  } else {
    reasonsWhyTh.push(
      `สัดส่วนสินทรัพย์เสี่ยงยังสูงในพอร์ต จึงเกิดช่วงติดลบสูงสุดถึง -${m.maxDrawdownPct.toFixed(1)}% เมื่อตลาดหุ้น/คริปโตตกพร้อมกัน`
    );
  }
  reasonsWhyTh.push(
    `ความสม่ำเสมอเทียบความเสี่ยงอยู่ที่ Sharpe ${m.sharpe.toFixed(2)} (ยิ่งสูงเกิน 1.0 ยิ่งแปลว่าผลตอบแทนคุ้มกับความผันผวนที่ต้องแบกรับ)`
  );

  return {
    headlineTh: `${m.nameTh} (${m.categoryTh})`,
    winTrades: 0,
    lossTrades: 0,
    winSharePct: m.netReturnPct >= 0 ? 100 : 0,
    lossSharePct: m.netReturnPct >= 0 ? 0 : 100,
    netProfitLabelTh: `${m.netReturnPct >= 0 ? '+' : ''}${m.netReturnPct.toFixed(1)}%`,
    peakOrDdLabelTh: `-${m.maxDrawdownPct.toFixed(1)}%`,
    reasonsWhyTh,
    strengthRegimeTh: `มีกรอบสมดุลอัตโนมัติในตัว ช่วยบังคับขายของแพงไปซื้อของถูกตอนปรับสมดุล`,
    weaknessOrTrapTh: `ช่วงที่สินทรัพย์เสี่ยงและพันธบัตรลงพร้อมกัน (เงินเฟ้อ/ดอกเบี้ยพุ่งเร็ว) อาจลดแรงกันกระแทกลงชั่วคราว`,
  };
}

export function buildCrashCausalBrief(sc: CrashPlaybookReport): {
  bestStrategyTh: string;
  worstStrategyTh: string;
  explanationTh: string;
} {
  const sorted = [...sc.strategies].sort((a, b) => b.netReturnPct - a.netReturnPct);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  const ls = sc.strategies.find((x) => x.id === 'lump_sum');

  const bestStrategyTh = best
    ? `${best.shortLabelTh}: ${best.netReturnPct >= 0 ? '+' : ''}${best.netReturnPct.toFixed(1)}% (DD -${best.maxDrawdownPct.toFixed(1)}%)`
    : '—';
  const worstStrategyTh = worst
    ? `${worst.shortLabelTh}: ${worst.netReturnPct >= 0 ? '+' : ''}${worst.netReturnPct.toFixed(1)}% (DD -${worst.maxDrawdownPct.toFixed(1)}%)`
    : '—';

  const explanationTh =
    best && worst && ls
      ? `ในวิกฤต "${sc.scenarioLabelTh}" (${sc.barsUsed} วันทำการ) การลงเงินก้อนเดียววันแรก (Lump-Sum) ได้ผล ${ls.netReturnPct >= 0 ? '+' : ''}${ls.netReturnPct.toFixed(1)}% และโดนลากลึกถึง -${ls.maxDrawdownPct.toFixed(1)}% ขณะที่ "${best.shortLabelTh}" รอดได้ดีที่สุดเพราะปรับสัดส่วนหนีลงเงินสดหรือทยอยรับราคาถูกในจังหวะตลาดกลัว`
      : sc.summaryTh;

  return { bestStrategyTh, worstStrategyTh, explanationTh };
}
