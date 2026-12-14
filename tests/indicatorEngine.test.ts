import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDICATOR_CATALOG_80,
  computeIndicatorSignals,
  getIndicatorMeta,
  runAdaptiveVsNonAdaptiveBenchmark,
  runIndicatorMultiYearSeries,
  type IndicatorOhlcvBar,
} from '../src/lib/indicatorEngine.ts';

function buildRealisticTestBars(count = 260): IndicatorOhlcvBar[] {
  const bars: IndicatorOhlcvBar[] = [];
  let px = 100;
  const startMs = Date.UTC(2024, 0, 1);
  for (let i = 0; i < count; i++) {
    // Mix trending segments, sideways chop, and a volatility shock
    const regimeWave =
      i < 90
        ? 0.0028 + Math.sin(i * 0.21) * 0.011
        : i < 165
        ? Math.sin(i * 0.65) * 0.013 - 0.0005
        : i < 200
        ? (i % 2 === 0 ? 0.026 : -0.024)
        : 0.0032 + Math.cos(i * 0.14) * 0.009;
    const o = px;
    const c = Math.max(5, o * (1 + regimeWave));
    const span = Math.max(Math.abs(c - o) * 1.4, o * 0.008);
    const h = Math.max(o, c) + span * 0.45;
    const l = Math.max(1, Math.min(o, c) - span * 0.45);
    const v = 100_000 * (1 + Math.abs(regimeWave) * 40 + (i % 7) * 0.12);
    const d = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    bars.push({ date: d, o, h, l, c, v });
    px = c;
  }
  return bars;
}

test('INDICATOR_CATALOG_80 contains 80 unique indicators cleanly split into Adaptive and Non-Adaptive', () => {
  assert.equal(INDICATOR_CATALOG_80.length, 80);
  const ids = new Set(INDICATOR_CATALOG_80.map((m) => m.id));
  assert.equal(ids.size, 80);

  const adaptive = INDICATOR_CATALOG_80.filter((m) => m.adaptiveType === 'adaptive');
  const nonAdaptive = INDICATOR_CATALOG_80.filter((m) => m.adaptiveType === 'non_adaptive');
  assert.equal(adaptive.length, 30);
  assert.equal(nonAdaptive.length, 50);

  const lorentz = getIndicatorMeta('lorentzian_knn');
  assert.equal(lorentz.adaptiveType, 'adaptive');
  assert.match(lorentz.formulaLabelTh, /Lorentzian/i);

  const kama = getIndicatorMeta('kama_adaptive');
  assert.equal(kama.adaptiveType, 'adaptive');
  assert.match(kama.mechanismTh, /Efficiency Ratio/);

  const macd = getIndicatorMeta('macd');
  assert.equal(macd.adaptiveType, 'non_adaptive');
});

test('All 80 indicators compute distinct causal signals with zero clone collisions and zero lookahead', () => {
  const bars = buildRealisticTestBars(260);
  const signatures = new Map<string, string[]>();

  for (const meta of INDICATOR_CATALOG_80) {
    const sig = computeIndicatorSignals(bars, meta.id);
    assert.equal(sig.length, bars.length);
    const key = sig.slice(60).join(',');
    const prev = signatures.get(key) || [];
    prev.push(meta.id);
    signatures.set(key, prev);
  }

  const duplicates = Array.from(signatures.values()).filter((list) => list.length > 1);
  assert.deepEqual(duplicates, [], `Duplicate signal vectors found: ${JSON.stringify(duplicates)}`);

  // Strict zero-lookahead test on KAMA, FRAMA, Kalman, Lorentzian, Hurst
  const alteredBars = bars.map((b, i) =>
    i >= 180 ? { ...b, o: b.o * 1.45, h: b.h * 1.5, l: b.l * 1.35, c: b.c * 1.48, v: b.v * 3 } : b
  );
  for (const id of ['kama_adaptive', 'frama_fractal', 'kalman_trend', 'lorentzian_knn', 'hurst_adaptive', 'macd']) {
    const orig = computeIndicatorSignals(bars, id);
    const mod = computeIndicatorSignals(alteredBars, id);
    assert.deepEqual(
      orig.slice(0, 180),
      mod.slice(0, 180),
      `Lookahead leak detected in ${id} before bar 180`
    );
  }
});

test('runIndicatorMultiYearSeries and runAdaptiveVsNonAdaptiveBenchmark produce valid non-NaN metrics', () => {
  const bars = buildRealisticTestBars(280);
  const single = runIndicatorMultiYearSeries(bars, 'kama_adaptive', 'BTC');
  assert.equal(single.adaptiveType, 'adaptive');
  assert.ok(single.dailyPoints.length === bars.length - 1);
  assert.ok(single.yearlyTable.length >= 1);
  assert.ok(Number.isFinite(single.summary.netRetPct));
  assert.ok(Number.isFinite(single.summary.maxDdPct) && single.summary.maxDdPct >= 0);

  const bench = runAdaptiveVsNonAdaptiveBenchmark(bars, 'SPY');
  assert.equal(bench.adaptive.count, 30);
  assert.equal(bench.nonAdaptive.count, 50);
  assert.equal(bench.adaptive.topIndicators.length, 5);
  assert.equal(bench.nonAdaptive.topIndicators.length, 5);
  assert.ok(Number.isFinite(bench.adaptive.avgNetRetPct));
  assert.ok(Number.isFinite(bench.nonAdaptive.avgNetRetPct));
  assert.ok(bench.honestSummaryTh.includes('Adaptive'));
  assert.ok(bench.honestSummaryTh.includes('Non-Adaptive'));
});
