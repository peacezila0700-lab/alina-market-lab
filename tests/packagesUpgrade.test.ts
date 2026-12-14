import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDICATOR_CATALOG_80,
  computeDeflatedSharpeRatio,
  computeIndicatorSignals,
  computeTripleBarrierMetaLabel,
  evaluateStrategyDecay,
  type IndicatorOhlcvBar,
} from '../src/lib/indicatorEngine';
import {
  EXPANDED_PORTFOLIO_MODELS,
  backtestPortfolioModel,
  buildHrpWeightsFromBars,
  type DailyBarInput,
} from '../src/lib/strategyPlaybookEngine';
import {
  computeBacktestVsPaperDrift,
  computeCusumAndHmmVolTarget,
  computeVolatilityScaledSlippageBps,
  evaluateProtections,
} from '../src/lib/quantCore';
import { QuotaBudgeter, synthesizeOmegaCoBrainWithGemini, type OmegaCoBrainContext } from '../src/lib/geminiBrain';
import { createFinMemEpisode, retrieveSimilarFinMemEpisodes } from '../src/lib/omegaEngine';
import { computeThaiForeignRemittancePlan, computeUsEstateVsIrishUcits } from '../src/lib/wealthEngine';

function makeDeterministicOhlcv(count = 260, seedShift = 0): IndicatorOhlcvBar[] {
  const out: IndicatorOhlcvBar[] = [];
  let px = 100 + seedShift * 5;
  const baseMs = Date.UTC(2024, 0, 2);
  for (let i = 0; i < count; i++) {
    const wave = Math.sin((i + seedShift) * 0.17) * 0.018 + Math.cos((i + seedShift) * 0.043) * 0.011;
    const trend = i < 110 ? 0.0022 : i < 180 ? -0.0018 : 0.0015;
    const ret = wave + trend;
    const o = px;
    const c = Math.max(5, o * (1 + ret));
    const spread = Math.abs(Math.sin(i * 0.31)) * 0.015 + 0.004;
    const h = Math.max(o, c) * (1 + spread);
    const l = Math.min(o, c) * (1 - spread * 0.9);
    const v = Math.round(1_000_000 * (1 + 0.6 * Math.abs(Math.cos(i * 0.23)) + (i % 13 === 0 ? 1.5 : 0)));
    const d = new Date(baseMs + i * 86_400_000).toISOString().slice(0, 10);
    out.push({ date: d, o, h, l, c, v });
    px = c;
  }
  return out;
}

function toDailyBars(ohlcv: IndicatorOhlcvBar[]): DailyBarInput[] {
  return ohlcv.map((b) => ({
    date: b.date,
    open: b.o,
    high: b.h,
    low: b.l,
    close: b.c,
    volume: b.v,
  }));
}

test('80/80 indicators exist and produce 80 distinct causal signal vectors with zero cloning', () => {
  assert.equal(INDICATOR_CATALOG_80.length, 80);
  const bars = makeDeterministicOhlcv(260);
  const sigSet = new Set<string>();

  for (const meta of INDICATOR_CATALOG_80) {
    const sig = computeIndicatorSignals(bars, meta.id);
    assert.equal(sig.length, bars.length);
    sigSet.add(sig.slice(30).join(','));
  }

  assert.equal(sigSet.size, 80, `Expected 80 unique signal signatures, got ${sigSet.size}`);
});

test('DSR, Triple-Barrier Meta-Label, and Strategy Decay Quarantine evaluate accurately', () => {
  const bars = makeDeterministicOhlcv(220);
  const sig = computeIndicatorSignals(bars, 'kama_adaptive');
  const meta = computeTripleBarrierMetaLabel(bars, sig, 2.0, 1.25, 10);
  assert.ok(meta.metaProbPct >= 15 && meta.metaProbPct <= 92);
  assert.ok(meta.sampleEvents >= 1);

  const strongRets = Array.from({ length: 120 }, (_, i) => 0.004 + (i % 3 === 0 ? -0.001 : 0.002));
  const dsrStrong = computeDeflatedSharpeRatio(strongRets, 80);
  assert.equal(dsrStrong.passed95, true);
  assert.ok(dsrStrong.dsrProb >= 0.95);

  const noisyRets = Array.from({ length: 120 }, (_, i) => (i % 2 === 0 ? 0.005 : -0.0052));
  const dsrWeak = computeDeflatedSharpeRatio(noisyRets, 80);
  assert.equal(dsrWeak.passed95, false);

  const quarantined = evaluateStrategyDecay(
    Array.from({ length: 48 }, () => -0.012),
    22.5,
    80
  );
  assert.equal(quarantined.status, 'QUARANTINED');

  const healthy = evaluateStrategyDecay(strongRets, 3.2, 80);
  assert.equal(healthy.status, 'HEALTHY');
});

test('EXPANDED_PORTFOLIO_MODELS has 9 models and HRP allocator weights sum cleanly to 1.0', () => {
  assert.equal(EXPANDED_PORTFOLIO_MODELS.length, 9);
  assert.ok(EXPANDED_PORTFOLIO_MODELS.some((m) => m.id === 'hrp_risk_parity'));

  const spy = toDailyBars(makeDeterministicOhlcv(180, 0));
  const qqq = toDailyBars(makeDeterministicOhlcv(180, 1));
  const tlt = toDailyBars(makeDeterministicOhlcv(180, 2));
  const gld = toDailyBars(makeDeterministicOhlcv(180, 3));
  const ibit = toDailyBars(makeDeterministicOhlcv(180, 4));
  const barsBySymbol = { SPY: spy, QQQ: qqq, TLT: tlt, GLD: gld, IBIT: ibit };
  const dates = spy.map((b) => b.date);

  const weights = buildHrpWeightsFromBars(barsBySymbol, dates, 150, 60);
  const weightSum = Object.values(weights).reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(weightSum - 1) <= 0.01, `HRP weight sum=${weightSum}`);
  assert.ok(Object.keys(weights).length === 5);

  const bt = backtestPortfolioModel({ modelId: 'hrp_risk_parity', barsBySymbol, initialCapitalThb: 1_000_000 });
  assert.equal(bt.modelId, 'hrp_risk_parity');
  assert.ok(bt.latestWeightsPct && Object.keys(bt.latestWeightsPct).length === 5);
});

test('evaluateProtections enforces CooldownPeriod, StoplossGuard, MaxDrawdown, and LowProfitPairs', () => {
  const nowMs = Date.UTC(2026, 6, 1, 12, 0, 0);
  const isoMinsAgo = (mins: number) => new Date(nowMs - mins * 60_000).toISOString();

  const res = evaluateProtections({
    nowMs,
    symbolToCheck: 'SOLUSDT',
    currentEquityUsd: 86_000,
    peakEquityUsd: 100_000, // 14% DD -> triggers MaxDrawdown (default 12%)
    recentTrades: [
      { symbol: 'SOLUSDT', pnlUsd: -600, notionalUsd: 5000, closedAtIso: isoMinsAgo(10), reason: 'Stop-Loss' }, // triggers Cooldown (10m < 45m)
      { symbol: 'SOLUSDT', pnlUsd: -450, notionalUsd: 5000, closedAtIso: isoMinsAgo(90), reason: 'Stop-Loss' },
      { symbol: 'SOLUSDT', pnlUsd: -350, notionalUsd: 5000, closedAtIso: isoMinsAgo(180), reason: 'Stop-Loss' }, // 3 SL hits -> StoplossGuard + -9.3% LowProfitPairs
    ],
  });

  assert.equal(res.globalBlocked, true);
  assert.deepEqual(res.blockedSymbols, ['SOLUSDT']);
  for (const name of ['CooldownPeriod', 'StoplossGuard', 'MaxDrawdown', 'LowProfitPairs'] as const) {
    const p = res.plugins.find((x) => x.plugin === name);
    assert.ok(p?.triggered, `Expected ${name} to trigger`);
  }
});

test('CUSUM/HMM Vol-Targeting, Volatility-Scaled Slippage, and Backtest vs Paper Drift Audit work coherently', () => {
  const calmCloses = Array.from({ length: 60 }, (_, i) => 100 * Math.pow(1.003, i));
  const calm = computeCusumAndHmmVolTarget(calmCloses, 14);
  assert.equal(calm.hmmState, 'CALM_BULL');
  assert.ok(calm.volTargetScalar >= 0.8);

  const crashDrops = [-0.055, 0.015, -0.068, -0.025, 0.01, -0.072, -0.04, 0.02, -0.065, -0.035, -0.05, 0.012, -0.06, -0.03, -0.045, 0.008, -0.055, -0.028, -0.048, -0.032];
  const crashCloses = Array.from({ length: 30 }, (_, i) => 100 + i * 0.2);
  for (const r of crashDrops) {
    crashCloses.push(crashCloses[crashCloses.length - 1] * (1 + r));
  }
  const crash = computeCusumAndHmmVolTarget(crashCloses, 14);
  assert.equal(crash.cusumDirection, 'DOWN_BREAK');
  assert.equal(crash.hmmState, 'CRISIS_BEAR');
  assert.ok(crash.volTargetScalar < calm.volTargetScalar);

  const lowSlip = computeVolatilityScaledSlippageBps(4, 14, 10_000, 50_000_000);
  const highSlip = computeVolatilityScaledSlippageBps(4, 65, 250_000, 5_000_000);
  assert.ok(highSlip > lowSlip);

  const aligned = computeBacktestVsPaperDrift(12.0, 6.0, [{ equityUsd: 100_000 }, { equityUsd: 111_200 }]);
  assert.equal(aligned.status, 'ALIGNED');

  const divergent = computeBacktestVsPaperDrift(18.0, 5.0, [
    { equityUsd: 100_000 },
    { equityUsd: 84_000 },
  ]);
  assert.equal(divergent.status, 'DIVERGENT');
});

test('QuotaBudgeter caps RPM/RPD and Multi-LLM fails over cleanly from Gemini to Groq', async () => {
  const budgeter = new QuotaBudgeter(2, 3);
  const t0 = Date.UTC(2026, 6, 1, 10, 0, 0);
  assert.equal(budgeter.consume(t0), true);
  assert.equal(budgeter.consume(t0 + 1000), true);
  assert.equal(budgeter.consume(t0 + 2000), false); // RPM limit reached
  assert.equal(budgeter.consume(t0 + 61_000), true); // Next minute allowed (3rd daily call)
  assert.equal(budgeter.consume(t0 + 122_000), false); // Daily RPD=3 reached

  const origFetch = globalThis.fetch;
  const origGem = process.env.GEMINI_API_KEY;
  const origGroq = process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = 'test_groq_key';

  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      assert.ok(String(url).includes('api.groq.com'));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  verdictTh: 'ทดสอบโหมด failover จาก Groq สำเร็จ',
                  tacticalBiasTh: 'ถือเงินสด 40% + DCA SPY',
                  riskWarningTh: 'ระวัง VIX พุ่งเกิน 25',
                  bullNoteTh: 'โมเมนตัมฟื้นตัว',
                  bearNoteTh: 'ความเสี่ยงดอกเบี้ยสูง',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const fakeCtx: OmegaCoBrainContext = {
      cycle: {
        ts: new Date(t0).toISOString(),
        trigger: 'AUTO_HEARTBEAT',
        directiveSnapshot: { riskMode: 'DEFENSIVE', focus: 'CRYPTO_AND_US', maxDrawdownCapPct: 12, killSwitchActive: false },
        regimeLabelTh: 'SIDEWAYS',
        metaLabelConfidencePct: 64,
        conceptDriftStatus: 'STABLE',
        recommendedStance: 'HOLD_CASH',
        recommendedStanceTh: 'ชะลอและถือเงินสดสำรอง',
        executiveVerdictTh: 'สรุปตั้งต้นจากเครื่องยนต์ Quant',
        invalidationRuleTh: 'ยกเลิกเมื่อ VIX < 16',
        smartMoneyScore: 55,
        overhangPressureScore: 30,
        agents: [],
        allocations: [],
        autoActionsTakenTh: [],
        auditHash: 'test_hash',
      },
      vix: 21,
      fearGreed: 42,
      pboPct: 18,
      evoSurvivorsCount: 4,
      evoBestOosPct: 9.2,
      topLingeringHeadlines: [],
    };

    const res = await synthesizeOmegaCoBrainWithGemini(fakeCtx);
    assert.equal(res.provider, 'groq');
    assert.equal(res.status, 'ACTIVE');
    assert.ok(res.verdictTh.includes('Groq'));
  } finally {
    globalThis.fetch = origFetch;
    if (origGem === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origGem;
    if (origGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = origGroq;
  }
});

test('FinMem Episodic Memory ranks nearest macro/regime episodes highest', () => {
  const epCalm = createFinMemEpisode({
    ts: '2026-01-10T00:00:00Z',
    regimeCode: 'TREND_BULL',
    vix: 13.5,
    fearGreed: 68,
    drawdownPct: 1.5,
    actionTakenTh: 'เพิ่มน้ำหนัก SPY',
    outcomeSummaryTh: 'ได้กำไร +4.2%',
    pnlDeltaPct: 4.2,
  });
  const epStress = createFinMemEpisode({
    ts: '2026-03-15T00:00:00Z',
    regimeCode: 'CRISIS_BEAR',
    vix: 32.0,
    fearGreed: 19,
    drawdownPct: 11.0,
    actionTakenTh: 'ลดพอร์ตถือเงินสด 70%',
    outcomeSummaryTh: 'รอดพ้นช่วงตลาดร่วงหนัก',
    pnlDeltaPct: -0.6,
  });

  const ranked = retrieveSimilarFinMemEpisodes(
    { regimeCode: 'CRISIS_BEAR', vix: 30.5, fearGreed: 22, drawdownPct: 10.2 },
    [epCalm, epStress],
    2
  );
  assert.equal(ranked[0].id, epStress.id);
  assert.ok(ranked[0].similarityPct > ranked[1].similarityPct);
});

test('Thai Global Investor Tax Shield accurately computes US Estate Tax vs Irish UCITS & Section 41 remittance', () => {
  const belowCap = computeUsEstateVsIrishUcits({ portfolioUsd: 55_000, usdThb: 34.5, years: 15 });
  assert.equal(belowCap.usEstateTaxUsd, 0);
  assert.equal(belowCap.taxableUsEstateUsd, 0);

  const aboveCap = computeUsEstateVsIrishUcits({ portfolioUsd: 250_000, usdThb: 34.5, years: 15 });
  assert.ok(aboveCap.usEstateTaxUsd > 50_000);
  assert.equal(aboveCap.usDirectDivWhtPct, 30);
  assert.equal(aboveCap.ucitsDivWhtPct, 15);
  assert.ok(aboveCap.netAdvantageUcitsUsd > 0);

  const nonResident = computeThaiForeignRemittancePlan({
    daysInThailandThisYear: 140,
    thaiDomesticTaxableIncomeThb: 800_000,
    remittedPre2024SavingsThb: 500_000,
    remittedPost2024PrincipalThb: 300_000,
    remittedPost2024GainThb: 400_000,
    foreignTaxAlreadyPaidThb: 20_000,
  });
  assert.equal(nonResident.isThaiTaxResident, false);
  assert.equal(nonResident.netPayableTaxThb, 0);
  assert.equal(nonResident.assessableForeignIncomeThb, 0);

  const resident = computeThaiForeignRemittancePlan({
    daysInThailandThisYear: 220,
    thaiDomesticTaxableIncomeThb: 1_200_000,
    remittedPre2024SavingsThb: 1_000_000,
    remittedPost2024PrincipalThb: 500_000,
    remittedPost2024GainThb: 600_000,
    foreignTaxAlreadyPaidThb: 30_000,
  });
  assert.equal(resident.isThaiTaxResident, true);
  assert.equal(resident.exemptAmountThb, 1_500_000);
  assert.equal(resident.assessableForeignIncomeThb, 600_000);
  assert.equal(resident.foreignTaxCreditUsedThb, 30_000);
  assert.ok(resident.incrementalThaiTaxThb > resident.netPayableTaxThb);
});
