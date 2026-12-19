/**
 * ALINA Clean 2.0 — Institutional Multi-Regime Stress Engine, Monte Carlo 1,000-Path
 * Bootstrap + Permutation Null Test, Correlation Trap Matrix, Head-to-Head Arena,
 * 6 Legendary Guru Scorecards, Turtle ATR Sizing, and Pre-Mortem / Personal Bias Engine.
 */

import type { OhlcvBar, StrategyParams } from './experimentEngine';
import { calcWilderAdx, DEFAULT_CHAMPION_PARAMS, runBarBacktest } from './experimentEngine';
import type { HomeBootstrapData, InstitutionalQuantData, StockDetailRaw } from './apiClient';

export interface DatedBar extends OhlcvBar {
  date: string; // YYYY-MM-DD
}

export interface FrictionConfig {
  commissionBps: number; // e.g. 5 bps one-way
  slippageBps: number; // e.g. 5 bps normal, 15 bps 3x stress
  fundingAnnualPct: number; // e.g. 0% stocks, 8-12% crypto perp drag
  fxTaxDragPct: number; // e.g. 0.5% FX conversion / withholding drag on gains
}

export interface RegimeStressWindowResult {
  id: string;
  labelTh: string;
  period: string;
  barsCount: number;
  netReturnPct: number;
  buyHoldReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  trades: number;
  frictionDragPct: number;
  verdictTh: string;
}

export interface MonteCarloSummary {
  iterations: number;
  sampleTrades: number;
  medianReturnPct: number;
  p05WorstReturnPct: number;
  p95BestReturnPct: number;
  backtestMaxDdPct: number;
  mc95WorstDdPct: number;
  probOfLossPct: number;
  permutationPValue: number;
  skillVerdictTh: string;
}

export interface ProStressReport {
  symbol: string;
  strategyId: string;
  strategyLabelTh: string;
  totalBars: number;
  dateStart: string;
  dateEnd: string;
  friction: FrictionConfig;
  fullPeriod: {
    netReturnPct: number;
    grossReturnPct: number;
    frictionDragPct: number;
    buyHoldReturnPct: number;
    maxDrawdownPct: number;
    sharpe: number;
    trades: number;
    winRatePct: number;
  };
  regimes: RegimeStressWindowResult[];
  monteCarlo: MonteCarloSummary;
}

export const PRO_STRATEGIES: Record<string, StrategyParams> = {
  champion: {
    ...DEFAULT_CHAMPION_PARAMS,
    id: 'champion',
    labelTh: 'ตัวควบคุมหลัก (EMA 12/34 · Balanced)',
  },
  turtle: {
    id: 'turtle',
    labelTh: 'Turtle Trend (EMA 20/55 · ตามเทรนด์ใหญ่)',
    fastEma: 20,
    slowEma: 55,
    rsiBuyMax: 72,
    rsiSellMin: 28,
    stopLossPct: 4.0,
    takeProfitPct: 12.0,
    adxMinTrend: 22,
    mode: 'trend',
  },
  defensive_mr: {
    id: 'defensive_mr',
    labelTh: 'สายช้อนแนวรับ (RSI Mean-Revert · SL แคบ)',
    fastEma: 10,
    slowEma: 30,
    rsiBuyMax: 68,
    rsiSellMin: 32,
    stopLossPct: 2.5,
    takeProfitPct: 5.5,
    adxMinTrend: 15,
    mode: 'mean_revert',
  },
};

// Deterministic Mulberry32 PRNG so Monte Carlo & Permutation tests are 100% reproducible
function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

/** Extract individual trade net returns from bars using zero-lookahead signal logic */
export function extractTradeReturns(
  bars: OhlcvBar[],
  params: StrategyParams,
  oneWayCostBps: number
): number[] {
  const clean = bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
  if (clean.length < 25) return [];

  const closes = clean.map((b) => b.c);
  const calcEma = (arr: number[], period: number) => {
    const k = 2 / (Math.max(2, period) + 1);
    const out = [arr[0]];
    for (let i = 1; i < arr.length; i++) out.push(arr[i] * k + out[i - 1] * (1 - k));
    return out;
  };
  const calcRsi = (arr: number[], period = 14) => {
    const out = new Array<number>(arr.length).fill(50);
    let g = 0;
    let l = 0;
    for (let i = 1; i < arr.length; i++) {
      const d = arr[i] - arr[i - 1];
      if (i <= period) {
        if (d >= 0) g += d;
        else l -= d;
        if (i === period) out[i] = 100 - 100 / (1 + (l === 0 ? 100 : g / l));
      } else {
        g = (g * (period - 1) + Math.max(0, d)) / period;
        l = (l * (period - 1) + Math.max(0, -d)) / period;
        out[i] = 100 - 100 / (1 + (l === 0 ? 100 : g / l));
      }
    }
    return out;
  };

  const fast = calcEma(closes, params.fastEma);
  const slow = calcEma(closes, params.slowEma);
  const rsi = calcRsi(closes, 14);
  const adx = calcWilderAdx(clean, 14);
  const roundTripPct = (oneWayCostBps * 2) / 100;

  let posSide: 0 | 1 | -1 = 0;
  let entryPx = 0;
  const rets: number[] = [];
  const warmup = Math.min(Math.floor(clean.length * 0.3), Math.max(12, Math.min(params.slowEma, 26)));

  for (let i = warmup; i < clean.length - 1; i++) {
    const bar = clean[i];
    const nextOpen = clean[i + 1].o;
    if (posSide !== 0) {
      const slPrice =
        posSide === 1
          ? entryPx * (1 - params.stopLossPct / 100)
          : entryPx * (1 + params.stopLossPct / 100);
      const tpPrice =
        posSide === 1
          ? entryPx * (1 + params.takeProfitPct / 100)
          : entryPx * (1 - params.takeProfitPct / 100);
      const barLow = Number.isFinite(bar.l) && bar.l > 0 ? Math.min(bar.l, bar.o, bar.c) : Math.min(bar.o, bar.c);
      const barHigh = Number.isFinite(bar.h) && bar.h > 0 ? Math.max(bar.h, bar.o, bar.c) : Math.max(bar.o, bar.c);

      const stopHit = posSide === 1 ? barLow <= slPrice : barHigh >= slPrice;
      const tpHit = !stopHit && (posSide === 1 ? barHigh >= tpPrice : barLow <= tpPrice);
      const flipExit =
        !stopHit &&
        !tpHit &&
        ((posSide === 1 && fast[i] < slow[i] && params.mode !== 'mean_revert') ||
          (posSide === -1 && fast[i] > slow[i] && params.mode !== 'mean_revert') ||
          (params.mode === 'mean_revert' && Math.abs(rsi[i] - 50) < 5));

      if (stopHit || tpHit || flipExit || i === clean.length - 2) {
        let exitPx = nextOpen;
        if (stopHit) {
          exitPx = posSide === 1 ? Math.min(bar.o, slPrice) : Math.max(bar.o, slPrice);
        } else if (tpHit) {
          exitPx = posSide === 1 ? Math.max(bar.o, tpPrice) : Math.min(bar.o, tpPrice);
        }
        const grossPct = ((exitPx - entryPx) / entryPx) * 100 * posSide;
        rets.push(grossPct - roundTripPct);
        posSide = 0;
        entryPx = 0;
      }
    } else {
      let sig: 0 | 1 | -1 = 0;
      if (params.mode === 'mean_revert') {
        if (rsi[i] <= params.rsiSellMin) sig = 1;
        else if (rsi[i] >= params.rsiBuyMax) sig = -1;
      } else if (params.mode === 'trend') {
        if (fast[i] > slow[i] && adx[i] >= params.adxMinTrend && rsi[i] < params.rsiBuyMax) sig = 1;
        else if (fast[i] < slow[i] && adx[i] >= params.adxMinTrend && rsi[i] > params.rsiSellMin) sig = -1;
      } else {
        if (fast[i] > slow[i] && rsi[i] < params.rsiBuyMax) sig = 1;
        else if (fast[i] < slow[i] && rsi[i] > params.rsiSellMin) sig = -1;
      }
      if (sig !== 0) {
        posSide = sig;
        entryPx = nextOpen;
      }
    }
  }
  return rets;
}

/** #2 Monte Carlo 1,000-Path Stationary Block Bootstrap (Politis-Romano) + Block Sign-Flip Permutation Null Test */
export function runMonteCarloAndPermutation(
  tradeReturnsPct: number[],
  backtestMaxDdPct: number,
  iterations = 1000,
  seed = 202612
): MonteCarloSummary {
  const n = tradeReturnsPct.length;
  if (n < 5) {
    return {
      iterations,
      sampleTrades: n,
      medianReturnPct: 0,
      p05WorstReturnPct: 0,
      p95BestReturnPct: 0,
      backtestMaxDdPct: Number(backtestMaxDdPct.toFixed(2)),
      mc95WorstDdPct: Number(backtestMaxDdPct.toFixed(2)),
      probOfLossPct: 50,
      permutationPValue: 1,
      skillVerdictTh: 'จำนวนไม้เทรดน้อยเกินไป (< 5 ไม้) ยังไม่สามารถสรุปทางสถิติได้',
    };
  }

  const rng = createPrng(seed + n * 17);
  const finalRets: number[] = [];
  const maxDds: number[] = [];
  let lossCount = 0;
  // Stationary Block Bootstrap: geometric block length with mean L = max(2, round(n^(1/3))) preserving serial correlation
  const avgBlockLen = Math.max(2, Math.min(8, Math.round(Math.cbrt(n))));
  const restartProb = 1 / avgBlockLen;

  for (let it = 0; it < iterations; it++) {
    let eq = 100;
    let peak = 100;
    let dd = 0;
    let idx = Math.floor(rng() * n);
    for (let k = 0; k < n; k++) {
      if (k > 0) {
        idx = rng() < restartProb ? Math.floor(rng() * n) : (idx + 1) % n;
      }
      const r = tradeReturnsPct[idx];
      eq = Math.max(0, eq * (1 + r / 100));
      if (eq > peak) peak = eq;
      const curDd = peak > 0 ? ((peak - eq) / peak) * 100 : 100;
      if (curDd > dd) dd = curDd;
    }
    const netPct = eq - 100;
    if (netPct < 0) lossCount++;
    finalRets.push(netPct);
    maxDds.push(dd);
  }

  finalRets.sort((a, b) => a - b);
  maxDds.sort((a, b) => a - b);

  // Block sign-flip permutation null test (300 nulls) preserving streak clustering
  const calcTStat = (arr: number[]) => {
    const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
    const varSum = arr.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, arr.length - 1);
    const sd = Math.sqrt(varSum);
    return sd > 1e-9 ? mean / (sd / Math.sqrt(arr.length)) : 0;
  };
  const realStat = calcTStat(tradeReturnsPct);
  const nullRuns = 300;
  let beatOrEq = 0;
  for (let r = 0; r < nullRuns; r++) {
    const permuted: number[] = [];
    let sign = rng() < 0.5 ? 1 : -1;
    for (let k = 0; k < n; k++) {
      if (k > 0 && rng() < restartProb) {
        sign = rng() < 0.5 ? 1 : -1;
      }
      permuted.push(tradeReturnsPct[k] * sign);
    }
    if (calcTStat(permuted) >= realStat) beatOrEq++;
  }
  const pValue = Number(((beatOrEq + 1) / (nullRuns + 1)).toFixed(3));

  const medianRet = Number(percentile(finalRets, 50).toFixed(2));
  const p05Ret = Number(percentile(finalRets, 5).toFixed(2));
  const p95Ret = Number(percentile(finalRets, 95).toFixed(2));
  const mc95Dd = Number(percentile(maxDds, 95).toFixed(2));
  const probLoss = Number(((lossCount / iterations) * 100).toFixed(1));

  let skillVerdictTh = '';
  if (realStat <= 0 || medianRet < 0) {
    skillVerdictTh = `ผลทดสอบติดลบ (ค่ากลาง ${medianRet}% · โอกาสขาดทุน ${probLoss}%) — ยังไม่มีแต้มต่อเชิงสถิติ ห้ามใช้เงินจริง`;
  } else if (pValue <= 0.05) {
    skillVerdictTh = `มีนัยสำคัญทางสถิติ (p = ${pValue} ≤ 0.05) โอกาสเกิดจากความฟลุ๊คต่ำ แต่ต้องเผื่อใจรับจุดย่อลึกสุดระดับ 95% ที่ -${mc95Dd}%`;
  } else if (pValue <= 0.2) {
    skillVerdictTh = `สัญญาณพอมีแวว (p = ${pValue}) แต่ยังไม่แข็งแรงพอระดับสถาบัน โอกาสขาดทุน ${probLoss}% ต้องคุมขนาดไม้`;
  } else {
    skillVerdictTh = `เสี่ยงเป็นความบังเอิญ/ฟลุ๊คสูง (p = ${pValue} > 0.20) — ผลกำไรอาจมาจากโชคช่วงตลาดเอื้อ ไม่ควรทุ่มเงิน`;
  }

  return {
    iterations,
    sampleTrades: n,
    medianReturnPct: medianRet,
    p05WorstReturnPct: p05Ret,
    p95BestReturnPct: p95Ret,
    backtestMaxDdPct: Number(backtestMaxDdPct.toFixed(2)),
    mc95WorstDdPct: mc95Dd,
    probOfLossPct: probLoss,
    permutationPValue: pValue,
    skillVerdictTh,
  };
}

/** #1 + #2 + #9 Multi-Year, Multi-Regime Stress Test with Realistic Friction */
export function runMultiRegimeStressTest(params: {
  symbol: string;
  bars: DatedBar[];
  strategyId?: string;
  friction?: Partial<FrictionConfig>;
}): ProStressReport {
  const { symbol, bars, strategyId = 'champion' } = params;
  const strategy = PRO_STRATEGIES[strategyId] || PRO_STRATEGIES.champion;
  const friction: FrictionConfig = {
    commissionBps: params.friction?.commissionBps ?? 5,
    slippageBps: params.friction?.slippageBps ?? 5,
    fundingAnnualPct: params.friction?.fundingAnnualPct ?? 0,
    fxTaxDragPct: params.friction?.fxTaxDragPct ?? 0.4,
  };

  const oneWayBps = friction.commissionBps + friction.slippageBps;
  const clean = bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
  const full = runBarBacktest(clean, strategy, oneWayBps);
  const yearsSpan = Math.max(0.25, clean.length / 252);
  const activeTimeFrac = full.trades > 0 ? Math.min(0.85, Math.max(0.1, (full.trades * 6) / Math.max(1, clean.length))) : 0;
  const fundingDrag = full.trades > 0 ? Number((friction.fundingAnnualPct * yearsSpan * activeTimeFrac).toFixed(2)) : 0;
  const taxDrag = full.netReturnPct > 0 ? Number((full.netReturnPct * (friction.fxTaxDragPct / 100)).toFixed(2)) : 0;
  const totalFrictionDrag = Number((full.feeBurnPct + fundingDrag + taxDrag).toFixed(2));
  const netAfterAll = Number((full.netReturnPct - fundingDrag - taxDrag).toFixed(2));

  const buyHoldPct =
    clean.length >= 2
      ? Number((((clean[clean.length - 1].c - clean[0].c) / clean[0].c) * 100).toFixed(2))
      : 0;

  const regimeWindows: Array<{ id: string; labelTh: string; start: string; end: string }> = [
    { id: 'gfc_2008', labelTh: 'วิกฤตแฮมเบอร์เกอร์ 2008 (GFC Crash)', start: '2007-10-01', end: '2009-06-30' },
    { id: 'covid_2020', labelTh: 'ช็อกโควิด 2020 (Flash Crash & V-Recovery)', start: '2020-01-01', end: '2020-12-31' },
    { id: 'bear_2022', labelTh: 'ตลาดหมีเงินเฟ้อ-ขึ้นดอกเบี้ย 2022', start: '2022-01-01', end: '2022-12-31' },
    { id: 'modern_2024_26', labelTh: 'ยุค AI & ผันผวนล่าสุด (2024–2026)', start: '2024-01-01', end: '2026-12-31' },
  ];

  const regimes: RegimeStressWindowResult[] = [];
  for (const w of regimeWindows) {
    const slice = clean.filter((b) => b.date >= w.start && b.date <= w.end);
    if (slice.length < 35) continue;
    const m = runBarBacktest(slice, strategy, oneWayBps);
    const bh = Number((((slice[slice.length - 1].c - slice[0].c) / slice[0].c) * 100).toFixed(2));
    const sliceYears = slice.length / 252;
    const sliceActiveFrac = m.trades > 0 ? Math.min(0.85, Math.max(0.1, (m.trades * 6) / Math.max(1, slice.length))) : 0;
    const sliceFunding = m.trades > 0 ? friction.fundingAnnualPct * sliceYears * sliceActiveFrac : 0;
    const fDrag = Number((m.feeBurnPct + sliceFunding).toFixed(2));
    const adjNet = Number((m.netReturnPct - sliceFunding).toFixed(2));
    const verdictTh =
      adjNet > bh && m.maxDrawdownPct < 22
        ? 'รอดและคุมความเสียหายดีกว่าถือเฉยๆ'
        : adjNet >= 0
        ? 'เอาตัวรอดได้ไม่ขาดทุน'
        : m.maxDrawdownPct > 25
        ? 'เจ็บหนัก (ย่อลึกเกิน 25%)'
        : 'ขาดทุนช่วงวิกฤต แต่ย่อเบากว่าตลาด';

    regimes.push({
      id: w.id,
      labelTh: w.labelTh,
      period: `${slice[0].date} → ${slice[slice.length - 1].date}`,
      barsCount: slice.length,
      netReturnPct: adjNet,
      buyHoldReturnPct: bh,
      maxDrawdownPct: m.maxDrawdownPct,
      winRatePct: m.winRatePct,
      trades: m.trades,
      frictionDragPct: fDrag,
      verdictTh,
    });
  }

  const tradeRets = extractTradeReturns(clean, strategy, oneWayBps);
  const monteCarlo = runMonteCarloAndPermutation(tradeRets, full.maxDrawdownPct, 1000);

  return {
    symbol,
    strategyId: strategy.id,
    strategyLabelTh: strategy.labelTh,
    totalBars: clean.length,
    dateStart: clean[0]?.date || '—',
    dateEnd: clean[clean.length - 1]?.date || '—',
    friction,
    fullPeriod: {
      netReturnPct: netAfterAll,
      grossReturnPct: full.grossReturnPct,
      frictionDragPct: totalFrictionDrag,
      buyHoldReturnPct: buyHoldPct,
      maxDrawdownPct: full.maxDrawdownPct,
      sharpe: full.sharpe,
      trades: full.trades,
      winRatePct: full.winRatePct,
    },
    regimes,
    monteCarlo,
  };
}

/** #8 Portfolio Correlation Matrix & Concentration Trap Radar */
export interface CorrelationReport {
  symbols: string[];
  daysUsed: number;
  matrix: number[][]; // -1..+1
  traps: Array<{
    pair: string;
    corr: number;
    warningTh: string;
  }>;
  hedges: Array<{
    pair: string;
    corr: number;
    noteTh: string;
  }>;
}

export function computeCorrelationMatrix(
  seriesBySymbol: Record<string, DatedBar[]>,
  lookbackDays = 252
): CorrelationReport {
  const symbols = Object.keys(seriesBySymbol).filter((s) => (seriesBySymbol[s]?.length || 0) >= 30);
  if (symbols.length < 2) {
    return { symbols, daysUsed: 0, matrix: [], traps: [], hedges: [] };
  }

  // Build daily log-return maps keyed by date
  const retMaps: Record<string, Map<string, number>> = {};
  for (const sym of symbols) {
    const arr = seriesBySymbol[sym].slice(-(lookbackDays + 5));
    const m = new Map<string, number>();
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].c > 0 && arr[i - 1].c > 0) {
        m.set(arr[i].date, Math.log(arr[i].c / arr[i - 1].c));
      }
    }
    retMaps[sym] = m;
  }

  // Common date intersection
  const baseDates = Array.from(retMaps[symbols[0]].keys());
  const commonDates = baseDates
    .filter((d) => symbols.every((s) => retMaps[s].has(d)))
    .slice(-lookbackDays);

  const pearson = (xs: number[], ys: number[]) => {
    const n = xs.length;
    if (n < 10) return 0;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let dx = 0;
    let dy = 0;
    for (let i = 0; i < n; i++) {
      const a = xs[i] - mx;
      const b = ys[i] - my;
      num += a * b;
      dx += a * a;
      dy += b * b;
    }
    const den = Math.sqrt(dx * dy);
    return den > 1e-12 ? Number((num / den).toFixed(2)) : 0;
  };

  const matrix: number[][] = [];
  const traps: CorrelationReport['traps'] = [];
  const hedges: CorrelationReport['hedges'] = [];

  for (let i = 0; i < symbols.length; i++) {
    const row: number[] = [];
    const xs = commonDates.map((d) => retMaps[symbols[i]].get(d) || 0);
    for (let j = 0; j < symbols.length; j++) {
      if (i === j) {
        row.push(1);
      } else {
        const ys = commonDates.map((d) => retMaps[symbols[j]].get(d) || 0);
        const r = pearson(xs, ys);
        row.push(r);
        if (j > i) {
          if (r >= 0.72) {
            traps.push({
              pair: `${symbols[i]} + ${symbols[j]}`,
              corr: r,
              warningTh: `เคลื่อนไหวไปทางเดียวกันสูง (${r.toFixed(2)}) — ถือคู่กันไม่ช่วยกระจายความเสี่ยง เวลาตลาดตกจะร่วงพร้อมกัน`,
            });
          } else if (r <= 0.1) {
            hedges.push({
              pair: `${symbols[i]} + ${symbols[j]}`,
              corr: r,
              noteTh: `ความสัมพันธ์ต่ำ/สวนทาง (${r.toFixed(2)}) — ช่วยลดแรงเหวี่ยงของพอร์ตได้ดีจริง`,
            });
          }
        }
      }
    }
    matrix.push(row);
  }

  traps.sort((a, b) => b.corr - a.corr);
  hedges.sort((a, b) => a.corr - b.corr);

  return {
    symbols,
    daysUsed: commonDates.length,
    matrix,
    traps,
    hedges,
  };
}

/** #11 Head-to-Head Arena: Monthly DCA vs Lump-Sum vs Active Trend vs Turtle */
export interface ArenaContender {
  id: string;
  labelTh: string;
  finalValueThb: number;
  investedThb: number;
  netReturnPct: number;
  annualizedXirrPct?: number;
  maxDrawdownPct: number;
  curve: number[]; // indexed to 100 start
}

export interface HeadToHeadArenaReport {
  symbol: string;
  years: number;
  dateStart: string;
  dateEnd: string;
  monthlyThb: number;
  contenders: ArenaContender[];
  winnerTh: string;
  honestLessonTh: string;
}

/** Bisection XIRR solver for periodic/irregular cashflows (negative = outflow, positive = terminal value) */
export function computeCashflowXirrPct(cashflows: Array<{ yearsFromStart: number; amount: number }>): number {
  if (cashflows.length < 2) return 0;
  const npv = (rate: number) =>
    cashflows.reduce((s, cf) => s + cf.amount / Math.pow(1 + rate, cf.yearsFromStart), 0);
  let lo = -0.95;
  let hi = 5.0;
  const fLo = npv(lo);
  const fHi = npv(hi);
  if (fLo * fHi > 0) return 0;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-5) {
      lo = mid;
      hi = mid;
      break;
    }
    if (fLo * fMid <= 0) hi = mid;
    else lo = mid;
  }
  return Number((((lo + hi) / 2) * 100).toFixed(2));
}

export function runHeadToHeadArena(params: {
  symbol: string;
  bars: DatedBar[];
  years?: number;
  monthlyThb?: number;
  friction?: Partial<FrictionConfig>;
}): HeadToHeadArenaReport {
  const { symbol, bars, years = 5, monthlyThb = 5000 } = params;
  const friction: FrictionConfig = {
    commissionBps: params.friction?.commissionBps ?? 5,
    slippageBps: params.friction?.slippageBps ?? 5,
    fundingAnnualPct: params.friction?.fundingAnnualPct ?? 0,
    fxTaxDragPct: params.friction?.fxTaxDragPct ?? 0.4,
  };
  const oneWayBps = friction.commissionBps + friction.slippageBps;
  const feeFrac = oneWayBps / 10_000;

  const lookback = Math.min(bars.length, Math.max(60, Math.round(years * 252)));
  const slice = bars.slice(-lookback).filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
  if (slice.length < 40) {
    return {
      symbol,
      years,
      dateStart: '—',
      dateEnd: '—',
      monthlyThb,
      contenders: [],
      winnerTh: 'ข้อมูลย้อนหลังไม่เพียงพอ',
      honestLessonTh: 'ต้องการข้อมูลรายวันอย่างน้อย 40 วัน',
    };
  }

  // Align Lump Sum, DCA, Champion, and Turtle on the exact same post-warmup start bar
  const evalStartIdx = Math.min(Math.floor(slice.length * 0.25), 26);
  const evalEndIdx = slice.length - 1;
  const evalSpan = Math.max(1, evalEndIdx - 1 - evalStartIdx);
  const sampleStep = Math.max(1, Math.floor(evalSpan / 40));

  const depositCount = Math.max(1, Math.floor((evalEndIdx - 1 - evalStartIdx) / 21) + 1);
  const totalCapital = monthlyThb * depositCount;
  const yearsSpan = Math.max(0.25, (evalEndIdx - evalStartIdx) / 252);

  // 1. Lump Sum Buy & Hold (starts at evalStartIdx)
  const startPx = slice[evalStartIdx].c;
  const endPx = slice[evalEndIdx].c;
  let lumpPeak = 100;
  let lumpMaxDd = 0;
  const lumpCurve: number[] = [100];
  for (let i = evalStartIdx; i <= evalEndIdx - 1; i++) {
    const val = (slice[i].c / startPx) * (1 - feeFrac) * 100;
    if (val > lumpPeak) lumpPeak = val;
    const dd = ((lumpPeak - val) / Math.max(1e-9, lumpPeak)) * 100;
    if (dd > lumpMaxDd) lumpMaxDd = dd;
    if ((i - evalStartIdx) % sampleStep === 0 || i === evalEndIdx - 1) lumpCurve.push(Number(val.toFixed(1)));
  }
  const lumpGrossPct = ((endPx - startPx) / startPx) * 100 - oneWayBps / 100;
  const lumpTax = lumpGrossPct > 0 ? lumpGrossPct * (friction.fxTaxDragPct / 100) : 0;
  const lumpRetPct = Number((lumpGrossPct - lumpTax).toFixed(2));
  const lumpFinal = Math.round(totalCapital * (1 + lumpRetPct / 100));
  const lumpXirrPct = computeCashflowXirrPct([
    { yearsFromStart: 0, amount: -totalCapital },
    { yearsFromStart: yearsSpan, amount: lumpFinal },
  ]);

  // 2. Monthly DCA (every 21 trading days starting at evalStartIdx) with real XIRR cashflows
  let dcaUnits = 0;
  let dcaInvested = 0;
  let dcaPeakRet = 100;
  let dcaMaxDd = 0;
  const dcaCurve: number[] = [100];
  const dcaFlows: Array<{ yearsFromStart: number; amount: number }> = [];
  for (let i = evalStartIdx; i <= evalEndIdx - 1; i++) {
    if ((i - evalStartIdx) % 21 === 0) {
      dcaUnits += (monthlyThb * (1 - feeFrac)) / slice[i].c;
      dcaInvested += monthlyThb;
      dcaFlows.push({ yearsFromStart: (i - evalStartIdx) / 252, amount: -monthlyThb });
    }
    const curVal = dcaUnits * slice[i].c;
    const idxVal = dcaInvested > 0 ? (curVal / dcaInvested) * 100 : 100;
    if (idxVal > dcaPeakRet) dcaPeakRet = idxVal;
    const dd = ((dcaPeakRet - idxVal) / Math.max(1e-9, dcaPeakRet)) * 100;
    if (dd > dcaMaxDd) dcaMaxDd = dd;
    if ((i - evalStartIdx) % sampleStep === 0 || i === evalEndIdx - 1) dcaCurve.push(Number(idxVal.toFixed(1)));
  }
  const dcaGrossFinal = dcaUnits * endPx;
  const dcaGrossPct = ((dcaGrossFinal - dcaInvested) / Math.max(1, dcaInvested)) * 100;
  const dcaTax = dcaGrossPct > 0 ? dcaGrossPct * (friction.fxTaxDragPct / 100) : 0;
  const dcaRetPct = Number((dcaGrossPct - dcaTax).toFixed(2));
  const dcaFinal = Math.round(dcaInvested * (1 + dcaRetPct / 100));
  dcaFlows.push({ yearsFromStart: yearsSpan, amount: dcaFinal });
  const dcaXirrPct = computeCashflowXirrPct(dcaFlows);

  // 3. Active Champion Trend Strategy (causal warmup on 0..evalStartIdx-1, trades from evalStartIdx)
  const champRes = runBarBacktest(slice, PRO_STRATEGIES.champion, oneWayBps, evalStartIdx);
  const champFunding =
    champRes.trades > 0
      ? Number((friction.fundingAnnualPct * yearsSpan * Math.min(0.85, Math.max(0.1, (champRes.trades * 6) / Math.max(1, evalSpan)))).toFixed(2))
      : 0;
  const champTax = champRes.netReturnPct > 0 ? Number((champRes.netReturnPct * (friction.fxTaxDragPct / 100)).toFixed(2)) : 0;
  const champAdjNet = Number((champRes.netReturnPct - champFunding - champTax).toFixed(2));
  const champFinal = Math.round(totalCapital * (1 + champAdjNet / 100));
  const champXirrPct = computeCashflowXirrPct([
    { yearsFromStart: 0, amount: -totalCapital },
    { yearsFromStart: yearsSpan, amount: champFinal },
  ]);

  // 4. Turtle 20/55 Trend Strategy (shared evalStartIdx)
  const turtleRes = runBarBacktest(slice, PRO_STRATEGIES.turtle, oneWayBps, evalStartIdx);
  const turtleFunding =
    turtleRes.trades > 0
      ? Number((friction.fundingAnnualPct * yearsSpan * Math.min(0.85, Math.max(0.1, (turtleRes.trades * 6) / Math.max(1, evalSpan)))).toFixed(2))
      : 0;
  const turtleTax = turtleRes.netReturnPct > 0 ? Number((turtleRes.netReturnPct * (friction.fxTaxDragPct / 100)).toFixed(2)) : 0;
  const turtleAdjNet = Number((turtleRes.netReturnPct - turtleFunding - turtleTax).toFixed(2));
  const turtleFinal = Math.round(totalCapital * (1 + turtleAdjNet / 100));
  const turtleXirrPct = computeCashflowXirrPct([
    { yearsFromStart: 0, amount: -totalCapital },
    { yearsFromStart: yearsSpan, amount: turtleFinal },
  ]);

  const contenders: ArenaContender[] = [
    {
      id: 'lump_sum',
      labelTh: 'ลงก้อนเดียวซื้อถือเฉยๆ (Lump Sum)',
      finalValueThb: lumpFinal,
      investedThb: totalCapital,
      netReturnPct: lumpRetPct,
      annualizedXirrPct: lumpXirrPct,
      maxDrawdownPct: Number(lumpMaxDd.toFixed(2)),
      curve: lumpCurve,
    },
    {
      id: 'dca',
      labelTh: `ออมรายเดือนเท่าๆ กัน (DCA ฿${monthlyThb.toLocaleString()}/ด.)`,
      finalValueThb: dcaFinal,
      investedThb: dcaInvested,
      netReturnPct: dcaRetPct,
      annualizedXirrPct: dcaXirrPct,
      maxDrawdownPct: Number(dcaMaxDd.toFixed(2)),
      curve: dcaCurve,
    },
    {
      id: 'champion_bot',
      labelTh: 'บอทตัวควบคุมหลัก (EMA 12/34 · หักค่าฟีจริง)',
      finalValueThb: champFinal,
      investedThb: totalCapital,
      netReturnPct: champAdjNet,
      annualizedXirrPct: champXirrPct,
      maxDrawdownPct: champRes.maxDrawdownPct,
      curve: champRes.equityCurve,
    },
    {
      id: 'turtle_bot',
      labelTh: 'กฎ Turtle Trend (EMA 20/55 · ตามเทรนด์ใหญ่)',
      finalValueThb: turtleFinal,
      investedThb: totalCapital,
      netReturnPct: turtleAdjNet,
      annualizedXirrPct: turtleXirrPct,
      maxDrawdownPct: turtleRes.maxDrawdownPct,
      curve: turtleRes.equityCurve,
    },
  ];

  const byRet = [...contenders].sort((a, b) => b.netReturnPct - a.netReturnPct);
  const safest = [...contenders].sort((a, b) => a.maxDrawdownPct - b.maxDrawdownPct)[0];

  return {
    symbol,
    years: Number(yearsSpan.toFixed(1)),
    dateStart: slice[evalStartIdx].date,
    dateEnd: slice[evalEndIdx].date,
    monthlyThb,
    contenders,
    winnerTh: `${byRet[0].labelTh} นำสูงสุดที่ ${byRet[0].netReturnPct >= 0 ? '+' : ''}${byRet[0].netReturnPct}% (XIRR ${byRet[0].annualizedXirrPct ?? 0}%/ปี)`,
    honestLessonTh: `แม้ "${byRet[0].labelTh}" จะทำกำไรสูงสุด (${byRet[0].netReturnPct >= 0 ? '+' : ''}${byRet[0].netReturnPct}% · XIRR ${byRet[0].annualizedXirrPct ?? 0}%/ปี) แต่ระหว่างทางเคยย่อลึกถึง -${byRet[0].maxDrawdownPct}% ขณะที่ตัวที่เหวี่ยงเบาสุดคือ "${safest.labelTh}" (ย่อลึกสุด -${safest.maxDrawdownPct}%) — เปรียบเทียบตั้งแต่ ${slice[evalStartIdx].date} ถึง ${slice[evalEndIdx].date}`,
  };
}

/** #4 Six Legendary Guru & Pro-Trader Frameworks (Pros + Cons + Live Auto-Check) */
export interface GuruLensCard {
  id: string;
  guruName: string;
  frameworkTh: string;
  liveVerdictTh: string;
  signalTone: 'bull' | 'neutral' | 'bear';
  prosTh: string;
  consTh: string;
  metricsLineTh: string;
}

export interface MinerviniScreenRow {
  symbol: string;
  name: string;
  score: number; // out of 6 verifiable criteria
  stageLabelTh: string;
  isStage2: boolean;
  failedRulesTh: string[];
}

export function evaluateSixGuruLenses(params: {
  bootstrap: HomeBootstrapData | null;
  institutional: InstitutionalQuantData | null;
  stocks: StockDetailRaw[];
}): { lenses: GuruLensCard[]; minerviniBoard: MinerviniScreenRow[] } {
  const { bootstrap, institutional, stocks } = params;
  const vix = bootstrap?.macro_state?.vix ?? 20;
  const fng = bootstrap?.fear_greed?.value ?? 50;
  const regimeCode = bootstrap?.regime?.code || 'TRANSITIONAL';
  const pboPct = institutional?.cpcv_pbo?.pbo_pct ?? bootstrap?.cpcv_pbo?.pbo_pct ?? 50;

  // 1. Mark Minervini SEPA automated screen across all real stocks
  const minerviniBoard: MinerviniScreenRow[] = stocks.map((s) => {
    const failed: string[] = [];
    let score = 0;
    const dist200 = Number(s.dist_sma200_pct ?? -99);
    const pos52 = Number(s.pos_52w_pct ?? 0);
    const revG = Number(s.rev_growth_yoy_pct ?? 0);
    const margin = Number(s.profit_margin_pct ?? 0);
    const r6m = Number(s.ret_6m_pct ?? -99);
    const px = Number(s.live_price ?? 0);
    const lo52 = Number(s.low_52w ?? 0);

    if (dist200 > 0) score++;
    else failed.push('ราคาต่ำกว่าเส้น 200 วัน (Stage 4)');

    if (pos52 >= 75) score++;
    else failed.push(`อยู่ห่างจุดสูงสุด 52W (ตำแหน่ง ${pos52}%)`);

    if (lo52 > 0 && px >= lo52 * 1.25) score++;
    else failed.push('ยังไม่ฟื้นเกิน +25% จากจุดต่ำสุดรอบปี');

    if (r6m > 0) score++;
    else failed.push('โมเมนตัม 6 เดือนยังติดลบ');

    if (revG >= 10) score++;
    else failed.push(`รายได้โตต่ำกว่า 10% (${revG}%)`);

    if (margin >= 10) score++;
    else failed.push(`อัตรากำไรสุทธิบาง (${margin}%)`);

    const isStage2 = score >= 5 && dist200 > 0;
    const stageLabelTh = isStage2
      ? 'ผ่าน Stage 2 ขาขึ้นแข็งแรง'
      : dist200 < -8
      ? 'Stage 4 ขาลง (ห้ามรับมีด)'
      : 'Stage 1/3 แกว่งสร้างฐาน';

    return {
      symbol: s.symbol,
      name: s.name,
      score,
      stageLabelTh,
      isStage2,
      failedRulesTh: failed,
    };
  });
  minerviniBoard.sort((a, b) => b.score - a.score);

  const stage2Count = minerviniBoard.filter((m) => m.isStage2).length;
  const stage4Count = minerviniBoard.filter((m) => m.stageLabelTh.includes('Stage 4')).length;

  // 2. Buffett / Munger screen count
  const buffettPicks = stocks.filter(
    (s) =>
      Number(s.profit_margin_pct ?? 0) >= 18 &&
      Number(s.debt_to_equity ?? 999) <= 1.2 &&
      Number(s.pe_ratio ?? 999) <= 32
  );

  // 3. Peter Lynch PEG screen count
  const lynchPicks = stocks.filter(
    (s) => Number(s.peg_ratio ?? 99) > 0 && Number(s.peg_ratio ?? 99) <= 1.5
  );

  const dalioSeason =
    regimeCode === 'TREND_BEAR' || vix >= 22
      ? 'ฤดูเศรษฐกิจชะลอตัว + ผันผวนสูง → เน้นถือพันธบัตรรัฐบาล + ทองคำ ลดน้ำหนักหุ้นซิ่ง'
      : regimeCode === 'TREND_BULL'
      ? 'ฤดูเศรษฐกิจขยายตัว → หุ้นและสินทรัพย์เสี่ยงได้เปรียบ แต่ยังคงทอง+พันธบัตรกันกระแทก'
      : 'ฤดูเปลี่ยนผ่านไม่ชัดเจน → กระจายความเสี่ยงเท่ากันทุกสินทรัพย์ (Risk Parity)';

  const marksPendulum =
    fng <= 20
      ? `ลูกตุ้มแกว่งไปฝั่ง "กลัวสุดขีด" (${fng}/100) — คนเทขายหนีตาย แต่นักลงทุนชั้นที่ 2 เริ่มจับตาของถูกแบบแบ่งไม้`
      : fng >= 75
      ? `ลูกตุ้มแกว่งไปฝั่ง "โลภสุดขีด" (${fng}/100) — ข่าวดีถูกสะท้อนในราคาหมดแล้ว ความเสี่ยงติดดอยสูง`
      : `ลูกตุ้มอยู่โซนกลาง (${fng}/100) — ไม่ถูกจัดและไม่แพงจัด คัดรายตัวตามความคุ้มค่า`;

  const lenses: GuruLensCard[] = [
    {
      id: 'dalio',
      guruName: 'Ray Dalio',
      frameworkTh: 'All-Weather · 4 ฤดูเศรษฐกิจ (Risk Parity)',
      liveVerdictTh: dalioSeason,
      signalTone: vix >= 22 ? 'bear' : regimeCode === 'TREND_BULL' ? 'bull' : 'neutral',
      prosTh: 'รอดได้ทุกสภาพเศรษฐกิจ ไม่ต้องเดาตลาดถูกตลอดเวลา จุดย่อลึกต่ำกว่าถือหุ้นล้วนมาก',
      consTh: 'ช่วงตลาดหุ้นกระทิงแรงจะโตช้ากว่าคนถือหุ้นเทค 100% และถ้าเงินเฟ้อพุ่งพร้อมดอกเบี้ยขึ้น (แบบปี 2022) พันธบัตรจะโดนกดดันพร้อมหุ้น',
      metricsLineTh: `VIX ${vix.toFixed(1)} · สภาวะตลาด ${bootstrap?.regime?.label_th || '—'}`,
    },
    {
      id: 'marks',
      guruName: 'Howard Marks',
      frameworkTh: 'Market Cycle Pendulum & Second-Level Thinking',
      liveVerdictTh: marksPendulum,
      signalTone: fng <= 20 ? 'bull' : fng >= 75 ? 'bear' : 'neutral',
      prosTh: 'ช่วยห้ามใจไม่ให้ไล่ซื้อยอดดอยตอนคนโลภ และกล้าวางแผนรับของถูกตอนตลาดตื่นตระหนก',
      consTh: 'การซื้อสวนตอนคนกลัวอาจ "เข้าเร็วเกินไป" และต้องทนเห็นพอร์ตติดลบเพิ่มอีก 15–25% ก่อนตลาดกลับตัวจริง',
      metricsLineTh: `Fear & Greed ${fng}/100 · โอกาสสูตรอดีตหลอก (PBO) ${pboPct.toFixed(1)}%`,
    },
    {
      id: 'minervini',
      guruName: 'Mark Minervini',
      frameworkTh: 'SEPA 8 ข้อ & Stage 2 Uptrend (ไม่รับมีดขาลง)',
      liveVerdictTh:
        stage2Count > 0
          ? `คัดจาก ${stocks.length} หุ้น: ผ่านเกณฑ์ Stage 2 ขาขึ้นจริง ${stage2Count} ตัว (เตือน: ${stage4Count} ตัวอยู่ Stage 4 ขาลง ห้ามรีบช้อน)`
          : `ตลาดตอนนี้ไม่มีหุ้นผ่านเกณฑ์ Stage 2 ครบทุกข้อ (${stage4Count}/${stocks.length} ตัวหลุดต่ำกว่าเส้น 200 วัน) — ตามกฎ Minervini ควรถือเงินสดรอ!`,
      signalTone: stage2Count >= 3 ? 'bull' : 'bear',
      prosTh: 'ตัดขาดทุนไว (5–8%) และไม่เคยติดดอยหุ้นขาลงเรื้อรัง เพราะบังคับซื้อเฉพาะหุ้นที่เป็นขาขึ้นเหนือเส้น 200 วัน',
      consTh: 'ในตลาดไซด์เวย์จะโดน Stop-Loss ซ้ำบ่อย (Death by a thousand cuts) และจะไม่เคยซื้อได้ตรงจุดต่ำสุดของรอบ',
      metricsLineTh: `Stage 2 ผ่าน: ${stage2Count} ตัว · Stage 4 ขาลง: ${stage4Count} ตัว`,
    },
    {
      id: 'buffett',
      guruName: 'Warren Buffett & Charlie Munger',
      frameworkTh: 'ป้อมปราการธุรกิจ (Moat) + Margin of Safety + คิดกลับหัว',
      liveVerdictTh: `พบ ${buffettPicks.length} บริษัทที่กำไรสุทธิหนา (≥18%), หนี้ต่ำ และ P/E ไม่เกิน 32x (${buffettPicks.slice(0, 4).map((b) => b.symbol).join(', ') || 'ยังต้องรอราคาต่อรอง'})`,
      signalTone: buffettPicks.length >= 3 ? 'bull' : 'neutral',
      prosTh: 'เน้นธุรกิจที่มีเงินสดจริง หนี้ต่ำ แข่งขันยาก ช่วยลดความเสี่ยงบริษัทเจ๊งถาวรในระยะยาว',
      consTh: 'ต้องถือยาว 3–5 ปีขึ้นไป และอาจตกรถหุ้นเติบโตเร็วที่ P/E สูง หรือติดกับดัก "หุ้นถูกแต่ธุรกิจกำลังตกยุค (Value Trap)"',
      metricsLineTh: `ผ่านตะแกรงคุณภาพ+ราคา: ${buffettPicks.length}/${stocks.length} บริษัท`,
    },
    {
      id: 'turtle',
      guruName: 'Turtle Traders (Richard Dennis)',
      frameworkTh: 'Breakout 20/55 วัน + จัดขนาดไม้ตามความผันผวน ATR (N)',
      liveVerdictTh:
        regimeCode === 'TREND_BEAR' || regimeCode === 'TREND_BULL'
          ? 'ตลาดมีเทรนด์ชัด — กฎ Breakout + คุมขนาดไม้ด้วย ATR ทำงานได้เปรียบกว่าการเดาจุดกลับตัว'
          : 'ตลาดแกว่งออกข้าง — กฎ Breakout มักโดนหลอก (Whipsaw) ควรลดขนาดความเสี่ยงต่อไม้เหลือ 0.5%',
      signalTone: regimeCode === 'TREND_BULL' ? 'bull' : regimeCode === 'TREND_BEAR' ? 'bear' : 'neutral',
      prosTh: 'เป็นระบบ 100% ไร้อารมณ์ และปรับขนาดไม้ตามความผันผวนจริง (ของแกว่งแรงซื้อน้อย ของนิ่งซื้อได้มาก)',
      consTh: 'อัตราชนะ (Win Rate) ต่ำเพียง 30–40% ต้องทนขาดทุนติดกันหลายไม้ได้ เพื่อรอจับเทรนด์ใหญ่เพียงไม่กี่รอบต่อปี',
      metricsLineTh: `ADX ${bootstrap?.regime?.adx?.toFixed(1) ?? '—'} · Hurst ${bootstrap?.regime?.hurst?.toFixed(2) ?? '—'}`,
    },
    {
      id: 'lynch',
      guruName: 'Peter Lynch',
      frameworkTh: 'GARP · หุ้นโตคุ้มราคา (PEG Ratio ≤ 1.5)',
      liveVerdictTh:
        lynchPicks.length > 0
          ? `พบ ${lynchPicks.length} หุ้นที่อัตราเติบโตเทียบราคาคุ้มค่า (PEG ≤ 1.5): ${lynchPicks.slice(0, 5).map((l) => `${l.symbol} (${l.peg_ratio}x)`).join(', ')}`
          : 'ยังไม่พบหุ้นที่ PEG ต่ำกว่า 1.5 จากชุดข้อมูลปัจจุบัน ควรรอจังหวะงบออกหรือราคาย่อ',
      signalTone: lynchPicks.length >= 2 ? 'bull' : 'neutral',
      prosTh: 'หาหุ้นเติบโตที่ราคายังไม่แพงเกินไปได้ดี (ไม่ต้องจ่าย P/E บ้าคลั่ง และไม่ติดหุ้นโตช้า)',
      consTh: 'ถ้าการเติบโตปีหน้าชะลอลงกะทันหัน ค่า PEG ที่เคยดูถูกจะพุ่งแพงทันทีและราคาหุ้นอาจร่วงแรง',
      metricsLineTh: `ผ่านเกณฑ์ PEG ≤ 1.5: ${lynchPicks.length}/${stocks.length} หุ้น`,
    },
  ];

  return { lenses, minerviniBoard };
}

/** Turtle Volatility-Based Position Sizing (ATR / N formula) */
export function computeTurtleAtrPosition(params: {
  accountCapital: number;
  riskPerTradePct: number;
  entryPrice: number;
  atrValue: number;
  stopAtrMultiple?: number;
}): {
  riskBudget: number;
  stopDistance: number;
  stopLossPrice: number;
  units: number;
  positionValue: number;
  portfolioWeightPct: number;
} {
  const { accountCapital, riskPerTradePct, entryPrice, atrValue, stopAtrMultiple = 2 } = params;
  if (accountCapital <= 0 || entryPrice <= 0 || atrValue <= 0 || riskPerTradePct <= 0) {
    return { riskBudget: 0, stopDistance: 0, stopLossPrice: 0, units: 0, positionValue: 0, portfolioWeightPct: 0 };
  }
  const riskBudget = (accountCapital * riskPerTradePct) / 100;
  const stopDistance = atrValue * stopAtrMultiple;
  const rawUnits = riskBudget / stopDistance;
  const maxAllowedUnits = (accountCapital * 0.25) / entryPrice; // Cap at 25% concentration safety
  const units = Number(Math.min(rawUnits, maxAllowedUnits).toFixed(4));
  const positionValue = Number((units * entryPrice).toFixed(2));
  return {
    riskBudget: Number(riskBudget.toFixed(2)),
    stopDistance: Number(stopDistance.toFixed(2)),
    stopLossPrice: Number(Math.max(0, entryPrice - stopDistance).toFixed(2)),
    units,
    positionValue,
    portfolioWeightPct: Number(((positionValue / accountCapital) * 100).toFixed(1)),
  };
}

/** #5 & #12 Kahneman Pre-Mortem Decision Journal & Personal Bias Analyzer */
export interface DecisionJournalEntry {
  id: string;
  ts: string;
  symbol: string;
  action: 'BUY' | 'SELL' | 'WATCH';
  thesisTh: string;
  preMortemTh: string; // "ถ้าพังใน 3 เดือนจะพังเพราะอะไร?"
  killCriteriaTh: string; // "เงื่อนไขที่ต้องคัตทันทีห้ามต่อรอง"
  confidence: number; // 1..10
  emotionalState: 'CALM' | 'FOMO' | 'FEAR' | 'REVENGE';
  status: 'OPEN' | 'FOLLOWED_PLAN' | 'BROKE_PLAN' | 'LUCKY_WIN';
  outcomePnlPct?: number;
  reviewNoteTh?: string;
}

export interface PersonalBiasReport {
  totalDecisions: number;
  totalPaperOrders: number;
  disciplineScorePct: number;
  fomoRatePct: number;
  overtradingWarning: boolean;
  findingsTh: string[];
  actionableRuleTh: string;
}

export function analyzePersonalTradingBiases(params: {
  decisions: DecisionJournalEntry[];
  paperAuditTrail: Array<{ eventType: string; riskPassed: boolean; summary: string; ts: string }>;
}): PersonalBiasReport {
  const { decisions, paperAuditTrail } = params;
  const totalDecisions = decisions.length;
  const paperOrders = paperAuditTrail.filter(
    (e) => e.eventType === 'ORDER_FILLED' || e.eventType === 'ORDER_BLOCKED'
  );
  const blockedOrders = paperOrders.filter((e) => !e.riskPassed).length;

  const fomoEntries = decisions.filter(
    (d) => d.emotionalState === 'FOMO' || d.emotionalState === 'REVENGE'
  ).length;
  const fomoRatePct = totalDecisions ? Number(((fomoEntries / totalDecisions) * 100).toFixed(1)) : 0;

  const closed = decisions.filter((d) => d.status !== 'OPEN');
  const followed = closed.filter((d) => d.status === 'FOLLOWED_PLAN').length;
  const broke = closed.filter((d) => d.status === 'BROKE_PLAN').length;
  const lucky = closed.filter((d) => d.status === 'LUCKY_WIN').length;

  const baseDiscipline = closed.length
    ? (followed / closed.length) * 100
    : totalDecisions > 0
    ? 80 - fomoRatePct * 0.5
    : 75;
  const penaltyBlocked = Math.min(25, blockedOrders * 5);
  const disciplineScorePct = Math.round(Math.max(10, Math.min(100, baseDiscipline - penaltyBlocked)));

  const overtradingWarning = paperOrders.length >= 15;
  const findingsTh: string[] = [];

  if (fomoRatePct >= 30) {
    findingsTh.push(
      `เตือนอารมณ์นำเหตุผล: ${fomoRatePct}% ของแผนถูกบันทึกตอนรู้สึก FOMO หรืออยากเอาคืน (Revenge) — สถิติชี้ว่ากลุ่มนี้มีโอกาสขาดทุนสูงกว่าปกติ`
    );
  }
  if (blockedOrders > 0) {
    findingsTh.push(
      `เคยพยายามส่งคำสั่งเกินเพดานความเสี่ยง ${blockedOrders} ครั้ง (แต่ Pre-Trade Risk Gate ช่วยเบรกไว้ทัน)`
    );
  }
  if (broke > 0) {
    findingsTh.push(`ทำผิดแผน/เลื่อนจุดคัตของตัวเอง ${broke} ครั้งจาก ${closed.length} แผนที่ปิดแล้ว`);
  }
  if (lucky > 0) {
    findingsTh.push(
      `มี ${lucky} ครั้งที่กำไรเพราะโชคช่วย (Lucky Win) แม้ไม่ได้ทำตามแผน — ระวังหลงเชื่อว่าวิธีนั้นเวิร์ก (Annie Duke "Resulting" Trap)`
    );
  }
  if (overtradingWarning) {
    findingsTh.push(`ส่งคำสั่งถี่ (${paperOrders.length} รายการ) — ระวังค่าธรรมเนียมและสลิปเพจกัดกินพอร์ตโดยไม่รู้ตัว`);
  }
  if (!findingsTh.length) {
    findingsTh.push(
      totalDecisions === 0
        ? 'ยังไม่มีบันทึกแผน Pre-Mortem — ลองจดแผนพร้อมจุดยอมแพ้ก่อนเปิดไม้ถัดไป เพื่อให้ระบบช่วยจับอคติการเทรดของคุณได้แม่นยำขึ้น'
        : 'วินัยอยู่ในเกณฑ์ดี ไม่พบสัญญาณ FOMO หรือการฝืนเพดานเสี่ยงที่อันตราย'
    );
  }

  const actionableRuleTh =
    fomoRatePct >= 30
      ? 'กฎประจำสัปดาห์: ห้ามกดซื้อทันทีเมื่อรู้สึกกลัวตกรถ ให้รออย่างน้อย 15 นาทีและเขียนจุดยอมแพ้ก่อนทุกครั้ง'
      : broke > 0
      ? 'กฎประจำสัปดาห์: ล็อก Stop-Loss ตั้งแต่วินาทีที่เปิดไม้ ห้ามเลื่อนหนีเมื่อราคาเข้าใกล้'
      : 'กฎประจำสัปดาห์: รักษาวินัยจด Pre-Mortem ก่อนเข้าทุกไม้ และทบทวนแยก "แผนดี" ออกจาก "โชคดี" ทุกปลายสัปดาห์';

  return {
    totalDecisions,
    totalPaperOrders: paperOrders.length,
    disciplineScorePct,
    fomoRatePct,
    overtradingWarning,
    findingsTh,
    actionableRuleTh,
  };
}
