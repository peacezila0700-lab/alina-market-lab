import assert from 'node:assert/strict';
import test from 'node:test';
import { isStaticPagesHost, type CoreEnginesData, type PaperStatusResponse } from '../src/lib/apiClient.ts';
import type { OmegaMlState } from '../src/lib/omegaEngine.ts';
import {
  analyzeTradeJournalAttribution,
  buildAiTriageReport,
  decodeHtmlEntities,
  evaluateFourStageReadiness,
  type TradeJournalItem,
} from '../src/lib/readinessEngine.ts';

function makeCoreEngines(stage1Passed = true, regime = 'BULL_CALM'): CoreEnginesData {
  return {
    schema_version: '2.0',
    generated_utc: '2026-12-31T18:00:00Z',
    engine_a: {
      status: 'OK',
      backtest_1x: {
        total_ret_pct: 135.14,
        cagr_pct: 3.23,
        sharpe: 0.774,
        sortino: 0.94,
        calmar: 0.37,
        max_dd_pct: 8.73,
        win_rate_pct: 40.0,
        profit_factor: 1.53,
        n_trades: 1244,
        avg_hold_days: 8.4,
        total_fees_pct: 24.7,
        years_tested: 26.69,
        date_start: '2000-03-30',
        date_end: '2026-12-31',
      },
      backtest_2x: {
        total_ret_pct: 82.3,
        cagr_pct: 2.25,
        sharpe: 0.548,
        sortino: 0.66,
        calmar: 0.21,
        max_dd_pct: 10.89,
        win_rate_pct: 37.7,
        profit_factor: 1.41,
        n_trades: 1244,
        avg_hold_days: 8.4,
        total_fees_pct: 48.9,
        years_tested: 26.69,
        date_start: '2000-03-30',
        date_end: '2026-12-31',
      },
      walk_forward: { n_folds: 5, positive_fold_pct: 80, mean_oos_sharpe: 0.743, folds: [] },
      parameter_plateau: { grid_size: 9, positive_ratio_pct: 100, min_neighbor_sharpe: 0.72, max_neighbor_sharpe: 0.82, grid: [] },
      stage1_gates: {
        min_years_2: stage1Passed,
        min_trades_100: stage1Passed,
        cost_2x_positive: stage1Passed,
        wf_oos_positive: stage1Passed,
        plateau_stable: stage1Passed,
        stage1_passed: stage1Passed,
        passed_count: stage1Passed ? 5 : 0,
        total_gates: 5,
        verdict_th: stage1Passed ? 'PASS' : 'HOLD',
      },
      live_signals: { as_of_date: '2026-12-31', regime, assets: {} },
    },
  };
}

function makeJournal(count: number, pnlEach: number, slip = 4.0): TradeJournalItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `tr_${i}`,
    symbol: i % 2 === 0 ? 'BTC' : 'ETH',
    side: 'LONG',
    engine: 'ENGINE_A_TREND_VOL',
    holdHours: 12,
    qty: 0.1,
    expectedEntryPx: 50000,
    fillEntryPx: 50020,
    expectedExitPx: 51000,
    fillExitPx: 50980,
    slippageBps: slip,
    feeUsd: 4.0,
    maePct: -1.2,
    mfePct: 3.1,
    netPnlUsd: i % 3 === 0 ? -Math.abs(pnlEach) * 0.4 : pnlEach,
    netPnlPct: i % 3 === 0 ? -0.8 : 2.0,
    entryReason: 'Trend',
    regimeAtEntry: i % 2 === 0 ? 'BULL_CALM' : 'SIDEWAYS_CHOP',
    exitReason: i % 3 === 0 ? 'ATR_TRAILING_STOP' : 'TAKE_PROFIT',
  }));
}

function makePaper(journal: TradeJournalItem[], daysTracked = 35, externalVenueOk = false, killSwitch = false): PaperStatusResponse {
  return {
    zeroKeyMode: true,
    equityUsd: 100500,
    cashUsd: 100500,
    unrealizedPnlUsd: 0,
    dailyRealizedPnlUsd: 0,
    limits: {
      maxOrderUsd: 15000,
      maxDailyLossPct: 3,
      maxAssetWeightPct: 25,
      maxOrdersPerMin: 12,
      killSwitchActive: killSwitch,
    },
    autoPilot: {
      enabled: true,
      intervalSec: 3600,
      strategy: 'core_engine_a_trend_vol',
      ticksCompleted: 100,
      tradesExecuted: journal.length,
      wins: 20,
      losses: 10,
      lastTickUtc: '2026-12-31T18:00:00Z',
      lastTickNote: 'OK',
    },
    positions: [],
    ordersInLastMinute: 0,
    closedTradesJournal: journal as unknown as Array<Record<string, unknown>>,
    journalSummary: {
      totalClosed: journal.length,
      winRatePct: 66.7,
      profitFactor: 2.5,
      avgMaePct: -1.2,
      avgMfePct: 3.1,
      totalNetPnlUsd: 1000,
      totalFeesUsd: 120,
      stage2Progress: {
        closedTrades: journal.length,
        targetTrades: 30,
        daysTracked,
        targetDays: 30,
      },
    },
    venues: {
      local_paper: { configured: true },
      binance_testnet: { configured: externalVenueOk },
    },
    auditTrail: [],
  };
}

test('analyzeTradeJournalAttribution groups by regime/exitReason/symbol and detects drift', () => {
  const j = makeJournal(15, 100, 4.0);
  const rep = analyzeTradeJournalAttribution(j, makeCoreEngines().engine_a!.backtest_1x);
  assert.equal(rep.totalClosed, 15);
  assert.equal(rep.wins, 10);
  assert.equal(rep.losses, 5);
  assert.equal(rep.driftStatus, 'ALIGNED');
  assert.equal(rep.bySymbol.length, 2);
  assert.equal(rep.byRegime.length, 2);
  assert.equal(rep.byExitReason.length, 2);

  // High slippage triggers DRIFT_ALERT
  const highSlip = analyzeTradeJournalAttribution(makeJournal(15, 100, 12.0), makeCoreEngines().engine_a!.backtest_1x);
  assert.equal(highSlip.driftStatus, 'DRIFT_ALERT');
});

test('buildAiTriageReport enforces advisoryOnly=true and escalates risk level', () => {
  const omegaHigh = {
    newsReport: {
      overhangPressureScore: 78,
      breakingAndActiveItems: [{ title: 'Central bank emergency meeting' }],
      lingeringItems: [],
    },
  } as unknown as OmegaMlState;

  const triageHold = buildAiTriageReport(makeCoreEngines(true, 'HIGH_VOL_CRISIS'), omegaHigh, makePaper([]));
  assert.equal(triageHold.advisoryOnly, true);
  assert.equal(triageHold.canPlaceOrders, false);
  assert.equal(triageHold.riskLevel, 'EVENT_BLACKOUT_HOLD');
  assert.equal(triageHold.suggestedMaxExposurePct, 0);
  assert.equal(triageHold.topHeadlines[0], 'Central bank emergency meeting');

  const triageCaution = buildAiTriageReport(makeCoreEngines(true, 'HIGH_VOL_CRISIS'), null, makePaper([]));
  assert.equal(triageCaution.riskLevel, 'CAUTION_SIZE_HALF');
  assert.equal(triageCaution.suggestedMaxExposurePct, 50);
});

test('evaluateFourStageReadiness enforces hard lock on Stage 4 until Stages 1-3 ALL pass', () => {
  // Case 1: Stage 1 fails -> Stage 2/3/4 locked
  const r1 = evaluateFourStageReadiness(makeCoreEngines(false), makePaper([]), null);
  assert.equal(r1.currentStage, 1);
  assert.equal(r1.stage2.status, 'LOCKED');
  assert.equal(r1.stage4.status, 'LOCKED');

  // Case 2: Stage 1 pass, Stage 2 incomplete -> Stage 3/4 locked
  const r2 = evaluateFourStageReadiness(makeCoreEngines(true), makePaper(makeJournal(5, 100), 10, false), null);
  assert.equal(r2.currentStage, 2);
  assert.equal(r2.stage1.status, 'PASSED');
  assert.equal(r2.stage2.status, 'IN_PROGRESS');
  assert.equal(r2.stage4.status, 'LOCKED');

  // Case 3: Stage 1 & 2 pass, external venue not configured -> Stage 3 in progress, Stage 4 locked
  const r3 = evaluateFourStageReadiness(makeCoreEngines(true), makePaper(makeJournal(32, 100), 35, false), null);
  assert.equal(r3.currentStage, 3);
  assert.equal(r3.stage2.status, 'PASSED');
  assert.equal(r3.stage3.status, 'IN_PROGRESS');
  assert.equal(r3.stage4.status, 'LOCKED');

  // Case 4: Stage 1, 2, 3 ALL pass -> Stage 4 unlocks for manual opt-in only
  const r4 = evaluateFourStageReadiness(makeCoreEngines(true), makePaper(makeJournal(32, 100), 35, true), null);
  assert.equal(r4.currentStage, 4);
  assert.equal(r4.stage3.status, 'PASSED');
  assert.equal(r4.stage4.status, 'IN_PROGRESS');
});

test('decodeHtmlEntities cleans RSS entities and isStaticPagesHost detects github.io', () => {
  assert.equal(decodeHtmlEntities('Fed &#x2018;ready&#x2019; &amp; waiting &#39;now&#39; &mdash; &quot;ok&quot;'), 'Fed ‘ready’ & waiting \'now\' — "ok"');
  const omegaHtml = {
    newsReport: {
      overhangPressureScore: 30,
      breakingAndActiveItems: [{ title: 'Market &#x2018;cautious&#x2019; on CPI &amp; rates' }],
      lingeringItems: [],
    },
  } as unknown as OmegaMlState;
  const triage = buildAiTriageReport(makeCoreEngines(true), omegaHtml, makePaper([]));
  assert.equal(triage.topHeadlines[0], 'Market ‘cautious’ on CPI & rates');
  assert.equal(triage.topHeadlines[0].includes('&#x'), false);

  assert.equal(isStaticPagesHost('peacezila0700-lab.github.io'), true);
  assert.equal(isStaticPagesHost('localhost'), false);
  assert.equal(isStaticPagesHost('127.0.0.1'), false);
});
