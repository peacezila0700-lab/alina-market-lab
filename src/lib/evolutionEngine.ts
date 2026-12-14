import type { OhlcvBar } from './experimentEngine';

export type GeneFamily =
  | 'EMA_CROSS'
  | 'DONCHIAN_BREAKOUT'
  | 'RSI_REVERT'
  | 'BOLLINGER_MR'
  | 'SUPERTREND_ATR'
  | 'DUAL_MOMENTUM';

export type SizingGene = 'FIXED' | 'VOL_TARGET' | 'HALF_KELLY';

export interface StrategyGenome {
  id: string;
  fingerprint: string;
  family: GeneFamily;
  fastPeriod: number;
  slowPeriod: number;
  stopAtrMult: number;
  takeProfitAtrMult: number;
  maxHoldBars: number;
  trendFilterPeriod: number; // 0 = off, else SMA period
  sizing: SizingGene;
  generationBorn: number;
  origin: 'SEED' | 'CROSSOVER' | 'MUTATION';
  labelTh: string;
}

export interface SplitMetrics {
  netReturnPct: number;
  maxDrawdownPct: number;
  sharpeApprox: number;
  calmarApprox: number;
  winRatePct: number;
  trades: number;
  feeBurnPct: number;
  stress2xReturnPct: number;
}

export interface EvaluatedGenome {
  genome: StrategyGenome;
  train: SplitMetrics;
  val: SplitMetrics;
  oos: SplitMetrics;
  overfitGapPct: number;
  fitnessScore: number;
  passed: boolean;
  verdictTh: string;
  failReasonCode?: 'OVERFIT' | 'DRAWDOWN' | 'FEE_BURN' | 'LOW_SAMPLE' | 'NEGATIVE_OOS';
}

export interface GenerationSummary {
  generation: number;
  bestTrainPct: number;
  bestOosPct: number;
  avgOosPct: number;
  survivorsCount: number;
  prunedCount: number;
  championLabelTh: string;
}

export interface BanditAllocation {
  genomeId: string;
  labelTh: string;
  family: GeneFamily;
  oosReturnPct: number;
  oosMaxDdPct: number;
  posteriorWinProb: number;
  weightPct: number;
}

export interface EvolutionRunResult {
  runId: string;
  ts: string;
  symbol: string;
  barsUsed: number;
  generationsCompleted: number;
  populationSize: number;
  feeMultiplier: number;
  purgedEmbargoBars: number;
  buyHoldOosPct: number;
  generationCurve: GenerationSummary[];
  hallOfFame: EvaluatedGenome[];
  nearMissCandidates?: EvaluatedGenome[];
  graveyardPruned: Array<{
    fingerprint: string;
    labelTh: string;
    trainPct: number;
    oosPct: number;
    maxDdPct: number;
    reasonTh: string;
  }>;
  banditWeights: BanditAllocation[];
  summaryTh: string;
}

export interface EvolutionLabState {
  updatedUtc: string;
  totalRuns: number;
  totalGenomesEvaluated: number;
  blacklistedFingerprints: string[];
  latestRun: EvolutionRunResult | null;
  history: Array<{
    runId: string;
    ts: string;
    symbol: string;
    generationsCompleted: number;
    bestOosPct: number;
    buyHoldOosPct: number;
    survivorsCount: number;
    summaryTh: string;
  }>;
}

/** Deterministic PRNG (Mulberry32) so tests and reproducible evolutions work identically */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildGenomeFingerprint(g: Omit<StrategyGenome, 'id' | 'fingerprint' | 'labelTh' | 'generationBorn' | 'origin'>): string {
  return [
    g.family,
    g.fastPeriod,
    g.slowPeriod,
    g.stopAtrMult.toFixed(1),
    g.takeProfitAtrMult.toFixed(1),
    g.maxHoldBars,
    g.trendFilterPeriod,
    g.sizing,
  ].join('|');
}

export function formatGenomeLabelTh(g: Omit<StrategyGenome, 'id' | 'fingerprint' | 'labelTh'>): string {
  const famName: Record<GeneFamily, string> = {
    EMA_CROSS: 'EMA ตัดขึ้นลง',
    DONCHIAN_BREAKOUT: 'Donchian เบรกกรอบ',
    RSI_REVERT: 'RSI สวนรอบย่อ',
    BOLLINGER_MR: 'Bollinger เด้งขอบล่าง',
    SUPERTREND_ATR: 'Supertrend ตามเทรนด์',
    DUAL_MOMENTUM: 'Dual Momentum คู่',
  };
  const sizingName: Record<SizingGene, string> = {
    FIXED: 'ไม้คงที่',
    VOL_TARGET: 'คุมผันผวน',
    HALF_KELLY: 'Half-Kelly',
  };
  const filterNote = g.trendFilterPeriod > 0 ? ` · กรอง SMA${g.trendFilterPeriod}` : '';
  return `${famName[g.family]} (${g.fastPeriod}/${g.slowPeriod} · SL ${g.stopAtrMult.toFixed(1)}×ATR · TP ${g.takeProfitAtrMult.toFixed(1)}×ATR${filterNote} · ${sizingName[g.sizing]})`;
}

function makeGenome(
  core: Omit<StrategyGenome, 'id' | 'fingerprint' | 'labelTh'>,
  idx: number
): StrategyGenome {
  const fingerprint = buildGenomeFingerprint(core);
  return {
    ...core,
    id: `dna_g${core.generationBorn}_${idx}`,
    fingerprint,
    labelTh: formatGenomeLabelTh(core),
  };
}

function calcSma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(0);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out[i] = i >= period - 1 ? sum / period : sum / (i + 1);
  }
  return out;
}

function calcEma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(0);
  const k = 2 / (period + 1);
  for (let i = 0; i < values.length; i++) {
    out[i] = i === 0 ? values[0] : values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function calcAtr(bars: OhlcvBar[], period = 14): number[] {
  const out = new Array<number>(bars.length).fill(0);
  let prevAtr = 0;
  for (let i = 0; i < bars.length; i++) {
    const tr =
      i === 0
        ? bars[i].h - bars[i].l
        : Math.max(
            bars[i].h - bars[i].l,
            Math.abs(bars[i].h - bars[i - 1].c),
            Math.abs(bars[i].l - bars[i - 1].c)
          );
    prevAtr = i === 0 ? tr : (prevAtr * (period - 1) + tr) / period;
    out[i] = Math.max(prevAtr, bars[i].c * 0.002);
  }
  return out;
}

function calcRsi(closes: number[], period: number): number[] {
  const out = new Array<number>(closes.length).fill(50);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    if (i <= period) {
      avgGain += g / period;
      avgLoss += l / period;
    } else {
      avgGain = (avgGain * (period - 1) + g) / period;
      avgLoss = (avgLoss * (period - 1) + l) / period;
    }
    const rs = avgLoss <= 1e-12 ? 100 : avgGain / avgLoss;
    out[i] = 100 - 100 / (1 + rs);
  }
  return out;
}

/** Zero-lookahead backtest of a single genome on a slice of OHLCV bars */
export function backtestGenomeOnBars(
  bars: OhlcvBar[],
  genome: StrategyGenome,
  feeBpsPerSide = 8,
  feeMultiplier = 1
): SplitMetrics {
  if (bars.length < 40) {
    return {
      netReturnPct: 0,
      maxDrawdownPct: 0,
      sharpeApprox: 0,
      calmarApprox: 0,
      winRatePct: 0,
      trades: 0,
      feeBurnPct: 0,
      stress2xReturnPct: 0,
    };
  }

  const closes = bars.map((b) => b.c);
  const atr = calcAtr(bars, 14);
  const emaFast = calcEma(closes, genome.fastPeriod);
  const emaSlow = calcEma(closes, genome.slowPeriod);
  const rsi = calcRsi(closes, Math.max(5, Math.min(28, genome.fastPeriod)));
  const smaMid = calcSma(closes, genome.slowPeriod);
  const trendSma = genome.trendFilterPeriod > 0 ? calcSma(closes, genome.trendFilterPeriod) : null;

  const baseCostRate = ((feeBpsPerSide * feeMultiplier) / 10000);
  const stressCostRate = ((feeBpsPerSide * 2) / 10000);

  let equity = 10000;
  let stressEquity = 10000;
  let peak = equity;
  let maxDd = 0;
  let inPos = false;
  let entryPx = 0;
  let stopPx = 0;
  let tpPx = 0;
  let holdCount = 0;
  let posWeight = 1;
  let trades = 0;
  let wins = 0;
  let feeBurn = 0;
  const dailyRets: number[] = [];

  let stBullish = true;
  let stLowerBand = closes[0] - 2 * atr[0];
  let stUpperBand = closes[0] + 2 * atr[0];

  const warmup = Math.max(25, genome.slowPeriod + 2, genome.trendFilterPeriod + 1);
  for (let i = warmup; i < bars.length; i++) {
    const prevIdx = i - 1; // STRICT ZERO-LOOKAHEAD: signal computed strictly from bar i-1!
    const prevClose = closes[prevIdx];
    const bar = bars[i];
    const prevEquity = equity;

    // Update stateful Supertrend ATR trailing bands on prevIdx (zero lookahead)
    const midPx = (bars[prevIdx].h + bars[prevIdx].l) / 2;
    const rawLower = midPx - 2.0 * atr[prevIdx];
    const rawUpper = midPx + 2.0 * atr[prevIdx];
    stLowerBand = rawLower > stLowerBand || closes[Math.max(0, prevIdx - 1)] < stLowerBand ? rawLower : stLowerBand;
    stUpperBand = rawUpper < stUpperBand || closes[Math.max(0, prevIdx - 1)] > stUpperBand ? rawUpper : stUpperBand;
    if (stBullish && prevClose < stLowerBand) stBullish = false;
    else if (!stBullish && prevClose > stUpperBand) stBullish = true;

    // 1. Check exits on current bar if in position
    if (inPos) {
      holdCount++;
      let exitPx: number | null = null;
      if (bar.o <= stopPx) {
        // Gap-down at open fills at open price rather than idealized stopPx
        exitPx = bar.o;
      } else if (bar.o >= tpPx) {
        // Gap-up beyond take-profit fills at open price
        exitPx = bar.o;
      } else if (bar.l <= stopPx) {
        exitPx = stopPx;
      } else if (bar.h >= tpPx) {
        exitPx = tpPx;
      } else if (holdCount >= genome.maxHoldBars) {
        exitPx = bar.c;
      } else {
        // Strategy-specific exit from bar i-1
        let donchianLow = Infinity;
        const exitLookback = Math.max(5, Math.round(genome.fastPeriod * 0.6));
        for (let k = Math.max(0, prevIdx - exitLookback); k < prevIdx; k++) {
          if (bars[k].l < donchianLow) donchianLow = bars[k].l;
        }
        const bearish =
          (genome.family === 'EMA_CROSS' && emaFast[prevIdx] < emaSlow[prevIdx]) ||
          (genome.family === 'RSI_REVERT' && rsi[prevIdx] > 66) ||
          (genome.family === 'BOLLINGER_MR' && prevClose >= smaMid[prevIdx]) ||
          (genome.family === 'DONCHIAN_BREAKOUT' && prevClose < donchianLow) ||
          (genome.family === 'SUPERTREND_ATR' && !stBullish) ||
          (genome.family === 'DUAL_MOMENTUM' && prevClose < closes[Math.max(0, prevIdx - genome.slowPeriod)]);
        if (bearish) exitPx = bar.o;
      }

      if (exitPx !== null) {
        const grossRet = (exitPx - entryPx) / Math.max(1e-9, entryPx);
        const costRoundTrip = baseCostRate * 2;
        const stressRoundTrip = stressCostRate * 2;
        const netRet = (grossRet - costRoundTrip) * posWeight;
        const stressRet = (grossRet - stressRoundTrip) * posWeight;
        equity *= Math.max(0.1, 1 + netRet);
        stressEquity *= Math.max(0.1, 1 + stressRet);
        feeBurn += costRoundTrip * posWeight * 100;
        trades++;
        if (netRet > 0) wins++;
        inPos = false;
      }
    }

    // 2. Check entries from bar i-1 (executed at bar i open)
    if (!inPos && i < bars.length - 1) {
      const trendOk = !trendSma || prevClose > trendSma[prevIdx];
      let buySignal = false;

      if (genome.family === 'EMA_CROSS') {
        buySignal = emaFast[prevIdx] > emaSlow[prevIdx] && emaFast[prevIdx - 1] <= emaSlow[prevIdx - 1];
      } else if (genome.family === 'DONCHIAN_BREAKOUT') {
        let hi = -Infinity;
        for (let k = Math.max(0, prevIdx - genome.fastPeriod); k < prevIdx; k++) {
          if (bars[k].h > hi) hi = bars[k].h;
        }
        buySignal = prevClose > hi;
      } else if (genome.family === 'RSI_REVERT') {
        buySignal = rsi[prevIdx] < 34 && rsi[prevIdx] > rsi[prevIdx - 1];
      } else if (genome.family === 'BOLLINGER_MR') {
        let sumSq = 0;
        const win = Math.max(10, genome.slowPeriod);
        const start = Math.max(0, prevIdx - win + 1);
        const mean = smaMid[prevIdx];
        for (let k = start; k <= prevIdx; k++) {
          sumSq += (closes[k] - mean) ** 2;
        }
        const std = Math.sqrt(sumSq / Math.max(1, prevIdx - start + 1));
        buySignal = prevClose < mean - 1.6 * std;
      } else if (genome.family === 'SUPERTREND_ATR') {
        buySignal = stBullish && prevClose > stLowerBand && prevClose > emaFast[prevIdx];
      } else {
        // DUAL_MOMENTUM
        const lookbackFast = Math.max(0, prevIdx - genome.fastPeriod);
        const lookbackSlow = Math.max(0, prevIdx - genome.slowPeriod);
        buySignal = prevClose > closes[lookbackFast] && prevClose > closes[lookbackSlow];
      }

      if (buySignal && trendOk) {
        inPos = true;
        entryPx = bar.o;
        holdCount = 0;
        const barAtr = atr[prevIdx];
        stopPx = Math.max(entryPx * 0.5, entryPx - genome.stopAtrMult * barAtr);
        tpPx = entryPx + genome.takeProfitAtrMult * barAtr;

        // Position sizing gene
        const dailyVol = barAtr / Math.max(1e-9, entryPx);
        if (genome.sizing === 'VOL_TARGET') {
          posWeight = Math.max(0.25, Math.min(1.0, 0.015 / Math.max(0.005, dailyVol)));
        } else if (genome.sizing === 'HALF_KELLY') {
          posWeight = Math.max(0.3, Math.min(0.85, 0.55 - dailyVol * 5));
        } else {
          posWeight = 0.85;
        }
      }
    }

    // Track mark-to-market daily return & drawdown
    const mtm = inPos
      ? equity * Math.max(0.1, 1 + ((bar.c - entryPx) / Math.max(1e-9, entryPx)) * posWeight)
      : equity;
    if (mtm > peak) peak = mtm;
    const dd = peak > 0 ? ((peak - mtm) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
    dailyRets.push(prevEquity > 0 ? (mtm - prevEquity) / prevEquity : 0);
  }

  // Close open position at last bar
  if (inPos) {
    const lastClose = bars[bars.length - 1].c;
    const grossRet = (lastClose - entryPx) / Math.max(1e-9, entryPx);
    const netRet = (grossRet - baseCostRate * 2) * posWeight;
    const stressRet = (grossRet - stressCostRate * 2) * posWeight;
    equity *= Math.max(0.1, 1 + netRet);
    stressEquity *= Math.max(0.1, 1 + stressRet);
    trades++;
    if (netRet > 0) wins++;
  }

  const netReturnPct = ((equity - 10000) / 10000) * 100;
  const stress2xReturnPct = ((stressEquity - 10000) / 10000) * 100;
  const meanR = dailyRets.reduce((a, b) => a + b, 0) / Math.max(1, dailyRets.length);
  const varR =
    dailyRets.reduce((a, b) => a + (b - meanR) ** 2, 0) / Math.max(1, dailyRets.length);
  const stdR = Math.sqrt(varR);
  const sharpeApprox = stdR > 1e-9 ? (meanR / stdR) * Math.sqrt(252) : 0;
  const calmarApprox = maxDd > 0.5 ? netReturnPct / maxDd : netReturnPct;

  return {
    netReturnPct: Number(netReturnPct.toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    sharpeApprox: Number(sharpeApprox.toFixed(2)),
    calmarApprox: Number(calmarApprox.toFixed(2)),
    winRatePct: trades > 0 ? Number(((wins / trades) * 100).toFixed(1)) : 0,
    trades,
    feeBurnPct: Number(feeBurn.toFixed(2)),
    stress2xReturnPct: Number(stress2xReturnPct.toFixed(2)),
  };
}

/** Evaluate a genome across strict Purged-Embargo Train / Validation / Holdout OOS splits */
export function evaluateGenomePurged(
  bars: OhlcvBar[],
  genome: StrategyGenome,
  embargoBars = 10,
  feeMultiplier = 1
): EvaluatedGenome {
  const n = bars.length;
  const trainEnd = Math.floor(n * 0.5);
  const valStart = Math.min(n - 45, trainEnd + embargoBars);
  const valEnd = Math.floor(n * 0.75);
  const oosStart = Math.min(n - 42, valEnd + embargoBars);

  const trainBars = bars.slice(0, trainEnd);
  const valBars = bars.slice(valStart, valEnd);
  const oosBars = bars.slice(oosStart);

  const train = backtestGenomeOnBars(trainBars, genome, 8, feeMultiplier);
  const val = backtestGenomeOnBars(valBars, genome, 8, feeMultiplier);
  const oos = backtestGenomeOnBars(oosBars, genome, 8, feeMultiplier);

  const overfitGapPct = Number((train.netReturnPct - oos.netReturnPct).toFixed(2));

  // Hard anti-overfit gates
  let failReasonCode: EvaluatedGenome['failReasonCode'];
  let verdictTh = 'ผ่านด่าน OOS + ค่าฟี 2× (เก็บเข้าหอเกียรติยศ)';
  let passed = true;

  if (oos.trades < 4) {
    passed = false;
    failReasonCode = 'LOW_SAMPLE';
    verdictTh = `คัดออก: ช่วง OOS ออกแค่ ${oos.trades} ไม้ ข้อมูลน้อยเกินไป เสี่ยงฟลุ๊ค`;
  } else if (oos.maxDrawdownPct > 32) {
    passed = false;
    failReasonCode = 'DRAWDOWN';
    verdictTh = `คัดออก: ช่วง OOS ย่อลึก -${oos.maxDrawdownPct.toFixed(1)}% เกินเพดาน 32%`;
  } else if (oos.netReturnPct <= 0) {
    passed = false;
    failReasonCode = 'NEGATIVE_OOS';
    verdictTh = `คัดออก: ข้อมูลจริง OOS ขาดทุน ${oos.netReturnPct.toFixed(2)}%`;
  } else if (oos.stress2xReturnPct <= -1) {
    passed = false;
    failReasonCode = 'FEE_BURN';
    verdictTh = `คัดออก: แพ้ค่าธรรมเนียม 2 เท่า (${oos.stress2xReturnPct.toFixed(2)}%)`;
  } else if (train.netReturnPct > 15 && overfitGapPct > Math.max(25, train.netReturnPct * 0.75)) {
    passed = false;
    failReasonCode = 'OVERFIT';
    verdictTh = `คัดออก: ฟิตอดีตหลอก (ซ้อม ${train.netReturnPct.toFixed(1)}% แต่ของจริงตกเหลือ ${oos.netReturnPct.toFixed(1)}%)`;
  }

  // Multi-objective fitness (balances Val + OOS, penalizes DD and overfit gap)
  const rawFitness =
    oos.calmarApprox * 18 +
    val.calmarApprox * 10 +
    oos.sharpeApprox * 12 +
    oos.stress2xReturnPct * 0.6 -
    Math.max(0, overfitGapPct) * 0.35 -
    Math.max(0, oos.maxDrawdownPct - 15) * 0.8 +
    (passed ? 20 : -15);

  return {
    genome,
    train,
    val,
    oos,
    overfitGapPct,
    fitnessScore: Number(rawFitness.toFixed(2)),
    passed,
    verdictTh,
    failReasonCode,
  };
}

const FAMILIES: GeneFamily[] = [
  'EMA_CROSS',
  'DONCHIAN_BREAKOUT',
  'RSI_REVERT',
  'BOLLINGER_MR',
  'SUPERTREND_ATR',
  'DUAL_MOMENTUM',
];
const SIZINGS: SizingGene[] = ['FIXED', 'VOL_TARGET', 'HALF_KELLY'];
const FILTER_CHOICES = [0, 50, 100, 200];

function randomGenome(rng: () => number, generationBorn: number, idx: number): StrategyGenome {
  const family = FAMILIES[Math.floor(rng() * FAMILIES.length)];
  const fastPeriod = 6 + Math.floor(rng() * 18); // 6..23
  const slowPeriod = Math.max(fastPeriod + 6, 18 + Math.floor(rng() * 48)); // 18..65
  const stopAtrMult = Number((1.4 + rng() * 2.2).toFixed(1));
  const takeProfitAtrMult = Number((2.2 + rng() * 4.5).toFixed(1));
  const maxHoldBars = 12 + Math.floor(rng() * 55);
  const trendFilterPeriod = FILTER_CHOICES[Math.floor(rng() * FILTER_CHOICES.length)];
  const sizing = SIZINGS[Math.floor(rng() * SIZINGS.length)];

  return makeGenome(
    {
      family,
      fastPeriod,
      slowPeriod,
      stopAtrMult,
      takeProfitAtrMult,
      maxHoldBars,
      trendFilterPeriod,
      sizing,
      generationBorn,
      origin: 'SEED',
    },
    idx
  );
}

function crossoverAndMutate(
  parentA: StrategyGenome,
  parentB: StrategyGenome,
  rng: () => number,
  generationBorn: number,
  idx: number
): StrategyGenome {
  const pick = <T,>(a: T, b: T): T => (rng() < 0.5 ? a : b);
  let family = pick(parentA.family, parentB.family);
  let fastPeriod = pick(parentA.fastPeriod, parentB.fastPeriod);
  let slowPeriod = pick(parentA.slowPeriod, parentB.slowPeriod);
  let stopAtrMult = pick(parentA.stopAtrMult, parentB.stopAtrMult);
  let takeProfitAtrMult = pick(parentA.takeProfitAtrMult, parentB.takeProfitAtrMult);
  let maxHoldBars = pick(parentA.maxHoldBars, parentB.maxHoldBars);
  let trendFilterPeriod = pick(parentA.trendFilterPeriod, parentB.trendFilterPeriod);
  let sizing = pick(parentA.sizing, parentB.sizing);

  let mutated = false;
  if (rng() < 0.25) {
    family = FAMILIES[Math.floor(rng() * FAMILIES.length)];
    mutated = true;
  }
  if (rng() < 0.55) {
    fastPeriod = Math.max(5, Math.min(30, fastPeriod + Math.round((rng() - 0.5) * 8)));
    mutated = true;
  }
  if (rng() < 0.55) {
    slowPeriod = Math.max(fastPeriod + 5, Math.min(90, slowPeriod + Math.round((rng() - 0.5) * 16)));
    mutated = true;
  }
  if (rng() < 0.45) {
    stopAtrMult = Number(Math.max(1.0, Math.min(4.5, stopAtrMult + (rng() - 0.5) * 0.9)).toFixed(1));
    mutated = true;
  }
  if (rng() < 0.45) {
    takeProfitAtrMult = Number(
      Math.max(stopAtrMult + 0.6, Math.min(8.0, takeProfitAtrMult + (rng() - 0.5) * 1.4)).toFixed(1)
    );
    mutated = true;
  }
  if (rng() < 0.35) {
    maxHoldBars = Math.max(8, Math.min(90, maxHoldBars + Math.round((rng() - 0.5) * 20)));
    mutated = true;
  }
  if (rng() < 0.3) {
    trendFilterPeriod = FILTER_CHOICES[Math.floor(rng() * FILTER_CHOICES.length)];
    mutated = true;
  }
  if (rng() < 0.3) {
    sizing = SIZINGS[Math.floor(rng() * SIZINGS.length)];
    mutated = true;
  }

  return makeGenome(
    {
      family,
      fastPeriod,
      slowPeriod,
      stopAtrMult,
      takeProfitAtrMult,
      maxHoldBars,
      trendFilterPeriod,
      sizing,
      generationBorn,
      origin: mutated ? 'MUTATION' : 'CROSSOVER',
    },
    idx
  );
}

/** Thompson Sampling Multi-Armed Bandit allocation weights across top surviving strategies */
export function computeThompsonBanditWeights(
  candidates: EvaluatedGenome[],
  seed = 1337
): BanditAllocation[] {
  const pool = candidates.slice(0, 5);
  if (pool.length === 0) return [];

  const rng = mulberry32(seed);
  // Beta-like posterior draw approximation via Wilson/Normal around win-rate + Sharpe bonus
  const scores = pool.map((ev) => {
    const alpha = Math.max(1, (ev.oos.winRatePct / 100) * Math.max(4, ev.oos.trades) + 1);
    const beta = Math.max(1, (1 - ev.oos.winRatePct / 100) * Math.max(4, ev.oos.trades) + 1);
    const mean = alpha / (alpha + beta);
    const std = Math.sqrt((alpha * beta) / ((alpha + beta) ** 2 * (alpha + beta + 1)));
    // Box-Muller sample
    const u1 = Math.max(1e-6, rng());
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const sampledProb = Math.max(0.05, Math.min(0.95, mean + z * std));
    const rewardFactor = Math.max(0.15, 1 + ev.oos.calmarApprox * 0.25 + (ev.passed ? 0.5 : 0));
    return { ev, sampledProb, raw: sampledProb * rewardFactor };
  });

  const sumRaw = scores.reduce((a, b) => a + b.raw, 0) || 1;
  let remaining = 100;
  return scores.map((s, idx) => {
    const isLast = idx === scores.length - 1;
    const weightPct = isLast ? Math.max(0, Number(remaining.toFixed(1))) : Number(((s.raw / sumRaw) * 100).toFixed(1));
    remaining = Number((remaining - weightPct).toFixed(1));
    return {
      genomeId: s.ev.genome.id,
      labelTh: s.ev.genome.labelTh,
      family: s.ev.genome.family,
      oosReturnPct: s.ev.oos.netReturnPct,
      oosMaxDdPct: s.ev.oos.maxDrawdownPct,
      posteriorWinProb: Number((s.sampledProb * 100).toFixed(1)),
      weightPct,
    };
  });
}

/** Run full multi-generation Genetic Evolution with Purged Embargo & Blacklist Memory */
export function runGeneticEvolution(params: {
  symbol: string;
  bars: OhlcvBar[];
  generations?: number;
  populationSize?: number;
  feeMultiplier?: number;
  existingBlacklist?: string[];
  seed?: number;
}): EvolutionRunResult {
  const generations = Math.max(2, Math.min(12, Math.round(params.generations ?? 5)));
  const populationSize = Math.max(8, Math.min(40, Math.round(params.populationSize ?? 16)));
  const feeMultiplier = Math.max(1, Math.min(3, Number(params.feeMultiplier ?? 1)));
  const embargoBars = 10;
  const rng = mulberry32(params.seed ?? Date.now());

  const blacklist = new Set<string>(params.existingBlacklist || []);
  const seenMap = new Map<string, EvaluatedGenome>();
  const generationCurve: GenerationSummary[] = [];
  const graveyardPruned: EvolutionRunResult['graveyardPruned'] = [];

  // Buy & Hold OOS benchmark
  const oosStart = Math.min(params.bars.length - 42, Math.floor(params.bars.length * 0.75) + embargoBars);
  const oosBars = params.bars.slice(Math.max(0, oosStart));
  const buyHoldOosPct =
    oosBars.length >= 2
      ? Number((((oosBars[oosBars.length - 1].c - oosBars[0].c) / Math.max(1e-9, oosBars[0].c)) * 100).toFixed(2))
      : 0;

  // Seed initial diverse population covering all 6 gene families
  let population: StrategyGenome[] = [];
  for (let i = 0; i < populationSize; i++) {
    let candidate = randomGenome(rng, 1, i + 1);
    let tries = 0;
    while (blacklist.has(candidate.fingerprint) && tries < 6) {
      candidate = randomGenome(rng, 1, i + 1 + tries * 100);
      tries++;
    }
    population.push(candidate);
  }

  for (let gen = 1; gen <= generations; gen++) {
    const evaluated: EvaluatedGenome[] = population.map((g) => {
      const cached = seenMap.get(g.fingerprint);
      if (cached) return cached;
      const ev = evaluateGenomePurged(params.bars, g, embargoBars, feeMultiplier);
      seenMap.set(g.fingerprint, ev);
      if (!ev.passed && !blacklist.has(g.fingerprint)) {
        blacklist.add(g.fingerprint);
        graveyardPruned.push({
          fingerprint: g.fingerprint,
          labelTh: g.labelTh,
          trainPct: ev.train.netReturnPct,
          oosPct: ev.oos.netReturnPct,
          maxDdPct: ev.oos.maxDrawdownPct,
          reasonTh: ev.verdictTh,
        });
      }
      return ev;
    });

    evaluated.sort((a, b) => b.fitnessScore - a.fitnessScore);
    const survivors = evaluated.filter((e) => e.passed);
    const bestTrain = Math.max(...evaluated.map((e) => e.train.netReturnPct));
    const bestOos = evaluated[0]?.oos.netReturnPct ?? 0;
    const avgOos =
      evaluated.reduce((acc, e) => acc + e.oos.netReturnPct, 0) / Math.max(1, evaluated.length);

    generationCurve.push({
      generation: gen,
      bestTrainPct: Number(bestTrain.toFixed(2)),
      bestOosPct: Number(bestOos.toFixed(2)),
      avgOosPct: Number(avgOos.toFixed(2)),
      survivorsCount: survivors.length,
      prunedCount: evaluated.length - survivors.length,
      championLabelTh: evaluated[0]?.genome.labelTh || '—',
    });

    if (gen < generations) {
      // Elitism: carry top 3 forward
      const nextPop: StrategyGenome[] = evaluated.slice(0, 3).map((e) => e.genome);
      const parents = evaluated.slice(0, Math.max(4, Math.ceil(populationSize / 2))).map((e) => e.genome);
      let childIdx = 1;
      while (nextPop.length < populationSize) {
        const pA = parents[Math.floor(rng() * parents.length)];
        const pB = parents[Math.floor(rng() * parents.length)];
        let child =
          nextPop.length >= populationSize - 2
            ? randomGenome(rng, gen + 1, childIdx)
            : crossoverAndMutate(pA, pB, rng, gen + 1, childIdx);
        let guard = 0;
        while (blacklist.has(child.fingerprint) && guard < 5) {
          child = randomGenome(rng, gen + 1, childIdx + guard * 50);
          guard++;
        }
        nextPop.push(child);
        childIdx++;
      }
      population = nextPop;
    }
  }

  const allEvaluated = Array.from(seenMap.values()).sort((a, b) => b.fitnessScore - a.fitnessScore);
  const passing = allEvaluated.filter((e) => e.passed);
  const hallOfFame = passing.slice(0, 6);
  const nearMissCandidates = passing.length === 0 ? allEvaluated.slice(0, 6) : undefined;
  const banditWeights =
    hallOfFame.length > 0 ? computeThompsonBanditWeights(hallOfFame, (params.seed ?? 42) + 7) : [];

  const top = hallOfFame[0];
  const summaryTh =
    passing.length > 0
      ? `วิวัฒนาการ ${generations} รุ่น (${allEvaluated.length} ยีน) บน ${params.symbol}: พบ ${passing.length} สูตรที่รอดด่าน OOS + ค่าฟี 2× (เด่นสุด ${top.oos.netReturnPct >= 0 ? '+' : ''}${top.oos.netReturnPct}% เทียบซื้อถือ ${buyHoldOosPct >= 0 ? '+' : ''}${buyHoldOosPct}%) และคัดสูตรพัง/ฟิตหลอกทิ้ง ${graveyardPruned.length} สูตร`
      : `วิวัฒนาการ ${generations} รุ่น (${allEvaluated.length} ยีน) บน ${params.symbol}: ยังไม่มีสูตรใดผ่านด่านความเข้มงวดครบทุกข้อ (ซื้อถือเฉยๆ OOS ${buyHoldOosPct >= 0 ? '+' : ''}${buyHoldOosPct}%) ระบบจึงไม่แนะนำให้รันบอทอัตโนมัติในรอบนี้`;

  return {
    runId: `evo_${Date.now()}`,
    ts: new Date().toISOString(),
    symbol: params.symbol,
    barsUsed: params.bars.length,
    generationsCompleted: generations,
    populationSize,
    feeMultiplier,
    purgedEmbargoBars: embargoBars,
    buyHoldOosPct,
    generationCurve,
    hallOfFame,
    nearMissCandidates,
    graveyardPruned: graveyardPruned.slice(0, 12),
    banditWeights,
    summaryTh,
  };
}
