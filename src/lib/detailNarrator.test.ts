import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCrashCausalBrief,
  buildIndicatorCausalBrief,
  buildPortfolioCausalBrief,
  buildTheoryCausalBrief,
} from './detailNarrator';

test('buildIndicatorCausalBrief calculates win/loss counts and warns on fragile 2x-fee winners', () => {
  const brief = buildIndicatorCausalBrief({
    id: 'fragile_scalper',
    name: 'Fragile Scalper',
    category: 'Momentum',
    adaptiveType: 'non_adaptive',
    netReturnPct: 4.5,
    maxDrawdownPct: 18.2,
    trades: 150,
    winRatePct: 60,
    profitFactor: 1.08,
    stress2xEquityThb: 94_000,
    stress2xPass: false,
    effectiveFeePct: 14.2,
    lowSample: false,
  });

  assert.equal(brief.winTrades, 90);
  assert.equal(brief.lossTrades, 60);
  assert.equal(brief.winSharePct, 60);
  assert.equal(brief.lossSharePct, 40);
  assert.ok(brief.headlineTh.includes('ค่าฟี 2 เท่า'));
  assert.ok(brief.reasonsWhyTh.some((r) => r.includes('150 ครั้ง')));
  assert.ok(brief.weaknessOrTrapTh.includes('Slippage'));
});

test('buildTheoryCausalBrief exposes Martingale blow-up and calculates trade splits', () => {
  const brief = buildTheoryCausalBrief({
    id: 'martingale_trap',
    nameTh: 'Martingale Bot (กับดักทบไม้)',
    familyTh: 'บอทอันตราย',
    horizonTh: 'ระยะสั้น',
    mechanismTh: 'เบิ้ลขนาดไม้ ×2 ทุกครั้งที่ราคาลง -5%',
    netReturnPct: -98.5,
    cagrPct: -68.0,
    maxDrawdownPct: 98.5,
    sharpe: -1.4,
    dsrProb: 0.01,
    dsrPassed95: false,
    trades: 40,
    winRatePct: 85,
    statusTh: 'พอร์ตแตก (-98.5%)',
    curve: [100, 110, 120, 1.5],
  });

  assert.equal(brief.winTrades, 34);
  assert.equal(brief.lossTrades, 6);
  assert.ok(brief.reasonsWhyTh.some((r) => r.includes('เงินหมดหน้าตัก')));
  assert.ok(brief.weaknessOrTrapTh.includes('100%'));
});

test('buildPortfolioCausalBrief and buildCrashCausalBrief summarize rationale cleanly', () => {
  const pBrief = buildPortfolioCausalBrief(
    {
      modelId: 'all_weather',
      nameTh: 'All Weather (เรย์ ดาลิโอ)',
      categoryTh: 'พอร์ตสมดุล 4 สภาพตลาด',
      finalValueThb: 132_000,
      netReturnPct: 32.0,
      cagrPct: 9.7,
      maxDrawdownPct: 9.4,
      sharpe: 1.35,
      calmar: 1.03,
      latestWeightsPct: { TLT: 40, SPY: 30, GOLD: 15, IBIT: 15 },
      barsUsed: 750,
      dateStart: '2021-01-01',
      dateEnd: '2024-01-01',
      spyReturnPct: 28.0,
      spyMaxDdPct: 24.0,
      curve: [100_000, 115_000, 132_000],
    },
    'กระจายความเสี่ยงรับมือทั้งเงินเฟ้อและเงินฝืด'
  );
  assert.ok(pBrief.reasonsWhyTh[0].includes('เงินเฟ้อ'));
  assert.ok(pBrief.reasonsWhyTh.some((r) => r.includes('TLT (40%)')));

  const cBrief = buildCrashCausalBrief({
    scenarioId: 'gfc_2008',
    scenarioLabelTh: 'วิกฤตแฮมเบอร์เกอร์ 2008',
    symbol: 'SPY',
    barsUsed: 380,
    dateStart: '2008-01-01',
    dateEnd: '2009-06-30',
    initialCapitalThb: 100_000,
    benchmarkAssetRetPct: -45.0,
    benchmarkMaxDdPct: 52.0,
    summaryTh: 'สรุป',
    strategies: [
      {
        id: 'lump_sum',
        nameTh: 'ก้อนเดียววันแรก',
        shortLabelTh: 'Lump-Sum',
        categoryTh: 'ทุนก้อน',
        finalValueThb: 68_000,
        netReturnPct: -32.0,
        maxDrawdownPct: 51.0,
        barsUnderwaterMax: 300,
        recoveryBars: null,
        interestEarnedThb: 0,
        feeAndSlipThb: 200,
        painVerdictTh: 'หนักมาก',
        curve: [100_000, 68_000],
      },
      {
        id: 'dual_momentum',
        nameTh: 'Dual Momentum GEM',
        shortLabelTh: 'Dual Momentum',
        categoryTh: 'หนีภัย',
        finalValueThb: 109_000,
        netReturnPct: 9.0,
        maxDrawdownPct: 7.5,
        barsUnderwaterMax: 45,
        recoveryBars: 30,
        interestEarnedThb: 2500,
        feeAndSlipThb: 400,
        painVerdictTh: 'รอด',
        curve: [100_000, 109_000],
      },
    ],
  });
  assert.ok(cBrief.bestStrategyTh.includes('Dual Momentum'));
  assert.ok(cBrief.worstStrategyTh.includes('Lump-Sum'));
  assert.ok(cBrief.explanationTh.includes('วิกฤตแฮมเบอร์เกอร์ 2008'));
});
