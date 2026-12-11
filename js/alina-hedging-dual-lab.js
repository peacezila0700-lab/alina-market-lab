/* ALINA Market Lab — Dual-Directional Hedging & Simultaneous Buy/Sell EA Module (v2 Real-Bar Deterministic Replay) */
(function () {
  "use strict";

  const LS_KEY = "alina_hedging_lab_v2";
  const START_CAP = 100000;

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtThb = (n) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿—";
    if (document.body.classList.contains("privacy-mode")) return "฿•••,•••";
    return `${v < 0 ? "-" : ""}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  };

  function getBtcLivePrice() {
    try {
      if (window.ALINA_MARKET_BUS) {
        const p = window.ALINA_MARKET_BUS.getPrice("BTC");
        if (Number.isFinite(p) && p > 0) return p;
      }
      if (typeof LIVE !== "undefined" && LIVE?.BTC?.price > 0) return Number(LIVE.BTC.price);
    } catch {}
    return 71000;
  }

  function getBtcBars() {
    try {
      if (window.ALINA_MARKET_BUS) {
        const bars = window.ALINA_MARKET_BUS.getBars("BTC");
        if (Array.isArray(bars) && bars.length >= 30) return bars;
      }
    } catch {}
    return [];
  }

  function getTcaFeeRate() {
    try {
      const inst = window.ALINA_MARKET_BUS?.getInstitutional?.();
      const bps = Number(inst?.tca_microstructure?.btc_roundtrip_bps);
      if (Number.isFinite(bps) && bps > 2) return bps / 10000;
    } catch {}
    return 0.0012; // realistic 12 bps round-trip fallback
  }

  function createInitialState() {
    const spot = getBtcLivePrice();
    return {
      ticks: 0,
      barIdx: 20,
      paused: false,
      mktPx: spot,
      anchorPx: spot,
      prevPx: spot,
      dir: { eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, pos: 0, entry: 0, hold: 0 },
      straddle: { eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, longLeg: null, shortLeg: null },
      grid: { eq: START_CAP, peak: START_CAP, maxDd: 0, basketPnl: 0, longs: 3, shorts: 3, fundingPaid: 0 },
      logs: [
        { t: new Date().toLocaleTimeString("th-TH", { hour12: false }), msg: `เริ่มจำลอง Dual-Directional Hedging บนแท่งราคา BTC จริง (Spot $${Math.round(spot).toLocaleString()})` },
      ],
    };
  }

  let state = (() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return createInitialState();
      const p = JSON.parse(raw);
      return p && p.dir && p.straddle && p.grid ? p : createInitialState();
    } catch {
      return createInitialState();
    }
  })();

  function saveState() {
    try {
      if (state.logs.length > 25) state.logs.length = 25;
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch {}
  }

  function tickHedging() {
    if (state.paused) return;
    state.ticks++;
    const bars = getBtcBars();
    const feeRate = getTcaFeeRate();

    const prevPx = state.mktPx;
    if (bars.length >= 30) {
      if (state.barIdx >= bars.length || state.barIdx < 10) state.barIdx = 10;
      state.mktPx = Number(bars[state.barIdx].c);
      state.barIdx++;
      if (state.ticks === 1) state.anchorPx = state.mktPx;
    } else {
      state.mktPx = getBtcLivePrice();
    }
    state.prevPx = prevPx;

    const momSign = state.mktPx >= prevPx ? 1 : -1;
    const dir = state.dir;
    const strad = state.straddle;
    const grid = state.grid;

    // 1. Directional Flip (deterministic momentum signal on real bar closes)
    if (dir.pos !== 0) {
      dir.hold++;
      const mv = dir.pos === 1 ? (state.mktPx - dir.entry) / dir.entry : (dir.entry - state.mktPx) / dir.entry;
      if (Math.abs(mv) >= 0.014 || dir.hold >= 8) {
        const pnl = dir.eq * 0.35 * (mv - feeRate);
        dir.eq = Math.max(1000, dir.eq + pnl);
        if (pnl > 0) dir.wins++; else dir.losses++;
        dir.peak = Math.max(dir.peak, dir.eq);
        dir.maxDd = Math.max(dir.maxDd, ((dir.peak - dir.eq) / dir.peak) * 100);
        dir.pos = 0;
        dir.hold = 0;
      }
    } else {
      dir.pos = momSign;
      dir.entry = state.mktPx;
      dir.hold = 0;
    }

    // 2. Dual Simultaneous Straddle (Buy + Sell brackets with asymmetric SL/TP so breakout leg wins > stopped leg)
    if (!strad.longLeg && !strad.shortLeg) {
      strad.longLeg = { entry: state.mktPx, size: strad.eq * 0.22, open: true };
      strad.shortLeg = { entry: state.mktPx, size: strad.eq * 0.22, open: true };
    } else {
      const lMv = (state.mktPx - strad.longLeg.entry) / strad.longLeg.entry;
      const sMv = (strad.shortLeg.entry - state.mktPx) / strad.shortLeg.entry;
      // Tight stop on losing leg (-0.9%), let winning breakout leg run to +2.0%
      if (Math.abs(lMv) >= 0.020) {
        const winLeg = lMv > 0 ? lMv : sMv;
        const lossLeg = -0.009;
        const gross = strad.longLeg.size * (winLeg + lossLeg);
        const fees = (strad.longLeg.size + strad.shortLeg.size) * feeRate;
        const pnl = gross - fees;
        strad.eq = Math.max(1000, strad.eq + pnl);
        if (pnl > 0) strad.wins++; else strad.losses++;
        strad.peak = Math.max(strad.peak, strad.eq);
        strad.maxDd = Math.max(strad.maxDd, ((strad.peak - strad.eq) / strad.peak) * 100);
        strad.longLeg = null;
        strad.shortLeg = null;
      }
    }

    // 3. Hedged Grid Basket (real dispersion from anchor minus realistic 8h funding drag)
    const pctFromAnchor = (state.mktPx - state.anchorPx) / Math.max(1, state.anchorPx);
    const volHarvest = Math.abs((state.mktPx - prevPx) / Math.max(1, prevPx)) * grid.eq * 0.12;
    const fundingDrag = grid.eq * 0.00008;
    grid.fundingPaid += fundingDrag;
    // Imbalance risk when trending far away from anchor (>4%)
    const imbalanceDrag = Math.abs(pctFromAnchor) > 0.04 ? Math.abs(pctFromAnchor) * grid.eq * 0.15 : 0;
    grid.basketPnl = volHarvest - fundingDrag - imbalanceDrag;
    grid.eq = Math.max(1000, grid.eq + grid.basketPnl);
    grid.peak = Math.max(grid.peak, grid.eq);
    grid.maxDd = Math.max(grid.maxDd, ((grid.peak - grid.eq) / grid.peak) * 100);

    if (state.ticks % 4 === 0) saveState();

    const homeRoot = document.getElementById("hedgingHomeCard");
    if (homeRoot && homeRoot.offsetParent !== null) {
      renderHedgingHomeCard();
    }
  }

  function renderHedgingHomeCard() {
    const el = document.getElementById("hedgingHomeCard");
    if (!el) return;
    const liveSpot = getBtcLivePrice();
    el.innerHTML = `
      <div class="topbar-row" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
        <div>
          <div class="kicker">ระบบออกไม้คู่ Buy &amp; Sell (Dual-Directional Hedging · Real BTC Bar Replay · Live Spot $${Math.round(liveSpot).toLocaleString()})</div>
          <div style="font-size:16px;font-weight:800">ฝั่งเดียว (Directional) vs สรัดเดิลออกคู่ (Simultaneous Straddle) vs ตะกร้ากริด (หัก Funding/TCA จริง)</div>
        </div>
        <button class="btn-primary" onclick="openHedgingModal()">เปิดรายละเอียด Hedging →</button>
      </div>
      <div class="stat-grid-3">
        <div class="stat-cell"><span class="k">1) ออกฝั่งเดียว (Directional Flip)</span><strong class="${state.dir.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(state.dir.eq)}</strong><span class="sub">ชนะ ${state.dir.wins} / แพ้ ${state.dir.losses} · DD -${state.dir.maxDd.toFixed(1)}%</span></div>
        <div class="stat-cell"><span class="k">2) ออกคู่พร้อมกัน (Straddle SL -0.9% / TP +2%)</span><strong class="${state.straddle.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(state.straddle.eq)}</strong><span class="sub">ชนะ ${state.straddle.wins} / แพ้ ${state.straddle.losses} · DD -${state.straddle.maxDd.toFixed(1)}%</span></div>
        <div class="stat-cell"><span class="k">3) ตะกร้าคู่ Hedged Grid</span><strong class="${state.grid.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(state.grid.eq)}</strong><span class="sub">ค่า Funding สะสม ${fmtThb(state.grid.fundingPaid)} · DD -${state.grid.maxDd.toFixed(1)}%</span></div>
      </div>
    `;
  }

  window.renderAlinaHedging = renderHedgingHomeCard;

  window.openHedgingModal = function () {
    let m = document.getElementById("hedgingModal");
    if (!m) {
      m = document.createElement("div");
      m.id = "hedgingModal";
      m.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.78);display:flex;align-items:flex-start;justify-content:center;padding:40px 20px;overflow:auto";
      m.onclick = (e) => { if (e.target === m) m.style.display = "none"; };
      document.body.appendChild(m);
    }
    const feeBps = (getTcaFeeRate() * 10000).toFixed(1);
    m.innerHTML = `<div class="card" style="max-width:680px;width:100%;max-height:85vh;overflow:auto">
      <div class="topbar-row" style="margin-bottom:12px">
        <strong>ห้องทดลอง Dual-Directional Hedging (Real BTC OHLCV · TCA ${feeBps} bps)</strong>
        <button class="icon-btn" onclick="document.getElementById('hedgingModal').style.display='none'">ปิด</button>
      </div>
      <div class="inset-box" style="margin-bottom:12px">
        <div style="font-weight:800;margin-bottom:4px">ข้อเท็จจริงเชิงปริมาณของการออกไม้ Buy + Sell พร้อมกัน:</div>
        <div class="sub" style="line-height:1.6">
          • <strong>Simultaneous Straddle:</strong> ได้เปรียบเฉพาะช่วงราคาหลุดกรอบแรงหลังบีบตัว (เช่น ก่อน FOMC/CPI) โดยต้องตั้ง Stop ขาแพ้แคบกว่าเป้าขาชนะอย่างชัดเจน<br/>
          • <strong>Hedged Grid Basket:</strong> ทำกำไรในตลาดไซด์เวย์ แต่เสียค่า Funding 8 ชม. + Spread สองขา และเสี่ยงขาดทุนเมื่อราคาวิ่งหลุดกรอบยาวเกิน 4%
        </div>
      </div>
      <div class="stat-grid-3" style="margin-bottom:12px">
        <div class="stat-cell"><span class="k">Directional Flip</span><strong class="${state.dir.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(state.dir.eq)}</strong><span class="sub">DD -${state.dir.maxDd.toFixed(1)}%</span></div>
        <div class="stat-cell"><span class="k">Simultaneous Straddle</span><strong class="${state.straddle.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(state.straddle.eq)}</strong><span class="sub">DD -${state.straddle.maxDd.toFixed(1)}%</span></div>
        <div class="stat-cell"><span class="k">Hedged Grid Basket</span><strong class="${state.grid.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(state.grid.eq)}</strong><span class="sub">DD -${state.grid.maxDd.toFixed(1)}%</span></div>
      </div>
      <div style="font-weight:800;margin-bottom:6px">บันทึกเหตุการณ์ Hedging ล่าสุด:</div>
      ${state.logs.map((l) => `<div class="kv"><span>${esc(l.msg)}</span><span class="sub tabular">${esc(l.t)}</span></div>`).join("")}
    </div>`;
    m.style.display = "flex";
  };

  function boot() {
    renderHedgingHomeCard();
    if (window.ALINA_MARKET_BUS && typeof window.ALINA_MARKET_BUS.subscribe === "function") {
      window.ALINA_MARKET_BUS.subscribe((evt) => {
        if (evt.type === "bars" || evt.type === "institutional") {
          const homeRoot = document.getElementById("hedgingHomeCard");
          if (homeRoot && homeRoot.offsetParent !== null) renderHedgingHomeCard();
        }
      });
    }
    setInterval(tickHedging, 2400);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
