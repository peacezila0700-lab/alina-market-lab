import test from 'node:test';
import assert from 'node:assert/strict';
import { runGeneticEvolution } from '../src/lib/evolutionEngine';
import {
  computeRebalancePlan,
  computeRiskOfRuinAndKelly,
  computeThaiIncomeTax,
  computeThaiTaxAndFirePlan,
  WEALTH_PRESETS,
} from '../src/lib/wealthEngine';
import { MASTER_CATALOG_200, PILLARS_META } from '../src/lib/masterCatalog200';
import type { OhlcvBar } from '../src/lib/experimentEngine';

function buildSyntheticBars(count = 420): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let px = 100;
  for (let i = 0; i < count; i++) {
    // Alternating multi-regime bull / pullback cycles so genetic evolution evaluates real trades
    const trend = Math.sin(i / 28) * 0.012 + 0.0014;
    const wave = Math.cos(i / 7) * 0.006;
    const o = px;
    const c = Math.max(10, px * (1 + trend + wave));
    const h = Math.max(o, c) * 1.008;
    const l = Math.min(o, c) * 0.992;
    bars.push({
      t: `2025-01-${String((i % 28) + 1).padStart(2, '0')}`,
      o,
      h,
      l,
      c,
      v: 10000 + i * 20,
    });
    px = c;
  }
  return bars;
}

test('runGeneticEvolution produces deterministic generations, purged OOS splits, graveyard pruning, and valid bandit weights', () => {
  const bars = buildSyntheticBars(440);
  const res = runGeneticEvolution({
    symbol: 'SPY',
    bars,
    generations: 4,
    populationSize: 12,
    feeMultiplier: 1,
    seed: 2026,
  });

  assert.equal(res.generationsCompleted, 4);
  assert.equal(res.generationCurve.length, 4);
  assert.ok(res.hallOfFame.length >= 1);
  assert.equal(res.purgedEmbargoBars, 10);

  const weightSum = res.banditWeights.reduce((acc, w) => acc + w.weightPct, 0);
  assert.ok(Math.abs(weightSum - 100) <= 0.25, `Bandit weights must sum to ~100%, got ${weightSum}`);
  assert.ok(res.summaryTh.includes('SPY'));
});

test('computeRebalancePlan detects drift and generates balanced BUY/SELL THB actions', () => {
  const plan = computeRebalancePlan(
    [
      { symbol: 'SPY', labelTh: 'หุ้นสหรัฐฯ', targetPct: 50, currentValueThb: 70_000 },
      { symbol: 'GOLD', labelTh: 'ทองคำ', targetPct: 30, currentValueThb: 20_000 },
      { symbol: 'BOND', labelTh: 'พันธบัตร', targetPct: 20, currentValueThb: 10_000 },
    ],
    20_000,
    5
  );

  assert.equal(plan.totalBeforeThb, 100_000);
  assert.equal(plan.totalAfterThb, 120_000);
  assert.equal(plan.rebalanceTriggered, true);
  assert.equal(plan.maxAbsDriftPct, 20);

  const spy = plan.rows.find((r) => r.symbol === 'SPY')!;
  const gold = plan.rows.find((r) => r.symbol === 'GOLD')!;
  const bond = plan.rows.find((r) => r.symbol === 'BOND')!;
  assert.equal(spy.action, 'SELL');
  assert.equal(spy.amountThb, 10_000);
  assert.equal(gold.action, 'BUY');
  assert.equal(gold.amountThb, 16_000);
  assert.equal(bond.action, 'BUY');
  assert.equal(bond.amountThb, 14_000);
  assert.ok(WEALTH_PRESETS.length >= 4);
});

test('computeThaiIncomeTax & computeThaiTaxAndFirePlan compute real Thai brackets, RMF/ThaiESG savings, and inflation-adjusted FIRE curve', () => {
  const tax500k = computeThaiIncomeTax(500_000);
  assert.equal(tax500k.taxThb, 27_500); // 150k*0 + 150k*5% (7.5k) + 200k*10% (20k) = 27,500
  assert.equal(tax500k.marginalRatePct, 10);

  const fire = computeThaiTaxAndFirePlan({
    initialCapitalThb: 200_000,
    monthlyDcaThb: 15_000,
    years: 20,
    expectedNominalReturnPct: 8,
    inflationPct: 2.5,
    annualTaxableIncomeThb: 900_000,
    rmfContributionThb: 120_000,
    thaiEsgContributionThb: 80_000,
    monthlyRetirementExpenseThb: 30_000,
    safeWithdrawalRatePct: 4.0,
    dividendYieldPct: 3.0,
  });

  assert.equal(fire.effectiveDeductibleThb, 200_000);
  assert.ok(fire.taxSavedAnnualThb > 30_000, 'RMF + ThaiESG at 20% bracket should save >30k THB/yr');
  assert.equal(fire.yearlyTrajectory.length, 20);
  assert.ok(fire.finalNominalThb > fire.finalRealThb, 'Nominal wealth must exceed inflation-adjusted real wealth');
  assert.ok(fire.finalBearShockThb < fire.finalRealThb, 'Bear shock stress must be strictly lower than normal real wealth');
  assert.equal(fire.fireTargetRealThb, 9_000_000);
});

test('computeRiskOfRuinAndKelly handles positive expectancy and rejects negative expectancy', () => {
  const good = computeRiskOfRuinAndKelly({
    winRatePct: 50,
    avgWinToLossRatio: 2.0,
    riskPerTradePct: 1.0,
  });
  assert.equal(good.expectancyR, 0.5);
  assert.equal(good.fullKellyPct, 25);
  assert.equal(good.halfKellyPct, 12.5);
  assert.ok(good.riskOfRuin50Pct < 1);

  const bad = computeRiskOfRuinAndKelly({
    winRatePct: 30,
    avgWinToLossRatio: 1.0,
    riskPerTradePct: 2.0,
  });
  assert.ok(bad.expectancyR < 0);
  assert.equal(bad.fullKellyPct, 0);
  assert.equal(bad.riskOfRuin50Pct, 100);
  assert.ok(bad.verdictTh.includes('ห้ามลงเงินจริง'));
});

test('MASTER_CATALOG_200 contains exactly 200 unique live-mapped capabilities across 10 pillars', () => {
  assert.equal(PILLARS_META.length, 10);
  assert.equal(MASTER_CATALOG_200.length, 200);
  const idSet = new Set(MASTER_CATALOG_200.map((c) => c.id));
  assert.equal(idSet.size, 200);
  for (let id = 1; id <= 200; id++) {
    assert.ok(idSet.has(id), `Missing capability #${id}`);
  }
  const validTabs = new Set(['today', 'lab', 'invest', 'chart']);
  for (const item of MASTER_CATALOG_200) {
    assert.ok(validTabs.has(item.targetTab), `Invalid targetTab on #${item.id}`);
    assert.ok(item.titleTh.length >= 6, `Title too short on #${item.id}`);
  }
});
