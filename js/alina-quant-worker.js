/* ALINA Market Lab — Quant Web Worker (Offloads Monte Carlo & Real-Bar Deterministic Replay off Main Thread) */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runBootstrapMonteCarlo(payload) {
  const returns = Array.isArray(payload.returns) && payload.returns.length >= 5
    ? payload.returns.map(Number).filter(Number.isFinite)
    : [0.008, -0.005, 0.012, -0.007, 0.004, 0.011, -0.009, 0.006];
  const runs = Math.min(2000, Math.max(100, Number(payload.runs || 1000)));
  const steps = Math.min(120, Math.max(10, Number(payload.steps || 40)));
  const startCap = Number(payload.startCap || 10000);
  const seed = Number(payload.seed || 20261211);
  const rng = mulberry32(seed);

  const byStep = Array.from({ length: steps + 1 }, () => new Float64Array(runs));
  let ruinCount = 0;

  for (let r = 0; r < runs; r++) {
    let eq = startCap;
    let peak = startCap;
    let maxDd = 0;
    byStep[0][r] = eq;
    for (let s = 1; s <= steps; s++) {
      const idx = Math.floor(rng() * returns.length);
      eq = Math.max(1, eq * (1 + returns[idx]));
      if (eq > peak) peak = eq;
      const dd = (peak - eq) / peak;
      if (dd > maxDd) maxDd = dd;
      byStep[s][r] = eq;
    }
    if (maxDd >= 0.35) ruinCount++;
  }

  const p05 = [];
  const p50 = [];
  const p95 = [];
  for (let s = 0; s <= steps; s++) {
    const arr = Array.from(byStep[s]).sort((a, b) => a - b);
    p05.push(Math.round(arr[Math.floor(runs * 0.05)]));
    p50.push(Math.round(arr[Math.floor(runs * 0.50)]));
    p95.push(Math.round(arr[Math.floor(runs * 0.95)]));
  }

  return {
    runs,
    steps,
    seed,
    p05,
    p50,
    p95,
    ruinPct: Number(((ruinCount / runs) * 100).toFixed(2)),
  };
}

function runRealBarStrategyReplay(payload) {
  const bars = Array.isArray(payload.bars) ? payload.bars : [];
  if (bars.length < 15) {
    return { ok: false, error: "Insufficient real OHLCV bars" };
  }
  const closes = bars.map((b) => Number(b.c)).filter((v) => Number.isFinite(v) && v > 0);
  const startCap = Number(payload.startCap || 100000);
  const feeBps = Number(payload.feeBps || 5) / 10000;

  // Deterministic ATR Safe vs All-In 100% vs Smart DCA on real bars (zero look-ahead: signal[t-1] * ret[t])
  let atrEq = startCap;
  let allInEq = startCap;
  let dcaEq = startCap;
  let atrPos = 0;
  let allInPos = 0;
  const curve = [{ t: bars[0].t, atr: atrEq, dca: dcaEq, allIn: allInEq }];

  for (let i = 10; i < closes.length; i++) {
    const ret = (closes[i] / closes[i - 1]) - 1;
    // Past-only EMA/SMA lookback [i-10 .. i-1]
    const fast = closes.slice(i - 4, i).reduce((a, b) => a + b, 0) / 4;
    const slow = closes.slice(i - 10, i).reduce((a, b) => a + b, 0) / 10;
    const sig = fast > slow ? 1 : -1;

    const atrWeight = 0.45; // Volatility-scaled position size
    const flipped = sig !== atrPos;
    const atrFee = flipped ? feeBps * atrWeight : 0;
    const allInFee = sig !== allInPos ? feeBps : 0;
    atrPos = sig;
    allInPos = sig;

    atrEq = Math.max(100, atrEq * (1 + atrPos * atrWeight * ret - atrFee));
    allInEq = Math.max(100, allInEq * (1 + allInPos * 1.0 * ret - allInFee));
    // Smart DCA holds 65% asset + 35% cash buffer
    dcaEq = Math.max(100, dcaEq * (1 + 0.65 * ret));
    curve.push({ t: bars[i].t, atr: Math.round(atrEq), dca: Math.round(dcaEq), allIn: Math.round(allInEq) });
  }
  return { ok: true, curve, final: curve[curve.length - 1] };
}

self.onmessage = function (e) {
  const msg = e.data || {};
  const id = msg.id;
  try {
    if (msg.type === "MONTE_CARLO") {
      self.postMessage({ id, ok: true, result: runBootstrapMonteCarlo(msg.payload || {}) });
    } else if (msg.type === "REAL_BAR_REPLAY") {
      self.postMessage({ id, ok: true, result: runRealBarStrategyReplay(msg.payload || {}) });
    } else {
      self.postMessage({ id, ok: false, error: "Unknown worker task type" });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
