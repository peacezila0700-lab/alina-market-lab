import test from 'node:test';
import assert from 'node:assert/strict';
import type { Mt5EquitySnapshot, Mt5Ticket } from './mt5DeskEngine.ts';
import type { Mt5ShadowCanaryRecord } from './mt5QuantAnalytics.ts';
import {
  buildMt5ClosedTicketsCsv,
  computeCusumDriftAlerts,
  computeMt5QuantMetrics,
  evaluateShadowCanaries,
  simulateShadowBaselineR,
} from './mt5QuantAnalytics.ts';

function makeClosedTicket(overrides: Partial<Mt5Ticket> & { id: string; rMultiple: number }): Mt5Ticket {
  const r = overrides.rMultiple;
  const riskUsd = overrides.riskUsd ?? 100;
  return {
    symbol: 'XAUUSD',
    side: 'BUY',
    status: r >= 0 ? 'HIT_TP' : 'HIT_SL',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'Test Setup',
    thesisTh: 'Test thesis',
    invalidationTh: 'Test SL',
    entryPrice: 3000,
    stopLoss: 2980,
    takeProfit: 3040,
    lots: 0.05,
    riskPct: 1,
    riskUsd,
    plannedRr: 2.0,
    openedAt: '2026-06-01T00:00:00.000Z',
    closedAt: '2026-06-01T08:00:00.000Z',
    exitPrice: r >= 0 ? 3040 : 2980,
    currentPrice: r >= 0 ? 3040 : 2980,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: Number((r * riskUsd).toFixed(2)),
    holdHours: 8,
    maxFavorableR: r >= 0 ? r + 0.3 : 0.4,
    maxAdverseR: r >= 0 ? -0.35 : -1.0,
    mfeAt1hR: r >= 0 ? 0.5 : 0.1,
    maeAt1hR: r >= 0 ? -0.2 : -0.6,
    mfeAt4hR: r >= 0 ? 1.2 : 0.2,
    maeAt4hR: r >= 0 ? -0.3 : -0.85,
    mfeAt12hR: r >= 0 ? 1.9 : 0.25,
    maeAt12hR: r >= 0 ? -0.35 : -0.95,
    experimentId: 'EXP_STRUCTURE_PULLBACK',
    experimentNameTh: 'ย่อรับตามโครงสร้าง (HH/HL)',
    ...overrides,
  };
}

test('computeMt5QuantMetrics computes SQN, DSR multiple-testing penalty, Sortino/Calmar/Ulcer, deterministic Monte Carlo, E-Ratio & MAE', () => {
  // Build 32 closed trades with positive edge (+1.85R wins, -1.0R losses, ~65% WR)
  const closed: Mt5Ticket[] = [];
  const equityHistory: Mt5EquitySnapshot[] = [
    { ts: '2026-06-01T00:00:00.000Z', equityUsd: 10000, balanceUsd: 10000, drawdownPct: 0 },
  ];
  let eq = 10000;
  let peak = 10000;
  for (let i = 0; i < 32; i += 1) {
    const isWin = i % 9 !== 0 && i % 4 !== 0;
    const r = isWin ? 1.85 : -1.0;
    eq += r * 100;
    if (eq > peak) peak = eq;
    const ddPct = peak > 0 ? Number((((peak - eq) / peak) * 100).toFixed(2)) : 0;
    const ts = new Date(Date.parse('2026-06-01T00:00:00.000Z') + (i + 1) * 12 * 3_600_000).toISOString();
    closed.push(
      makeClosedTicket({
        id: `t-${i}`,
        rMultiple: r,
        closedAt: ts,
      }),
    );
    equityHistory.push({
      ts,
      equityUsd: eq,
      balanceUsd: eq,
      drawdownPct: ddPct,
    });
  }

  const mLowTrials = computeMt5QuantMetrics(closed, equityHistory, 1, 1.0);
  const mHighTrials = computeMt5QuantMetrics(closed, equityHistory, 120, 1.0);

  assert.equal(mLowTrials.sampleAdequate, true);
  assert.equal(mLowTrials.sampleCount, 32);
  assert.ok(mLowTrials.sqn !== null && mLowTrials.sqn > 2.5, `Expected strong SQN > 2.5, got ${mLowTrials.sqn}`);
  assert.ok(mLowTrials.deflatedSharpeProbPct !== null && mLowTrials.deflatedSharpeProbPct > 60);
  assert.ok(
    (mHighTrials.deflatedSharpeProbPct ?? 100) <= (mLowTrials.deflatedSharpeProbPct ?? 0),
    'More multiple-testing trials must reduce or cap Deflated Sharpe Ratio probability',
  );
  assert.ok(mLowTrials.sortinoRatio !== null && mLowTrials.sortinoRatio > 0);
  assert.ok(mLowTrials.ulcerIndex >= 0);

  // Deterministic seeded Monte Carlo produces identical results across runs
  const mRepeat = computeMt5QuantMetrics(closed, equityHistory, 1, 1.0);
  assert.deepEqual(mLowTrials.monteCarlo, mRepeat.monteCarlo);
  assert.ok(mLowTrials.monteCarlo !== null);
  assert.equal(mLowTrials.monteCarlo.runs, 500);
  assert.ok(mLowTrials.monteCarlo.riskOf20PctDdPct >= 0 && mLowTrials.monteCarlo.riskOf20PctDdPct <= 100);

  // E-Ratio curve shows positive edge (> 1.0) on winners-heavy sample
  const h4 = mLowTrials.eRatioCurve.find((p) => p.horizonLabel === '4h')!;
  assert.ok(h4.eRatio !== null && h4.eRatio > 1.0);
  assert.ok(
    mLowTrials.maeDistribution.winnerMedianMaeR !== null && mLowTrials.maeDistribution.loserMedianMaeR !== null,
  );
  assert.ok(mLowTrials.maeDistribution.winnerMedianMaeR < mLowTrials.maeDistribution.loserMedianMaeR);
});

test('computeCusumDriftAlerts flags DRIFT_WARNING or DRIFT_CRITICAL when an experiment suffers consecutive losses', () => {
  const closed: Mt5Ticket[] = [
    makeClosedTicket({ id: 'h1', experimentId: 'EXP_STRUCTURE_PULLBACK', rMultiple: 1.5, closedAt: '2026-06-01T01:00:00Z' }),
    makeClosedTicket({ id: 'h2', experimentId: 'EXP_STRUCTURE_PULLBACK', rMultiple: 1.8, closedAt: '2026-06-01T02:00:00Z' }),
    makeClosedTicket({ id: 'h3', experimentId: 'EXP_STRUCTURE_PULLBACK', rMultiple: 1.4, closedAt: '2026-06-01T03:00:00Z' }),
    ...Array.from({ length: 7 }, (_, i) =>
      makeClosedTicket({
        id: `d-${i}`,
        experimentId: 'EXP_STRUCTURE_PULLBACK',
        rMultiple: -1.0,
        closedAt: `2026-06-0${i + 2}T01:00:00Z`,
      }),
    ),
    // Healthy 4-trade baseline control
    ...Array.from({ length: 4 }, (_, i) =>
      makeClosedTicket({
        id: `b-${i}`,
        experimentId: 'EXP_CONTROL_BASELINE',
        rMultiple: 1.4,
        closedAt: `2026-06-0${i + 1}T06:00:00Z`,
      }),
    ),
  ];

  const alerts = computeCusumDriftAlerts(closed, ['EXP_STRUCTURE_PULLBACK', 'EXP_CONTROL_BASELINE']);
  const pullback = alerts.find((a) => a.experimentId === 'EXP_STRUCTURE_PULLBACK')!;
  const baseline = alerts.find((a) => a.experimentId === 'EXP_CONTROL_BASELINE')!;
  assert.notEqual(pullback.status, 'STABLE', `Expected drift alert, got ${pullback.status}`);
  assert.ok(pullback.cusumScore >= 2.2);
  assert.equal(baseline.status, 'STABLE');
});

test('Shadow A/B Canary evaluates 6 paired trades and triggers AUTO_ROLLED_BACK when candidate loses vs shadow baseline', () => {
  const canary: Mt5ShadowCanaryRecord = {
    id: 'canary-test-1',
    historyId: 'hist-1',
    experimentId: 'EXP_STRUCTURE_PULLBACK',
    experimentNameTh: 'ย่อรับตามโครงสร้าง',
    baselineVersion: 1,
    candidateVersion: 2,
    baselineParams: { slAtrMult: 1.0, targetRr: 2.0, beTriggerR: 1.0, trailTriggerR: 1.8, trailLockR: 0.8, timeStopHours: 48 },
    candidateParams: { slAtrMult: 1.0, targetRr: 2.8, beTriggerR: 1.0, trailTriggerR: 1.8, trailLockR: 0.8, timeStopHours: 48 },
    startedUtc: '2026-06-01T00:00:00.000Z',
    targetPairedTrades: 6,
    pairs: [],
    status: 'ACTIVE',
    verdictTh: 'กำลังสะสมไม้ทดสอบคู่ขนาน',
  };

  // Candidate stretched TP to 2.8R, so tickets reached +2.2R MFE (previous TP 2.0R would have WON!) then reversed to -1.0R SL!
  const settled: Mt5Ticket[] = Array.from({ length: 6 }, (_, i) =>
    makeClosedTicket({
      id: `can-${i}`,
      experimentId: 'EXP_STRUCTURE_PULLBACK',
      paramVersion: 2,
      status: 'HIT_SL',
      rMultiple: -1.0,
      maxFavorableR: 2.2,
      maxAdverseR: -1.0,
    }),
  );

  assert.equal(simulateShadowBaselineR(settled[0], canary.baselineParams, canary.candidateParams), 2.0);

  const res = evaluateShadowCanaries([canary], [], settled, '2026-06-10T00:00:00.000Z');
  assert.equal(res.nextActive.length, 0);
  assert.equal(res.nextCompleted.length, 1);
  assert.equal(res.nextCompleted[0].status, 'AUTO_ROLLED_BACK');
  assert.equal(res.autoRollbackHistoryIds.length, 1);
  assert.equal(res.autoRollbackHistoryIds[0], 'hist-1');
});

test('buildMt5ClosedTicketsCsv includes UTF-8 BOM and neutralizes Excel formula injection', () => {
  const dangerous = makeClosedTicket({
    id: '=CSV1',
    rMultiple: 1.5,
    thesisTh: '=CMD("calc")',
    lessonTh: '+HYPERLINK("http://evil.example","click")',
    experimentId: '@SUM(A1:A10)',
  });
  const csv = buildMt5ClosedTicketsCsv([dangerous]);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM for Thai Excel compatibility');
  assert.ok(csv.includes("'=CMD"), 'Formula starting with = must be prefixed with single quote');
  assert.ok(csv.includes("'+HYPERLINK"), 'Formula starting with + must be prefixed with single quote');
  assert.ok(csv.includes("'@SUM"), 'Formula starting with @ must be prefixed with single quote');
});
