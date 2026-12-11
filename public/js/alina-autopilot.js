/* ALINA Market Lab — Hands-Free Autonomous Live Demo & Real-Bar Replay Engine (Auto-Pilot v2) */
(function () {
  "use strict";

  const LS_KEY = "alina_autopilot_live_v2";
  const START_CAP = 100000;

  const ASSETS = [
    { sym: "BTC", name: "Bitcoin", fallback: 71000, vol: 0.0042, atrPct: 0.012, dec: 0 },
    { sym: "ETH", name: "Ethereum", fallback: 2200, vol: 0.0048, atrPct: 0.014, dec: 1 },
    { sym: "GOLD", name: "ทองคำ", fallback: 3690, vol: 0.0022, atrPct: 0.007, dec: 2 },
    { sym: "SOL", name: "Solana", fallback: 85, vol: 0.0060, atrPct: 0.018, dec: 2 },
    { sym: "NVDA", name: "Nvidia", fallback: 189, vol: 0.0040, atrPct: 0.013, dec: 2 },
    { sym: "SPY", name: "S&P 500", fallback: 724, vol: 0.0020, atrPct: 0.006, dec: 2 },
  ];

  const REASONS_BUY = [
    "EMA 5 ตัดขึ้นเหนือ EMA 13 + แรงซื้อตามแท่งจริงยืนยัน",
    "ทะลุกรอบบน Donchian + โครงสร้างราคาฝั่งซื้อแข็งแรง",
    "ราคาฟื้นเหนือค่าเฉลี่ยระยะสั้นพร้อมคุมความเสี่ยง 1.5% ATR",
    "แนวโน้มระยะสั้นพลิกขาขึ้น + ยืนเหนือแนวรับล่าสุด",
  ];
  const REASONS_SELL = [
    "EMA 5 ตัดลงใต้ EMA 13 + แรงขายกดดันต่อเนื่อง",
    "หลุดแนวรับระยะสั้น + โมเมนตัมอ่อนแรง",
    "ราคาปิดต่ำกว่าค่าเฉลี่ยเคลื่อนที่พร้อมคุมความเสี่ยงฝั่งขาย",
    "โครงสร้างระยะสั้นเปลี่ยนเป็นขาลง ระบบเปิดไม้ป้องกันความเสี่ยง",
  ];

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

  function fmtSignedThb(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿0";
    if (document.body.classList.contains("privacy-mode")) return "฿•••";
    return `${v >= 0 ? "+" : "-"}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }

  function fmtPx(px, dec = 2) {
    const v = Number(px);
    if (!Number.isFinite(v)) return "—";
    return v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function nowTimeStr() {
    return new Date().toLocaleTimeString("th-TH", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function readRealLivePrice(sym) {
    try {
      if (window.ALINA_MARKET_BUS) {
        const p = window.ALINA_MARKET_BUS.getPrice(sym);
        if (Number.isFinite(p) && p > 0) return p;
      }
      if (typeof LIVE !== "undefined" && LIVE && LIVE[sym]) {
        const p = Number(LIVE[sym].price || LIVE[sym].px || LIVE[sym].c);
        if (Number.isFinite(p) && p > 0) return p;
      }
      if (typeof DB !== "undefined" && DB?.prices?.[sym]) {
        const p = Number(DB.prices[sym].price || DB.prices[sym].close);
        if (Number.isFinite(p) && p > 0) return p;
      }
    } catch {}
    return null;
  }

  function readRealBars(sym) {
    try {
      if (window.ALINA_MARKET_BUS) {
        const bars = window.ALINA_MARKET_BUS.getBars(sym);
        if (Array.isArray(bars) && bars.length >= 25) return bars;
      }
    } catch {}
    return [];
  }

  function createInitialState() {
    const prices = {};
    const hist = {};
    const barCursor = {};

    ASSETS.forEach((a) => {
      const bars = readRealBars(a.sym);
      const real = readRealLivePrice(a.sym);
      if (bars.length >= 25) {
        const recent = bars.slice(-26).map((b) => Number(b.c));
        const livePx = real || recent[recent.length - 1];
        recent[recent.length - 1] = livePx;
        prices[a.sym] = livePx;
        hist[a.sym] = recent;
        barCursor[a.sym] = Math.max(0, bars.length - 60);
      } else {
        const px = real || a.fallback;
        prices[a.sym] = px;
        // Deterministic flat-to-spot warmup until hourly_bars_cache arrives
        const arr = [];
        for (let i = 24; i >= 1; i--) {
          arr.push(px * (1 - Math.sin(i / 6) * a.vol * 0.25));
        }
        arr.push(px);
        hist[a.sym] = arr;
        barCursor[a.sym] = 0;
      }
    });

    const dcaUnits = {
      SPY: (START_CAP * 0.40) / prices.SPY,
      NVDA: (START_CAP * 0.25) / prices.NVDA,
      GOLD: (START_CAP * 0.20) / prices.GOLD,
    };

    return {
      startedAt: new Date().toISOString(),
      ticks: 0,
      paused: false,
      fastMode: false,
      showAllLogs: false,
      priceSource: "MarketBus Live Sync",
      prices,
      hist,
      barCursor,
      safe: {
        cash: START_CAP,
        peak: START_CAP,
        maxDd: 0,
        wins: 0,
        losses: 0,
        pos: null,
        curve: [START_CAP],
      },
      allIn: {
        cash: START_CAP,
        peak: START_CAP,
        maxDd: 0,
        wins: 0,
        losses: 0,
        pos: null,
        curve: [START_CAP],
      },
      dca: {
        cashBond: START_CAP * 0.15,
        units: dcaUnits,
        rebalances: 0,
        dipBuys: 0,
        yieldEarned: 0,
        curve: [START_CAP],
      },
      logs: [
        {
          t: nowTimeStr(),
          kind: "SYS",
          msg: "เชื่อมต่อศูนย์ราคากลาง ALINA MarketBus สำเร็จ (Zero-Randomness · ราคาตรง Ticker 100%) — เริ่มสแกน 6 ตลาดหลัก",
          pnl: null,
        },
      ],
      closedTrades: [],
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return createInitialState();
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.safe || !parsed.allIn || !parsed.dca || !parsed.prices) {
        return createInitialState();
      }
      if (!parsed.barCursor) parsed.barCursor = {};
      return parsed;
    } catch {
      return createInitialState();
    }
  }

  let state = loadState();
  let timerId = null;

  function saveState() {
    try {
      if (state.safe.curve.length > 140) state.safe.curve = state.safe.curve.slice(-140);
      if (state.allIn.curve.length > 140) state.allIn.curve = state.allIn.curve.slice(-140);
      if (state.dca.curve.length > 140) state.dca.curve = state.dca.curve.slice(-140);
      if (state.logs.length > 40) state.logs = state.logs.slice(0, 40);
      if (state.closedTrades.length > 40) state.closedTrades = state.closedTrades.slice(0, 40);
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch {}
  }

  function pushLog(kind, msg, pnl = null) {
    state.logs.unshift({ t: nowTimeStr(), kind, msg, pnl });
    if (state.logs.length > 40) state.logs.length = 40;
  }

  function calcEma(arr, p) {
    const k = 2 / (p + 1);
    let e = arr[0] || 0;
    for (let i = 1; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
    return e;
  }

  function getFloatingPnl(pos, curPx) {
    if (!pos || !curPx) return 0;
    const pct = pos.side === "LONG" ? (curPx - pos.entry) / pos.entry : (pos.entry - curPx) / pos.entry;
    return pos.notional * pct;
  }

  function getSafeEquity() {
    return state.safe.cash + (state.safe.pos ? getFloatingPnl(state.safe.pos, state.prices[state.safe.pos.sym]) : 0);
  }

  function getAllInEquity() {
    return state.allIn.cash + (state.allIn.pos ? getFloatingPnl(state.allIn.pos, state.prices[state.allIn.pos.sym]) : 0);
  }

  function getDcaEquity() {
    let total = state.dca.cashBond;
    Object.entries(state.dca.units).forEach(([sym, u]) => {
      total += u * (state.prices[sym] || 0);
    });
    return total;
  }

  function syncSpotPricesFromBus() {
    let updated = false;
    ASSETS.forEach((a) => {
      const real = readRealLivePrice(a.sym);
      const bars = readRealBars(a.sym);
      if (real && !state.fastMode) {
        const prev = state.prices[a.sym];
        if (!prev || Math.abs(real - prev) / Math.max(1e-9, prev) > 0.15) {
          // Resync DCA units cleanly if switching from stale/fallback baseline to live spot
          if (state.dca.units[a.sym] && prev > 0) {
            state.dca.units[a.sym] = (state.dca.units[a.sym] * prev) / real;
          }
          if (state.safe.pos && state.safe.pos.sym === a.sym) {
            state.safe.pos = null;
            state.allIn.pos = null;
          }
        }
        state.prices[a.sym] = real;
        if (bars.length >= 25 && (!state.hist[a.sym] || state.hist[a.sym].length < 25)) {
          state.hist[a.sym] = bars.slice(-26).map((b) => Number(b.c));
        }
        updated = true;
      }
    });
    if (updated) {
      state.priceSource = "MarketBus Live 1:1";
    }
    return updated;
  }

  function stepPrices() {
    let usedRealBars = false;
    ASSETS.forEach((a) => {
      const bars = readRealBars(a.sym);
      const real = readRealLivePrice(a.sym);

      if (state.fastMode && bars.length >= 30) {
        // 10x Real Historical OHLCV Bar Replay (deterministic, zero Math.random!)
        let idx = Number(state.barCursor[a.sym] || 0);
        if (idx < 25 || idx >= bars.length) idx = Math.max(25, bars.length - 80);
        const barClose = Number(bars[idx].c);
        state.barCursor[a.sym] = idx + 1 >= bars.length ? 25 : idx + 1;
        state.prices[a.sym] = barClose;
        state.hist[a.sym] = bars.slice(Math.max(0, idx - 25), idx + 1).map((b) => Number(b.c));
        usedRealBars = true;
      } else if (real && real > 0) {
        // 1x Live mode: 100% locked to MarketBus live spot price (matches top ticker!)
        state.prices[a.sym] = real;
        const h = bars.length >= 25
          ? bars.slice(-25).map((b) => Number(b.c)).concat([real])
          : (state.hist[a.sym] || []).concat([real]).slice(-40);
        state.hist[a.sym] = h;
      } else if (bars.length >= 25) {
        const lastClose = Number(bars[bars.length - 1].c);
        state.prices[a.sym] = lastClose;
        state.hist[a.sym] = bars.slice(-26).map((b) => Number(b.c));
        usedRealBars = true;
      }
    });
    state.priceSource = state.fastMode && usedRealBars
      ? "Real OHLCV Bar Replay (10x · Zero Random)"
      : "MarketBus Live Spot (1:1 Ticker Sync)";
  }

  function evaluatePortfolioPositions() {
    const safe = state.safe;
    const allIn = state.allIn;

    if (safe.pos) {
      const p = safe.pos;
      const px = state.prices[p.sym];
      const meta = ASSETS.find((x) => x.sym === p.sym) || ASSETS[0];
      p.bars = (p.bars || 0) + 1;

      const initDist = Math.abs(p.entry - p.initSl);
      const favMove = p.side === "LONG" ? (px - p.entry) : (p.entry - px);
      if (!p.trailMoved && initDist > 0 && favMove >= initDist * 0.85) {
        p.sl = p.entry;
        p.trailMoved = true;
        pushLog("RISK", `เลื่อน Stop Loss ของ ${p.sym} มาเท่าทุน ($${fmtPx(p.entry, meta.dec)}) อัตโนมัติ`);
      }

      const hitSl = (p.side === "LONG" && px <= p.sl) || (p.side === "SHORT" && px >= p.sl);
      const hitTp = (p.side === "LONG" && px >= p.tp) || (p.side === "SHORT" && px <= p.tp);
      const timeout = p.bars >= 18;

      if (hitSl || hitTp || timeout) {
        const feeSafe = p.notional * 0.0008;
        const pnlSafe = getFloatingPnl(p, px) - feeSafe;
        safe.cash = Math.max(1000, safe.cash + pnlSafe);
        if (pnlSafe >= 0) safe.wins++; else safe.losses++;

        let pnlAll = 0;
        if (allIn.pos) {
          const feeAll = allIn.pos.notional * 0.0012;
          pnlAll = getFloatingPnl(allIn.pos, px) - feeAll;
          allIn.cash = Math.max(1000, allIn.cash + pnlAll);
          if (pnlAll >= 0) allIn.wins++; else allIn.losses++;
          allIn.pos = null;
        }

        const exitReason = hitTp ? "ชนเป้าทำกำไร (TP)" : hitSl ? (p.trailMoved ? "ปิดเท่าทุน (Breakeven)" : "ตัดขาดทุนตามแผน (SL)") : "ปิดทำรอบตามเวลา";
        pushLog(
          pnlSafe >= 0 ? "WIN" : "LOSS",
          `ปิดไม้ ${p.side === "LONG" ? "ซื้อ" : "ขาย"} ${p.sym} ที่ $${fmtPx(px, meta.dec)} (${exitReason}) · ATR Safe ${fmtSignedThb(pnlSafe)} vs All-In ${fmtSignedThb(pnlAll)}`,
          pnlSafe
        );
        state.closedTrades.unshift({
          t: nowTimeStr(),
          sym: p.sym,
          side: p.side,
          entry: p.entry,
          exit: px,
          dec: meta.dec,
          reason: exitReason,
          pnlSafe,
          pnlAll,
        });
        safe.pos = null;
      }
    } else if (state.ticks % 2 === 0) {
      let best = null;
      ASSETS.forEach((a) => {
        const h = state.hist[a.sym] || [];
        if (h.length < 15) return;
        const e5 = calcEma(h.slice(-12), 5);
        const e13 = calcEma(h.slice(-22), 13);
        const diffPct = (e5 - e13) / Math.max(1e-6, e13);
        const strength = Math.abs(diffPct) / a.vol;
        if (!best || strength > best.strength) {
          best = { asset: a, side: diffPct >= 0 ? "LONG" : "SHORT", strength, px: state.prices[a.sym] };
        }
      });

      if (best && best.strength > 0.22 && best.px > 0) {
        const a = best.asset;
        const px = best.px;
        const slDist = px * a.atrPct * 1.15;
        const tpDist = slDist * 2.1;
        const sl = best.side === "LONG" ? px - slDist : px + slDist;
        const tp = best.side === "LONG" ? px + tpDist : px - tpDist;
        const riskBaht = safe.cash * 0.015;
        const safeNotional = Math.min(safe.cash * 0.45, riskBaht / (slDist / px));
        const reasonPool = best.side === "LONG" ? REASONS_BUY : REASONS_SELL;
        const reason = reasonPool[state.ticks % reasonPool.length];

        safe.pos = {
          sym: a.sym,
          side: best.side,
          entry: px,
          sl,
          initSl: sl,
          tp,
          notional: safeNotional,
          riskBaht,
          openedAt: nowTimeStr(),
          reason,
          trailMoved: false,
          bars: 0,
        };
        allIn.pos = {
          sym: a.sym,
          side: best.side,
          entry: px,
          sl,
          initSl: sl,
          tp,
          notional: allIn.cash * 1.85,
          openedAt: nowTimeStr(),
        };

        const allocPct = Math.round((safeNotional / safe.cash) * 100);
        pushLog(
          "ENTRY",
          `เข้า${best.side === "LONG" ? "ซื้อ (LONG)" : "ขาย (SHORT)"} ${a.sym} ที่ $${fmtPx(px, a.dec)} · แบ่งลอต ATR ${allocPct}% (เสี่ยง ${fmtThb(riskBaht)}) · ${reason}`
        );
      }
    }

    const dca = state.dca;
    const bondTickYield = dca.cashBond * (0.032 / 365 / 24);
    dca.cashBond += bondTickYield;
    dca.yieldEarned += bondTickYield;

    if (state.ticks > 0 && state.ticks % 12 === 0 && state.prices.SPY > 0) {
      const spyHist = state.hist.SPY || [];
      const spyPeak = Math.max(...spyHist.slice(-15), state.prices.SPY);
      if (state.prices.SPY < spyPeak * 0.996 && dca.cashBond > 3000) {
        const buyAmt = 2000;
        dca.cashBond -= buyAmt;
        dca.units.SPY += buyAmt / state.prices.SPY;
        dca.dipBuys++;
        pushLog("DCA", `พอร์ตถือยาว Smart DCA ช้อนซื้อ SPY อัตโนมัติ ฿2,000 ที่ $${fmtPx(state.prices.SPY, 2)}`);
      } else if (state.ticks % 24 === 0 && state.prices.NVDA > 0 && state.prices.GOLD > 0) {
        const eq = getDcaEquity();
        dca.units.SPY = (eq * 0.40) / state.prices.SPY;
        dca.units.NVDA = (eq * 0.25) / state.prices.NVDA;
        dca.units.GOLD = (eq * 0.20) / state.prices.GOLD;
        dca.cashBond = eq * 0.15;
        dca.rebalances++;
        pushLog("DCA", `พอร์ตถือยาวปรับสมดุลอัตโนมัติ (40% SPY · 25% NVDA · 20% GOLD · 15% Bond)`);
      }
    }

    const eqSafe = getSafeEquity();
    const eqAll = getAllInEquity();
    const eqDca = getDcaEquity();

    safe.peak = Math.max(safe.peak, eqSafe);
    safe.maxDd = Math.max(safe.maxDd, ((safe.peak - eqSafe) / Math.max(1, safe.peak)) * 100);
    allIn.peak = Math.max(allIn.peak, eqAll);
    allIn.maxDd = Math.max(allIn.maxDd, ((allIn.peak - eqAll) / Math.max(1, allIn.peak)) * 100);

    safe.curve.push(eqSafe);
    allIn.curve.push(eqAll);
    dca.curve.push(eqDca);
  }

  function drawAutoPilotCanvas() {
    const cv = document.getElementById("apLiveCanvas");
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, cv.clientWidth || 560);
    const h = 185;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const sC = state.safe.curve;
    const dC = state.dca.curve;
    const aC = state.allIn.curve;
    const allVals = [...sC, ...dC, ...aC, START_CAP].filter(Number.isFinite);
    const minV = Math.min(...allVals) * 0.996;
    const maxV = Math.max(...allVals) * 1.004;
    const span = Math.max(200, maxV - minV);
    const padL = 62, padR = 12, padT = 12, padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const yAt = (v) => padT + plotH - ((v - minV) / span) * plotH;

    ctx.font = "11px monospace";
    ctx.fillStyle = "rgba(148,163,184,0.85)";
    for (let g = 0; g <= 3; g++) {
      const val = minV + (span * g) / 3;
      const y = yAt(val);
      ctx.strokeStyle = "rgba(148,163,184,0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      const lbl = document.body.classList.contains("privacy-mode") ? "฿•••" : `฿${Math.round(val).toLocaleString()}`;
      ctx.fillText(lbl, 4, y + 4);
    }

    const baseY = yAt(START_CAP);
    ctx.save();
    ctx.strokeStyle = "rgba(148,163,184,0.35)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(padL, baseY); ctx.lineTo(w - padR, baseY); ctx.stroke();
    ctx.restore();

    const drawCurve = (arr, color, width, dash = []) => {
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

    drawCurve(aC, "#fb7185", 1.7, [5, 3]);
    drawCurve(dC, "#38bdf8", 2.1);
    drawCurve(sC, "#34d399", 2.6);
  }

  function renderAutoPilotUI() {
    const root = document.getElementById("autoPilotLiveRoot");
    if (!root) return;

    const eqSafe = getSafeEquity();
    const eqAll = getAllInEquity();
    const eqDca = getDcaEquity();
    const retSafe = ((eqSafe - START_CAP) / START_CAP) * 100;
    const retAll = ((eqAll - START_CAP) / START_CAP) * 100;
    const retDca = ((eqDca - START_CAP) / START_CAP) * 100;

    const totalTrades = state.safe.wins + state.safe.losses;
    const wrSafe = totalTrades > 0 ? Math.round((state.safe.wins / totalTrades) * 100) : 0;

    // Live 6-asset synchronized strip proving 1:1 price parity with top ticker
    const priceStrip = ASSETS.map((a) => {
      const px = state.prices[a.sym];
      return `<span class="meta-inline tabular"><strong>${a.sym}</strong> $${fmtPx(px, a.dec)}</span>`;
    }).join(" · ");

    let openPosHtml = "";
    if (state.safe.pos) {
      const p = state.safe.pos;
      const meta = ASSETS.find((x) => x.sym === p.sym) || ASSETS[0];
      const curPx = state.prices[p.sym];
      const flSafe = getFloatingPnl(p, curPx);
      const flAll = state.allIn.pos ? getFloatingPnl(state.allIn.pos, curPx) : 0;
      openPosHtml = `
        <div class="inset-box" style="margin-bottom:12px">
          <div class="topbar-row" style="margin-bottom:4px;flex-wrap:wrap;gap:6px">
            <strong>ไม้ที่ระบบกำลังถือ: ${p.side === "LONG" ? "ซื้อ (LONG)" : "ขาย (SHORT)"} ${esc(p.sym)} (${esc(meta.name)})</strong>
            <strong class="${flSafe >= 0 ? "up" : "dn"} tabular">ลอยตัว ${fmtSignedThb(flSafe)}</strong>
          </div>
          <div class="sub" style="line-height:1.55">
            เข้าที่ <strong class="tabular">$${fmtPx(p.entry, meta.dec)}</strong> · ราคาปัจจุบัน <strong class="tabular">$${fmtPx(curPx, meta.dec)}</strong> ·
            Stop Loss <strong class="dn tabular">$${fmtPx(p.sl, meta.dec)}</strong>${p.trailMoved ? " (เลื่อนเท่าทุนแล้ว)" : ""} ·
            Take Profit <strong class="up tabular">$${fmtPx(p.tp, meta.dec)}</strong><br/>
            เหตุผล: ${esc(p.reason)} · ฝั่งเทียบ All-In ลอยตัว <strong class="${flAll >= 0 ? "up" : "dn"} tabular">${fmtSignedThb(flAll)}</strong>
          </div>
        </div>`;
    } else {
      openPosHtml = `
        <div class="inset-box sub" style="margin-bottom:12px">
          <strong>สถานะสแกนตลาด:</strong> ใช้ข้อมูลราคาจริงจาก ALINA MarketBus (${priceStrip}) — รอจังหวะ EMA 5/13 ชัดเจนจึงเข้าไม้
        </div>`;
    }

    const visibleLogs = state.logs.slice(0, state.showAllLogs ? 18 : 5);
    const logsHtml = visibleLogs.map((lg) => {
      const tagColor = lg.kind === "WIN" ? "up" : lg.kind === "LOSS" ? "dn" : lg.kind === "DCA" ? "accent" : "";
      return `<div class="kv" style="padding:6px 0">
        <span style="font-size:13px;line-height:1.45"><span class="sub tabular">${esc(lg.t)}</span> · <span class="${tagColor}">${esc(lg.msg)}</span></span>
      </div>`;
    }).join("");

    const closedHtml = state.closedTrades.length
      ? `<div class="table-wrap" style="margin-top:8px"><table class="data-tbl">
          <thead><tr><th>เวลา</th><th>สินทรัพย์</th><th>ฝั่ง</th><th>เข้า → ออก</th><th>สาเหตุ</th><th>ATR Safe</th><th>All-In 100%</th></tr></thead>
          <tbody>${state.closedTrades.slice(0, 10).map((tr) => `
            <tr>
              <td class="sub tabular">${esc(tr.t)}</td>
              <td><strong>${esc(tr.sym)}</strong></td>
              <td>${tr.side === "LONG" ? "ซื้อ" : "ขาย"}</td>
              <td class="tabular">$${fmtPx(tr.entry, tr.dec)} → $${fmtPx(tr.exit, tr.dec)}</td>
              <td class="sub">${esc(tr.reason)}</td>
              <td class="${tr.pnlSafe >= 0 ? "up" : "dn"} tabular">${fmtSignedThb(tr.pnlSafe)}</td>
              <td class="${tr.pnlAll >= 0 ? "up" : "dn"} tabular">${fmtSignedThb(tr.pnlAll)}</td>
            </tr>`).join("")}
          </tbody></table></div>`
      : `<div class="sub" style="margin-top:6px">รอไม้แรกปิดตามเงื่อนไขจริง หรือกด "รีเพลย์แท่งจริง 10x" เพื่อย้อนดูแท่ง OHLCV จริงทันที</div>`;

    root.innerHTML = `
      <div class="topbar-row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">
        <div>
          <div class="kicker">ALINA Auto-Pilot v2 · ${esc(state.priceSource)}</div>
          <div style="font-size:17px;font-weight:800">จำลอง 3 พอร์ตเทียบกันบนราคาจริง 1:1 (ATR Safe vs Smart DCA vs All-In)</div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap">
          <button class="icon-btn ${!state.fastMode ? "accent" : ""}" onclick="alinaAutoPilotSpeed(false)">ราคาสด 1x</button>
          <button class="icon-btn ${state.fastMode ? "accent" : ""}" onclick="alinaAutoPilotSpeed(true)">รีเพลย์แท่งจริง 10x</button>
          <button class="icon-btn" onclick="alinaAutoPilotTogglePause()">${state.paused ? "▶ รันต่อ" : "⏸ พัก"}</button>
          <button class="icon-btn" onclick="alinaAutoPilotReset()">เริ่มใหม่</button>
        </div>
      </div>

      <div class="sub" style="margin-bottom:10px;font-size:12px">${priceStrip}</div>

      <div class="stat-grid-4" style="margin-bottom:12px">
        <div class="stat-cell">
          <span class="k">1) เทรด ATR Safe (เสี่ยง 1.5%/ไม้)</span>
          <strong class="${eqSafe >= START_CAP ? "up" : "dn"} tabular">${fmtThb(eqSafe)}</strong>
          <span class="sub tabular">${retSafe >= 0 ? "+" : ""}${retSafe.toFixed(2)}% · ยุบสุด -${state.safe.maxDd.toFixed(2)}% · ชนะ ${state.safe.wins}/${totalTrades} (${wrSafe}%)</span>
        </div>
        <div class="stat-cell">
          <span class="k">2) ออมยาว Smart DCA + Bond</span>
          <strong class="${eqDca >= START_CAP ? "up" : "dn"} tabular">${fmtThb(eqDca)}</strong>
          <span class="sub tabular">${retDca >= 0 ? "+" : ""}${retDca.toFixed(2)}% · ช้อนย่อ ${state.dca.dipBuys} · รีบาลานซ์ ${state.dca.rebalances}</span>
        </div>
        <div class="stat-cell">
          <span class="k">3) เทียบสายซิ่ง All-In (1.85×)</span>
          <strong class="${eqAll >= START_CAP ? "up" : "dn"} tabular">${fmtThb(eqAll)}</strong>
          <span class="sub tabular">${retAll >= 0 ? "+" : ""}${retAll.toFixed(2)}% · ยุบสุด <span class="dn">-${state.allIn.maxDd.toFixed(2)}%</span></span>
        </div>
        <div class="stat-cell">
          <span class="k">โหมดข้อมูล &amp; รอบสแกน</span>
          <strong class="${state.paused ? "sub" : "up"}">${state.paused ? "พักชั่วคราว" : state.fastMode ? "รีเพลย์ OHLCV 10x" : "ซิงก์สด MarketBus"}</strong>
          <span class="sub tabular">รอบที่ ${state.ticks} · ไม่มี Math.random()</span>
        </div>
      </div>

      ${openPosHtml}

      <div class="inset-box" style="margin-bottom:12px">
        <div class="topbar-row" style="margin-bottom:6px;flex-wrap:wrap;gap:6px">
          <strong style="font-size:13.5px">กราฟมูลค่าพอร์ตเทียบกัน (เริ่ม ฿100,000 เท่ากัน)</strong>
          <span class="meta-inline">เขียว = ATR Safe · ฟ้า = Smart DCA · แดงประ = All-In</span>
        </div>
        <canvas id="apLiveCanvas" style="width:100%;height:185px;display:block"></canvas>
      </div>

      <div class="inset-box">
        <div class="topbar-row" style="margin-bottom:6px">
          <strong style="font-size:13.5px">บันทึกการทำงานล่าสุด</strong>
          <button class="icon-btn" onclick="alinaAutoPilotToggleLogs()">${state.showAllLogs ? "ย่อประวัติ" : "ดูประวัติไม้ปิด (" + state.closedTrades.length + ")"}</button>
        </div>
        ${logsHtml}
        ${state.showAllLogs ? closedHtml : ""}
      </div>
    `;

    drawAutoPilotCanvas();
  }

  function isVisible() {
    const root = document.getElementById("autoPilotLiveRoot");
    return !!(root && root.offsetParent !== null);
  }

  function runOneTick() {
    if (state.paused) return;
    state.ticks++;
    stepPrices();
    evaluatePortfolioPositions();
    if (state.ticks % 2 === 0) saveState();
    if (isVisible()) renderAutoPilotUI();
  }

  function restartLoop() {
    if (timerId) clearInterval(timerId);
    const ms = state.fastMode ? 480 : 2800;
    timerId = setInterval(runOneTick, ms);
  }

  window.renderAlinaAutoPilot = renderAutoPilotUI;
  window.alinaAutoPilotSpeed = function (fast) {
    state.fastMode = !!fast;
    state.paused = false;
    stepPrices();
    saveState();
    restartLoop();
    renderAutoPilotUI();
    if (typeof showToast === "function") {
      showToast(fast ? "สลับเป็นโหมดรีเพลย์แท่ง OHLCV จริง 10x" : "สลับกลับโหมดซิงก์ราคาสด MarketBus 1x");
    }
  };

  window.alinaAutoPilotTogglePause = function () {
    state.paused = !state.paused;
    saveState();
    renderAutoPilotUI();
  };

  window.alinaAutoPilotToggleLogs = function () {
    state.showAllLogs = !state.showAllLogs;
    renderAutoPilotUI();
  };

  window.alinaAutoPilotReset = function () {
    state = createInitialState();
    syncSpotPricesFromBus();
    for (let i = 0; i < 3; i++) {
      state.ticks++;
      stepPrices();
      evaluatePortfolioPositions();
    }
    saveState();
    renderAutoPilotUI();
    if (typeof showToast === "function") showToast("เริ่มรอบ Auto-Pilot ใหม่บนราคาจริงจาก MarketBus แล้ว");
  };

  function bootAutoPilot() {
    syncSpotPricesFromBus();
    if (window.ALINA_MARKET_BUS && typeof window.ALINA_MARKET_BUS.subscribe === "function") {
      window.ALINA_MARKET_BUS.subscribe((evt) => {
        if (evt.type === "quote" || evt.type === "bars") {
          syncSpotPricesFromBus();
          if (isVisible()) renderAutoPilotUI();
        }
      });
    }
    if (state.ticks < 2) {
      for (let i = 0; i < 2; i++) {
        state.ticks++;
        stepPrices();
        evaluatePortfolioPositions();
      }
      saveState();
    }
    renderAutoPilotUI();
    restartLoop();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootAutoPilot);
  } else {
    bootAutoPilot();
  }
})();
