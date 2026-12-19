/**
 * ALINA Clean 2.0 — Closed-Loop Walk-Forward Self-Learning Experiment Engine,
 * Honest Failure-First Sorting, and Plain-Thai Narrative Attribution.
 * Pure TypeScript module shared across Express server, browser UI, and node:test suites.
 */

export interface OhlcvBar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
}

export interface StrategyParams {
  id: string;
  labelTh: string;
  fastEma: number;
  slowEma: number;
  rsiBuyMax: number;
  rsiSellMin: number;
  stopLossPct: number;
  takeProfitPct: number;
  adxMinTrend: number;
  mode: 'trend' | 'mean_revert' | 'balanced';
}

export interface BacktestMetrics {
  netReturnPct: number;
  grossReturnPct: number;
  feeBurnPct: number;
  stress2xReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  trades: number;
  worstTradePct: number;
  sharpe: number;
  equityCurve: number[];
  underwaterCurve: number[];
  regimeBreakdown: {
    trending: { trades: number; netPct: number };
    sideways: { trades: number; netPct: number };
    highVol: { trades: number; netPct: number };
  };
}

export type ChallengerOutcome =
  | 'PROMOTED'
  | 'FAILED_OVERFIT'
  | 'FAILED_DRAWDOWN'
  | 'FAILED_FEE_BURN'
  | 'INSUFFICIENT_SAMPLE'
  | 'NO_IMPROVEMENT';

export interface ChallengerEvaluation {
  fingerprint: string;
  params: StrategyParams;
  isMetrics: BacktestMetrics;
  oosMetrics: BacktestMetrics;
  efficiencyRatio: number;
  jitterScore: number;
  outcome: ChallengerOutcome;
  verdictTh: string;
  reasonTh: string;
}

export interface ExperimentCycleRecord {
  cycleId: number;
  ts: string;
  symbol: string;
  barsCount: number;
  regimeLabelTh: string;
  championBefore: StrategyParams;
  championAfter: StrategyParams;
  championOos: BacktestMetrics;
  promoted: boolean;
  challengers: ChallengerEvaluation[];
  lessonTh: string;
  nextActionTh: string;
}

export interface ExperimentMemoryState {
  version: string;
  updatedUtc: string;
  autoLearnEnabled: boolean;
  totalCycles: number;
  promotedCount: number;
  failedTweaksCount: number;
  champion: StrategyParams;
  graveyardFingerprints: string[];
  failedTweaksLog: Array<{
    cycleId: number;
    ts: string;
    symbol: string;
    fingerprint: string;
    labelTh: string;
    outcome: ChallengerOutcome;
    isReturnPct: number;
    oosReturnPct: number;
    maxDrawdownPct: number;
    reasonTh: string;
  }>;
  cycles: ExperimentCycleRecord[];
}

export const DEFAULT_CHAMPION_PARAMS: StrategyParams = {
  id: 'champ_v1',
  labelTh: 'ตัวควบคุมหลัก (EMA 12/34 · SL 2.2% · TP 4.4%)',
  fastEma: 12,
  slowEma: 34,
  rsiBuyMax: 66,
  rsiSellMin: 34,
  stopLossPct: 2.2,
  takeProfitPct: 4.4,
  adxMinTrend: 18,
  mode: 'balanced',
};

export function createInitialExperimentMemory(): ExperimentMemoryState {
  return {
    version: 'clean-2.0',
    updatedUtc: new Date().toISOString(),
    autoLearnEnabled: true,
    totalCycles: 0,
    promotedCount: 0,
    failedTweaksCount: 0,
    champion: { ...DEFAULT_CHAMPION_PARAMS },
    graveyardFingerprints: [],
    failedTweaksLog: [],
    cycles: [],
  };
}

export function paramFingerprint(p: StrategyParams): string {
  return `${p.mode}_f${p.fastEma}_s${p.slowEma}_sl${p.stopLossPct}_tp${p.takeProfitPct}_r${p.rsiBuyMax}`;
}

function calcEma(values: number[], period: number): number[] {
  const k = 2 / (Math.max(2, period) + 1);
  const out = new Array<number>(values.length).fill(values[0] || 0);
  for (let i = 1; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

function calcRsi(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(50);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (i <= period) {
      if (diff >= 0) gains += diff;
      else losses -= diff;
      if (i === period) {
        const rs = losses === 0 ? 100 : gains / losses;
        out[i] = 100 - 100 / (1 + rs);
      }
    } else {
      gains = (gains * (period - 1) + Math.max(0, diff)) / period;
      losses = (losses * (period - 1) + Math.max(0, -diff)) / period;
      const rs = losses === 0 ? 100 : gains / losses;
      out[i] = 100 - 100 / (1 + rs);
    }
  }
  return out;
}

function calcRealizedVol(closes: number[], idx: number, window = 14): number {
  if (idx < window) return 0.01;
  let sumSq = 0;
  for (let i = idx - window + 1; i <= idx; i++) {
    const r = (closes[i] - closes[i - 1]) / Math.max(1e-9, closes[i - 1]);
    sumSq += r * r;
  }
  return Math.sqrt(sumSq / window);
}

export function calcWilderAdx(bars: OhlcvBar[], period = 14): number[] {
  const n = bars.length;
  const out = new Array<number>(n).fill(20);
  if (n < period + 2) return out;
  const dxArr = new Array<number>(n).fill(20);
  let smTr = 0;
  let smPlusDm = 0;
  let smMinusDm = 0;

  for (let i = 1; i < n; i++) {
    const prev = bars[i - 1];
    const cur = bars[i];
    const tr = Math.max(cur.h - cur.l, Math.abs(cur.h - prev.c), Math.abs(cur.l - prev.c));
    const upMove = cur.h - prev.h;
    const downMove = prev.l - cur.l;
    const plusDm = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDm = downMove > upMove && downMove > 0 ? downMove : 0;

    if (i <= period) {
      smTr += tr;
      smPlusDm += plusDm;
      smMinusDm += minusDm;
      if (i === period && smTr > 0) {
        const pDi = (smPlusDm / smTr) * 100;
        const mDi = (smMinusDm / smTr) * 100;
        const denom = pDi + mDi;
        dxArr[i] = denom > 0 ? (Math.abs(pDi - mDi) / denom) * 100 : 0;
        out[i] = dxArr[i];
      }
    } else {
      smTr = smTr - smTr / period + tr;
      smPlusDm = smPlusDm - smPlusDm / period + plusDm;
      smMinusDm = smMinusDm - smMinusDm / period + minusDm;
      if (smTr > 0) {
        const pDi = (smPlusDm / smTr) * 100;
        const mDi = (smMinusDm / smTr) * 100;
        const denom = pDi + mDi;
        dxArr[i] = denom > 0 ? (Math.abs(pDi - mDi) / denom) * 100 : 0;
      }
      out[i] = (out[i - 1] * (period - 1) + dxArr[i]) / period;
    }
  }
  return out;
}

/**
 * Strictly Zero-Lookahead Bar Backtester.
 * Signal is decided on bar i close, executed on bar i+1 open with slippage + fees.
 * Optional `evalStartIdx` enables causal indicator warmup on preceding bars while
 * strictly recording trades, equity, and drawdown only on bars >= evalStartIdx.
 */
export function runBarBacktest(
  bars: OhlcvBar[],
  params: StrategyParams,
  oneWayCostBps = 9, // 5 bps slippage + 4 bps commission
  evalStartIdx?: number
): BacktestMetrics {
  const clean = bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
  if (clean.length < 20) {
    return {
      netReturnPct: 0,
      grossReturnPct: 0,
      feeBurnPct: 0,
      stress2xReturnPct: 0,
      maxDrawdownPct: 0,
      winRatePct: 0,
      trades: 0,
      worstTradePct: 0,
      sharpe: 0,
      equityCurve: [100],
      underwaterCurve: [0],
      regimeBreakdown: {
        trending: { trades: 0, netPct: 0 },
        sideways: { trades: 0, netPct: 0 },
        highVol: { trades: 0, netPct: 0 },
      },
    };
  }

  const closes = clean.map((b) => b.c);
  const fast = calcEma(closes, params.fastEma);
  const slow = calcEma(closes, params.slowEma);
  const rsi = calcRsi(closes, 14);
  const adx = calcWilderAdx(clean, 14);
  const costFrac = oneWayCostBps / 10_000;

  let equity = 100;
  let grossEquity = 100;
  let stressEquity = 100;
  let peak = 100;
  let maxDd = 0;
  let posSide: 0 | 1 | -1 = 0;
  let entryPx = 0;
  let entryRegime: 'trending' | 'sideways' | 'highVol' = 'sideways';

  const tradeReturns: number[] = [];
  const barEquityReturns: number[] = [];
  let prevMtmEq = 100;
  const equityCurve: number[] = [100];
  const underwaterCurve: number[] = [0];
  const regimeStats = {
    trending: { trades: 0, netPct: 0 },
    sideways: { trades: 0, netPct: 0 },
    highVol: { trades: 0, netPct: 0 },
  };

  const defaultWarmup = Math.min(Math.floor(clean.length * 0.3), Math.max(12, Math.min(params.slowEma, 26)));
  const startIdx =
    typeof evalStartIdx === 'number' && Number.isFinite(evalStartIdx)
      ? Math.max(10, Math.min(clean.length - 3, Math.floor(evalStartIdx)))
      : defaultWarmup;
  const evalSpan = Math.max(1, clean.length - 1 - startIdx);
  for (let i = startIdx; i < clean.length - 1; i++) {
    const bar = clean[i];
    const c = closes[i];
    const nextOpen = clean[i + 1].o;
    const spreadPct = (Math.abs(fast[i] - slow[i]) / Math.max(1e-9, slow[i])) * 100;
    const vol = calcRealizedVol(closes, i, 14);
    const barRegime: 'trending' | 'sideways' | 'highVol' =
      vol > 0.022 ? 'highVol' : spreadPct >= 0.35 ? 'trending' : 'sideways';

    // Check open position exit on bar i (intrabar SL/TP with conservative gap fill, SL checked before TP)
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
          // If bar opened past stop (gap), fill at worse open; otherwise fill at stop price
          exitPx = posSide === 1 ? Math.min(bar.o, slPrice) : Math.max(bar.o, slPrice);
        } else if (tpHit) {
          exitPx = posSide === 1 ? Math.max(bar.o, tpPrice) : Math.min(bar.o, tpPrice);
        }
        const grossPct = ((exitPx - entryPx) / entryPx) * 100 * posSide;
        const roundTripCostPct = costFrac * 2 * 100;
        const netPct = grossPct - roundTripCostPct;
        const stressPct = grossPct - roundTripCostPct * 2;

        equity = Math.max(0, equity * (1 + netPct / 100));
        grossEquity = Math.max(0, grossEquity * (1 + grossPct / 100));
        stressEquity = Math.max(0, stressEquity * (1 + stressPct / 100));
        tradeReturns.push(netPct);
        regimeStats[entryRegime].trades += 1;
        regimeStats[entryRegime].netPct = Number((regimeStats[entryRegime].netPct + netPct).toFixed(2));
        posSide = 0;
        entryPx = 0;
      }
    } else if (equity > 0) {
      // Flat: evaluate new entry at bar i close -> execute at bar i+1 open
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
        entryRegime = barRegime;
      }
    }

    // Track mark-to-market equity & underwater drawdown with liquidation floor (>= 0)
    let mtmEq = equity;
    if (posSide !== 0 && entryPx > 0) {
      const openRet = ((c - entryPx) / entryPx) * posSide;
      mtmEq = Math.max(0, equity * (1 + openRet));
    }
    if (prevMtmEq > 0) {
      barEquityReturns.push((mtmEq - prevMtmEq) / prevMtmEq);
    }
    prevMtmEq = mtmEq;

    if (mtmEq > peak) peak = mtmEq;
    const ddPct = peak > 0 ? ((mtmEq - peak) / peak) * 100 : 0; // <= 0
    if (Math.abs(ddPct) > maxDd) maxDd = Math.abs(ddPct);
    if ((i - startIdx) % Math.max(1, Math.floor(evalSpan / 40)) === 0 || i === clean.length - 2) {
      equityCurve.push(Number(mtmEq.toFixed(2)));
      underwaterCurve.push(Number(ddPct.toFixed(2)));
    }
  }

  const trades = tradeReturns.length;
  const wins = tradeReturns.filter((r) => r > 0).length;
  const worstTradePct = trades ? Math.min(...tradeReturns) : 0;
  // Time-based Sharpe ratio from bar-by-bar MTM equity returns (inferred periodicity from bar timestamps)
  let barsPerYear = 252;
  if (clean.length >= 4) {
    const dtMs = Math.max(60_000, (clean[clean.length - 1].t - clean[0].t) / (clean.length - 1));
    if (dtMs <= 4 * 3600_000) {
      barsPerYear = Math.min(365 * 24, Math.max(252, Math.round((365 * 24 * 3600_000) / dtMs)));
    }
  }
  const meanBarR = barEquityReturns.length
    ? barEquityReturns.reduce((a, b) => a + b, 0) / barEquityReturns.length
    : 0;
  const stdBarR =
    barEquityReturns.length > 1
      ? Math.sqrt(
          barEquityReturns.reduce((s, r) => s + (r - meanBarR) ** 2, 0) / (barEquityReturns.length - 1)
        )
      : 0;
  const sharpe =
    stdBarR > 1e-9 && trades > 0
      ? Number(Math.max(-10, Math.min(10, (meanBarR / stdBarR) * Math.sqrt(barsPerYear))).toFixed(2))
      : 0;

  return {
    netReturnPct: Number((equity - 100).toFixed(2)),
    grossReturnPct: Number((grossEquity - 100).toFixed(2)),
    feeBurnPct: Number((grossEquity - equity).toFixed(2)),
    stress2xReturnPct: Number((stressEquity - 100).toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    winRatePct: trades ? Number(((wins / trades) * 100).toFixed(1)) : 0,
    trades,
    worstTradePct: Number(worstTradePct.toFixed(2)),
    sharpe,
    equityCurve,
    underwaterCurve,
    regimeBreakdown: regimeStats,
  };
}

function generateChallengers(champion: StrategyParams, cycleNumber: number, graveyard: Set<string>): StrategyParams[] {
  const step = (cycleNumber % 5) + 1;
  const rawPool: StrategyParams[] = [
    {
      id: `ch_tight_${cycleNumber}`,
      labelTh: `ทดลอง A: เร่งความไว + ตัดขาดทุนเร็ว (EMA ${Math.max(5, champion.fastEma - step * 2)}/${Math.max(15, champion.slowEma - step * 3)} · SL ${Math.max(1.0, Number((champion.stopLossPct - 0.5).toFixed(1)))}%)`,
      fastEma: Math.max(5, champion.fastEma - step * 2),
      slowEma: Math.max(15, champion.slowEma - step * 3),
      rsiBuyMax: Math.min(76, champion.rsiBuyMax + 4),
      rsiSellMin: Math.max(24, champion.rsiSellMin - 4),
      stopLossPct: Math.max(1.0, Number((champion.stopLossPct - 0.5).toFixed(1))),
      takeProfitPct: Math.max(1.2, Number((champion.takeProfitPct - 0.6).toFixed(1))),
      adxMinTrend: Math.max(10, champion.adxMinTrend - 4),
      mode: 'balanced',
    },
    {
      id: `ch_trend_${cycleNumber}`,
      labelTh: `ทดลอง B: กรองเทรนด์เข้มข้นขึ้น (EMA ${champion.fastEma + step}/${champion.slowEma + step * 4} · SL ${Number(Math.min(4.5, champion.stopLossPct + 0.6).toFixed(1))}%)`,
      fastEma: Math.min(28, champion.fastEma + step),
      slowEma: Math.min(80, champion.slowEma + step * 4),
      rsiBuyMax: 64,
      rsiSellMin: 36,
      stopLossPct: Number(Math.min(4.5, champion.stopLossPct + 0.6).toFixed(1)),
      takeProfitPct: Number(Math.min(9.0, champion.takeProfitPct + 1.4).toFixed(1)),
      adxMinTrend: Math.min(45, champion.adxMinTrend + 6 * step),
      mode: 'trend',
    },
    {
      id: `ch_mr_${cycleNumber}`,
      labelTh: `ทดลอง C: สายช้อนแนวรับสวนกรอบ (RSI ${28 + step * 2}/${72 - step * 2} · SL ${Number((champion.stopLossPct + 0.2).toFixed(1))}%)`,
      fastEma: champion.fastEma,
      slowEma: champion.slowEma,
      rsiBuyMax: Math.max(58, 72 - step * 2),
      rsiSellMin: Math.min(42, 28 + step * 2),
      stopLossPct: Number((champion.stopLossPct + 0.2).toFixed(1)),
      takeProfitPct: Math.max(1.2, Number((champion.takeProfitPct - 0.4).toFixed(1))),
      adxMinTrend: 15,
      mode: 'mean_revert',
    },
  ];

  // If a fingerprint already failed in the graveyard, shift its EMA slightly while strictly enforcing fastEma < slowEma - 3
  return rawPool.map((p, idx) => {
    let candidate = {
      ...p,
      slowEma: Math.max(p.fastEma + 4, p.slowEma),
    };
    let tries = 0;
    while (graveyard.has(paramFingerprint(candidate)) && tries < 6) {
      tries += 1;
      const nextFast = Math.max(4, Math.min(30, candidate.fastEma + (idx % 2 === 0 ? 1 : -1) * tries));
      const nextSlow = Math.max(nextFast + 4, Math.min(90, candidate.slowEma + tries * 2));
      candidate = {
        ...candidate,
        fastEma: nextFast,
        slowEma: nextSlow,
      };
    }
    return candidate;
  });
}

function calcParameterJitter(a: StrategyParams, b: StrategyParams): number {
  const dFast = Math.abs(a.fastEma - b.fastEma) / Math.max(1, a.fastEma);
  const dSlow = Math.abs(a.slowEma - b.slowEma) / Math.max(1, a.slowEma);
  const dSl = Math.abs(a.stopLossPct - b.stopLossPct) / Math.max(0.5, a.stopLossPct);
  return Number((((dFast + dSlow + dSl) / 3) * 100).toFixed(1));
}

export function runWalkForwardCycle(params: {
  bars: OhlcvBar[];
  symbol: string;
  regimeLabelTh: string;
  memory: ExperimentMemoryState;
}): { nextMemory: ExperimentMemoryState; cycle: ExperimentCycleRecord } {
  const { bars, symbol, regimeLabelTh, memory } = params;
  const clean = bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.o) && b.o > 0);
  const splitIdx = Math.floor(clean.length * 0.6);
  const purgeGap = Math.min(3, Math.max(1, Math.floor(clean.length * 0.01)));
  const isBars = clean.slice(0, splitIdx);
  const oosStartIdx = Math.min(clean.length - 3, splitIdx + purgeGap);
  const oosLen = Math.max(0, clean.length - oosStartIdx);

  const cycleId = memory.totalCycles + 1;
  const championBefore = { ...memory.champion };
  const champOos = runBarBacktest(clean, championBefore, 9, oosStartIdx);
  const graveyardSet = new Set(memory.graveyardFingerprints);
  const challengersRaw = generateChallengers(championBefore, cycleId, graveyardSet);

  const minSampleGate = oosLen >= 160 ? 12 : oosLen >= 60 ? 4 : 1;
  const evaluations: ChallengerEvaluation[] = challengersRaw.map((cand) => {
    const isM = runBarBacktest(isBars, cand, 9);
    const oosM = runBarBacktest(clean, cand, 9, oosStartIdx);
    const effRatio =
      Math.abs(isM.netReturnPct) > 0.25
        ? Number((oosM.netReturnPct / Math.abs(isM.netReturnPct)).toFixed(2))
        : oosM.netReturnPct >= 0
        ? 1.0
        : -1.0;
    const jitter = calcParameterJitter(championBefore, cand);
    const fp = paramFingerprint(cand);

    let outcome: ChallengerOutcome = 'NO_IMPROVEMENT';
    let verdictTh = 'ไม่ชนะตัวหลัก — ย้อนกลับใช้ค่าเดิม';
    let reasonTh = `ผลทดสอบจริง (OOS ${oosM.netReturnPct >= 0 ? '+' : ''}${oosM.netReturnPct}%) ยังไม่เหนือกว่าตัวหลัก (${champOos.netReturnPct >= 0 ? '+' : ''}${champOos.netReturnPct}%)`;

    if (oosM.trades < minSampleGate) {
      outcome = 'INSUFFICIENT_SAMPLE';
      verdictTh = `ข้อมูลน้อยเกินไป (${oosM.trades} ไม้ < เกณฑ์ ${minSampleGate} ไม้)`;
      reasonTh = `ออกไม้แค่ ${oosM.trades} ครั้ง เสี่ยงฟลุ๊ค ระบบจึงไม่ยอมปรับค่าตาม`;
    } else if (oosM.grossReturnPct > 0.1 && oosM.stress2xReturnPct < 0) {
      outcome = 'FAILED_FEE_BURN';
      verdictTh = 'พังเพราะค่าธรรมเนียม (Fee Burn)';
      reasonTh = `กำไรก่อนค่าฟี +${oosM.grossReturnPct}% แต่พอเจอค่าฟี/สลิปเพจ 2 เท่า พลิกขาดทุน ${oosM.stress2xReturnPct}% เพราะออกไม้ถี่ (${oosM.trades} ไม้)`;
    } else if (isM.netReturnPct > 0.4 && (oosM.netReturnPct < 0 || effRatio < 0.45)) {
      outcome = 'FAILED_OVERFIT';
      verdictTh = 'พังเพราะฟิตอดีตหลอก (Overfit)';
      reasonTh = `ตอนซ้อมได้ +${isM.netReturnPct}% แต่พอเจอข้อมูลจริงพลิกเป็น ${oosM.netReturnPct}% (Efficiency Ratio ${effRatio}) ระบบตีตราพังและจำไว้ไม่ลองซ้ำ`;
    } else if (oosM.maxDrawdownPct > Math.max(champOos.maxDrawdownPct + 1.5, 10)) {
      outcome = 'FAILED_DRAWDOWN';
      verdictTh = `พังเพราะย่อลึกเกินเกณฑ์ (DD -${oosM.maxDrawdownPct}%)`;
      reasonTh = `ความเสี่ยงเหวี่ยงลงลึก -${oosM.maxDrawdownPct}% หนักกว่าตัวหลัก (-${champOos.maxDrawdownPct}%) ระบบสั่งยกเลิกการปรับทันที`;
    } else if (
      oosM.netReturnPct > champOos.netReturnPct + 0.15 &&
      oosM.stress2xReturnPct >= champOos.stress2xReturnPct &&
      oosM.maxDrawdownPct <= champOos.maxDrawdownPct + 1.5
    ) {
      outcome = 'PROMOTED';
      verdictTh = 'ผ่านด่าน OOS — อัปเกรดขึ้นเป็นตัวหลักใหม่';
      reasonTh = `ชนะตัวหลักบนข้อมูลจริง (${oosM.netReturnPct >= 0 ? '+' : ''}${oosM.netReturnPct}% เทียบ ${champOos.netReturnPct}%) ผ่านด่านค่าฟี 2 เท่า และคุมย่อลึกได้ที่ -${oosM.maxDrawdownPct}%`;
    }

    return {
      fingerprint: fp,
      params: cand,
      isMetrics: isM,
      oosMetrics: oosM,
      efficiencyRatio: effRatio,
      jitterScore: jitter,
      outcome,
      verdictTh,
      reasonTh,
    };
  });

  // Pick best promoted challenger if any
  const winners = evaluations
    .filter((e) => e.outcome === 'PROMOTED')
    .sort((a, b) => b.oosMetrics.netReturnPct - a.oosMetrics.netReturnPct);
  const promotedWinner = winners[0] || null;
  const championAfter = promotedWinner ? { ...promotedWinner.params } : championBefore;

  const failedList = evaluations.filter(
    (e) => e.outcome === 'FAILED_OVERFIT' || e.outcome === 'FAILED_DRAWDOWN' || e.outcome === 'FAILED_FEE_BURN'
  );
  const nextGraveyard = Array.from(
    new Set([...memory.graveyardFingerprints, ...failedList.map((f) => f.fingerprint)])
  ).slice(-80);

  const ts = new Date().toISOString();
  const nextFailedLog = [
    ...failedList.map((f) => ({
      cycleId,
      ts,
      symbol,
      fingerprint: f.fingerprint,
      labelTh: f.params.labelTh,
      outcome: f.outcome,
      isReturnPct: f.isMetrics.netReturnPct,
      oosReturnPct: f.oosMetrics.netReturnPct,
      maxDrawdownPct: f.oosMetrics.maxDrawdownPct,
      reasonTh: f.reasonTh,
    })),
    ...memory.failedTweaksLog,
  ].slice(0, 60);

  const worstEval = [...evaluations].sort((a, b) => a.oosMetrics.netReturnPct - b.oosMetrics.netReturnPct)[0];
  const lessonTh = promotedWinner
    ? `รอบ #${cycleId} (${symbol} · ${regimeLabelTh}): ปรับปรุงสำเร็จ! "${promotedWinner.params.labelTh}" ชนะตัวเดิมบนข้อมูลจริง (${promotedWinner.oosMetrics.netReturnPct >= 0 ? '+' : ''}${promotedWinner.oosMetrics.netReturnPct}% vs ${champOos.netReturnPct}%) ขณะที่ตัวที่พังหนักสุดคือ "${worstEval.params.labelTh}" (${worstEval.verdictTh})`
    : `รอบ #${cycleId} (${symbol} · ${regimeLabelTh}): ยังไม่มีการปรับไหนชนะตัวควบคุมเดิมได้อย่างปลอดภัย (${failedList.length} ตัวพังและถูกเก็บเข้าสุสานกลยุทธ์แล้ว — ตัวแย่สุด: "${worstEval.params.labelTh}" · ${worstEval.verdictTh}) ระบบจึงล็อกค่าเดิมเพื่อป้องกันพอร์ตพัง`;

  const nextActionTh = promotedWinner
    ? 'ล็อกพารามิเตอร์ใหม่เป็นตัวควบคุมหลัก และทดสอบรับมือสภาวะตลาดเปลี่ยนรอบถัดไป'
    : `หลีกเลี่ยงสูตรที่พัง ${nextGraveyard.length} แบบในสุสาน แล้วสุ่มช่วงพารามิเตอร์ใหม่ที่นิ่งกว่าเดิมในรอบหน้า`;

  const cycle: ExperimentCycleRecord = {
    cycleId,
    ts,
    symbol,
    barsCount: clean.length,
    regimeLabelTh,
    championBefore,
    championAfter,
    championOos: promotedWinner ? promotedWinner.oosMetrics : champOos,
    promoted: Boolean(promotedWinner),
    challengers: evaluations,
    lessonTh,
    nextActionTh,
  };

  const nextMemory: ExperimentMemoryState = {
    ...memory,
    updatedUtc: ts,
    totalCycles: cycleId,
    promotedCount: memory.promotedCount + (promotedWinner ? 1 : 0),
    failedTweaksCount: memory.failedTweaksCount + failedList.length,
    champion: championAfter,
    graveyardFingerprints: nextGraveyard,
    failedTweaksLog: nextFailedLog,
    cycles: [cycle, ...memory.cycles].slice(0, 40),
  };

  return { nextMemory, cycle };
}

// ==================== HONEST FAILURE-FIRST STRATEGY SORTING ====================
export interface HonestStrategyRow {
  id: string;
  name: string;
  category: string;
  netReturnPct: number;
  maxDrawdownPct: number; // positive magnitude e.g. 15.1 means -15.1%
  stress2xPass: boolean;
  stress2xEquityThb: number;
  trades: number;
  winRatePct?: number;
  lowSample: boolean;
  todayRetPct?: number;
  ret3dPct?: number;
  ret7dPct?: number;
  profitFactor?: number;
  maxConsecLosses?: number;
  totalFees?: number;
  fundingPaid?: number;
  effectiveFeePct?: number;
  bestAsset?: string;
  worstAsset?: string;
  duplicateGroup?: string;
  diagnosisTh?: string;
  adaptiveType?: 'adaptive' | 'non_adaptive';
  adaptiveLabelTh?: string;
  dsrProb?: number;
  dsrPassed95?: boolean;
  metaProbPct?: number;
  decayStatus?: string;
  decayReasonTh?: string;
}

export type HonestSortMode = 'worst_loss' | 'worst_dd' | 'failed_fee' | 'honest_win';

export function sortStrategiesHonest(rows: HonestStrategyRow[], mode: HonestSortMode): HonestStrategyRow[] {
  const copy = [...rows];
  if (mode === 'worst_loss') {
    return copy.sort((a, b) => a.netReturnPct - b.netReturnPct);
  }
  if (mode === 'worst_dd') {
    return copy.sort((a, b) => b.maxDrawdownPct - a.maxDrawdownPct);
  }
  if (mode === 'failed_fee') {
    return copy.sort((a, b) => Number(a.stress2xPass) - Number(b.stress2xPass) || a.stress2xEquityThb - b.stress2xEquityThb);
  }
  // honest_win: rank strategies that actually survive 2x fee stress FIRST, ordered by 2x-stressed equity / net return
  return copy.sort((a, b) => {
    const passDiff = Number(b.stress2xPass) - Number(a.stress2xPass);
    if (passDiff !== 0) return passDiff;
    const eqDiff = b.stress2xEquityThb - a.stress2xEquityThb;
    if (Math.abs(eqDiff) > 1e-6) return eqDiff;
    return b.netReturnPct - a.netReturnPct;
  });
}

// ==================== PLAIN-THAI NARRATIVE INVESTING ATTRIBUTION ====================
export interface RawStockFundamental {
  symbol: string;
  name: string;
  sector_th?: string;
  moat_th?: string;
  live_price?: number;
  ret_1m_pct?: number | null;
  ret_3m_pct?: number | null;
  ret_6m_pct?: number | null;
  ret_1y_pct?: number | null;
  pos_52w_pct?: number;
  dist_sma200_pct?: number;
  valuation_zone_th?: string;
  pe_ratio?: number | null;
  forward_pe?: number | null;
  peg_ratio?: number | null;
  rev_growth_yoy_pct?: number | null;
  profit_margin_pct?: number | null;
  debt_to_equity?: number | null;
  dividend_yield_pct?: number | null;
  analyst_consensus_th?: string;
  analyst_buy_pct?: number;
  analyst_sell_pct?: number;
  target_price_avg?: number;
  target_price_low?: number;
  target_upside_pct?: number;
  earnings_status_th?: string;
}

export interface PlainThaiStockBrief {
  symbol: string;
  name: string;
  sectorTh: string;
  livePrice: number | null;
  whatHappenedTh: string;
  bullCaseTh: string[];
  bearCaseTh: string[];
  valuationPlainTh: string;
  returns: {
    m1: string;
    m3: string;
    m6: string;
    y1: string;
  };
  riskLevel: 'สูง' | 'ปานกลาง' | 'ต่ำ';
}

function fmtSignedOrDash(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

export function buildPlainThaiStockBrief(s: RawStockFundamental): PlainThaiStockBrief {
  const px = Number.isFinite(Number(s.live_price)) && Number(s.live_price) > 0 ? Number(s.live_price) : null;
  const dist200 = Number(s.dist_sma200_pct);
  const pos52 = Number(s.pos_52w_pct);
  const pe = Number(s.pe_ratio);
  const revG = Number(s.rev_growth_yoy_pct);
  const margin = Number(s.profit_margin_pct);
  const dte = Number(s.debt_to_equity);

  // 1. Plain-Thai "What happened / where is it right now?"
  const trendNote = Number.isFinite(dist200)
    ? dist200 >= 12
      ? `ราคาวิ่งนำค่าเฉลี่ยระยะยาว 200 วันอยู่ +${dist200.toFixed(1)}% (โมเมนตัมแรงแต่เสี่ยงย่อรับกำไร)`
      : dist200 <= -8
      ? `ราคาหลุดต่ำกว่าค่าเฉลี่ยระยะยาว 200 วันอยู่ ${dist200.toFixed(1)}% (ตลาดยังกดดัน ต้องระวังรับมีด)`
      : `ราคาเคลื่อนไหวใกล้เส้นค่าเฉลี่ย 200 วัน (${dist200 >= 0 ? '+' : ''}${dist200.toFixed(1)}%)`
    : 'ยังไม่มีข้อมูลเส้นค่าเฉลี่ย 200 วัน';

  const zone52Note = Number.isFinite(pos52)
    ? pos52 >= 80
      ? `อยู่ใกล้จุดสูงสุดรอบ 1 ปี (${pos52.toFixed(0)}% ของกรอบ 52 สัปดาห์)`
      : pos52 <= 25
      ? `อยู่โซนล่างของรอบ 1 ปี (${pos52.toFixed(0)}% ของกรอบ 52 สัปดาห์)`
      : `อยู่กลางกรอบราคา 1 ปี (${pos52.toFixed(0)}%)`
    : '';

  const whatHappenedTh = [
    s.earnings_status_th ? `สถานะงบ: ${s.earnings_status_th}` : '',
    trendNote,
    zone52Note,
  ]
    .filter(Boolean)
    .join(' · ');

  // 2. Bull Case (Real facts only)
  const bullCaseTh: string[] = [];
  if (s.moat_th) bullCaseTh.push(`จุดแข็งธุรกิจ: ${s.moat_th}`);
  if (Number.isFinite(revG) && revG > 0) {
    bullCaseTh.push(`รายได้ยังเติบโต +${revG.toFixed(1)}% ต่อปี${Number.isFinite(margin) ? ` และทำกำไรสุทธิ ${margin.toFixed(1)}%` : ''}`);
  }
  if (Number.isFinite(Number(s.dividend_yield_pct)) && Number(s.dividend_yield_pct) >= 1.5) {
    bullCaseTh.push(`จ่ายปันผลประมาณ ${Number(s.dividend_yield_pct).toFixed(2)}% ต่อปีช่วยรองรับจังหวะตลาดซบเซา`);
  }
  if (Number.isFinite(Number(s.analyst_buy_pct)) && Number(s.analyst_buy_pct) >= 55) {
    bullCaseTh.push(`นักวิเคราะห์ส่วนใหญ่ (${Number(s.analyst_buy_pct).toFixed(0)}%) ยังให้มุมมองเชิงบวก`);
  }
  if (!bullCaseTh.length) {
    bullCaseTh.push('ข้อมูลพื้นฐานเชิงบวกยังมีจำกัด ควรอ่านงบการเงินฉบับเต็มก่อนตัดสินใจ');
  }

  // 3. Bear Case (MANDATORY — never hide downside risks!)
  const bearCaseTh: string[] = [];
  if (Number.isFinite(pe) && pe >= 35) {
    bearCaseTh.push(`ราคาแพงเมื่อเทียบกำไร (P/E ${pe.toFixed(1)} เท่า) ถ้างบโตช้ากว่าคาดเพียงเล็กน้อย หุ้นอาจร่วงแรงได้`);
  }
  if (Number.isFinite(dist200) && dist200 <= -5) {
    bearCaseTh.push(`แนวโน้มหลักยังเป็นขาลง (ต่ำกว่าค่าเฉลี่ย 200 วัน ${dist200.toFixed(1)}%) มีความเสี่ยงซึมลงต่อ`);
  } else if (Number.isFinite(pos52) && pos52 >= 82) {
    bearCaseTh.push(`ราคาขึ้นมาสูงมากใกล้เพดานรอบปี (${pos52.toFixed(0)}%) หากซื้อไม้เดียวตอนนี้มีโอกาสติดดอยระยะสั้น`);
  }
  const dtePct = Number.isFinite(dte) ? (dte <= 10 ? dte * 100 : dte) : NaN;
  if (Number.isFinite(dtePct) && dtePct >= 120) {
    bearCaseTh.push(
      `หนี้สินต่อทุนค่อนข้างสูง (D/E ${(dtePct / 100).toFixed(2)}× / ${dtePct.toFixed(0)}%) อ่อนไหวหากดอกเบี้ยค้างสูงนาน`
    );
  }
  if (px && Number.isFinite(Number(s.target_price_low)) && Number(s.target_price_low) > 0 && Number(s.target_price_low) < px) {
    const downPct = (((Number(s.target_price_low) - px) / px) * 100).toFixed(1);
    bearCaseTh.push(`กรณีแย่สุดตามเป้านักวิเคราะห์ฝั่งมองลบ ($${Number(s.target_price_low).toFixed(0)}) มีโอกาสลงได้ถึง ${downPct}%`);
  }
  if (!bearCaseTh.length) {
    bearCaseTh.push('หุ้นรายตัวผันผวนตามภาวะเศรษฐกิจและดอกเบี้ยได้ตลอดเวลา มีโอกาสขาดทุนระยะสั้น 15–30% หากตลาดปรับฐาน');
  }

  // 4. Plain valuation verdict
  const valuationPlainTh = s.valuation_zone_th
    ? `${s.valuation_zone_th}${Number.isFinite(pe) ? ` (P/E ${pe.toFixed(1)}x)` : ''}`
    : Number.isFinite(pe)
    ? pe > 35
      ? `ค่อนข้างแพง (P/E ${pe.toFixed(1)}x) ต้องแบ่งไม้ซื้อ`
      : pe < 16
      ? `ราคาไม่แพงเมื่อเทียบกำไร (P/E ${pe.toFixed(1)}x) แต่ควรตรวจเหตุผลว่าทำไมตลาดให้ถูก`
      : `ราคากลางๆ สมเหตุสมผล (P/E ${pe.toFixed(1)}x)`
    : 'ยังไม่มีข้อมูลประเมินมูลค่า';

  const riskLevel: 'สูง' | 'ปานกลาง' | 'ต่ำ' =
    (Number.isFinite(pe) && pe >= 45) || (Number.isFinite(dist200) && dist200 <= -12) || bearCaseTh.length >= 3
      ? 'สูง'
      : Number.isFinite(pe) && pe <= 22 && Number.isFinite(dtePct) && dtePct < 80
      ? 'ต่ำ'
      : 'ปานกลาง';

  return {
    symbol: s.symbol,
    name: s.name,
    sectorTh: s.sector_th || 'ตลาดโลก',
    livePrice: px,
    whatHappenedTh,
    bullCaseTh,
    bearCaseTh,
    valuationPlainTh,
    returns: {
      m1: fmtSignedOrDash(s.ret_1m_pct),
      m3: fmtSignedOrDash(s.ret_3m_pct),
      m6: fmtSignedOrDash(s.ret_6m_pct),
      y1: fmtSignedOrDash(s.ret_1y_pct),
    },
    riskLevel,
  };
}
