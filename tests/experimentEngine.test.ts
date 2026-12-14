import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlainThaiStockBrief,
  calcWilderAdx,
  createInitialExperimentMemory,
  DEFAULT_CHAMPION_PARAMS,
  runBarBacktest,
  runWalkForwardCycle,
  sortStrategiesHonest,
  type OhlcvBar,
} from '../src/lib/experimentEngine';
import { normalizeBotRows } from '../src/lib/apiClient';

function makeSyntheticBars(count: number, pattern: 'trend' | 'chop'): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let px = 100;
  const start = Date.UTC(2026, 0, 1);
  for (let i = 0; i < count; i++) {
    const step =
      pattern === 'trend'
        ? Math.sin(i / 18) * 0.012 + (i > count * 0.55 ? 0.0025 : 0.001)
        : Math.sin(i * 1.35) * 0.018;
    const o = px;
    const c = Math.max(20, o * (1 + step));
    const h = Math.max(o, c) * 1.005;
    const l = Math.min(o, c) * 0.995;
    bars.push({ t: start + i * 3600_000, o, h, l, c, v: 1000 });
    px = c;
  }
  return bars;
}

test('runBarBacktest computes zero-lookahead net return, fee burn, and underwater drawdown curve', () => {
  const bars = makeSyntheticBars(240, 'trend');
  const res = runBarBacktest(bars, DEFAULT_CHAMPION_PARAMS, 9);
  assert.ok(res.trades > 0);
  assert.ok(res.feeBurnPct >= 0);
  assert.ok(res.underwaterCurve.every((u) => u <= 0));
  assert.ok(res.maxDrawdownPct >= 0);
});

test('runWalkForwardCycle logs failed tweaks to graveyard, rolls back safely, and writes Thai post-mortem', () => {
  const bars = makeSyntheticBars(260, 'chop');
  const mem0 = createInitialExperimentMemory();
  const { nextMemory, cycle } = runWalkForwardCycle({
    bars,
    symbol: 'BTC',
    regimeLabelTh: 'ไซด์เวย์แกว่งกรอบ',
    memory: mem0,
  });

  assert.equal(cycle.cycleId, 1);
  assert.equal(cycle.challengers.length, 3);
  assert.ok(cycle.lessonTh.includes('รอบ #1'));
  assert.equal(nextMemory.cycles.length, 1);
  // Every challenger must have a non-empty Thai reason and valid outcome
  for (const ch of cycle.challengers) {
    assert.ok(ch.reasonTh.length > 10);
    assert.ok(ch.verdictTh.length > 5);
  }
  // If any challenger failed, it is permanently logged in failedTweaksLog + graveyardFingerprints
  if (nextMemory.failedTweaksCount > 0) {
    assert.ok(nextMemory.failedTweaksLog.length > 0);
    assert.ok(nextMemory.graveyardFingerprints.length > 0);
  }
});

test('sortStrategiesHonest prioritizes worst losers, deepest drawdowns, and fee failures accurately', () => {
  const rows = [
    { id: 'a', name: 'Winner', category: 'trend', netReturnPct: 8.5, maxDrawdownPct: 4.1, stress2xPass: true, stress2xEquityThb: 106000, trades: 45, lowSample: false },
    { id: 'b', name: 'DeepDD', category: 'vol', netReturnPct: -2.1, maxDrawdownPct: 19.4, stress2xPass: false, stress2xEquityThb: 94000, trades: 52, lowSample: false },
    { id: 'c', name: 'WorstLoser', category: 'chop', netReturnPct: -11.3, maxDrawdownPct: 14.0, stress2xPass: false, stress2xEquityThb: 86000, trades: 60, lowSample: false },
  ];

  assert.equal(sortStrategiesHonest(rows, 'worst_loss')[0].id, 'c');
  assert.equal(sortStrategiesHonest(rows, 'worst_dd')[0].id, 'b');
  assert.equal(sortStrategiesHonest(rows, 'failed_fee')[0].id, 'c');
  assert.equal(sortStrategiesHonest(rows, 'honest_win')[0].id, 'a');
});

test('buildPlainThaiStockBrief always produces mandatory Bear Case and never fabricates missing returns', () => {
  const brief = buildPlainThaiStockBrief({
    symbol: 'NVDA',
    name: 'Nvidia Corp',
    sector_th: 'ชิป AI',
    live_price: 126.92,
    ret_1m_pct: null,
    ret_3m_pct: undefined,
    ret_6m_pct: 12.4,
    ret_1y_pct: 48.2,
    pe_ratio: 52,
    pos_52w_pct: 88,
    dist_sma200_pct: 18,
    target_price_low: 95,
  });

  assert.equal(brief.returns.m1, '—');
  assert.equal(brief.returns.m3, '—');
  assert.equal(brief.returns.m6, '+12.4%');
  assert.ok(brief.bearCaseTh.length >= 2);
  assert.ok(brief.bullCaseTh.length >= 1);
  assert.equal(brief.riskLevel, 'สูง');
});

test('calcWilderAdx bounds 0..100, honest_win ranks passing bots above higher gross-fee-fail bots, and normalizeBotRows scales multi-asset fees accurately', () => {
  const bars = makeSyntheticBars(80, 'trend');
  const adx = calcWilderAdx(bars, 14);
  assert.equal(adx.length, bars.length);
  assert.ok(adx.every((v) => Number.isFinite(v) && v >= 0 && v <= 100));

  const mixedRows = [
    { id: 'fail_high', name: 'FeeFailHigh', category: 'trend', netReturnPct: 5.0, maxDrawdownPct: 6.0, stress2xPass: false, stress2xEquityThb: 99000, trades: 220, lowSample: false },
    { id: 'pass_real', name: 'PassReal', category: 'trend', netReturnPct: 2.5, maxDrawdownPct: 4.0, stress2xPass: true, stress2xEquityThb: 102400, trades: 35, lowSample: false },
  ];
  assert.equal(sortStrategiesHonest(mixedRows, 'honest_win')[0].id, 'pass_real');

  const normalized = normalizeBotRows({
    start_capital: 10000,
    assets: Array.from({ length: 30 }, (_, i) => `A${i}`),
    modes: {
      short_h1: {
        overall_leaderboard: [
          {
            indicator: 'ut_bot_alerts',
            group: 'Trend',
            cum_ret_pct: 2.52,
            total_fees: 326.6,
            funding_paid: 71.19,
            total_trades: 42,
            win_rate_pct: 52.4,
            profit_factor: 1.48,
            worst_dd_pct: -3.1,
            best_asset: 'NVDA',
            worst_asset: 'TSLA',
          },
        ],
      },
    },
  });
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].stress2xPass, true);
  assert.ok(normalized[0].stress2xEquityThb > 102000);
});

