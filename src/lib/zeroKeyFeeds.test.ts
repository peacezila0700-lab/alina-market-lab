import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFrankfurterFxRates,
  computePaxgGoldIntradayTelemetry,
  evaluateEconomicBlackout,
  evaluateFredMacroGate,
  extractSecRecentFilings,
  parseBinanceAggTrades,
  parseBinanceKlines,
  parseFredCsv,
  parseKrakenXautLastClose,
  parseYahooRssXml,
} from './zeroKeyFeeds.ts';

test('parseFredCsv skips missing dots and computes deltas and CPI YoY accurately', () => {
  const dfiiCsv = [
    'observation_date,DFII10',
    '2026-12-18,2.20',
    '2026-12-19,.',
    '2026-12-22,2.18',
    '2026-12-23,2.15',
    '2026-12-24,2.13',
    '2026-12-26,2.10',
    '2026-12-29,2.07',
  ].join('\n');
  const dfii = parseFredCsv('DFII10', dfiiCsv);
  assert.ok(dfii);
  assert.equal(dfii.latestValue, 2.07);
  assert.equal(dfii.delta5, -0.13);

  const cpiRows = ['observation_date,CPIAUCNS'];
  for (let i = 0; i < 13; i += 1) {
    cpiRows.push(`2026-${String((i % 12) + 1).padStart(2, '0')}-01,${(315 + i * 0.85).toFixed(2)}`);
  }
  const cpi = parseFredCsv('CPIAUCNS', cpiRows.join('\n'));
  assert.ok(cpi);
  assert.ok(cpi.yoyPct !== null && cpi.yoyPct > 3.0 && cpi.yoyPct < 3.5);

  const gate = evaluateFredMacroGate({
    dfii10: dfii,
    dgs10: { id: 'DGS10', latestDate: '2026-12-29', latestValue: 4.47, prevValue: 4.5, delta1: -0.03, delta5: -0.08, yoyPct: null },
    dtwexbgs: { id: 'DTWEXBGS', latestDate: '2026-12-29', latestValue: 118.4, prevValue: 119.0, delta1: -0.6, delta5: -0.8, yoyPct: null },
    cpiaucns: cpi,
  });
  assert.equal(gate.goldMacroBias, 'TAILWIND');
  assert.ok(gate.summaryTh.includes('DFII10'));
});

test('computePaxgGoldIntradayTelemetry measures PAXG vs GC=F basis, 1H structure, and aggTrades buy/sell flow', () => {
  const rawKlines = Array.from({ length: 24 }, (_, i) => [
    1700000000000 + i * 3600000,
    String(3540 + i * 1.5),
    String(3548 + i * 1.5),
    String(3536 + i * 1.5),
    String(3545 + i * 1.5),
    '120',
  ]);
  const klines = parseBinanceKlines(rawKlines);
  assert.equal(klines.length, 24);

  const agg = parseBinanceAggTrades([
    { p: '3580', q: '2.0', m: false, T: 1 }, // taker buy $7160
    { p: '3580', q: '1.5', m: false, T: 2 }, // taker buy $5370
    { p: '3579', q: '0.5', m: true, T: 3 },  // taker sell $1789.5
  ]);
  const xaut = parseKrakenXautLastClose({
    result: { XAUTUSD: [[1, '3570', '3585', '3565', '3578.5', '3575', '10', 5]], last: 1 },
  });
  assert.equal(xaut, 3578.5);

  // Deliberately create >0.7% basis gap vs GC=F to verify basis warning triggers
  const tel = computePaxgGoldIntradayTelemetry(klines, agg, 3620, xaut);
  assert.ok(tel);
  assert.equal(tel.intradayTrend, 'UP_1H');
  assert.ok(tel.takerBuyPct > 80);
  assert.ok(tel.basisUsd !== null && tel.basisUsd < -30);
  assert.ok(tel.basisWarningTh?.includes('Basis PAXG vs GC=F'));
});

test('computeFrankfurterFxRates converts USD base rates into exact MT5 pair quotes', () => {
  const fx = computeFrankfurterFxRates({
    date: '2026-12-30',
    rates: { EUR: 0.9478, GBP: 0.7894, JPY: 157.45, THB: 34.09 },
  });
  assert.ok(fx);
  assert.ok(fx.EURUSD && fx.EURUSD > 1.05 && fx.EURUSD < 1.06);
  assert.ok(fx.GBPUSD && fx.GBPUSD > 1.26 && fx.GBPUSD < 1.27);
  assert.equal(fx.USDJPY, 157.45);
  assert.equal(fx.USDTHB, 34.09);
});

test('evaluateEconomicBlackout locks trading within 45m before High-Impact USD/EUR/GBP/JPY events', () => {
  const nowMs = Date.parse('2027-01-01T13:00:00.000Z');
  const res = evaluateEconomicBlackout(
    [
      { title: 'Non-Farm Employment Change', country: 'USD', impact: 'High', date: '2027-01-01T13:30:00.000Z', forecast: '180K', previous: '175K' },
      { title: 'Minor Speech', country: 'AUD', impact: 'High', date: '2027-01-01T13:10:00.000Z' },
      { title: 'CPI m/m', country: 'USD', impact: 'High', date: '2027-01-02T13:30:00.000Z' },
    ],
    nowMs,
  );
  assert.equal(res.blackoutActive, true);
  assert.ok(res.blackoutReasonTh.includes('Non-Farm'));
  assert.equal(res.upcomingHighImpact.length, 2);
});

test('parseYahooRssXml and extractSecRecentFilings parse live payloads safely', () => {
  const rss = `<rss><channel><item><title><![CDATA[Gold steady as US yields ease]]></title><link>https://example.com/1</link><pubDate>Thu, 01 Jan 2027 06:00:00 GMT</pubDate></item></channel></rss>`;
  const items = parseYahooRssXml(rss);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Gold steady as US yields ease');

  const sec = extractSecRecentFilings('NVDA', {
    filings: {
      recent: {
        form: ['4', '8-K', '10-Q'],
        filingDate: ['2026-12-30', '2026-12-28', '2026-11-20'],
        primaryDocDescription: ['Form 4', 'Current report', 'Quarterly report'],
      },
    },
  });
  assert.equal(sec.length, 2);
  assert.equal(sec[0].form, '8-K');
});
