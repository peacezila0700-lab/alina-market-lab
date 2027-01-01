import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialMt5Ledger, summarizeMt5Performance, type Mt5Ticket } from './mt5DeskEngine';
import { summarizeExperimentsLeaderboard } from './mt5Experiments';
import {
  buildMt5ModelPoolStatus,
  buildOrderedFreeTierCandidates,
  buildRollupScheduleStatus,
  checkGeminiQuotaGate,
  computeWindowGroundTruthAudit,
  createInitialMt5ResearchStore,
  getDueRollupHorizon,
  isEligibleFreeTierModelName,
  MT5_FREE_TIER_MODELS,
  parseReportJson,
  probeFreeTierGeminiKey,
  runMt5GeminiResearchReport,
  type InteractionsClientLike,
} from './mt5GeminiAnalyst';

function sampleReportJson(): string {
  return JSON.stringify({
    headlineTh: 'สรุปผลทดลอง 10 สินทรัพย์: โครงสร้างขาขึ้นทองคำและดัชนียังนำ',
    executiveSummaryTh: 'พอร์ตซ้อมถืออยู่ครบ 10 คู่ภายใต้ความเสี่ยง 1% ต่อไม้ โฟกัสคุมระยะ SL และจับตา Real Yield FRED',
    detailedAuditTh:
      '1) ผลรวมปิดจบตรงตาม Ground-Truth 100%\n2) แกนโครงสร้างราคา (HH/HL) ทำกำไรสุทธิสูงสุด\n3) ตรวจพบ SL ไว <2 ชม. ในคู่ผันผวนสูง ควรขยายระยะ SL ตาม ATR',
    continuityVsPriorTh: 'ต่อเนื่องจากรอบก่อนหน้า โดยแกนโครงสร้างยังคงนำและลดความเสี่ยงคู่ผันผวนลงได้จริง',
    regimeShiftNotesTh: 'ความผันผวน VIX อยู่ในระดับปกติ Real Yield ทรงตัว หนุนโครงสร้างทองคำ',
    bestExperimentTh: 'แกนย่อรับตามโครงสร้าง (HH/HL) มีแนวโน้มได้เปรียบสุดบน XAUUSD',
    worstExperimentTh: 'แกน Breakout ผันผวนสูงมีอัตราโดน SL ไวสูงกว่าค่าเฉลี่ย',
    mistakesAndFixesTh: ['ห้ามลดระยะ SL แคบกว่า 1x ATR ในสินทรัพย์คริปโต'],
    parameterTweaksTh: ['คงตัวกรองข่าวแดง Blackout 45 นาทีก่อนประกาศตัวเลข USD'],
    topWatchlistCalls: [
      { symbol: 'XAUUSD', action: 'BUY', thesisTh: 'โครงสร้างขาขึ้น + FRED Real Yield หนุน' },
      { symbol: 'EURUSD', action: 'WAIT', thesisTh: 'รอหลุดกรอบ 20 วันก่อนเพิ่มน้ำหนัก' },
    ],
    dataHealthNoteTh: 'ฟีดราคาสดครบ 10 คู่ และ FRED/PAXG อัปเดตปกติ',
  });
}

function makeClosedTicket(overrides: Partial<Mt5Ticket>): Mt5Ticket {
  return {
    id: overrides.id || 'tk_test',
    symbol: overrides.symbol || 'XAUUSD',
    side: overrides.side || 'BUY',
    source: 'EXPERIMENT_LAB',
    experimentId: overrides.experimentId || 'EXP_STRUCTURE_PULLBACK',
    experimentNameTh: overrides.experimentNameTh || 'ย่อรับโครงสร้าง HH/HL',
    setupTypeTh: 'โครงสร้างราคา',
    thesisTh: 'ทดสอบ',
    invalidationTh: 'หลุดแนวรับโครงสร้าง',
    openedAt: overrides.openedAt || '2026-12-20T00:00:00.000Z',
    closedAt: overrides.closedAt || '2026-12-25T10:00:00.000Z',
    status: overrides.status || 'HIT_TP',
    entryPrice: 3500,
    stopLoss: 3480,
    takeProfit: 3550,
    currentPrice: 3550,
    lots: 0.05,
    riskPct: 1,
    riskUsd: 100,
    plannedRr: 2.5,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: overrides.realizedPnlUsd ?? 250,
    rMultiple: overrides.rMultiple ?? 2.5,
    holdHours: overrides.holdHours ?? 18,
  };
}

test('MT5_FREE_TIER_MODELS includes all 8 verified free-tier models strongest-first and excludes paid/deprecated models', () => {
  assert.equal(MT5_FREE_TIER_MODELS.length, 8);
  assert.equal(MT5_FREE_TIER_MODELS[0], 'gemini-helium');
  assert.equal(MT5_FREE_TIER_MODELS[1], 'gemini-4-hydrogen');
  assert.equal(MT5_FREE_TIER_MODELS[7], 'gemma-4');

  assert.equal(isEligibleFreeTierModelName('gemini-4-neon'), false);
  assert.equal(isEligibleFreeTierModelName('gemini-4-carbon'), false);
  assert.equal(isEligibleFreeTierModelName('gemini-3.1-pro-preview'), false);
  assert.equal(isEligibleFreeTierModelName('gemini-2.0-flash'), false);
  assert.equal(isEligibleFreeTierModelName('gemini-1.5-flash'), false);
  assert.equal(isEligibleFreeTierModelName('gemma-4'), true);
});

test('strict strongest-first routing: temporary 429 fallback to lighter model AUTOMATICALLY jumps back to gemini-helium once cooldown expires', async () => {
  const attemptedRound1: string[] = [];
  const mockClient1: InteractionsClientLike = {
    interactions: {
      create: async (params) => {
        const model = String(params.model);
        attemptedRound1.push(model);
        if (model !== 'gemini-3.5-flash-lite') {
          const e = new Error('429 RESOURCE_EXHAUSTED quota exceeded') as Error & { status?: number };
          e.status = 429;
          throw e;
        }
        return { output_text: sampleReportJson() };
      },
    },
  };

  const t0 = 1_750_000_000_000;
  const store = createInitialMt5ResearchStore(t0);
  const state = createInitialMt5Ledger();

  // Round 1: helium/hydrogen/3.8/3.6 hit temporary 429 -> falls back temporarily to 3.5-flash-lite
  const r1 = await runMt5GeminiResearchReport({
    store,
    trigger: 'MANUAL_UI',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], []),
    zeroKeyIntel: null,
    macro: { vix: 20, dxyChangePct: 0, blackoutActive: false, blackoutReasonTh: '' },
    nowMs: t0,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockClient1,
  });

  assert.equal(r1.ok, true);
  assert.equal(r1.report?.modelUsed, 'gemini-3.5-flash-lite');
  assert.deepEqual(attemptedRound1, [
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
  ]);

  // Round 2 (5 min later, while helium is STILL in 30m cooldown): skips cooled-down models, uses 3.5-flash-lite temporarily
  const attemptedRound2: string[] = [];
  const mockClientOk: InteractionsClientLike = {
    interactions: {
      create: async (params) => {
        attemptedRound2.push(String(params.model));
        return { output_text: sampleReportJson() };
      },
    },
  };
  const r2 = await runMt5GeminiResearchReport({
    store: r1.nextStore,
    trigger: 'MANUAL_UI',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], []),
    zeroKeyIntel: null,
    macro: { vix: 20, dxyChangePct: 0, blackoutActive: false, blackoutReasonTh: '' },
    nowMs: t0 + 5 * 60_000,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockClientOk,
  });
  assert.equal(r2.ok, true);
  assert.deepEqual(attemptedRound2, ['gemini-3.5-flash-lite']);

  // Round 3 (31 min later, AFTER 30m cooldown expired): MUST automatically jump BACK to #1 strongest gemini-helium!
  const attemptedRound3: string[] = [];
  const mockClientJumpBack: InteractionsClientLike = {
    interactions: {
      create: async (params) => {
        attemptedRound3.push(String(params.model));
        return { output_text: sampleReportJson() };
      },
    },
  };
  const r3 = await runMt5GeminiResearchReport({
    store: r2.nextStore,
    trigger: 'AUTO_DAEMON',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], []),
    zeroKeyIntel: null,
    macro: { vix: 20, dxyChangePct: 0, blackoutActive: false, blackoutReasonTh: '' },
    nowMs: t0 + 36 * 60_000,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockClientJumpBack,
  });
  assert.equal(r3.ok, true);
  assert.deepEqual(attemptedRound3, ['gemini-helium']);
  assert.equal(r3.report?.modelUsed, 'gemini-helium');
});

test('computeWindowGroundTruthAudit calculates exact zero-drift 7D / 30D / 60D stats directly from raw tickets', () => {
  const nowMs = Date.parse('2027-01-01T00:00:00.000Z');
  const state = createInitialMt5Ledger();
  state.closedTickets = [
    // Inside 7D window (win +250, +2.5R)
    makeClosedTicket({
      id: 't_3d',
      symbol: 'XAUUSD',
      experimentId: 'EXP_STRUCTURE_PULLBACK',
      closedAt: '2026-12-29T12:00:00.000Z',
      status: 'HIT_TP',
      realizedPnlUsd: 250,
      rMultiple: 2.5,
      holdHours: 14,
    }),
    // Inside 7D window (fast SL -100, -1R, 1.2h)
    makeClosedTicket({
      id: 't_2d',
      symbol: 'BTCUSD',
      experimentId: 'EXP_ORDERFLOW_BREAKOUT',
      closedAt: '2026-12-30T12:00:00.000Z',
      status: 'HIT_SL',
      realizedPnlUsd: -100,
      rMultiple: -1,
      holdHours: 1.2,
    }),
    // Inside 30D window (outside 7D): win +300, +3R
    makeClosedTicket({
      id: 't_20d',
      symbol: 'US30',
      experimentId: 'EXP_RR_ASYMMETRY_3R',
      closedAt: '2026-12-12T12:00:00.000Z',
      status: 'HIT_TP',
      realizedPnlUsd: 300,
      rMultiple: 3.0,
      holdHours: 24,
    }),
    // Inside 60D window (outside 30D): loss -100, -1R
    makeClosedTicket({
      id: 't_45d',
      symbol: 'EURUSD',
      experimentId: 'EXP_MACRO_CONFLUENCE',
      openedAt: '2026-11-16T00:00:00.000Z',
      closedAt: '2026-11-17T12:00:00.000Z',
      status: 'HIT_SL',
      realizedPnlUsd: -100,
      rMultiple: -1.0,
      holdHours: 6,
    }),
  ];

  const summary = summarizeMt5Performance(state);

  const audit7d = computeWindowGroundTruthAudit({ state, summary, horizon: 'WEEKLY_7D', nowMs });
  assert.equal(audit7d.closedCount, 2);
  assert.equal(audit7d.wins, 1);
  assert.equal(audit7d.losses, 1);
  assert.equal(audit7d.winRatePct, 50);
  assert.equal(audit7d.netPnlUsd, 150);
  assert.equal(audit7d.profitFactor, 2.5);
  assert.equal(audit7d.fastSlCount, 1);
  assert.equal(audit7d.avgRMultiple, 0.75);

  const audit30d = computeWindowGroundTruthAudit({ state, summary, horizon: 'MONTHLY_30D', nowMs });
  assert.equal(audit30d.closedCount, 3);
  assert.equal(audit30d.wins, 2);
  assert.equal(audit30d.netPnlUsd, 450);

  const audit60d = computeWindowGroundTruthAudit({ state, summary, horizon: 'BIMONTHLY_60D', nowMs });
  assert.equal(audit60d.closedCount, 4);
  assert.equal(audit60d.wins, 2);
  assert.equal(audit60d.losses, 2);
  assert.equal(audit60d.netPnlUsd, 350);
  assert.equal(audit60d.profitFactor, 2.75);
});

test('periodic rollups trigger automatically at 7D / 30D / 60D and archive permanently into store.rollups with groundTruthAudit', async () => {
  const nowMs = Date.parse('2027-01-01T00:00:00.000Z');
  const state = createInitialMt5Ledger();
  // Earliest ticket opened 65 days ago -> 60D, 30D, 7D are all due; priority picks BIMONTHLY_60D first
  state.closedTickets = [
    makeClosedTicket({
      id: 't1',
      openedAt: new Date(nowMs - 65 * 86_400_000).toISOString(),
      closedAt: new Date(nowMs - 5 * 86_400_000).toISOString(),
      realizedPnlUsd: 200,
      rMultiple: 2.0,
    }),
  ];
  const store = createInitialMt5ResearchStore(nowMs);

  assert.equal(getDueRollupHorizon(store, state, nowMs), 'BIMONTHLY_60D');
  const schedules = buildRollupScheduleStatus(store, state, nowMs);
  assert.equal(schedules.length, 3);
  assert.equal(schedules.every((s) => s.isDueNow), true);

  let capturedPrompt = '';
  const mockClient: InteractionsClientLike = {
    interactions: {
      create: async (params) => {
        capturedPrompt = String(params.input || '');
        return { output_text: sampleReportJson() };
      },
    },
  };

  const res = await runMt5GeminiResearchReport({
    store,
    trigger: 'AUTO_DAEMON',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], state.closedTickets),
    zeroKeyIntel: null,
    macro: { vix: 19, dxyChangePct: -0.2, blackoutActive: false, blackoutReasonTh: '' },
    nowMs,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockClient,
  });

  assert.equal(res.ok, true);
  assert.equal(res.horizon, 'BIMONTHLY_60D');
  assert.equal(res.report?.horizon, 'BIMONTHLY_60D');
  assert.equal(res.report?.groundTruthAudit?.windowDays, 60);
  assert.equal(res.report?.groundTruthAudit?.netPnlUsd, 200);
  assert.ok(res.report?.detailedAuditTh && res.report.detailedAuditTh.length > 20);
  assert.ok(capturedPrompt.includes('ตัวเลข Ground-Truth'));
  assert.equal(res.nextStore.rollups.length, 1);
  assert.equal(res.nextStore.reports.length, 0);
  assert.equal(res.nextStore.quota.lastRollupAtMs?.BIMONTHLY_60D, nowMs);
  // Next due horizon drops down to MONTHLY_30D
  assert.equal(getDueRollupHorizon(res.nextStore, state, nowMs), 'MONTHLY_30D');
});

test('falls back all the way down to gemma-4 via models.generateContent and extracts prose-wrapped JSON', async () => {
  const genContentAttempted: string[] = [];
  const mockClient: InteractionsClientLike = {
    interactions: {
      create: async () => {
        const e = new Error('429 RESOURCE_EXHAUSTED') as Error & { status?: number };
        e.status = 429;
        throw e;
      },
    },
    models: {
      generateContent: async (params) => {
        genContentAttempted.push(params.model);
        if (params.model !== 'gemma-4') {
          const e = new Error('429 RESOURCE_EXHAUSTED') as Error & { status?: number };
          e.status = 429;
          throw e;
        }
        return {
          text: `นี่คือผลวิเคราะห์:\n\`\`\`json\n${sampleReportJson()}\n\`\`\``,
        };
      },
    },
  };

  const nowMs = 1_750_000_200_000;
  const store = createInitialMt5ResearchStore(nowMs);
  const state = createInitialMt5Ledger();
  const res = await runMt5GeminiResearchReport({
    store,
    trigger: 'MANUAL_UI',
    horizon: 'WEEKLY_7D',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], []),
    zeroKeyIntel: null,
    macro: { vix: 22, dxyChangePct: 0.2, blackoutActive: false, blackoutReasonTh: '' },
    nowMs,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockClient,
  });

  assert.equal(res.ok, true);
  assert.equal(res.report?.modelUsed, 'gemma-4');
  assert.equal(res.report?.transportUsed, 'generateContent');
  assert.equal(res.report?.horizon, 'WEEKLY_7D');
  assert.equal(res.nextStore.rollups.length, 1);
  assert.ok(genContentAttempted.includes('gemma-4'));
  assert.ok(parseReportJson(`prefix ${sampleReportJson()} suffix`) !== null);
});

test('probeFreeTierGeminiKey auto-discovers key models strongest-first and excludes paid/deprecated models', async () => {
  const mockClient: InteractionsClientLike = {
    models: {
      list: async () => ({
        async *[Symbol.asyncIterator]() {
          yield { name: 'models/gemini-4-neon', supportedGenerationMethods: ['generateContent'] };
          yield { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] };
          yield { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] };
          yield { name: 'models/gemma-4', supportedGenerationMethods: ['generateContent'] };
          yield { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'] };
        },
      }),
    },
  };

  const nowMs = 1_750_000_300_000;
  const store = createInitialMt5ResearchStore(nowMs);
  const probe = await probeFreeTierGeminiKey({
    store,
    nowMs,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockClient,
  });

  assert.equal(probe.ok, true);
  assert.deepEqual(probe.discoveredFreeModels, [
    'gemini-3.5-flash-lite',
    'gemini-3-flash-preview',
    'gemma-4',
  ]);
  const poolStatus = buildMt5ModelPoolStatus(probe.nextStore.quota, nowMs);
  assert.equal(poolStatus[0].model, 'gemini-helium');
  assert.equal(poolStatus[0].state, 'PRIMARY_NEXT');
  assert.ok(buildOrderedFreeTierCandidates(probe.nextStore.quota, nowMs).includes('gemini-3-flash-preview'));
});

test('returns honest NO_API_KEY and enforces global 15m cooldown only when all 8 free models fail with 429', async () => {
  const nowMs = 1_750_000_400_000;
  const store = createInitialMt5ResearchStore(nowMs);
  const state = createInitialMt5Ledger();

  const noKeyRes = await runMt5GeminiResearchReport({
    store,
    trigger: 'MANUAL_UI',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], []),
    zeroKeyIntel: null,
    macro: { vix: 20, dxyChangePct: 0, blackoutActive: false, blackoutReasonTh: '' },
    apiKeyOverride: null,
  });
  assert.equal(noKeyRes.ok, false);
  assert.equal(noKeyRes.reasonCode, 'NO_API_KEY');

  const mockAll429: InteractionsClientLike = {
    interactions: {
      create: async () => {
        const e = new Error('429 RESOURCE_EXHAUSTED') as Error & { status?: number };
        e.status = 429;
        throw e;
      },
    },
    models: {
      generateContent: async () => {
        const e = new Error('429 RESOURCE_EXHAUSTED') as Error & { status?: number };
        e.status = 429;
        throw e;
      },
    },
  };
  const allFail = await runMt5GeminiResearchReport({
    store,
    trigger: 'AUTO_DAEMON',
    state,
    summary: summarizeMt5Performance(state),
    experimentsLeaderboard: summarizeExperimentsLeaderboard([], []),
    zeroKeyIntel: null,
    macro: { vix: 21, dxyChangePct: 0, blackoutActive: false, blackoutReasonTh: '' },
    nowMs,
    apiKeyOverride: 'test_free_key',
    clientOverride: mockAll429,
  });
  assert.equal(allFail.ok, false);
  assert.equal(allFail.attemptedModels?.length, 8);
  assert.ok(allFail.nextStore.quota.cooldownUntilMs >= nowMs + 14 * 60_000);
  assert.equal(checkGeminiQuotaGate(allFail.nextStore, 'MANUAL_UI', nowMs + 60_000).reasonCode, 'CIRCUIT_BREAKER_COOLDOWN');
});
