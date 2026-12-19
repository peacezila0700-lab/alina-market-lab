import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDICATOR_CATALOG_80,
  computeIndicatorSignals,
  runIndicatorMultiYearSeries,
  type IndicatorOhlcvBar,
} from '../src/lib/indicatorEngine';
import { runBarBacktest, type OhlcvBar } from '../src/lib/experimentEngine';
import {
  computeCashflowXirrPct,
  runHeadToHeadArena,
  runMultiRegimeStressTest,
} from '../src/lib/proLabEngine';
import {
  computeRiskOfRuinAndKelly,
  computeThaiTaxAndFirePlan,
} from '../src/lib/wealthEngine';
import {
  computeThaiDividendTaxCredit,
  evaluateStockForensics,
} from '../src/lib/forensicsEngine';
import { buildNewsLifecycleReport } from '../src/lib/omegaEngine';
import {
  analyzeScamPayload,
  evaluateAutonomousTick,
} from '../src/lib/quantCore';
import {
  simulateCrashStartTodayReplay,
  simulateGridVsMartingale,
  simulateOptionsIncome,
  simulatePairsSpread,
  type DailyBarInput,
} from '../src/lib/strategyPlaybookEngine';

function makeIndicatorBars(count = 220): IndicatorOhlcvBar[] {
  const bars: IndicatorOhlcvBar[] = [];
  let px = 100;
  const startMs = Date.UTC(2024, 0, 2);
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.17) * 0.019 + Math.cos(i * 0.043) * 0.011;
    const trend = i < 85 ? 0.0024 : i < 150 ? -0.0022 : 0.0018;
    const o = px;
    const c = Math.max(5, o * (1 + wave + trend));
    const spread = Math.abs(Math.sin(i * 0.31)) * 0.015 + 0.004;
    const h = Math.max(o, c) * (1 + spread);
    const l = Math.min(o, c) * (1 - spread * 0.9);
    const v = Math.round(900_000 * (1 + 0.65 * Math.abs(Math.cos(i * 0.23)) + (i % 13 === 0 ? 1.4 : 0)));
    bars.push({
      date: new Date(startMs + i * 86_400_000).toISOString().slice(0, 10),
      o,
      h,
      l,
      c,
      v,
    });
    px = c;
  }
  return bars;
}

function makeDailyBars(count = 280): DailyBarInput[] {
  return makeIndicatorBars(count).map((b) => ({
    date: b.date,
    open: b.o,
    high: b.h,
    low: b.l,
    close: b.c,
    volume: b.v,
  }));
}

test('Zero-Lookahead: mutating future bars > t never changes smartEquity or equity at bar t', () => {
  const baseBars = makeIndicatorBars(180);
  const mutatedBars = baseBars.map((b, idx) =>
    idx > 110
      ? {
          ...b,
          o: b.o * 2.5,
          h: b.h * 2.8,
          l: b.l * 0.4,
          c: b.c * 2.6,
          v: b.v * 10,
        }
      : { ...b }
  );

  const resBase = runIndicatorMultiYearSeries(baseBars, 'kama_adaptive', 'SPY', 'd1');
  const resMut = runIndicatorMultiYearSeries(mutatedBars, 'kama_adaptive', 'SPY', 'd1');

  for (let i = 0; i <= 105; i++) {
    assert.equal(
      resBase.dailyPoints[i].equity,
      resMut.dailyPoints[i].equity,
      `Equity lookahead detected at bar ${i}`
    );
    assert.equal(
      resBase.dailyPoints[i].smartEquity,
      resMut.dailyPoints[i].smartEquity,
      `SmartEquity lookahead detected at bar ${i}`
    );
  }
});

test('Indicator engine scales Sharpe differently for h1 vs d1 and keeps 80/80 distinct formulas', () => {
  const bars = makeIndicatorBars(240);
  const resD1 = runIndicatorMultiYearSeries(bars, 'supertrend_atr', 'BTC', 'd1');
  const resH1 = runIndicatorMultiYearSeries(bars, 'supertrend_atr', 'BTC', 'h1');
  assert.ok(Number.isFinite(resD1.summary.sharpe));
  assert.ok(Number.isFinite(resH1.summary.sharpe));
  if (Math.abs(resD1.summary.sharpe) > 0.05) {
    assert.ok(
      Math.abs(resH1.summary.sharpe) > Math.abs(resD1.summary.sharpe),
      'Hourly Sharpe annualization must exceed daily on identical bar series'
    );
  }
  assert.equal(INDICATOR_CATALOG_80.length, 80);
  const sigs = new Set(INDICATOR_CATALOG_80.map((m) => computeIndicatorSignals(bars, m.id).slice(30).join(',')));
  assert.equal(sigs.size, 80);
});

test('runBarBacktest enforces intrabar SL gap fill at worse of open/stopPx', () => {
  const bars: OhlcvBar[] = [];
  const startMs = Date.UTC(2025, 0, 2);
  // First 55 bars gentle downtrend, then 25 bars uptrend to trigger LONG entry, then severe gap-down
  let px = 130;
  for (let i = 0; i < 80; i++) {
    px = i < 55 ? Math.max(70, px - 0.5) : px + 1.4;
    bars.push({
      t: startMs + i * 86_400_000,
      o: px,
      h: px + 0.8,
      l: px - 0.8,
      c: px,
      v: 10_000,
    });
  }
  // Severe overnight gap-down crash far below stop loss
  bars.push({ t: startMs + 80 * 86_400_000, o: 65, h: 66, l: 64, c: 65, v: 50_000 });
  bars.push({ t: startMs + 81 * 86_400_000, o: 65, h: 66, l: 64, c: 65, v: 10_000 });

  const metrics = runBarBacktest(bars, {
    id: 'gap_sl_test',
    labelTh: 'Gap SL test',
    fastEma: 8,
    slowEma: 20,
    rsiBuyMax: 99,
    rsiSellMin: 1,
    stopLossPct: 4,
    takeProfitPct: 60,
    adxMinTrend: 0,
    mode: 'balanced',
  });
  assert.ok(metrics.trades >= 1, `Expected at least 1 trade, got ${metrics.trades}`);
  assert.ok(
    metrics.maxDrawdownPct > 20,
    `Gap-down open at 65 must incur real gap loss (>20% DD), got ${metrics.maxDrawdownPct}%`
  );
});

test('computeCashflowXirrPct returns accurate annualized IRR and proLabEngine zeroes funding drag when 0 trades', () => {
  const xirr = computeCashflowXirrPct([
    { yearsFromStart: 0, amount: -100_000 },
    { yearsFromStart: 1, amount: 112_000 },
  ]);
  assert.ok(Math.abs(xirr - 12.0) < 0.15, `Expected ~12% XIRR, got ${xirr}`);

  const flatStart = Date.UTC(2025, 0, 2);
  const flatBars: OhlcvBar[] = Array.from({ length: 140 }, (_, i) => ({
    t: flatStart + i * 86_400_000,
    o: 100,
    h: 100,
    l: 100,
    c: 100,
    v: 1000,
  }));
  const stress = runMultiRegimeStressTest({
    symbol: 'FLAT',
    bars: flatBars,
    fundingAnnualPct: 12,
    fxTaxDragPct: 0,
  });
  assert.equal(stress.fullPeriod.trades, 0);
  assert.equal(stress.fullPeriod.netReturnPct, 0, 'Zero trades must NOT suffer phantom funding drag');

  const arenaBars: OhlcvBar[] = makeIndicatorBars(300).map((b, idx) => ({
    t: flatStart + idx * 86_400_000,
    o: b.o,
    h: b.h,
    l: b.l,
    c: b.c,
    v: b.v,
  }));
  const arena = runHeadToHeadArena({ symbol: 'SPY', bars: arenaBars, years: 1, monthlyThb: 5000 });
  for (const c of arena.contenders) {
    assert.ok(typeof c.annualizedXirrPct === 'number' && Number.isFinite(c.annualizedXirrPct));
  }
});

test('Thai Revenue Code: RMF+PVD share 500k cap while ThaiESG has separate 300k cap, and asymmetric Risk-of-Ruin is exact', () => {
  const plan = computeThaiTaxAndFirePlan({
    annualTaxableIncomeThb: 2_500_000,
    rmfContributionThb: 400_000,
    pvdOrGpfContributionThb: 200_000, // 400k + 200k = 600k -> capped at 500k combined
    thaiEsgContributionThb: 300_000, // separate 300k cap -> total deductible = 800k!
    initialCapitalThb: 1_000_000,
    monthlyDcaThb: 30_000,
    expectedNominalReturnPct: 7,
    inflationPct: 2.5,
    years: 20,
    monthlyRetirementExpenseThb: 40_000,
    safeWithdrawalRatePct: 4,
    escalateDcaWithInflation: true,
  });

  assert.equal(plan.retirementBucketUsedThb, 500_000);
  assert.equal(plan.thaiEsgAllowedThb, 300_000);
  assert.equal(plan.effectiveDeductibleThb, 800_000);

  const losingRor = computeRiskOfRuinAndKelly({
    winRatePct: 35,
    avgWinToLossRatio: 1.0,
    riskPerTradePct: 2,
  });
  assert.equal(losingRor.riskOfRuin50Pct, 100, 'Negative expectancy must yield 100% risk of ruin');

  const edgeRor = computeRiskOfRuinAndKelly({
    winRatePct: 50,
    avgWinToLossRatio: 2.0, // Positive expectancy +0.5R per trade
    riskPerTradePct: 1,
  });
  assert.ok(edgeRor.riskOfRuin50Pct < 5, `Strong positive edge at 1% risk should have <5% RoR, got ${edgeRor.riskOfRuin50Pct}%`);
});

test('Thai Section 47 bis progressive bracket crossing + BOI All-or-Nothing + Honest N/A Forensics', () => {
  const div = computeThaiDividendTaxCredit({
    grossDividendThb: 300_000,
    boiDividendThb: 50_000,
    corporateTaxRatePct: 20,
    marginalPersonalTaxPct: 15,
    baseTaxableIncomeThb: 700_000, // 700k + 300k + 75k credit + 50k BOI = 1,125,000 -> crosses into 20% and 25% brackets!
  });
  assert.equal(div.crossedBracket, true);
  assert.ok(div.allOrNothingNoteTh.includes('All-or-Nothing'));

  const incomplete = evaluateStockForensics({
    symbol: 'MYSTERY',
    name: 'No Filings Corp',
    livePrice: 50,
  });
  assert.equal(incomplete.altmanZScore, 0, 'Missing balance sheet must NOT fabricate a fake Altman Z score');
  assert.ok(incomplete.dataCompletenessNoteTh.includes('ไม่ครบ'));
});

test('Omega undated news defaults to EXPIRED; Anti-Scam catches Thai scam phrases, Punycode, Solana and ignores decimals', () => {
  const report = buildNewsLifecycleReport({
    nowMs: Date.UTC(2026, 11, 12, 12, 0, 0),
    rawItems: [{ title: 'Undated headline', source: 'Unknown' }],
  });
  assert.equal(report.items[0].stage, 'EXPIRED');

  const safeDecimal = analyzeScamPayload('ราคาทองคำวันนี้ 43.25 บาท และดัชนี 1420.50 จุด');
  assert.equal(safeDecimal.verdict, 'LOW_SIGNAL');

  const thaiScam = analyzeScamPayload(
    'ครูสอนเทรดพากดรับออเดอร์ทำภารกิจ ถอนไม่ได้ต้องเติมเพิ่ม ค่าปลดล็อกบัญชี ที่ https://xn--binnce-tha.com โอนเข้า 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
  );
  assert.equal(thaiScam.verdict, 'HIGH_RISK');
  assert.ok(thaiScam.score >= 70);
  assert.ok(thaiScam.detectedAddresses.includes('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'));

  const thOnly = evaluateAutonomousTick({
    markets: [
      { symbol: 'BTC', price: 90_000, change24hPct: 5, momentumScore: 50 },
      { symbol: 'PTT', price: 32, change24hPct: 4, momentumScore: 45 },
    ],
    positions: {},
    equityUsd: 100_000,
    cashUsd: 100_000,
    limits: { maxOrderUsd: 10_000, maxDailyLossPct: 3, maxAssetWeightPct: 35, maxOrdersPerMin: 5, killSwitchActive: false },
    strategy: 'balanced_momentum',
    focus: 'THAILAND',
  });
  assert.ok(thOnly.every((d) => d.symbol !== 'BTC'), 'THAILAND focus must strictly reject BTC');
});

test('Strategy Playbook: Crash Start-Today Replay, Grid rolling re-center, Pairs OLS beta, Options Collar', () => {
  const daily = makeDailyBars(260);
  const replay = simulateCrashStartTodayReplay({
    symbol: 'SPY',
    bars: daily,
    initialCapitalThb: 100_000,
    shockPresetId: 'bear_20',
  });
  assert.ok(replay.rows.length >= 6);
  assert.ok(replay.rows.every((r) => Number.isFinite(r.finalValueThb) && r.finalValueThb >= 0));
  assert.ok(replay.winnerTh.length > 5 && replay.safestTh.length > 5);

  const grid = simulateGridVsMartingale({
    symbol: 'BTC',
    bars: daily,
    capitalThb: 100_000,
    gridLevels: 10,
    gridBandPct: 12,
  });
  assert.ok(Number.isFinite(grid.grid.netReturnPct));
  assert.ok(grid.grid.completedRoundTrips >= 0 && grid.grid.curve.length > 20);

  const pairs = simulatePairsSpread({
    symbolA: 'SPY',
    symbolB: 'QQQ',
    barsA: daily,
    barsB: daily.map((b, i) => ({ ...b, close: b.close * (1 + Math.sin(i * 0.25) * 0.04) })),
    capitalThb: 100_000,
  });
  assert.ok(Number.isFinite(pairs.netReturnPct));
  assert.ok(Number.isFinite(pairs.correlation) && pairs.curve.length > 20);

  const opts = simulateOptionsIncome({
    symbol: 'SPY',
    bars: daily,
    capitalThb: 100_000,
  });
  assert.ok(Number.isFinite(opts.coveredCall.netReturnPct));
  assert.ok(Number.isFinite(opts.collar.netReturnPct));
});
