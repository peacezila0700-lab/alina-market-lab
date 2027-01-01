import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePortfolioXRay,
  createDefaultAutoGuardState,
  createEmptyRumorReplayLedger,
  evaluateAutoGuardRules,
  updateRumorReplayLedger,
} from './autoGuardEngine.ts';
import { buildNewsLifecycleReport } from './omegaEngine.ts';

test('evaluateAutoGuardRules automatically fires BTC crash, VIX spike, and rumor alerts without duplicates', () => {
  const initial = createDefaultAutoGuardState('2026-12-26T00:00:00Z');
  const newsReport = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-26T08:00:00Z'),
    rawItems: [
      {
        title: 'OpenAI denies viral rumor claiming quantum breakthrough cracked Bitcoin keys',
        source: 'The Block',
        tier: 2,
        publishedIso: '2026-12-26T07:00:00Z',
      },
    ],
  });

  const first = evaluateAutoGuardRules(initial, {
    quotes: { BTC: { price: 47200, chg_pct: -6.4 } },
    vix: 27.5,
    fearGreed: 12,
    newsItems: newsReport.items,
    nowIso: '2026-12-26T08:00:00Z',
  });

  assert.equal(first.shouldAutoPauseBot, true);
  assert.ok(first.newlyTriggered.length >= 4);
  assert.ok(first.newlyTriggered.some((a) => a.ruleId === 'auto_btc_drop' && a.autoBotPaused));
  assert.ok(first.newlyTriggered.some((a) => a.ruleId === 'auto_rumor_crypto_security'));

  // Running the same scan again on the same day should deduplicate cleanly
  const second = evaluateAutoGuardRules(first.nextState, {
    quotes: { BTC: { price: 47100, chg_pct: -6.5 } },
    vix: 27.8,
    fearGreed: 12,
    newsItems: newsReport.items,
    nowIso: '2026-12-26T08:05:00Z',
  });
  assert.equal(second.newlyTriggered.length, 0);
  assert.equal(second.nextState.alerts.length, first.nextState.alerts.length);
});

test('updateRumorReplayLedger auto-captures rumors, tracks live price rebound, and classifies fake-out dip', () => {
  const empty = createEmptyRumorReplayLedger('2026-12-26T00:00:00Z');
  const newsReport = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-26T01:00:00Z'),
    rawItems: [
      {
        title: 'Unconfirmed rumor claims quantum computer threatens Bitcoin keys',
        source: 'Decrypt',
        tier: 2,
        publishedIso: '2026-12-26T00:30:00Z',
      },
    ],
  });

  // T0: detected at BTC $50,000
  const l0 = updateRumorReplayLedger({
    ledger: empty,
    quotes: { BTC: { price: 50000 } },
    newsItems: newsReport.items,
    nowIso: '2026-12-26T01:00:00Z',
  });
  assert.equal(l0.entries.length, 1);
  assert.equal(l0.entries[0].priceAtDetectUsd, 50000);
  assert.equal(l0.entries[0].outcomeCode, 'TRACKING_LIVE');

  // T+30m: panic dump -3% ($48,500)
  const l1 = updateRumorReplayLedger({
    ledger: l0,
    quotes: { BTC: { price: 48500 } },
    nowIso: '2026-12-26T01:30:00Z',
  });
  assert.equal(l1.entries[0].moveNowPct, -3);
  assert.equal(l1.entries[0].outcomeCode, 'FUD_DUMP_ACTIVE');

  // T+2h: rebound to $49,800 (-0.4%) -> Fake-out dip rebound!
  const l2 = updateRumorReplayLedger({
    ledger: l1,
    quotes: { BTC: { price: 49800 } },
    nowIso: '2026-12-26T03:00:00Z',
  });
  assert.equal(l2.entries[0].outcomeCode, 'PANIC_DIP_REBOUND');
  assert.equal(l2.entries[0].move1hPct, -0.4);
  assert.equal(l2.stats.fakeOutOrMutedPct, 100);
});

test('computePortfolioXRay penalizes heavy crypto concentration in bear market and computes exact crisis losses', () => {
  const risky = computePortfolioXRay({
    usEquityAmount: 10000,
    thaiEquityAmount: 0,
    goldAmount: 0,
    cryptoAmount: 90000,
    cashBondAmount: 0,
    regimeCode: 'TREND_BEAR',
    vix: 26,
  });
  assert.equal(risky.totalAmount, 100000);
  assert.ok(risky.healthScore < 55);
  assert.equal(risky.gradeTone, 'rose');
  assert.ok(risky.warningsTh.length >= 2);
  const gfc = risky.stressScenarios.find((s) => s.id === 'gfc_2008')!;
  assert.ok(gfc.estimatedLossAmount < -60000);

  const balanced = computePortfolioXRay({
    usEquityAmount: 25000,
    thaiEquityAmount: 10000,
    goldAmount: 25000,
    cryptoAmount: 10000,
    cashBondAmount: 30000,
    regimeCode: 'TREND_BEAR',
    vix: 21,
  });
  assert.ok(balanced.healthScore >= 80);
  assert.equal(balanced.gradeTone, 'emerald');
  assert.equal(balanced.rebalancePlan.every((r) => Math.abs(r.deltaPct) < 1), true);
});
