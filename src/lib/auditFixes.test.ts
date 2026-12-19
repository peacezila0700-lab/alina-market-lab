import test from 'node:test';
import assert from 'node:assert/strict';
import { runGeneticEvolution } from './evolutionEngine';
import {
  DEFAULT_COMMANDER_DIRECTIVE,
  buildNewsLifecycleReport,
  runAutonomousMlSynthesis,
} from './omegaEngine';
import { evaluateStockForensics } from './forensicsEngine';
import {
  PRO_STRATEGIES,
  extractTradeReturns,
  runHeadToHeadArena,
  type DatedBar,
} from './proLabEngine';
import { loadInstitutionalAlphaVault, toAlphaVaultSummary } from './alphaVaultLoader';
import type { OhlcvBar } from './experimentEngine';

function buildFlatSawtoothBars(count: number): OhlcvBar[] {
  const startTs = Date.UTC(2025, 0, 1);
  const bars: OhlcvBar[] = [];
  for (let i = 0; i < count; i++) {
    // Low-amplitude mean-reverting noise that fails fee-stressed OOS hurdles
    const base = 100 + Math.sin(i * 0.85) * 0.45;
    const o = base;
    const c = 100 + Math.sin((i + 1) * 0.85) * 0.45;
    const h = Math.max(o, c) + 0.15;
    const l = Math.min(o, c) - 0.15;
    bars.push({ t: startTs + i * 3600_000, o, h, l, c, v: 1000 });
  }
  return bars;
}

function buildTrendBars(count: number): DatedBar[] {
  const startMs = Date.UTC(2022, 0, 1);
  const bars: DatedBar[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.08) * 1.4;
    const drift = i % 40 < 28 ? 0.35 : -0.18;
    const o = price;
    price = Math.max(20, price * (1 + (drift + wave * 0.25) / 100));
    const c = price;
    const h = Math.max(o, c) * 1.008;
    const l = Math.min(o, c) * 0.992;
    const d = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    bars.push({ t: startMs + i * 86_400_000, o, h, l, c, v: 5000 + i * 10, date: d });
  }
  return bars;
}

test('evolutionEngine keeps hallOfFame strictly passed and surfaces nearMissCandidates when 0 survivors', () => {
  const bars = buildFlatSawtoothBars(360);
  const res = runGeneticEvolution({
    symbol: 'BTC',
    bars,
    generations: 2,
    populationSize: 10,
    feeMultiplier: 2,
    seed: 42,
  });

  for (const h of res.hallOfFame) {
    assert.equal(h.passed, true);
  }
  if (res.hallOfFame.length === 0) {
    assert.equal(res.banditWeights.length, 0);
    assert.ok((res.nearMissCandidates?.length ?? 0) > 0);
  }
});

test('omegaEngine forces botPct to 0% in DEFENSIVE mode when evoSurvivorsCount === 0', () => {
  const newsReport = buildNewsLifecycleReport({
    rawItems: [
      {
        title: 'Fed holds rates steady amid sticky services inflation',
        source: 'Reuters',
        tier: 1,
        publishedIso: new Date(Date.now() - 2 * 3600_000).toISOString(),
      },
    ],
  });
  const vault = loadInstitutionalAlphaVault(process.cwd());
  const cycle = runAutonomousMlSynthesis({
    cycleId: 1,
    trigger: 'BOOT',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, riskMode: 'DEFENSIVE' },
    regimeLabelTh: 'แกว่งตัวออกข้าง (Sideways)',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 52,
    evoBestOosPct: -2.1,
    evoSurvivorsCount: 0,
    alphaVault: toAlphaVaultSummary(vault),
    newsReport,
  });

  const botBucket = cycle.allocations.find((a) => a.bucketTh.includes('ML Satellite'));
  assert.ok(botBucket, 'Expected ML Satellite bucket in allocations');
  assert.equal(botBucket.targetPct, 0);
  assert.match(cycle.executiveVerdictTh, /0%|ระงับ/);
});

test('alphaVaultLoader keeps SPX DIX series free of SPX->SPY -90% cliff', () => {
  const vault = loadInstitutionalAlphaVault(process.cwd());
  const series = vault.dixGex.series;
  assert.ok(series.length > 5, 'Expected non-empty DIX/GEX series');
  assert.ok(vault.dixGex.spxPrice === null || vault.dixGex.spxPrice > 1000);

  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1].price;
    const curr = series[i].price;
    if (prev > 0 && curr > 0) {
      const pctMove = Math.abs((curr - prev) / prev);
      assert.ok(pctMove < 0.25, `Unexpected DIX SPX jump ${prev} -> ${curr} on ${series[i].date}`);
    }
  }
});

test('forensicsEngine marks ETFs/indices as isIndexOrEtf with 0 Altman Z and differentiates individual stocks', () => {
  const etf = evaluateStockForensics({
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF',
    sectorTh: 'ดัชนี / ETF สหรัฐฯ',
    livePrice: 580,
    peRatio: 24,
    ret1yPct: 18,
  });
  assert.equal(etf.isIndexOrEtf, true);
  assert.equal(etf.altmanZScore, 0);

  const solidStock = evaluateStockForensics({
    symbol: 'NVDA',
    name: 'NVIDIA',
    sectorTh: 'เซมิคอนดักเตอร์',
    peRatio: 45,
    pbRatio: 18,
    roePct: 65,
    profitMarginPct: 52,
    revenueGrowthPct: 78,
    debtToEquity: 0.25,
    ret1yPct: 80,
  });
  const weakStock = evaluateStockForensics({
    symbol: 'WEAK',
    name: 'Weak Co',
    sectorTh: 'ค้าปลีก',
    peRatio: 12,
    pbRatio: 0.7,
    roePct: 2,
    profitMarginPct: -3,
    revenueGrowthPct: -12,
    debtToEquity: 3.5,
    ret1yPct: -40,
  });
  assert.equal(solidStock.isIndexOrEtf, false);
  assert.equal(weakStock.isIndexOrEtf, false);
  assert.ok(solidStock.altmanZScore > weakStock.altmanZScore);
});

test('proLabEngine aligns Arena contender dates and applies slippage/funding friction', () => {
  const bars = buildTrendBars(400);
  const trades = extractTradeReturns(bars, PRO_STRATEGIES.champion, 10);
  assert.ok(Array.isArray(trades));

  const lowCost = runHeadToHeadArena({
    symbol: 'BTC',
    bars,
    years: 2,
    monthlyThb: 5000,
    friction: { commissionBps: 5, slippageBps: 5, fundingAnnualPct: 0, fxTaxDragPct: 0 },
  });
  const highCost = runHeadToHeadArena({
    symbol: 'BTC',
    bars,
    years: 2,
    monthlyThb: 5000,
    friction: { commissionBps: 5, slippageBps: 45, fundingAnnualPct: 18, fxTaxDragPct: 0 },
  });

  assert.equal(lowCost.dateStart, highCost.dateStart);
  assert.equal(lowCost.dateEnd, highCost.dateEnd);
  assert.ok(lowCost.contenders.length >= 4);

  const lowBot = lowCost.contenders.find((c) => c.id === 'champion_bot');
  const highBot = highCost.contenders.find((c) => c.id === 'champion_bot');
  assert.ok(lowBot && highBot);
  assert.ok(lowBot.netReturnPct >= highBot.netReturnPct);
});
