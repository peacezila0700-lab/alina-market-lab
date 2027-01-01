/**
 * Institutional Quantitative Telemetry, Validation, Drift Detection, Shadow A/B Canary Testing,
 * and Safe Export Builders for the MT5 Practice Desk & Research Lab.
 *
 * Pure zero-I/O TypeScript module so every formula is deterministic and 100% unit-tested:
 * - Van Tharp SQN (System Quality Number) & Minimum Sample Size Guard (>= 30 trades)
 * - Bailey & López de Prado Deflated Sharpe Ratio (DSR) with Multiple Testing Penalty
 * - Sortino Ratio, Calmar Ratio, Ulcer Index (depth + duration of drawdowns)
 * - Seeded Monte Carlo Risk-of-Ruin (500 resampled paths)
 * - E-Ratio (Normalized MFE / MAE) Curve by Holding Horizon (1h, 4h, 12h, 24h, 48h)
 * - MAE Distribution (Winners vs Losers) for exact SL calibration
 * - CUSUM Regime Drift / Strategy Decay Detector per Experiment
 * - Shadow A/B Canary Engine (v_prev vs v_next head-to-head on identical trades + auto-rollback)
 * - Formula-Injection-Safe CSV & Full JSON Lab Exporters
 */

import { roundToDecimals, type Mt5EquitySnapshot, type Mt5Ticket } from './mt5DeskEngine.ts';

export interface Mt5ERatioHorizonPoint {
  horizonLabel: '1h' | '4h' | '12h' | '24h' | '48h';
  samples: number;
  avgMfeR: number;
  avgMaeR: number;
  eRatio: number | null;
}

export interface Mt5MaeDistributionAudit {
  winnerSamples: number;
  loserSamples: number;
  winnerMedianMaeR: number | null;
  winnerP80MaeR: number | null;
  loserMedianMaeR: number | null;
  insightTh: string;
}

export interface Mt5MonteCarloRuinAudit {
  runs: number;
  horizonTrades: number;
  riskOf20PctDdPct: number;
  riskOf50PctRuinPct: number;
  p95WorstDrawdownPct: number;
  medianTerminalReturnPct: number;
}

export interface Mt5QuantMetricsSummary {
  sampleCount: number;
  minSampleTarget: number;
  sampleAdequate: boolean;
  /** Van Tharp SQN = (meanR / stdR) * sqrt(min(n, 100)) */
  sqn: number | null;
  sqnGradeTh: string;
  /** Trade-level Sharpe & Bailey/Lopez de Prado Deflated Sharpe Probability (0..100%) */
  tradeSharpe: number | null;
  trialsCount: number;
  deflatedSharpeProbPct: number | null;
  overfitRisk: 'LOW' | 'MODERATE' | 'HIGH' | 'INSUFFICIENT_DATA';
  overfitNoteTh: string;
  /** Asymmetric risk-adjusted ratios */
  sortinoRatio: number | null;
  calmarRatio: number | null;
  ulcerIndex: number;
  /** Timed Edge Ratio curve & MAE distribution */
  eRatioCurve: Mt5ERatioHorizonPoint[];
  peakEdgeHorizon: string | null;
  maeDistribution: Mt5MaeDistributionAudit;
  monteCarlo: Mt5MonteCarloRuinAudit | null;
}

export interface Mt5CusumDriftAlert {
  experimentId: string;
  closedCount: number;
  cusumScore: number;
  threshold: number;
  recentAvgR: number;
  status: 'STABLE' | 'DRIFT_WARNING' | 'DRIFT_CRITICAL';
  recommendedRiskScale: number;
  noteTh: string;
}

export interface Mt5ShadowCanaryPair {
  ticketId: string;
  symbol: string;
  closedAt: string;
  candidateR: number;
  shadowBaselineR: number;
}

export interface Mt5ShadowCanaryRecord {
  id: string;
  historyId: string;
  experimentId: string;
  experimentNameTh: string;
  baselineVersion: number;
  candidateVersion: number;
  baselineParams: {
    slAtrMult: number;
    targetRr: number;
    beTriggerR: number;
    trailTriggerR: number;
    trailLockR: number;
    timeStopHours: number;
  };
  candidateParams: {
    slAtrMult: number;
    targetRr: number;
    beTriggerR: number;
    trailTriggerR: number;
    trailLockR: number;
    timeStopHours: number;
  };
  startedUtc: string;
  targetPairedTrades: number;
  pairs: Mt5ShadowCanaryPair[];
  status: 'ACTIVE' | 'PROMOTED' | 'AUTO_ROLLED_BACK';
  completedUtc?: string;
  verdictTh: string;
}

/** Standard normal CDF approximation (Abramowitz & Stegun 7.1.26) */
function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return 0.5;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

/** Deterministic Mulberry32 PRNG for reproducible Monte Carlo simulations */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export function computeMt5QuantMetrics(
  closedTickets: Mt5Ticket[],
  equityHistory: Mt5EquitySnapshot[] = [],
  totalTuningTrialsCount = 0,
  riskPctPerTrade = 1.0,
): Mt5QuantMetricsSummary {
  const n = closedTickets.length;
  const minSampleTarget = 30;
  const sampleAdequate = n >= minSampleTarget;
  const rVals = closedTickets.map((t) => (Number.isFinite(t.rMultiple) ? t.rMultiple! : 0));

  // 1) Ulcer Index from equity time-series
  let ulcerIndex = 0;
  let maxDdFromCurve = 0;
  if (equityHistory.length >= 2) {
    let peak = equityHistory[0].equityUsd;
    let sumSqDd = 0;
    for (const pt of equityHistory) {
      if (pt.equityUsd > peak) peak = pt.equityUsd;
      const ddPct = peak > 0 ? Math.max(0, ((peak - pt.equityUsd) / peak) * 100) : 0;
      if (ddPct > maxDdFromCurve) maxDdFromCurve = ddPct;
      sumSqDd += ddPct * ddPct;
    }
    ulcerIndex = roundToDecimals(Math.sqrt(sumSqDd / equityHistory.length), 2);
  }

  // 2) E-Ratio Curve by holding horizon (1h, 4h, 12h, 24h, 48h)
  const horizons: Array<{
    label: Mt5ERatioHorizonPoint['horizonLabel'];
    mfeKey: keyof Mt5Ticket;
    maeKey: keyof Mt5Ticket;
  }> = [
    { label: '1h', mfeKey: 'mfeAt1hR', maeKey: 'maeAt1hR' },
    { label: '4h', mfeKey: 'mfeAt4hR', maeKey: 'maeAt4hR' },
    { label: '12h', mfeKey: 'mfeAt12hR', maeKey: 'maeAt12hR' },
    { label: '24h', mfeKey: 'mfeAt24hR', maeKey: 'maeAt24hR' },
    { label: '48h', mfeKey: 'mfeAt48hR', maeKey: 'maeAt48hR' },
  ];

  const eRatioCurve: Mt5ERatioHorizonPoint[] = horizons.map((h) => {
    let sumMfe = 0;
    let sumMaeAbs = 0;
    let count = 0;
    for (const t of closedTickets) {
      const mfe = t[h.mfeKey];
      const mae = t[h.maeKey];
      if (typeof mfe === 'number' && typeof mae === 'number' && Number.isFinite(mfe) && Number.isFinite(mae)) {
        sumMfe += Math.max(0, mfe);
        sumMaeAbs += Math.abs(Math.min(0, mae));
        count += 1;
      }
    }
    const avgMfeR = count > 0 ? roundToDecimals(sumMfe / count, 2) : 0;
    const avgMaeR = count > 0 ? roundToDecimals(sumMaeAbs / count, 2) : 0;
    const eRatio = count >= 2 ? roundToDecimals(avgMfeR / Math.max(0.08, avgMaeR), 2) : null;
    return { horizonLabel: h.label, samples: count, avgMfeR, avgMaeR, eRatio };
  });

  const bestHorizon = [...eRatioCurve]
    .filter((pt) => pt.eRatio != null)
    .sort((a, b) => (b.eRatio ?? 0) - (a.eRatio ?? 0))[0];
  const peakEdgeHorizon = bestHorizon ? `${bestHorizon.horizonLabel} (E-Ratio ${bestHorizon.eRatio?.toFixed(2)})` : null;

  // 3) MAE Distribution: Winners vs Losers
  const winnerMaes: number[] = [];
  const loserMaes: number[] = [];
  for (const t of closedTickets) {
    if (typeof t.maxAdverseR !== 'number' || !Number.isFinite(t.maxAdverseR)) continue;
    const absMae = Math.abs(Math.min(0, t.maxAdverseR));
    if ((t.realizedPnlUsd ?? 0) > 0) winnerMaes.push(absMae);
    else if ((t.realizedPnlUsd ?? 0) < 0) loserMaes.push(absMae);
  }
  winnerMaes.sort((a, b) => a - b);
  loserMaes.sort((a, b) => a - b);
  const winnerMedianMaeR = winnerMaes.length > 0 ? roundToDecimals(percentile(winnerMaes, 0.5), 2) : null;
  const winnerP80MaeR = winnerMaes.length > 0 ? roundToDecimals(percentile(winnerMaes, 0.8), 2) : null;
  const loserMedianMaeR = loserMaes.length > 0 ? roundToDecimals(percentile(loserMaes, 0.5), 2) : null;
  let maeInsightTh = 'กำลังเก็บระยะติดลบสูงสุด (MAE) เพื่อเทียบไม้ชนะกับไม้แพ้';
  if (winnerP80MaeR != null && winnerMaes.length >= 3) {
    if (winnerP80MaeR <= 0.65) {
      maeInsightTh = `80% ของไม้ชนะติดลบไม่เกิน -${winnerP80MaeR.toFixed(2)}R — ระยะ SL เดิมมีพื้นที่เหลือพอปรับให้กระชับขึ้นได้`;
    } else if (winnerP80MaeR >= 0.88) {
      maeInsightTh = `ไม้ชนะมักย่อลึกถึง -${winnerP80MaeR.toFixed(2)}R ก่อนกลับตัว — ห้ามบีบ SL แคบเกินไปเด็ดขาด`;
    } else {
      maeInsightTh = `ไม้ชนะย่อเฉลี่ย -${(winnerMedianMaeR ?? 0).toFixed(2)}R (P80: -${winnerP80MaeR.toFixed(2)}R) — ระยะ SL อยู่ในช่วงสมดุล`;
    }
  }
  const maeDistribution: Mt5MaeDistributionAudit = {
    winnerSamples: winnerMaes.length,
    loserSamples: loserMaes.length,
    winnerMedianMaeR,
    winnerP80MaeR,
    loserMedianMaeR,
    insightTh: maeInsightTh,
  };

  const trialsCount = Math.max(11, 11 + Math.max(0, totalTuningTrialsCount));

  if (n < 3) {
    return {
      sampleCount: n,
      minSampleTarget,
      sampleAdequate: false,
      sqn: null,
      sqnGradeTh: `รอครบอย่างน้อย 3 ไม้ (เป้าหมายนัยสำคัญ ${minSampleTarget} ไม้)`,
      tradeSharpe: null,
      trialsCount,
      deflatedSharpeProbPct: null,
      overfitRisk: 'INSUFFICIENT_DATA',
      overfitNoteTh: `เพิ่งปิดจบ ${n}/${minSampleTarget} ไม้ — ยังสรุปนัยสำคัญทางสถิติไม่ได้`,
      sortinoRatio: null,
      calmarRatio: null,
      ulcerIndex,
      eRatioCurve,
      peakEdgeHorizon,
      maeDistribution,
      monteCarlo: null,
    };
  }

  // 4) Mean, Std, Skewness, Excess Kurtosis, SQN, Sortino, Calmar
  const meanR = rVals.reduce((a, b) => a + b, 0) / n;
  const variance = rVals.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / Math.max(1, n - 1);
  const stdR = Math.sqrt(Math.max(1e-6, variance));

  const sqn = roundToDecimals((meanR / stdR) * Math.sqrt(Math.min(n, 100)), 2);
  let sqnGradeTh = 'ต่ำกว่าเกณฑ์ (< 1.6)';
  if (!sampleAdequate) {
    sqnGradeTh = `เบื้องต้น ${sqn.toFixed(2)} (ยังไม่ครบ ${minSampleTarget} ไม้)`;
  } else if (sqn >= 3.0) {
    sqnGradeTh = 'ยอดเยี่ยมระดับสถาบัน (≥ 3.0)';
  } else if (sqn >= 2.5) {
    sqnGradeTh = 'ดีมาก (2.5–2.99)';
  } else if (sqn >= 2.0) {
    sqnGradeTh = 'ดี / ผ่านเกณฑ์ (2.0–2.49)';
  } else if (sqn >= 1.6) {
    sqnGradeTh = 'พอใช้ (1.6–1.99)';
  }

  const negSquares = rVals.filter((r) => r < 0).map((r) => r * r);
  const downsideDev =
    negSquares.length > 0 ? Math.sqrt(negSquares.reduce((a, b) => a + b, 0) / n) : Math.max(0.25, stdR * 0.5);
  const sortinoRatio = roundToDecimals((meanR / Math.max(0.05, downsideDev)) * Math.sqrt(Math.min(n, 50)), 2);

  // Calmar Ratio from equity curve or cumulative R
  let calmarRatio: number | null = null;
  if (equityHistory.length >= 2) {
    const firstEq = equityHistory[0].equityUsd;
    const lastEq = equityHistory[equityHistory.length - 1].equityUsd;
    const spanDays = Math.max(
      1,
      (Date.parse(equityHistory[equityHistory.length - 1].ts) - Date.parse(equityHistory[0].ts)) / 86_400_000,
    );
    const totalRetPct = firstEq > 0 ? ((lastEq - firstEq) / firstEq) * 100 : 0;
    const annRetPct = totalRetPct * Math.min(52, 365 / Math.max(7, spanDays));
    calmarRatio = roundToDecimals(annRetPct / Math.max(1.0, maxDdFromCurve), 2);
  }

  // 5) Deflated Sharpe Ratio (Bailey & López de Prado 2014)
  const tradeSharpe = roundToDecimals(meanR / stdR, 3);
  const m3 = rVals.reduce((acc, r) => acc + ((r - meanR) / stdR) ** 3, 0) / n;
  const m4 = rVals.reduce((acc, r) => acc + ((r - meanR) / stdR) ** 4, 0) / n;
  const skewness = Number.isFinite(m3) ? Math.max(-4, Math.min(4, m3)) : 0;
  const kurtosis = Number.isFinite(m4) ? Math.max(1, Math.min(12, m4)) : 3;

  // Expected maximum Sharpe from N independent trials under null hypothesis (Euler-Mascheroni approximation)
  const gamma = 0.5772156649;
  const logN = Math.log(Math.max(2, trialsCount));
  const srZero =
    Math.sqrt(1 / Math.max(2, n - 1)) *
    ((1 - gamma) * Math.sqrt(2 * logN) + gamma * Math.sqrt(2 * Math.log(Math.max(2, trialsCount * Math.E))));
  const denomTerm = Math.max(0.15, 1 - skewness * tradeSharpe + ((kurtosis - 1) / 4) * tradeSharpe * tradeSharpe);
  const zDsr = ((tradeSharpe - srZero) * Math.sqrt(Math.max(1, n - 1))) / Math.sqrt(denomTerm);
  const deflatedSharpeProbPct = roundToDecimals(normalCdf(zDsr) * 100, 1);

  let overfitRisk: Mt5QuantMetricsSummary['overfitRisk'] = 'MODERATE';
  let overfitNoteTh = '';
  if (!sampleAdequate) {
    overfitRisk = deflatedSharpeProbPct >= 75 ? 'MODERATE' : 'HIGH';
    overfitNoteTh = `DSR ${deflatedSharpeProbPct}% หลังหักโทษ ${trialsCount} รอบทดลอง — ตัวอย่างยังน้อย (${n}/${minSampleTarget} ไม้) อย่าเพิ่งเร่งเพิ่มไซซ์`;
  } else if (deflatedSharpeProbPct >= 90) {
    overfitRisk = 'LOW';
    overfitNoteTh = `DSR ${deflatedSharpeProbPct}% (ผ่านเกณฑ์นัยสำคัญหลังหักโทษ ${trialsCount} รอบทดลอง) — โอกาสเป็นแค่ฟลุคต่ำมาก`;
  } else if (deflatedSharpeProbPct >= 65) {
    overfitRisk = 'MODERATE';
    overfitNoteTh = `DSR ${deflatedSharpeProbPct}% (หักโทษ ${trialsCount} รอบทดลอง) — เริ่มเห็นแต้มต่อแต่ควรเก็บตัวอย่างเพิ่ม`;
  } else {
    overfitRisk = 'HIGH';
    overfitNoteTh = `DSR ${deflatedSharpeProbPct}% (ต่ำกว่าเกณฑ์เมื่อเทียบ ${trialsCount} รอบทดลอง) — ระวัง Overfitting หรือผลจากความบังเอิญ`;
  }

  // 6) Deterministic Seeded Monte Carlo Risk-of-Ruin (500 paths × 100 trades)
  const runs = 500;
  const horizonTrades = 100;
  const riskFrac = Math.max(0.0025, Math.min(0.05, riskPctPerTrade / 100));
  const seed = n * 2654435761 + Math.round((meanR + 10) * 10000);
  const rand = mulberry32(seed);
  const worstDds: number[] = [];
  const terminalRets: number[] = [];
  let hit20Dd = 0;
  let hit50Ruin = 0;

  for (let run = 0; run < runs; run += 1) {
    let eq = 1.0;
    let pk = 1.0;
    let maxDd = 0;
    for (let step = 0; step < horizonTrades; step += 1) {
      const rPick = rVals[Math.floor(rand() * n)];
      eq = Math.max(0.01, eq * (1 + rPick * riskFrac));
      if (eq > pk) pk = eq;
      const dd = (pk - eq) / pk;
      if (dd > maxDd) maxDd = dd;
    }
    if (maxDd >= 0.2) hit20Dd += 1;
    if (maxDd >= 0.5) hit50Ruin += 1;
    worstDds.push(maxDd * 100);
    terminalRets.push((eq - 1) * 100);
  }
  worstDds.sort((a, b) => a - b);
  terminalRets.sort((a, b) => a - b);

  const monteCarlo: Mt5MonteCarloRuinAudit = {
    runs,
    horizonTrades,
    riskOf20PctDdPct: roundToDecimals((hit20Dd / runs) * 100, 1),
    riskOf50PctRuinPct: roundToDecimals((hit50Ruin / runs) * 100, 1),
    p95WorstDrawdownPct: roundToDecimals(percentile(worstDds, 0.95), 1),
    medianTerminalReturnPct: roundToDecimals(percentile(terminalRets, 0.5), 1),
  };

  return {
    sampleCount: n,
    minSampleTarget,
    sampleAdequate,
    sqn,
    sqnGradeTh,
    tradeSharpe,
    trialsCount,
    deflatedSharpeProbPct,
    overfitRisk,
    overfitNoteTh,
    sortinoRatio,
    calmarRatio,
    ulcerIndex,
    eRatioCurve,
    peakEdgeHorizon,
    maeDistribution,
    monteCarlo,
  };
}

/**
 * Lower-sided CUSUM Regime Drift / Strategy Decay Detector:
 * Tracks cumulative downside deviation in R-multiple for every experiment.
 * Fires DRIFT_WARNING / DRIFT_CRITICAL when a strategy systematically underperforms target expectancy.
 */
export function computeCusumDriftAlerts(
  closedTickets: Mt5Ticket[],
  experimentIds: string[],
): Mt5CusumDriftAlert[] {
  const alerts: Mt5CusumDriftAlert[] = [];
  const targetR = 0.25;
  const slackK = 0.25;
  const warnH = 2.0;
  const critH = 3.2;

  for (const expId of experimentIds) {
    // Chronological oldest -> newest
    const expClosed = closedTickets
      .filter((t) => t.experimentId === expId)
      .slice()
      .sort((a, b) => (Date.parse(a.closedAt || a.openedAt) || 0) - (Date.parse(b.closedAt || b.openedAt) || 0));

    if (expClosed.length < 4) continue;

    let cusum = 0;
    for (const t of expClosed) {
      const r = Number.isFinite(t.rMultiple) ? t.rMultiple! : 0;
      cusum = Math.max(0, cusum + (targetR - r - slackK));
    }
    const recentSlice = expClosed.slice(-5);
    const recentAvgR = roundToDecimals(
      recentSlice.reduce((a, t) => a + (t.rMultiple ?? 0), 0) / recentSlice.length,
      2,
    );
    const roundedCusum = roundToDecimals(cusum, 2);

    let status: Mt5CusumDriftAlert['status'] = 'STABLE';
    let recommendedRiskScale = 1.0;
    let noteTh = `CUSUM ${roundedCusum}/${critH} ปกติ (5 ไม้ล่าสุดเฉลี่ย ${recentAvgR >= 0 ? '+' : ''}${recentAvgR}R)`;

    if (roundedCusum >= critH) {
      status = 'DRIFT_CRITICAL';
      recommendedRiskScale = 0.5;
      noteTh = `CUSUM แตะ ${roundedCusum} ≥ ${critH} (5 ไม้ล่าสุด ${recentAvgR}R) — ตรวจพบภาวะกลยุทธ์เสื่อม/เปลี่ยนสภาวะตลาด ควรลดไซซ์เหลือ 0.5×`;
    } else if (roundedCusum >= warnH) {
      status = 'DRIFT_WARNING';
      recommendedRiskScale = 0.75;
      noteTh = `CUSUM ขึ้นเตือน ${roundedCusum}/${critH} (5 ไม้ล่าสุด ${recentAvgR}R) — เริ่มหลุดค่าคาดหวัง เฝ้าระวัง Regime Shift`;
    }

    alerts.push({
      experimentId: expId,
      closedCount: expClosed.length,
      cusumScore: roundedCusum,
      threshold: critH,
      recentAvgR,
      status,
      recommendedRiskScale,
      noteTh,
    });
  }

  return alerts.sort((a, b) => b.cusumScore - a.cusumScore);
}

/**
 * Counterfactual Shadow Baseline Simulator:
 * Given a real trade closed under candidate parameters v(k+1), estimates what the previous
 * baseline parameters v(k) would have realized on the exact same observed MFE / MAE / postCloseMaxR path.
 */
export function simulateShadowBaselineR(
  ticket: Mt5Ticket,
  baselineParams: Mt5ShadowCanaryRecord['baselineParams'],
  candidateParams: Mt5ShadowCanaryRecord['candidateParams'],
): number {
  const actualR = ticket.rMultiple ?? 0;
  const maxFav = Math.max(ticket.postCloseMaxR ?? 0, ticket.maxFavorableR ?? 0, actualR);
  const maxAdvAbs = Math.abs(Math.min(0, ticket.maxAdverseR ?? 0));
  const slRatio =
    candidateParams.slAtrMult > 0 ? baselineParams.slAtrMult / candidateParams.slAtrMult : 1.0;

  // Baseline SL distance relative to candidate SL distance (in candidate R units)
  // If baseline SL was tighter (slRatio < 1) and adverse excursion breached it, baseline would have stopped out at -1.0R
  if (maxAdvAbs >= slRatio && slRatio < 0.99) {
    return -1.0;
  }
  const baselineTpInCandR = baselineParams.targetRr * slRatio;

  // If trade ran into profit high enough to hit a tighter baseline TP before later reversing to candidate SL
  if (
    baselineParams.targetRr < candidateParams.targetRr &&
    maxFav >= baselineTpInCandR &&
    (ticket.maxFavorableR ?? 0) >= baselineTpInCandR
  ) {
    return roundToDecimals(baselineParams.targetRr, 2);
  }

  // If trade hit candidate SL (-1R), check whether wider baseline SL would have survived and recovered
  if (ticket.status === 'HIT_SL' && actualR <= -0.35) {
    if (slRatio > 1.05 && ticket.slSweptThenRan && maxFav >= baselineTpInCandR) {
      return roundToDecimals(baselineParams.targetRr, 2);
    }
    return -1.0;
  }

  // If trade ran into profit, check whether baseline TP was reached earlier/later
  if (maxFav >= baselineTpInCandR) {
    return roundToDecimals(baselineParams.targetRr, 2);
  }

  // If BE_AND_TRAIL and baseline BE triggered earlier than candidate BE, check if stopped at BE
  if (
    ticket.managementPolicy === 'BE_AND_TRAIL' &&
    baselineParams.beTriggerR < candidateParams.beTriggerR &&
    maxFav >= baselineParams.beTriggerR &&
    actualR < 0
  ) {
    return 0.05;
  }

  return roundToDecimals(actualR / Math.max(0.5, slRatio), 2);
}

/**
 * Evaluates active Shadow A/B Canaries against newly settled trades.
 * Returns updated active/completed canaries plus any `historyId`s that failed A/B validation
 * and should be auto-rolled back immediately.
 */
export function evaluateShadowCanaries(
  activeCanaries: Mt5ShadowCanaryRecord[],
  completedCanaries: Mt5ShadowCanaryRecord[],
  settledTickets: Mt5Ticket[],
  nowIso = new Date().toISOString(),
): {
  nextActive: Mt5ShadowCanaryRecord[];
  nextCompleted: Mt5ShadowCanaryRecord[];
  autoRollbackHistoryIds: string[];
} {
  if (activeCanaries.length === 0 || settledTickets.length === 0) {
    return {
      nextActive: activeCanaries,
      nextCompleted: completedCanaries,
      autoRollbackHistoryIds: [],
    };
  }

  const nextActive: Mt5ShadowCanaryRecord[] = [];
  const newlyCompleted: Mt5ShadowCanaryRecord[] = [];
  const autoRollbackHistoryIds: string[] = [];

  for (const canary of activeCanaries) {
    if (canary.status !== 'ACTIVE') {
      newlyCompleted.push(canary);
      continue;
    }
    const existingIds = new Set(canary.pairs.map((p) => p.ticketId));
    const addedPairs: Mt5ShadowCanaryPair[] = [];

    for (const t of settledTickets) {
      if (t.experimentId !== canary.experimentId) continue;
      if ((t.paramVersion ?? 1) < canary.candidateVersion) continue;
      if (existingIds.has(t.id)) continue;

      const shadowBaselineR = simulateShadowBaselineR(t, canary.baselineParams, canary.candidateParams);
      addedPairs.push({
        ticketId: t.id,
        symbol: t.symbol,
        closedAt: t.closedAt || nowIso,
        candidateR: roundToDecimals(t.rMultiple ?? 0, 2),
        shadowBaselineR,
      });
    }

    const pairs = [...canary.pairs, ...addedPairs];
    const candAvg =
      pairs.length > 0
        ? roundToDecimals(pairs.reduce((a, p) => a + p.candidateR, 0) / pairs.length, 2)
        : 0;
    const baseAvg =
      pairs.length > 0
        ? roundToDecimals(pairs.reduce((a, p) => a + p.shadowBaselineR, 0) / pairs.length, 2)
        : 0;

    if (pairs.length >= canary.targetPairedTrades) {
      const delta = roundToDecimals(candAvg - baseAvg, 2);
      if (delta < -0.15) {
        autoRollbackHistoryIds.push(canary.historyId);
        newlyCompleted.push({
          ...canary,
          pairs,
          status: 'AUTO_ROLLED_BACK',
          completedUtc: nowIso,
          verdictTh: `ไม่ผ่าน A/B (${pairs.length} ไม้คู่ขนาน): v${canary.candidateVersion} (${candAvg}R) แพ้ v${canary.baselineVersion} (${baseAvg}R) — สั่ง Auto-Rollback กลับอัตโนมัติ`,
        });
      } else {
        newlyCompleted.push({
          ...canary,
          pairs,
          status: 'PROMOTED',
          completedUtc: nowIso,
          verdictTh: `ผ่าน A/B (${pairs.length} ไม้คู่ขนาน): v${canary.candidateVersion} (${candAvg}R) ชนะ/เทียบเท่า v${canary.baselineVersion} (${baseAvg}R) — ยืนยันใช้เวอร์ชันใหม่ถาวร`,
        });
      }
    } else {
      nextActive.push({
        ...canary,
        pairs,
        verdictTh: `กำลังเทียบ A/B คู่ขนาน (${pairs.length}/${canary.targetPairedTrades} ไม้): v${canary.candidateVersion} เฉลี่ย ${candAvg}R vs v${canary.baselineVersion} เงา ${baseAvg}R`,
      });
    }
  }

  return {
    nextActive,
    nextCompleted: [...newlyCompleted, ...completedCanaries].slice(0, 40),
    autoRollbackHistoryIds,
  };
}

/** Neutralizes spreadsheet formula injection (=, +, -, @) on free-text CSV cells */
function escapeCsvCell(raw: unknown, isNumeric = false): string {
  if (raw == null) return '';
  let str = String(raw);
  if (!isNumeric && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildMt5ClosedTicketsCsv(closedTickets: Mt5Ticket[]): string {
  const headers = [
    'ticket_id',
    'symbol',
    'side',
    'status',
    'experiment_id',
    'param_version',
    'management_policy',
    'entry_session',
    'entry_regime',
    'opened_at_utc',
    'closed_at_utc',
    'hold_hours',
    'lots',
    'risk_pct',
    'risk_usd',
    'entry_price',
    'initial_sl',
    'final_sl',
    'take_profit',
    'exit_price',
    'gross_pnl_usd',
    'accrued_swap_usd',
    'estimated_slippage_usd',
    'net_realized_pnl_usd',
    'r_multiple',
    'max_favorable_r',
    'max_adverse_r',
    'post_close_max_r',
    'left_on_table_r',
    'sl_swept_then_ran',
    'partial_tp_done',
    'weekend_gap_exposed',
    'thesis_th',
    'lesson_th',
  ];

  const rows = closedTickets.map((t) =>
    [
      escapeCsvCell(t.id),
      escapeCsvCell(t.symbol),
      escapeCsvCell(t.side),
      escapeCsvCell(t.status),
      escapeCsvCell(t.experimentId || 'MANUAL'),
      escapeCsvCell(t.paramVersion ?? 1, true),
      escapeCsvCell(t.managementPolicy || 'SET_AND_FORGET'),
      escapeCsvCell(t.entrySession || ''),
      escapeCsvCell(t.entryRegime || ''),
      escapeCsvCell(t.openedAt),
      escapeCsvCell(t.closedAt || ''),
      escapeCsvCell(t.holdHours ?? 0, true),
      escapeCsvCell(t.lots, true),
      escapeCsvCell(t.riskPct, true),
      escapeCsvCell(t.riskUsd, true),
      escapeCsvCell(t.entryPrice, true),
      escapeCsvCell(t.initialStopLoss ?? t.stopLoss, true),
      escapeCsvCell(t.stopLoss, true),
      escapeCsvCell(t.takeProfit, true),
      escapeCsvCell(t.exitPrice ?? '', true),
      escapeCsvCell(t.grossRealizedPnlUsd ?? t.realizedPnlUsd ?? 0, true),
      escapeCsvCell(t.accruedSwapUsd ?? 0, true),
      escapeCsvCell(t.estimatedSlippageUsd ?? 0, true),
      escapeCsvCell(t.realizedPnlUsd ?? 0, true),
      escapeCsvCell(t.rMultiple ?? 0, true),
      escapeCsvCell(t.maxFavorableR ?? 0, true),
      escapeCsvCell(t.maxAdverseR ?? 0, true),
      escapeCsvCell(t.postCloseMaxR ?? 0, true),
      escapeCsvCell(t.leftOnTableR ?? 0, true),
      escapeCsvCell(t.slSweptThenRan ? 'YES' : 'NO'),
      escapeCsvCell(t.partialTpDone ? 'YES' : 'NO'),
      escapeCsvCell(t.weekendGapExposed ? 'YES' : 'NO'),
      escapeCsvCell(t.thesisTh),
      escapeCsvCell(t.lessonTh || ''),
    ].join(','),
  );

  // Prefix UTF-8 BOM so Thai characters open cleanly in Microsoft Excel
  return `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
}
