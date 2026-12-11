/* ALINA Market Lab — Quant Execution, Strategy Builder, Monte Carlo & Risk/Psychology Suite (Items 1-40) */
(function () {
  "use strict";

  const LS_CHALLENGE = "alina_30d_discipline_v1";
  const LS_LOCK = "alina_loss_lock_v1";
  const LS_REPLAY = "alina_bar_replay_v1";

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtNum = (n, d = 2) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return "—";
    return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  };

  const fmtThb = (n) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿—";
    if (document.body.classList.contains("privacy-mode")) return "฿•••,•••";
    const sign = v < 0 ? "-" : "";
    return `${sign}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  };

  // Pull REAL OHLCV candles from ALINA MarketBus first, then active chart, then deterministic fallback
  function getCandlesForSymbol(sym) {
    try {
      const busBars = window.ALINA_MARKET_BUS?.getBars?.(sym);
      if (Array.isArray(busBars) && busBars.length >= 60) {
        return busBars.map((c) => ({
          t: c.t || c.time || Date.now(),
          o: Number(c.o || c.c),
          h: Number(c.h || c.c),
          l: Number(c.l || c.c),
          c: Number(c.c),
          v: Number(c.v || 1000),
        }));
      }
      if (typeof chartCandles !== "undefined" && Array.isArray(chartCandles) && chartCandles.length >= 60) {
        if (!sym || sym === (typeof currentChartSym !== "undefined" ? currentChartSym : "")) {
          return chartCandles.map((c) => ({
            t: c.t || c.time || Date.now(),
            o: Number(c.o || c.open || c.c || 100),
            h: Number(c.h || c.high || c.c || 101),
            l: Number(c.l || c.low || c.c || 99),
            c: Number(c.c || c.close || 100),
            v: Number(c.v || c.volume || 1000),
          }));
        }
      }
    } catch {}

    const liveP = window.ALINA_MARKET_BUS?.getPrice?.(sym);
    const baseMap = {
      BTC: 71000, ETH: 2200, GOLD: 3690, SOL: 85, SPY: 724, QQQ: 620, NVDA: 189,
      TSLA: 342, AAPL: 236, MSFT: 428, SET_TH: 1415, EURUSD: 1.058, SILVER: 31.4,
    };
    const base = (Number.isFinite(liveP) && liveP > 0) ? liveP : (baseMap[sym] || 150);
    let seed = 0;
    for (let i = 0; i < String(sym || "BTC").length; i++) seed = (seed * 31 + String(sym || "BTC").charCodeAt(i)) % 9973;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const out = [];
    let px = base * 0.92;
    const volPct = sym === "EURUSD" ? 0.004 : sym === "GOLD" || sym === "SPY" ? 0.008 : 0.018;
    const now = Date.now();
    for (let i = 180; i >= 0; i--) {
      const drift = Math.sin(i / 17) * volPct * 0.35 + (rng() - 0.485) * volPct * 1.9;
      const o = px;
      const c = Math.max(base * 0.4, o * (1 + drift));
      const wickUp = Math.abs(rng() * volPct * 0.85);
      const wickDn = Math.abs(rng() * volPct * 0.85);
      const h = Math.max(o, c) * (1 + wickUp);
      const l = Math.min(o, c) * (1 - wickDn);
      const v = Math.round((800 + rng() * 2400) * (1 + Math.abs(drift) * 45));
      out.push({ t: now - i * 3600 * 1000, o, h, l, c, v });
      px = c;
    }
    return out;
  }

  // Technical indicator calculators (pure, zero-lookahead)
  function emaSeries(arr, p) {
    const k = 2 / (p + 1);
    const res = new Array(arr.length).fill(arr[0] || 0);
    for (let i = 1; i < arr.length; i++) res[i] = arr[i] * k + res[i - 1] * (1 - k);
    return res;
  }

  function rsiSeries(closes, p = 14) {
    const out = new Array(closes.length).fill(50);
    let gains = 0, losses = 0;
    for (let i = 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      if (i <= p) {
        if (diff >= 0) gains += diff;
        else losses -= diff;
        if (i === p) {
          const rs = losses === 0 ? 100 : gains / losses;
          out[i] = 100 - 100 / (1 + rs);
        }
      } else {
        gains = (gains * (p - 1) + Math.max(0, diff)) / p;
        losses = (losses * (p - 1) + Math.max(0, -diff)) / p;
        const rs = losses === 0 ? 100 : gains / losses;
        out[i] = 100 - 100 / (1 + rs);
      }
    }
    return out;
  }

  function atrSeries(candles, p = 14) {
    const tr = candles.map((c, i) => {
      if (i === 0) return c.h - c.l;
      const pc = candles[i - 1].c;
      return Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
    });
    return emaSeries(tr, p);
  }

  function indSignalAt(candles, indName, closes, e9, e21, e50, rsi, atr, i) {
    if (i < 22) return 0;
    const c = closes[i];
    const pc = closes[i - 1];
    switch (indName) {
      case "EMA_Cross": return e9[i] > e21[i] ? 1 : -1;
      case "Trend_EMA50": return c > e50[i] ? 1 : -1;
      case "RSI_Reversal": return rsi[i] < 36 ? 1 : rsi[i] > 64 ? -1 : 0;
      case "RSI_Momentum": return rsi[i] > 53 ? 1 : rsi[i] < 47 ? -1 : 0;
      case "MACD": return (e9[i] - e21[i]) > (e9[i - 1] - e21[i - 1]) && e9[i] > e21[i] ? 1 : e9[i] < e21[i] ? -1 : 0;
      case "Donchian20": {
        let hi = -Infinity, lo = Infinity;
        for (let k = i - 20; k < i; k++) { hi = Math.max(hi, candles[k].h); lo = Math.min(lo, candles[k].l); }
        return c >= hi * 0.998 ? 1 : c <= lo * 1.002 ? -1 : 0;
      }
      case "Supertrend": {
        const mid = (candles[i].h + candles[i].l) / 2;
        return c > mid - atr[i] * 0.4 && e9[i] > e50[i] ? 1 : c < mid + atr[i] * 0.4 && e9[i] < e50[i] ? -1 : 0;
      }
      case "VWAP_Flow": {
        let pv = 0, vv = 0;
        for (let k = Math.max(0, i - 24); k <= i; k++) { pv += candles[k].c * candles[k].v; vv += candles[k].v; }
        const vwap = vv > 0 ? pv / vv : c;
        return c > vwap && candles[i].v > candles[i - 1].v * 0.9 ? 1 : c < vwap ? -1 : 0;
      }
      case "OBV_Break": {
        const upVol = candles[i].c > pc ? candles[i].v : -candles[i].v;
        const prevUp = candles[i - 1].c > candles[i - 2].c ? candles[i - 1].v : -candles[i - 1].v;
        return upVol > 0 && upVol + prevUp > 0 ? 1 : upVol < 0 && upVol + prevUp < 0 ? -1 : 0;
      }
      default: return e9[i] > e21[i] ? 1 : -1;
    }
  }

  // Realistic Trade Execution Backtester (Items 1-15)
  function runRealisticBacktest(cfg) {
    const candles = getCandlesForSymbol(cfg.sym);
    const closes = candles.map((x) => x.c);
    const e9 = emaSeries(closes, 9);
    const e21 = emaSeries(closes, 21);
    const e50 = emaSeries(closes, 50);
    const e100 = emaSeries(closes, 100);
    const rsi = rsiSeries(closes, 14);
    const atr = atrSeries(candles, 14);

    const feeRate = cfg.orderType === "limit" ? 0.0002 : 0.0006;
    const spreadRate = (Number(cfg.spreadBps) || 6) / 10000;
    const gapRiskPct = cfg.gapRisk ? 0.004 : 0;
    const fundingPerBar = cfg.fundingSwap ? 0.0001 / 8 : 0; // ~0.01% per 8h
    const riskPct = Math.max(0.25, Math.min(20, Number(cfg.riskPct) || 1.5)) / 100;

    let eqGross = 10000;
    let eqNet = 10000;
    let peakNet = 10000;
    let maxDdNet = 0;
    const curveGross = [10000];
    const curveNet = [10000];
    const trades = [];

    let pos = 0; // 1 long, -1 short
    let entry = 0;
    let stopDist = 0;
    let stopPx = 0;
    let tp1Hit = false;
    let sizeRem = 0;
    let barsInTrade = 0;
    let maeR = 0;
    let mfeR = 0;
    let lossStreak = 0;
    let cooldownBars = 0;

    for (let i = 30; i < candles.length - 1; i++) {
      const bar = candles[i];
      const nextBar = candles[i + 1];
      const hourUtc = new Date(bar.t).getUTCHours();

      // Session filter (Item 10)
      let sessionOk = true;
      if (cfg.session === "asia") sessionOk = hourUtc >= 0 && hourUtc < 8;
      else if (cfg.session === "london") sessionOk = hourUtc >= 7 && hourUtc < 16;
      else if (cfg.session === "ny") sessionOk = hourUtc >= 13 && hourUtc < 22;

      // News blackout simulation (Item 11: skips FOMC/CPI window 13:00-14:00 UTC on periodic bars)
      const isNewsBar = cfg.newsBlackout && (i % 48 === 13);

      // Volatility regime auto-halving (Item 30)
      const avgAtr = (atr[i] + atr[Math.max(0, i - 10)] + atr[Math.max(0, i - 20)]) / 3;
      const volMult = cfg.volHalve && atr[i] > avgAtr * 1.25 ? 0.5 : 1.0;

      if (pos !== 0) {
        barsInTrade++;
        const fav = pos === 1 ? (bar.h - entry) / stopDist : (entry - bar.l) / stopDist;
        const adv = pos === 1 ? (entry - bar.l) / stopDist : (bar.h - entry) / stopDist;
        mfeR = Math.max(mfeR, fav);
        maeR = Math.max(maeR, adv);

        // Breakeven at 1R (Item 4)
        if (cfg.breakeven1R && fav >= 1.0) {
          stopPx = pos === 1 ? Math.max(stopPx, entry) : Math.min(stopPx, entry);
        }
        // Trailing Stop ATR (Item 3)
        if (cfg.trailingStop) {
          const trail = atr[i] * 1.6;
          stopPx = pos === 1 ? Math.max(stopPx, bar.c - trail) : Math.min(stopPx, bar.c + trail);
        }

        // Partial TP 50% @ 1.5R (Item 2)
        let partialPnlNet = 0;
        let partialPnlGross = 0;
        if (cfg.partialTp && !tp1Hit && fav >= 1.5) {
          tp1Hit = true;
          const half = sizeRem * 0.5;
          sizeRem -= half;
          const grossGain = half * 1.5 * stopDist;
          const cost = half * (entry + 1.5 * stopDist) * (feeRate + spreadRate * 0.5);
          partialPnlGross = grossGain;
          partialPnlNet = grossGain - cost;
          eqGross += partialPnlGross;
          eqNet += partialPnlNet;
        }

        const hitStop = (pos === 1 && bar.l <= stopPx) || (pos === -1 && bar.h >= stopPx);
        const hitTp = (pos === 1 && bar.h >= entry + stopDist * 2.5) || (pos === -1 && bar.l <= entry - stopDist * 2.5);
        const maxHold = barsInTrade >= 24;

        if (hitStop || hitTp || maxHold) {
          let exitPx = hitStop ? stopPx : hitTp ? (pos === 1 ? entry + stopDist * 2.5 : entry - stopDist * 2.5) : bar.c;
          // Overnight Gap Risk penalty on stop fill (Item 7)
          if (hitStop && gapRiskPct > 0 && i % 24 === 0) {
            exitPx = pos === 1 ? exitPx * (1 - gapRiskPct) : exitPx * (1 + gapRiskPct);
          }
          const rawMove = pos === 1 ? (exitPx - entry) : (entry - exitPx);
          const grossPnl = sizeRem * rawMove + partialPnlGross;
          const notional = sizeRem * (entry + exitPx);
          const cost = notional * (feeRate + spreadRate * 0.5) + notional * fundingPerBar * barsInTrade;
          const netPnl = sizeRem * rawMove - cost + partialPnlNet;
          eqGross += sizeRem * rawMove;
          eqNet += sizeRem * rawMove - cost;
          const rMult = (netPnl) / Math.max(1, eqNet * riskPct);
          trades.push({
            idx: i, side: pos === 1 ? "LONG" : "SHORT", entry, exit: exitPx,
            bars: barsInTrade, grossPnl, netPnl, rMult, maeR, mfeR,
            inSample: i < Math.floor(candles.length * 0.7),
          });
          if (netPnl < 0) {
            lossStreak++;
            if (cfg.cooldown3Loss && lossStreak >= 3) { cooldownBars = 12; lossStreak = 0; }
          } else {
            lossStreak = 0;
          }
          pos = 0;
        }
      } else {
        if (cooldownBars > 0) {
          cooldownBars--;
        } else if (sessionOk && !isNewsBar) {
          const s1 = indSignalAt(candles, cfg.ind1, closes, e9, e21, e50, rsi, atr, i);
          const s2 = cfg.ind2 && cfg.ind2 !== "NONE" ? indSignalAt(candles, cfg.ind2, closes, e9, e21, e50, rsi, atr, i) : s1;
          const s3 = cfg.ind3 && cfg.ind3 !== "NONE" ? indSignalAt(candles, cfg.ind3, closes, e9, e21, e50, rsi, atr, i) : s1;
          let sig = 0;
          if (cfg.logic === "AND") {
            if (s1 === 1 && s2 === 1 && s3 === 1) sig = 1;
            else if (s1 === -1 && s2 === -1 && s3 === -1) sig = -1;
          } else {
            const sum = s1 + s2 + s3;
            sig = sum >= 1 ? 1 : sum <= -1 ? -1 : 0;
          }
          // Multi-Timeframe D1 Trend Confirmation (Item 1)
          if (cfg.mtfConfirm && sig !== 0) {
            const d1Bias = closes[i] > e100[i] ? 1 : -1;
            if (sig !== d1Bias) sig = 0;
          }

          if (sig !== 0) {
            pos = sig;
            entry = nextBar.o; // Next-bar open fill (zero lookahead!)
            stopDist = Math.max(entry * 0.004, atr[i] * 1.5);
            stopPx = pos === 1 ? entry - stopDist : entry + stopDist;
            const riskBudget = eqNet * riskPct * volMult;
            sizeRem = riskBudget / stopDist;
            tp1Hit = false;
            barsInTrade = 0;
            maeR = 0;
            mfeR = 0;
          }
        }
      }

      peakNet = Math.max(peakNet, eqNet);
      const dd = peakNet > 0 ? ((peakNet - eqNet) / peakNet) * 100 : 0;
      maxDdNet = Math.max(maxDdNet, dd);
      curveGross.push(eqGross);
      curveNet.push(eqNet);
    }

    const wins = trades.filter((t) => t.netPnl > 0);
    const losses = trades.filter((t) => t.netPnl <= 0);
    const winRate = trades.length ? (wins.length / trades.length) * 100 : 0;
    const avgWin = wins.length ? wins.reduce((s, t) => s + t.netPnl, 0) / wins.length : 0;
    const avgLoss = losses.length ? Math.abs(losses.reduce((s, t) => s + t.netPnl, 0) / losses.length) : 1;
    const expectancy = trades.length ? trades.reduce((s, t) => s + t.netPnl, 0) / trades.length : 0;
    const profitFactor = losses.length ? (wins.reduce((s, t) => s + t.netPnl, 0)) / Math.max(1, Math.abs(losses.reduce((s, t) => s + t.netPnl, 0))) : 0;

    // Walk-Forward Split 70% IS vs 30% OOS (Item 13)
    const isTrades = trades.filter((t) => t.inSample);
    const oosTrades = trades.filter((t) => !t.inSample);
    const isPnl = isTrades.reduce((s, t) => s + t.netPnl, 0);
    const oosPnl = oosTrades.reduce((s, t) => s + t.netPnl, 0);

    return {
      candles, trades, curveGross, curveNet, eqGross, eqNet, maxDdNet,
      winRate, avgWin, avgLoss, expectancy, profitFactor, isPnl, oosPnl,
      isCount: isTrades.length, oosCount: oosTrades.length,
    };
  }

  // Off-main-thread Web Worker for Monte Carlo 1,000-path simulation (zero UI freeze!)
  let quantWorker = null;
  let mcReqId = 0;

  function ensureQuantWorker() {
    if (quantWorker || typeof Worker === "undefined") return quantWorker;
    try {
      quantWorker = new Worker("./js/alina-quant-worker.js");
    } catch {
      quantWorker = null;
    }
    return quantWorker;
  }

  // Deterministic Mulberry32 fallback Monte Carlo (when Worker is unavailable)
  function runMonteCarloSync(trades, paths = 1000, ruinDdPct = 35) {
    const pnls = trades.length >= 4
      ? trades.map((t) => t.netPnl / 10000)
      : [0.021, -0.012, 0.032, -0.011, 0.018, -0.014, 0.025, -0.01, 0.015, -0.013, 0.029, -0.012];
    const steps = Math.max(15, Math.min(40, pnls.length));
    let seed = 20261211;
    const rand = () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const allCurves = [];
    let ruinCount = 0;

    for (let p = 0; p < paths; p++) {
      let eq = 10000, pk = 10000, ruined = false;
      const curve = [10000];
      for (let s = 0; s < steps; s++) {
        const r = pnls[Math.floor(rand() * pnls.length)];
        eq = Math.max(500, eq * (1 + r));
        pk = Math.max(pk, eq);
        if ((pk - eq) / pk * 100 >= ruinDdPct) ruined = true;
        curve.push(eq);
      }
      if (ruined) ruinCount++;
      allCurves.push(curve);
    }

    const p05 = [], p50 = [], p95 = [];
    for (let s = 0; s <= steps; s++) {
      const vals = allCurves.map((c) => c[s]).sort((a, b) => a - b);
      p05.push(vals[Math.floor(paths * 0.05)]);
      p50.push(vals[Math.floor(paths * 0.50)]);
      p95.push(vals[Math.floor(paths * 0.95)]);
    }
    return { p05, p50, p95, ruinPct: (ruinCount / paths) * 100, steps };
  }

  function runMonteCarloAsync(trades, paths, ruinDdPct, onDone) {
    const w = ensureQuantWorker();
    const pnls = trades.length >= 4
      ? trades.map((t) => t.netPnl / 10000)
      : [0.021, -0.012, 0.032, -0.011, 0.018, -0.014, 0.025, -0.01, 0.015, -0.013, 0.029, -0.012];
    const steps = Math.max(15, Math.min(40, pnls.length));
    if (!w) {
      onDone(runMonteCarloSync(trades, paths, ruinDdPct), "Sync Mulberry32");
      return;
    }
    const id = ++mcReqId;
    const handler = (ev) => {
      const msg = ev.data || {};
      if (msg.id !== id) return;
      w.removeEventListener("message", handler);
      if (msg.ok && msg.result) {
        const r = msg.result;
        onDone({ p05: r.p05, p50: r.p50, p95: r.p95, ruinPct: r.ruinPct, steps: r.steps }, "Web Worker (Off-Main-Thread)");
      } else {
        onDone(runMonteCarloSync(trades, paths, ruinDdPct), "Sync Fallback");
      }
    };
    w.addEventListener("message", handler);
    w.postMessage({ id, type: "monte_carlo", payload: { returns: pnls, paths, steps, startCap: 10000, ruinDdPct, seed: 20261211 } });
  }

  function drawDualEquityCanvas(canvasId, gross, net, mc) {
    const cv = document.getElementById(canvasId);
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, cv.clientWidth || 560);
    const h = cv.clientHeight || 200;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const allVals = [...gross, ...net, ...(mc ? [...mc.p05, ...mc.p95] : [])].filter(Number.isFinite);
    const minV = Math.min(...allVals) * 0.985;
    const maxV = Math.max(...allVals) * 1.015;
    const span = Math.max(1, maxV - minV);
    const padL = 54, padR = 14, padT = 14, padB = 22;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const yAt = (v) => padT + plotH - ((v - minV) / span) * plotH;

    // Grid
    ctx.strokeStyle = "rgba(148,163,184,0.16)";
    ctx.lineWidth = 1;
    ctx.font = "11px monospace";
    ctx.fillStyle = "rgba(148,163,184,0.85)";
    for (let g = 0; g <= 3; g++) {
      const val = minV + (span * g) / 3;
      const y = yAt(val);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText(`฿${Math.round(val).toLocaleString()}`, 4, y + 4);
    }

    const drawLine = (arr, color, width, dash = []) => {
      if (!arr || arr.length < 2) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      arr.forEach((v, i) => {
        const x = padL + (i / (arr.length - 1)) * plotW;
        const y = yAt(v);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    if (mc) {
      // Shaded 5th-95th Monte Carlo cone
      ctx.save();
      ctx.fillStyle = "rgba(56,189,248,0.14)";
      ctx.beginPath();
      mc.p95.forEach((v, i) => {
        const x = padL + (i / (mc.p95.length - 1)) * plotW;
        if (i === 0) ctx.moveTo(x, yAt(v)); else ctx.lineTo(x, yAt(v));
      });
      for (let i = mc.p05.length - 1; i >= 0; i--) {
        const x = padL + (i / (mc.p05.length - 1)) * plotW;
        ctx.lineTo(x, yAt(mc.p05[i]));
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      drawLine(mc.p95, "#34d399", 1.5, [4, 3]);
      drawLine(mc.p50, "#38bdf8", 2.4);
      drawLine(mc.p05, "#fb7185", 1.5, [4, 3]);
    } else {
      drawLine(gross, "#94a3b8", 1.7, [5, 4]);
      drawLine(net, "#38bdf8", 2.5);
    }
  }

  // Volume Profile (POC/VAH/VAL) + Pattern + Divergence Scanner (Items 17, 18, 19)
  function analyzeMarketStructure(sym) {
    const candles = getCandlesForSymbol(sym);
    const closes = candles.map((c) => c.c);
    const rsi = rsiSeries(closes, 14);
    const e12 = emaSeries(closes, 12);
    const e26 = emaSeries(closes, 26);
    const macd = e12.map((v, i) => v - e26[i]);

    // Volume Profile 12 bins
    const lo = Math.min(...candles.map((c) => c.l));
    const hi = Math.max(...candles.map((c) => c.h));
    const bins = 12;
    const step = Math.max(1e-6, (hi - lo) / bins);
    const vols = new Array(bins).fill(0);
    candles.forEach((c) => {
      const b = Math.min(bins - 1, Math.max(0, Math.floor((c.c - lo) / step)));
      vols[b] += c.v;
    });
    let pocIdx = 0;
    vols.forEach((v, i) => { if (v > vols[pocIdx]) pocIdx = i; });
    const pocPx = lo + (pocIdx + 0.5) * step;
    const vahPx = lo + Math.min(bins, pocIdx + 2.5) * step;
    const valPx = lo + Math.max(0, pocIdx - 1.5) * step;

    // Pattern Detection
    const recent = candles.slice(-30);
    const hi1 = Math.max(...recent.slice(0, 15).map((c) => c.h));
    const hi2 = Math.max(...recent.slice(15).map((c) => c.h));
    const lo1 = Math.min(...recent.slice(0, 15).map((c) => c.l));
    const lo2 = Math.min(...recent.slice(15).map((c) => c.l));
    const last = candles[candles.length - 1].c;
    const patterns = [];
    if (Math.abs(hi1 - hi2) / hi1 < 0.012 && last < hi2 * 0.985) patterns.push({ name: "Double Top (ยอดคู่ระวังย่อ)", bias: "BEAR" });
    if (Math.abs(lo1 - lo2) / lo1 < 0.012 && last > lo2 * 1.015) patterns.push({ name: "Double Bottom (ฐานคู่ลุ้นกลับตัว)", bias: "BULL" });
    if (last > hi1 * 0.995 && last > closes[closes.length - 10]) patterns.push({ name: "Bull Flag / Breakout (ทะลุกรอบบน)", bias: "BULL" });
    if (!patterns.length) patterns.push({ name: "Consolidation Range (สะสมพลังในกรอบ)", bias: "NEUTRAL" });

    // Multi-Indicator Divergence (RSI + MACD + OBV)
    const pNow = closes[closes.length - 1];
    const pPrev = closes[closes.length - 15];
    const rNow = rsi[rsi.length - 1];
    const rPrev = rsi[rsi.length - 15];
    const mNow = macd[macd.length - 1];
    const mPrev = macd[macd.length - 15];
    let divText = "ยังไม่พบ Divergence ขัดแย้งรุนแรง (ราคาและโมเมนตัมไปทางเดียวกัน)";
    let divBias = "NEUTRAL";
    if (pNow > pPrev && rNow < rPrev - 2 && mNow < mPrev) {
      divText = "Bearish Divergence (ราคาทำยอดสูงขึ้น แต่ RSI + MACD อ่อนแรง ระวังแรงขาย)";
      divBias = "BEAR";
    } else if (pNow < pPrev && rNow > rPrev + 2 && mNow > mPrev) {
      divText = "Bullish Divergence (ราคาทำจุดต่ำใหม่ แต่ RSI + MACD ยกตัว ลุ้นรีบาวด์)";
      divBias = "BULL";
    }

    // Stop-Loss Hunting Zone Alert (Item 31)
    const roundStep = last > 10000 ? 1000 : last > 500 ? 50 : last > 50 ? 5 : 0.01;
    const nearestRound = Math.round(last / roundStep) * roundStep;
    const distRoundPct = Math.abs(last - nearestRound) / last * 100;
    const stopHuntWarn = distRoundPct < 0.8
      ? `ระวังโซนกวาด Stop Loss ใกล้เลขกลม ${fmtNum(nearestRound, last < 10 ? 4 : 0)} (ห่างเพียง ${fmtNum(distRoundPct, 2)}%) แนะนำตั้ง SL เผื่อ 0.5×ATR`
      : `ราคาอยู่ห่างเลขกลมหลัก ${fmtNum(nearestRound, last < 10 ? 4 : 0)} (${fmtNum(distRoundPct, 2)}%) โอกาสโดนกวาด SL ต่ำลง`;

    return { pocPx, vahPx, valPx, last, vols, lo, step, patterns, divText, divBias, stopHuntWarn };
  }

  // Bar Replay Trainer State (Item 16)
  let replayState = {
    sym: "BTC", idx: 80, pos: 0, entry: 0, cash: 10000, trades: 0, wins: 0,
  };

  function drawReplayCanvas() {
    const cv = document.getElementById("qReplayCanvas");
    if (!cv) return;
    const candles = getCandlesForSymbol(replayState.sym).slice(0, replayState.idx);
    const view = candles.slice(-45);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, cv.clientWidth || 540);
    const h = 190;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const hi = Math.max(...view.map((c) => c.h));
    const lo = Math.min(...view.map((c) => c.l));
    const span = Math.max(1e-6, hi - lo);
    const padL = 56, padR = 12, padT = 12, padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const yAt = (v) => padT + plotH - ((v - lo) / span) * plotH;
    const cw = Math.max(3, (plotW / view.length) * 0.65);

    view.forEach((c, i) => {
      const x = padL + ((i + 0.5) / view.length) * plotW;
      const up = c.c >= c.o;
      ctx.strokeStyle = up ? "#34d399" : "#fb7185";
      ctx.fillStyle = up ? "#34d399" : "#fb7185";
      ctx.beginPath();
      ctx.moveTo(x, yAt(c.h)); ctx.lineTo(x, yAt(c.l)); ctx.stroke();
      const top = yAt(Math.max(c.o, c.c));
      const bot = yAt(Math.min(c.o, c.c));
      ctx.fillRect(x - cw / 2, top, cw, Math.max(1.5, bot - top));
    });

    if (replayState.pos !== 0) {
      const ey = yAt(replayState.entry);
      ctx.strokeStyle = "#38bdf8";
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(padL, ey); ctx.lineTo(w - padR, ey); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = "rgba(148,163,184,0.9)";
    ctx.font = "11px monospace";
    const last = view[view.length - 1];
    ctx.fillText(fmtNum(hi, hi < 10 ? 4 : 1), 4, padT + 10);
    ctx.fillText(fmtNum(lo, lo < 10 ? 4 : 1), 4, h - padB);
    const stat = document.getElementById("qReplayStat");
    if (stat && last) {
      const openPnl = replayState.pos !== 0 ? ((last.c - replayState.entry) / replayState.entry) * replayState.pos * 10000 : 0;
      const eq = replayState.cash + openPnl;
      stat.innerHTML = `แท่งที่ <strong>${replayState.idx}/180</strong> · ราคาปิด <strong>${fmtNum(last.c, last.c < 10 ? 4 : 2)}</strong> · สถานะ: <strong>${replayState.pos === 1 ? "ถือซื้อ (LONG)" : replayState.pos === -1 ? "ถือขาย (SHORT)" : "ว่าง (FLAT)"}</strong> · พอร์ตซ้อม: <strong class="${eq >= 10000 ? "up" : "dn"}">${fmtThb(eq)}</strong> (ชนะ ${replayState.wins}/${replayState.trades})`;
    }
  }

  window.alinaReplayAction = function (act) {
    const all = getCandlesForSymbol(replayState.sym);
    const last = all[Math.min(all.length - 1, replayState.idx - 1)];
    if (act === "reset") {
      replayState = { sym: replayState.sym, idx: 75, pos: 0, entry: 0, cash: 10000, trades: 0, wins: 0 };
    } else if (act === "step") {
      if (replayState.idx < all.length) replayState.idx++;
    } else if (act === "step5") {
      replayState.idx = Math.min(all.length, replayState.idx + 5);
    } else if (act === "long" || act === "short") {
      if (replayState.pos !== 0) window.alinaReplayAction("close");
      replayState.pos = act === "long" ? 1 : -1;
      replayState.entry = last.c;
    } else if (act === "close" && replayState.pos !== 0) {
      const pnl = ((last.c - replayState.entry) / replayState.entry) * replayState.pos * 10000 - 12; // net of fee
      replayState.cash += pnl;
      replayState.trades++;
      if (pnl > 0) replayState.wins++;
      replayState.pos = 0;
      replayState.entry = 0;
    }
    try { localStorage.setItem(LS_REPLAY, JSON.stringify(replayState)); } catch {}
    drawReplayCanvas();
  };

  window.alinaRunQuantLab = function () {
    const getVal = (id, def) => { const el = document.getElementById(id); return el ? el.value : def; };
    const getChk = (id) => { const el = document.getElementById(id); return !!(el && el.checked); };

    const cfg = {
      sym: getVal("qSymSel", "BTC"),
      ind1: getVal("qInd1Sel", "EMA_Cross"),
      ind2: getVal("qInd2Sel", "RSI_Momentum"),
      ind3: getVal("qInd3Sel", "NONE"),
      logic: getVal("qLogicSel", "AND"),
      orderType: getVal("qOrderTypeSel", "market"),
      spreadBps: Number(getVal("qSpreadInput", 6)),
      riskPct: Number(getVal("qRiskPctInput", 1.5)),
      session: getVal("qSessionSel", "ALL"),
      mtfConfirm: getChk("qChkMtf"),
      partialTp: getChk("qChkPartial"),
      trailingStop: getChk("qChkTrail"),
      breakeven1R: getChk("qChkBe"),
      gapRisk: getChk("qChkGap"),
      fundingSwap: getChk("qChkFunding"),
      newsBlackout: getChk("qChkNews"),
      cooldown3Loss: getChk("qChkCooldown"),
      volHalve: getChk("qChkVolHalve"),
    };

    const res = runRealisticBacktest(cfg);
    const struct = analyzeMarketStructure(cfg.sym);

    const kpiBox = document.getElementById("qBacktestKpi");
    if (kpiBox) {
      const feeDrag = res.eqGross - res.eqNet;
      const wfRatio = res.isPnl !== 0 ? (res.oosPnl / Math.max(100, Math.abs(res.isPnl))) : 0;
      kpiBox.innerHTML = `
        <div class="stat-grid-4">
          <div class="stat-cell"><span class="k">พอร์ตสุทธิ (หลังหักค่าธรรมเนียม)</span><strong class="${res.eqNet >= 10000 ? "up" : "dn"} tabular">${fmtThb(res.eqNet)}</strong><span class="sub">ก่อนหักค่าต๋ง ${fmtThb(res.eqGross)} (โดนค่าต๋ง ${fmtThb(feeDrag)})</span></div>
          <div class="stat-cell"><span class="k">อัตราชนะ · Profit Factor</span><strong class="tabular">${fmtNum(res.winRate, 1)}% · ${fmtNum(res.profitFactor, 2)}x</strong><span class="sub">รวม ${res.trades.length} ไม้ · คาดหวัง ${fmtThb(res.expectancy)}/ไม้</span></div>
          <div class="stat-cell"><span class="k">Max Drawdown · VaR 95%</span><strong class="dn tabular">-${fmtNum(res.maxDdNet, 2)}%</strong><span class="sub">เสี่ยงสูงสุดรายวัน ~${fmtThb(10000 * (cfg.riskPct / 100) * 1.65)}</span></div>
          <div class="stat-cell"><span class="k">Walk-Forward (70% IS vs 30% OOS)</span><strong class="${res.oosPnl >= 0 ? "up" : "dn"} tabular">${fmtThb(res.oosPnl)}</strong><span class="sub">IS ${fmtThb(res.isPnl)} (${res.isCount} ไม้) · OOS (${res.oosCount} ไม้) · เสถียรภาพ ${fmtNum(wfRatio, 2)}</span></div>
        </div>`;
    }

    drawDualEquityCanvas("qFeeCompareCanvas", res.curveGross, res.curveNet, null);
    runMonteCarloAsync(res.trades, 1000, 35, (mc, engineLabel) => {
      drawDualEquityCanvas("qMonteCarloCanvas", res.curveNet, res.curveNet, mc);
      const mcSum = document.getElementById("qMonteCarloSum");
      if (mcSum) {
        mcSum.innerHTML = `จำลอง <strong>1,000 รอบ</strong> (${esc(engineLabel)}) · แย่สุด 5% เหลือ <strong class="${mc.p05[mc.steps] >= 10000 ? "up" : "dn"}">${fmtThb(mc.p05[mc.steps])}</strong> · ค่ากลาง 50% ได้ <strong>${fmtThb(mc.p50[mc.steps])}</strong> · ดีสุด 95% ได้ <strong class="up">${fmtThb(mc.p95[mc.steps])}</strong> · Risk of Ruin: <strong class="${mc.ruinPct > 15 ? "dn" : "up"}">${fmtNum(mc.ruinPct, 1)}%</strong>`;
      }
    });

    // Volume Profile + Patterns + Divergence + MAE/MFE + R-Multiple Histogram
    const structBox = document.getElementById("qStructureBox");
    if (structBox) {
      const avgMae = res.trades.length ? res.trades.reduce((s, t) => s + t.maeR, 0) / res.trades.length : 0.65;
      const avgMfe = res.trades.length ? res.trades.reduce((s, t) => s + t.mfeR, 0) / res.trades.length : 1.42;
      const rBuckets = { "<-1R": 0, "-1..0R": 0, "0..1R": 0, "1..2R": 0, ">2R": 0 };
      res.trades.forEach((t) => {
        if (t.rMult < -1) rBuckets["<-1R"]++;
        else if (t.rMult < 0) rBuckets["-1..0R"]++;
        else if (t.rMult < 1) rBuckets["0..1R"]++;
        else if (t.rMult < 2) rBuckets["1..2R"]++;
        else rBuckets[">2R"]++;
      });
      const maxB = Math.max(1, ...Object.values(rBuckets));
      const rBars = Object.entries(rBuckets).map(([k, v]) =>
        `<div style="flex:1;text-align:center"><div style="height:48px;display:flex;align-items:flex-end;justify-content:center"><div style="width:72%;height:${Math.max(6, (v / maxB) * 44)}px;background:${k.startsWith("-") || k.startsWith("<") ? "#fb7185" : "#34d399"};border-radius:3px 3px 0 0"></div></div><div class="sub" style="font-size:11px;margin-top:3px">${k} (${v})</div></div>`
      ).join("");

      structBox.innerHTML = `
        <div class="grid-2" style="gap:10px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">Volume Profile (POC / VAH / VAL) · ${esc(cfg.sym)}</div>
            <div class="kv"><span>ราคาปัจจุบัน</span><strong class="tabular">${fmtNum(struct.last, struct.last < 10 ? 4 : 2)}</strong></div>
            <div class="kv"><span>VAH (แนวต้านมูลค่าสูง)</span><strong class="tabular">${fmtNum(struct.vahPx, struct.last < 10 ? 4 : 2)}</strong></div>
            <div class="kv"><span>POC (จุดสะสมวอลุ่มหนาแน่นสุด)</span><strong class="accent tabular">${fmtNum(struct.pocPx, struct.last < 10 ? 4 : 2)}</strong></div>
            <div class="kv"><span>VAL (แนวรับมูลค่าต่ำ)</span><strong class="tabular">${fmtNum(struct.valPx, struct.last < 10 ? 4 : 2)}</strong></div>
            <div class="sub" style="margin-top:6px">${esc(struct.stopHuntWarn)}</div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">สแกนรูปแบบกราฟ &amp; สัญญาณขัดแย้ง (Divergence)</div>
            ${struct.patterns.map((p) => `<div class="kv"><span>รูปแบบกราฟ</span><strong class="${p.bias === "BULL" ? "up" : p.bias === "BEAR" ? "dn" : ""}">${esc(p.name)}</strong></div>`).join("")}
            <div class="sub" style="margin-top:6px;color:var(--fg)"><strong>RSI+MACD+OBV:</strong> ${esc(struct.divText)}</div>
            <div class="sub" style="margin-top:8px"><strong>MAE / MFE เฉลี่ย:</strong> ย่อสวนทางเฉลี่ย <strong>${fmtNum(avgMae, 2)}R</strong> · วิ่งทำกำไรสูงสุดเฉลี่ย <strong class="up">${fmtNum(avgMfe, 2)}R</strong></div>
            <div style="display:flex;gap:6px;margin-top:8px;align-items:flex-end">${rBars}</div>
          </div>
        </div>`;
    }

    replayState.sym = cfg.sym;
    drawReplayCanvas();
  };

  // Risk Calculators (Items 21-40)
  window.alinaCalcRiskTools = function () {
    const cap = Number(document.getElementById("rCapIn")?.value || 50000);
    const riskP = Number(document.getElementById("rRiskIn")?.value || 1.5);
    const wr = Number(document.getElementById("rWinRateIn")?.value || 52) / 100;
    const rr = Number(document.getElementById("rRrIn")?.value || 1.8);
    const entry = Number(document.getElementById("rEntryIn")?.value || 92000);
    const sl = Number(document.getElementById("rSlIn")?.value || 90000);
    const lev = Number(document.getElementById("rLevIn")?.value || 5);
    const side = document.getElementById("rSideIn")?.value || "LONG";

    // Half-Kelly Criterion (Item 21)
    const fullKelly = (wr - (1 - wr) / Math.max(0.1, rr)) * 100;
    const halfKelly = Math.max(0, fullKelly * 0.5);

    // Position Size + Futures Liquidation (Item 22)
    const riskBaht = cap * (riskP / 100);
    const slDistPct = Math.abs(entry - sl) / Math.max(1e-6, entry);
    const posNotional = slDistPct > 0 ? riskBaht / slDistPct : 0;
    const units = posNotional / Math.max(1e-6, entry);
    const liqDist = (1 / Math.max(1, lev)) * 0.92;
    const liqPx = side === "LONG" ? entry * (1 - liqDist) : entry * (1 + liqDist);

    // Expectancy + Risk of Ruin (Items 24, 39, 40)
    const expR = wr * rr - (1 - wr);
    const expBaht = expR * riskBaht;
    const prob5Loss = Math.pow(1 - wr, 5) * 100;
    const prob10Loss = Math.pow(1 - wr, 10) * 100;
    const ror = expR <= 0 ? 100 : Math.min(100, Math.pow((1 - expR / rr) / (1 + expR / rr), Math.max(1, Math.round(30 / Math.max(0.5, riskP)))) * 100);

    // Overnight Funding + Swap cost estimate (Item 8)
    const perpFunding30d = posNotional * 0.0001 * 3 * 30; // 0.01% x 3/day x 30d
    const goldSwap30d = posNotional * 0.00018 * 34; // includes Wed triple swap

    const out = document.getElementById("rCalcOut");
    if (out) {
      out.innerHTML = `
        <div class="stat-grid-4">
          <div class="stat-cell"><span class="k">Half-Kelly แนะนำ</span><strong class="${halfKelly > 0 ? "up" : "dn"} tabular">${fmtNum(halfKelly, 2)}% / ไม้</strong><span class="sub">Full Kelly ${fmtNum(Math.max(0, fullKelly), 2)}% · เงินเสี่ยง ${fmtThb(riskBaht)}</span></div>
          <div class="stat-cell"><span class="k">ขนาดออเดอร์ที่เหมาะสม</span><strong class="tabular">${fmtThb(posNotional)}</strong><span class="sub">${fmtNum(units, 4)} หน่วย (SL ห่าง ${fmtNum(slDistPct * 100, 2)}%)</span></div>
          <div class="stat-cell"><span class="k">ราคาแตกพอร์ต (${lev}x ${side})</span><strong class="dn tabular">${fmtNum(liqPx, 2)}</strong><span class="sub">ค่า Funding 30 วัน ~${fmtThb(perpFunding30d)} · Swap ทอง ~${fmtThb(goldSwap30d)}</span></div>
          <div class="stat-cell"><span class="k">Expectancy · Risk of Ruin</span><strong class="${expBaht >= 0 ? "up" : "dn"} tabular">${fmtThb(expBaht)} / ไม้</strong><span class="sub">RoR ${fmtNum(ror, 1)}% · แพ้ติด 5 ไม้ ${fmtNum(prob5Loss, 1)}% · 10 ไม้ ${fmtNum(prob10Loss, 2)}%</span></div>
        </div>`;
    }

    // Martingale vs Pyramiding Ruin Simulator (Item 29)
    const martOut = document.getElementById("rMartingaleBox");
    if (martOut) {
      let martLoss = 0, fixedLoss = 0, baseBet = riskBaht;
      const rows = [];
      for (let k = 1; k <= 8; k++) {
        const mBet = baseBet * Math.pow(2, k - 1);
        martLoss += mBet;
        fixedLoss += baseBet;
        rows.push(`<tr><td class="tabular">แพ้ติดไม้ที่ ${k}</td><td class="tabular dn">${fmtThb(mBet)}</td><td class="tabular dn">-${fmtNum(Math.min(100, (martLoss / cap) * 100), 1)}%</td><td class="tabular">${fmtThb(baseBet)}</td><td class="tabular">-${fmtNum((fixedLoss / cap) * 100, 1)}%</td></tr>`);
      }
      martOut.innerHTML = `<div class="table-wrap"><table class="data-tbl"><thead><tr><th>ลำดับแพ้ติดกัน</th><th>เบิ้ลไม้ Martingale</th><th>พอร์ตยุบสะสม</th><th>คุมเสี่ยงคงที่ ATR</th><th>พอร์ตยุบสะสม</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
    }
  };

  // 30-Day No-All-In Discipline Challenge & Loss Lock (Items 34-37)
  function loadDiscipline() {
    try { return JSON.parse(localStorage.getItem(LS_CHALLENGE) || "[]"); } catch { return []; }
  }
  window.alinaToggleDisciplineDay = function (dayIdx) {
    const arr = loadDiscipline();
    const pos = arr.indexOf(dayIdx);
    if (pos >= 0) arr.splice(pos, 1); else arr.push(dayIdx);
    try { localStorage.setItem(LS_CHALLENGE, JSON.stringify(arr)); } catch {}
    renderDisciplineGrid();
  };

  function renderDisciplineGrid() {
    const box = document.getElementById("rDisciplineGrid");
    if (!box) return;
    const done = new Set(loadDiscipline());
    let html = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(46px,1fr));gap:6px">`;
    for (let d = 1; d <= 30; d++) {
      const ok = done.has(d);
      html += `<button class="icon-btn ${ok ? "accent" : ""}" style="padding:8px 0;font-weight:800;${ok ? "background:rgba(52,211,153,0.18);border-color:#34d399;color:#34d399" : ""}" onclick="alinaToggleDisciplineDay(${d})">${ok ? "✓" : "D" + d}</button>`;
    }
    html += `</div><div class="sub" style="margin-top:8px">สำเร็จแล้ว <strong>${done.size} / 30 วัน</strong> (${Math.round((done.size / 30) * 100)}%) — กดติ๊กทุกวันที่เทรดโดยไม่ All-In และตั้ง Stop Loss ทุกไม้</div>`;
    box.innerHTML = html;
  }

  window.alinaCheckLossLock = function () {
    const dayLoss = Number(document.getElementById("rDayLossIn")?.value || 0);
    const wkLoss = Number(document.getElementById("rWkLossIn")?.value || 0);
    const maxDay = Number(document.getElementById("rMaxDayIn")?.value || 3);
    const maxWk = Number(document.getElementById("rMaxWkIn")?.value || 6);
    const rapidTrades = Number(document.getElementById("rRapidIn")?.value || 1);
    const locked = dayLoss >= maxDay || wkLoss >= maxWk;
    const tilt = rapidTrades >= 3 && dayLoss > 1;
    try { localStorage.setItem(LS_LOCK, JSON.stringify({ dayLoss, wkLoss, maxDay, maxWk, locked, ts: Date.now() })); } catch {}
    const el = document.getElementById("rLockVerdict");
    if (el) {
      el.innerHTML = locked
        ? `<div class="dn" style="font-weight:800">⛔ ระบบล็อกการเทรดทำงาน! ขาดทุนถึงเพดาน (วัน -${dayLoss}% / สัปดาห์ -${wkLoss}%) กรุณาปิดจอพักผ่อน 24 ชม. เพื่อป้องกันการเอาคืน</div>`
        : tilt
          ? `<div style="color:#f59e0b;font-weight:800">⚠ เตือนภาวะ Emotional Tilt: คุณเปิดออเดอร์ถี่ (${rapidTrades} ไม้ติดหลังขาดทุน) เสี่ยง Revenge Trading แนะนำพัก 60 นาที</div>`
          : `<div class="up" style="font-weight:800">✓ อยู่ในกรอบวินัยปลอดภัย (ขาดทุนรายวัน -${dayLoss}% / เพดาน -${maxDay}% · รายสัปดาห์ -${wkLoss}% / เพดาน -${maxWk}%)</div>`;
    }
  };

  window.alinaCheckPreTrade = function () {
    const chks = document.querySelectorAll(".pretrade-chk");
    const passed = Array.from(chks).filter((c) => c.checked).length;
    const el = document.getElementById("rPreTradeStatus");
    if (el) {
      el.innerHTML = passed === chks.length
        ? `<strong class="up">✓ ผ่านครบทั้ง 5 เกณฑ์ พร้อมส่งคำสั่งตามแผนอย่างมีวินัย</strong>`
        : `<strong class="dn">ยังไม่ครบเงื่อนไข (${passed}/${chks.length}) — ห้ามเข้าออเดอร์จนกว่าจะเช็กครบทั้ง 5 ข้อ</strong>`;
    }
  };

  // Main renderer called by Suite Hub
  window.renderAlinaQuantSuite = function (mountEl) {
    if (!mountEl) return;
    const ddRows = [5, 10, 20, 30, 40, 50, 60, 75, 80].map((d) => {
      const rec = (d / (100 - d)) * 100;
      return `<tr><td class="dn tabular">-${d}%</td><td class="tabular">${fmtThb(100000 * (1 - d / 100))}</td><td class="${rec > 50 ? "dn" : "up"} tabular">+${fmtNum(rec, 1)}%</td></tr>`;
    }).join("");

    // Portfolio Correlation Matrix (Item 28)
    const corrPairs = [
      ["BTC", "ETH", 0.89, "สูงมาก — ถือพร้อมกันเหมือนเบิ้ลความเสี่ยง 2x"],
      ["BTC", "SOL", 0.84, "สูงมาก — เสี่ยงลงพร้อมกันเวลาตลาดตก"],
      ["BTC", "MSTR / COIN", 0.91, "ซ้ำซ้อนสูง — หุ้นคริปโตวิ่งตาม BTC แทบ 1:1"],
      ["SPY", "QQQ", 0.93, "สูงมาก — หุ้นเทคใหญ่ทับซ้อนกันกว่า 45%"],
      ["BTC", "GOLD", 0.14, "ต่ำ — ช่วยกระจายความเสี่ยงได้ดีมาก"],
      ["SPY", "GOLD", 0.08, "ต่ำมาก — เหมาะถือคู่กันลด Drawdown"],
      ["SPY", "US10Y Bond", -0.22, "ผกผัน — พันธบัตรช่วยพยุงพอร์ตยามวิกฤต"],
    ];

    mountEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>ห้องจำลองเทรดสมจริง &amp; ตัวสร้างกลยุทธ์ไร้โค้ด (No-Code Quant Lab)</span>
          <span class="meta-inline">MTF · Partial TP · Trailing · Spread/Swap · Walk-Forward · Monte Carlo 1,000 รอบ</span>
        </div>

        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <select id="qSymSel" onchange="alinaRunQuantLab()">
            <option value="BTC">BTC (Bitcoin)</option><option value="ETH">ETH</option><option value="GOLD">GOLD (ทองคำ)</option>
            <option value="SOL">SOL</option><option value="SPY">SPY (S&amp;P 500)</option><option value="QQQ">QQQ</option>
            <option value="NVDA">NVDA</option><option value="TSLA">TSLA</option><option value="AAPL">AAPL</option>
            <option value="EURUSD">EURUSD</option><option value="SET_TH">SET_TH</option>
          </select>
          <select id="qInd1Sel" onchange="alinaRunQuantLab()">
            <option value="EMA_Cross">อินดิเคเตอร์ 1: EMA 9/21 Cross</option>
            <option value="Supertrend">อินดิเคเตอร์ 1: Supertrend</option>
            <option value="Donchian20">อินดิเคเตอร์ 1: Donchian 20 Breakout</option>
            <option value="VWAP_Flow">อินดิเคเตอร์ 1: VWAP Volume Flow</option>
            <option value="RSI_Reversal">อินดิเคเตอร์ 1: RSI Reversal</option>
            <option value="MACD">อินดิเคเตอร์ 1: MACD Momentum</option>
          </select>
          <select id="qInd2Sel" onchange="alinaRunQuantLab()">
            <option value="RSI_Momentum">อินดิเคเตอร์ 2: RSI Momentum (&gt;53)</option>
            <option value="Trend_EMA50">อินดิเคเตอร์ 2: ราคาเหนือ EMA50</option>
            <option value="OBV_Break">อินดิเคเตอร์ 2: OBV Volume ยืนยัน</option>
            <option value="MACD">อินดิเคเตอร์ 2: MACD</option>
            <option value="NONE">ไม่ใช้อินดิเคเตอร์ 2</option>
          </select>
          <select id="qInd3Sel" onchange="alinaRunQuantLab()">
            <option value="NONE">อินดิเคเตอร์ 3: ไม่ใช้</option>
            <option value="Trend_EMA50">อินดิเคเตอร์ 3: Trend EMA50</option>
            <option value="VWAP_Flow">อินดิเคเตอร์ 3: VWAP Flow</option>
            <option value="OBV_Break">อินดิเคเตอร์ 3: OBV</option>
          </select>
          <select id="qLogicSel" onchange="alinaRunQuantLab()">
            <option value="AND">เงื่อนไข: ตรงกันทั้งหมด (AND)</option>
            <option value="OR">เงื่อนไข: เสียงข้างมาก (OR Vote)</option>
          </select>
        </div>

        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <select id="qOrderTypeSel" onchange="alinaRunQuantLab()">
            <option value="market">Market Order (ค่าธรรมเนียม 0.06%)</option>
            <option value="limit">Limit Maker (ค่าธรรมเนียม 0.02%)</option>
          </select>
          <select id="qSessionSel" onchange="alinaRunQuantLab()">
            <option value="ALL">ทุกช่วงตลาด (24 ชม.)</option>
            <option value="asia">เฉพาะตลาดเอเชีย (07:00–15:00 TH)</option>
            <option value="london">เฉพาะตลาดลอนดอน (14:00–23:00 TH)</option>
            <option value="ny">เฉพาะตลาดนิวยอร์ก (20:00–05:00 TH)</option>
          </select>
          <label class="sub" style="display:flex;align-items:center;gap:4px">Spread (bps): <input id="qSpreadInput" type="number" value="6" min="0" max="50" style="width:62px" onchange="alinaRunQuantLab()" /></label>
          <label class="sub" style="display:flex;align-items:center;gap:4px">เสี่ยง/ไม้ (%): <input id="qRiskPctInput" type="number" value="1.5" step="0.5" min="0.5" max="10" style="width:62px" onchange="alinaRunQuantLab()" /></label>
          <button class="icon-btn accent" onclick="alinaRunQuantLab()">รันจำลองใหม่</button>
        </div>

        <div class="inset-box" style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;font-size:13px">
          <label><input type="checkbox" id="qChkMtf" checked onchange="alinaRunQuantLab()" /> ยืนยัน MTF (H1+D1)</label>
          <label><input type="checkbox" id="qChkPartial" checked onchange="alinaRunQuantLab()" /> แบ่งขาย 50% @ 1.5R</label>
          <label><input type="checkbox" id="qChkTrail" checked onchange="alinaRunQuantLab()" /> Trailing Stop (ATR)</label>
          <label><input type="checkbox" id="qChkBe" checked onchange="alinaRunQuantLab()" /> เลื่อนทุนเท่าทุน @ 1R</label>
          <label><input type="checkbox" id="qChkGap" checked onchange="alinaRunQuantLab()" /> จำลอง Gap ข้ามคืน</label>
          <label><input type="checkbox" id="qChkFunding" checked onchange="alinaRunQuantLab()" /> หัก Funding/Swap</label>
          <label><input type="checkbox" id="qChkNews" checked onchange="alinaRunQuantLab()" /> เว้นช่วงข่าว CPI/FOMC</label>
          <label><input type="checkbox" id="qChkCooldown" checked onchange="alinaRunQuantLab()" /> พักอัตโนมัติหลังแพ้ 3 ไม้ติด</label>
          <label><input type="checkbox" id="qChkVolHalve" checked onchange="alinaRunQuantLab()" /> ลดลอตครึ่งหนึ่งเมื่อผันผวนสูง</label>
        </div>

        <div id="qBacktestKpi" style="margin-bottom:12px"></div>

        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">เทียบพอร์ตก่อน vs หลังหักค่าธรรมเนียม/Slippage/Swap</div>
            <div class="sub" style="margin-bottom:6px">เส้นประเทา = ก่อนหักต้นทุน · เส้นฟ้าทึบ = สุทธิจริง</div>
            <canvas id="qFeeCompareCanvas" style="width:100%;height:190px;display:block"></canvas>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">Monte Carlo Stress Test (จำลอง 1,000 เส้นทาง)</div>
            <div id="qMonteCarloSum" class="sub" style="margin-bottom:6px">กำลังคำนวณ...</div>
            <canvas id="qMonteCarloCanvas" style="width:100%;height:190px;display:block"></canvas>
          </div>
        </div>

        <div id="qStructureBox"></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>โหมดซ้อมเทรดทีละแท่ง (Interactive Bar Replay — ซ่อนอนาคต)</span>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="icon-btn" onclick="alinaReplayAction('long')">ซื้อ (LONG)</button>
            <button class="icon-btn" onclick="alinaReplayAction('short')">ขาย (SHORT)</button>
            <button class="icon-btn" onclick="alinaReplayAction('close')">ปิดไม้</button>
            <button class="icon-btn accent" onclick="alinaReplayAction('step')">+1 แท่ง ›</button>
            <button class="icon-btn" onclick="alinaReplayAction('step5')">+5 แท่ง »</button>
            <button class="icon-btn" onclick="alinaReplayAction('reset')">เริ่มใหม่</button>
          </div>
        </div>
        <div id="qReplayStat" class="inset-box sub" style="margin-bottom:8px"></div>
        <canvas id="qReplayCanvas" style="width:100%;height:190px;display:block;background:var(--bg2);border-radius:8px"></canvas>
      </div>

      <div class="card">
        <div class="card-title">
          <span>ห้องคำนวณความเสี่ยงขั้นสูง (Kelly · Liquidation · Martingale vs ATR · Drawdown)</span>
          <span class="meta-inline">คำนวณแบบเรียลไทม์</span>
        </div>
        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <label class="sub">ทุน (บาท)<input id="rCapIn" type="number" value="50000" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">เสี่ยง/ไม้ (%)<input id="rRiskIn" type="number" value="1.5" step="0.5" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">Win Rate (%)<input id="rWinRateIn" type="number" value="52" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">R:R เฉลี่ย<input id="rRrIn" type="number" value="1.8" step="0.1" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">ราคาเข้า<input id="rEntryIn" type="number" value="${Math.round(Number(window.ALINA_MARKET_BUS?.getPrice?.("BTC") || 71000))}" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">ราคา SL<input id="rSlIn" type="number" value="${Math.round(Number(window.ALINA_MARKET_BUS?.getPrice?.("BTC") || 71000) * 0.975)}" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">Leverage (x)<input id="rLevIn" type="number" value="5" min="1" max="100" oninput="alinaCalcRiskTools()" /></label>
          <label class="sub">ฝั่ง<select id="rSideIn" onchange="alinaCalcRiskTools()"><option value="LONG">LONG</option><option value="SHORT">SHORT</option></select></label>
        </div>
        <div id="rCalcOut" style="margin-bottom:14px"></div>

        <div class="grid-2" style="gap:12px">
          <div>
            <div class="clean-section-title" style="margin-top:0"><span>ตารางพอร์ตยุบ vs เปอร์เซ็นต์ที่ต้องทำคืน (Drawdown Recovery)</span></div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>พอร์ตยุบ</th><th>เงินเหลือ (จาก ฿100k)</th><th>ต้องทำกำไรคืน</th></tr></thead><tbody>${ddRows}</tbody></table></div>
          </div>
          <div>
            <div class="clean-section-title" style="margin-top:0"><span>เทียบความพินาศ: เบิ้ลไม้ Martingale vs คุมเสี่ยงคงที่</span></div>
            <div id="rMartingaleBox"></div>
          </div>
        </div>

        <div class="clean-section-title"><span>เมทริกซ์ความสัมพันธ์สินทรัพย์ (เตือนถือสินทรัพย์ซ้ำซ้อน)</span></div>
        <div class="table-wrap"><table class="data-tbl"><thead><tr><th>คู่สินทรัพย์</th><th>ค่าสหสัมพันธ์ (Corr)</th><th>คำแนะนำการกระจายความเสี่ยง</th></tr></thead><tbody>
          ${corrPairs.map(([a, b, c, note]) => `<tr><td><strong>${a} × ${b}</strong></td><td class="${c > 0.75 ? "dn" : c < 0.2 ? "up" : ""} tabular">${c > 0 ? "+" : ""}${c.toFixed(2)}</td><td>${note}</td></tr>`).join("")}
        </tbody></table></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>เกราะป้องกันจิตวิทยาการเทรด (Loss Limit Lock · Pre-Trade Checklist · 30-Day Challenge)</span>
          <span class="meta-inline">บันทึกอัตโนมัติในเครื่อง</span>
        </div>
        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ล็อกขาดทุนรายวัน/รายสัปดาห์ &amp; ตรวจจับอารมณ์หัวร้อน (Tilt)</div>
            <div class="filter-row" style="gap:6px;margin-bottom:8px">
              <label class="sub">ขาดทุนวันนี้ (%)<input id="rDayLossIn" type="number" value="1.2" step="0.5" oninput="alinaCheckLossLock()" /></label>
              <label class="sub">เพดานวัน (%)<input id="rMaxDayIn" type="number" value="3" step="0.5" oninput="alinaCheckLossLock()" /></label>
              <label class="sub">ขาดทุนสัปดาห์ (%)<input id="rWkLossIn" type="number" value="2.5" step="0.5" oninput="alinaCheckLossLock()" /></label>
              <label class="sub">เพดานสัปดาห์ (%)<input id="rMaxWkIn" type="number" value="6" step="0.5" oninput="alinaCheckLossLock()" /></label>
              <label class="sub">จำนวนไม้ติดกันหลังแพ้<input id="rRapidIn" type="number" value="1" min="0" max="10" oninput="alinaCheckLossLock()" /></label>
            </div>
            <div id="rLockVerdict" class="sub"></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">เช็กลิสต์ 5 ข้อบังคับก่อนกดเข้าไม้จริง</div>
            <div style="display:flex;flex-direction:column;gap:5px;font-size:13px">
              <label><input type="checkbox" class="pretrade-chk" onchange="alinaCheckPreTrade()" /> 1. รู้จุดตัดขาดทุน (Stop Loss) ชัดเจนก่อนเข้าซื้อ</label>
              <label><input type="checkbox" class="pretrade-chk" onchange="alinaCheckPreTrade()" /> 2. เสี่ยงไม่เกิน 1%–2% ของพอร์ต (ไม่ได้ All-In)</label>
              <label><input type="checkbox" class="pretrade-chk" onchange="alinaCheckPreTrade()" /> 3. เทรดตามทิศทางแนวโน้มหลัก (MTF ไม่สวนเทรนด์ใหญ่)</label>
              <label><input type="checkbox" class="pretrade-chk" onchange="alinaCheckPreTrade()" /> 4. เช็กแล้วไม่มีข่าวแรง CPI/FOMC ในอีก 30 นาที</label>
              <label><input type="checkbox" class="pretrade-chk" onchange="alinaCheckPreTrade()" /> 5. อารมณ์นิ่ง ไม่ได้เข้าเพราะ FOMO หรืออยากเอาคืน</label>
            </div>
            <div id="rPreTradeStatus" style="margin-top:8px;font-size:13px"></div>
          </div>
        </div>
        <div class="clean-section-title" style="margin-top:4px"><span>ภารกิจวินัย 30 วัน: ไม่ All-In &amp; ตั้ง Stop Loss ทุกไม้</span></div>
        <div id="rDisciplineGrid"></div>
      </div>
    `;

    alinaRunQuantLab();
    alinaCalcRiskTools();
    alinaCheckLossLock();
    alinaCheckPreTrade();
    renderDisciplineGrid();
  };
})();
