import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALINA_DRIVE_BRIEF_NAME,
  buildGeminiAppStarterPrompt,
  buildGeminiDriveBrief,
  buildGeminiGemInstruction,
  computePriceStructure,
} from './geminiDriveBrief';

test('computePriceStructure accurately detects uptrend/downtrend, swing levels, SMA, ATR, and RSI', () => {
  // Synthetic 65-bar steady downtrend
  const downBars = Array.from({ length: 65 }, (_, i) => {
    const close = 100 - i * 0.6;
    return { o: close + 0.3, h: close + 1.2, l: close - 1.1, c: close };
  });
  const down = computePriceStructure('BTC', downBars, 61.5, '1d');
  assert.ok(down);
  assert.equal(down.symbol, 'BTC');
  assert.equal(down.structureBias, 'DOWNTREND_LH_LL');
  assert.ok(down.atr14 !== null && down.atr14 > 0);
  assert.ok(down.rsi14 !== null && down.rsi14 < 35);
  assert.ok(down.swingLow20 !== null && down.safeStopLong !== null && down.safeStopLong < down.swingLow20);
  assert.ok(down.sma20 !== null && down.sma50 !== null && down.sma20 < down.sma50);

  // Synthetic 65-bar steady uptrend
  const upBars = Array.from({ length: 65 }, (_, i) => {
    const close = 100 + i * 0.8;
    return { o: close - 0.3, h: close + 1.1, l: close - 0.9, c: close };
  });
  const up = computePriceStructure('SPY', upBars, 152, '1d');
  assert.ok(up);
  assert.equal(up.structureBias, 'UPTREND_HH_HL');
  assert.ok(up.rsi14 !== null && up.rsi14 > 65);
  assert.ok(up.distSma20Pct !== null && up.distSma20Pct > 0);
});

test('buildGeminiDriveBrief produces full 7-section Institutional Discretionary Dossier Markdown and HTML', () => {
  const directive = {
    riskMode: 'BALANCED' as const,
    focus: 'ALL' as const,
    maxDrawdownCapPct: 12,
    autoMlEnabled: true,
    autoNewsPollEnabled: true,
    overhangSensitivity: 'STRICT' as const,
    killSwitchActive: false,
    updatedUtc: '2026-12-28T08:40:00.000Z',
  };

  const btcBars = Array.from({ length: 65 }, (_, i) => {
    const c = 56000 - i * 120;
    return { o: c + 150, h: c + 450, l: c - 400, c };
  });
  const btcStruct = computePriceStructure('BTC', btcBars, 48000, '1d');
  assert.ok(btcStruct);

  const bundle = buildGeminiDriveBrief({
    generatedUtc: '2026-12-28T08:40:00.000Z',
    currency: 'THB',
    usdThb: 34.1,
    bootstrap: {
      quotes: {
        BTC: { price: 48000, chg_pct: -3.2 },
        GOLD: { price: 3610, chg_pct: 0.45 },
        SPY: { price: 740.2, chg_pct: 0.79 },
        SET: { price: 1462.5, chg_pct: -0.35 },
      },
      macro_state: { vix: 21.8, btc_funding_annualised_pct: 3.36, gex_regime: 'NEGATIVE_GAMMA' },
      regime: { code: 'TREND_BEAR', label_th: 'ขาลงมีเทรนด์ชัด', adx: 31, hurst: 0.61 },
      cpcv_pbo: { pbo_pct: 87.1, overfit_risk: 'HIGH' },
      fear_greed: { value: 5, classification: 'Extreme Fear' },
    },
    omega: {
      updatedUtc: '2026-12-28T08:40:00.000Z',
      directive,
      totalAutonomousCycles: 1,
      latestCycle: {
        cycleId: 1,
        ts: '2026-12-28T08:40:00.000Z',
        trigger: 'BOOT',
        directiveSnapshot: directive,
        regimeLabelTh: 'ขาลงมีเทรนด์ชัด',
        metaLabelConfidencePct: 68,
        conceptDriftStatus: 'STABLE',
        recommendedStance: 'DEFENSIVE_CASH',
        recommendedStanceTh: 'ตั้งรับถือเงินสดและทองคำ',
        executiveVerdictTh: 'ตลาดยังอยู่ฝั่งขาลงและ PBO สูง จึงเน้นป้องกันเงินต้นก่อน',
        invalidationRuleTh: 'ยกเลิกมุมมองขาลงหาก BTC ยืนเหนือ $52,000 พร้อม VIX ต่ำกว่า 18',
        smartMoneyScore: 62,
        overhangPressureScore: 74,
        agents: [
          {
            agent: 'RISK_OFFICER',
            nameTh: 'ผู้เชี่ยวชาญความเสี่ยงมหภาค',
            stance: 'HEDGE',
            confidencePct: 78,
            rationaleTh: 'VIX สูงกว่า 21 และความกลัวสุดขีดยังไม่กลับตัว',
            keySignals: ['VIX 21.8'],
          },
        ],
        allocations: [
          {
            bucketTh: 'เงินสดกันชน',
            targetPct: 50,
            instruments: 'THB / T-Bills',
            roleTh: 'กันชนลดความผันผวน',
          },
        ],
        autoActionsTakenTh: [],
        auditHash: 'abc123',
      },
      cycleHistory: [],
      newsReport: {
        updatedUtc: '2026-12-28T08:40:00.000Z',
        totalTracked: 10,
        breakingCount: 1,
        activeCount: 2,
        lingeringOverhangCount: 2,
        pricedInCount: 3,
        expiredCount: 2,
        rumorAndDebunkCount: 1,
        officialVerifiedCount: 2,
        dailyDiffSummaryTh: 'พบข่าวลือ 1 เรื่องที่ต้องตรวจสอบก่อนเทรด',
        overhangPressureScore: 74,
        items: [],
        lingeringItems: [],
        breakingAndActiveItems: [],
        expiredOrPricedInItems: [],
        rumorAndDebunkItems: [],
        dominoChains: [],
        upcoming48h: [
          {
            title: 'US Initial Jobless Claims',
            timeUtc: '2026-12-31T13:30:00.000Z',
            impact: 'HIGH',
            assets: ['SPY', 'BTC'],
            preEventGuidanceTh: 'ลด Leverage ก่อนประกาศตัวเลข',
          },
        ],
        stablecoinPegs: [],
        liveFeedsCount: 6,
      },
      freshness: [],
    },
    paper: {
      zeroKeyMode: true,
      equityUsd: 100000,
      cashUsd: 100000,
      unrealizedPnlUsd: 0,
      dailyRealizedPnlUsd: 0,
      limits: {
        maxOrderUsd: 15000,
        maxDailyLossPct: 3,
        maxAssetWeightPct: 25,
        maxOrdersPerMin: 12,
        killSwitchActive: false,
      },
      autoPilot: {
        enabled: false,
        intervalSec: 60,
        strategy: 'balanced_momentum',
        ticksCompleted: 0,
        tradesExecuted: 0,
        wins: 0,
        losses: 0,
        lastTickUtc: null,
        lastTickNote: '',
      },
      positions: [],
      ordersInLastMinute: 0,
      auditTrail: [],
    },
    autoGuard: null,
    rumorReplay: {
      updatedUtc: '2026-12-28T08:40:00.000Z',
      entries: [
        {
          id: 'r1',
          headline: 'OpenAI quantum key rumor',
          source: 'User',
          verdict: 'DEBUNKED_DENIED',
          verdictLabelTh: 'ข่าวลือ / ถูกปฏิเสธแล้ว',
          origin: 'USER_FACT_CHECK',
          primaryAsset: 'BTC',
          detectedUtc: '2026-12-26T09:00:00.000Z',
          priceAtDetectUsd: 49000,
          latestPriceUsd: 48000,
          moveNowPct: -2.04,
          move1hPct: -1.8,
          move24hPct: -2.04,
          move7dPct: null,
          minMoveObservedPct: -2.5,
          maxMoveObservedPct: 0.2,
          outcomeCode: 'FUD_DUMP_ACTIVE',
          outcomeLabelTh: 'แรงขายกดราคาต่อเนื่อง',
        },
      ],
      stats: {
        totalTracked: 1,
        debunkedOrRumorCount: 1,
        avgMoveNowPct: -2.04,
        fakeOutOrMutedPct: 75,
        summaryTh: '1 ข่าวลือ',
      },
    },
    integrity: null,
    investHub: null,
    memory: null,
    botsSummary: null,
    botRows: [],
    dossier: {
      ok: true,
      priceStructures: [btcStruct],
      derivativesMacro: {
        orderbook_imbalance: {
          BTC: { obi_pct: -51.2, bid_usd_k: 38.1, ask_usd_k: 118.1, spread_bps: 0, bias: 'ASK_DOMINANT' },
        },
        taker_cvd: {
          BTC: { taker_buy_pct: 73, taker_buy_usd_m: 0.036, taker_sell_usd_m: 0.013, net_cvd_usd_m: 0.023, pressure: 'BUY_AGGRESSION' },
        },
        liquidation_clusters: {
          BTC: {
            spot: 48000,
            long_liq_zones: [{ leverage: '50x', price: 47100, dist_pct: -1.8, est_usd_m: 110.9 }],
            short_liq_zones: [{ leverage: '50x', price: 48900, dist_pct: 1.8, est_usd_m: 110.9 }],
          },
        },
        macro_liquidity: {
          fed_net_liquidity: { net_liq_usd_bn: 5774.8, delta_4w_usd_bn: -15.9, regime: 'DRAINING' },
          hy_credit_oas_pct: 3.6,
          yield_curve_10y2y: 0.17,
          yield_curve_10y3m: 0.57,
          real_yield_10y_pct: 2.88,
          us_m2_yoy_pct: 5.89,
          copper_gold: { ratio_x1000: 1.48, vs_ma60_pct: -4.5, chg_20d_pct: -3.8, regime: 'RISK_OFF_DEFENSIVE' },
        },
        polymarket_odds: [{ question: 'Fed hike Jan 2027?', yes_pct: 66.5, vol_24h_usd_k: 432 }],
      },
      screener: {
        sector_rotation: { sector_ranking: [{ sector: 'Energy', avg_ret_20d_pct: 2.32, n: 2 }] },
        squeeze_radar: [{ symbol: 'AUDUSD', vol_20d_pct: 4.9, vol_60d_pct: 6.7, ratio: 0.73, vol_percentile_1y: 0.8, squeeze: true }],
      },
      institutional: {
        options_iv_surface: {
          currencies: {
            BTC: { atm_iv_pct: 56.96, realized_vol_pct: 74.3, skew_25d_rr: 6.74, skew_signal: 'PUT_FEAR_PREMIUM', total_oi_contracts: 322512 },
          },
        },
      },
      zeroKeyIntel: {
        updatedUtc: '2026-12-28T08:40:00.000Z',
        sourcesOk: ['FRED_CSV', 'BINANCE_PAXG_1H', 'FRANKFURTER_ECB', 'SEC_EDGAR'],
        fred: {
          dfii10: { id: 'DFII10', latestDate: '2026-12-26', latestValue: 2.07, prevValue: 2.1, delta1: -0.03, delta5: -0.09, yoyPct: null },
          dgs10: { id: 'DGS10', latestDate: '2026-12-26', latestValue: 4.47, prevValue: 4.5, delta1: -0.03, delta5: -0.06, yoyPct: null },
          dtwexbgs: { id: 'DTWEXBGS', latestDate: '2026-12-26', latestValue: 119.17, prevValue: 119.5, delta1: -0.33, delta5: -0.5, yoyPct: null },
          cpiaucns: { id: 'CPIAUCNS', latestDate: '2026-11-01', latestValue: 325.25, prevValue: 324.8, delta1: 0.45, delta5: 1.5, yoyPct: 2.95 },
          goldMacroBias: 'TAILWIND',
          summaryTh: 'มหภาคหนุนทอง · Real Yield 10Y (DFII10) = 2.07%',
        },
        paxgGold: {
          paxgPrice: 3585.5,
          gcFuturesPrice: 3610,
          basisUsd: -24.5,
          basisPct: -0.68,
          basisWarningTh: 'ระวัง Basis PAXG vs GC=F ห่าง -$24.50 (-0.68%)',
          high24h: 3598,
          low24h: 3550,
          high72h: 3615,
          low72h: 3520,
          atr1hUsd: 9.2,
          intradayTrend: 'UP_1H',
          intradayTrendTh: '1H โครงสร้างยกฐานสูงขึ้น (HH / HL)',
          takerBuyPct: 61.5,
          buyVolUsd: 420000,
          sellVolUsd: 262000,
          netDeltaUsd: 158000,
          flowLabelTh: 'แรงซื้อเคาะขวาเด่น (61.5%)',
          xautKrakenPrice: 3583.0,
          xautDiffPct: 0.07,
        },
        fxReference: { date: '2026-12-26', EURUSD: 1.055, GBPUSD: 1.266, USDJPY: 157.5, USDTHB: 34.09 },
        calendar: { blackoutActive: false, blackoutReasonTh: '', activeEvent: null, upcomingHighImpact: [] },
        headlines: [{ title: 'Gold rises as real yields soften', link: 'https://example.com', pubDate: '', source: 'Yahoo RSS' }],
        secFilings: [{ symbol: 'NVDA', form: '8-K', filingDate: '2026-12-22', description: 'Current report' }],
      },
      mt5Desk: {
        accountName: 'MT5 Practice Desk (Demo $10,000)',
        evalCyclesCount: 12,
        autoScoutEnabled: true,
        summary: {
          initialBalanceUsd: 10000,
          balanceUsd: 10320,
          equityUsd: 10320,
          unrealizedPnlUsd: 0,
          realizedPnlUsd: 320,
          grossRealizedPnlUsd: 320,
          totalAccruedSwapUsd: 0,
          totalEstimatedSlippageUsd: 0,
          netReturnPct: 3.2,
          maxDrawdownPct: 1.1,
          dailyDrawdownPct: 0,
          killSwitchStatus: 'NORMAL',
          killSwitchNoteTh: 'ปกติ',
          openCount: 0,
          totalClosed: 4,
          wins: 3,
          losses: 1,
          winRatePct: 75,
          profitFactor: 4.2,
          avgRMultiple: 0.8,
          expectancyUsd: 80,
          bySymbol: [],
          topLessonsTh: ['คู่ XAUUSD ทำผลงานเด่น'],
          reflectionForGeminiTh: '- **บัญชีซ้อม MT5 (Server Forward-Test)**: Balance $10,320.00 | Win Rate 75%',
        },
      },
    },
  });

  assert.equal(bundle.fileName, ALINA_DRIVE_BRIEF_NAME);
  assert.equal(bundle.sectionsSummary.length, 7);
  assert.equal(bundle.completeness.structuresCount, 1);
  assert.equal(bundle.completeness.hasMacroLiquidity, true);
  assert.equal(bundle.completeness.hasOrderflowLiq, true);
  assert.equal(bundle.completeness.hasOptionsIv, true);
  assert.equal(bundle.completeness.hasSectorsSqueeze, true);
  assert.match(bundle.markdown, /หมวด 1\. ตำราตัดสินใจ/);
  assert.match(bundle.markdown, /Core-Satellite \(80\/20\)/);
  assert.match(bundle.markdown, /เข้าเกณฑ์ตำรา \[ขาลง \+ กลัวสุดขีด \+ VIX สูง\]/);
  assert.match(bundle.markdown, /DRAINING/);
  assert.match(bundle.markdown, /ASK_DOMINANT/);
  assert.match(bundle.markdown, /BUY_AGGRESSION/);
  assert.match(bundle.markdown, /\$47,100\.00/);
  assert.match(bundle.markdown, /PUT_FEAR_PREMIUM/);
  assert.match(bundle.markdown, /SQUEEZE ACTIVE/);
  assert.match(bundle.markdown, /Forced Bull vs Bear Debate/);
  assert.match(bundle.markdown, /MT5 Practice Desk/);
  assert.match(bundle.markdown, /Actionable MT5 Trade Ticket/);
  assert.match(bundle.markdown, /DFII10/);
  assert.match(bundle.markdown, /PAXG 1H/);
  assert.match(bundle.markdown, /SEC EDGAR/);
  assert.match(bundle.html, /<h1[^>]*>ALINA Market Lab/);
  assert.match(bundle.html, /<h2[^>]*>หมวด 7\./);
});

test('buildGeminiAppStarterPrompt and buildGeminiGemInstruction enforce Confluence & Forced Debate', () => {
  const prompt = buildGeminiAppStarterPrompt('BTC');
  assert.match(prompt, /@Google Drive/);
  assert.match(prompt, /ALINA_Live_Market_Brief/);
  assert.match(prompt, /Confluence Scorecard/);
  assert.match(prompt, /Forced Bull vs Bear Debate/);
  assert.match(prompt, /BTC/);

  const gem = buildGeminiGemInstruction();
  assert.match(gem, /TradingAgents/);
  assert.match(gem, /Liquidation Clusters/);
  assert.match(gem, /Half-Kelly/);
});
