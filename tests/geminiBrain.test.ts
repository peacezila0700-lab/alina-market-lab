import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGeminiError,
  generateWithFlexibleGemini,
  getPreferredEnvModel,
  resetGeminiDiscoveryCache,
  resolveGeminiModels,
  synthesizeOmegaCoBrainWithGemini,
  type GeminiClientLike,
} from '../src/lib/geminiBrain';
import {
  buildNewsLifecycleReport,
  DEFAULT_COMMANDER_DIRECTIVE,
  runAutonomousMlSynthesis,
} from '../src/lib/omegaEngine';

test('getPreferredEnvModel honors active Gemini overrides and ignores deprecated model strings', () => {
  const prev = process.env.GEMINI_MODEL;
  try {
    process.env.GEMINI_MODEL = 'models/gemini-3-flash-preview';
    assert.equal(getPreferredEnvModel(), 'gemini-3-flash-preview');

    process.env.GEMINI_MODEL = 'gemini-1.5-pro';
    assert.equal(getPreferredEnvModel(), null);

    process.env.GEMINI_MODEL = 'gemini-2.0-flash';
    assert.equal(getPreferredEnvModel(), null);
  } finally {
    if (prev === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prev;
  }
});

test('resolveGeminiModels filters deprecated/non-text models and builds prioritized failover list', async () => {
  resetGeminiDiscoveryCache();
  const mockAi: GeminiClientLike = {
    models: {
      list: async () =>
        (async function* () {
          yield { name: 'models/gemini-1.5-flash', supportedActions: ['generateContent'] };
          yield { name: 'models/gemini-2.0-flash-exp', supportedActions: ['generateContent'] };
          yield { name: 'models/imagen-4.0-generate-001', supportedActions: ['predict'] };
          yield { name: 'models/gemini-3-flash-preview', supportedActions: ['generateContent'] };
          yield { name: 'models/gemini-4-hydrogen', supportedActions: ['generateContent'] };
        })(),
      generateContent: async () => ({ text: 'ok' }),
    },
  };

  const models = await resolveGeminiModels(mockAi, 'gemini-custom-active');
  assert.equal(models[0], 'gemini-custom-active');
  assert.ok(models.includes('gemini-4-hydrogen'));
  assert.ok(models.includes('gemini-3-flash-preview'));
  assert.ok(models.includes('gemini-3.5-flash-lite'));
  assert.ok(!models.some((m) => /1\.5|2\.0|imagen/i.test(m)));
});

test('generateWithFlexibleGemini fails over on 404, retries without thinkingConfig on 400 thinking errors, and remembers working model', async () => {
  resetGeminiDiscoveryCache();
  const calls: Array<{ model: string; hasThinking: boolean }> = [];

  const mockAi: GeminiClientLike = {
    models: {
      list: async () =>
        (async function* () {
          yield { name: 'models/gemini-4-hydrogen', supportedActions: ['generateContent'] };
          yield { name: 'models/gemini-3-flash-preview', supportedActions: ['generateContent'] };
        })(),
      generateContent: async ({ model, config }) => {
        const hasThinking = Boolean(config && 'thinkingConfig' in config);
        calls.push({ model, hasThinking });

        if (model === 'gemini-4-hydrogen') {
          throw Object.assign(new Error('404 model not found'), { status: 404 });
        }
        if (model === 'gemini-3-flash-preview' && hasThinking) {
          throw Object.assign(new Error('INVALID_ARGUMENT: thinkingConfig not supported'), { status: 400 });
        }
        return { text: 'คำตอบจาก Gemini สำเร็จ' };
      },
    },
  };

  const first = await generateWithFlexibleGemini({ prompt: 'วิเคราะห์ BTC' }, mockAi);
  assert.equal(first.model, 'gemini-3-flash-preview');
  assert.equal(first.text, 'คำตอบจาก Gemini สำเร็จ');
  assert.deepEqual(
    calls.map((c) => `${c.model}:${c.hasThinking}`),
    [
      'gemini-4-hydrogen:true',
      'gemini-3-flash-preview:true',
      'gemini-3-flash-preview:false',
    ]
  );

  // Subsequent call should prioritize cached lastWorkingModel ('gemini-3-flash-preview') first
  calls.length = 0;
  const second = await generateWithFlexibleGemini({ prompt: 'อัปเดตทองคำ' }, mockAi);
  assert.equal(second.model, 'gemini-3-flash-preview');
  assert.equal(calls[0].model, 'gemini-3-flash-preview');
});

test('classifyGeminiError aborts retries immediately on API_KEY_INVALID', async () => {
  const errInfo = classifyGeminiError(Object.assign(new Error('API_KEY_INVALID: bad key'), { status: 401 }));
  assert.equal(errInfo.code, 'API_KEY_INVALID');
  assert.equal(errInfo.retryNextModel, false);
});

test('synthesizeOmegaCoBrainWithGemini returns STANDBY_NO_KEY without key, ACTIVE JSON with Gemini, and FALLBACK_ERROR on failure', async () => {
  resetGeminiDiscoveryCache();
  const prevKey = process.env.GEMINI_API_KEY;
  const prevApiKey = process.env.API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.API_KEY;

  try {
    const newsReport = buildNewsLifecycleReport({
      nowMs: Date.parse('2026-12-11T12:00:00Z'),
      rawItems: [{ title: 'Fed steady rates', source: 'Reuters', publishedIso: '2026-12-11T09:00:00Z' }],
    });
    const cycle = runAutonomousMlSynthesis({
      cycleId: 1,
      trigger: 'BOOT',
      directive: DEFAULT_COMMANDER_DIRECTIVE,
      regimeLabelTh: 'ไซด์เวย์',
      isBearRegime: false,
      fearGreed: 45,
      vix: 18,
      pboPct: 40,
      evoBestOosPct: 3.5,
      evoSurvivorsCount: 2,
      alphaVault: {
        smartMoneyScore: 55,
        dixPct: 44,
        gexUsdM: 800,
        gprIndex: 120,
        ofrFsi: -1.1,
        btcMvrv: 1.4,
        btcDataFresh: true,
        optionsSkewLabel: 'Neutral',
        congressBuyRatioPct: 50,
      },
      newsReport,
    });

    const standby = await synthesizeOmegaCoBrainWithGemini({
      cycle,
      btcPriceUsd: 95000,
      spyPriceUsd: 590,
      goldPriceUsd: 3800,
      vix: 18,
      fearGreed: 45,
      pboPct: 40,
      evoBestOosPct: 3.5,
      evoSurvivorsCount: 2,
      dixPct: 44,
      gexUsdM: 800,
      ofrFsi: -1.1,
      gprIndex: 120,
      topLingeringHeadlines: [],
    });
    assert.equal(standby.provider, 'local_quant');
    assert.equal(standby.status, 'STANDBY_NO_KEY');

    const activeAi: GeminiClientLike = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            verdictTh: 'ถือแกนหลักสมดุล รอจังหวะย่อเก็บ',
            tacticalBiasTh: 'เน้น SPY และทองคำเป็นหลัก คุมสัดส่วนคริปโตไม่เกิน 15%',
            riskWarningTh: 'ระวัง VIX พุ่งเกิน 22 หากตัวเลขเงินเฟ้อสูงกว่าคาด',
            bullNoteTh: 'Dark Pool DIX ยังรองรับแรงซื้อสถาบัน',
            bearNoteTh: 'ข่าวค้างดอกเบี้ยสูงยังจำกัดอัพไซด์ระยะสั้น',
          }),
        }),
      },
    };

    const active = await synthesizeOmegaCoBrainWithGemini(
      {
        cycle,
        btcPriceUsd: 95000,
        spyPriceUsd: 590,
        goldPriceUsd: 3800,
        vix: 18,
        fearGreed: 45,
        pboPct: 40,
        evoBestOosPct: 3.5,
        evoSurvivorsCount: 2,
        dixPct: 44,
        gexUsdM: 800,
        ofrFsi: -1.1,
        gprIndex: 120,
        topLingeringHeadlines: ['Fed steady rates'],
      },
      activeAi
    );
    assert.equal(active.provider, 'gemini');
    assert.equal(active.status, 'ACTIVE');
    assert.ok(active.verdictTh?.includes('ถือแกนหลักสมดุล'));
    assert.ok(active.riskWarningTh?.includes('VIX'));

    const brokenAi: GeminiClientLike = {
      models: {
        generateContent: async () => {
          throw Object.assign(new Error('Service unavailable'), { status: 503 });
        },
      },
    };
    const fallback = await synthesizeOmegaCoBrainWithGemini(
      {
        cycle,
        btcPriceUsd: 95000,
        spyPriceUsd: 590,
        goldPriceUsd: 3800,
        vix: 18,
        fearGreed: 45,
        pboPct: 40,
        evoBestOosPct: 3.5,
        evoSurvivorsCount: 2,
        dixPct: 44,
        gexUsdM: 800,
        ofrFsi: -1.1,
        gprIndex: 120,
        topLingeringHeadlines: [],
      },
      brokenAi
    );
    assert.equal(fallback.provider, 'local_quant');
    assert.equal(fallback.status, 'FALLBACK_ERROR');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    if (prevApiKey !== undefined) process.env.API_KEY = prevApiKey;
  }
});

test('setPreferredUserModel, getGeminiConfigWarningTh, and Function Calling tools work cleanly', async () => {
  const {
    setPreferredUserModel,
    getPreferredUserModel,
    getGeminiConfigWarningTh,
  } = await import('../src/lib/geminiBrain');

  const prevModelEnv = process.env.GEMINI_MODEL;
  try {
    process.env.GEMINI_MODEL = 'AQ.' + 'Ab8RN6L_sample_token_mistakenly_here';
    const warn = getGeminiConfigWarningTh();
    assert.ok(warn && warn.includes('GEMINI_MODEL'), 'Should warn when token is put inside GEMINI_MODEL');

    const bad = setPreferredUserModel('gemini-1.5-pro');
    assert.equal(bad.ok, false);
    const keyMistake = setPreferredUserModel('AIza' + 'SyFakeKey1234567890');
    assert.equal(keyMistake.ok, false);

    const good = setPreferredUserModel('gemini-4-neon');
    assert.equal(good.ok, true);
    assert.equal(getPreferredUserModel(), 'gemini-4-neon');

    // Mock multi-turn tool call loop
    resetGeminiDiscoveryCache();
    let callCount = 0;
    const toolAi: GeminiClientLike = {
      models: {
        generateContent: async () => {
          callCount += 1;
          if (callCount === 1) {
            return {
              functionCalls: [{ name: 'get_live_quotes', args: { symbols: 'BTC' } }],
            };
          }
          return { text: 'ราคา BTC ล่าสุด $90,000 (+2.5%)' };
        },
      },
    };
    const res = await generateWithFlexibleGemini(
      {
        prompt: 'เช็กราคา BTC',
        tools: [{ name: 'get_live_quotes', description: 'Get quotes', parameters: {} }],
        onToolCall: async (name) => ({ tool: name, BTC: 90000 }),
      },
      toolAi
    );
    assert.equal(res.model, 'gemini-4-neon');
    assert.deepEqual(res.toolsUsed, ['get_live_quotes']);
    assert.ok(res.text.includes('90,000'));
    setPreferredUserModel('auto');
  } finally {
    if (prevModelEnv === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModelEnv;
  }
});

