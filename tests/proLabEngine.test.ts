import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePersonalTradingBiases,
  computeCorrelationMatrix,
  computeTurtleAtrPosition,
  evaluateSixGuruLenses,
  runHeadToHeadArena,
  runMonteCarloAndPermutation,
  runMultiRegimeStressTest,
  type DatedBar,
} from '../src/lib/proLabEngine.ts';

function makeDatedSeries(days: number, startYear: number, drift: number, vol: number): DatedBar[] {
  const out: DatedBar[] = [];
  let px = 100;
  let d = new Date(Date.UTC(startYear, 0, 2));
  for (let i = 0; i < days; i++) {
    const wave = Math.sin(i / 9) * vol + Math.cos(i / 23) * (vol * 0.6);
    const o = px;
    const c = Math.max(5, px * (1 + drift + wave));
    const h = Math.max(o, c) * (1 + vol * 0.4);
    const l = Math.min(o, c) * (1 - vol * 0.4);
    const iso = d.toISOString().slice(0, 10);
    out.push({ t: d.getTime(), date: iso, o, h, l, c, v: 10000 });
    px = c;
    d = new Date(d.getTime() + 86400 * 1000);
  }
  return out;
}

test('runMultiRegimeStressTest evaluates multi-year bars, crisis windows, friction drag, and Monte Carlo', () => {
  const bars = makeDatedSeries(1600, 2020, 0.0003, 0.014);
  const report = runMultiRegimeStressTest({
    symbol: 'SPY',
    bars,
    strategyId: 'champion',
    friction: { commissionBps: 5, slippageBps: 15, fundingAnnualPct: 4, fxTaxDragPct: 0.5 },
  });
  assert.equal(report.symbol, 'SPY');
  assert.ok(report.regimes.length >= 2, 'should include 2020 COVID and 2022 Bear regimes');
  assert.equal(report.monteCarlo.iterations, 1000);
  assert.ok(report.monteCarlo.permutationPValue >= 0 && report.monteCarlo.permutationPValue <= 1);
  assert.ok(report.fullPeriod.frictionDragPct >= 0);
});

test('runMonteCarloAndPermutation detects losing strategies and computes 95th percentile worst drawdown', () => {
  const losingTrades = [-2.5, -1.8, 0.9, -3.1, -0.7, 1.1, -2.2, -1.5, 0.5, -2.9, -1.4, -0.8];
  const mc = runMonteCarloAndPermutation(losingTrades, 12.0, 500, 99);
  assert.ok(mc.probOfLossPct > 85, `expected high loss prob, got ${mc.probOfLossPct}`);
  assert.ok(mc.mc95WorstDdPct > 10);
  assert.ok(mc.skillVerdictTh.includes('ติดลบ') || mc.skillVerdictTh.includes('ห้าม'));
});

test('computeCorrelationMatrix flags high correlation traps and low correlation hedges', () => {
  const spy = makeDatedSeries(120, 2025, 0.0005, 0.01);
  const qqq = spy.map((b) => ({ ...b, c: b.c * 1.15, o: b.o * 1.15 })); // ~1.0 correlation
  const inverse = spy.map((b, i) => ({
    ...b,
    c: Math.max(10, 200 - b.c + (i % 2) * 0.2),
    o: Math.max(10, 200 - b.o),
  }));
  const res = computeCorrelationMatrix({ SPY: spy, QQQ: qqq, TLT: inverse }, 100);
  assert.equal(res.symbols.length, 3);
  assert.ok(res.traps.some((t) => t.pair.includes('SPY') && t.pair.includes('QQQ')));
  assert.ok(res.hedges.some((h) => h.pair.includes('TLT')));
});

test('runHeadToHeadArena compares Lump-Sum, Monthly DCA, Champion Bot, and Turtle Bot', () => {
  const bars = makeDatedSeries(600, 2023, 0.0004, 0.012);
  const arena = runHeadToHeadArena({ symbol: 'SPY', bars, years: 2, monthlyThb: 5000 });
  assert.equal(arena.contenders.length, 4);
  assert.ok(arena.contenders.every((c) => c.curve.length >= 2));
  assert.ok(arena.honestLessonTh.length > 20);
});

test('evaluateSixGuruLenses and computeTurtleAtrPosition produce valid structured insights', () => {
  const { lenses, minerviniBoard } = evaluateSixGuruLenses({
    bootstrap: { regime: { code: 'TREND_BEAR', label_th: 'ขาลง', adx: 28, hurst: 0.62 }, fear_greed: { value: 12 }, macro_state: { vix: 25 } },
    institutional: { cpcv_pbo: { pbo_pct: 75 } },
    stocks: [
      { symbol: 'NVDA', name: 'Nvidia', live_price: 130, low_52w: 125, dist_sma200_pct: -20, pos_52w_pct: 10, rev_growth_yoy_pct: 80, profit_margin_pct: 50, peg_ratio: 1.2, pe_ratio: 45, debt_to_equity: 0.2 },
      { symbol: 'MSFT', name: 'Microsoft', live_price: 450, low_52w: 320, dist_sma200_pct: 12, pos_52w_pct: 88, ret_6m_pct: 18, rev_growth_yoy_pct: 16, profit_margin_pct: 36, peg_ratio: 1.8, pe_ratio: 30, debt_to_equity: 0.4 },
    ],
  });
  assert.equal(lenses.length, 6);
  assert.ok(lenses.every((l) => l.prosTh.length > 10 && l.consTh.length > 10));
  assert.equal(minerviniBoard[0].symbol, 'MSFT');
  assert.equal(minerviniBoard[0].isStage2, true);

  const pos = computeTurtleAtrPosition({
    accountCapital: 100000,
    riskPerTradePct: 1,
    entryPrice: 100,
    atrValue: 2.5,
  });
  assert.equal(pos.riskBudget, 1000);
  assert.equal(pos.stopLossPrice, 95);
  assert.equal(pos.units, 200);
});

test('analyzePersonalTradingBiases flags FOMO and Risk-Gate breaches accurately', () => {
  const report = analyzePersonalTradingBiases({
    decisions: [
      { id: '1', ts: '2026-12-10', symbol: 'BTC', action: 'BUY', thesisTh: 'breakout', preMortemTh: 'fakeout', killCriteriaTh: '-3%', confidence: 8, emotionalState: 'FOMO', status: 'BROKE_PLAN' },
      { id: '2', ts: '2026-12-11', symbol: 'NVDA', action: 'BUY', thesisTh: 'ai', preMortemTh: 'slowdown', killCriteriaTh: '-5%', confidence: 7, emotionalState: 'CALM', status: 'LUCKY_WIN' },
    ],
    paperAuditTrail: [
      { eventType: 'ORDER_BLOCKED', riskPassed: false, summary: 'Oversized', ts: '2026-12-11' },
    ],
  });
  assert.equal(report.fomoRatePct, 50);
  assert.ok(report.disciplineScorePct < 70);
  assert.ok(report.findingsTh.some((f) => f.includes('FOMO')));
  assert.ok(report.findingsTh.some((f) => f.includes('Lucky Win')));
});
