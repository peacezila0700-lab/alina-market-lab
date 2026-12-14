import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlainThaiStockBrief, type OhlcvBar } from '../src/lib/experimentEngine';
import { computeRebalancePlan } from '../src/lib/wealthEngine';
import { runHeadToHeadArena } from '../src/lib/proLabEngine';
import { backtestGenomeOnBars, type StrategyGenome } from '../src/lib/evolutionEngine';
import { evaluateAutonomousTick } from '../src/lib/quantCore';
import { buildNewsLifecycleReport, DEFAULT_COMMANDER_DIRECTIVE, runAutonomousMlSynthesis } from '../src/lib/omegaEngine';
import { loadInstitutionalAlphaVault } from '../src/lib/alphaVaultLoader';

test('buildPlainThaiStockBrief normalizes decimal D/E ratio (e.g. 1.35 -> 135%) for bear risk threshold', () => {
  const highLeverage = buildPlainThaiStockBrief({
    symbol: 'LEVG',
    name: 'Leveraged Corp',
    live_price: 100,
    ret_1y_pct: 10,
    debt_to_equity: 1.35,
    profit_margin_pct: 12,
    pe_ratio: 18,
  });
  assert.ok(
    highLeverage.bearCaseTh.some((line) => line.includes('หนี้สินต่อทุนค่อนข้างสูง')),
    '1.35 D/E must trigger high-debt bear warning'
  );

  const safeLeverage = buildPlainThaiStockBrief({
    symbol: 'SAFE',
    name: 'Cash Rich Corp',
    live_price: 100,
    ret_1y_pct: 10,
    debt_to_equity: 0.45,
    profit_margin_pct: 25,
    pe_ratio: 18,
  });
  assert.ok(!safeLeverage.bearCaseTh.some((line) => line.includes('หนี้สินต่อทุนค่อนข้างสูง')));
  assert.equal(safeLeverage.riskLevel, 'ต่ำ');
});

test('computeRebalancePlan deploys fresh cash strictly into BUY targets when drift is under threshold (zero forced SELL)', () => {
  const plan = computeRebalancePlan(
    [
      { symbol: 'SPY', labelTh: 'S&P 500', targetPct: 50, currentValueThb: 51_000 }, // 51% -> +1% drift (<5%)
      { symbol: 'GOLD', labelTh: 'ทองคำ', targetPct: 30, currentValueThb: 29_500 }, // 29.5% -> -0.5%
      { symbol: 'BOND', labelTh: 'พันธบัตร', targetPct: 20, currentValueThb: 19_500 }, // 19.5% -> -0.5%
    ],
    20_000,
    5
  );

  const sells = plan.rows.filter((r) => r.action === 'SELL');
  assert.equal(sells.length, 0, 'Fresh deposit within drift threshold must NEVER force a SELL');
  assert.ok(plan.summaryTh.includes('ไม่ต้องขายสินทรัพย์เดิม'));
  const totalBuy = plan.rows.filter((r) => r.action === 'BUY').reduce((s, r) => s + r.amountThb, 0);
  assert.equal(totalBuy, 20_000);
  const postSum = plan.rows.reduce((s, r) => s + r.postValueThb, 0);
  assert.equal(postSum, 120_000);
});

test('runHeadToHeadArena aligns DCA totalCapital exactly with number of monthly deposits', () => {
  const bars: OhlcvBar[] = [];
  for (let i = 0; i < 320; i++) {
    const px = 100 + i * 0.1;
    bars.push({
      t: `2025-01-${String((i % 28) + 1).padStart(2, '0')}`,
      o: px,
      h: px * 1.01,
      l: px * 0.99,
      c: px,
      v: 5000,
    });
  }
  const arena = runHeadToHeadArena({ symbol: 'SPY', bars, years: 1, monthlyThb: 5000 });
  const dca = arena.contenders.find((c) => c.id === 'dca')!;
  assert.ok(dca.investedThb % 5000 === 0);
  const expectedNetPct = ((dca.finalValueThb - dca.investedThb) / dca.investedThb) * 100;
  assert.ok(Math.abs(dca.netReturnPct - expectedNetPct) <= 0.15);
});

test('backtestGenomeOnBars executes gap-down Stop-Loss at open price instead of unrealistically favorable stopPx', () => {
  const bars: OhlcvBar[] = [];
  for (let i = 0; i < 65; i++) {
    bars.push({ t: `2025-01-${String((i % 28) + 1).padStart(2, '0')}`, o: 100, h: 100.5, l: 99.5, c: 100, v: 1000 });
  }
  // Bar 65: breakout signal -> enters at Bar 66 open (~105)
  bars.push({ t: '2025-03-01', o: 100, h: 106, l: 100, c: 105, v: 5000 });
  bars.push({ t: '2025-03-02', o: 105, h: 106, l: 104, c: 105, v: 5000 });
  // Bar 67: huge overnight gap-down open to 85 (well below SL)
  bars.push({ t: '2025-03-03', o: 85, h: 86, l: 84, c: 85, v: 9000 });
  bars.push({ t: '2025-03-04', o: 85, h: 86, l: 84, c: 85, v: 1000 });

  const genome: StrategyGenome = {
    id: 'gap-test',
    fingerprint: 'gap-test',
    labelTh: 'Gap Test',
    family: 'DONCHIAN_BREAKOUT',
    fastPeriod: 5,
    slowPeriod: 15,
    stopAtrMult: 1.5,
    takeProfitAtrMult: 6,
    maxHoldBars: 20,
    trendFilterPeriod: 0,
    sizing: 'FIXED',
    generationBorn: 0,
    origin: 'SEED',
  };

  const res = backtestGenomeOnBars(bars, genome, 8, 1);
  assert.ok(res.trades >= 1);
  assert.ok(res.netReturnPct < -10, `Gap-down open at 85 should produce severe >10% loss, got ${res.netReturnPct}%`);
});

test('evaluateAutonomousTick skips new entries when omegaBotAllocationPct <= 0 while preserving Stop-Loss exits', () => {
  const decisions = evaluateAutonomousTick({
    markets: [
      { symbol: 'BTC', price: 80000, change24hPct: -4.0, momentumScore: -25 },
      { symbol: 'ETH', price: 3200, change24hPct: 3.5, momentumScore: 45 },
    ],
    positions: {
      BTC: {
        symbol: 'BTC',
        qty: 0.1,
        avgPrice: 90000,
        stopLossPrice: 85000,
        takeProfitPrice: 105000,
        openedAt: new Date().toISOString(),
      },
    },
    equityUsd: 100_000,
    cashUsd: 91_000,
    limits: { maxOrderUsd: 10_000, maxDailyLossPct: 3, maxAssetWeightPct: 35, maxOrdersPerMin: 5, killSwitchActive: false },
    strategy: 'balanced_momentum',
    omegaBotAllocationPct: 0,
  });

  // Should ONLY exit BTC via SL, NOT enter ETH because omegaBotAllocationPct is 0%
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].symbol, 'BTC');
  assert.equal(decisions[0].action, 'SELL');
  assert.ok(decisions[0].reason.includes('Stop-Loss'));
});

test('Omega Engine omits stale MVRV bull bonus when btcDataFresh is false, and AlphaVault filters invalid future congress dates', () => {
  const newsReport = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-11T12:00:00Z'),
    rawItems: [{ title: 'Test macro event', source: 'Reuters', publishedIso: '2026-12-11T10:00:00Z' }],
  });

  const staleSynth = runAutonomousMlSynthesis({
    cycleId: 5,
    trigger: 'AUTO_DAEMON',
    directive: DEFAULT_COMMANDER_DIRECTIVE,
    regimeLabelTh: 'ไซด์เวย์',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 40,
    evoBestOosPct: 2,
    evoSurvivorsCount: 1,
    alphaVault: {
      smartMoneyScore: 50,
      dixPct: 43,
      gexUsdM: 400,
      gprIndex: 120,
      ofrFsi: -1.0,
      btcMvrv: 1.1,
      btcDataFresh: false,
      optionsSkewLabel: 'Neutral',
      congressBuyRatioPct: 50,
    },
    newsReport,
  });
  const freshSynth = runAutonomousMlSynthesis({
    cycleId: 6,
    trigger: 'AUTO_DAEMON',
    directive: DEFAULT_COMMANDER_DIRECTIVE,
    regimeLabelTh: 'ไซด์เวย์',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 40,
    evoBestOosPct: 2,
    evoSurvivorsCount: 1,
    alphaVault: {
      smartMoneyScore: 50,
      dixPct: 43,
      gexUsdM: 400,
      gprIndex: 120,
      ofrFsi: -1.0,
      btcMvrv: 1.1,
      btcDataFresh: true,
      optionsSkewLabel: 'Neutral',
      congressBuyRatioPct: 50,
    },
    newsReport,
  });

  const staleBull = staleSynth.agents.find((a) => a.agent === 'BULL_AGENT')!;
  const freshBull = freshSynth.agents.find((a) => a.agent === 'BULL_AGENT')!;
  assert.ok(staleBull.keySignals.some((s) => s.includes('STALE')), 'Stale BTC MVRV must be labeled STALE');
  assert.ok(staleBull.confidencePct < freshBull.confidencePct, 'Stale BTC MVRV must NOT award fresh confidence bonus');

  const vault = loadInstitutionalAlphaVault(process.cwd(), true, '');
  const nowPlus1Day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  if (vault.congress.latestDate && vault.congress.latestDate !== '—') {
    assert.ok(vault.congress.latestDate <= nowPlus1Day, `Congress latestDate ${vault.congress.latestDate} must not be far in the future`);
  }

  const baseAlphaVault = {
    smartMoneyScore: 50,
    dixPct: 43,
    gexUsdM: 400,
    gprIndex: 120,
    ofrFsi: -1.0,
    btcMvrv: 1.1,
    btcDataFresh: true,
    optionsSkewLabel: 'Neutral',
    congressBuyRatioPct: 50,
  };

  // Un-deadlock: when evoSurvivorsCount === 0 in BALANCED mode with confidence >= 40, sandbox cap 4-8% is granted;
  // DEFENSIVE mode and Kill-Switch must still stay 0%.
  const sandboxSynth = runAutonomousMlSynthesis({
    cycleId: 20,
    trigger: 'BOOT',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, riskMode: 'BALANCED', killSwitchActive: false },
    regimeLabelTh: 'ไซด์เวย์',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 45,
    evoBestOosPct: 0,
    evoSurvivorsCount: 0,
    alphaVault: baseAlphaVault,
    newsReport,
  });
  const sandboxBotPct = sandboxSynth.allocations.find((a) => a.bucketTh.includes('ML Satellite'))?.targetPct ?? 0;
  assert.ok(sandboxBotPct >= 4 && sandboxBotPct <= 8, `Expected 4-8% sandbox botPct, got ${sandboxBotPct}`);

  const defensiveZero = runAutonomousMlSynthesis({
    cycleId: 21,
    trigger: 'BOOT',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, riskMode: 'DEFENSIVE', killSwitchActive: false },
    regimeLabelTh: 'ไซด์เวย์',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 45,
    evoBestOosPct: 0,
    evoSurvivorsCount: 0,
    alphaVault: baseAlphaVault,
    newsReport,
  });
  const defBotPct = defensiveZero.allocations.find((a) => a.bucketTh.includes('ML Satellite'))?.targetPct ?? -1;
  assert.equal(defBotPct, 0);
});

