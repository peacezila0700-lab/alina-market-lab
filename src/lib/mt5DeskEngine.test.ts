import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMt5MarketRegime,
  classifyMt5MarketSession,
  closeMt5TicketManually,
  computeMt5LotSizing,
  computeMt5PnlUsd,
  createInitialMt5Ledger,
  evaluateMt5Tickets,
  formatMt5CopyTicket,
  generateMt5PlaybookCandidates,
  parseGeminiTicketText,
  summarizeMt5Performance,
  type Mt5Ticket,
} from './mt5DeskEngine.ts';

test('computeMt5LotSizing calculates exact XAUUSD lot size for 1% risk on $10,000', () => {
  // Entry 3000, SL 2990 => SL distance = $10 + $0.30 spread = $10.30 * 100 oz = $1,030 per 1.00 lot
  // 1% of $10,000 = $100 => $100 / $1,030 = 0.09708 => floors to 0.09 lot
  const res = computeMt5LotSizing({
    symbol: 'XAUUSD',
    side: 'BUY',
    entryPrice: 3000,
    stopLoss: 2990,
    takeProfit: 3025,
    balanceUsd: 10000,
    riskPct: 1,
  });

  assert.equal(res.valid, true);
  assert.equal(res.lots, 0.09);
  assert.ok(res.actualRiskUsd <= 100 && res.actualRiskUsd >= 90);
  assert.ok(res.rrRatio >= 2.3);
  assert.equal(res.errorTh, null);
});

test('computeMt5LotSizing calculates USDJPY and EURUSD accurately with quote currency conversion', () => {
  const eur = computeMt5LotSizing({
    symbol: 'EURUSD',
    side: 'SELL',
    entryPrice: 1.1,
    stopLoss: 1.102,
    takeProfit: 1.095,
    balanceUsd: 10000,
    riskPct: 1,
  });
  // SL distance = 0.0020 + 0.00012 = 0.00212 * 100,000 = $212 per 1.00 lot => $100/212 = 0.471 => 0.47 lot
  assert.equal(eur.valid, true);
  assert.equal(eur.lots, 0.47);
  assert.ok(eur.rrRatio >= 2.2);

  const jpy = computeMt5LotSizing({
    symbol: 'USDJPY',
    side: 'BUY',
    entryPrice: 150.0,
    stopLoss: 149.5,
    takeProfit: 151.2,
    balanceUsd: 10000,
    riskPct: 1,
  });
  // SL distance = 0.50 + 0.015 = 0.515 * 100,000 / 149.5 = ~$344.48 per 1.00 lot => 0.29 lot
  assert.equal(jpy.valid, true);
  assert.equal(jpy.lots, 0.29);
  assert.ok(jpy.rrRatio >= 2.1);
});

test('computeMt5LotSizing rejects inverted SL/TP', () => {
  const badBuy = computeMt5LotSizing({
    symbol: 'BTCUSD',
    side: 'BUY',
    entryPrice: 90000,
    stopLoss: 91000,
    takeProfit: 95000,
    balanceUsd: 10000,
    riskPct: 1,
  });
  assert.equal(badBuy.valid, false);
  assert.ok(badBuy.errorTh?.includes('Stop Loss'));
});

test('parseGeminiTicketText extracts Thai and English Gemini trade tickets cleanly', () => {
  const parsedEn = parseGeminiTicketText(
    'BUY XAUUSD Entry 3,620.50 SL 3,590 TP 3,685 Reason: Uptrend pullback to 20D support',
  );
  assert.equal(parsedEn.ok, true);
  assert.equal(parsedEn.symbol, 'XAUUSD');
  assert.equal(parsedEn.side, 'BUY');
  assert.equal(parsedEn.entryPrice, 3620.5);
  assert.equal(parsedEn.stopLoss, 3590);
  assert.equal(parsedEn.takeProfit, 3685);

  const parsedTh = parseGeminiTicketText(
    'สินทรัพย์: ทองคำ\nทิศทาง: SELL\nจุดเข้า: 3650\nตัดขาดทุน: 3675\nเป้าหมาย: 3590\nเหตุผล: ชนแนวต้านสวิงเดิมพร้อม DXY แข็งค่า',
  );
  assert.equal(parsedTh.ok, true);
  assert.equal(parsedTh.symbol, 'XAUUSD');
  assert.equal(parsedTh.side, 'SELL');
  assert.equal(parsedTh.stopLoss, 3675);
  assert.equal(parsedTh.takeProfit, 3590);
  assert.ok(parsedTh.thesisTh?.includes('DXY'));

  const ticketStr = formatMt5CopyTicket({
    symbol: 'XAUUSD',
    side: 'BUY',
    entryPrice: 3620.5,
    stopLoss: 3590,
    takeProfit: 3685,
    lots: 0.03,
    riskUsd: 92.4,
    rrRatio: 2.1,
  });
  assert.ok(ticketStr.includes('BUY XAUUSD'));
  assert.ok(ticketStr.includes('0.03 Lot'));
});

test('evaluateMt5Tickets automatically settles HIT_TP and HIT_SL and records reflection lessons', () => {
  const initial = createInitialMt5Ledger('2027-01-01T00:00:00.000Z');
  const winTicket: Mt5Ticket = {
    id: 'mt5-1',
    symbol: 'XAUUSD',
    side: 'BUY',
    status: 'OPEN',
    source: 'PLAYBOOK_SCOUT',
    setupTypeTh: 'ย่อรับตามเทรนด์ขาขึ้น',
    thesisTh: 'ยืนเหนือแนวรับ 20 วัน',
    invalidationTh: 'หลุด 2980',
    entryPrice: 3000,
    stopLoss: 2980,
    takeProfit: 3045,
    lots: 0.05,
    riskPct: 1,
    riskUsd: 101.5,
    plannedRr: 2.2,
    openedAt: '2027-01-01T00:00:00.000Z',
    currentPrice: 3000,
    unrealizedPnlUsd: 0,
  };
  const lossTicket: Mt5Ticket = {
    id: 'mt5-2',
    symbol: 'BTCUSD',
    side: 'SELL',
    status: 'OPEN',
    source: 'MANUAL',
    setupTypeTh: 'เด้งขายตามเทรนด์ขาลง',
    thesisTh: 'ชนแนวต้าน',
    invalidationTh: 'ทะลุ 92000',
    entryPrice: 90000,
    stopLoss: 92000,
    takeProfit: 85000,
    lots: 0.05,
    riskPct: 1,
    riskUsd: 101.25,
    plannedRr: 2.46,
    openedAt: '2027-01-01T03:00:00.000Z',
    currentPrice: 90000,
    unrealizedPnlUsd: 0,
  };

  const stateWithOpen = { ...initial, openTickets: [winTicket, lossTicket] };
  const { nextState, settledTickets } = evaluateMt5Tickets(
    stateWithOpen,
    {
      XAUUSD: { price: 3050 },
      BTCUSD: { price: 92500 },
    },
    '2027-01-01T04:00:00.000Z',
  );

  assert.equal(settledTickets.length, 2);
  assert.equal(nextState.openTickets.length, 0);
  assert.equal(nextState.closedTickets.length, 2);
  const settledGold = settledTickets.find((t) => t.id === 'mt5-1')!;
  const settledBtc = settledTickets.find((t) => t.id === 'mt5-2')!;
  assert.equal(settledGold.status, 'HIT_TP');
  assert.ok((settledGold.realizedPnlUsd ?? 0) > 200);
  assert.equal(settledBtc.status, 'HIT_SL');
  assert.ok((settledBtc.realizedPnlUsd ?? 0) < -95);
  assert.ok(settledBtc.lessonTh?.includes('โดน SL เร็วมาก'));

  const summary = summarizeMt5Performance(nextState);
  assert.equal(summary.totalClosed, 2);
  assert.equal(summary.wins, 1);
  assert.equal(summary.losses, 1);
  assert.equal(summary.winRatePct, 50);
  assert.ok((summary.profitFactor ?? 0) > 2);
  assert.ok(summary.reflectionForGeminiTh.includes('บัญชีซ้อม MT5'));

  // Also test manual close
  const stateForManual = { ...initial, openTickets: [winTicket] };
  const manualRes = closeMt5TicketManually(stateForManual, 'mt5-1', 3020, 'เก็บกำไรบางส่วนก่อนข่าว');
  assert.equal(manualRes.closedTicket?.status, 'MANUAL_CLOSE');
  assert.equal(
    manualRes.closedTicket?.realizedPnlUsd,
    computeMt5PnlUsd('XAUUSD', 'BUY', 3000, 3020, 0.05),
  );
});

test('generateMt5PlaybookCandidates enforces R:R >= 2.0 and blocks trades during macro blackout / VIX crisis', () => {
  const normalCandidates = generateMt5PlaybookCandidates({
    structures: [
      {
        symbol: 'XAUUSD',
        livePrice: 3020,
        change24hPct: -0.4,
        high20d: 3100,
        low20d: 2920,
        ret5dPct: -0.5,
        ret20dPct: 4.5,
        avgDailyRangePct: 1.4,
      },
      {
        symbol: 'EURUSD',
        livePrice: 1.075,
        change24hPct: 0.2,
        high20d: 1.095,
        low20d: 1.055,
        ret5dPct: 0.4,
        ret20dPct: -2.2,
        avgDailyRangePct: 0.65,
      },
    ],
    vix: 17.5,
    fearGreedValue: 48,
    dxyChangePct: -0.1,
    blackoutActive: false,
  });

  const gold = normalCandidates.find((c) => c.symbol === 'XAUUSD')!;
  assert.equal(gold.action, 'BUY');
  assert.ok(gold.rrRatio >= 2.0);
  assert.ok(gold.stopLoss < gold.entryPrice);
  assert.ok(gold.takeProfit > gold.entryPrice);

  const crisisCandidates = generateMt5PlaybookCandidates({
    structures: [
      {
        symbol: 'XAUUSD',
        livePrice: 3020,
        change24hPct: -0.4,
        high20d: 3100,
        low20d: 2920,
        ret5dPct: -0.5,
        ret20dPct: 4.5,
        avgDailyRangePct: 1.4,
      },
    ],
    vix: 34.2,
    fearGreedValue: 18,
    dxyChangePct: 0.5,
    blackoutActive: false,
  });
  assert.equal(crisisCandidates[0].action, 'WAIT');
  assert.ok(crisisCandidates[0].thesisTh.includes('VIX'));
});

test('classifyMt5MarketSession and classifyMt5MarketRegime map UTC sessions and market regimes accurately', () => {
  assert.equal(classifyMt5MarketSession('2027-01-01T03:00:00.000Z'), 'ASIA');
  assert.equal(classifyMt5MarketSession('2027-01-01T09:00:00.000Z'), 'LONDON');
  assert.equal(classifyMt5MarketSession('2027-01-01T14:30:00.000Z'), 'NY_OVERLAP');
  assert.equal(classifyMt5MarketSession('2027-01-01T20:00:00.000Z'), 'NY_LATE');

  assert.equal(classifyMt5MarketRegime({ vix: 28, return20dPct: 5, return5dPct: 1 }), 'HIGH_VOL_STRESS');
  assert.equal(classifyMt5MarketRegime({ vix: 16, return20dPct: 4.1, return5dPct: 1.2, avgDailyRangePct: 1.2 }), 'TREND_UP');
  assert.equal(classifyMt5MarketRegime({ vix: 18, return20dPct: -3.5, return5dPct: -0.9, avgDailyRangePct: 1.1 }), 'TREND_DOWN');
  assert.equal(classifyMt5MarketRegime({ vix: 15, return20dPct: 0.4, return5dPct: -0.1, avgDailyRangePct: 0.9 }), 'SIDEWAYS_CHOP');
});

test('evaluateMt5Tickets executes BE_AND_TRAIL, TIME_STOP_48H, MFE tracking, and 24h post-close shadow runner leak detection', () => {
  const initial = createInitialMt5Ledger('2027-01-01T00:00:00.000Z');
  const beTicket: Mt5Ticket = {
    id: 'be-1',
    symbol: 'XAUUSD',
    side: 'BUY',
    status: 'OPEN',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'BE & Trail',
    thesisTh: 'test',
    invalidationTh: 'test',
    entryPrice: 3000,
    stopLoss: 2980,
    initialStopLoss: 2980,
    takeProfit: 3060,
    lots: 0.05,
    riskPct: 1,
    riskUsd: 100,
    plannedRr: 3.0,
    openedAt: '2027-01-01T00:00:00.000Z',
    currentPrice: 3000,
    unrealizedPnlUsd: 0,
    managementPolicy: 'BE_AND_TRAIL',
    beTriggerR: 1.0,
    trailTriggerR: 1.8,
    trailLockR: 0.8,
  };

  const tsTicket: Mt5Ticket = {
    id: 'ts-1',
    symbol: 'EURUSD',
    side: 'BUY',
    status: 'OPEN',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'Time-Stop',
    thesisTh: 'test',
    invalidationTh: 'test',
    entryPrice: 1.1,
    stopLoss: 1.095,
    initialStopLoss: 1.095,
    takeProfit: 1.112,
    lots: 0.2,
    riskPct: 1,
    riskUsd: 100,
    plannedRr: 2.4,
    openedAt: '2027-01-01T00:00:00.000Z',
    currentPrice: 1.1,
    unrealizedPnlUsd: 0,
    managementPolicy: 'TIME_STOP_48H',
    timeStopHours: 48,
  };

  // Step 1: Gold moves to +1.1R (3022) => SL moves to Breakeven (~3000+), MFE >= 1.1
  const step1 = evaluateMt5Tickets(
    { ...initial, openTickets: [beTicket, tsTicket] },
    { XAUUSD: { price: 3022 }, EURUSD: { price: 1.1005 } },
    '2027-01-01T05:00:00.000Z',
  );
  const goldAfterBe = step1.nextState.openTickets.find((t) => t.id === 'be-1')!;
  assert.ok(goldAfterBe.beMovedAt, 'BE should trigger once gold reaches +1.0R');
  assert.ok(goldAfterBe.stopLoss >= 3000, 'SL should move to or above entry');
  assert.ok((goldAfterBe.maxFavorableR ?? 0) >= 1.05);

  // Step 2: Gold moves to +2.0R (3040) => Trail locks +0.8R (~3016)
  const step2 = evaluateMt5Tickets(
    step1.nextState,
    { XAUUSD: { price: 3040 }, EURUSD: { price: 1.1005 } },
    '2027-01-01T10:00:00.000Z',
  );
  const goldAfterTrail = step2.nextState.openTickets.find((t) => t.id === 'be-1')!;
  assert.ok((goldAfterTrail.trailMoveCount ?? 0) >= 1);
  assert.ok(goldAfterTrail.stopLoss >= 3015, `Trail SL should lock >= 3015, got ${goldAfterTrail.stopLoss}`);

  // Step 3: 50 hours later, EURUSD is still stagnant (+0.1R) => TIME_STOP triggers; Gold hits TP (3062)
  const step3 = evaluateMt5Tickets(
    step2.nextState,
    { XAUUSD: { price: 3062 }, EURUSD: { price: 1.1005 } },
    '2027-01-03T02:00:00.000Z',
  );
  assert.equal(step3.settledTickets.length, 2);
  const closedTs = step3.nextState.closedTickets.find((t) => t.id === 'ts-1')!;
  const closedGold = step3.nextState.closedTickets.find((t) => t.id === 'be-1')!;
  assert.equal(closedTs.status, 'TIME_STOP');
  assert.equal(closedGold.status, 'HIT_TP');

  // Step 4: Within 24h after close, Gold keeps running to 3090 (+4.5R vs realized ~3.0R) => records postCloseMaxR & leftOnTableR!
  const step4 = evaluateMt5Tickets(
    step3.nextState,
    { XAUUSD: { price: 3090 }, EURUSD: { price: 1.108 } },
    '2027-01-03T08:00:00.000Z',
  );
  const trackedGold = step4.nextState.closedTickets.find((t) => t.id === 'be-1')!;
  const trackedTs = step4.nextState.closedTickets.find((t) => t.id === 'ts-1')!;
  assert.ok((trackedGold.postCloseMaxR ?? 0) >= 4.4, `Expected postCloseMaxR >= 4.4, got ${trackedGold.postCloseMaxR}`);
  assert.ok((trackedGold.leftOnTableR ?? 0) >= 1.2, `Expected leftOnTableR >= 1.2, got ${trackedGold.leftOnTableR}`);
  assert.ok((trackedTs.postCloseMaxR ?? 0) >= 1.5, `Expected EURUSD post-close breakout >= 1.5R, got ${trackedTs.postCloseMaxR}`);
});

test('Phase 1 Execution Realism: Wednesday 3x swap, dynamic slippage, Partial TP 50% + Chandelier ATR, Kill-Switch & Weekend Flatten', () => {
  const initial = createInitialMt5Ledger('2026-07-08T10:00:00.000Z'); // Wednesday

  // 1) Wednesday 22:00 UTC Rollover accrues 3x triple swap on XAUUSD BUY
  const swapTicket: Mt5Ticket = {
    id: 'swap-wed',
    symbol: 'XAUUSD',
    side: 'BUY',
    status: 'OPEN',
    source: 'EXPERIMENT_LAB',
    setupTypeTh: 'Partial Chandelier',
    thesisTh: 'test',
    invalidationTh: 'test',
    entryPrice: 3000,
    stopLoss: 2980,
    initialStopLoss: 2980,
    takeProfit: 3060,
    lots: 0.1,
    riskPct: 1,
    riskUsd: 200,
    plannedRr: 3.0,
    openedAt: '2026-07-08T10:00:00.000Z', // Wed
    currentPrice: 3000,
    unrealizedPnlUsd: 0,
    managementPolicy: 'PARTIAL_TP_CHANDELIER',
    partialTpTriggerR: 1.25,
    chandelierAtrMult: 2.0,
    atrAtEntry: 12,
  };

  // Price jumps to +1.35R (3027) on Thursday 01:00 UTC => crosses Wed 22:00 UTC (3x swap!) AND triggers 50% Partial TP + Chandelier ATR Trail
  const step1 = evaluateMt5Tickets(
    { ...initial, openTickets: [swapTicket] },
    { XAUUSD: { price: 3027 } },
    '2026-07-09T01:00:00.000Z',
  );
  const openAfter = step1.nextState.openTickets[0];
  assert.ok((openAfter.rolloverNights ?? 0) >= 1, 'Wednesday rollover should record swap rollover nights');
  assert.ok((openAfter.accruedSwapUsd ?? 0) < 0, 'XAUUSD BUY overnight swap should be negative carry');
  assert.equal(openAfter.partialTpDone, true, 'Partial TP 50% should trigger at >= +1.25R');
  assert.equal(openAfter.lots, 0.05, 'Remaining lots should halve to 0.05 after 50% scale-out');
  assert.ok((openAfter.partialRealizedPnlUsd ?? 0) > 100, 'Partial realized profit should be booked into balance');
  assert.ok(openAfter.stopLoss >= 3000, 'Stop loss should move at least to breakeven after partial TP');
  assert.ok((step1.nextState.equityHistory?.length ?? 0) >= 2, 'Equity history should append snapshot');

  // 2) Weekend Flatten closes non-crypto open ticket on Friday >= 20:45 UTC
  const friState = {
    ...step1.nextState,
    weekendFlattenEnabled: true,
  };
  const stepFri = evaluateMt5Tickets(
    friState,
    { XAUUSD: { price: 3032 } },
    '2026-07-10T21:00:00.000Z', // Friday 21:00 UTC
  );
  assert.equal(stepFri.settledTickets.length, 1);
  assert.equal(stepFri.settledTickets[0].status, 'WEEKEND_FLATTEN');
  assert.ok((stepFri.settledTickets[0].realizedPnlUsd ?? 0) > 0);

  // 3) Daily Loss Kill-Switch locks trading when daily DD >= 4.0%
  const bruisedLedger = {
    ...createInitialMt5Ledger('2026-07-10T00:00:00.000Z'),
    balanceUsd: 9550, // -4.5% daily drawdown from $10,000
    dailyStartEquityUsd: 10000,
    dailyStartDateUtc: '2026-07-10',
  };
  const ksEval = evaluateMt5Tickets(bruisedLedger, {}, '2026-07-10T12:00:00.000Z');
  assert.equal(ksEval.nextState.killSwitchLocked, true);
  const perf = summarizeMt5Performance(ksEval.nextState);
  assert.equal(perf.killSwitchStatus, 'HARD_LOCKED');
});

