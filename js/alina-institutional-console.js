/* ALINA Market Lab — 3-Card Daily Cockpit, Dedicated Quant Lab & Paper Execution / Kill-Switch Console */
(function () {
  "use strict";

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
    return `${v < 0 ? "-" : ""}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  };

  const fmtUsd = (n, d = 2) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return "$—";
    return `$${v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
  };

  let activeQuantSubTab = "overview";
  let paperStatusCache = null;
  let killSwitchArmed = false;
  let lastPaperOrderHtml = "";
  let lastReconcileHtml = "";

  // ==================== 1. CLEAN 3-CARD DAILY COCKPIT (HOME) ====================
  function renderHomeCockpit() {
    const mount = document.getElementById("alinaHomeCockpit");
    if (!mount) return;

    const bus = window.ALINA_MARKET_BUS;
    const inst = bus?.getInstitutional?.() || null;
    const boot = bus?.getBootstrap?.() || null;
    const exp = bus?.getExpandedMarkets?.() || null;

    const btc = Number(bus?.getPrice?.("BTC") || boot?.quotes?.BTC?.price || 0);
    const eth = Number(bus?.getPrice?.("ETH") || boot?.quotes?.ETH?.price || 0);
    const gold = Number(bus?.getPrice?.("GOLD") || boot?.quotes?.GOLD?.price || 0);
    const spy = Number(bus?.getPrice?.("SPY") || boot?.quotes?.SPY?.price || 0);
    const nvda = Number(bus?.getPrice?.("NVDA") || boot?.quotes?.NVDA?.price || 0);
    const usdThb = Number(bus?.getPrice?.("USDTHB") || exp?.fxYield?.find((x) => x.sym === "USDTHB")?.px || 33.86);
    const gold965 = gold > 0 ? Math.round(gold * 0.472936 * usdThb / 50) * 50 : 0;

    const regime = inst?.regime || {};
    const regimeCode = regime.code || regime.regime || "";
    const hmmProbs = regime.hmm_probabilities || {};
    const hmmConfPct = Math.round(
      Math.max(Number(hmmProbs.trend || 0), Number(hmmProbs.sideways || 0), Number(hmmProbs.volatile || 0)) * 100
    );
    const cpcv = inst?.cpcv_pbo || {};
    const dsr = inst?.dsr || {};
    const macroEvents = Array.isArray(inst?.macro_calendar) ? inst.macro_calendar : [];
    const nextMacro = macroEvents[0] || { event: "US CPI Inflation Print", impact: "HIGH", blackout_min: 30 };

    const topSquads = Array.isArray(boot?.top_squads) ? boot.top_squads.slice(0, 3) : [];
    const newsSources = Array.isArray(inst?.news_truth_calibration?.source_scorecard)
      ? inst.news_truth_calibration.source_scorecard.slice(0, 3)
      : [];
    const smartAlertsCount = (() => {
      try { return JSON.parse(localStorage.getItem("alina_smart_alerts_v1") || "[]").length; } catch { return 0; }
    })();
    const cloudMode = window.ALINA_VAULT?.getSyncMode?.() || "local";
    const vaultLocked = window.ALINA_VAULT?.isPinConfigured?.() ? "ตั้ง PIN แล้ว" : "ยังไม่ตั้ง PIN";

    const pboPct = Number(cpcv.pbo_pct ?? (Number(cpcv.pbo || 0) * 100));
    const pboRisk = cpcv.overfit_risk || cpcv.risk_level || "—";
    const dsrPct = Number(dsr.dsr_prob != null ? Number(dsr.dsr_prob) * 100 : (dsr.dsr_prob_pct ?? 0));
    const obsSharpe = Number(dsr.sr ?? dsr.observed_sharpe ?? 0);

    mount.innerHTML = `
      <div class="cockpit-grid-3">
        <!-- CARD 1: MARKET PULSE & REGIME -->
        <section class="card cockpit-card">
          <div class="topbar-row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">
            <div>
              <div class="kicker">1 · ชีพจรตลาดสด (Single MarketBus)</div>
              <div style="font-size:15.5px;font-weight:800">ราคาหลัก &amp; สภาวะตลาดจริง</div>
            </div>
            <button class="icon-btn" onclick="switchTab('chart')">กราฟเต็ม →</button>
          </div>

          <div class="kv"><span>BTC / ETH</span><strong class="tabular">${btc > 0 ? fmtUsd(btc, 0) : "—"} · ${eth > 0 ? fmtUsd(eth, 1) : "—"}</strong></div>
          <div class="kv"><span>GOLD Spot / ทอง 96.5%</span><strong class="tabular">${gold > 0 ? fmtUsd(gold, 2) : "—"} · ${gold965 > 0 ? fmtThb(gold965) : "—"}</strong></div>
          <div class="kv"><span>SPY / NVDA</span><strong class="tabular">${spy > 0 ? fmtUsd(spy, 2) : "—"} · ${nvda > 0 ? fmtUsd(nvda, 2) : "—"}</strong></div>
          <div class="kv"><span>USD/THB</span><strong class="tabular">${fmtNum(usdThb, 2)} ฿/$</strong></div>

          <div class="inset-box" style="margin-top:10px">
            <div class="topbar-row" style="font-size:12.5px">
              <span class="sub">Regime (HMM + ADX + Hurst)</span>
              <strong class="${regimeCode === "TREND_BULL" ? "up" : regimeCode === "TREND_BEAR" ? "dn" : "accent"}">${esc(regime.label_th || regimeCode || "กำลังคำนวณ...")}</strong>
            </div>
            <div class="sub tabular" style="margin-top:4px;font-size:12px">
              ADX ${Number(regime.adx ?? 0).toFixed(1)} · Hurst H=${Number(regime.hurst ?? 0.5).toFixed(2)} · มั่นใจ HMM ${hmmConfPct}%
            </div>
          </div>
        </section>

        <!-- CARD 2: SIGNALS, OVERFIT AUDIT & MACRO -->
        <section class="card cockpit-card">
          <div class="topbar-row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">
            <div>
              <div class="kicker">2 · สัญญาณกลยุทธ์ &amp; ความเสี่ยง Overfit</div>
              <div style="font-size:15.5px;font-weight:800">CPCV PBO · DSR · ปฏิทินข่าวแรง</div>
            </div>
            <button class="icon-btn accent" onclick="switchTab('quantlab')">Quant Lab →</button>
          </div>

          <div class="kv">
            <span>โอกาส Overfit (CPCV PBO)</span>
            <strong class="${pboPct > 50 ? "dn" : pboPct > 30 ? "accent" : "up"} tabular">${inst ? pboPct.toFixed(1) + "%" : "—"} (${esc(pboRisk)})</strong>
          </div>
          <div class="kv">
            <span>ความเชื่อมั่นสถิติ (DSR · N=80)</span>
            <strong class="${dsrPct >= 80 ? "up" : dsrPct >= 55 ? "accent" : "dn"} tabular">${inst ? dsrPct.toFixed(1) + "%" : "—"} (SR ${obsSharpe.toFixed(2)})</strong>
          </div>
          <div class="kv">
            <span>อีเวนต์มหภาคถัดไป</span>
            <strong class="dn">${esc(nextMacro.event)} · พักบอท ${nextMacro.blackout_min || 30}m</strong>
          </div>

          <div class="inset-box" style="margin-top:10px">
            <div style="font-size:12px;font-weight:700;margin-bottom:4px">ผู้นำกลุ่มบอท (Bootstrap 36 KB · โหลดไว)</div>
            ${topSquads.length
              ? topSquads.map((sq) => {
                  const eq = Number(sq.best_equity_100k || sq.equity_100k || 100000);
                  const ret = Number.isFinite(Number(sq.ret_pct)) ? Number(sq.ret_pct) : ((eq / 100000) - 1) * 100;
                  return `<div class="topbar-row" style="font-size:12px;padding:2px 0"><span>${esc(sq.name_th || sq.name || sq.id)}</span><strong class="${ret >= 0 ? "up" : "dn"} tabular">${ret >= 0 ? "+" : ""}${fmtNum(ret, 2)}%</strong></div>`;
                }).join("")
              : `<div class="sub" style="font-size:12px">ข้อมูลกลุ่มบอทพร้อมโหลดแบบ Lazy-load เมื่อเปิดแท็บกลุ่มบอท</div>`}
          </div>
        </section>

        <!-- CARD 3: NEWS TRUTH, ALERTS & QUICK ACTIONS -->
        <section class="card cockpit-card">
          <div class="topbar-row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">
            <div>
              <div class="kicker">3 · ความน่าเชื่อถือข่าว &amp; ปฏิบัติการด่วน</div>
              <div style="font-size:15.5px;font-weight:800">Brier Score · พอร์ตทดลอง · Vault</div>
            </div>
            <button class="icon-btn accent" onclick="switchTab('paperdesk')">Paper Desk →</button>
          </div>

          ${newsSources.length
            ? newsSources.map((s) => `<div class="kv"><span>${esc(s.source)} <span class="sub">(T${esc(s.tier)})</span></span><strong class="${Number(s.brier_score) <= 0.16 ? "up" : "accent"} tabular">Brier ${Number(s.brier_score).toFixed(2)}</strong></div>`).join("")
            : `<div class="kv"><span>News Truth Calibration</span><span class="sub">กำลังซิงก์คะแนน Brier Score...</span></div>`}
          <div class="kv"><span>แจ้งเตือนในแอป · พื้นที่จัดเก็บ</span><strong class="tabular">${smartAlertsCount} รายการ · ${cloudMode === "cloud" ? "Cloud Sync" : "Local AES-GCM"} (${vaultLocked})</strong></div>

          <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px">
            <button class="btn-primary" style="flex:1;min-width:110px" onclick="switchTab('quantlab')">Quant Lab</button>
            <button class="icon-btn" style="flex:1;min-width:105px" onclick="switchTab('paperdesk')">พอร์ตทดลอง</button>
            <button class="icon-btn" onclick="openAlinaSuite('markets')">ตลาด &amp; ภาษี</button>
            <button class="icon-btn" onclick="openAlinaSuite('news')">เช็กมิจฉาชีพ</button>
            <button class="icon-btn" onclick="openAlinaSuite('ux')">Vault / ซิงก์</button>
          </div>
        </section>
      </div>
    `;
  }

  // ==================== 2. QUANT LAB INSTITUTIONAL SUB-PANELS ====================
  function renderInstitutionalDeepPanel() {
    const mount = document.getElementById("qlInstitutionalDeepRoot");
    if (!mount) return;
    const inst = window.ALINA_MARKET_BUS?.getInstitutional?.();
    if (!inst) {
      mount.innerHTML = `<div class="card sub">กำลังโหลดผลคำนวณเชิงสถาบันจาก <code>api/v1/institutional_quant.json</code>...</div>`;
      return;
    }

    const hrp = inst.hrp_portfolio || {};
    const hrpWeights = hrp.weights || {};
    const weightSum = Object.values(hrpWeights).reduce((acc, v) => acc + Number(v || 0), 0) || 1;
    const optCur = (inst.options_iv_surface && inst.options_iv_surface.currencies) || {};
    const optBtc = optCur.BTC || {};
    const optEth = optCur.ETH || {};
    const tcaAssets = Array.isArray(inst.tca_microstructure?.assets) ? inst.tca_microstructure.assets : [];
    const tcaBtc = tcaAssets.find((a) => a.symbol === "BTC") || tcaAssets[0] || {};
    const tcaGold = tcaAssets.find((a) => a.symbol === "GOLD") || {};
    const brinson = inst.brinson_attribution || {};
    const scenarios = Array.isArray(inst.survivorship_stress) ? inst.survivorship_stress : [];

    const hrpRows = Object.entries(hrpWeights)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .map(([sym, w]) => {
        const pct = Number(w) * 100;
        return `<div style="margin-bottom:6px">
          <div class="topbar-row" style="font-size:12.5px"><strong>${esc(sym)}</strong><span class="tabular">${pct.toFixed(2)}%</span></div>
          <div style="height:6px;background:var(--bg);border-radius:3px;overflow:hidden"><div style="width:${Math.min(100, pct * 2.2)}%;height:100%;background:var(--accent)"></div></div>
        </div>`;
      }).join("");

    mount.innerHTML = `
      <div class="grid-2" style="gap:12px;margin-bottom:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title">
            <span>Ledoit-Wolf Shrinkage + HRP Allocation</span>
            <span class="meta-inline tabular">ผลรวมน้ำหนัก ${(weightSum * 100).toFixed(2)}% · Vol ${Number(hrp.portfolio_vol_ann_pct || 0).toFixed(2)}%</span>
          </div>
          <div class="sub" style="margin-bottom:10px">จัดสรรน้ำหนักพอร์ตตามโครงสร้างคลัสเตอร์จริง ลดความเสี่ยงกระจุกตัวโดยไม่พึ่งการกลับเมทริกซ์ผันผวน (Shrinkage λ=${Number(hrp.shrinkage_intensity ?? hrp.shrinkage_lambda ?? 0).toFixed(3)})</div>
          ${hrpRows || `<div class="sub">ไม่มีข้อมูลน้ำหนัก HRP</div>`}
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title">
            <span>Deribit Live Options IV Surface &amp; 25d Skew</span>
            <button class="icon-btn accent" onclick="alinaRefreshLiveOptionsIv()">รีเฟรช IV สด</button>
          </div>
          <div class="stat-grid-2" style="margin-bottom:10px">
            <div class="stat-cell">
              <span class="k">BTC ATM Implied Vol</span>
              <strong class="accent tabular">${Number(optBtc.atm_iv_pct || 0).toFixed(2)}%</strong>
              <span class="sub tabular">25d Skew ${Number(optBtc.skew_25d_rr ?? 0) >= 0 ? "+" : ""}${Number(optBtc.skew_25d_rr ?? 0).toFixed(2)}% · ${esc(optBtc.source || "Deribit")}</span>
            </div>
            <div class="stat-cell">
              <span class="k">ETH ATM Implied Vol</span>
              <strong class="accent tabular">${Number(optEth.atm_iv_pct || 0).toFixed(2)}%</strong>
              <span class="sub tabular">25d Skew ${Number(optEth.skew_25d_rr ?? 0) >= 0 ? "+" : ""}${Number(optEth.skew_25d_rr ?? 0).toFixed(2)}% · ${esc(optEth.source || "Deribit")}</span>
            </div>
          </div>
          <div id="liveIvRefreshNote" class="sub">แหล่งข้อมูล: ${inst.options_iv_surface?.live_feed_ok ? "Deribit Live Public API" : "Cached Snapshot"} · BTC OI ${fmtNum(optBtc.total_oi_contracts || 0, 0)} สัญญา · Skew บวกสูงหมายถึงตลาดจ่ายพรีเมียมซื้อ Put ป้องกันขาลง</div>
        </div>
      </div>

      <div class="grid-2" style="gap:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title">
            <span>TCA Microstructure &amp; Brinson-Fachler Attribution</span>
            <span class="meta-inline">ต้นทุนจริงครบทุกมิติ (Ticket $25k)</span>
          </div>
          <div class="kv"><span>Vol-Scaled Spread (BTC)</span><strong class="tabular">${Number(tcaBtc.vol_scaled_spread_bps || 0).toFixed(2)} bps</strong></div>
          <div class="kv"><span>Square-Root Impact (BTC / GOLD)</span><strong class="tabular">${Number(tcaBtc.sqrt_impact_25k_bps || 0).toFixed(2)} / ${Number(tcaGold.sqrt_impact_25k_bps || 0).toFixed(2)} bps</strong></div>
          <div class="kv"><span>BTC / GOLD Round-Trip Total Cost</span><strong class="dn tabular">${Number(tcaBtc.total_roundtrip_bps || 0).toFixed(2)} / ${Number(tcaGold.total_roundtrip_bps || 0).toFixed(2)} bps</strong></div>
          <div class="kv"><span>Perp 8h Funding / Gold Wed 3× Swap</span><strong class="tabular">${Number(tcaBtc.funding_8h_bps || 1.0).toFixed(2)} bps · ${Number(tcaGold.fx_triple_wed_swap_bps || 0.85).toFixed(2)} bps</strong></div>
          <div class="clean-section-title" style="margin-top:10px"><span>Brinson-Fachler Active Attribution</span></div>
          <div class="kv"><span>Allocation Effect / Selection Effect</span><strong class="tabular">${Number(brinson.allocation_bps || 0).toFixed(1)} bps / ${Number(brinson.selection_bps || 0).toFixed(1)} bps</strong></div>
          <div class="kv"><span>Total Active Return สุทธิเทียบ Benchmark</span><strong class="${Number(brinson.total_active_bps || 0) >= 0 ? "up" : "dn"} tabular">${Number(brinson.total_active_bps || 0) >= 0 ? "+" : ""}${Number(brinson.total_active_bps || 0).toFixed(1)} bps</strong></div>
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title">
            <span>Survivorship-Free Crisis Stress Tests</span>
            <span class="meta-inline">รวมเหตุการณ์เหรียญ/ธนาคารล่ม</span>
          </div>
          <div class="table-wrap">
            <table class="data-tbl">
              <thead><tr><th>เหตุการณ์จำลอง</th><th>พอร์ต All-In</th><th>พอร์ตคุมความเสี่ยง HRP/ATR</th></tr></thead>
              <tbody>
                ${scenarios.map((sc) => `<tr>
                  <td><strong>${esc(sc.event || sc.name)}</strong><br/><span class="sub">${esc(sc.lesson || sc.note || "")}</span></td>
                  <td class="dn tabular">${Number(sc.all_in_dd_pct ?? sc.shock_pct ?? 0).toFixed(1)}%</td>
                  <td class="up tabular">${Number(sc.atr_safe_max_dd_pct ?? 0).toFixed(1)}%</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  window.alinaRefreshLiveOptionsIv = async function () {
    const note = document.getElementById("liveIvRefreshNote");
    if (note) note.textContent = "กำลังดึง Deribit Options IV สดผ่าน /api/options/iv ...";
    try {
      const [rBtc, rEth] = await Promise.all([
        fetch("/api/options/iv?currency=BTC").then((r) => (r.ok ? r.json() : null)),
        fetch("/api/options/iv?currency=ETH").then((r) => (r.ok ? r.json() : null)),
      ]);
      if (!rBtc && !rEth) throw new Error("Feed unavailable");
      if (note) {
        note.innerHTML = `<strong class="up">อัปเดตสดสำเร็จ (${esc((rBtc?.updatedUtc || "").slice(11, 19))} UTC):</strong> BTC IV ${Number(rBtc?.atmIvPct || 0).toFixed(2)}% (Skew +${Number(rBtc?.skew25dRr || 0).toFixed(2)}%) · ETH IV ${Number(rEth?.atmIvPct || 0).toFixed(2)}%`;
      }
      if (typeof showToast === "function") showToast("อัปเดตค่า Deribit Options IV สดแล้ว");
    } catch {
      if (note) note.textContent = "ใช้ค่าแคชล่าสุดจาก institutional_quant.json (โหมดออฟไลน์/Static)";
    }
  };

  window.switchAlinaQuantLabTab = function (sub) {
    activeQuantSubTab = sub || "overview";
    document.querySelectorAll("[data-ql-tab]").forEach((b) => {
      b.classList.toggle("act", b.dataset.qlTab === activeQuantSubTab);
    });
    document.querySelectorAll("[data-ql-panel]").forEach((p) => {
      const show = activeQuantSubTab === "overview"
        ? p.dataset.qlPanel === "overview"
        : p.dataset.qlPanel === activeQuantSubTab;
      p.style.display = show ? "" : "none";
    });

    // Trigger immediate repaint for newly revealed module
    if (activeQuantSubTab === "overview" || activeQuantSubTab === "institutional") renderInstitutionalDeepPanel();
    if (activeQuantSubTab === "autopilot" && typeof window.renderAlinaAutoPilot === "function") window.renderAlinaAutoPilot();
    if (activeQuantSubTab === "twinlab" && typeof window.renderAlinaTwinSummary === "function") window.renderAlinaTwinSummary();
    if (activeQuantSubTab === "exp12" && typeof window.renderAlinaExp12Card === "function") window.renderAlinaExp12Card();
    if (activeQuantSubTab === "hedging" && typeof window.renderAlinaHedging === "function") window.renderAlinaHedging();
    if (activeQuantSubTab === "aiaudit" && typeof window.renderAlinaInstitutionalAudit === "function") window.renderAlinaInstitutionalAudit();
  };

  // ==================== 3. ZERO-KEY AUTONOMOUS PAPER EXECUTION, RISK ENGINE & KILL-SWITCH ====================
  async function fetchPaperStatus() {
    try {
      const resp = await fetch("/api/paper/status");
      if (resp.ok) {
        paperStatusCache = await resp.json();
        paperStatusCache._staticSnapshot = false;
        return paperStatusCache;
      }
    } catch {}
    // Static GitHub Pages fallback: read hourly cron autonomous state snapshot (zero keys!)
    try {
      const r2 = await fetch("./api/v1/paper_autonomous_state.json");
      if (r2.ok) {
        const snap = await r2.json();
        snap._staticSnapshot = true;
        paperStatusCache = snap;
        return paperStatusCache;
      }
    } catch {}
    return null;
  }

  window.renderAlinaPaperDesk = async function () {
    const mount = document.getElementById("alinaPaperExecWorkspace");
    if (!mount) return;
    const st = await fetchPaperStatus();

    const liveBtc = Number(window.ALINA_MARKET_BUS?.getPrice?.("BTC") || 47000);
    const liveEth = Number(window.ALINA_MARKET_BUS?.getPrice?.("ETH") || 1500);
    const liveSol = Number(window.ALINA_MARKET_BUS?.getPrice?.("SOL") || 85);
    const liveGold = Number(window.ALINA_MARKET_BUS?.getPrice?.("GOLD") || 3691);
    const liveSpy = Number(window.ALINA_MARKET_BUS?.getPrice?.("SPY") || 724);

    if (!st) {
      mount.innerHTML = `<div class="card">
        <div class="card-title"><span>Zero-Key Autonomous Paper Engine</span><span class="meta-inline">กำลังเตรียมข้อมูลพอร์ตจำลอง</span></div>
        <div class="sub">กำลังโหลดสถานะพอร์ตจำลองอัตโนมัติ...</div>
      </div>`;
      return;
    }

    const lim = st.limits || {};
    const ap = st.autoPilot || {};
    const positions = Array.isArray(st.positions) ? st.positions : Object.values(st.positions || {});
    const logs = Array.isArray(st.auditTrail) ? st.auditTrail : (Array.isArray(st.auditLog) ? st.auditLog : []);
    const halted = Boolean(lim.killSwitchActive ?? st.killSwitchActive);
    const autoOn = Boolean(ap.enabled) && !halted;
    const isStatic = Boolean(st._staticSnapshot);
    const maxPosPct = lim.maxAssetWeightPct ?? lim.maxPositionPct ?? 25;
    const maxOrderUsd = lim.maxOrderUsd ?? 15000;
    const maxDailyLossPct = lim.maxDailyLossPct ?? lim.dailyLossLimitPct ?? 3;
    const maxOrdersMin = lim.maxOrdersPerMin ?? lim.maxOpenPositions ?? 12;
    const unrealUsd = Number(st.unrealizedPnlUsd || 0);
    const realUsd = Number(st.dailyRealizedPnlUsd || 0);
    const totalPnlUsd = unrealUsd + realUsd;
    const lastTickTxt = ap.lastTickUtc ? `${String(ap.lastTickUtc).slice(11, 19)} UTC` : "กำลังเริ่มรอบแรก...";

    mount.innerHTML = `
      <div class="card" style="border-color:${halted ? "#fb7185" : "var(--border)"}">
        <div class="topbar-row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">
          <div>
            <div class="kicker">Zero-Key Autonomous Paper Engine · ไม่ต้องใช้ API Key · เซฟพอร์ตลงดิสก์ถาวร</div>
            <div style="font-size:17px;font-weight:800">พอร์ตจำลองอัตโนมัติ (Auto-Pilot 24/7 + Pre-Trade Risk Gate)</div>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            ${!isStatic ? `<button class="btn-primary" onclick="alinaAutoPilotRunNow()" ${halted ? "disabled" : ""}>⚡ รันรอบสแกนทันที</button>` : ""}
            ${!isStatic ? `<button class="icon-btn" onclick="alinaAutoPilotToggle()">${ap.enabled ? "⏸ พัก Auto-Pilot" : "▶ เปิด Auto-Pilot"}</button>` : ""}
            ${!isStatic ? `<button class="icon-btn" onclick="alinaPaperReconcile()">ตรวจกระทบยอด</button>` : ""}
            <button class="icon-btn" onclick="renderAlinaPaperDesk()">รีเฟรช</button>
            ${!isStatic ? (halted
              ? `<button class="icon-btn accent" onclick="alinaKillSwitchReset()">ปลดล็อก Kill-Switch</button>`
              : `<button class="icon-btn" style="border-color:#fb7185;color:#fb7185" onclick="alinaKillSwitchArm()">⛔ Kill-Switch</button>`) : ""}
          </div>
        </div>

        ${isStatic ? `<div class="inset-box" style="margin-bottom:12px">
          <strong>โหมด Static Cloud Snapshot (GitHub Actions 24/7):</strong> กำลังแสดงพอร์ตจำลองอัตโนมัติที่อัปเดตทุกชั่วโมงโดยไม่ต้องใช้ API Key
        </div>` : ""}

        ${halted ? `<div class="inset-box" style="border-color:#fb7185;margin-bottom:12px">
          <strong class="dn">⛔ GLOBAL KILL-SWITCH ACTIVE — หยุดระบบอัตโนมัติและปิดโพสิชันจำลองทั้งหมดแล้ว</strong>
          <div class="sub" style="margin-top:4px">กด "ปลดล็อก Kill-Switch" เมื่อต้องการให้ Auto-Pilot กลับมาทำงาน</div>
        </div>` : ""}

        ${killSwitchArmed && !halted ? `<div class="inset-box" style="border-color:#f59e0b;margin-bottom:12px">
          <div class="topbar-row" style="flex-wrap:wrap;gap:8px">
            <span><strong style="color:#f59e0b">ยืนยันขั้นตอนที่ 2/2:</strong> กดยืนยันเพื่อหยุด Auto-Pilot และล้างโพสิชันจำลองทันที</span>
            <div class="row" style="gap:6px">
              <button class="btn-primary" style="background:#dc2626;border-color:#dc2626" onclick="alinaKillSwitchConfirm()">ยืนยัน HALT &amp; FLATTEN</button>
              <button class="icon-btn" onclick="alinaKillSwitchCancel()">ยกเลิก</button>
            </div>
          </div>
        </div>` : ""}

        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell">
            <span class="k">มูลค่าพอร์ตจำลอง (Paper Equity)</span>
            <strong class="${totalPnlUsd >= 0 ? "up" : "dn"} tabular">${fmtUsd(st.equityUsd, 2)}</strong>
            <span class="sub tabular">เงินสด ${fmtUsd(st.cashUsd, 2)} · PnL ${totalPnlUsd >= 0 ? "+" : ""}${fmtUsd(totalPnlUsd, 2)}</span>
          </div>
          <div class="stat-cell">
            <span class="k">Zero-Key Auto-Pilot (รันเองอัตโนมัติ)</span>
            <strong class="${autoOn ? "up" : "warn"} tabular">${autoOn ? `RUNNING · ทุก ${ap.intervalSec || 60} วิ` : halted ? "HALTED" : "PAUSED"}</strong>
            <span class="sub tabular">สแกนแล้ว ${ap.ticksCompleted || 0} รอบ · อัปเดต ${esc(lastTickTxt)}</span>
          </div>
          <div class="stat-cell">
            <span class="k">เพดานความเสี่ยง (Pre-Trade Gate)</span>
            <strong class="accent tabular">≤${maxPosPct}% · ≤${fmtUsd(maxOrderUsd, 0)}</strong>
            <span class="sub tabular">ขาดทุน/วัน -${maxDailyLossPct}% · ชนะ ${ap.wins || 0} / แพ้ ${ap.losses || 0}</span>
          </div>
          <div class="stat-cell">
            <span class="k">สถานะ Kill-Switch &amp; บันทึกถาวร</span>
            <strong class="${halted ? "dn" : "up"}">${halted ? "HALTED (ระงับ)" : "ARMED &amp; READY"}</strong>
            <span class="sub tabular">Audit Log ${logs.length} เหตุการณ์ (เซฟลงดิสก์)</span>
          </div>
        </div>

        ${!isStatic ? `<div class="inset-box" style="margin-bottom:12px">
          <div class="topbar-row" style="flex-wrap:wrap;gap:8px">
            <div class="sub"><strong>สถานะรอบล่าสุด:</strong> ${esc(ap.lastTickNote || "พร้อมสแกนราคาสาธารณะฟรี")}</div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <label class="sub" style="display:inline-flex;align-items:center;gap:6px">กลยุทธ์ Auto
                <select id="peAutoStrat" onchange="alinaAutoPilotUpdateCfg()">
                  <option value="balanced_momentum" ${ap.strategy === "balanced_momentum" ? "selected" : ""}>Balanced Momentum (สมดุล)</option>
                  <option value="trend_breakout" ${ap.strategy === "trend_breakout" ? "selected" : ""}>Trend Breakout (ตามเทรนด์แรง)</option>
                  <option value="defensive_mean_revert" ${ap.strategy === "defensive_mean_revert" ? "selected" : ""}>Defensive Mean-Revert (ช้อนแนวรับ)</option>
                </select>
              </label>
              <label class="sub" style="display:inline-flex;align-items:center;gap:6px">รอบสแกน
                <select id="peAutoInterval" onchange="alinaAutoPilotUpdateCfg()">
                  <option value="30" ${Number(ap.intervalSec) === 30 ? "selected" : ""}>ทุก 30 วินาที</option>
                  <option value="60" ${Number(ap.intervalSec || 60) === 60 ? "selected" : ""}>ทุก 1 นาที</option>
                  <option value="300" ${Number(ap.intervalSec) === 300 ? "selected" : ""}>ทุก 5 นาที</option>
                </select>
              </label>
              <button class="icon-btn" onclick="alinaPaperResetPortfolio()">รีเซ็ตพอร์ต $100k</button>
            </div>
          </div>
        </div>` : ""}

        ${!isStatic ? `<div class="grid-2" style="gap:12px">
          <!-- MANUAL ZERO-KEY ORDER TICKET -->
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:8px">ส่งคำสั่งจำลองด้วยตัวเอง (Zero-Key · ผ่าน Pre-Trade Risk Gate)</div>
            <div class="filter-row" style="gap:8px;margin-bottom:8px">
              <label class="sub">สินทรัพย์
                <select id="peSymSel" onchange="alinaPaperSyncPrice()">
                  <option value="BTC">BTC (${fmtUsd(liveBtc, 0)})</option>
                  <option value="ETH">ETH (${fmtUsd(liveEth, 1)})</option>
                  <option value="SOL">SOL (${fmtUsd(liveSol, 2)})</option>
                  <option value="GOLD">GOLD (${fmtUsd(liveGold, 2)})</option>
                  <option value="SPY">SPY (${fmtUsd(liveSpy, 2)})</option>
                </select>
              </label>
              <label class="sub">ฝั่ง
                <select id="peSideSel"><option value="BUY">BUY (ซื้อ)</option><option value="SELL">SELL (ขาย)</option></select>
              </label>
              <label class="sub">จำนวนหน่วย (Qty)<input id="peQtyIn" type="number" value="0.015" step="0.005" min="0.0001" /></label>
            </div>
            <div class="filter-row" style="gap:8px;margin-bottom:8px">
              <label class="sub">ราคาอ้างอิงสด ($)<input id="pePxIn" type="number" value="${liveBtc.toFixed(2)}" step="1" /></label>
              <label class="sub">Stop Loss อัตโนมัติ (%)<input id="peSlPctIn" type="number" value="2.2" step="0.5" min="0.2" /></label>
            </div>
            <div class="row" style="gap:6px;flex-wrap:wrap">
              <button class="btn-primary" onclick="alinaPaperSubmitOrder()" ${halted ? "disabled" : ""}>ส่งคำสั่งตรวจ Risk Gate →</button>
              <button class="icon-btn" onclick="alinaPaperTestOversized()">ทดสอบคำสั่งเกินลิมิต (ต้องโดนบล็อก)</button>
            </div>
            <div id="peOrderRespBox" class="sub" style="margin-top:8px">${lastPaperOrderHtml || ""}</div>
          </div>

          <!-- RISK GATE LIMITS & RECONCILIATION -->
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:8px">ตั้งเพดาน Pre-Trade Risk Gate (คุมทั้ง Auto-Pilot และมือ)</div>
            <div class="filter-row" style="gap:8px;margin-bottom:8px">
              <label class="sub">สัดส่วนสูงสุด (%)<input id="peLimPosPct" type="number" value="${maxPosPct}" min="2" max="100" /></label>
              <label class="sub">สูงสุดต่อไม้ ($)<input id="peLimMaxUsd" type="number" value="${maxOrderUsd}" min="100" step="100" /></label>
              <label class="sub">ขาดทุน/วัน (%)<input id="peLimDailyLoss" type="number" value="${maxDailyLossPct}" min="0.5" max="25" step="0.5" /></label>
              <label class="sub">ออเดอร์/นาทีสูงสุด<input id="peLimMaxOpen" type="number" value="${maxOrdersMin}" min="1" max="60" /></label>
            </div>
            <button class="icon-btn accent" onclick="alinaPaperSaveLimits()">บันทึกเพดานความเสี่ยง</button>
            <div id="peReconcileBox" class="sub" style="margin-top:8px">${lastReconcileHtml || `กด "ตรวจกระทบยอด" เพื่อเทียบโพสิชันกับสมุดบัญชีจำลอง`}</div>
          </div>
        </div>` : ""}
      </div>

      <div class="grid-2" style="gap:12px">
        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>โพสิชันจำลองที่เปิดอยู่ (${positions.length})</span><span class="meta-inline">มี Auto SL/TP คุมทุกไม้</span></div>
          ${positions.length
            ? `<div class="table-wrap"><table class="data-tbl"><thead><tr><th>สินทรัพย์</th><th>จำนวน</th><th>ทุนเฉลี่ย</th><th>ราคาล่าสุด</th><th>SL / TP</th><th>PnL</th></tr></thead><tbody>
                ${positions.map((p) => {
                  const mark = Number(p.markPrice || p.avgPrice || 0);
                  const uUsd = Number(p.unrealizedUsd ?? (mark - p.avgPrice) * p.qty);
                  const uPct = Number(p.unrealizedPct ?? (((mark - p.avgPrice) / Math.max(1e-9, p.avgPrice)) * 100));
                  const cls = uUsd >= 0 ? "up" : "dn";
                  return `<tr>
                    <td><strong>${esc(p.symbol)}</strong></td>
                    <td class="tabular">${fmtNum(p.qty, 4)}</td>
                    <td class="tabular">${fmtUsd(p.avgPrice, 2)}</td>
                    <td class="tabular">${fmtUsd(mark, 2)}</td>
                    <td class="tabular sub">${p.stopLossPrice ? fmtUsd(p.stopLossPrice, 0) : "—"} / ${p.takeProfitPrice ? fmtUsd(p.takeProfitPrice, 0) : "—"}</td>
                    <td class="tabular ${cls}">${uUsd >= 0 ? "+" : ""}${fmtUsd(uUsd, 2)} (${uPct >= 0 ? "+" : ""}${fmtNum(uPct, 2)}%)</td>
                  </tr>`;
                }).join("")}
              </tbody></table></div>`
            : `<div class="sub">ยังไม่มีโพสิชันเปิด — Auto-Pilot จะสแกนราคาสาธารณะฟรีและเปิดไม้ให้อัตโนมัติเมื่อพบสัญญาณผ่านเกณฑ์ หรือกด "⚡ รันรอบสแกนทันที"</div>`}
        </div>

        <div class="card" style="margin-bottom:0">
          <div class="card-title"><span>Append-Only Execution Audit Log (ล่าสุด ${Math.min(14, logs.length)} รายการ)</span></div>
          <div style="max-height:240px;overflow:auto">
            ${logs.length
              ? logs.slice(0, 14).map((l) => `<div class="kv" style="padding:5px 0">
                  <span style="font-size:12.5px"><strong>[${esc(l.eventType || l.action || "EVENT")}]</strong> ${esc(l.summary || l.detail || "")}</span>
                  <span class="sub tabular" style="font-size:11.5px">${esc((l.ts || "").slice(11, 19))}</span>
                </div>`).join("")
              : `<div class="sub">ยังไม่มีบันทึกคำสั่ง</div>`}
          </div>
        </div>
      </div>
    `;
  };

  window.alinaAutoPilotRunNow = async function () {
    try {
      const resp = await fetch("/api/paper/autopilot/tick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await resp.json();
      lastPaperOrderHtml = `<strong class="up">⚡ รอบสแกน Auto-Pilot เสร็จแล้ว:</strong> ${esc(data.note || "อัปเดตเรียบร้อย")}`;
      if (typeof showToast === "function") showToast(data.note || "สแกนรอบ Auto-Pilot แล้ว");
      await window.renderAlinaPaperDesk();
      return data;
    } catch {
      return null;
    }
  };

  window.alinaAutoPilotToggle = async function () {
    const next = !Boolean(paperStatusCache?.autoPilot?.enabled);
    try {
      await fetch("/api/paper/autopilot/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (typeof showToast === "function") showToast(next ? "▶ เปิด Zero-Key Auto-Pilot แล้ว" : "⏸ พัก Auto-Pilot ชั่วคราวแล้ว");
      await window.renderAlinaPaperDesk();
    } catch {}
  };

  window.alinaAutoPilotUpdateCfg = async function () {
    const strategy = document.getElementById("peAutoStrat")?.value || "balanced_momentum";
    const intervalSec = Number(document.getElementById("peAutoInterval")?.value || 60);
    try {
      await fetch("/api/paper/autopilot/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ strategy, intervalSec }),
      });
      if (typeof showToast === "function") showToast(`บันทึกการตั้งค่า Auto-Pilot (${strategy} · ทุก ${intervalSec} วิ)`);
      await window.renderAlinaPaperDesk();
    } catch {}
  };

  window.alinaPaperResetPortfolio = async function () {
    try {
      await fetch("/api/paper/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      lastPaperOrderHtml = `<strong class="up">✓ รีเซ็ตพอร์ตจำลองเป็น $100,000.00 เรียบร้อยแล้ว</strong>`;
      if (typeof showToast === "function") showToast("รีเซ็ตพอร์ตจำลองเป็น $100,000 แล้ว");
      await window.renderAlinaPaperDesk();
    } catch {}
  };

  window.alinaPaperSyncPrice = function () {
    const sym = document.getElementById("peSymSel")?.value || "BTC";
    const px = Number(window.ALINA_MARKET_BUS?.getPrice?.(sym) || 0);
    const inp = document.getElementById("pePxIn");
    if (inp && px > 0) inp.value = px.toFixed(2);
  };

  window.alinaPaperSaveLimits = async function () {
    const payload = {
      maxAssetWeightPct: Number(document.getElementById("peLimPosPct")?.value || 25),
      maxOrderUsd: Number(document.getElementById("peLimMaxUsd")?.value || 15000),
      maxDailyLossPct: Number(document.getElementById("peLimDailyLoss")?.value || 3),
      maxOrdersPerMin: Number(document.getElementById("peLimMaxOpen")?.value || 12),
    };
    try {
      const resp = await fetch("/api/paper/limits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (resp.ok) {
        if (typeof showToast === "function") showToast("อัปเดตเพดาน Pre-Trade Risk Gate แล้ว");
        window.renderAlinaPaperDesk();
      }
    } catch {}
  };

  window.alinaPaperSubmitOrder = async function (overridePayload = null) {
    const out = document.getElementById("peOrderRespBox");
    const symbol = overridePayload?.symbol || document.getElementById("peSymSel")?.value || "BTC";
    const side = overridePayload?.side || document.getElementById("peSideSel")?.value || "BUY";
    const qty = Number(overridePayload?.qty ?? document.getElementById("peQtyIn")?.value ?? 0.015);
    const price = Number(overridePayload?.price ?? document.getElementById("pePxIn")?.value ?? 47000);
    const slPct = Number(overridePayload?.stopLossPct ?? document.getElementById("peSlPctIn")?.value ?? 2.2);
    const venue = "local_paper";
    const clientOrderId = `ord-${Date.now()}-${Math.floor(performance.now() * 100)}`;

    if (out) out.textContent = "กำลังตรวจสอบเงื่อนไข Pre-Trade Risk Gate ฝั่งเซิร์ฟเวอร์...";
    try {
      const resp = await fetch("/api/paper/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientOrderId, venue, symbol, side, qty, price, stopLossPct: slPct }),
      });
      const data = await resp.json();
      if (!resp.ok || data.rejected || data.ok === false) {
        const reasons = data.reasons || data.risk?.reasons || [data.error || "Rejected by Risk Gate"];
        lastPaperOrderHtml = `<strong class="dn">⛔ Risk Gate ปฏิเสธคำสั่ง:</strong> ${esc(reasons.join(" · "))}`;
        await window.renderAlinaPaperDesk();
      } else {
        lastPaperOrderHtml = `<strong class="up">✓ คำสั่งผ่าน Risk Gate &amp; บันทึกแล้ว (Zero-Key Local Paper):</strong> ${esc(side)} ${fmtNum(qty, 4)} ${esc(symbol)} @ ${fmtUsd(data.fillPrice || price, 2)} (ID: ${esc(clientOrderId)})`;
        await window.renderAlinaPaperDesk();
      }
      return data;
    } catch (err) {
      lastPaperOrderHtml = `<span class="dn">ส่งคำสั่งไม่สำเร็จ: ${esc(err?.message || "Network error")}</span>`;
      if (out) out.innerHTML = lastPaperOrderHtml;
      return { ok: false, error: err?.message };
    }
  };

  window.alinaPaperTestOversized = function () {
    const sym = document.getElementById("peSymSel")?.value || "BTC";
    const px = Number(document.getElementById("pePxIn")?.value || window.ALINA_MARKET_BUS?.getPrice?.("BTC") || 47000);
    const maxUsd = Number(paperStatusCache?.limits?.maxOrderUsd || 15000);
    const oversizedUsd = Math.max(maxUsd * 1.8, 28000);
    return window.alinaPaperSubmitOrder({
      symbol: sym,
      side: "BUY",
      qty: Number((oversizedUsd / Math.max(1, px)).toFixed(4)),
      price: px,
      stopLossPct: 2.2,
    });
  };

  window.alinaPaperReconcile = async function () {
    const out = document.getElementById("peReconcileBox");
    try {
      const resp = await fetch("/api/paper/reconcile", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await resp.json();
      const isClean = Boolean(data.clean ?? data.matched);
      lastReconcileHtml = isClean
        ? `<strong class="up">✓ กระทบยอดตรงกัน 100% (0 Discrepancies · ${esc((data.checkedAt || new Date().toISOString()).slice(11, 19))} UTC)</strong>`
        : `<strong class="dn">⚠ พบส่วนต่าง ${data.drifts?.length || 0} รายการ — กรุณาตรวจสอบ</strong>`;
      if (out) out.innerHTML = lastReconcileHtml;
      return data;
    } catch {
      return null;
    }
  };

  window.alinaKillSwitchArm = function () {
    killSwitchArmed = true;
    window.renderAlinaPaperDesk();
  };
  window.alinaKillSwitchCancel = function () {
    killSwitchArmed = false;
    window.renderAlinaPaperDesk();
  };
  window.alinaKillSwitchConfirm = async function () {
    killSwitchArmed = false;
    try {
      await fetch("/api/paper/kill-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activate: true, reason: "User 2-Step Global Kill-Switch Confirmed" }),
      });
      if (typeof showToast === "function") showToast("⛔ เปิด Global Kill-Switch และล้างโพสิชันจำลองทั้งหมดแล้ว");
      await window.renderAlinaPaperDesk();
    } catch {}
  };
  window.alinaKillSwitchReset = async function () {
    try {
      await fetch("/api/paper/kill-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activate: false, reason: "User Resumed Paper Engine" }),
      });
      if (typeof showToast === "function") showToast("ปลดล็อก Kill-Switch เรียบร้อยแล้ว");
      await window.renderAlinaPaperDesk();
    } catch {}
  };

  window.renderAlinaHomeCockpit = renderHomeCockpit;
  window.renderAlinaInstitutionalDeepPanel = renderInstitutionalDeepPanel;

  function boot() {
    renderHomeCockpit();
    if (window.ALINA_MARKET_BUS && typeof window.ALINA_MARKET_BUS.subscribe === "function") {
      window.ALINA_MARKET_BUS.subscribe(() => {
        const homePage = document.getElementById("page-home");
        if (!homePage || homePage.classList.contains("active")) renderHomeCockpit();
        const qlPage = document.getElementById("page-quantlab");
        if (qlPage && qlPage.classList.contains("active") && (activeQuantSubTab === "overview" || activeQuantSubTab === "institutional")) {
          renderInstitutionalDeepPanel();
        }
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
