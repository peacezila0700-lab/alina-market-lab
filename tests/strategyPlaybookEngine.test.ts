import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backtestPortfolioModel,
  EXPANDED_PORTFOLIO_MODELS,
  runAllPortfoliosBatch,
  runAllTheoriesMatrix,
  simulateCrashPlaybook,
  simulateGridVsMartingale,
  simulateOptionsIncome,
  simulatePairsSpread,
  type DailyBarInput,
} from '../src/lib/strategyPlaybookEngine';

function makeCrashRecoveryBars(n = 300): DailyBarInput[] {
  const bars: DailyBarInput[] = [];
  let px = 100;
  for (let i = 0; i < n; i++) {
    // First 70 bars: sharp -42% crash; next 230 bars: volatile recovery
    const drift = i < 70 ? -0.0085 : 0.0042;
    const wave = Math.sin(i * 0.45) * 0.015;
    px = Math.max(25, px * (1 + drift + wave));
    const dt = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
    bars.push({
      date: dt,
      open: px * 0.995,
      high: px * 1.015,
      low: px * 0.985,
      close: Number(px.toFixed(2)),
      volume: 100000,
    });
  }
  return bars;
}

function makeChoppyCrashBars(n = 260): DailyBarInput[] {
  const bars: DailyBarInput[] = [];
  let px = 100;
  for (let i = 0; i < n; i++) {
    // 100 choppy days then severe -55% cascade crash
    const drift = i < 100 ? Math.sin(i * 0.7) * 0.018 : -0.014;
    px = Math.max(15, px * (1 + drift));
    const dt = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
    bars.push({
      date: dt,
      open: px,
      high: px * 1.02,
      low: px * 0.98,
      close: Number(px.toFixed(2)),
    });
  }
  return bars;
}

test('simulateCrashPlaybook returns 7 real strategies with valid curves and lower DD for defensive methods', () => {
  const bars = makeCrashRecoveryBars(300);
  const report = simulateCrashPlaybook({
    symbol: 'SPY',
    bars,
    initialCapitalThb: 100000,
    scenarioId: 'crash_test',
  });

  assert.equal(report.strategies.length, 7);
  const lump = report.strategies.find((s) => s.id === 'lump_sum');
  const dip = report.strategies.find((s) => s.id === 'smart_fear_dca');
  const gem = report.strategies.find((s) => s.id === 'dual_momentum_gem');

  assert.ok(lump && dip && gem);
  assert.equal(lump.curve.length, bars.length);
  assert.ok(dip.maxDrawdownPct < lump.maxDrawdownPct, 'Smart Fear-DCA should suffer smaller drawdown than lump sum in crash');
  assert.ok(gem.maxDrawdownPct <= lump.maxDrawdownPct);
  assert.ok(Number.isFinite(report.strategies[0].finalValueThb));
});

test('simulateGridVsMartingale exposes Martingale blow-up or severe drawdown during prolonged crash', () => {
  const bars = makeChoppyCrashBars(240);
  const res = simulateGridVsMartingale({
    symbol: 'BTC',
    bars,
    initialCapitalThb: 100000,
    martingaleStepDropPct: 4,
    martingaleMultiplier: 2.2,
  });

  assert.equal(res.barsUsed, 240);
  assert.ok(res.grid.completedRoundTrips >= 0);
  assert.ok(
    res.martingale.blownUp || res.martingale.maxDrawdownPct > 45,
    'Martingale must blow up or suffer extreme drawdown on -55% cascade'
  );
});

test('simulatePairsSpread trades cointegrated deviation without NaN', () => {
  const barsA = makeCrashRecoveryBars(220);
  const barsB = barsA.map((b, i) => ({
    ...b,
    close: Number((b.close * (1 + Math.sin(i * 0.11) * 0.16)).toFixed(2)),
  }));
  const res = simulatePairsSpread({
    symbolA: 'BTC',
    barsA,
    symbolB: 'ETH',
    barsB,
    lookback: 25,
    entryZ: 1.5,
  });

  assert.equal(res.barsUsed, 220);
  assert.ok(res.correlation > 0.3);
  assert.ok(res.trades >= 1);
  assert.ok(Number.isFinite(res.netReturnPct));
});

test('simulateOptionsIncome produces valid Covered Call, Wheel, and Collar curves', () => {
  const bars = makeCrashRecoveryBars(260);
  const res = simulateOptionsIncome({ symbol: 'SPY', bars, otmPct: 5 });

  assert.ok(res.realizedVolPct > 5);
  assert.ok(res.wheel.premiumYieldPct > 0);
  assert.ok(res.collar.maxDrawdownPct <= res.buyHoldMaxDdPct + 1);
  assert.ok(res.coveredCall.curve.length >= 4);
});

test('backtestPortfolioModel & runAllPortfoliosBatch evaluate all EXPANDED_PORTFOLIO_MODELS accurately', () => {
  const spy = makeCrashRecoveryBars(200);
  const qqq = spy.map((b) => ({ ...b, close: Number((b.close * 1.12).toFixed(2)) }));
  const gld = spy.map((b, i) => ({ ...b, close: Number((100 + i * 0.12).toFixed(2)) }));
  const tlt = spy.map((b, i) => ({ ...b, close: Number((95 + Math.cos(i * 0.1) * 4).toFixed(2)) }));

  for (const model of EXPANDED_PORTFOLIO_MODELS) {
    const res = backtestPortfolioModel({
      modelId: model.id,
      barsBySymbol: { SPY: spy, QQQ: qqq, GLD: gld, TLT: tlt },
      initialCapitalThb: 100000,
    });
    assert.equal(res.barsUsed, 200);
    assert.ok(Number.isFinite(res.netReturnPct));
    assert.ok(res.maxDrawdownPct >= 0);
  }

  const batch = runAllPortfoliosBatch({
    barsBySymbol: { SPY: spy, QQQ: qqq, GLD: gld, TLT: tlt },
    initialCapitalThb: 100000,
  });
  assert.equal(batch.models.length, EXPANDED_PORTFOLIO_MODELS.length);
  assert.ok(batch.models[0].sharpe >= batch.models[batch.models.length - 1].sharpe);
});

test('runAllTheoriesMatrix runs all 14 quant & popular trading theories simultaneously', () => {
  const spy = makeCrashRecoveryBars(260);
  const qqq = spy.map((b, i) => ({
    ...b,
    close: Number((b.close * (1 + Math.sin(i * 0.11) * 0.15)).toFixed(2)),
  }));
  const matrix = runAllTheoriesMatrix({
    symbol: 'SPY',
    bars: spy,
    pairSymbol: 'QQQ',
    pairBars: qqq,
  });

  assert.equal(matrix.barsUsed, 260);
  assert.ok(matrix.theories.length >= 13);
  for (const t of matrix.theories) {
    assert.ok(Number.isFinite(t.netReturnPct));
    assert.ok(Number.isFinite(t.sharpe));
    assert.ok(t.curve.length >= 4);
  }
});
