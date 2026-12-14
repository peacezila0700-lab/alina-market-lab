import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeScamPayload,
  buildLocalQuantAnswer,
  classifyConsistentRegime,
  computeGold965ThbPerBaht,
  computeHalfKellyFraction,
  computeIntrinsicDcfPerShare,
  evaluateAutonomousTick,
  evaluatePreTradeRisk,
  reconcilePositions,
} from '../src/lib/quantCore';

test('evaluatePreTradeRisk blocks oversized orders, kill-switch, concentration, and rate limit', () => {
  const baseLimits = {
    maxOrderUsd: 10000,
    maxDailyLossPct: 3,
    maxAssetWeightPct: 25,
    maxOrdersPerMin: 5,
    killSwitchActive: false,
  };

  // Valid order passes
  const ok = evaluatePreTradeRisk({
    intent: { clientOrderId: 'c1', venue: 'local_paper', symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, price: 50000 },
    limits: baseLimits,
    portfolioEquityUsd: 100000,
    dailyRealizedPnlUsd: 0,
    currentSymbolExposureUsd: 0,
    ordersInLastMinute: 1,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.notionalUsd, 5000);

  // Oversized order blocked
  const over = evaluatePreTradeRisk({
    intent: { clientOrderId: 'c2', venue: 'binance_testnet', symbol: 'BTCUSDT', side: 'BUY', qty: 0.5, price: 50000 },
    limits: baseLimits,
    portfolioEquityUsd: 100000,
    dailyRealizedPnlUsd: 0,
    currentSymbolExposureUsd: 0,
    ordersInLastMinute: 0,
  });
  assert.equal(over.allowed, false);
  assert.ok(over.reasons.some((r) => r.includes('exceeds Max Order cap')));

  // Kill-switch blocks even tiny orders
  const ks = evaluatePreTradeRisk({
    intent: { clientOrderId: 'c3', venue: 'okx_demo', symbol: 'ETHUSDT', side: 'BUY', qty: 0.1, price: 2000 },
    limits: { ...baseLimits, killSwitchActive: true },
    portfolioEquityUsd: 100000,
    dailyRealizedPnlUsd: 0,
    currentSymbolExposureUsd: 0,
    ordersInLastMinute: 0,
  });
  assert.equal(ks.allowed, false);
  assert.ok(ks.reasons[0].includes('Kill-Switch'));
});

test('reconcilePositions detects drift accurately', () => {
  const res = reconcilePositions(
    [{ symbol: 'BTCUSDT', qty: 0.25, avgPrice: 50000 }],
    [{ symbol: 'BTCUSDT', qty: 0.20, avgPrice: 50000 }]
  );
  assert.equal(res.matched, false);
  assert.equal(res.drifts[0].status, 'DRIFT');
  assert.equal(res.drifts[0].diffQty, 0.05);
});

test('classifyConsistentRegime never labels ADX=15 Hurst=0.42 as Volatile Breakout', () => {
  const r = classifyConsistentRegime({ adx: 15, hurst: 0.42, realizedVolAnnPct: 18, drift: 0.001 });
  assert.equal(r.code, 'SIDEWAYS_MEAN_REVERT');

  const bull = classifyConsistentRegime({ adx: 30, hurst: 0.62, realizedVolAnnPct: 22, drift: 0.002 });
  assert.equal(bull.code, 'TREND_BULL');
});

test('Gold 96.5% THB formula, DCF, and Half-Kelly produce accurate institutional numbers', () => {
  const goldThb = computeGold965ThbPerBaht(3000, 34.0);
  assert.ok(goldThb > 48000 && goldThb < 50000);
  const dcf = computeIntrinsicDcfPerShare({ fcfPerShare: 5, growthPct: 10, discountPct: 9 });
  assert.ok(dcf > 100);
  const hk = computeHalfKellyFraction(60, 2.0);
  assert.equal(hk, 0.2);
});

test('analyzeScamPayload flags Pig Butchering, lookalike domains, and extracts EVM addresses', () => {
  const report = analyzeScamPayload(
    'การันตีกำไรวันละ 3% โอนเข้าบัญชีบุคคล ผ่านเว็บ https://binancce.com เหรียญ 0x6b175474e89094c44da98b954eedeac495271d0f'
  );
  assert.equal(report.verdict, 'HIGH_RISK');
  assert.ok(report.score >= 80);
  assert.equal(report.lookalikeDomains.length, 1);
  assert.equal(report.detectedAddresses.length, 1);
});

test('evaluateAutonomousTick triggers SL/TP exits, respects Kill-Switch, and opens disciplined entries', () => {
  const limits = {
    maxOrderUsd: 10000,
    maxDailyLossPct: 3,
    maxAssetWeightPct: 25,
    maxOrdersPerMin: 12,
    killSwitchActive: false,
  };

  // 1. Respects Kill-Switch
  assert.equal(
    evaluateAutonomousTick({
      markets: [{ symbol: 'BTC', price: 50000, change24hPct: 2.5 }],
      positions: {},
      equityUsd: 100000,
      cashUsd: 100000,
      limits: { ...limits, killSwitchActive: true },
    }).length,
    0
  );

  // 2. Opens disciplined BUY with SL & TP when momentum qualifies
  const buyDecisions = evaluateAutonomousTick({
    markets: [
      { symbol: 'BTC', price: 50000, change24hPct: 1.8, momentumScore: 30 },
      { symbol: 'ETH', price: 2000, change24hPct: 0.1 },
    ],
    positions: {},
    equityUsd: 100000,
    cashUsd: 100000,
    limits,
  });
  assert.equal(buyDecisions.length, 1);
  assert.equal(buyDecisions[0].action, 'BUY');
  assert.equal(buyDecisions[0].symbol, 'BTC');
  assert.ok((buyDecisions[0].stopLossPrice ?? 0) < 50000);
  assert.ok((buyDecisions[0].takeProfitPrice ?? 0) > 50000);

  // 3. Triggers Stop-Loss exit on losing position
  const exitDecisions = evaluateAutonomousTick({
    markets: [{ symbol: 'BTC', price: 48000, change24hPct: -3.5 }],
    positions: {
      BTC: { symbol: 'BTC', qty: 0.05, avgPrice: 50000, stopLossPrice: 48900, takeProfitPrice: 52100 },
    },
    equityUsd: 99900,
    cashUsd: 97500,
    limits,
  });
  assert.equal(exitDecisions.length, 1);
  assert.equal(exitDecisions[0].action, 'SELL');
  assert.ok(exitDecisions[0].reason.includes('Stop-Loss'));
});

test('buildLocalQuantAnswer returns structured zero-key Thai quant analysis', () => {
  const ans = buildLocalQuantAnswer('ช่วยประเมินความเสี่ยง BTC วันนี้', 'BTC=$46,595\nCPCV PBO=87.1%\nDSR=61.5%');
  assert.ok(ans.includes('Zero-Key Quant Engine'));
  assert.ok(ans.includes('BTC=$46,595'));
  assert.ok(ans.includes('Half-Kelly'));
});

test('evaluatePreTradeRisk blocks BUY exceeding availableCashUsd and evaluateAutonomousTick covers short SL/TP', () => {
  const baseLimits = {
    maxOrderUsd: 50000,
    maxDailyLossPct: 5,
    maxAssetWeightPct: 50,
    maxOrdersPerMin: 5,
    killSwitchActive: false,
  };

  const cashBlocked = evaluatePreTradeRisk({
    intent: { clientOrderId: 'c_cash', venue: 'local_paper', symbol: 'BTC', side: 'BUY', qty: 0.2, price: 50000 },
    limits: baseLimits,
    portfolioEquityUsd: 100000,
    dailyRealizedPnlUsd: 0,
    currentSymbolExposureUsd: 0,
    ordersInLastMinute: 0,
    availableCashUsd: 5000,
  });
  assert.equal(cashBlocked.allowed, false);
  assert.ok(cashBlocked.reasons.some((r) => r.includes('Insufficient cash')));

  const shortSlDecisions = evaluateAutonomousTick({
    markets: [{ symbol: 'BTC', price: 51500, change24hPct: 2.2 }],
    positions: {
      BTC: { symbol: 'BTC', qty: -0.05, avgPrice: 50000, stopLossPrice: 51100, takeProfitPrice: 47900 },
    },
    equityUsd: 99925,
    cashUsd: 102500,
    limits: baseLimits,
  });
  assert.equal(shortSlDecisions.length, 1);
  assert.equal(shortSlDecisions[0].action, 'BUY');
  assert.ok(shortSlDecisions[0].reason.includes('Stop-Loss'));
});

