/* ALINA Pro v5 — Flow/Macro, Quant/Super-Bots, Lab/Battle, Psychology & AI Enhancements */
(() => {
  "use strict";

  const PRO_THEME_KEY = "alina_theme_v5";
  const PRO_CCY_KEY = "alina_ccy_v5";
  const MAN_BOT_KEY = "alina_man_vs_bot_v5";
  const PSYCH_KEY = "alina_psych_log_v5";

  const PRO = {
    derivs: null,
    alpha: null,
    screener: null,
    loading: false,
    loaded: false,
    subTab: "flow",
    structSym: "BTC",
    h2hAsset: "BTC",
    h2hA: "",
    h2hB: "",
    compAsset: "BTC",
    compLogic: "MAJORITY_2_OF_3",
    compInd1: "",
    compInd2: "",
    compInd3: "",
    compEmaFast: 12,
    compEmaSlow: 26,
    compRsi: 50,
    compCurve: null,
    compSummary: "",
    replayAsset: "BTC",
    replayIdx: 60,
    replayTimer: null,
  };

  const GLOSSARY_TERMS = [
    ["DSR (Deflated Sharpe Ratio)", "ค่าสถิติปรับลด Sharpe หลังหักจำนวนตัวชี้วัดที่ลองทดสอบทั้งหมด (N=50) + ความเบ้และความโด่ง ช่วยคัดกรองกลยุทธ์ที่ฟลุคชนะ"],
    ["PBO (Probability of Backtest Overfitting)", "โอกาส (%) ที่ตัวชนะในอดีต (In-Sample) จะแพ้ค่ากลางในอนาคต (Out-of-Sample) คำนวณจาก CSCV 6 ส่วน (20 รูปแบบ); ต่ำกว่า 25% ถือว่าแกร่ง"],
    ["HRP (Hierarchical Risk Parity)", "การจัดสัดส่วนพอร์ตด้วย Hierarchical Clustering แบ่งกลุ่มสินทรัพย์ที่มีความสัมพันธ์กันแล้วเฉลี่ยความเสี่ยงแบบ Inverse-Variance เพื่อไม่ให้พอร์ตกระจุกตัว"],
    ["3-State HMM Regime", "โมเดล Markov ซ่อนสถานะเชิง Causal (BULL_CALM / SIDEWAYS_CHOP / HIGH_VOL_CRISIS) ประเมินความน่าจะเป็นสภาวะตลาดจากข้อมูลย้อนหลังเท่านั้น"],
    ["Hurst Exponent (H)", "ค่าชี้พฤติกรรมราคา: H > 0.56 ตลาดมีแนวโน้มชัด (เหมาะสาย Trend), H < 0.44 ตลาดเด้งกลับกรอบ (เหมาะ Mean-Reversion), 0.44–0.56 สัญญาณรบกวน"],
    ["Kalman Filter 1D", "ตัวกรองแนวโน้มแบบปรับตัวลด Noise แบบเรียลไทม์ without lag สะสม วัดระดับ Fair Level และความเร็วความชัน (slope %/day)"],
    ["VPVR (POC / VAH / VAL)", "โปรไฟล์ปริมาณซื้อขายตามระดับราคา: POC = ราคาที่มีการซื้อขายมากสุด, VAH/VAL = ขอบบน-ล่างของโซนมูลค่า 70%"],
    ["Anchored VWAP", "ราคาเฉลี่ยถ่วงน้ำหนักจากจุดเริ่มสำคัญ (Swing Low, Swing High, ต้นไตรมาส) ใช้หาต้นทุนเฉลี่ยของรายใหญ่"],
    ["FVG & Liquidity Sweep", "FVG = ช่องว่างราคา 3 แท่งที่ยังไม่ถูกเติมเต็ม; Liquidity Sweep = การกวาด Stop เหนือ High/ใต้ Low เดิมแล้วดึงกลับ"],
    ["OBI & Whale CVD", "OBI = สัดส่วน Bid vs Ask ใน Orderbook (-1 ถึง +1); CVD = ปริมาณซื้อสุทธิที่เคาะขวาเทียบขายซ้าย พร้อมนับออเดอร์วาฬ ≥$50k"],
    ["Max Pain & DVOL", "Max Pain = ราคาปิดที่ทำให้ออปชันขาดทุนรวมสูงสุด (แม่เหล็กวันหมดอายุ); DVOL = ดัชนีความผันผวนแฝงของ BTC (คล้าย VIX)"],
    ["Fed Net Liquidity", "สภาพคล่องสุทธิในระบบ (งบดุลเฟด WALCL - เงินคงคลัง TGA - RRP); ขาขึ้นหนุนสินทรัพย์เสี่ยง"],
    ["Half-Kelly Sizing", "ขนาดไม้ที่ปลอดภัยกว่า Full Kelly ครึ่งหนึ่ง ลดโอกาส Drawdown รุนแรงแต่ยังโตทบต้นดี (จำกัดเพดาน ≤25%)"],
    ["Triple-Barrier Labeling", "เกณฑ์ติดป้ายผลเทรดในอนาคต: ชน +2×ATR ก่อน (+1), ชน -1.5×ATR ก่อน (-1), หรือครบ 10 วัน (Time Exit)"],
    ["MAE / MFE", "MAE = จุดขาดทุนลอยลึกสุดระหว่างถือไม้ (ใช้วาง Stop); MFE = จุดกำไรสูงสุดระหว่างถือไม้ (ใช้วาง Take-Profit)"],
    ["Risk of Ruin", "โอกาส (%) ที่พอร์ตจะติดลบถึงระดับวิกฤต (-30% หรือ -50%) จาก Win Rate, Payoff RR และ % เสี่ยงต่อไม้"],
  ];

  function safeHtml(s) {
    return typeof window.escHtml === "function"
      ? window.escHtml(s)
      : String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }
  function safeUrl(u) {
    const s = String(u || "").trim();
    return (s.startsWith("https://") || s.startsWith("http://")) ? s : "";
  }
  function num(v, d = 2) {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(d) : "—";
  }
  function getDb() {
    return window.DB || (typeof DB !== "undefined" ? DB : {});
  }
  function getLive() {
    return window.LIVE || (typeof LIVE !== "undefined" ? LIVE : {});
  }
  function getFxThb() {
    const db = getDb();
    const dmFx = PRO.derivs && PRO.derivs.thai_gold_965 && Number(PRO.derivs.thai_gold_965.usdthb);
    if (dmFx > 15 && dmFx < 80) return dmFx;
    const hrFx = db && db.hourly && db.hourly.symbols && db.hourly.symbols.USDTHB && Number(db.hourly.symbols.USDTHB.close);
    return hrFx > 15 ? hrFx : 34.0;
  }
  function getCurrency() {
    return localStorage.getItem(PRO_CCY_KEY) === "USD" ? "USD" : "THB";
  }
  function fmtMoney(thbAmount, digits = 0) {
    const v = Number(thbAmount);
    if (!Number.isFinite(v)) return "—";
    if (getCurrency() === "USD") {
      const usd = v / getFxThb();
      return "$" + usd.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 1) });
    }
    return "฿" + v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function getSpotPrice(sym) {
    const live = getLive();
    const db = getDb();
    if (live && live[sym] && Number(live[sym].price) > 0) return Number(live[sym].price);
    const hr = db && db.hourly && db.hourly.symbols && db.hourly.symbols[sym];
    if (hr && Number(hr.close) > 0) return Number(hr.close);
    const ar = db && db.arena && db.arena.by_asset && db.arena.by_asset[sym];
    if (ar && Number(ar.last_close) > 0) return Number(ar.last_close);
    return 0;
  }

  // ===================== THEME, CURRENCY, GLOSSARY & DEEP LINK =====================
  function applyProTheme(theme) {
    const t = (theme === "light" || theme === "cb") ? theme : "dark";
    document.body.classList.remove("theme-light", "theme-cb");
    if (t === "light") document.body.classList.add("theme-light");
    if (t === "cb") document.body.classList.add("theme-cb");
    localStorage.setItem(PRO_THEME_KEY, t);
    const btn = document.getElementById("themeToggleBtn");
    if (btn) btn.textContent = t === "light" ? "☀️ สว่าง" : t === "cb" ? "👁️ CB" : "🌙 มืด";
  }
  window.toggleProTheme = function () {
    const cur = localStorage.getItem(PRO_THEME_KEY) || "dark";
    const next = cur === "dark" ? "light" : cur === "light" ? "cb" : "dark";
    applyProTheme(next);
    if (typeof window.showToast === "function") window.showToast(`🎨 เปลี่ยนธีมเป็น ${next.toUpperCase()}`);
  };

  function applyProCurrency(c) {
    const ccy = c === "USD" ? "USD" : "THB";
    localStorage.setItem(PRO_CCY_KEY, ccy);
    const btn = document.getElementById("ccyToggleBtn");
    if (btn) btn.textContent = ccy === "USD" ? "$ USD" : "฿ THB";
  }
  window.toggleProCurrency = function () {
    const next = getCurrency() === "THB" ? "USD" : "THB";
    applyProCurrency(next);
    renderProV5();
    if (typeof window.showToast === "function") window.showToast(`💱 สลับหน่วยแสดงผลพอร์ตเป็น ${next}`);
  };

  window.openGlossaryModal = function () {
    let modal = document.getElementById("proGlossaryModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "proGlossaryModal";
      modal.style.cssText = "position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:12px;";
      modal.innerHTML = `
        <div class="card" style="max-width:640px;width:100%;max-height:84vh;overflow:hidden;display:flex;flex-direction:column">
          <div class="card-title">
            <span>📚 พจนานุกรมคำศัพท์สาย Quant (ALINA Pro v5)</span>
            <button class="icon-btn" onclick="closeGlossaryModal()">✖ ปิด</button>
          </div>
          <input id="glossarySearch" type="text" placeholder="🔍 ค้นหาคำศัพท์ เช่น DSR, PBO, HRP, VPVR, Kelly..." oninput="filterProGlossary()" style="margin-bottom:9px" />
          <div id="glossaryList" style="overflow-y:auto;flex:1"></div>
        </div>`;
      modal.addEventListener("click", (e) => { if (e.target === modal) window.closeGlossaryModal(); });
      document.body.appendChild(modal);
    }
    modal.style.display = "flex";
    window.filterProGlossary();
  };
  window.closeGlossaryModal = function () {
    const modal = document.getElementById("proGlossaryModal");
    if (modal) modal.style.display = "none";
  };
  window.filterProGlossary = function () {
    const q = (document.getElementById("glossarySearch")?.value || "").trim().toLowerCase();
    const list = document.getElementById("glossaryList");
    if (!list) return;
    const items = GLOSSARY_TERMS.filter(([t, d]) => !q || t.toLowerCase().includes(q) || d.toLowerCase().includes(q));
    list.innerHTML = items.map(([t, d]) => `
      <div style="padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="font-weight:800;color:var(--accent);font-size:13px">${safeHtml(t)}</div>
        <div class="sub" style="margin-top:2px;line-height:1.45">${safeHtml(d)}</div>
      </div>`).join("") || `<div class="sub">ไม่พบคำศัพท์ที่ค้นหา</div>`;
  };

  function syncDeepLink(tab, sub) {
    try {
      const h = `#tab=${encodeURIComponent(tab)}${sub ? `&sub=${encodeURIComponent(sub)}` : ""}`;
      if (window.location.hash !== h) history.replaceState(null, "", h);
    } catch { /* ignore */ }
  }

  function stopReplayTimer() {
    if (PRO.replayTimer) {
      clearInterval(PRO.replayTimer);
      PRO.replayTimer = null;
      const btn = document.getElementById("replayPlayBtn");
      if (btn) btn.textContent = "▶️ เล่น";
    }
  }

  // Wrap global switchTab + loadRepoData non-destructively
  const origSwitchTab = window.switchTab;
  window.switchTab = function (tab) {
    if (tab !== "pro") stopReplayTimer();
    if (typeof origSwitchTab === "function") origSwitchTab(tab);
    syncDeepLink(tab, tab === "pro" ? PRO.subTab : "");
    if (tab === "pro") {
      if (typeof window.ensureFullBotsLoaded === "function") window.ensureFullBotsLoaded();
      ensureProV5Loaded();
      renderProV5();
    }
  };
  const origLoadRepoData = window.loadRepoData;
  if (typeof origLoadRepoData === "function") {
    window.loadRepoData = async function () {
      await origLoadRepoData();
      await ensureProV5Loaded(true);
    };
  }

  async function fetchFirst(urls) {
    for (const u of urls) {
      if (typeof window.fetchJsonSafe === "function") {
        const res = await window.fetchJsonSafe(u);
        if (res) return res;
      } else {
        try {
          const r = await fetch(`${u}?t=${Math.floor(Date.now() / 30000)}`);
          if (r.ok) return await r.json();
        } catch { /* next */ }
      }
    }
    return null;
  }

  async function ensureProV5Loaded(force = false) {
    if (PRO.loading) return;
    if (PRO.loaded && !force) return;
    PRO.loading = true;
    try {
      const [derivs, alpha, screener] = await Promise.all([
        fetchFirst(["./api/v1/derivatives_macro.json", "./data/pro/derivatives_macro.json"]),
        fetchFirst(["./api/v1/pro_alpha.json", "./data/pro/quant_alpha_v5.json"]),
        fetchFirst(["./api/v1/screener_structure.json", "./data/pro/screener_structure.json"]),
      ]);
      if (derivs) PRO.derivs = derivs;
      if (alpha) PRO.alpha = alpha;
      if (screener) PRO.screener = screener;
      PRO.loaded = Boolean(PRO.derivs || PRO.alpha || PRO.screener);
      renderProV5();
    } finally {
      PRO.loading = false;
    }
  }
  window.ensureProV5Loaded = ensureProV5Loaded;

  window.switchProSubTab = function (sub) {
    if (sub !== "lab") stopReplayTimer();
    PRO.subTab = sub || "flow";
    syncDeepLink("pro", PRO.subTab);
    renderProV5();
  };

  // ===================== MAIN RENDER SHELL =====================
  function renderProV5() {
    const root = document.getElementById("proV5Root");
    if (!root) return;
    const sub = PRO.subTab || "flow";
    const tabs = [
      ["flow", "🌊 Flow & Macro"],
      ["quant", "🧠 Quant & Super-Bots"],
      ["lab", "🧪 Lab & Battle"],
      ["psych", "🧘 จิตวิทยา & วินัย"],
    ];
    let bodyHtml = "";
    const dbReady = Boolean(getDb()?.arena?.by_asset || getDb()?.bots100?.modes);
    if (!PRO.loaded && !PRO.derivs && !PRO.alpha && !PRO.screener && !dbReady) {
      bodyHtml = `<div class="card"><div class="sub">⏳ กำลังโหลดข้อมูล ALINA Pro v5 จาก API...</div></div>`;
    } else if (sub === "flow") {
      bodyHtml = renderFlowSubTab();
    } else if (sub === "quant") {
      bodyHtml = renderQuantSubTab();
    } else if (sub === "lab") {
      bodyHtml = renderLabSubTab();
    } else {
      bodyHtml = renderPsychSubTab();
    }

    root.innerHTML = `
      <div class="card pro-header-card">
        <div class="topbar-row" style="margin-bottom:10px;flex-wrap:wrap">
          <div>
            <div style="font-weight:800;font-size:15px;color:var(--accent);letter-spacing:-.01em">🚀 ALINA Pro v5 — Institutional Suite</div>
            <div class="sub">ชุดเครื่องมือ Quantitative · Microstructure · Lab จำลองกลยุทธ์</div>
          </div>
          <div class="chips">
            <button class="icon-btn" onclick="ensureProV5Loaded(true)">🔄 อัปเดต Pro</button>
            <button class="icon-btn" onclick="openGlossaryModal()">📚 คำศัพท์ Quant</button>
          </div>
        </div>
        <div class="chips pro-subtabs">
          ${tabs.map(([k, lbl]) => `<button class="chip ${sub === k ? "act" : ""}" onclick="switchProSubTab('${k}')">${lbl}</button>`).join("")}
        </div>
      </div>
      <div class="pro-body-grid ${sub === "lab" ? "pro-lab-grid" : ""}">
        ${bodyHtml}
      </div>
    `;

    if (sub === "quant") requestAnimationFrame(drawSuperbotChart);
    if (sub === "lab") {
      requestAnimationFrame(() => {
        drawComposerChart();
        drawH2hChart();
        drawReplayChart();
      });
    }
  }
  window.renderProV5 = renderProV5;

  // ===================== SUB-TAB 1: FLOW & MACRO =====================
  function renderFlowSubTab() {
    const d = PRO.derivs || {};
    const tg = d.thai_gold_965 || {};
    const derivs = d.derivatives_by_asset || {};
    const obi = (d.orderbook_imbalance || {}).BTC || {};
    const obiEth = (d.orderbook_imbalance || {}).ETH || {};
    const cvd = (d.taker_cvd || {}).BTC || {};
    const liq = (d.liquidation_clusters || {}).BTC || {};
    const optsBtc = (d.options || {}).BTC || {};
    const optsEth = (d.options || {}).ETH || {};
    const cme = d.cme_weekend_gap || {};
    const stables = d.stablecoins || {};
    const mem = d.mempool || {};
    const macro = d.macro_liquidity || {};
    const nl = macro.fed_net_liquidity || {};
    const cg = macro.copper_gold || {};
    const dxyB = macro.dxy_beta_60d || {};
    const poly = d.polymarket_odds || [];
    const sec = d.sec_filings || [];
    const fh = d.feed_health || {};
    const catPro = (getDb() && getDb().catalysts && getDb().catalysts.pro_v5) || {};
    const cb = catPro.central_bank_tone || {};
    const nov = catPro.headline_novelty || [];
    const pm = catPro.post_mortem || [];
    const prem = (d.spot_exchange_premium_bps || {}).coinbase_vs_binance_btc_bps;

    const derivRows = Object.entries(derivs).map(([sym, r]) => `
      <div class="kv">
        <span class="k"><strong>${safeHtml(sym)}</strong> (${safeHtml(r.positioning_signal || "Multi-Ex")})</span>
        <span class="v">Fund 8h: <span class="${Number(r.oi_weighted_funding_8h_pct) > 0.03 ? "warn" : ""}">${num(r.oi_weighted_funding_8h_pct, 4)}%</span> · Ann ${num(r.funding_ann_pct, 1)}% · OI $${num(r.agg_oi_usd_m, 1)}M</span>
      </div>`).join("") || `<div class="sub">ไม่มีข้อมูล Funding/OI</div>`;

    const liqHtml = (liq.long_liq_zones || []).length ? `
      <div class="ind-strip">
        ${(liq.long_liq_zones || []).map((z) => `<div class="ind-box"><div class="k">Long Liq ${safeHtml(z.leverage)} (${num(z.dist_pct, 1)}%)</div><div class="v down">$${Number(z.price).toLocaleString()} ($${num(z.est_usd_m, 0)}M)</div></div>`).join("")}
        ${(liq.short_liq_zones || []).map((z) => `<div class="ind-box"><div class="k">Short Liq ${safeHtml(z.leverage)} (${num(z.dist_pct, 1)}%)</div><div class="v up">$${Number(z.price).toLocaleString()} ($${num(z.est_usd_m, 0)}M)</div></div>`).join("")}
      </div>` : `<div class="sub">ไม่มีข้อมูล Cluster</div>`;

    const dxyHtml = Object.entries(dxyB).map(([s, v]) => `
      <div class="ind-box"><div class="k">${safeHtml(s)} vs DXY</div><div class="v ${v.beta_60d < 0 ? "down" : "up"}">β ${num(v.beta_60d, 2)} (r=${num(v.corr_60d, 2)})</div></div>`).join("");

    const feedKeys = Object.entries(fh);
    const okFeeds = feedKeys.filter(([, v]) => v && v.status === "OK").length;

    return `
      <div class="card" style="border-color:var(--warn)">
        <div class="card-title">
          <span>🥇 ทองคำแท่งไทย 96.5% Fair Value (XAU × USDTHB)</span>
          <span class="sub">${safeHtml(d.generated_utc || "")}</span>
        </div>
        <div class="kv"><span class="k">ราคากลางยุติธรรม 1 บาท</span><span class="v warn" style="font-size:16px">฿${Number(tg.fair_thb_per_baht || 0).toLocaleString()}</span></div>
        <div class="kv"><span class="k">ประมาณการรับซื้อ / ขายออกสมาคมฯ</span><span class="v">฿${Number(tg.bar_bid_approx_thb || 0).toLocaleString()} / ฿${Number(tg.bar_ask_approx_thb || 0).toLocaleString()}</span></div>
        <div class="sub" style="margin-top:6px">${safeHtml(tg.note_th || "")}</div>
      </div>

      <div class="card">
        <div class="card-title"><span>📈 Multi-Exchange Funding &amp; Open Interest + Coinbase Premium</span></div>
        ${derivRows}
        <div class="kv"><span class="k">Coinbase vs Binance BTC Spot Premium</span><span class="v ${Number(prem) >= 0 ? "up" : "down"}">${prem !== null && prem !== undefined ? `${num(prem, 2)} bps` : "—"}</span></div>
      </div>

      <div class="card">
        <div class="card-title"><span>🐋 Orderbook Imbalance (OBI), Taker CVD &amp; Liquidation Clusters</span></div>
        <div class="ind-strip">
          <div class="ind-box"><div class="k">BTC OBI Top-20</div><div class="v ${Number(obi.obi_pct) >= 0 ? "up" : "down"}">${num(obi.obi_pct, 2)}% (${safeHtml(obi.bias || "—")})</div></div>
          <div class="ind-box"><div class="k">ETH OBI Top-20</div><div class="v ${Number(obiEth.obi_pct) >= 0 ? "up" : "down"}">${num(obiEth.obi_pct, 2)}% (${safeHtml(obiEth.bias || "—")})</div></div>
          <div class="ind-box"><div class="k">BTC Taker CVD Net</div><div class="v ${Number(cvd.net_cvd_usd_m) >= 0 ? "up" : "down"}">$${num(cvd.net_cvd_usd_m, 2)}M (${safeHtml(cvd.pressure || "—")})</div></div>
          <div class="ind-box"><div class="k">Taker Buy Ratio</div><div class="v">${num(cvd.taker_buy_pct, 1)}% ($${num(cvd.taker_buy_usd_m, 2)}M)</div></div>
        </div>
        <div class="sub" style="margin:8px 0 4px">⚡ จุดล้างพอร์ต (BTC Estimated Liquidation Clusters)</div>
        ${liqHtml}
      </div>

      <div class="card">
        <div class="card-title"><span>🎯 Deribit Options Max Pain &amp; DVOL + Stablecoins + Mempool + CME Gap</span></div>
        <div class="kv"><span class="k">BTC Max Pain (${safeHtml(optsBtc.expiry || "—")})</span><span class="v">$${Number(optsBtc.max_pain || 0).toLocaleString()} (${num(optsBtc.dist_to_max_pain_pct, 2)}%) · DVOL ${num(optsBtc.dvol, 1)} · PCR ${num(optsBtc.put_call_oi_ratio, 2)}</span></div>
        <div class="kv"><span class="k">ETH Max Pain (${safeHtml(optsEth.expiry || "—")})</span><span class="v">$${Number(optsEth.max_pain || 0).toLocaleString()} · Mean IV ${num(optsEth.mean_mark_iv_pct, 1)}%</span></div>
        <div class="kv"><span class="k">DefiLlama Stablecoins (${safeHtml(stables.flow_signal || "—")})</span><span class="v">$${num(stables.total_mcap_usd_b, 2)}B (7d ${num(stables.chg_7d_pct, 2)}% · USDT ${num(stables.usdt_dominance_pct, 1)}%)</span></div>
        <div class="kv"><span class="k">Bitcoin Mempool Fees (${safeHtml(mem.congestion || "—")})</span><span class="v">${mem.fastest_sat_vb ?? "?"} sat/vB (1h: ${mem.hour_sat_vb ?? "?"})</span></div>
        <div class="kv"><span class="k">CME Weekend Reference Gap</span><span class="v">${cme.gap_pct !== null && cme.gap_pct !== undefined ? `${num(cme.gap_pct, 2)}% (Fri $${cme.friday_cme_ref_px})` : "รอตลาดปิดสุดสัปดาห์"}</span></div>
      </div>

      <div class="card">
        <div class="card-title"><span>🏛️ FRED Macro Liquidity &amp; 60d DXY Betas</span></div>
        <div class="kv"><span class="k">Fed Net Liquidity (WALCL − TGA − RRP)</span><span class="v ${nl.regime === "EXPANDING" ? "up" : "down"}">$${num(nl.net_liq_usd_bn, 1)}B (4w ${num(nl.delta_4w_usd_bn, 1)}B · ${safeHtml(nl.regime || "—")})</span></div>
        <div class="kv"><span class="k">HY Credit OAS / Stress</span><span class="v">${num(macro.hy_credit_oas_pct, 2)}% (${safeHtml(macro.stress_flag || "NORMAL")})</span></div>
        <div class="kv"><span class="k">Yield Curve 10Y-2Y / 10Y-3M</span><span class="v">${num(macro.yield_curve_10y2y, 2)}% / ${num(macro.yield_curve_10y3m, 2)}%</span></div>
        <div class="kv"><span class="k">10Y Real Yield / US M2 YoY</span><span class="v">${num(macro.real_yield_10y_pct, 2)}% / ${num(macro.us_m2_yoy_pct, 2)}%</span></div>
        <div class="kv"><span class="k">Copper/Gold Growth Ratio (20d)</span><span class="v">${num(cg.ratio_x1000, 2)} (${num(cg.chg_20d_pct, 2)}% · ${safeHtml(cg.regime || "—")})</span></div>
        <div class="ind-strip" style="margin-top:8px">${dxyHtml}</div>
      </div>

      <div class="card">
        <div class="card-title"><span>🎲 Polymarket Macro Odds &amp; SEC EDGAR Filings</span></div>
        ${poly.slice(0, 6).map((m) => `<div class="kv"><span class="k">${safeHtml(m.question)}</span><span class="v accent">${num(m.yes_pct, 1)}% YES ($${num(m.vol_24h_usd_k, 0)}K)</span></div>`).join("") || `<div class="sub">ไม่มีตลาด Polymarket</div>`}
        <div style="margin-top:9px;padding-top:8px;border-top:1px solid var(--border)">
          <div class="sub" style="font-weight:700;margin-bottom:5px">📑 SEC EDGAR Recent Filings (NVDA / AAPL / TSLA)</div>
          ${sec.slice(0, 6).map((f) => {
            const u = safeUrl(f.url);
            return `<div class="news-item"><strong>${safeHtml(f.ticker)}</strong> [${safeHtml(f.form)}] ${safeHtml(f.date)} ${u ? `<a href="${safeHtml(u)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">เปิดเอกสาร →</a>` : ""}</div>`;
          }).join("") || `<div class="sub">ไม่มีเอกสาร SEC ล่าสุด</div>`}
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>📰 Central Bank Tone, News Novelty &amp; Post-Mortem</span></div>
        <div class="kv"><span class="k">น้ำเสียงธนาคารกลาง (Fed/ECB/BOJ)</span><span class="v ${cb.tone === "HAWKISH" ? "down" : cb.tone === "DOVISH" ? "up" : ""}">${safeHtml(cb.tone || "NEUTRAL")} (Hawk ${cb.hawkish_hits || 0} / Dove ${cb.dovish_hits || 0})</span></div>
        ${pm.slice(0, 4).map((p) => `<div class="news-item"><strong>${safeHtml(p.asset)}</strong> (${num(p.move_24h_pct, 2)}%): ${safeHtml(p.summary_th)}</div>`).join("")}
        ${nov.slice(0, 4).map((n) => `<div class="news-item"><span class="badge b-mid">Score ${n.score}</span> [${safeHtml(n.outlet)}] ${safeHtml(n.title)}</div>`).join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>🛰️ Live Feed Health &amp; Latency Matrix (${okFeeds}/${feedKeys.length} OK)</span></div>
        <div class="ind-strip">
          ${feedKeys.map(([k, v]) => `
            <div class="ind-box">
              <div class="k">${safeHtml(k)}</div>
              <div class="v ${v.status === "OK" ? "up" : v.stale_fallback ? "warn" : "down"}" style="font-size:12px">
                ${v.status === "OK" ? `OK · ${v.latency_ms}ms` : v.stale_fallback ? "STALE CACHE" : "FAIL"}
              </div>
            </div>`).join("")}
        </div>
      </div>
    `;
  }

  // ===================== SUB-TAB 2: QUANT & SUPER-BOTS =====================
  function renderQuantSubTab() {
    const q = PRO.alpha || {};
    const dsr = q.dsr_pbo || {};
    const pbo = dsr.pbo_cscv || {};
    const tb = q.triple_barrier || {};
    const rob = q.robustness_audit || {};
    const reg = q.regimes_and_signals || {};
    const ps = q.portfolio_and_superbots || {};
    const hl = q.history_and_league || {};
    const sbs = ps.superbots || {};
    const parity = ps.research_to_live_parity || {};
    const mktHmm = reg.market_hmm || {};
    const hrp = ps.hrp_weights || {};
    const kelly = ps.kelly_sizing || {};

    return `
      <div class="card" style="border-color:var(--up)">
        <div class="card-title">
          <span>🏦 3 Institutional Super-Bots (เริ่ม ${fmtMoney(10000)} · Strictly Causal)</span>
          <span class="sub">Cash Buffer: ${ps.dynamic_cash_buffer_pct ?? "?"}%</span>
        </div>
        <div class="chart-wrap" style="height:200px;margin-bottom:10px"><canvas id="proSuperbotCanvas"></canvas></div>
        ${Object.entries(sbs).map(([k, b]) => `
          <div style="padding:8px 0;border-bottom:1px solid var(--border)">
            <div class="kv" style="border:0;padding:0">
              <span class="k"><strong>${safeHtml(k)}</strong><br/><small>${safeHtml(b.label_th || "")}</small></span>
              <span class="v ${Number(b.net_ret_pct) >= 0 ? "up" : "down"}"><strong>${fmtMoney(b.equity_end_thb)}</strong> (${num(b.net_ret_pct, 2)}%)</span>
            </div>
            <div class="sub">Sharpe ${num(b.sharpe, 2)} · Calmar ${num(b.calmar, 2)} · MaxDD ${num(b.max_dd_pct, 1)}% · Trades ${b.n_trades} · WR ${num(b.win_rate_pct, 1)}%</div>
            <div class="sub">Cost Stress: ${Object.entries(b.cost_sensitivity_1x_to_5x || {}).map(([m, v]) => `${m}:${num(v, 1)}%`).join(" · ")}</div>
          </div>`).join("") || `<div class="sub">ยังไม่มีข้อมูล Super-Bots</div>`}
        <div class="sub" style="margin-top:8px">
          🔄 <strong>Research-to-Live Parity:</strong> Arena Top ${safeHtml(parity.arena_top_indicator || "—")} (${num(parity.arena_top_ret_pct, 2)}%) vs Live D1 ${safeHtml(parity.live_d1_top_bot || "—")} (${num(parity.live_d1_top_ret_pct, 2)}%) · Gap ${num(parity.d1_vs_arena_gap_pct, 2)}%
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>⚖️ Hierarchical Risk Parity (HRP) + EWMA Vol Target 15% + Half-Kelly</span></div>
        ${Object.entries(hrp).map(([sym, w]) => {
          const kRow = kelly[sym] || {};
          return `
            <div class="kv">
              <span class="k"><strong>${safeHtml(sym)}</strong> (EWMA Vol ${num(kRow.ewma_ann_vol_pct, 1)}% · Half-Kelly ${num(kRow.half_kelly_pct, 1)}%)</span>
              <span class="v accent">HRP ${(w * 100).toFixed(1)}% · Rec ${num(kRow.recommended_pos_pct, 1)}%</span>
            </div>`;
        }).join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>🧭 Causal 3-State HMM Regime, Hurst Router &amp; Kalman 1D</span></div>
        <div class="kv">
          <span class="k">Market HMM State</span>
          <span class="v">${safeHtml(mktHmm.dominant_state || "—")} (Bull ${(Number(mktHmm.BULL_CALM || 0) * 100).toFixed(0)}% / Chop ${(Number(mktHmm.SIDEWAYS_CHOP || 0) * 100).toFixed(0)}% / Crisis ${(Number(mktHmm.HIGH_VOL_CRISIS || 0) * 100).toFixed(0)}%)</span>
        </div>
        ${Object.entries(reg.hurst_router || {}).map(([sym, h]) => {
          const kf = (reg.kalman_trend || {})[sym] || {};
          return `
            <div class="kv">
              <span class="k"><strong>${safeHtml(sym)}</strong> · H=${num(h.hurst, 2)} [${safeHtml(h.regime)}]</span>
              <span class="v">Kalman ${safeHtml(kf.trend_dir || "—")} (${num(kf.slope_pct_per_day, 2)}%/d)</span>
            </div>`;
        }).join("")}
        <div class="sub" style="margin:8px 0 4px;font-weight:700">🔗 Pairs Cointegration Z-Score Radar</div>
        ${(reg.pairs_cointegration || []).map((p) => `
          <div class="kv">
            <span class="k">${safeHtml(p.pair)} (β=${num(p.hedge_ratio, 2)} · HL ${num(p.half_life_days, 0)}d · ADF ${num(p.adf_t_stat, 2)})</span>
            <span class="v ${Math.abs(p.z_score) >= 2 ? "warn" : ""}">Z=${num(p.z_score, 2)} · ${safeHtml(p.signal)}</span>
          </div>`).join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>🔬 Anti-Overfit Audit: DSR (N=${dsr.n_trials || 50}), CSCV PBO &amp; Triple-Barrier</span></div>
        <div class="ind-strip">
          <div class="ind-box"><div class="k">CSCV PBO (6 Slices)</div><div class="v ${Number(pbo.pbo_pct) < 25 ? "up" : Number(pbo.pbo_pct) < 45 ? "warn" : "down"}">${num(pbo.pbo_pct, 1)}% (${safeHtml(pbo.verdict || "")})</div></div>
          <div class="ind-box"><div class="k">DSR ≥ 0.95 Count</div><div class="v">${dsr.n_stat_sig_dsr_95 ?? 0} / ${dsr.n_trials || 50}</div></div>
          <div class="ind-box"><div class="k">Plateau Score</div><div class="v">${num((rob.parameter_plateau || {}).overall_plateau_score, 1)} / 100</div></div>
          <div class="ind-box"><div class="k">Lucky-Spike Flags</div><div class="v warn">${(rob.regime_concentration || {}).n_lucky_spike_flags ?? 0} ตัว</div></div>
        </div>
        <div class="sub" style="margin:8px 0 4px">หมายเหตุ: มี 0 ตัวที่ได้ DSR≥0.95 ใน 180 วันล่าสุด แสดงว่ายังต้องคัดกรองเข้มงวด ไม่หลงเชื่อผลฟลุคสั้น ๆ</div>
        ${Object.entries(tb).map(([sym, t]) => `
          <div class="kv">
            <span class="k"><strong>${safeHtml(sym)}</strong> Barrier (+2ATR/${t.current_barriers?.tp_price} · -1.5ATR/${t.current_barriers?.sl_price})</span>
            <span class="v">TP ${num(t.tp_hit_pct, 1)}% / SL ${num(t.sl_hit_pct, 1)}% / Time ${num(t.time_exit_pct, 1)}%</span>
          </div>`).join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>📉 Crash Simulator (2020 COVID &amp; 2022) + Analogs + Seasonality</span></div>
        ${Object.entries(ps.crash_simulator || {}).map(([win, c]) => `
          <div class="kv">
            <span class="k"><strong>${safeHtml(win)}</strong> (${safeHtml(c.window)})</span>
            <span class="v">B&amp;H DD ${num(c.bh_5asset_ew?.max_dd_pct, 1)}% → TrendStop DD <span class="up">${num(c.algo_trend_stop?.max_dd_pct, 1)}%</span> (รอด ${num(c.algo_trend_stop?.dd_saved_pct, 1)}%)</span>
          </div>`).join("")}
        ${Object.entries(hl.historical_analogs || {}).map(([sym, a]) => `
          <div style="margin-top:7px">
            <div class="sub" style="font-weight:700">🕰️ ${safeHtml(sym)} Top-3 Historical Analogs (เฉลี่ย +5d ${num(a.avg_fwd_5d_pct, 2)}% / +21d ${num(a.avg_fwd_21d_pct, 2)}%)</div>
            ${(a.top_3_analogs || []).map((m) => `<div class="kv"><span class="k">${safeHtml(m.date)} (คล้าย ${num(m.similarity_pct, 1)}%)</span><span class="v">5d ${num(m.fwd_5d_pct, 2)}% · 21d ${num(m.fwd_21d_pct, 2)}%</span></div>`).join("")}
          </div>`).join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>🏆 Divisions (PREMIER / DIV2 / RELEGATION), Session Heatmap &amp; Redundancy</span></div>
        ${["PREMIER", "DIV2", "RELEGATION"].map((div) => {
          const rows = ((hl.divisions || {})[div] || []).slice(0, 5);
          return `<div class="sub" style="font-weight:700;margin-top:6px">${safeHtml(div)}</div>` + rows.map((r) => `
            <div class="kv">
              <span class="k">#${r.rank} ${safeHtml(r.indicator)} (DSR ${num(r.dsr, 2)} · BE ${num(r.breakeven_mult, 1)}x)</span>
              <span class="v ${r.trust_badge === "TRUST_HIGH" ? "up" : r.trust_badge === "TRUST_MED" ? "accent" : "warn"}">${safeHtml(r.trust_badge)} · ${num(r.mean_net_ret_pct, 1)}%</span>
            </div>`).join("");
        }).join("")}
        <div class="sub" style="font-weight:700;margin:8px 0 4px">🌍 Session Heatmap (UTC Asia/London/NY/Late)</div>
        ${Object.entries(hl.session_heatmap || {}).slice(0, 4).map(([sym, ss]) => `
          <div class="kv">
            <span class="k"><strong>${safeHtml(sym)}</strong></span>
            <span class="v" style="font-size:11.5px">${Object.entries(ss).map(([k, v]) => `${k}:${v.mean_ret_bps ?? "—"}bps`).join(" · ")}</span>
          </div>`).join("")}
        <div class="sub" style="font-weight:700;margin:8px 0 4px">🧬 Indicator Redundancy Clusters (Corr ≥ 0.80)</div>
        ${(hl.redundancy_clusters || []).slice(0, 4).map((cl) => `<div class="news-item"><strong>${safeHtml(cl.cluster_id)}</strong> (r=${num(cl.mean_corr, 2)}): ${safeHtml((cl.members || []).join(", "))}</div>`).join("") || `<div class="sub">ไม่มีกลุ่มซ้ำซ้อน ≥ 0.80</div>`}
      </div>
    `;
  }

  function drawSuperbotChart() {
    const cv = document.getElementById("proSuperbotCanvas");
    if (!cv || !PRO.alpha) return;
    const sbs = ((PRO.alpha.portfolio_and_superbots || {}).superbots) || {};
    const names = Object.keys(sbs);
    if (!names.length) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = cv.parentElement.clientWidth || 320, H = cv.parentElement.clientHeight || 200;
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr); ctx.clearRect(0, 0, W, H);
    const curves = names.map((n) => sbs[n].equity_curve || []);
    const all = curves.flat();
    if (!all.length) return;
    const minV = Math.min(10000, ...all) * 0.99, maxV = Math.max(10000, ...all) * 1.01;
    const padL = 10, padR = 56, padT = 48, padB = 18;
    const xOf = (i, len) => padL + (i / Math.max(1, len - 1)) * (W - padL - padR);
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV || 1)) * (H - padT - padB);

    ctx.strokeStyle = "rgba(148,163,184,0.12)"; ctx.lineWidth = 1;
    ctx.fillStyle = "#7f94ad"; ctx.font = "10px sans-serif";
    [minV, (minV + maxV) / 2, maxV].forEach((v) => {
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(fmtMoney(v), W - padR + 4, y + 3);
    });
    const y10k = yOf(10000);
    ctx.save(); ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(padL, y10k); ctx.lineTo(W - padR, y10k); ctx.stroke(); ctx.restore();

    const cols = ["#2ecc71", "#4cc9f0", "#f59e0b"];
    curves.forEach((arr, idx) => {
      if (arr.length < 2) return;
      ctx.strokeStyle = cols[idx % cols.length]; ctx.lineWidth = 2; ctx.beginPath();
      arr.forEach((v, i) => {
        const x = xOf(i, arr.length);
        const y = yOf(v);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = cols[idx % cols.length]; ctx.font = "bold 10.5px sans-serif";
      ctx.fillText(`${names[idx].replace("_Bot", "")}: ${fmtMoney(arr[arr.length - 1])}`, 10, 14 + idx * 13);
    });
  }

  // ===================== SUB-TAB 3: LAB & BATTLE =====================
  function getManBot() {
    try {
      return JSON.parse(localStorage.getItem(MAN_BOT_KEY) || "") || { cash: 10000, pos: null, history: [] };
    } catch { return { cash: 10000, pos: null, history: [] }; }
  }
  function saveManBot(m) {
    localStorage.setItem(MAN_BOT_KEY, JSON.stringify(m));
    renderProV5();
  }
  window.manOpenTrade = function (side) {
    const sym = document.getElementById("manSymSel")?.value || "BTC";
    const px = getSpotPrice(sym);
    if (!px) return window.showToast?.("⚠️ ยังไม่มีราคาสินทรัพย์นี้");
    const m = getManBot();
    if (m.pos) return window.showToast?.("ปิดไม้เดิมก่อนเปิดไม้ใหม่ครับ");
    m.pos = { sym, side, entryPx: px, ts: new Date().toISOString() };
    saveManBot(m);
  };
  window.manCloseTrade = function () {
    const m = getManBot();
    if (!m.pos) return;
    const px = getSpotPrice(m.pos.sym) || m.pos.entryPx;
    const rawPct = m.pos.side === "LONG" ? (px / m.pos.entryPx - 1) : (m.pos.entryPx / px - 1);
    const netPct = rawPct - 0.0016; // 0.16% round-trip cost
    const pnl = m.cash * netPct;
    m.cash = Math.max(50, m.cash + pnl);
    m.history.unshift({ ...m.pos, exitPx: px, netPct: netPct * 100, endCash: m.cash });
    m.history = m.history.slice(0, 12);
    m.pos = null;
    saveManBot(m);
  };
  window.manResetDesk = function () {
    saveManBot({ cash: 10000, pos: null, history: [] });
  };

  window.runProComposer = function () {
    const sym = PRO.compAsset;
    const assetData = getDb()?.arena?.by_asset?.[sym];
    const inds = assetData?.indicators || [];
    const resEl = document.getElementById("proComposerRes");
    if (!inds.length) {
      if (resEl) resEl.innerHTML = `<span class="warn">⏳ กำลังรอข้อมูล Arena 50 อินดิเคเตอร์สำหรับ ${safeHtml(sym)}...</span>`;
      return;
    }
    const picked = [PRO.compInd1, PRO.compInd2, PRO.compInd3].map((nm) => inds.find((r) => r.indicator === nm)).filter(Boolean);
    const closes = assetData.closes || [];
    if (closes.length < 30) return;

    const fastEl = document.getElementById("compFastSlider");
    const slowEl = document.getElementById("compSlowSlider");
    const rsiEl = document.getElementById("compRsiSlider");
    const fast = Number(fastEl && fastEl.value ? fastEl.value : PRO.compEmaFast) || PRO.compEmaFast;
    let slow = Number(slowEl && slowEl.value ? slowEl.value : PRO.compEmaSlow) || PRO.compEmaSlow;
    if (slow <= fast) {
      slow = Math.min(60, fast + 3);
      if (slowEl) slowEl.value = String(slow);
      const lblS = document.getElementById("lblSlow");
      if (lblS) lblS.textContent = String(slow);
    }
    const rsiTh = Number(rsiEl && rsiEl.value ? rsiEl.value : PRO.compRsi) || PRO.compRsi;
    PRO.compEmaFast = fast; PRO.compEmaSlow = slow; PRO.compRsi = rsiTh;

    let emaF = closes[0], emaS = closes[0];
    const kF = 2 / (fast + 1), kS = 2 / (slow + 1);
    const eq = [10000];
    let avgG = 0, avgL = 0, pos = 0;
    let peak = 10000, maxDd = 0, trades = 0;
    for (let i = 1; i < closes.length; i++) {
      const barR = (closes[i] / Math.max(closes[i - 1], 1e-9)) - 1;
      const prevPos = pos;
      const nextEq = eq[eq.length - 1] * Math.max(0.05, 1 + pos * barR);
      eq.push(nextEq);
      if (nextEq > peak) peak = nextEq;
      const dd = peak > 0 ? ((nextEq / peak) - 1) * 100 : 0;
      if (dd < maxDd) maxDd = dd;

      emaF = closes[i] * kF + emaF * (1 - kF);
      emaS = closes[i] * kS + emaS * (1 - kS);
      const d = closes[i] - closes[i - 1];
      avgG = (avgG * 13 + Math.max(0, d)) / 14;
      avgL = (avgL * 13 + Math.max(0, -d)) / 14;
      const rsi = 100 - 100 / (1 + avgG / Math.max(avgL, 1e-9));
      const votes = [emaF > emaS ? 1 : -1, rsi > rsiTh ? 1 : -1];
      picked.forEach((p) => {
        const ec = p.equity_curve || [];
        if (ec.length > i && ec[i - 1] > 0) {
          const indRet = (ec[i] / ec[i - 1]) - 1;
          if (Math.abs(indRet) < 1e-8 || Math.abs(barR) < 1e-9) votes.push(0);
          else votes.push(indRet * barR > 0 ? 1 : -1);
        }
      });
      const sumV = votes.reduce((a, b) => a + b, 0);
      const nonZero = votes.filter((v) => v !== 0);
      if (PRO.compLogic === "ALL_AND") {
        pos = nonZero.length === votes.length && Math.abs(sumV) === votes.length ? Math.sign(sumV) : 0;
      } else if (PRO.compLogic === "ANY_OR") {
        pos = sumV !== 0 ? Math.sign(sumV) : 0;
      } else {
        pos = sumV > 0 ? 1 : sumV < 0 ? -1 : 0;
      }
      if (pos !== prevPos) {
        trades += 1;
        eq[eq.length - 1] *= (1 - 0.0008); // apply realistic 8 bps one-way friction on flip
      }
    }
    PRO.compCurve = eq;
    const ret = (eq[eq.length - 1] / 10000 - 1) * 100;
    const bhEnd = Number(assetData.bh_end_thb || 10000);
    const bhRet = (bhEnd / 10000 - 1) * 100;
    const summaryHtml = `ผลพอร์ตจำลอง (${safeHtml(sym)}): <strong>${fmtMoney(eq[eq.length - 1])}</strong> (<span class="${ret >= 0 ? "up" : "down"}">${num(ret, 2)}%</span> · DD <span class="down">${num(maxDd, 1)}%</span> · ${trades} ไม้) | B&amp;H ${num(bhRet, 1)}% | EMA(${fast}/${slow}) + RSI(${rsiTh}) + ${picked.length} ตัว`;
    PRO.compSummary = summaryHtml;
    if (resEl) resEl.innerHTML = summaryHtml;
    drawComposerChart();
  };

  function drawComposerChart() {
    const cv = document.getElementById("proComposerCanvas");
    const assetData = getDb()?.arena?.by_asset?.[PRO.compAsset];
    const bh = assetData?.bh_curve || [];
    const eq = PRO.compCurve || bh;
    if (!cv || !eq.length) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = cv.parentElement.clientWidth || 320, H = cv.parentElement.clientHeight || 165;
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, W, H);
    const all = PRO.compCurve && bh.length ? eq.concat(bh) : eq;
    const minV = Math.min(10000, ...all) * 0.99, maxV = Math.max(10000, ...all) * 1.01;
    const padL = 10, padR = 54, padT = 26, padB = 16;
    const xOf = (i, len) => padL + (i / Math.max(1, len - 1)) * (W - padL - padR);
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV || 1)) * (H - padT - padB);

    ctx.strokeStyle = "rgba(148,163,184,0.12)"; ctx.lineWidth = 1;
    ctx.fillStyle = "#7f94ad"; ctx.font = "10px sans-serif";
    [minV, maxV].forEach((v) => {
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(fmtMoney(v), W - padR + 4, y + 3);
    });
    const y10k = yOf(10000);
    ctx.save(); ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(padL, y10k); ctx.lineTo(W - padR, y10k); ctx.stroke(); ctx.restore();

    if (PRO.compCurve && bh.length > 1) {
      ctx.strokeStyle = "#64748b"; ctx.lineWidth = 1.5; ctx.beginPath();
      bh.forEach((v, i) => {
        const x = xOf(i, bh.length), y = yOf(v);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    const col = PRO.compCurve ? (eq[eq.length - 1] >= 10000 ? "#2ecc71" : "#ff5d5d") : "#4cc9f0";
    ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.beginPath();
    eq.forEach((v, i) => {
      const x = xOf(i, eq.length), y = yOf(v);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.font = "bold 10.5px sans-serif"; ctx.fillStyle = col;
    ctx.fillText(`${PRO.compCurve ? "Strategy" : "Buy & Hold (" + PRO.compAsset + ")"}: ${fmtMoney(eq[eq.length - 1])}`, 10, 15);
    if (PRO.compCurve && bh.length) {
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(`B&H: ${fmtMoney(bh[bh.length - 1])}`, Math.min(W - 140, 175), 15);
    }
  }

  function drawH2hChart() {
    const cv = document.getElementById("proH2hCanvas");
    const aData = getDb()?.arena?.by_asset?.[PRO.h2hAsset];
    const inds = aData?.indicators || [];
    if (!cv || !inds.length) return;
    const a = inds.find((r) => r.indicator === (PRO.h2hA || inds[0]?.indicator)) || inds[0];
    const b = inds.find((r) => r.indicator === (PRO.h2hB || inds[1]?.indicator)) || inds[Math.min(1, inds.length - 1)];
    const c1 = a?.equity_curve || [], c2 = b?.equity_curve || [];
    const all = c1.concat(c2);
    if (!all.length) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = cv.parentElement.clientWidth || 320, H = cv.parentElement.clientHeight || 175;
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, W, H);
    const minV = Math.min(10000, ...all) * 0.99, maxV = Math.max(10000, ...all) * 1.01;
    const padL = 10, padR = 54, padT = 36, padB = 18;
    const xOf = (i, len) => padL + (i / Math.max(1, len - 1)) * (W - padL - padR);
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV || 1)) * (H - padT - padB);

    ctx.strokeStyle = "rgba(148,163,184,0.12)"; ctx.lineWidth = 1;
    ctx.fillStyle = "#7f94ad"; ctx.font = "10px sans-serif";
    [minV, maxV].forEach((v) => {
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(fmtMoney(v), W - padR + 4, y + 3);
    });
    const y10k = yOf(10000);
    ctx.save(); ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(padL, y10k); ctx.lineTo(W - padR, y10k); ctx.stroke(); ctx.restore();

    [[c1, "#2ecc71", a.indicator], [c2, "#f59e0b", b.indicator]].forEach(([arr, col, lbl], idx) => {
      if (!arr.length) return;
      ctx.strokeStyle = col; ctx.lineWidth = 2.1; ctx.beginPath();
      arr.forEach((v, i) => {
        const x = xOf(i, arr.length), y = yOf(v);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = col; ctx.font = "bold 11px sans-serif";
      ctx.fillText(`${idx === 0 ? "A" : "B"} · ${lbl}: ${fmtMoney(arr[arr.length - 1])}`, 10, 14 + idx * 14);
    });
    const dts = aData?.dates || [];
    if (dts.length > 1) {
      ctx.fillStyle = "#7f94ad"; ctx.font = "10px sans-serif";
      ctx.fillText(String(dts[0]).slice(5), padL, H - 4);
      ctx.fillText(String(dts[dts.length - 1]).slice(5), W - padR - 34, H - 4);
    }
  }

  window.setReplayIdx = function (val) {
    const closes = getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || [];
    if (!closes.length) return;
    PRO.replayIdx = Math.max(Math.min(20, closes.length), Math.min(closes.length, Number(val) || 40));
    drawReplayChart();
  };
  window.stepReplay = function (delta) {
    const closes = getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || [];
    if (!closes.length) return;
    PRO.replayIdx = Math.max(Math.min(20, closes.length), Math.min(closes.length, PRO.replayIdx + delta));
    drawReplayChart();
  };
  window.toggleReplayPlay = function () {
    if (PRO.replayTimer) {
      stopReplayTimer();
      return;
    }
    const closes = getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || [];
    if (!closes.length) return;
    if (PRO.replayIdx >= closes.length) {
      PRO.replayIdx = Math.min(40, closes.length);
      drawReplayChart();
    }
    const btn = document.getElementById("replayPlayBtn");
    if (btn) btn.textContent = "⏸️ หยุด";
    PRO.replayTimer = setInterval(() => {
      const cls = getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || [];
      if (!cls.length || PRO.replayIdx >= cls.length) {
        stopReplayTimer();
        return;
      }
      PRO.replayIdx += 1;
      drawReplayChart();
    }, 160);
  };
  function drawReplayChart() {
    const cv = document.getElementById("proReplayCanvas");
    const assetData = getDb()?.arena?.by_asset?.[PRO.replayAsset];
    const allCloses = assetData?.closes || [];
    if (!cv || !allCloses.length) return;
    PRO.replayIdx = Math.max(Math.min(10, allCloses.length), Math.min(allCloses.length, PRO.replayIdx));
    const closes = allCloses.slice(0, PRO.replayIdx);
    const slider = document.getElementById("replaySlider");
    if (slider) {
      slider.min = String(Math.min(20, allCloses.length));
      slider.max = String(allCloses.length);
      slider.value = String(PRO.replayIdx);
    }
    const lbl = document.getElementById("replayBarInfo");
    const dt = (assetData.dates || [])[closes.length - 1] || "";
    const lastClose = closes[closes.length - 1];
    const startClose = closes[0] || lastClose;
    const pctSinceStart = startClose > 0 ? ((lastClose / startClose) - 1) * 100 : 0;
    if (lbl) {
      lbl.innerHTML = `<strong>${safeHtml(PRO.replayAsset)}</strong> @ ${lastClose?.toLocaleString?.("en-US", { maximumFractionDigits: 4 }) ?? lastClose} (<span class="${pctSinceStart >= 0 ? "up" : "down"}">${pctSinceStart >= 0 ? "+" : ""}${num(pctSinceStart, 2)}%</span>) · ${safeHtml(dt)} · Bar ${closes.length}/${allCloses.length}`;
    }
    if (closes.length < 5) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = cv.parentElement.clientWidth || 320, H = cv.parentElement.clientHeight || 175;
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, W, H);
    const minV = Math.min(...closes) * 0.994, maxV = Math.max(...closes) * 1.006;
    const padL = 10, padR = 54, padT = 24, padB = 18;
    const xOf = (i) => padL + (i / Math.max(1, closes.length - 1)) * (W - padL - padR);
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV || 1)) * (H - padT - padB);

    ctx.strokeStyle = "rgba(148,163,184,0.12)"; ctx.lineWidth = 1;
    ctx.fillStyle = "#7f94ad"; ctx.font = "10px sans-serif";
    [minV, maxV].forEach((v) => {
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }), W - padR + 4, y + 3);
    });

    // EMA20 guide line
    let ema = closes[0];
    const k = 2 / 21;
    ctx.strokeStyle = "rgba(245,158,11,0.75)"; ctx.lineWidth = 1.4; ctx.beginPath();
    closes.forEach((v, i) => {
      ema = v * k + ema * (1 - k);
      const x = xOf(i), y = yOf(ema);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.strokeStyle = "#4cc9f0"; ctx.lineWidth = 2; ctx.beginPath();
    closes.forEach((v, i) => {
      const x = xOf(i), y = yOf(v);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    const lx = xOf(closes.length - 1), ly = yOf(lastClose);
    ctx.fillStyle = "#4cc9f0"; ctx.beginPath(); ctx.arc(lx, ly, 3.8, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = "#ecf2f8"; ctx.font = "bold 11px sans-serif";
    ctx.fillText(`${PRO.replayAsset} @ ${lastClose} (${dt} · Bar ${closes.length}/${allCloses.length})`, 10, 15);
    ctx.fillStyle = "#f59e0b"; ctx.font = "10px sans-serif";
    ctx.fillText("— EMA20", Math.max(10, W - padR - 54), 15);
  }

  window.downloadProTearSheetHtml = function () {
    const q = PRO.alpha || {};
    const sbs = ((q.portfolio_and_superbots || {}).superbots) || {};
    const html = `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>ALINA Pro v5 Tear-Sheet</title><style>body{font-family:sans-serif;background:#090d12;color:#ecf2f8;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #223145;padding:8px;text-align:left}</style></head><body><h1>ALINA Pro v5 Institutional Tear-Sheet</h1><p>Generated: ${safeHtml(q.generated_utc || new Date().toISOString())} | PBO: ${safeHtml(String((q.dsr_pbo?.pbo_cscv || {}).pbo_pct ?? "?"))}%</p><h2>Super-Bots (฿10,000)</h2><table><tr><th>Bot</th><th>End Equity</th><th>Net Return</th><th>Max DD</th><th>Sharpe</th></tr>${Object.entries(sbs).map(([k, v]) => `<tr><td>${safeHtml(k)}</td><td>${fmtMoney(v.equity_end_thb)}</td><td>${num(v.net_ret_pct, 2)}%</td><td>${num(v.max_dd_pct, 2)}%</td><td>${num(v.sharpe, 2)}</td></tr>`).join("")}</table></body></html>`;
    const a = document.createElement("a");
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    a.href = url;
    a.download = `ALINA_Pro_TearSheet_${new Date().toISOString().slice(0, 10)}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  window.downloadProPngCard = function () {
    const cv = document.createElement("canvas");
    cv.width = 900; cv.height = 500;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#090d12"; ctx.fillRect(0, 0, 900, 500);
    ctx.strokeStyle = "#4cc9f0"; ctx.lineWidth = 4; ctx.strokeRect(16, 16, 868, 468);
    ctx.fillStyle = "#4cc9f0"; ctx.font = "bold 30px sans-serif";
    ctx.fillText("ALINA MARKET LAB — PRO v5 SCORECARD", 44, 72);
    ctx.fillStyle = "#ecf2f8"; ctx.font = "18px sans-serif";
    const tg = PRO.derivs?.thai_gold_965?.fair_thb_per_baht;
    const hmm = PRO.alpha?.regimes_and_signals?.market_hmm?.dominant_state;
    ctx.fillText(`Date: ${new Date().toISOString().slice(0, 10)} | Thai Gold 96.5%: ฿${Number(tg || 0).toLocaleString()} | HMM: ${hmm || "—"}`, 44, 114);
    const sbs = PRO.alpha?.portfolio_and_superbots?.superbots || {};
    let y = 175;
    Object.entries(sbs).forEach(([k, b]) => {
      ctx.fillStyle = b.net_ret_pct >= 0 ? "#2ecc71" : "#ff5d5d";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`${k}: ${fmtMoney(b.equity_end_thb)} (${num(b.net_ret_pct, 2)}% | DD ${num(b.max_dd_pct, 1)}% | Sh ${num(b.sharpe, 2)})`, 44, y);
      y += 54;
    });
    const man = getManBot();
    ctx.fillStyle = "#f59e0b"; ctx.font = "bold 22px sans-serif";
    ctx.fillText(`Man-vs-Bots Desk: ${fmtMoney(man.cash)} (Trades ${man.history.length})`, 44, 370);
    ctx.fillStyle = "#8ea3bc"; ctx.font = "15px sans-serif";
    ctx.fillText("PAPER / QUANT RESEARCH ONLY — peacezila0700-lab.github.io/alina-market-lab", 44, 448);
    const a = document.createElement("a");
    a.href = cv.toDataURL("image/png");
    a.download = `ALINA_Scorecard_${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  function renderLabSubTab() {
    const sc = PRO.screener || {};
    const stMap = sc.structure || {};
    const st = stMap[PRO.structSym] || {};
    const vp = st.vpvr || {};
    const av = st.anchored_vwap || {};
    const alerts = sc.smart_alerts || [];
    const sectors = (sc.sector_rotation || {}).sector_ranking || [];
    const squeeze = sc.squeeze_radar || [];
    const cd = sc.macro_countdown || [];

    const man = getManBot();
    let manLiveEq = man.cash;
    let manOpenPct = 0;
    if (man.pos) {
      const px = getSpotPrice(man.pos.sym) || man.pos.entryPx;
      manOpenPct = man.pos.side === "LONG" ? (px / man.pos.entryPx - 1) * 100 : (man.pos.entryPx / px - 1) * 100;
      manLiveEq = man.cash * (1 + manOpenPct / 100);
    }
    const topLiveBot = getDb()?.bots100?.modes?.long_d1?.overall_leaderboard?.[0];
    const topLiveBotH1 = getDb()?.bots100?.modes?.short_h1?.overall_leaderboard?.[0];
    const topSb = Object.entries(PRO.alpha?.portfolio_and_superbots?.superbots || {}).sort((a, b) => b[1].net_ret_pct - a[1].net_ret_pct)[0];

    const arenaInds = getDb()?.arena?.by_asset?.[PRO.compAsset]?.indicators || [];
    const h2hInds = getDb()?.arena?.by_asset?.[PRO.h2hAsset]?.indicators || [];
    if (!PRO.h2hA && h2hInds[0]) PRO.h2hA = h2hInds[0].indicator;
    if (!PRO.h2hB && h2hInds[1]) PRO.h2hB = h2hInds[1].indicator;
    const objA = h2hInds.find((r) => r.indicator === PRO.h2hA) || h2hInds[0] || {};
    const objB = h2hInds.find((r) => r.indicator === PRO.h2hB) || h2hInds[1] || {};
    const h2hWinner = Number(objA.equity_end_thb || 0) >= Number(objB.equity_end_thb || 0) ? objA.indicator : objB.indicator;
    const replayCloses = getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || [];

    return `
      <div class="card">
        <div class="card-title">
          <span>📐 Screener, VPVR, Anchored VWAP, FVG &amp; Smart Alerts</span>
          <select onchange="PRO_SET_STRUCT(this.value)" style="width:104px">
            ${["BTC", "ETH", "GOLD", "SPY", "EURUSD"].map((s) => `<option ${PRO.structSym === s ? "selected" : ""} value="${s}">${s}</option>`).join("")}
          </select>
        </div>
        <div class="kv"><span class="k">Close / D1 RSI Div / Sweep</span><span class="v">${st.close ?? "—"} · ${safeHtml(st.rsi_divergence_d1 || "NONE")} · ${safeHtml(st.last_bar_sweep || "NONE")}</span></div>
        <div class="kv"><span class="k">VPVR Value Area (VAL / POC / VAH)</span><span class="v">${vp.val ?? "—"} / <strong class="accent">${vp.poc ?? "—"}</strong> / ${vp.vah ?? "—"}</span></div>
        <div style="display:flex;align-items:flex-end;gap:2px;height:42px;margin:7px 0">
          ${(vp.profile || []).map((v) => `<div style="flex:1;background:${v >= 0.85 ? "var(--warn)" : "var(--accent)"};height:${Math.max(8, v * 100)}%;border-radius:2px"></div>`).join("")}
        </div>
        <div class="kv"><span class="k">Anchored VWAP (SwingLo / SwingHi / Quarter)</span><span class="v">${av.swing_low?.vwap ?? "—"} / ${av.swing_high?.vwap ?? "—"} / ${av.quarter_start?.vwap ?? "—"}</span></div>
        <div class="sub" style="font-weight:700;margin:8px 0 4px">🚨 Priority Smart Alerts &amp; Macro Countdown</div>
        ${alerts.slice(0, 5).map((a) => `<div class="news-item"><span class="badge ${a.priority === "P0_CRITICAL" ? "b-dn" : a.priority === "P1_HIGH" ? "b-warn" : "b-mid"}">${safeHtml(a.priority)}</span> <strong>${safeHtml(a.asset)}</strong>: ${safeHtml(a.msg)}</div>`).join("") || `<div class="sub">ไม่มี Alert เร่งด่วน</div>`}
        ${cd.slice(0, 3).map((c) => `<div class="kv"><span class="k">📅 ${safeHtml(c.event)} (${safeHtml(c.date)})</span><span class="v warn">อีก ${c.days} วัน</span></div>`).join("")}
        <div class="sub" style="font-weight:700;margin:8px 0 4px">🌍 7-Sector Rotation (20d) &amp; Volatility Squeeze</div>
        ${sectors.map((s) => `<div class="kv"><span class="k">${safeHtml(s.sector)} (${s.n})</span><span class="v ${s.avg_ret_20d_pct >= 0 ? "up" : "down"}">${num(s.avg_ret_20d_pct, 2)}%</span></div>`).join("")}
        <div class="sub" style="margin-top:5px">Squeeze Radar (Vol pct ≤ 15%): ${squeeze.filter((x) => x.squeeze).map((x) => `${safeHtml(x.symbol)}(${x.vol_percentile_1y}%)`).join(", ") || "ไม่มีตัวที่บีบตัวสุดขีด"}</div>
      </div>

      <div class="card" style="border-color:var(--warn)">
        <div class="card-title">
          <span>⚔️ สนามสู้กับบอท: Man vs 50 Bots (เริ่ม ${fmtMoney(10000)})</span>
          <button class="icon-btn" onclick="manResetDesk()">🔄 รีเซ็ต ฿10k</button>
        </div>
        <div class="ind-strip" style="margin-bottom:10px">
          <div class="ind-box"><div class="k">พอร์ตคุณ (Man)</div><div class="v ${manLiveEq >= 10000 ? "up" : "down"}">${fmtMoney(manLiveEq)} (${num((manLiveEq / 10000 - 1) * 100, 2)}%)</div></div>
          <div class="ind-box"><div class="k">#1 Live D1 Bot</div><div class="v ${topLiveBot && Number(topLiveBot.cum_ret_pct ?? topLiveBot.mean_cum_ret_pct) >= 0 ? "up" : "down"}">${topLiveBot ? `${safeHtml(topLiveBot.indicator)} (${num(topLiveBot.cum_ret_pct ?? topLiveBot.mean_cum_ret_pct, 2)}%)` : "กำลังโหลด..."}</div></div>
          <div class="ind-box"><div class="k">#1 Live H1 Bot</div><div class="v ${topLiveBotH1 && Number(topLiveBotH1.cum_ret_pct) >= 0 ? "up" : "down"}">${topLiveBotH1 ? `${safeHtml(topLiveBotH1.indicator)} (${num(topLiveBotH1.cum_ret_pct, 2)}%)` : "—"}</div></div>
          <div class="ind-box"><div class="k">#1 Super-Bot</div><div class="v up">${topSb ? `${safeHtml(topSb[0].replace("_Bot", ""))} (${num(topSb[1].net_ret_pct, 2)}%)` : "—"}</div></div>
        </div>
        ${man.pos
          ? `<div class="kv" style="margin-bottom:6px"><span class="k">ถืออยู่: <strong>${safeHtml(man.pos.sym)} ${safeHtml(man.pos.side)}</strong> @ ${num(man.pos.entryPx, 2)}</span><span class="v ${manOpenPct >= 0 ? "up" : "down"}">${num(manOpenPct, 2)}% <button class="btn-danger" onclick="manCloseTrade()">ปิดไม้ทันที</button></span></div>`
          : `<div class="form-row" style="margin-bottom:8px">
              <select id="manSymSel" style="min-width:96px">${["BTC", "ETH", "GOLD", "SPY", "EURUSD"].map((s) => `<option value="${s}">${s}</option>`).join("")}</select>
              <button class="btn-primary" onclick="manOpenTrade('LONG')">🟢 เปิด LONG</button>
              <button class="btn-danger" onclick="manOpenTrade('SHORT')">🔴 เปิด SHORT</button>
            </div>`}
        ${man.history.length
          ? `<div class="sub" style="margin-top:6px;font-weight:700">📋 ประวัติปิดไม้ของคุณ (${man.history.length} ไม้ล่าสุด)</div>` +
            man.history.slice(0, 4).map((h) => `<div class="kv"><span>${safeHtml(h.sym)} ${safeHtml(h.side)} (${num(h.entryPx, 2)} → ${num(h.exitPx, 2)})</span><span class="v ${h.netPct >= 0 ? "up" : "down"}">${num(h.netPct, 2)}% · ${fmtMoney(h.endCash)}</span></div>`).join("")
          : `<div class="sub">เปิดไม้ทดลองแข่งกับ #1 Live D1 Bot ได้เลย (หักค่าฟีจำลอง 0.16% ไป-กลับ)</div>`}
      </div>

      <div class="card">
        <div class="card-title">
          <span>🎛️ No-Code Strategy Composer (ครบ ${arenaInds.length || 50} อินดิเคเตอร์)</span>
          <span class="badge b-mid">${safeHtml(PRO.compAsset)} · 180d</span>
        </div>
        <div class="form-row" style="margin-bottom:8px">
          <select onchange="PRO_SET_COMP('asset',this.value)" style="min-width:96px">${["BTC", "ETH", "GOLD", "SPY", "EURUSD"].map((s) => `<option ${PRO.compAsset === s ? "selected" : ""} value="${s}">${s}</option>`).join("")}</select>
          <select onchange="PRO_SET_COMP('logic',this.value)" style="flex:1;min-width:160px">
            ${[["MAJORITY_2_OF_3", "โหวตเสียงข้างมาก (Majority)"], ["ALL_AND", "เห็นตรงกันหมด (ALL AND)"], ["ANY_OR", "ตัวใดตัวหนึ่ง (ANY OR)"]].map(([k, l]) => `<option ${PRO.compLogic === k ? "selected" : ""} value="${k}">${l}</option>`).join("")}
          </select>
        </div>
        <div class="comp-ind-grid" style="margin-bottom:8px">
          ${[1, 2, 3].map((idx) => `<select onchange="PRO_SET_COMP('ind${idx}',this.value)"><option value="">-- อินดิเคเตอร์ ${idx} --</option>${arenaInds.map((r) => `<option ${PRO["compInd" + idx] === r.indicator ? "selected" : ""} value="${safeHtml(r.indicator)}">${safeHtml(r.indicator)}</option>`).join("")}</select>`).join("")}
        </div>
        <div class="slider-grid sub">
          <label>EMA Fast (<strong id="lblFast">${PRO.compEmaFast}</strong>)<input id="compFastSlider" type="range" min="5" max="25" value="${PRO.compEmaFast}" oninput="PRO.compEmaFast=Number(this.value);document.getElementById('lblFast').textContent=this.value;if(PRO.compEmaSlow<=PRO.compEmaFast){PRO.compEmaSlow=Math.min(60,PRO.compEmaFast+3);var s=document.getElementById('compSlowSlider');if(s)s.value=PRO.compEmaSlow;var ls=document.getElementById('lblSlow');if(ls)ls.textContent=PRO.compEmaSlow;}" /></label>
          <label>EMA Slow (<strong id="lblSlow">${PRO.compEmaSlow}</strong>)<input id="compSlowSlider" type="range" min="15" max="60" value="${PRO.compEmaSlow}" oninput="var v=Number(this.value);if(v<=PRO.compEmaFast){v=Math.min(60,PRO.compEmaFast+3);this.value=v;}PRO.compEmaSlow=v;document.getElementById('lblSlow').textContent=v" /></label>
          <label>RSI (<strong id="lblRsi">${PRO.compRsi}</strong>)<input id="compRsiSlider" type="range" min="40" max="65" value="${PRO.compRsi}" oninput="PRO.compRsi=Number(this.value);document.getElementById('lblRsi').textContent=this.value" /></label>
        </div>
        <button class="btn-primary" style="margin:9px 0;width:100%" onclick="runProComposer()">⚡ รันทดสอบกลยุทธ์ทันที (180 วัน)</button>
        <div id="proComposerRes" class="inset-box sub" style="margin-bottom:8px">${PRO.compSummary || "เลือกอินดิเคเตอร์ 1–3 ตัวหรือปรับค่า EMA/RSI แล้วกดปุ่มด้านบนเพื่อจำลองพอร์ต ฿10,000"}</div>
        <div class="chart-wrap" style="height:175px"><canvas id="proComposerCanvas"></canvas></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>🥊 H2H Bot Battle &amp; Bar Replay + Export</span>
          <div class="chips">
            <button class="icon-btn" onclick="PRO_BEST_WORST_H2H()">🏆 #1 vs #50</button>
            <button class="icon-btn" onclick="PRO_RANDOM_H2H()">🎲 สุ่มคู่</button>
          </div>
        </div>
        <div class="h2h-sel-grid" style="margin-bottom:8px">
          <select onchange="PRO_SET_H2H('asset',this.value)">${["BTC", "ETH", "GOLD", "SPY", "EURUSD"].map((s) => `<option ${PRO.h2hAsset === s ? "selected" : ""} value="${s}">${s}</option>`).join("")}</select>
          <select onchange="PRO_SET_H2H('a',this.value)">${h2hInds.map((r, i) => `<option ${PRO.h2hA === r.indicator ? "selected" : ""} value="${safeHtml(r.indicator)}">A: #${i + 1} ${safeHtml(r.indicator)}</option>`).join("")}</select>
          <select onchange="PRO_SET_H2H('b',this.value)">${h2hInds.map((r, i) => `<option ${PRO.h2hB === r.indicator ? "selected" : ""} value="${safeHtml(r.indicator)}">B: #${i + 1} ${safeHtml(r.indicator)}</option>`).join("")}</select>
        </div>
        <div class="ind-strip" style="margin-bottom:8px;margin-top:0">
          <div class="ind-box"><div class="k">🟢 A: ${safeHtml(objA.indicator || "—")}</div><div class="v ${Number(objA.net_ret_pct) >= 0 ? "up" : "down"}">${fmtMoney(objA.equity_end_thb)} (${num(objA.net_ret_pct, 1)}%)</div></div>
          <div class="ind-box"><div class="k">🟠 B: ${safeHtml(objB.indicator || "—")}</div><div class="v ${Number(objB.net_ret_pct) >= 0 ? "up" : "down"}">${fmtMoney(objB.equity_end_thb)} (${num(objB.net_ret_pct, 1)}%)</div></div>
          <div class="ind-box"><div class="k">WR / MaxDD (A vs B)</div><div class="v" style="font-size:12px">${num(objA.win_rate_pct, 0)}% (${num(objA.max_dd_pct, 1)}%) vs ${num(objB.win_rate_pct, 0)}% (${num(objB.max_dd_pct, 1)}%)</div></div>
          <div class="ind-box"><div class="k">ผู้ชนะ 180 วัน</div><div class="v up" style="font-size:12.5px">🏆 ${safeHtml(h2hWinner || "—")}</div></div>
        </div>
        <div class="chart-wrap" style="height:185px;margin-bottom:12px"><canvas id="proH2hCanvas"></canvas></div>

        <div class="topbar-row" style="margin:10px 0 6px;flex-wrap:wrap">
          <span class="sub" style="font-weight:700">🎞️ Bar-by-Bar Chart Replay (ไม่เห็นอนาคต)</span>
          <select onchange="PRO_SET_REPLAY_ASSET(this.value)" style="width:100px;padding:5px 8px;font-size:12.5px">
            ${["BTC", "ETH", "GOLD", "SPY", "EURUSD"].map((s) => `<option ${PRO.replayAsset === s ? "selected" : ""} value="${s}">${s}</option>`).join("")}
          </select>
        </div>
        <div class="chips" style="margin:6px 0">
          <button class="chip" onclick="stepReplay(-5)">⏪ -5</button>
          <button id="replayPlayBtn" class="chip act" onclick="toggleReplayPlay()">${PRO.replayTimer ? "⏸️ หยุด" : "▶️ เล่น"}</button>
          <button class="chip" onclick="stepReplay(1)">⏩ +1</button>
          <button class="chip" onclick="stepReplay(5)">⏩ +5</button>
          <button class="chip" onclick="PRO_RESET_REPLAY()">🔄 เริ่มที่ 40</button>
        </div>
        <input id="replaySlider" type="range" min="20" max="${Math.max(20, replayCloses.length)}" value="${Math.min(Math.max(20, replayCloses.length), PRO.replayIdx)}" oninput="setReplayIdx(this.value)" style="width:100%;margin:4px 0 6px" />
        <div id="replayBarInfo" class="sub" style="margin-bottom:6px"></div>
        <div class="chart-wrap" style="height:180px;margin-bottom:10px"><canvas id="proReplayCanvas"></canvas></div>
        <div class="form-row">
          <button class="btn-primary" onclick="downloadProTearSheetHtml()">📄 ส่งออก Tear-Sheet HTML</button>
          <button class="icon-btn accent" onclick="downloadProPngCard()">🖼️ สร้างการ์ด PNG แชร์</button>
        </div>
      </div>
    `;
  }
  window.PRO_SET_STRUCT = (v) => { PRO.structSym = v; renderProV5(); };
  window.PRO_SET_COMP = (k, v) => {
    if (k === "asset") { PRO.compAsset = v; PRO.compCurve = null; PRO.compSummary = ""; }
    else if (k === "logic") PRO.compLogic = v;
    else if (k === "ind1") PRO.compInd1 = v;
    else if (k === "ind2") PRO.compInd2 = v;
    else if (k === "ind3") PRO.compInd3 = v;
    renderProV5();
    if (k !== "asset" || PRO.compInd1 || PRO.compInd2 || PRO.compInd3) {
      requestAnimationFrame(() => window.runProComposer());
    }
  };
  window.PRO_SET_H2H = (k, v) => {
    if (k === "asset") { PRO.h2hAsset = v; PRO.h2hA = ""; PRO.h2hB = ""; }
    else if (k === "a") PRO.h2hA = v;
    else if (k === "b") PRO.h2hB = v;
    renderProV5();
  };
  window.PRO_RANDOM_H2H = () => {
    const inds = getDb()?.arena?.by_asset?.[PRO.h2hAsset]?.indicators || [];
    if (inds.length < 2) return;
    const i1 = Math.floor(Math.random() * inds.length);
    let i2 = Math.floor(Math.random() * inds.length);
    if (i2 === i1) i2 = (i1 + 1) % inds.length;
    PRO.h2hA = inds[i1].indicator;
    PRO.h2hB = inds[i2].indicator;
    renderProV5();
  };
  window.PRO_BEST_WORST_H2H = () => {
    const inds = getDb()?.arena?.by_asset?.[PRO.h2hAsset]?.indicators || [];
    if (inds.length < 2) return;
    PRO.h2hA = inds[0].indicator;
    PRO.h2hB = inds[inds.length - 1].indicator;
    renderProV5();
  };
  window.PRO_SET_REPLAY_ASSET = (v) => {
    stopReplayTimer();
    PRO.replayAsset = v || "BTC";
    const len = (getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || []).length;
    PRO.replayIdx = Math.min(60, Math.max(20, len));
    renderProV5();
  };
  window.PRO_RESET_REPLAY = () => {
    stopReplayTimer();
    const len = (getDb()?.arena?.by_asset?.[PRO.replayAsset]?.closes || []).length;
    PRO.replayIdx = Math.min(40, Math.max(20, len || 40));
    drawReplayChart();
  };

  // ===================== SUB-TAB 4: PSYCHOLOGY, RISK & ALERTS =====================
  function getPsychState() {
    try {
      return JSON.parse(localStorage.getItem(PSYCH_KEY) || "") || {
        checklist: [false, false, false, false, false],
        entries: [],
        rules: [],
        watchlist: [{ sym: "BTC", qty: 0.05, entry: 80000 }, { sym: "GOLD", qty: 2, entry: 2600 }],
      };
    } catch {
      return { checklist: [false, false, false, false, false], entries: [], rules: [], watchlist: [{ sym: "BTC", qty: 0.05, entry: 80000 }] };
    }
  }
  function savePsychState(p) {
    localStorage.setItem(PSYCH_KEY, JSON.stringify(p));
    renderProV5();
  }
  window.togglePsychCheck = function (idx) {
    const p = getPsychState();
    p.checklist[idx] = !p.checklist[idx];
    savePsychState(p);
  };
  window.addPsychEntry = function () {
    const mood = Number(document.getElementById("psychMood")?.value || 3);
    const tag = document.getElementById("psychTag")?.value || "NONE";
    const cost = Number(document.getElementById("psychCost")?.value || 0);
    const note = (document.getElementById("psychNote")?.value || "").trim();
    const p = getPsychState();
    p.entries.unshift({ ts: new Date().toISOString().slice(0, 16), mood, tag, cost, note });
    p.entries = p.entries.slice(0, 25);
    savePsychState(p);
  };
  window.delPsychEntry = function (idx) {
    const p = getPsychState();
    if (!Array.isArray(p.entries)) return;
    p.entries.splice(idx, 1);
    savePsychState(p);
  };
  window.clearPsychEntries = function () {
    const p = getPsychState();
    p.entries = [];
    savePsychState(p);
  };
  window.calcProRor = function () {
    const wr = Number(document.getElementById("rorWr")?.value || 50) / 100;
    const rr = Number(document.getElementById("rorRr")?.value || 1.5);
    const rk = Math.max(0.2, Number(document.getElementById("rorRisk")?.value || 2));
    const edge = wr * rr - (1 - wr);
    const step = Math.sqrt(wr * rr * rr + (1 - wr));
    const effP = Math.max(0.01, Math.min(0.99, 0.5 + 0.5 * (edge / Math.max(step, 1e-6))));
    const ratio = (1 - effP) / effP;
    const r30 = edge <= 0 ? 100 : Math.min(100, Math.pow(ratio, 30 / rk) * 100);
    const r50 = edge <= 0 ? 100 : Math.min(100, Math.pow(ratio, 50 / rk) * 100);
    const el = document.getElementById("rorResult");
    if (el) el.innerHTML = `Expectancy: <strong>${num(edge, 2)}R</strong> · โอกาส DD 30%: <strong class="${r30 > 20 ? "down" : "up"}">${num(r30, 2)}%</strong> · โอกาส DD 50%: <strong class="${r50 > 10 ? "down" : "up"}">${num(r50, 2)}%</strong>`;
  };
  window.requestProPush = function () {
    if (!("Notification" in window)) return window.showToast?.("เบราว์เซอร์นี้ไม่รองรับ Push Notification");
    Notification.requestPermission().then((st) => window.showToast?.(`🔔 Notification status: ${st}`));
  };
  window.addWatchlistItem = function () {
    const sym = (document.getElementById("wlSym")?.value || "BTC").toUpperCase();
    const qty = Number(document.getElementById("wlQty")?.value || 1);
    const entry = Number(document.getElementById("wlEntry")?.value || 0);
    if (qty <= 0 || entry <= 0) return;
    const p = getPsychState();
    p.watchlist.push({ sym, qty, entry });
    savePsychState(p);
  };
  window.delWatchlistItem = function (idx) {
    const p = getPsychState();
    p.watchlist.splice(idx, 1);
    savePsychState(p);
  };
  window.addCustomRule = function () {
    const sym = document.getElementById("ruleSym")?.value || "BTC";
    const cond = (document.getElementById("ruleCond")?.value || "").trim();
    if (!cond) return;
    const p = getPsychState();
    p.rules.unshift({ sym, cond, active: true });
    savePsychState(p);
  };
  window.delCustomRule = function (idx) {
    const p = getPsychState();
    if (!Array.isArray(p.rules)) return;
    p.rules.splice(idx, 1);
    savePsychState(p);
  };

  function renderPsychSubTab() {
    const p = getPsychState();
    const checks = [
      "1. แนวโน้ม D1 + HMM Regime สอดคล้องกัน",
      "2. กำหนด Stop-Loss ที่ 1.5–2×ATR ไว้ชัดเจนแล้ว",
      "3. ความเสี่ยงไม้ไม่เกิน 1–2% ของพอร์ตรวม (Half-Kelly)",
      "4. ไม่อยู่ในช่วง Blackout ข่าว FOMC / CPI 24 ชม.",
      "5. อารมณ์นิ่ง ไม่ได้เข้าด้วย FOMO หรือเอาคืน (Revenge)",
    ];
    const doneCnt = p.checklist.filter(Boolean).length;
    const recentMistakes = p.entries.slice(0, 5).filter((e) => e.tag !== "NONE").length;
    const avgMood = p.entries.length ? p.entries.slice(0, 5).reduce((a, b) => a + Number(b.mood || 3), 0) / Math.min(5, p.entries.length) : 4;
    const tiltScore = Math.max(0, Math.min(100, Math.round(recentMistakes * 18 + (5 - avgMood) * 15)));
    const mistakeCost = p.entries.reduce((a, b) => a + (b.tag !== "NONE" ? Math.abs(Number(b.cost || 0)) : 0), 0);
    const maeMfe = PRO.alpha?.history_and_league?.mae_mfe || {};

    return `
      <div class="card">
        <div class="card-title">
          <span>✅ 5-Point Pre-Trade Checklist</span>
          <span class="badge ${doneCnt === 5 ? "b-up" : "b-warn"}">${doneCnt === 5 ? "🟢 พร้อมเทรด (5/5)" : `เช็กแล้ว ${doneCnt}/5`}</span>
        </div>
        ${checks.map((lbl, idx) => `
          <label style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);cursor:pointer">
            <input type="checkbox" ${p.checklist[idx] ? "checked" : ""} onchange="togglePsychCheck(${idx})" />
            <span>${safeHtml(lbl)}</span>
          </label>`).join("")}
      </div>

      <div class="card" style="${tiltScore >= 70 ? "border-color:var(--down)" : ""}">
        <div class="card-title">
          <span>🌡️ Emotional Tiltmeter &amp; Mistake Tagging</span>
          <span class="badge ${tiltScore >= 70 ? "b-dn" : tiltScore >= 40 ? "b-warn" : "b-up"}">Tilt ${tiltScore}/100</span>
        </div>
        ${tiltScore >= 70 ? `<div class="badge b-dn" style="margin-bottom:8px;display:block">🚨 เตือนอารมณ์ร้อน (Tilt ≥ 70) — แนะนำพักหน้าจอ 60 นาที (Cooling-Off Lock)</div>` : ""}
        <div class="row" style="margin-bottom:7px;flex-wrap:wrap">
          <select id="psychMood" style="width:120px">
            <option value="5">😄 ใจนิ่ง (5)</option><option value="4">🙂 ปกติ (4)</option><option value="3">😐 ตึง (3)</option><option value="2">😰 กังวล (2)</option><option value="1">😡 หัวร้อน (1)</option>
          </select>
          <select id="psychTag" style="flex:1">
            <option value="NONE">✅ ทำตามแผน (No Mistake)</option><option value="FOMO">🏃 ไล่ราคา (FOMO)</option><option value="NO_SL">🚫 ไม่ตั้ง Stop Loss</option><option value="OVERLEVERAGE">💥 ใส่ไม้ใหญ่เกิน</option><option value="EARLY_EXIT">✂️ รีบปิดหมู</option><option value="REVENGE">🔥 เทรดเอาคืน</option>
          </select>
          <input id="psychCost" type="number" placeholder="ค่าความเสียหาย (฿)" style="width:165px;max-width:100%" />
        </div>
        <div class="row" style="margin-bottom:8px">
          <input id="psychNote" type="text" placeholder="บันทึกสั้น ๆ เช่น ลังเลตอนเบรกเอาต์..." />
          <button class="btn-primary" onclick="addPsychEntry()">บันทึก</button>
        </div>
        <div class="topbar-row" style="margin-bottom:4px">
          <div class="sub">💸 ต้นทุนจากความผิดพลาดสะสม: <strong class="down">${fmtMoney(mistakeCost)}</strong></div>
          ${p.entries.length ? `<button class="btn-danger" style="padding:3px 8px;font-size:11px" onclick="clearPsychEntries()">ล้างบันทึก (${p.entries.length})</button>` : ""}
        </div>
        ${p.entries.slice(0, 6).map((e, i) => `<div class="news-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>[${safeHtml(e.ts)}] Mood ${e.mood}/5 · <strong>${safeHtml(e.tag)}</strong> (${fmtMoney(e.cost)}) — ${safeHtml(e.note)}</span><button class="btn-danger" style="padding:2px 7px;font-size:11px;flex-shrink:0" onclick="delPsychEntry(${i})">×</button></div>`).join("")}
      </div>

      <div class="card">
        <div class="card-title"><span>🧮 Risk-of-Ruin &amp; MAE/MFE Trade Efficiency</span></div>
        <div class="row" style="margin-bottom:7px">
          <input id="rorWr" type="number" value="50" placeholder="Win %" /><input id="rorRr" type="number" step="0.1" value="1.6" placeholder="RR" /><input id="rorRisk" type="number" step="0.5" value="2" placeholder="Risk %" />
          <button class="btn-primary" onclick="calcProRor()">คำนวณ</button>
        </div>
        <div id="rorResult" class="sub" style="margin-bottom:8px">กดคำนวณเพื่อเช็กโอกาสล้าง/ถอย -30% และ -50%</div>
        <div class="kv"><span class="k">Arena MAE / MFE เฉลี่ย (${maeMfe.n_trades_analyzed || 0} ไม้)</span><span class="v">MAE ${num(maeMfe.avg_mae_pct, 2)}% · MFE ${num(maeMfe.avg_mfe_pct, 2)}% (Ratio ${num(maeMfe.mfe_to_mae_ratio, 2)})</span></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>🔔 Custom Alert Rules, Push &amp; Watchlist P&amp;L</span>
          <button class="icon-btn" onclick="requestProPush()">📲 เปิดแจ้งเตือน</button>
        </div>
        <div class="row" style="margin-bottom:7px">
          <select id="wlSym" style="width:90px"><option value="BTC">BTC</option><option value="ETH">ETH</option><option value="GOLD">GOLD</option><option value="SPY">SPY</option></select>
          <input id="wlQty" type="number" step="0.01" placeholder="จำนวน" /><input id="wlEntry" type="number" placeholder="ทุนเฉลี่ย USD" />
          <button class="btn-primary" onclick="addWatchlistItem()">เพิ่มพอร์ต</button>
        </div>
        ${p.watchlist.map((w, i) => {
          const px = getSpotPrice(w.sym) || w.entry;
          const pnlUsd = (px - w.entry) * w.qty;
          return `<div class="kv"><span class="k">${safeHtml(w.sym)} × ${w.qty} @ $${w.entry}</span><span class="v ${pnlUsd >= 0 ? "up" : "down"}">${pnlUsd >= 0 ? "+" : ""}${fmtMoney(pnlUsd * getFxThb(), 2)} <button class="btn-danger" onclick="delWatchlistItem(${i})">ลบ</button></span></div>`;
        }).join("")}
        <div class="row" style="margin-top:8px">
          <select id="ruleSym" style="width:90px"><option value="BTC">BTC</option><option value="GOLD">GOLD</option><option value="SPY">SPY</option></select>
          <input id="ruleCond" type="text" placeholder="กฎเตือน เช่น OBI > 0.3 & RSI < 35" />
          <button class="btn-primary" onclick="addCustomRule()">ตั้งกฎ</button>
        </div>
        ${(p.rules || []).slice(0, 6).map((r, i) => `<div class="news-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>⚡ <strong>${safeHtml(r.sym)}</strong>: ${safeHtml(r.cond)}</span><button class="btn-danger" style="padding:2px 7px;font-size:11px;flex-shrink:0" onclick="delCustomRule(${i})">×</button></div>`).join("")}
      </div>
    `;
  }

  // ===================== AI COMMITTEE, 60s VOICE BRIEF & FACT-CHECKER =====================
  window.runAiCommitteePrompt = function () {
    const tg = PRO.derivs?.thai_gold_965?.fair_thb_per_baht;
    const hmm = PRO.alpha?.regimes_and_signals?.market_hmm?.dominant_state;
    const cash = PRO.alpha?.portfolio_and_superbots?.dynamic_cash_buffer_pct;
    const cb = getDb()?.catalysts?.pro_v5?.central_bank_tone?.tone;
    const pbo = PRO.alpha?.dsr_pbo?.pbo_cscv?.pbo_pct;
    const input = document.getElementById("chatInput");
    if (!input) return;
    input.value = `เปิดประชุม Investment Committee 4 สายงาน (1. Macro Strategist, 2. Quant/Stats [PBO=${pbo}% HMM=${hmm}], 3. Orderflow/SMC, 4. Chief Risk Officer [CashBuffer=${cash}%, ทองไทย=฿${tg}, CB Tone=${cb}]) เพื่อสรุปแผนบริหารความเสี่ยงวันนี้เป็นภาษาไทยกระชับ ชัดเจน และระบุเหตุผลทั้ง Bull/Bear`;
    if (typeof window.sendAiChat === "function") window.sendAiChat();
  };

  window.speakProMorningBrief = function () {
    if (!("speechSynthesis" in window)) return window.showToast?.("อุปกรณ์นี้ไม่รองรับเสียงอ่าน Web Speech");
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      return window.showToast?.("🔇 หยุดอ่านสรุปแล้ว");
    }
    const btc = getSpotPrice("BTC");
    const tg = PRO.derivs?.thai_gold_965?.fair_thb_per_baht;
    const hmm = PRO.alpha?.regimes_and_signals?.market_hmm?.dominant_state || "MIXED";
    const cash = PRO.alpha?.portfolio_and_superbots?.dynamic_cash_buffer_pct || 25;
    const txt = `สรุปตลาด ALINA Pro ประจำวันนี้. ราคาบิตคอยน์ล่าสุด ${Math.round(btc)} ดอลลาร์. ราคาทองคำแท่งไทยเก้าสิบหกจุดห้าเปอร์เซ็นต์คำนวณได้ประมาณ ${Math.round(tg || 0)} บาทต่อบาททอง. สภาวะตลาดรวมตามโมเดล HMM อยู่ที่ ${hmm}. และระบบแนะนำถือเงินสดสำรองความเสี่ยงประมาณ ${cash} เปอร์เซ็นต์ครับ.`;
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = "th-TH"; u.rate = 1.02;
    window.speechSynthesis.speak(u);
    window.showToast?.("🔊 กำลังอ่านสรุปตลาด 60 วินาที...");
  };

  window.factCheckLastAiMessage = function () {
    const msgs = Array.from(document.querySelectorAll("#chatBox .msg.ai"));
    const last = msgs[msgs.length - 1];
    const out = document.getElementById("aiFactCheckBox");
    if (!last || !out) return;
    const txt = last.textContent || "";
    const nums = (txt.match(/\d[\d,]*(\.\d+)?/g) || []).slice(0, 12);
    const refs = [
      `BTC ล่าสุด: ${getSpotPrice("BTC").toLocaleString()}`,
      `ETH ล่าสุด: ${getSpotPrice("ETH").toLocaleString()}`,
      `GOLD ล่าสุด: ${getSpotPrice("GOLD").toLocaleString()}`,
      `ทองไทย 96.5%: ฿${Number(PRO.derivs?.thai_gold_965?.fair_thb_per_baht || 0).toLocaleString()}`,
      `VIX ล่าสุด: ${getDb()?.brief?.state?.vix ?? "—"}`,
      `Super-Bot Top: ${Object.entries(PRO.alpha?.portfolio_and_superbots?.superbots || {})[0]?.[1]?.net_ret_pct ?? "—"}%`,
    ];
    out.style.display = "block";
    out.innerHTML = `<strong>✅ Fact-Check ตัวเลขในคำตอบ AI ล่าสุด:</strong><br/>ตัวเลขที่ตรวจพบ: ${safeHtml(nums.join(", ") || "ไม่มีตัวเลข")}<br/>ค่าจริงอ้างอิงในระบบ: ${safeHtml(refs.join(" | "))}`;
  };

  // Boot theme, currency, deep-link, and responsive canvas redraw
  applyProTheme(localStorage.getItem(PRO_THEME_KEY) || "dark");
  applyProCurrency(localStorage.getItem(PRO_CCY_KEY) || "THB");
  window.addEventListener("resize", () => {
    const pg = document.getElementById("page-pro");
    if (!pg || !pg.classList.contains("active")) return;
    if (PRO.subTab === "quant") drawSuperbotChart();
    if (PRO.subTab === "lab") {
      drawComposerChart();
      drawH2hChart();
      drawReplayChart();
    }
  });
  try {
    const p = new URLSearchParams(String(window.location.hash || "").replace(/^#/, ""));
    const t = p.get("tab"), s = p.get("sub");
    if (s) PRO.subTab = s;
    if (t && document.getElementById("page-" + t)) window.switchTab(t);
  } catch { /* ignore */ }
  ensureProV5Loaded();
})();
