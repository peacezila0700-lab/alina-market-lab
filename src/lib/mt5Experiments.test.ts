import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialMt5Ledger,
  generateMt5PlaybookCandidates,
  MT5_SYMBOL_LIST,
  summarizeMt5Performance,
  type Mt5PlaybookContext,
  type Mt5StructureInput,
  type Mt5Ticket,
} from './mt5DeskEngine';
import {
  applyParamTuningProposal,
  buildGeminiResearchPrompt,
  clampTunedExperimentParams,
  computeCorrelationExposureAudit,
  createInitialMt5TuningStore,
  diagnoseExperimentExecution,
  generateAllAssetExperimentSetups,
  getActiveExperimentParams,
  ingestGeminiTuningProposals,
  MT5_CORE_EXPERIMENTS,
  processSettledTicketsForCanaries,
  rollbackParamTuningHistory,
  runDiagnosticScanForTuningStore,
  summarizeExperimentsLeaderboard,
  summarizeRegimeBreakdown,
  summarizeSessionBreakdown,
} from './mt5Experiments';

function buildTenAssetContext(): Mt5PlaybookContext {
  const samplePrices: Record<(typeof MT5_SYMBOL_LIST)[number], number> = {
    XAUUSD: 3600,
    BTCUSD: 84000,
    ETHUSD: 2250,
    EURUSD: 1.095,
    GBPUSD: 1.292,
    USDJPY: 149.2,
    NAS100: 19800,
    US500: 5720,
    US30: 42100,
    XAGUSD: 33.4,
  };

  const structures: Mt5StructureInput[] = MT5_SYMBOL_LIST.map((sym, idx) => {
    const px = samplePrices[sym];
    const ret20 = idx % 3 === 0 ? 4.2 : idx % 3 === 1 ? -3.8 : 0.4;
    const chg24 = idx % 2 === 0 ? 0.9 : -0.8;
    return {
      symbol: sym,
      livePrice: px,
      change24hPct: chg24,
      high20d: px * 1.045,
      low20d: px * 0.955,
      ret5dPct: chg24 * 1.3,
      ret20dPct: ret20,
      avgDailyRangePct: sym === 'BTCUSD' || sym === 'ETHUSD' ? 3.1 : 1.1,
    };
  });

  return {
    structures,
    vix: 23.5,
    fearGreedValue: 34,
    dxyChangePct: -0.42,
    blackoutActive: false,
    fredGoldBias: 'TAILWIND',
    realYield10y: 1.85,
    paxgTakerBuyPct: 61.2,
    paxgIntradayTrend: 'UP_1H',
  };
}

test('generateAllAssetExperimentSetups produces valid setups across all 10 MT5 assets, distributes across 11 core experiments, and enforces 3% correlation cluster cap', () => {
  assert.equal(MT5_CORE_EXPERIMENTS.length, 11);
  const ctx = buildTenAssetContext();
  const pb = generateMt5PlaybookCandidates(ctx);
  const tuning = createInitialMt5TuningStore();
  const setups = generateAllAssetExperimentSetups(ctx, pb, 10000, 1.0, [], tuning);

  assert.equal(setups.length, 10, 'Every one of the 10 MT5 assets should receive a valid experiment setup');
  const uniqueSymbols = new Set(setups.map((s) => s.symbol));
  assert.equal(uniqueSymbols.size, 10);

  const usedExperiments = new Set(setups.map((s) => s.experimentId));
  assert.ok(usedExperiments.size >= 8, `Should distribute across at least 8 of 11 core experiments, got ${usedExperiments.size}`);

  for (const s of setups) {
    assert.ok(s.rrRatio >= 1.9, `${s.symbol} must maintain net R:R >= 1.9 (got ${s.rrRatio})`);
    assert.ok(s.lots >= 0.01, `${s.symbol} lot size must be valid`);
    assert.ok(s.entrySession);
    assert.ok(s.entryRegime);
    assert.ok(s.correlationClusterTh.length > 0);
    if (s.side === 'BUY') {
      assert.ok(s.stopLoss < s.entryPrice && s.takeProfit > s.entryPrice);
    } else {
      assert.ok(s.stopLoss > s.entryPrice && s.takeProfit < s.entryPrice);
    }
  }

  // Enforce 3.0% cluster cap when existing USD_SHORT exposure is already near 2.8%
  const existingOpen: Mt5Ticket[] = [
    {
      id: 'open-1',
      symbol: 'XAUUSD',
      side: 'BUY',
      status: 'OPEN',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'test',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 3600,
      stopLoss: 3560,
      takeProfit: 3690,
      lots: 0.03,
      riskPct: 1.5,
      riskUsd: 150,
      plannedRr: 2.2,
      openedAt: '2026-05-01T10:00:00.000Z',
      currentPrice: 3600,
      unrealizedPnlUsd: 0,
    },
    {
      id: 'open-2',
      symbol: 'EURUSD',
      side: 'BUY',
      status: 'OPEN',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'test',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 1.095,
      stopLoss: 1.09,
      takeProfit: 1.106,
      lots: 0.25,
      riskPct: 1.4,
      riskUsd: 140,
      plannedRr: 2.2,
      openedAt: '2026-05-01T10:00:00.000Z',
      currentPrice: 1.095,
      unrealizedPnlUsd: 0,
    },
  ];
  const auditBefore = computeCorrelationExposureAudit(existingOpen, 3.0);
  const usdShortCluster = auditBefore.clusters.find((c) => c.cluster === 'USD_SHORT')!;
  assert.equal(usdShortCluster.riskPct, 2.9);
  assert.equal(usdShortCluster.exceedsCap, false);

  const setupsWithExisting = generateAllAssetExperimentSetups(ctx, pb, 10000, 1.0, existingOpen, tuning);
  const usdShortAdded = setupsWithExisting.filter(
    (s) =>
      (s.symbol === 'XAGUSD' || s.symbol === 'GBPUSD') && s.side === 'BUY',
  );
  for (const s of usdShortAdded) {
    assert.ok(s.riskPct <= 0.35, `Expected correlation-capped riskPct <= 0.35%, got ${s.riskPct}`);
  }
});

test('summarizeExperimentsLeaderboard computes Alpha vs Control Baseline and Session/Regime breakdowns', () => {
  const closed: Mt5Ticket[] = [
    {
      id: 'base-1',
      symbol: 'US500',
      side: 'BUY',
      status: 'HIT_SL',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'Control',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 5700,
      stopLoss: 5650,
      takeProfit: 5800,
      lots: 2,
      riskPct: 1,
      riskUsd: 100,
      plannedRr: 2.0,
      openedAt: '2026-01-01T08:00:00.000Z',
      closedAt: '2026-01-01T12:00:00.000Z',
      exitPrice: 5650,
      currentPrice: 5650,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: -100,
      rMultiple: -1.0,
      holdHours: 4,
      experimentId: 'EXP_CONTROL_BASELINE',
      entrySession: 'LONDON',
      entryRegime: 'SIDEWAYS_CHOP',
    },
    {
      id: 'base-2',
      symbol: 'US30',
      side: 'BUY',
      status: 'HIT_TP',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'Control',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 42000,
      stopLoss: 41800,
      takeProfit: 42400,
      lots: 0.5,
      riskPct: 1,
      riskUsd: 100,
      plannedRr: 2.0,
      openedAt: '2026-01-02T14:00:00.000Z',
      closedAt: '2026-01-02T18:00:00.000Z',
      exitPrice: 42400,
      currentPrice: 42400,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: 200,
      rMultiple: 2.0,
      holdHours: 4,
      experimentId: 'EXP_CONTROL_BASELINE',
      entrySession: 'NY_OVERLAP',
      entryRegime: 'TREND_UP',
    },
    {
      id: 'c1',
      symbol: 'XAUUSD',
      side: 'BUY',
      status: 'HIT_TP',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'ย่อรับตามโครงสร้าง',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 3500,
      stopLoss: 3470,
      takeProfit: 3570,
      lots: 0.03,
      riskPct: 1,
      riskUsd: 90,
      plannedRr: 2.3,
      openedAt: '2026-01-01T14:00:00.000Z',
      closedAt: '2026-01-01T22:00:00.000Z',
      exitPrice: 3570,
      currentPrice: 3570,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: 210,
      rMultiple: 2.33,
      holdHours: 8,
      experimentId: 'EXP_STRUCTURE_PULLBACK',
      experimentNameTh: 'ย่อรับตามโครงสร้าง (HH/HL)',
      entrySession: 'NY_OVERLAP',
      entryRegime: 'TREND_UP',
    },
    {
      id: 'c2',
      symbol: 'BTCUSD',
      side: 'BUY',
      status: 'HIT_TP',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'ย่อรับตามโครงสร้าง',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 80000,
      stopLoss: 78500,
      takeProfit: 83500,
      lots: 0.06,
      riskPct: 1,
      riskUsd: 92,
      plannedRr: 2.3,
      openedAt: '2026-01-02T14:30:00.000Z',
      closedAt: '2026-01-02T23:30:00.000Z',
      exitPrice: 83500,
      currentPrice: 83500,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: 205,
      rMultiple: 2.22,
      holdHours: 9,
      experimentId: 'EXP_STRUCTURE_PULLBACK',
      entrySession: 'NY_OVERLAP',
      entryRegime: 'TREND_UP',
    },
    {
      id: 'c3',
      symbol: 'EURUSD',
      side: 'SELL',
      status: 'HIT_SL',
      source: 'EXPERIMENT_LAB',
      setupTypeTh: 'ย่อรับตามโครงสร้าง',
      thesisTh: 'test',
      invalidationTh: 'test',
      entryPrice: 1.1,
      stopLoss: 1.105,
      takeProfit: 1.089,
      lots: 0.2,
      riskPct: 1,
      riskUsd: 100,
      plannedRr: 2.2,
      openedAt: '2026-01-03T08:00:00.000Z',
      closedAt: '2026-01-03T09:00:00.000Z',
      exitPrice: 1.105,
      currentPrice: 1.105,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: -100,
      rMultiple: -1.0,
      holdHours: 1.0,
      experimentId: 'EXP_STRUCTURE_PULLBACK',
      entrySession: 'LONDON',
      entryRegime: 'SIDEWAYS_CHOP',
    },
  ];

  const rows = summarizeExperimentsLeaderboard([], closed);
  assert.equal(rows.length, MT5_CORE_EXPERIMENTS.length);
  const top = rows[0];
  assert.equal(top.experimentId, 'EXP_STRUCTURE_PULLBACK');
  assert.equal(top.closedCount, 3);
  assert.equal(top.wins, 2);
  assert.equal(top.losses, 1);
  assert.equal(top.fastSlCount, 1);
  assert.equal(top.verdict, 'PROMISING');
  assert.ok(top.netPnlUsd > 300);
  // Baseline avgR = (-1.0 + 2.0) / 2 = +0.50R; Pullback avgR = (2.33 + 2.22 - 1.0) / 3 = +1.18R => Alpha = +0.68R
  assert.equal(top.alphaVsBaselineR, 0.68);
  const baselineRow = rows.find((r) => r.experimentId === 'EXP_CONTROL_BASELINE')!;
  assert.equal(baselineRow.isBaseline, true);
  assert.equal(baselineRow.alphaVsBaselineR, null);

  const sessions = summarizeSessionBreakdown([], closed);
  const nyOverlap = sessions.find((s) => s.key === 'NY_OVERLAP')!;
  assert.equal(nyOverlap.closedCount, 3);
  assert.equal(nyOverlap.wins, 3);

  const regimes = summarizeRegimeBreakdown([], closed);
  const trendUp = regimes.find((r) => r.key === 'TREND_UP')!;
  assert.equal(trendUp.closedCount, 3);
  assert.equal(trendUp.winRatePct, 100);
});

test('Guarded Adaptive Tuning protects Control Baseline, clamps micro-steps, detects early-exit/SL leaks, applies, and rolls back cleanly', () => {
  const initialStore = createInitialMt5TuningStore();

  // 1) Never allow tuning EXP_CONTROL_BASELINE
  const baselineTry = clampTunedExperimentParams(
    'EXP_CONTROL_BASELINE',
    getActiveExperimentParams('EXP_CONTROL_BASELINE', initialStore),
    { slAtrMultDelta: 0.5, targetRrDelta: 1.0 },
  );
  assert.equal(baselineTry.changed, false);

  // 2) Wild deltas get clamped strictly to safe micro-step bounds
  const currentPullback = getActiveExperimentParams('EXP_STRUCTURE_PULLBACK', initialStore);
  const clamped = clampTunedExperimentParams('EXP_STRUCTURE_PULLBACK', currentPullback, {
    slAtrMultDelta: 9.9,
    targetRrDelta: 5.0,
    beTriggerRDelta: 3.0,
    timeStopHoursDelta: 100,
  });
  assert.equal(clamped.changed, true);
  assert.equal(clamped.next.slAtrMult, Number((currentPullback.slAtrMult + 0.2).toFixed(2)));
  assert.equal(clamped.next.targetRr, Number((currentPullback.targetRr + 0.35).toFixed(2)));
  assert.equal(clamped.next.beTriggerR, Number((currentPullback.beTriggerR + 0.25).toFixed(2)));
  assert.equal(clamped.next.timeStopHours, currentPullback.timeStopHours + 12);

  // 3) Detect EXIT_TOO_EARLY when trades win but leave >= +0.75R on table after closing
  const earlyExitTickets: Mt5Ticket[] = [1, 2, 3].map((idx) => ({
    id: `ee-${idx}`,
    symbol: 'XAUUSD',
    side: 'BUY',
    status: 'HIT_TP',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'Pullback',
    thesisTh: 'test',
    invalidationTh: 'test',
    entryPrice: 3000,
    stopLoss: 2980,
    takeProfit: 3044,
    lots: 0.05,
    riskPct: 1,
    riskUsd: 100,
    plannedRr: 2.2,
    openedAt: `2026-02-0${idx}T00:00:00.000Z`,
    closedAt: `2026-02-0${idx}T06:00:00.000Z`,
    exitPrice: 3044,
    currentPrice: 3044,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: 220,
    rMultiple: 2.2,
    holdHours: 6,
    experimentId: 'EXP_STRUCTURE_PULLBACK',
    maxFavorableR: 2.2,
    postCloseMaxR: 3.4,
    leftOnTableR: 1.2,
  }));
  const diagEarly = diagnoseExperimentExecution(
    'EXP_STRUCTURE_PULLBACK',
    earlyExitTickets,
    currentPullback,
    '2026-02-05T00:00:00.000Z',
  );
  assert.equal(diagEarly.diagnosisCode, 'EXIT_TOO_EARLY');
  assert.ok(diagEarly.proposal != null);
  assert.ok(diagEarly.proposal!.proposedParams.targetRr > currentPullback.targetRr);

  // 4) Detect SL_TOO_TIGHT when trades repeatedly get SL-swept then run >= +1.5R
  const slSweptTickets: Mt5Ticket[] = [1, 2, 3].map((idx) => ({
    id: `sw-${idx}`,
    symbol: 'BTCUSD',
    side: 'BUY',
    status: 'HIT_SL',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'Sweep',
    thesisTh: 'test',
    invalidationTh: 'test',
    entryPrice: 80000,
    stopLoss: 79000,
    takeProfit: 82500,
    lots: 0.1,
    riskPct: 1,
    riskUsd: 100,
    plannedRr: 2.5,
    openedAt: `2026-02-0${idx}T00:00:00.000Z`,
    closedAt: `2026-02-0${idx}T01:00:00.000Z`,
    exitPrice: 79000,
    currentPrice: 79000,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: -100,
    rMultiple: -1.0,
    holdHours: 1,
    experimentId: 'EXP_LIQUIDITY_SWEEP',
    postCloseMaxR: 2.1,
    leftOnTableR: 2.1,
    slSweptThenRan: true,
  }));
  const diagSwept = diagnoseExperimentExecution(
    'EXP_LIQUIDITY_SWEEP',
    slSweptTickets,
    getActiveExperimentParams('EXP_LIQUIDITY_SWEEP', initialStore),
    '2026-02-05T00:00:00.000Z',
  );
  assert.equal(diagSwept.diagnosisCode, 'SL_TOO_TIGHT');
  assert.ok(diagSwept.proposal != null);
  assert.ok(
    diagSwept.proposal!.proposedParams.slAtrMult >
      getActiveExperimentParams('EXP_LIQUIDITY_SWEEP', initialStore).slAtrMult,
  );

  // 5) Scan, manually Apply, then Rollback cleanly
  const scanRes = runDiagnosticScanForTuningStore(
    { ...initialStore, autoTuneEnabled: false },
    [...earlyExitTickets, ...slSweptTickets],
    '2026-02-05T00:00:00.000Z',
  );
  assert.equal(scanRes.newProposals.length, 2);
  const propId = scanRes.newProposals[0].id;
  const expId = scanRes.newProposals[0].experimentId;
  const beforeApply = getActiveExperimentParams(expId, scanRes.nextStore);

  const applied = applyParamTuningProposal(scanRes.nextStore, propId, '2026-02-05T01:00:00.000Z');
  assert.equal(applied.ok, true);
  assert.equal(getActiveExperimentParams(expId, applied.nextStore).version, beforeApply.version + 1);
  assert.equal(applied.nextStore.history.length, 1);

  const rolled = rollbackParamTuningHistory(
    applied.nextStore,
    applied.appliedEntry!.id,
    '2026-02-05T02:00:00.000Z',
  );
  assert.equal(rolled.ok, true);
  assert.equal(getActiveExperimentParams(expId, rolled.nextStore).targetRr, beforeApply.targetRr);
  assert.equal(getActiveExperimentParams(expId, rolled.nextStore).slAtrMult, beforeApply.slAtrMult);
  assert.ok(rolled.nextStore.history[0].rolledBackUtc);

  // 6) Ingest Gemini AI proposals safely (ignores baseline, clamps wild deltas)
  const aiIngest = ingestGeminiTuningProposals(
    initialStore,
    [
      {
        experimentId: 'EXP_CONTROL_BASELINE',
        diagnosisCode: 'EXIT_TOO_EARLY',
        rationaleTh: 'Should be ignored',
        targetRrDelta: 0.3,
      },
      {
        experimentId: 'EXP_MGMT_BREAKEVEN_TRAIL',
        diagnosisCode: 'BE_CHOKED_WINNER',
        rationaleTh: 'เลื่อนกันทุนช้าลงนิดนึงเพื่อไม่ให้โดนปัดก่อนวิ่งต่อ',
        beTriggerRDelta: 1.5, // should clamp to +0.25
      },
    ],
    [],
    '2026-02-06T00:00:00.000Z',
  );
  assert.equal(aiIngest.addedProposals.length, 1);
  assert.equal(aiIngest.addedProposals[0].experimentId, 'EXP_MGMT_BREAKEVEN_TRAIL');
  assert.equal(
    aiIngest.addedProposals[0].proposedParams.beTriggerR,
    Number((getActiveExperimentParams('EXP_MGMT_BREAKEVEN_TRAIL', initialStore).beTriggerR + 0.25).toFixed(2)),
  );
});

test('buildGeminiResearchPrompt produces compact Thai context covering all 11 experiments under free-tier token budget', () => {
  const state = createInitialMt5Ledger('2026-05-01T00:00:00.000Z');
  const summary = summarizeMt5Performance(state);
  const leaderboard = summarizeExperimentsLeaderboard([], []);
  const prompt = buildGeminiResearchPrompt({
    state,
    summary,
    experimentsLeaderboard: leaderboard,
    zeroKeyIntel: null,
    macro: { vix: 19.2, dxyChangePct: -0.35, blackoutActive: false, blackoutReasonTh: '' },
  });
  assert.ok(prompt.includes('ผลตารางการทดลอง 11 แกนหลักของการเทรด'));
  assert.ok(prompt.includes('VIX=19.2'));
  assert.ok(prompt.includes('tuningProposals'));
  assert.ok(prompt.length < 11000, 'Prompt should stay compact for free-tier Gemini TPM budget');
});

test('applyParamTuningProposal spawns a Shadow A/B Canary that auto-rolls back via processSettledTicketsForCanaries if degraded', () => {
  const initialStore = createInitialMt5TuningStore();
  const aiIngest = ingestGeminiTuningProposals(
    initialStore,
    [
      {
        experimentId: 'EXP_STRUCTURE_PULLBACK',
        diagnosisCode: 'EXIT_TOO_EARLY',
        rationaleTh: 'ทดลองยืดเป้า TP ขึ้น +0.35R',
        targetRrDelta: 0.35,
      },
    ],
    [],
    '2026-06-01T00:00:00.000Z',
  );
  const prop = aiIngest.addedProposals[0];
  const applied = applyParamTuningProposal(aiIngest.nextStore, prop.id, '2026-06-01T01:00:00.000Z');
  assert.equal(applied.ok, true);
  assert.equal(applied.nextStore.activeCanaries?.length, 1);

  const prevTargetRr = prop.currentParams.targetRr;
  const badTickets: Mt5Ticket[] = Array.from({ length: 6 }, (_, i) => ({
    id: `rb-${i}`,
    symbol: 'XAUUSD',
    side: 'BUY',
    status: 'HIT_SL',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'Pullback',
    thesisTh: 'test',
    invalidationTh: 'test',
    entryPrice: 3000,
    stopLoss: 2980,
    takeProfit: 3051,
    lots: 0.05,
    riskPct: 1,
    riskUsd: 100,
    plannedRr: 2.55,
    openedAt: `2026-06-0${i + 2}T00:00:00.000Z`,
    closedAt: `2026-06-0${i + 2}T05:00:00.000Z`,
    exitPrice: 2980,
    currentPrice: 2980,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: -100,
    rMultiple: -1.0,
    maxFavorableR: 2.3, // Old TP (2.2R) would have won!
    experimentId: 'EXP_STRUCTURE_PULLBACK',
    paramVersion: prop.proposedParams.version,
  }));

  const res = processSettledTicketsForCanaries(applied.nextStore, badTickets, '2026-06-09T00:00:00.000Z');
  assert.equal(res.autoRolledBackIds.length, 1);
  assert.equal(getActiveExperimentParams('EXP_STRUCTURE_PULLBACK', res.nextStore).targetRr, prevTargetRr);
});

