import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNewsLifecycleReport,
  DEFAULT_COMMANDER_DIRECTIVE,
  runAutonomousMlSynthesis,
} from '../src/lib/omegaEngine';
import {
  computeDebtPayoffComparison,
  computeThaiDividendTaxCredit,
  evaluateStockForensics,
  runRetirement3BucketMonteCarlo,
} from '../src/lib/forensicsEngine';
import { ALL_PILLARS_25, MASTER_CATALOG_500 } from '../src/lib/masterCatalog500';

test('buildNewsLifecycleReport separates Breaking, Lingering Overhang, and Expired Flash news accurately', () => {
  const nowMs = Date.parse('2026-12-11T12:00:00Z');
  const report = buildNewsLifecycleReport({
    nowMs,
    rawItems: [
      {
        title: 'Fed holds interest rate steady amid sticky inflation and tariff fears',
        source: 'Reuters',
        tier: 2,
        publishedIso: '2026-11-25T12:00:00Z', // 16 days old structural macro -> LINGERING!
      },
      {
        title: 'Middle East oil shipping conflict escalates near strait',
        source: 'Bloomberg',
        tier: 2,
        publishedIso: '2026-11-20T12:00:00Z', // 21 days old geopolitical -> LINGERING!
      },
      {
        title: 'BTC rallies 4% in morning session on ETF inflows',
        source: 'CoinDesk',
        tier: 2,
        publishedIso: '2026-12-11T08:00:00Z', // 4 hours old -> BREAKING!
      },
      {
        title: 'Random meme stock social media chatter spikes',
        source: 'Social',
        tier: 4,
        publishedIso: '2026-12-01T12:00:00Z', // 10 days old flash rumor -> EXPIRED!
      },
    ],
  });

  assert.equal(report.totalTracked, 4);
  assert.equal(report.breakingCount, 1);
  assert.equal(report.lingeringOverhangCount, 2);
  assert.equal(report.expiredCount, 1);
  assert.ok(report.overhangPressureScore >= 15);
  assert.ok(report.dominoChains.length >= 2);
});

test('runAutonomousMlSynthesis respects Commander Directive, Kill-Switch, 3-Agent debate, and Audit Hash', () => {
  const newsReport = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-11T12:00:00Z'),
    rawItems: [
      {
        title: 'Fed tariff inflation risk remains elevated',
        source: 'Fed',
        publishedIso: '2026-12-01T00:00:00Z',
      },
    ],
  });

  const normal = runAutonomousMlSynthesis({
    cycleId: 1,
    trigger: 'AUTO_DAEMON',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, riskMode: 'BALANCED', killSwitchActive: false },
    regimeLabelTh: 'ขาลงมีเทรนด์ชัด',
    isBearRegime: true,
    fearGreed: 15,
    vix: 22,
    pboPct: 78,
    evoBestOosPct: 1.9,
    evoSurvivorsCount: 1,
    alphaVault: {
      smartMoneyScore: 62,
      dixPct: 43.1,
      gexUsdM: -900,
      gprIndex: 150,
      ofrFsi: -1.3,
      btcMvrv: 1.41,
      optionsSkewLabel: 'Put Skew',
      congressBuyRatioPct: 54,
    },
    newsReport,
  });

  assert.equal(normal.agents.length, 3);
  assert.equal(normal.allocations.reduce((s, a) => s + a.targetPct, 0), 100);
  assert.equal(normal.conceptDriftStatus, 'HIGH_DRIFT');
  assert.ok(normal.auditHash.length >= 10);

  const killed = runAutonomousMlSynthesis({
    cycleId: 2,
    trigger: 'DIRECTIVE_CHANGE',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, killSwitchActive: true },
    regimeLabelTh: 'ขาลงมีเทรนด์ชัด',
    isBearRegime: true,
    fearGreed: 15,
    vix: 22,
    pboPct: 78,
    evoBestOosPct: 1.9,
    evoSurvivorsCount: 1,
    alphaVault: {
      smartMoneyScore: 62,
      dixPct: 43.1,
      gexUsdM: -900,
      gprIndex: 150,
      ofrFsi: -1.3,
      btcMvrv: 1.41,
      optionsSkewLabel: 'Put Skew',
      congressBuyRatioPct: 54,
    },
    newsReport,
    prevAuditHash: normal.auditHash,
  });

  assert.equal(killed.recommendedStance, 'DEFENSIVE_CASH');
  const botAlloc = killed.allocations.find((a) => a.bucketTh.includes('ML Satellite'));
  assert.equal(botAlloc?.targetPct, 0);
  assert.notEqual(killed.auditHash, normal.auditHash);
});

test('evaluateStockForensics computes Piotroski F-Score, Altman Z-Score, Beneish flag, and Reverse DCF', () => {
  const quality = evaluateStockForensics({
    symbol: 'MSFT',
    name: 'Microsoft',
    livePrice: 430,
    peRatio: 32,
    roePct: 35,
    profitMarginPct: 34,
    revenueGrowthPct: 16,
    debtToEquity: 0.35,
    ret1yPct: 12,
  });
  assert.ok(quality.piotroskiFScore >= 7);
  assert.equal(quality.altmanZone, 'SAFE');
  assert.equal(quality.beneishMFlag, 'CLEAN');
  assert.ok(quality.reverseDcfImpliedGrowthPct > 5);

  const stretched = evaluateStockForensics({
    symbol: 'RISK',
    name: 'Stretched Co',
    livePrice: 100,
    peRatio: 90,
    roePct: 6,
    profitMarginPct: 4,
    revenueGrowthPct: 42,
    debtToEquity: 2.8,
    ret1yPct: -35,
  });
  assert.equal(stretched.beneishMFlag, 'HIGH_RISK');
  assert.ok(stretched.redFlagsTh.length >= 2);
});

test('Thai Dividend Tax Credit, Debt Avalanche vs Snowball, and 3-Bucket Monte Carlo Survival work accurately', () => {
  const taxLowBracket = computeThaiDividendTaxCredit({
    grossDividendThb: 100_000,
    corporateTaxRatePct: 20,
    marginalPersonalTaxPct: 10,
  });
  assert.ok(taxLowBracket.advantageThb > 0);
  assert.equal(taxLowBracket.taxCreditThb, 25_000);

  const taxHighBracket = computeThaiDividendTaxCredit({
    grossDividendThb: 100_000,
    corporateTaxRatePct: 20,
    marginalPersonalTaxPct: 35,
  });
  assert.ok(taxHighBracket.advantageThb < 0);

  const debt = computeDebtPayoffComparison(
    [
      { id: 'cc', name: 'บัตรเครดิต', balanceThb: 120_000, aprPct: 16, minPaymentThb: 4000 },
      { id: 'car', name: 'สินเชื่อรถ', balanceThb: 80_000, aprPct: 6, minPaymentThb: 3500 },
    ],
    6000
  );
  assert.ok(debt.avalancheInterestThb <= debt.snowballInterestThb);
  assert.ok(debt.avalancheMonths > 0);

  const mc = runRetirement3BucketMonteCarlo(
    {
      startingCorpusThb: 12_000_000,
      annualWithdrawalThb: 420_000,
      yearsInRetirement: 30,
      inflationPct: 2.5,
      equityReturnPct: 7.5,
      equityVolPct: 16,
    },
    500
  );
  assert.ok(mc.survivalRatePct >= 0 && mc.survivalRatePct <= 100);
  assert.equal(mc.bucketCashThb + mc.bucketBondThb + mc.bucketGrowthThb, 12_000_000);
});

import { loadInstitutionalAlphaVault } from '../src/lib/alphaVaultLoader';
import { evaluateAutonomousTick } from '../src/lib/quantCore';

test('MASTER_CATALOG_500 contains exactly 500 unique live-mapped capabilities across 25 pillars', () => {
  assert.equal(ALL_PILLARS_25.length, 25);
  assert.equal(MASTER_CATALOG_500.length, 500);
  const ids = new Set(MASTER_CATALOG_500.map((x) => x.id));
  assert.equal(ids.size, 500);
  assert.equal(MASTER_CATALOG_500[0].id, 1);
  assert.equal(MASTER_CATALOG_500[499].id, 500);
  const validTabs = new Set(['today', 'lab', 'invest', 'chart']);
  for (const item of MASTER_CATALOG_500) {
    assert.ok(validTabs.has(item.targetTab), `Invalid tab on #${item.id}`);
    assert.ok(item.titleTh.length >= 6);
  }
});

test('Audit fixes: Omega directive focus/maxDD scaling, Forensics ROE flag, Paper focus+champion, and AlphaVault COT/Congress', () => {
  const newsReport = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-11T12:00:00Z'),
    rawItems: [{ title: 'Market update', source: 'Reuters', publishedIso: '2026-12-11T10:00:00Z' }],
  });
  const baseVault = {
    smartMoneyScore: 55,
    dixPct: 44.2,
    gexUsdM: 1200,
    gprIndex: 130,
    ofrFsi: -1.5,
    btcMvrv: 1.4,
    optionsSkewLabel: 'Put Skew',
    congressBuyRatioPct: 52,
  };

  const goldStrict = runAutonomousMlSynthesis({
    cycleId: 10,
    trigger: 'DIRECTIVE_CHANGE',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, focus: 'GOLD_MACRO', maxDrawdownCapPct: 6, riskMode: 'BALANCED' },
    regimeLabelTh: 'ผันผวน',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 45,
    evoBestOosPct: 4,
    evoSurvivorsCount: 2,
    alphaVault: baseVault,
    newsReport,
  });
  const cryptoWide = runAutonomousMlSynthesis({
    cycleId: 11,
    trigger: 'DIRECTIVE_CHANGE',
    directive: { ...DEFAULT_COMMANDER_DIRECTIVE, focus: 'CRYPTO', maxDrawdownCapPct: 25, riskMode: 'GROWTH' },
    regimeLabelTh: 'ผันผวน',
    isBearRegime: false,
    fearGreed: 45,
    vix: 18,
    pboPct: 45,
    evoBestOosPct: 4,
    evoSurvivorsCount: 2,
    alphaVault: baseVault,
    newsReport,
  });

  const goldBucketStrict = goldStrict.allocations.find((a) => a.bucketTh.includes('ทองคำ'))?.targetPct ?? 0;
  const goldBucketCrypto = cryptoWide.allocations.find((a) => a.bucketTh.includes('ทองคำ'))?.targetPct ?? 0;
  assert.ok(goldBucketStrict > goldBucketCrypto);
  assert.equal(goldStrict.allocations.reduce((s, a) => s + a.targetPct, 0), 100);
  assert.equal(cryptoWide.allocations.reduce((s, a) => s + a.targetPct, 0), 100);

  const missingRoeReport = evaluateStockForensics({
    symbol: 'NVDA',
    name: 'Nvidia',
    peRatio: 45,
    profitMarginPct: 52,
    revenueGrowthPct: 94,
    debtToEquity: 0.4,
  });
  assert.equal(missingRoeReport.roeEstimated, true);
  assert.equal(missingRoeReport.revenueGrowthUsedPct, 94);

  const decisions = evaluateAutonomousTick({
    markets: [
      { symbol: 'SPY', price: 580, change24hPct: 3.1, momentumScore: 40 },
      { symbol: 'BTC', price: 90000, change24hPct: 1.5, momentumScore: 20 },
    ],
    positions: {},
    equityUsd: 100_000,
    cashUsd: 100_000,
    limits: { maxOrderUsd: 10_000, maxDailyLossPct: 3, maxAssetWeightPct: 35, maxOrdersPerMin: 5, killSwitchActive: false },
    strategy: 'balanced_momentum',
    focus: 'CRYPTO',
    championRule: { family: 'ATR_TRAIL', slPct: 4.0, tpPct: 8.0 },
  });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].symbol, 'BTC');
  assert.ok(decisions[0].reason.includes('Focus:CRYPTO'));
  assert.ok(decisions[0].reason.includes('Champion:ATR_TRAIL'));

  const vault = loadInstitutionalAlphaVault(process.cwd(), true, 'NVDA');
  assert.ok((vault.cotPositioning.rows.length || 0) >= 15);
  assert.ok(vault.congress.totalRows > 1000);
  assert.ok(vault.congress.recentTrades.every((t) => t.ticker.toUpperCase().includes('NVDA') || t.asset.toUpperCase().includes('NVDA') || t.member.toUpperCase().includes('NVDA')));

  // When overhangPressureScore < 35, invalidationRuleTh must NOT claim "reduce below 35/100"
  const lowOverhangNews = buildNewsLifecycleReport({
    nowMs: Date.parse('2026-12-11T12:00:00Z'),
    rawItems: [{ title: 'Flash market ticker chirp', source: 'Social', publishedIso: '2026-12-11T11:30:00Z' }],
  });
  assert.ok(lowOverhangNews.overhangPressureScore < 35);
  const lowOverhangMl = runAutonomousMlSynthesis({
    cycleId: 12,
    trigger: 'AUTO_DAEMON',
    directive: DEFAULT_COMMANDER_DIRECTIVE,
    regimeLabelTh: 'ไซด์เวย์',
    isBearRegime: false,
    fearGreed: 50,
    vix: 15,
    pboPct: 35,
    evoBestOosPct: 3.1,
    evoSurvivorsCount: 2,
    alphaVault: baseVault,
    newsReport: lowOverhangNews,
  });
  assert.ok(!lowOverhangMl.invalidationRuleTh.includes('ลดต่ำกว่า 35/100'));
  assert.ok(lowOverhangMl.invalidationRuleTh.includes('เกิน 35/100'));
});

