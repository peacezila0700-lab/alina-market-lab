/* ALINA Market Lab — 12 Live Autonomous Institutional Quant & Behavioral Finance Experiments */
(function () {
  "use strict";

  const LS_KEY = "alina_12exp_live_v2";
  const CAP = 100000;

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function fmtThb(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿—";
    if (document.body.classList.contains("privacy-mode")) return "฿•••,•••";
    return `${v < 0 ? "-" : ""}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }

  function fmtSigned(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿0";
    if (document.body.classList.contains("privacy-mode")) return "฿•••";
    return `${v >= 0 ? "+" : "-"}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }

  function pctStr(eq, base = CAP) {
    const p = ((eq - base) / base) * 100;
    return `${p >= 0 ? "+" : ""}${p.toFixed(1)}%`;
  }

  // Deterministic Mulberry32 PRNG (Zero Math.random — fully reproducible experiments)
  let _seed = 20261211;
  function seededRand() {
    _seed |= 0;
    _seed = (_seed + 0x6d2b79f5) | 0;
    let t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function randNorm() {
    let u = seededRand();
    let v = seededRand();
    if (u < 1e-7) u = 1e-7;
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  function getRealBarReturn(tickIdx) {
    try {
      const bars = window.ALINA_MARKET_BUS?.getBars?.("BTC") || [];
      if (bars.length >= 40) {
        const i = 1 + (tickIdx % (bars.length - 1));
        const p0 = Number(bars[i - 1].c);
        const p1 = Number(bars[i].c);
        if (p0 > 0 && p1 > 0) return Math.max(-0.08, Math.min(0.08, (p1 - p0) / p0));
      }
    } catch {}
    return null;
  }

  // Approximate standard normal CDF for Deflated Sharpe Ratio (DSR)
  function normCdf(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp((-x * x) / 2);
    let p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    if (x > 0) p = 1 - p;
    return p;
  }

  function createInitialState() {
    // Sequence of Returns deterministic annual return sequence (20 years: avg ~8.2% identical for all 3!)
    const baseSeq = [-0.24, -0.14, 0.04, 0.16, 0.19, 0.12, 0.09, 0.14, 0.11, 0.08, 0.15, 0.10, 0.06, 0.13, 0.09, 0.11, 0.07, 0.14, 0.12, 0.10];
    return {
      ticks: 0,
      paused: false,
      fastMode: false,
      activeGroup: "ALL", // ALL | quant | physics | behav | factor
      macroPhase: "EXPANSION", // EXPANSION | RATE_HIKE | RECESSION | BOOM
      macroTimer: 16,
      mktPx: 100,
      mktVol: 0.015,
      mktRets: [0.002, -0.003, 0.004, 0.001, -0.002],

      // EXP 1: Meta-Labeling (Primary vs Meta-Filtered Kelly)
      exp1: {
        rawEq: CAP, metaEq: CAP, rawTrades: 0, metaTrades: 0, filteredOut: 0,
        rawWins: 0, metaWins: 0, lastProb: 0.62,
      },
      // EXP 2: Triple-Barrier Method (Fixed Hold vs Upper/Lower/Vertical)
      exp2: {
        fixedEq: CAP, tbEq: CAP, upperHits: 0, lowerHits: 0, vertHits: 0,
        openBar: 0, openMove: 0,
      },
      // EXP 3: Multi-Armed Bandit (Thompson Sampling) vs Equal Weight
      exp3: {
        banditEq: CAP, equalEq: CAP,
        arms: [
          { id: "trend", name: "Trend", a: 3, b: 2, w: 0.25, eq: CAP },
          { id: "revert", name: "Mean-Rev", a: 3, b: 2, w: 0.25, eq: CAP },
          { id: "breakout", name: "Breakout", a: 2, b: 2, w: 0.25, eq: CAP },
          { id: "carry", name: "Carry", a: 3, b: 2, w: 0.25, eq: CAP },
        ],
      },
      // EXP 4: Deflated Sharpe Ratio (DSR) & Selection-Bias Audit (80 trials)
      exp4: {
        trials: 80,
        topRets: [0.012, -0.004, 0.015, 0.008, -0.006, 0.011, 0.009, -0.003],
        obsSharpe: 1.45,
        luckThreshold: 1.28,
        dsrProb: 68.5,
      },
      // EXP 5: Shannon's Demon (50% Volatile Asset + 50% Cash Rebalanced vs 100% Hold)
      exp5: {
        assetPx: 100,
        holdEq: CAP,
        demonAsset: CAP * 0.5,
        demonCash: CAP * 0.5,
        rebalCount: 0,
        holdCurve: [CAP],
        demonCurve: [CAP],
      },
      // EXP 6: Volatility Targeting (10% Target Vol vs Static 100%)
      exp6: {
        staticEq: CAP, staticPeak: CAP, staticDd: 0,
        vtEq: CAP, vtPeak: CAP, vtDd: 0,
        curExposure: 0.85, realizedAnnVol: 14.2,
      },
      // EXP 7: Funding Rate Cash-and-Carry Arbitrage vs Spot Hold
      exp7: {
        spotEq: CAP, spotPeak: CAP, spotDd: 0,
        carryEq: CAP, carryPeak: CAP, carryDd: 0,
        curFunding8h: 0.011, negPeriods: 0, posPeriods: 0,
      },
      // EXP 8: Disposition Effect (Sell Winners +3%, Hold Losers -15% vs Cut -2%, Run +8%)
      exp8: {
        humanEq: CAP, humanWins: 0, humanLosses: 0, humanOpen: 0,
        discEq: CAP, discWins: 0, discLosses: 0, discOpen: 0,
      },
      // EXP 9: Missing the 10 Best Days (Stay Invested vs Panic Seller)
      exp9: {
        stayEq: CAP, panicEq: CAP, inCashWait: 0, missedBestDays: 0, panicExits: 0,
        stayCurve: [CAP], panicCurve: [CAP],
      },
      // EXP 10: Sequence of Returns Risk (Early Crash vs Late Crash vs 3-Year Cash Bucket)
      exp10: {
        year: 0,
        seqEarly: baseSeq,
        seqLate: [...baseSeq].reverse(),
        earlyBal: 5000000,
        lateBal: 5000000,
        bucketPort: 4100000,
        bucketCash: 900000, // 3 years x ฿300k/yr buffer
        earlyCurve: [5000000],
        lateCurve: [5000000],
        bucketCurve: [5000000],
      },
      // EXP 11: 4-Factor Equity Arena (Momentum, Quality, Value, Low-Vol)
      exp11: {
        mom: { name: "Momentum (หุ้นนำตลาด)", eq: CAP, peak: CAP, dd: 0 },
        qual: { name: "Quality (งบแกร่ง ROE สูง)", eq: CAP, peak: CAP, dd: 0 },
        val: { name: "Value (หุ้นถูก P/E ต่ำ)", eq: CAP, peak: CAP, dd: 0 },
        lowv: { name: "Low-Volatility (ผันผวนต่ำ)", eq: CAP, peak: CAP, dd: 0 },
      },
      // EXP 12: Black Swan Tail-Risk Hedging (-35% Crash Test)
      exp12: {
        crashesSurvived: 0,
        lastCrashNote: "กำลังรันสภาวะตลาดปกติ (กดปุ่มจำลองหงส์ดำ -35% เพื่อทดสอบทันทีได้)",
        unhedged: { name: "หุ้นล้วน 100% (ไม่กันความเสี่ยง)", eq: CAP, peak: CAP, dd: 0 },
        cash20: { name: "หุ้น 80% + เงินสด 20%", eq: CAP, peak: CAP, dd: 0 },
        gold20: { name: "หุ้น 80% + ทองคำ 20%", eq: CAP, peak: CAP, dd: 0 },
        tailPut: { name: "หุ้น 95% + Tail-Put Hedge 5%", eq: CAP, peak: CAP, dd: 0 },
      },
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return createInitialState();
      const p = JSON.parse(raw);
      if (!p || !p.exp1 || !p.exp12) return createInitialState();
      return p;
    } catch {
      return createInitialState();
    }
  }

  let st = loadState();
  let timer = null;

  function saveState() {
    try {
      ["holdCurve", "demonCurve"].forEach((k) => { if (st.exp5[k].length > 70) st.exp5[k] = st.exp5[k].slice(-70); });
      ["stayCurve", "panicCurve"].forEach((k) => { if (st.exp9[k].length > 70) st.exp9[k] = st.exp9[k].slice(-70); });
      if (st.exp4.topRets.length > 60) st.exp4.topRets = st.exp4.topRets.slice(-60);
      localStorage.setItem(LS_KEY, JSON.stringify(st));
    } catch {}
  }

  function triggerBlackSwanShock(dropPct = 0.35) {
    const e12 = st.exp12;
    e12.crashesSurvived++;
    e12.lastCrashNote = `เกิดวิกฤตหงส์ดำ (Black Swan -${Math.round(dropPct * 100)}%) ครั้งที่ ${e12.crashesSurvived}! สังเกตส่วนต่างความเสียหายและการฟื้นตัว`;

    // 1. Unhedged drops full -35%
    e12.unhedged.eq *= (1 - dropPct);
    // 2. 80/20 Cash drops -28%
    e12.cash20.eq *= (1 - dropPct * 0.8);
    // 3. 80/20 Gold: Gold jumps +9% during panic -> net ~ -26%
    e12.gold20.eq *= (0.8 * (1 - dropPct) + 0.2 * 1.09);
    // 4. 95% Equity + 5% OTM Put Tail Hedge (convex 5.8x payoff on 35% crash = +29% buffer!)
    e12.tailPut.eq *= (0.95 * (1 - dropPct) + 0.05 * 5.8);

    Object.values([e12.unhedged, e12.cash20, e12.gold20, e12.tailPut]).forEach((p) => {
      p.peak = Math.max(p.peak, p.eq);
      p.dd = Math.max(p.dd, ((p.peak - p.eq) / p.peak) * 100);
    });
  }

  function stepAll12Experiments() {
    st.ticks++;
    st.macroTimer--;
    if (st.macroTimer <= 0) {
      const phases = ["EXPANSION", "RATE_HIKE", "RECESSION", "BOOM"];
      st.macroPhase = phases[Math.floor(seededRand() * phases.length)];
      st.macroTimer = 14 + Math.floor(seededRand() * 10);
    }

    // Core return from real BTC hourly bars when available (deterministic fallback otherwise)
    const realRet = getRealBarReturn(st.ticks);
    let mktRet;
    if (realRet !== null) {
      mktRet = realRet;
    } else {
      const shockProb = seededRand();
      mktRet = randNorm() * st.mktVol + (st.macroPhase === "RECESSION" ? -0.0025 : st.macroPhase === "BOOM" ? 0.0038 : 0.0014);
      if (shockProb < 0.04) mktRet = -0.048;
      else if (shockProb > 0.96) mktRet = 0.052;
    }
    st.mktVol = Math.max(0.008, Math.min(0.042, st.mktVol * 0.82 + Math.abs(mktRet) * 0.35));
    st.mktPx = Math.max(20, st.mktPx * (1 + mktRet));
    st.mktRets.push(mktRet);
    if (st.mktRets.length > 30) st.mktRets.shift();

    // ---- EXP 1: Meta-Labeling (Primary vs Meta-Model Probability Kelly) ----
    {
      const e1 = st.exp1;
      const trueEdge = (seededRand() - 0.46) * 0.035;
      // Meta-model predicts probability with realistic ~68% calibration skill
      const metaProb = Math.max(0.15, Math.min(0.92, 0.50 + trueEdge * 8 + (seededRand() - 0.5) * 0.28));
      e1.lastProb = metaProb;
      e1.rawTrades++;
      const rawPnl = e1.rawEq * 0.25 * (trueEdge - 0.0008);
      e1.rawEq = Math.max(1000, e1.rawEq + rawPnl);
      if (rawPnl > 0) e1.rawWins++;

      if (metaProb >= 0.54) {
        e1.metaTrades++;
        const kellyFrac = Math.min(0.45, Math.max(0.08, (metaProb - 0.5) * 1.4));
        const metaPnl = e1.metaEq * kellyFrac * (trueEdge - 0.0006);
        e1.metaEq = Math.max(1000, e1.metaEq + metaPnl);
        if (metaPnl > 0) e1.metaWins++;
      } else {
        e1.filteredOut++;
      }
    }

    // ---- EXP 2: Triple-Barrier Method ----
    {
      const e2 = st.exp2;
      e2.openBar++;
      e2.openMove += randNorm() * st.mktVol + 0.0012;
      const upBar = st.mktVol * 2.0;
      const dnBar = -st.mktVol * 1.25;
      if (e2.openMove >= upBar || e2.openMove <= dnBar || e2.openBar >= 8) {
        if (e2.openMove >= upBar) e2.upperHits++;
        else if (e2.openMove <= dnBar) e2.lowerHits++;
        else e2.vertHits++;

        const tbRet = Math.max(dnBar, Math.min(upBar, e2.openMove));
        // Fixed hold stays longer and often gives back profit or drifts into deep loss
        const extraDrift = randNorm() * st.mktVol * 1.3;
        e2.tbEq = Math.max(1000, e2.tbEq * (1 + tbRet * 0.45 - 0.0004));
        e2.fixedEq = Math.max(1000, e2.fixedEq * (1 + (e2.openMove + extraDrift) * 0.45 - 0.0004));
        e2.openBar = 0;
        e2.openMove = 0;
      }
    }

    // ---- EXP 3: Multi-Armed Bandit (Thompson Sampling) ----
    {
      const e3 = st.exp3;
      // Arm true returns depend on current macroPhase!
      const armBias = {
        trend: st.macroPhase === "BOOM" || st.macroPhase === "EXPANSION" ? 0.0055 : -0.002,
        revert: st.macroPhase === "RATE_HIKE" ? 0.0048 : -0.0015,
        breakout: st.macroPhase === "BOOM" ? 0.0065 : -0.0025,
        carry: st.macroPhase === "RECESSION" ? 0.0038 : 0.0022,
      };
      // Sample posterior Beta mean + uncertainty bonus (Thompson Sampling approximation)
      const draws = e3.arms.map((arm) => {
        const mu = arm.a / (arm.a + arm.b);
        const sd = Math.sqrt((arm.a * arm.b) / (Math.pow(arm.a + arm.b, 2) * (arm.a + arm.b + 1)));
        return Math.max(0.05, mu + randNorm() * sd);
      });
      const sumD = draws.reduce((x, y) => x + y, 0);
      let banditRet = 0;
      let equalRet = 0;
      e3.arms.forEach((arm, idx) => {
        arm.w = draws[idx] / sumD;
        const r = (armBias[arm.id] || 0) + randNorm() * 0.009;
        arm.eq = Math.max(1000, arm.eq * (1 + r));
        // Decayed Bayesian update so bandit adapts quickly to regime shifts!
        arm.a = arm.a * 0.94 + (r > 0 ? 1 : 0);
        arm.b = arm.b * 0.94 + (r <= 0 ? 1 : 0);
        banditRet += arm.w * r;
        equalRet += 0.25 * r;
      });
      e3.banditEq = Math.max(1000, e3.banditEq * (1 + banditRet));
      e3.equalEq = Math.max(1000, e3.equalEq * (1 + equalRet));
    }

    // ---- EXP 4: Deflated Sharpe Ratio (DSR) — 1:1 Synced with Real Institutional Quant Engine ----
    {
      const e4 = st.exp4;
      const realDsr = window.ALINA_MARKET_BUS?.getInstitutional?.()?.dsr;
      const realDsrPct = realDsr && realDsr.dsr_prob != null ? Number(realDsr.dsr_prob) * 100 : Number(realDsr?.dsr_prob_pct);
      if (realDsr && Number.isFinite(realDsrPct)) {
        e4.trials = Number(realDsr.trials_n || 80);
        e4.obsSharpe = Number(Number(realDsr.sr ?? realDsr.observed_sharpe ?? 0).toFixed(2));
        e4.luckThreshold = Number(Number(realDsr.sr_benchmark ?? realDsr.luck_threshold_sharpe ?? 1.3).toFixed(2));
        e4.dsrProb = Number(realDsrPct.toFixed(1));
      } else {
        const r = realRet !== null ? realRet : (0.0035 + randNorm() * 0.011);
        e4.topRets.push(r);
        const n = e4.topRets.length;
        const mean = e4.topRets.reduce((a, b) => a + b, 0) / n;
        const variance = e4.topRets.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / Math.max(1, n - 1);
        const sd = Math.sqrt(variance) || 0.01;
        const sr = (mean / sd) * Math.sqrt(52);
        e4.obsSharpe = Number(sr.toFixed(2));
        const sr0 = Math.sqrt(2 * Math.log(e4.trials)) * 0.55;
        e4.luckThreshold = Number(sr0.toFixed(2));
        const z = ((sr - sr0) * Math.sqrt(Math.max(1, n - 1))) / Math.sqrt(Math.max(0.5, 1 + 0.5 * sr * sr));
        e4.dsrProb = Number((normCdf(z) * 100).toFixed(1));
      }
    }

    // ---- EXP 5: Shannon's Demon (Volatility Harvesting on Zero-Drift Oscillating Asset) ----
    {
      const e5 = st.exp5;
      const up = seededRand() < 0.5;
      const mult = up ? 1.14 : (1 / 1.14); // exact 1.000 geometric mean!
      e5.assetPx *= mult;
      e5.holdEq = CAP * (e5.assetPx / 100);
      e5.demonAsset *= mult;
      const totalD = e5.demonAsset + e5.demonCash;
      // Rebalance back to 50% / 50% (sells high, buys low automatically!)
      e5.demonAsset = totalD * 0.5;
      e5.demonCash = totalD * 0.5;
      e5.rebalCount++;
      e5.holdCurve.push(e5.holdEq);
      e5.demonCurve.push(totalD);
    }

    // ---- EXP 6: Volatility Targeting (10% Annualized Target Vol) ----
    {
      const e6 = st.exp6;
      const rArr = st.mktRets.slice(-10);
      const sd = Math.sqrt(rArr.reduce((s, x) => s + x * x, 0) / Math.max(1, rArr.length)) || 0.012;
      const annVol = sd * Math.sqrt(252) * 100;
      e6.realizedAnnVol = Number(annVol.toFixed(1));
      const expWeight = Math.max(0.25, Math.min(1.25, 12 / Math.max(6, annVol)));
      e6.curExposure = Number(expWeight.toFixed(2));

      e6.staticEq = Math.max(1000, e6.staticEq * (1 + mktRet));
      e6.vtEq = Math.max(1000, e6.vtEq * (1 + mktRet * expWeight + (1 - expWeight) * 0.00012));
      e6.staticPeak = Math.max(e6.staticPeak, e6.staticEq);
      e6.staticDd = Math.max(e6.staticDd, ((e6.staticPeak - e6.staticEq) / e6.staticPeak) * 100);
      e6.vtPeak = Math.max(e6.vtPeak, e6.vtEq);
      e6.vtDd = Math.max(e6.vtDd, ((e6.vtPeak - e6.vtEq) / e6.vtPeak) * 100);
    }

    // ---- EXP 7: Funding Rate Cash-and-Carry Arbitrage ----
    {
      const e7 = st.exp7;
      e7.spotEq = Math.max(1000, e7.spotEq * (1 + mktRet * 1.4));
      e7.spotPeak = Math.max(e7.spotPeak, e7.spotEq);
      e7.spotDd = Math.max(e7.spotDd, ((e7.spotPeak - e7.spotEq) / e7.spotPeak) * 100);

      // Funding is normally +0.01% per 8h (3x/day), flips negative when market crashes sharply
      const f8h = mktRet < -0.028 ? -0.00018 : (0.00011 + Math.max(0, mktRet) * 0.004);
      e7.curFunding8h = Number((f8h * 100).toFixed(3));
      if (f8h >= 0) e7.posPeriods++; else e7.negPeriods++;
      // 3 funding settlements per simulated day
      e7.carryEq = Math.max(1000, e7.carryEq * (1 + f8h * 6));
      e7.carryPeak = Math.max(e7.carryPeak, e7.carryEq);
      e7.carryDd = Math.max(e7.carryDd, ((e7.carryPeak - e7.carryEq) / e7.carryPeak) * 100);
    }

    // ---- EXP 8: Disposition Effect (Sell +3% / Hold -15% vs Cut -2% / Run +8%) ----
    {
      const e8 = st.exp8;
      const move = randNorm() * 0.026 + 0.0015;
      e8.humanOpen += move;
      e8.discOpen += move;

      if (e8.humanOpen >= 0.03 || e8.humanOpen <= -0.15) {
        const pnl = e8.humanEq * 0.45 * e8.humanOpen;
        e8.humanEq = Math.max(1000, e8.humanEq + pnl);
        if (pnl > 0) e8.humanWins++; else e8.humanLosses++;
        e8.humanOpen = 0;
      }
      if (e8.discOpen >= 0.08 || e8.discOpen <= -0.022) {
        const pnl = e8.discEq * 0.45 * e8.discOpen;
        e8.discEq = Math.max(1000, e8.discEq + pnl);
        if (pnl > 0) e8.discWins++; else e8.discLosses++;
        e8.discOpen = 0;
      }
    }

    // ---- EXP 9: Missing the 10 Best Days (Panic Market-Timing Trap) ----
    {
      const e9 = st.exp9;
      e9.stayEq = Math.max(1000, e9.stayEq * (1 + mktRet));
      if (e9.inCashWait > 0) {
        if (mktRet >= 0.025) e9.missedBestDays++;
        e9.inCashWait--;
      } else {
        e9.panicEq = Math.max(1000, e9.panicEq * (1 + mktRet));
        if (mktRet <= -0.026) {
          e9.inCashWait = 3; // Panics after big red day and sits in cash during rebound!
          e9.panicExits++;
        }
      }
      e9.stayCurve.push(e9.stayEq);
      e9.panicCurve.push(e9.panicEq);
    }

    // ---- EXP 10: Sequence of Returns Risk (20-Year Retirement Loop) ----
    {
      const e10 = st.exp10;
      if (e10.year < 20) {
        const rE = e10.seqEarly[e10.year];
        const rL = e10.seqLate[e10.year];
        const withdraw = 300000; // ฿25,000/month
        e10.earlyBal = Math.max(0, e10.earlyBal * (1 + rE) - withdraw);
        e10.lateBal = Math.max(0, e10.lateBal * (1 + rL) - withdraw);
        // 3-Year Cash Bucket Strategy: during crash years (rE < 0), withdraw from Cash Bucket instead of selling depressed stocks!
        e10.bucketPort = Math.max(0, e10.bucketPort * (1 + rE));
        e10.bucketCash *= 1.028; // bond/savings yield
        if (rE < 0 && e10.bucketCash >= withdraw) {
          e10.bucketCash -= withdraw;
        } else {
          e10.bucketPort = Math.max(0, e10.bucketPort - withdraw);
          // Refill bucket in strong up years
          if (rE > 0.12 && e10.bucketCash < 900000 && e10.bucketPort > 1200000) {
            const refill = Math.min(300000, 900000 - e10.bucketCash);
            e10.bucketPort -= refill;
            e10.bucketCash += refill;
          }
        }
        e10.earlyCurve.push(e10.earlyBal);
        e10.lateCurve.push(e10.lateBal);
        e10.bucketCurve.push(e10.bucketPort + e10.bucketCash);
        e10.year++;
      }
    }

    // ---- EXP 11: 4-Factor Equity Arena (Momentum / Quality / Value / Low-Vol) ----
    {
      const f = st.exp11;
      const m = st.macroPhase;
      const rMom = mktRet * 1.15 + (m === "BOOM" || m === "EXPANSION" ? 0.003 : -0.002) + randNorm() * 0.005;
      const rQual = mktRet * 0.85 + 0.0026 + randNorm() * 0.0035;
      const rVal = mktRet * 0.92 + (m === "RATE_HIKE" ? 0.0038 : 0.0008) + randNorm() * 0.0045;
      const rLowv = mktRet * 0.58 + 0.0022 + randNorm() * 0.0025;
      [[f.mom, rMom], [f.qual, rQual], [f.val, rVal], [f.lowv, rLowv]].forEach(([obj, r]) => {
        obj.eq = Math.max(1000, obj.eq * (1 + r));
        obj.peak = Math.max(obj.peak, obj.eq);
        obj.dd = Math.max(obj.dd, ((obj.peak - obj.eq) / obj.peak) * 100);
      });
    }

    // ---- EXP 12: Black Swan Tail-Risk Hedging ----
    {
      const e12 = st.exp12;
      if (st.ticks % 28 === 0) {
        triggerBlackSwanShock(0.35);
      } else {
        // Normal day drift (Tail-Put pays tiny insurance bleed ~0.04%/tick while market rises)
        const upDrift = Math.max(-0.025, mktRet + 0.0022);
        e12.unhedged.eq *= (1 + upDrift);
        e12.cash20.eq *= (1 + upDrift * 0.80 + 0.0001);
        e12.gold20.eq *= (1 + upDrift * 0.80 + (0.001 + randNorm() * 0.004) * 0.20);
        e12.tailPut.eq *= (1 + upDrift * 0.95 - 0.0005);
        [e12.unhedged, e12.cash20, e12.gold20, e12.tailPut].forEach((p) => {
          p.peak = Math.max(p.peak, p.eq);
          p.dd = Math.max(p.dd, ((p.peak - p.eq) / p.peak) * 100);
        });
      }
    }

    if (st.ticks % 2 === 0) saveState();
  }

  function drawMiniDualLine(canvasId, arrA, arrB, colA, colB, arrC = null, colC = null) {
    const cv = document.getElementById(canvasId);
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(220, cv.clientWidth || 320);
    const h = 110;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const all = [...arrA, ...arrB, ...(arrC || [])].filter(Number.isFinite);
    const minV = Math.min(...all) * 0.98;
    const maxV = Math.max(...all) * 1.02;
    const span = Math.max(1, maxV - minV);
    const pad = 10;
    const yAt = (v) => pad + (h - pad * 2) - ((v - minV) / span) * (h - pad * 2);

    const line = (arr, col, width, dash = []) => {
      if (!arr || arr.length < 2) return;
      ctx.save();
      ctx.strokeStyle = col; ctx.lineWidth = width; ctx.setLineDash(dash);
      ctx.beginPath();
      arr.forEach((v, i) => {
        const x = pad + (i / (arr.length - 1)) * (w - pad * 2);
        const y = yAt(v);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };
    line(arrA, colA, 2.2);
    line(arrB, colB, 1.9, [4, 3]);
    if (arrC) line(arrC, colC || "#38bdf8", 2.2);
  }

  function renderHomeCard() {
    const el = document.getElementById("quant12HomeCard");
    if (!el) return;
    const demonTotal = st.exp5.demonAsset + st.exp5.demonCash;
    el.innerHTML = `
      <div class="topbar-row" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
        <div>
          <div class="kicker">12 การทดลองระดับกองทุน &amp; จิตวิทยาการลงทุน · รันสดอัตโนมัติ</div>
          <div style="font-size:16px;font-weight:800">Meta-Labeling · Shannon's Demon · Thompson Bandit · ขายหมู-ถือดอย · หงส์ดำ -35%</div>
        </div>
        <button class="btn-primary" onclick="openAlinaExp12()">เปิดดูครบทั้ง 12 การทดลองสด →</button>
      </div>
      <div class="stat-grid-4">
        <div class="stat-cell"><span class="k">Meta-Labeling vs ปล่อยดิบ</span><strong class="up tabular">${fmtThb(st.exp1.metaEq)}</strong><span class="sub">คัดสัญญาณอ่อนทิ้ง ${st.exp1.filteredOut} ไม้ (เดิม ${fmtThb(st.exp1.rawEq)})</span></div>
        <div class="stat-cell"><span class="k">Shannon's Demon รีบาลานซ์</span><strong class="up tabular">${fmtThb(demonTotal)}</strong><span class="sub">ถือเฉยๆ ${fmtThb(st.exp5.holdEq)} · รีบาลานซ์ ${st.exp5.rebalCount} ครั้ง</span></div>
        <div class="stat-cell"><span class="k">ขายหมู-ถือดอย vs มีวินัย</span><strong class="dn tabular">${fmtThb(st.exp8.humanEq)}</strong><span class="sub">ฝั่งคัตไว+รันเทรนด์ <strong class="up">${fmtThb(st.exp8.discEq)}</strong></span></div>
        <div class="stat-cell"><span class="k">ตรวจจับฟลุค DSR (80 ตัว)</span><strong class="${st.exp4.dsrProb >= 80 ? "up" : "accent"} tabular">มั่นใจ ${st.exp4.dsrProb}%</strong><span class="sub">Sharpe ${st.exp4.obsSharpe} vs เกณฑ์ฟลุค ${st.exp4.luckThreshold}</span></div>
      </div>
    `;
  }

  function renderFullPage() {
    const root = document.getElementById("exp12FullRoot");
    if (!root) return;
    const g = st.activeGroup;
    const show = (grp) => g === "ALL" || g === grp;
    const demonTotal = st.exp5.demonAsset + st.exp5.demonCash;
    const bucketTotal = st.exp10.bucketPort + st.exp10.bucketCash;

    const factorRows = Object.values(st.exp11)
      .sort((a, b) => b.eq - a.eq)
      .map((f) => `<tr><td><strong>${esc(f.name)}</strong></td><td class="${f.eq >= CAP ? "up" : "dn"} tabular"><strong>${fmtThb(f.eq)}</strong> (${pctStr(f.eq)})</td><td class="dn tabular">-${f.dd.toFixed(1)}%</td></tr>`).join("");

    const swanRows = [st.exp12.tailPut, st.exp12.gold20, st.exp12.cash20, st.exp12.unhedged]
      .sort((a, b) => b.eq - a.eq)
      .map((p) => `<tr><td><strong>${esc(p.name)}</strong></td><td class="${p.eq >= CAP ? "up" : "dn"} tabular"><strong>${fmtThb(p.eq)}</strong> (${pctStr(p.eq)})</td><td class="dn tabular">-${p.dd.toFixed(1)}%</td></tr>`).join("");

    root.innerHTML = `
      <div class="card">
        <div class="topbar-row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">
          <div>
            <div class="kicker">ALINA 12-Experiment Institutional Quant &amp; Behavioral Lab · รอบที่ ${st.ticks} · ภาวะตลาด: ${st.macroPhase}</div>
            <div style="font-size:18px;font-weight:800">12 การทดลองสดระดับกองทุน &amp; เศรษฐศาสตร์พฤติกรรม (รันเองอัตโนมัติ)</div>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="icon-btn ${!st.fastMode ? "accent" : ""}" onclick="alinaExp12Speed(false)">สดจริง 1x</button>
            <button class="icon-btn ${st.fastMode ? "accent" : ""}" onclick="alinaExp12Speed(true)">เร่งดูผลเร็ว 10x</button>
            <button class="icon-btn" onclick="alinaExp12Pause()">${st.paused ? "▶ รันต่อ" : "⏸ พัก"}</button>
            <button class="icon-btn" onclick="alinaExp12Reset()">เริ่มใหม่</button>
          </div>
        </div>
        <div class="seg" style="flex-wrap:wrap">
          <button class="seg-btn ${g === "ALL" ? "act" : ""}" onclick="alinaExp12Filter('ALL')">ทั้งหมด 12 การทดลอง</button>
          <button class="seg-btn ${g === "quant" ? "act" : ""}" onclick="alinaExp12Filter('quant')">1–4 สมองบอท Quant</button>
          <button class="seg-btn ${g === "physics" ? "act" : ""}" onclick="alinaExp12Filter('physics')">5–7 ฟิสิกส์พอร์ต</button>
          <button class="seg-btn ${g === "behav" ? "act" : ""}" onclick="alinaExp12Filter('behav')">8–10 จิตวิทยามนุษย์</button>
          <button class="seg-btn ${g === "factor" ? "act" : ""}" onclick="alinaExp12Filter('factor')">11–12 ปัจจัย &amp; หงส์ดำ</button>
        </div>
      </div>

      ${show("quant") ? `
      <div class="grid-2" style="gap:12px;margin-bottom:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>1. Meta-Labeling (แยกทิศทางออกจากขนาดไม้)</span><span class="meta-inline">López de Prado</span></div>
          <div class="kv"><span>บอทปล่อยดิบทุกสัญญาณ (${st.exp1.rawTrades} ไม้)</span><strong class="${st.exp1.rawEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp1.rawEq)} (${pctStr(st.exp1.rawEq)})</strong></div>
          <div class="kv"><span>Meta-Model กรอง + ปรับลอต Kelly (${st.exp1.metaTrades} ไม้)</span><strong class="${st.exp1.metaEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp1.metaEq)} (${pctStr(st.exp1.metaEq)})</strong></div>
          <div class="sub" style="margin-top:6px">ความมั่นใจ Meta ล่าสุด <strong>${Math.round(st.exp1.lastProb * 100)}%</strong> · คัดสัญญาณหลอกทิ้งแล้ว <strong>${st.exp1.filteredOut} ไม้</strong> · Win Rate Meta ${st.exp1.metaTrades ? Math.round((st.exp1.metaWins / st.exp1.metaTrades) * 100) : 0}% vs ดิบ ${st.exp1.rawTrades ? Math.round((st.exp1.rawWins / st.exp1.rawTrades) * 100) : 0}%</div>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>2. Triple-Barrier Method (3 กำแพงปิดไม้)</span><span class="meta-inline">TP · SL · หมดเวลา</span></div>
          <div class="kv"><span>ถือแบบปล่อยไหลไม่ตั้ง Time Stop</span><strong class="${st.exp2.fixedEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp2.fixedEq)} (${pctStr(st.exp2.fixedEq)})</strong></div>
          <div class="kv"><span>Triple-Barrier (TP บน / SL ล่าง / ปิดเมื่อหมดเวลา)</span><strong class="${st.exp2.tbEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp2.tbEq)} (${pctStr(st.exp2.tbEq)})</strong></div>
          <div class="sub" style="margin-top:6px">ชนกำแพงบน (TP) <strong class="up">${st.exp2.upperHits}</strong> · ชนล่าง (SL) <strong class="dn">${st.exp2.lowerHits}</strong> · หมดเวลาถือ (Time Stop) <strong>${st.exp2.vertHits}</strong> ครั้ง</div>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>3. Multi-Armed Bandit (Thompson Sampling)</span><span class="meta-inline">โยกเงินให้กลยุทธ์ที่กำลังมา</span></div>
          <div class="kv"><span>แบ่งเงินเท่ากัน 25%×4 ตลอดกาล</span><strong class="${st.exp3.equalEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp3.equalEq)} (${pctStr(st.exp3.equalEq)})</strong></div>
          <div class="kv"><span>Thompson Sampling โยกเงินอัตโนมัติ</span><strong class="${st.exp3.banditEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp3.banditEq)} (${pctStr(st.exp3.banditEq)})</strong></div>
          <div style="margin-top:6px">${st.exp3.arms.map((a) => `<div style="display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:3px"><span style="width:68px">${a.name}</span><div style="flex:1;height:6px;background:var(--bg2);border-radius:3px;overflow:hidden"><div style="width:${Math.round(a.w * 100)}%;height:100%;background:#38bdf8"></div></div><span class="tabular" style="width:36px;text-align:right">${Math.round(a.w * 100)}%</span></div>`).join("")}</div>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>4. ตัวจับผิดสูตรฟลุค (Deflated Sharpe Ratio)</span><span class="meta-inline">ทดสอบพร้อมกัน ${st.exp4.trials} บอท</span></div>
          <div class="kv"><span>Sharpe ที่วัดได้ของบอทอันดับ 1</span><strong class="tabular">${st.exp4.obsSharpe}</strong></div>
          <div class="kv"><span>เกณฑ์ขั้นต่ำที่เกิดจากดวงล้วนๆ (80 ตัว)</span><strong class="tabular">${st.exp4.luckThreshold}</strong></div>
          <div class="kv"><span>โอกาสที่เก่งจริงไม่ใช่ฟลุค (DSR)</span><strong class="${st.exp4.dsrProb >= 90 ? "up" : st.exp4.dsrProb >= 60 ? "accent" : "dn"} tabular">${st.exp4.dsrProb}%</strong></div>
          <div class="sub" style="margin-top:6px">${st.exp4.dsrProb >= 90 ? "✓ ผ่านเกณฑ์สถิติเข้มงวด (>90%) มีขอบกำไรจริง" : "⚠ ยังต่ำกว่า 90% — มีโอกาสที่อันดับ 1 ตอนนี้เกิดจากดวงชั่วคราว ต้องเก็บตัวอย่างเพิ่ม"}</div>
        </div>
      </div>` : ""}

      ${show("physics") ? `
      <div class="grid-2" style="gap:12px;margin-bottom:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>5. Shannon's Demon (กำไรจากความผันผวน)</span><span class="meta-inline">เขียว = รีบาลานซ์ 50/50 · เทา = ถือ 100%</span></div>
          <div class="kv"><span>ถือสินทรัพย์ 100% เฉยๆ (ราคาตอนนี้ ${st.exp5.assetPx.toFixed(1)})</span><strong class="${st.exp5.holdEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp5.holdEq)} (${pctStr(st.exp5.holdEq)})</strong></div>
          <div class="kv"><span>Shannon's Demon 50% สินทรัพย์ + 50% เงินสด</span><strong class="up tabular">${fmtThb(demonTotal)} (${pctStr(demonTotal)})</strong></div>
          <canvas id="exp5Canvas" style="width:100%;height:110px;display:block;margin-top:6px"></canvas>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>6. Volatility Targeting (คุมผันผวน 12%/ปี)</span><span class="meta-inline">ปรับน้ำหนักอัตโนมัติ</span></div>
          <div class="kv"><span>ถือ 100% คงที่ทุกสภาพตลาด</span><strong class="${st.exp6.staticEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp6.staticEq)} · DD -${st.exp6.staticDd.toFixed(1)}%</strong></div>
          <div class="kv"><span>Vol-Target (ตอนนี้ถือนำหนัก ${Math.round(st.exp6.curExposure * 100)}%)</span><strong class="${st.exp6.vtEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp6.vtEq)} · DD -${st.exp6.vtDd.toFixed(1)}%</strong></div>
          <div class="sub" style="margin-top:6px">ความผันผวนตลาดล่าสุด <strong>${st.exp6.realizedAnnVol}%/ปี</strong> — พอตลาดผันผวนพุ่ง ระบบลดขนาดพอร์ตอัตโนมัติเพื่อกันยุบหนัก</div>

          <div class="clean-section-title" style="margin-top:12px"><span>7. Cash-and-Carry Funding Rate Arbitrage</span></div>
          <div class="kv"><span>ถือ Spot ตรงๆ (รับความผันผวนเต็ม)</span><strong class="${st.exp7.spotEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp7.spotEq)} · DD -${st.exp7.spotDd.toFixed(1)}%</strong></div>
          <div class="kv"><span>Spot + Short Perp กิน Funding (${st.exp7.curFunding8h}%/8ชม.)</span><strong class="up tabular">${fmtThb(st.exp7.carryEq)} · DD -${st.exp7.carryDd.toFixed(2)}%</strong></div>
          <div class="sub">ช่วง Funding บวก ${st.exp7.posPeriods} รอบ · ติดลบตอนตลาดแพนิก ${st.exp7.negPeriods} รอบ</div>
        </div>
      </div>` : ""}

      ${show("behav") ? `
      <div class="grid-2" style="gap:12px;margin-bottom:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>8. Disposition Effect ("ขายหมูเร็ว ถือดอยยาว")</span><span class="meta-inline">Shefrin &amp; Statman</span></div>
          <div class="kv"><span>นิสัยมนุษย์ (กำไร +3% รีบขาย · ลบ -15% ทนถือ)</span><strong class="${st.exp8.humanEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp8.humanEq)} (ชนะ ${st.exp8.humanWins}/แพ้ ${st.exp8.humanLosses})</strong></div>
          <div class="kv"><span>วินัยกลับด้าน (คัตไว -2% · ปล่อยวิ่ง +8%)</span><strong class="${st.exp8.discEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp8.discEq)} (ชนะ ${st.exp8.discWins}/แพ้ ${st.exp8.discLosses})</strong></div>
          <div class="sub" style="margin-top:6px">สังเกตกับดัก: นิสัยมนุษย์มี Win Rate สูงกว่า แต่แพ้ทีเดียวพังหมด ส่วนคนคัตไว Win Rate ต่ำกว่าแต่พอร์ตโตกว่าชัดเจน!</div>

          <div class="clean-section-title" style="margin-top:12px"><span>9. พลาดวันที่ขึ้นแรงสุด 10 วัน (Panic Timing)</span></div>
          <div class="kv"><span>ถือยาวไม่ตื่นตูม (Stay Invested)</span><strong class="${st.exp9.stayEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp9.stayEq)} (${pctStr(st.exp9.stayEq)})</strong></div>
          <div class="kv"><span>ตกใจขายหนีตอนร่วงแล้วค่อยเข้าใหม่ (${st.exp9.panicExits} ครั้ง)</span><strong class="${st.exp9.panicEq >= CAP ? "up" : "dn"} tabular">${fmtThb(st.exp9.panicEq)} (พลาดวันเด้งแรง ${st.exp9.missedBestDays} วัน)</strong></div>
          <canvas id="exp9Canvas" style="width:100%;height:110px;display:block;margin-top:6px"></canvas>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>10. ความเสี่ยงลำดับผลตอบแทนวัยเกษียณ (20 ปี)</span><span class="meta-inline">ปีที่ ${st.exp10.year}/20 · ถอน ฿25k/ด.</span></div>
          <div class="sub" style="margin-bottom:6px">ทั้ง 3 คนเริ่มที่ <strong>฿5,000,000</strong> และได้ผลตอบแทนเฉลี่ย 20 ปี <strong>เท่ากันเป๊ะ</strong> แต่ต่างกันแค่ "ปีที่เจอตลาดตก":</div>
          <div class="kv"><span>คน A: เจอตลาดตกตั้งแต่ปีที่ 1–2 (แดงประ)</span><strong class="${st.exp10.earlyBal > 1500000 ? "up" : "dn"} tabular">${fmtThb(st.exp10.earlyBal)}</strong></div>
          <div class="kv"><span>คน B: เจอตลาดตกตอนปีท้ายๆ (เขียว)</span><strong class="up tabular">${fmtThb(st.exp10.lateBal)}</strong></div>
          <div class="kv"><span>คน C: เจอตกปีแรกเหมือนกัน แต่มีถังเงินสด 3 ปีกันชน (ฟ้า)</span><strong class="accent tabular">${fmtThb(bucketTotal)}</strong></div>
          <canvas id="exp10Canvas" style="width:100%;height:110px;display:block;margin-top:8px"></canvas>
          <div class="sub" style="margin-top:6px">บทเรียน: การแยกถังเงินสด/พันธบัตร 3 ปีไว้กินยามตลาดตก ช่วยไม่ให้ต้องขายหุ้นขาดทุนตอนเกษียณ!</div>
        </div>
      </div>` : ""}

      ${show("factor") ? `
      <div class="grid-2" style="gap:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>11. สนามแข่ง 4 ปัจจัยหุ้นโลก (Factor Investing)</span><span class="meta-inline">ภาวะตอนนี้: ${st.macroPhase}</span></div>
          <div class="table-wrap"><table class="data-tbl"><thead><tr><th>ปัจจัยหุ้นวิชาการ</th><th>มูลค่าพอร์ต</th><th>ยุบหนักสุด</th></tr></thead><tbody>${factorRows}</tbody></table></div>
          <div class="sub" style="margin-top:6px">สังเกต: Low-Volatility และ Quality ยุบน้อยกว่ามากยามตลาดถดถอย ขณะที่ Momentum นำแรงช่วงตลาดขาขึ้น</div>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title">
            <span>12. ทดลองกันหงส์ดำ (Black Swan -35%)</span>
            <button class="icon-btn accent" onclick="alinaTriggerBlackSwanNow()">⚡ จำลองหงส์ดำร่วง -35% ทันที</button>
          </div>
          <div class="sub" style="margin-bottom:8px">${esc(st.exp12.lastCrashNote)}</div>
          <div class="table-wrap"><table class="data-tbl"><thead><tr><th>สูตรป้องกันวิกฤต</th><th>มูลค่าพอร์ต</th><th>ยุบหนักสุด</th></tr></thead><tbody>${swanRows}</tbody></table></div>
        </div>
      </div>` : ""}
    `;

    if (show("physics")) drawMiniDualLine("exp5Canvas", st.exp5.demonCurve, st.exp5.holdCurve, "#34d399", "#94a3b8");
    if (show("behav")) {
      drawMiniDualLine("exp9Canvas", st.exp9.stayCurve, st.exp9.panicCurve, "#34d399", "#fb7185");
      drawMiniDualLine("exp10Canvas", st.exp10.lateCurve, st.exp10.earlyCurve, "#34d399", "#fb7185", st.exp10.bucketCurve, "#38bdf8");
    }
  }

  function tick() {
    if (st.paused) return;
    stepAll12Experiments();
    const card = document.getElementById("quant12HomeCard");
    if (card && card.offsetParent !== null) renderHomeCard();
    if (document.getElementById("page-exp12")?.classList.contains("active")) renderFullPage();
  }

  function startLoop() {
    if (timer) clearInterval(timer);
    timer = setInterval(tick, st.fastMode ? 420 : 2600);
  }

  window.renderAlinaExp12Card = renderHomeCard;
  window.openAlinaExp12 = function () {
    if (typeof switchTab === "function") switchTab("exp12");
    setTimeout(renderFullPage, 20);
  };
  window.renderAlinaExp12Full = renderFullPage;
  window.alinaExp12Filter = function (grp) { st.activeGroup = grp; renderFullPage(); };
  window.alinaExp12Speed = function (fast) {
    st.fastMode = !!fast; st.paused = false; saveState(); startLoop();
    renderHomeCard(); renderFullPage();
    if (typeof showToast === "function") showToast(fast ? "เร่งดูทั้ง 12 การทดลองเร็ว 10x แล้ว!" : "สลับกลับโหมดรันสดปกติ 1x");
  };
  window.alinaExp12Pause = function () { st.paused = !st.paused; saveState(); renderHomeCard(); renderFullPage(); };
  window.alinaExp12Reset = function () {
    st = createInitialState();
    for (let i = 0; i < 16; i++) stepAll12Experiments();
    saveState();
    renderHomeCard(); renderFullPage();
    if (typeof showToast === "function") showToast("เริ่มรอบใหม่ทั้ง 12 การทดลองแล้ว");
  };
  window.alinaTriggerBlackSwanNow = function () {
    triggerBlackSwanShock(0.35);
    saveState();
    renderHomeCard(); renderFullPage();
    if (typeof showToast === "function") showToast("⚡ จำลองวิกฤตหงส์ดำ -35% แล้ว! ดูการรอดของแต่ละพอร์ตได้เลย");
  };

  function boot() {
    if (st.ticks < 14) {
      for (let i = 0; i < 16; i++) stepAll12Experiments();
      saveState();
    }
    if (window.ALINA_MARKET_BUS && typeof window.ALINA_MARKET_BUS.subscribe === "function") {
      window.ALINA_MARKET_BUS.subscribe(() => {
        const realDsr = window.ALINA_MARKET_BUS?.getInstitutional?.()?.dsr;
        const realDsrPct = realDsr && realDsr.dsr_prob != null ? Number(realDsr.dsr_prob) * 100 : Number(realDsr?.dsr_prob_pct);
        if (realDsr && Number.isFinite(realDsrPct)) {
          st.exp4.trials = Number(realDsr.trials_n || 80);
          st.exp4.obsSharpe = Number(Number(realDsr.sr ?? realDsr.observed_sharpe ?? 0).toFixed(2));
          st.exp4.luckThreshold = Number(Number(realDsr.sr_benchmark ?? realDsr.luck_threshold_sharpe ?? 1.3).toFixed(2));
          st.exp4.dsrProb = Number(realDsrPct.toFixed(1));
          const card = document.getElementById("quant12HomeCard");
          if (card && card.offsetParent !== null) renderHomeCard();
          if (document.getElementById("page-exp12")?.classList.contains("active")) renderFullPage();
        }
      });
    }
    renderHomeCard();
    startLoop();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
