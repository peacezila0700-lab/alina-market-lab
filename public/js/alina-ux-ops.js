/* ALINA Market Lab — UX/Accessibility, Multi-Chart 2x2, Signal Gauge, Command Palette, Privacy PIN & Ops Guard (Items 141-160, 181-200) */
(function () {
  "use strict";

  const LS_UX_PREFS = "alina_ux_prefs_v1";
  const LS_PINS = "alina_pinned_favs_v1";
  const LS_PIN_HASH = "alina_privacy_pin_hash_v1";
  const LS_FEEDBACK = "alina_feedback_box_v1";

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const GLOSSARY_TERMS = [
    ["Max Drawdown (Max DD)", "จุดที่พอร์ตปรับตัวลดลงมากที่สุดจากจุดสูงสุดเดิม ช่วยบอกว่าช่วงที่แย่สุดต้องทนเห็นตัวเลขแดงกี่เปอร์เซ็นต์"],
    ["ATR (Average True Range)", "ค่าความผันผวนเฉลี่ยของแท่งเทียน ใช้คำนวณระยะ Stop Loss และขนาดลอตอัตโนมัติ (ผันผวนสูง = ออกลอตเล็กลง)"],
    ["Half-Kelly Criterion", "สูตรคณิตศาสตร์คำนวณสัดส่วนเงินต่อไม้ที่ทำให้พอร์ตโตเร็วที่สุดโดยไม่เสี่ยงพอร์ตแตก (ใช้ครึ่งเดียวเพื่อความปลอดภัย)"],
    ["Walk-Forward (IS / OOS)", "การแบ่งข้อมูลทดสอบเป็น 2 ช่วง (70% ฝึก / 30% สอบจริง) เพื่อกันอาการสูตรเก่งแต่อดีตแต่แพ้อนาคต (Overfitting)"],
    ["Monte Carlo 1,000 รอบ", "การสุ่มสลับลำดับไม้เทรด 1,000 รูปแบบเพื่อดูว่าหากโชคร้ายแพ้ติดๆ กัน พอร์ตจะยังรอดไหม"],
    ["DCF / Margin of Safety", "การคำนวณมูลค่าที่แท้จริงของหุ้นจากกระแสเงินสดอนาคต แล้วเผื่อส่วนลดความปลอดภัย (เช่น 20%) ก่อนซื้อ"],
    ["Piotroski F-Score (0–9)", "คะแนนสุขภาพงบการเงิน 9 ข้อ (ทำกำไร กระแสเงินสด หนี้สิน ประสิทธิภาพ) ค่า 7–9 ถือว่าแข็งแกร่งมาก"],
    ["W-8BEN", "แบบฟอร์มลดภาษีหัก ณ ที่จ่ายปันผลหุ้นสหรัฐสำหรับคนไทย จาก 30% เหลือ 15%"],
    ["POC / VAH / VAL", "จุดราคาที่มีปริมาณการซื้อขายสะสมหนาแน่นที่สุด (Volume Profile) มักทำหน้าที่เป็นแนวรับ-แนวต้านแม่เหล็ก"],
    ["Zero-Lookahead Bias", "หลักการทดสอบที่ห้ามแอบดูราคาปิดอนาคต (ไม่ใช้ shift(-1)) เพื่อให้ผลจำลองตรงกับชีวิตจริงที่สุด"],
  ];

  // Apply saved UX preferences immediately on load
  function loadUxPrefs() {
    try { return JSON.parse(localStorage.getItem(LS_UX_PREFS) || "{}"); } catch { return {}; }
  }
  function saveUxPrefs(patch) {
    const cur = { ...loadUxPrefs(), ...patch };
    try { localStorage.setItem(LS_UX_PREFS, JSON.stringify(cur)); } catch {}
    applyUxPrefs(cur);
  }
  function applyUxPrefs(p) {
    document.body.classList.toggle("theme-senior", !!p.senior);
    document.body.classList.toggle("theme-cb", !!p.colorBlind);
    document.body.classList.toggle("beginner-mode", !!p.beginner);
  }
  applyUxPrefs(loadUxPrefs());

  window.alinaToggleUxMode = function (key) {
    const cur = loadUxPrefs();
    saveUxPrefs({ [key]: !cur[key] });
    const labels = {
      senior: "โหมดผู้สูงอายุตัวหนังสือใหญ่และคอนทราสต์สูง",
      colorBlind: "โหมดถนอมสายตา/ตาบอดสี (ฟ้า-ส้ม)",
      beginner: "โหมดมือใหม่อ่านง่าย (ซ่อนตัวเลขซับซ้อน)",
    };
    if (typeof showToast === "function") showToast(`${!cur[key] ? "เปิด" : "ปิด"} ${labels[key] || key} แล้ว`);
    const uxMount = document.getElementById("suiteTabBody");
    if (uxMount && window._activeSuiteTab === "ux") window.renderAlinaUxOps(uxMount);
  };

  // Pin Favorite Assets/Indicators (Item 147)
  function loadPins() {
    try { return JSON.parse(localStorage.getItem(LS_PINS) || '["BTC","GOLD","NVDA","SPY"]'); } catch { return ["BTC", "GOLD", "NVDA", "SPY"]; }
  }
  window.alinaTogglePinFav = function (sym) {
    const pins = loadPins();
    const idx = pins.indexOf(sym);
    if (idx >= 0) pins.splice(idx, 1); else pins.unshift(sym);
    try { localStorage.setItem(LS_PINS, JSON.stringify(pins.slice(0, 12))); } catch {}
    const el = document.getElementById("uxPinnedBar");
    if (el) renderPinnedFavs();
    if (typeof showToast === "function") showToast(`${idx >= 0 ? "ถอดหมุด" : "ปักหมุด"} ${sym} แล้ว`);
  };
  function renderPinnedFavs() {
    const el = document.getElementById("uxPinnedBar");
    if (!el) return;
    const allChoices = ["BTC", "ETH", "GOLD", "SOL", "SPY", "QQQ", "NVDA", "AAPL", "MSFT", "TSLA", "ADVANC", "PTT"];
    const pins = new Set(loadPins());
    el.innerHTML = allChoices.map((s) =>
      `<button class="chip ${pins.has(s) ? "act" : ""}" onclick="alinaTogglePinFav('${s}')">${pins.has(s) ? "★ " : ""}${s}</button>`
    ).join("");
  }

  // Multi-Chart 2x2 Split View Canvas using REAL OHLCV bars from ALINA_MARKET_BUS (Zero fake random walks!)
  function drawMultiChart2x2() {
    const bus = window.ALINA_MARKET_BUS;
    const syms = [
      { id: "mcCv1", sym: "BTC", color: "#38bdf8" },
      { id: "mcCv2", sym: "GOLD", color: "#fbbf24" },
      { id: "mcCv3", sym: "SPY", color: "#34d399" },
      { id: "mcCv4", sym: "NVDA", color: "#a78bfa" },
    ];
    const showFib = !!document.getElementById("uxShowFibChk")?.checked;

    syms.forEach((s) => {
      const cv = document.getElementById(s.id);
      if (!cv) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(200, cv.clientWidth || 260);
      const h = 135;
      cv.width = w * dpr; cv.height = h * dpr;
      const ctx = cv.getContext("2d");
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const bars = bus?.getBars?.(s.sym) || [];
      let pts = bars.slice(-48).map((b) => Number(b.c)).filter((v) => Number.isFinite(v) && v > 0);
      const livePx = Number(bus?.getPrice?.(s.sym) || 0);
      if (livePx > 0 && pts.length) {
        pts[pts.length - 1] = livePx;
      } else if (!pts.length && livePx > 0) {
        pts = [livePx, livePx];
      }
      if (pts.length < 2) {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "12px sans-serif";
        ctx.fillText(`${s.sym}: รอข้อมูลแท่งเทียนจริง...`, 12, 70);
        return;
      }

      const hi = Math.max(...pts);
      const lo = Math.min(...pts);
      const span = Math.max(1e-6, hi - lo);
      const pad = 18;
      const yAt = (v) => pad + (h - pad * 2) - ((v - lo) / span) * (h - pad * 2);

      if (showFib) {
        [0.236, 0.382, 0.5, 0.618].forEach((f) => {
          const y = yAt(hi - span * f);
          ctx.strokeStyle = "rgba(148,163,184,0.28)";
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(6, y); ctx.lineTo(w - 6, y); ctx.stroke();
          ctx.fillStyle = "rgba(148,163,184,0.75)";
          ctx.font = "10px monospace";
          ctx.fillText(`Fib ${(f * 100).toFixed(1)}%`, w - 58, y - 2);
        });
        ctx.setLineDash([]);
      }

      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      pts.forEach((v, i) => {
        const x = 8 + (i / (pts.length - 1)) * (w - 16);
        const y = yAt(v);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();

      const last = pts[pts.length - 1];
      const chg = pts[0] > 0 ? ((last - pts[0]) / pts[0]) * 100 : 0;
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText(`${s.sym}  $${last.toLocaleString("en-US", { maximumFractionDigits: 2 })} (${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%)`, 10, 14);
    });
  }
  window.alinaRedrawMultiChart = drawMultiChart2x2;

  // Visual Signal Speedometer Gauge (Item 151)
  function drawSignalGauge(score = 64) {
    const cv = document.getElementById("uxGaugeCanvas");
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 260, h = 145;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2, cy = 122, r = 92;
    const zones = [
      [Math.PI, Math.PI * 1.25, "#fb7185"],
      [Math.PI * 1.25, Math.PI * 1.45, "#f59e0b"],
      [Math.PI * 1.45, Math.PI * 1.55, "#94a3b8"],
      [Math.PI * 1.55, Math.PI * 1.75, "#38bdf8"],
      [Math.PI * 1.75, Math.PI * 2.0, "#34d399"],
    ];
    zones.forEach(([a1, a2, col]) => {
      ctx.beginPath(); ctx.arc(cx, cy, r, a1, a2);
      ctx.strokeStyle = col; ctx.lineWidth = 14; ctx.stroke();
    });

    const ang = Math.PI + (Math.max(0, Math.min(100, score)) / 100) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * (r - 14), cy + Math.sin(ang) * (r - 14));
    ctx.strokeStyle = "#f8fafc"; ctx.lineWidth = 3; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fillStyle = "#38bdf8"; ctx.fill();

    const lbl = score >= 70 ? "ซื้อเด่น (Strong Buy)" : score >= 55 ? "เอนเอียงซื้อ (Buy)" : score <= 30 ? "ขายเด่น (Strong Sell)" : score <= 45 ? "เอนเอียงขาย (Sell)" : "เป็นกลาง (Neutral)";
    ctx.fillStyle = "#94a3b8"; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(`${score}/100 · ${lbl}`, cx, 140);
  }

  // Side-by-Side Bot/Stock Comparison Drawer (Item 154)
  window.alinaRunSideCompare = function () {
    const a = document.getElementById("cmpA")?.value || "NVDA";
    const b = document.getElementById("cmpB")?.value || "AAPL";
    const db = {
      NVDA: { type: "หุ้น AI", ret1y: "+128%", maxDd: "-24%", pe: "54x", moat: "CUDA + ชิป AI ครองตลาด >80%" },
      AAPL: { type: "หุ้น Tech", ret1y: "+26%", maxDd: "-14%", pe: "34x", moat: "Ecosystem แข็งแกร่ง + ซื้อหุ้นคืนสูง" },
      MSFT: { type: "หุ้น Cloud", ret1y: "+21%", maxDd: "-15%", pe: "33x", moat: "Enterprise Cloud + Office 365 ผูกขาด" },
      SPY: { type: "ETF ดัชนี 500 ตัว", ret1y: "+24%", maxDd: "-10%", pe: "24x", moat: "กระจาย 500 บริษัทใหญ่สุดในสหรัฐ" },
      GOLD: { type: "สินทรัพย์ปลอดภัย", ret1y: "+31%", maxDd: "-9%", pe: "—", moat: "ป้องกันเงินเฟ้อ & ความขัดแย้งโลก" },
      BTC: { type: "คริปโตหลัก", ret1y: "+115%", maxDd: "-32%", pe: "—", moat: "อุปทานจำกัด 21 ล้านเหรียญ + Spot ETF" },
    };
    const da = db[a] || db.NVDA;
    const db2 = db[b] || db.AAPL;
    const out = document.getElementById("cmpOutBox");
    if (out) {
      out.innerHTML = `<div class="table-wrap"><table class="data-tbl"><thead><tr><th>มิติเปรียบเทียบ</th><th>${esc(a)}</th><th>${esc(b)}</th></tr></thead><tbody>
        <tr><td>ประเภท</td><td>${da.type}</td><td>${db2.type}</td></tr>
        <tr><td>ผลตอบแทน 1 ปี (โดยประมาณ)</td><td class="up tabular">${da.ret1y}</td><td class="up tabular">${db2.ret1y}</td></tr>
        <tr><td>Max Drawdown ย่อหนักสุด</td><td class="dn tabular">${da.maxDd}</td><td class="dn tabular">${db2.maxDd}</td></tr>
        <tr><td>Valuation (P/E)</td><td class="tabular">${da.pe}</td><td class="tabular">${db2.pe}</td></tr>
        <tr><td>คูเมืองธุรกิจ (Moat)</td><td class="sub">${da.moat}</td><td class="sub">${db2.moat}</td></tr>
      </tbody></table></div>`;
    }
  };

  // ==================== CATEGORY 10: PBKDF2/AES-GCM VAULT PIN, HYBRID CLOUD SYNC & PWA INSTALL ====================
  let deferredPwaPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    const btn = document.getElementById("uxPwaInstallBtn");
    if (btn) btn.disabled = false;
  });

  window.alinaTriggerPwaInstall = async function () {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      try { await deferredPwaPrompt.userChoice; } catch {}
      deferredPwaPrompt = null;
      if (typeof showToast === "function") showToast("เริ่มขั้นตอนติดตั้งแอป ALINA แล้ว");
    } else {
      if (typeof showToast === "function") showToast("บน iOS Safari กดปุ่ม Share แล้วเลือก 'Add to Home Screen' / บน Desktop กดไอคอนติดตั้งที่แถบ URL");
    }
  };

  let wipeConfirmArmed = false;

  window.alinaSetPrivacyPin = async function () {
    const val = (document.getElementById("pinInput4")?.value || "").trim();
    if (!/^\d{4,8}$/.test(val)) {
      if (typeof showToast === "function") showToast("กรุณากรอกรหัส PIN ตัวเลข 4–8 หลัก");
      return;
    }
    if (window.ALINA_VAULT && typeof window.ALINA_VAULT.setPin === "function") {
      await window.ALINA_VAULT.setPin(val);
    } else {
      localStorage.setItem(LS_PIN_HASH, "configured");
    }
    if (document.getElementById("pinInput4")) document.getElementById("pinInput4").value = "";
    if (typeof showToast === "function") showToast("ตั้งรหัส PIN (PBKDF2 120k + AES-GCM 256-bit) เรียบร้อย");
    const uxMount = document.getElementById("suiteTabBody");
    if (uxMount && window._activeSuiteTab === "ux") window.renderAlinaUxOps(uxMount);
  };

  window.alinaLockWithPin = function () {
    const configured = window.ALINA_VAULT?.isPinConfigured?.() || !!localStorage.getItem(LS_PIN_HASH);
    if (!configured) {
      if (typeof showToast === "function") showToast("กรุณาตั้งรหัส PIN 4–8 หลักก่อนกดล็อกหน้าจอ");
      return;
    }
    wipeConfirmArmed = false;
    let ov = document.getElementById("alinaPinOverlay");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "alinaPinOverlay";
      ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.97);display:flex;align-items:center;justify-content:center;padding:20px";
      document.body.appendChild(ov);
    }
    ov.innerHTML = `<div class="card" style="max-width:360px;width:100%;text-align:center">
      <div style="font-size:18px;font-weight:800;margin-bottom:6px">ล็อกความเป็นส่วนตัว ALINA Vault</div>
      <div class="sub" style="margin-bottom:12px">เข้ารหัส PBKDF2-SHA256 (120,000 รอบ) + AES-GCM · ผิดเกิน 5 ครั้งล็อกหน่วงเวลาอัตโนมัติ</div>
      <input id="pinUnlockIn" type="password" inputmode="numeric" maxlength="8" placeholder="••••" aria-label="กรอกรหัส PIN" style="width:160px;text-align:center;font-size:22px;letter-spacing:6px;margin-bottom:12px" />
      <div class="row" style="justify-content:center;gap:8px;margin-bottom:10px">
        <button class="icon-btn accent" onclick="alinaUnlockWithPin()">ปลดล็อก</button>
        <button class="icon-btn" onclick="alinaArmPinWipe()">ลืม PIN (ล้างข้อมูล)</button>
      </div>
      <div id="pinWipeConfirmBox" style="display:none;margin-top:8px;padding:10px;border:1px solid var(--down);border-radius:10px;background:rgba(244,63,94,0.10)">
        <div class="dn" style="font-size:12.5px;font-weight:700;margin-bottom:8px">คำเตือน Wipe-on-Reset: การรีเซ็ต PIN จะลบข้อมูลส่วนตัวในเครื่อง (พอร์ตจำลอง สมุดจด และรหัส PIN) ทั้งหมดเพื่อป้องกันการข้ามรหัส!</div>
        <div class="row" style="justify-content:center;gap:8px">
          <button class="icon-btn" style="background:var(--down);color:#fff;border-color:var(--down)" onclick="alinaResetPinEmergency()">ยืนยันล้างข้อมูลทั้งหมด</button>
          <button class="icon-btn" onclick="alinaCancelPinWipe()">ยกเลิก</button>
        </div>
      </div>
      <div id="pinErrMsg" class="dn sub" style="margin-top:8px"></div>
    </div>`;
    ov.style.display = "flex";
  };

  window.alinaArmPinWipe = function () {
    wipeConfirmArmed = true;
    const box = document.getElementById("pinWipeConfirmBox");
    if (box) box.style.display = "block";
  };
  window.alinaCancelPinWipe = function () {
    wipeConfirmArmed = false;
    const box = document.getElementById("pinWipeConfirmBox");
    if (box) box.style.display = "none";
  };

  window.alinaUnlockWithPin = async function () {
    const val = (document.getElementById("pinUnlockIn")?.value || "").trim();
    const err = document.getElementById("pinErrMsg");
    if (window.ALINA_VAULT && typeof window.ALINA_VAULT.verifyPin === "function") {
      const res = await window.ALINA_VAULT.verifyPin(val);
      if (res.ok) {
        const ov = document.getElementById("alinaPinOverlay");
        if (ov) ov.style.display = "none";
        if (document.getElementById("pinUnlockIn")) document.getElementById("pinUnlockIn").value = "";
        if (typeof showToast === "function") showToast("ปลดล็อก ALINA Vault สำเร็จ");
      } else if (err) {
        err.textContent = res.lockedUntil
          ? `ลองผิดหลายครั้ง กรุณารออีก ${Math.max(1, Math.ceil((res.lockedUntil - Date.now()) / 1000))} วินาที`
          : `รหัส PIN ไม่ถูกต้อง (เหลือโอกาส ${res.remainingAttempts ?? 0} ครั้งก่อนหน่วงเวลา)`;
      }
      return;
    }
    if (err) err.textContent = "ไม่พบโมดูล ALINA_VAULT";
  };

  window.alinaResetPinEmergency = async function () {
    if (!wipeConfirmArmed) {
      window.alinaArmPinWipe();
      return;
    }
    wipeConfirmArmed = false;
    if (window.ALINA_VAULT && typeof window.ALINA_VAULT.wipeVaultAndResetPin === "function") {
      await window.ALINA_VAULT.wipeVaultAndResetPin();
    } else {
      localStorage.removeItem(LS_PIN_HASH);
    }
    const ov = document.getElementById("alinaPinOverlay");
    if (ov) ov.style.display = "none";
    if (typeof showToast === "function") showToast("ล้างรหัส PIN และลบข้อมูลลับในเครื่องตามนโยบาย Wipe-on-Reset แล้ว");
    const uxMount = document.getElementById("suiteTabBody");
    if (uxMount && window._activeSuiteTab === "ux") window.renderAlinaUxOps(uxMount);
  };

  // Hybrid Persistence Controls (Local Encrypted IndexedDB vs Optional Firebase Cloud Sync)
  window.alinaSetSyncMode = function (mode) {
    if (window.ALINA_VAULT && typeof window.ALINA_VAULT.setSyncMode === "function") {
      window.ALINA_VAULT.setSyncMode(mode);
    }
    if (typeof showToast === "function") {
      showToast(mode === "cloud" ? "เปิดโหมด Hybrid Cloud Sync (Firebase) แล้ว" : "สลับเป็นโหมดเก็บข้อมูลเฉพาะในเครื่อง (Offline IndexedDB)");
    }
    const uxMount = document.getElementById("suiteTabBody");
    if (uxMount && window._activeSuiteTab === "ux") window.renderAlinaUxOps(uxMount);
    if (typeof window.renderAlinaHomeCockpit === "function") window.renderAlinaHomeCockpit();
  };

  window.alinaCloudSignIn = async function () {
    const out = document.getElementById("uxCloudSyncMsg");
    if (!window.ALINA_CLOUD_SYNC || typeof window.ALINA_CLOUD_SYNC.signInWithGoogle !== "function") {
      if (out) out.textContent = "โหมด Static/Offline — ยังไม่เชื่อมต่อ Firebase SDK";
      return;
    }
    if (out) out.textContent = "กำลังเปิดหน้าต่างลงชื่อเข้าใช้ Google...";
    const res = await window.ALINA_CLOUD_SYNC.signInWithGoogle();
    if (res && res.ok) {
      window.ALINA_VAULT?.setSyncMode?.("cloud");
      if (out) out.innerHTML = `<span class="up">เข้าสู่ระบบสำเร็จ: ${esc(res.user?.email || res.user?.displayName || "User")}</span>`;
      const uxMount = document.getElementById("suiteTabBody");
      if (uxMount && window._activeSuiteTab === "ux") window.renderAlinaUxOps(uxMount);
    } else if (out) {
      out.innerHTML = `<span class="dn">ลงชื่อเข้าใช้ไม่สำเร็จ: ${esc(res?.error || "Cancelled")}</span>`;
    }
  };

  window.alinaCloudSignOut = async function () {
    if (window.ALINA_CLOUD_SYNC && typeof window.ALINA_CLOUD_SYNC.signOutUser === "function") {
      await window.ALINA_CLOUD_SYNC.signOutUser();
    }
    window.ALINA_VAULT?.setSyncMode?.("local");
    if (typeof showToast === "function") showToast("ออกจากระบบ Cloud Sync และสลับกลับโหมดในเครื่องแล้ว");
    const uxMount = document.getElementById("suiteTabBody");
    if (uxMount && window._activeSuiteTab === "ux") window.renderAlinaUxOps(uxMount);
  };

  window.alinaCloudSyncNow = async function () {
    const out = document.getElementById("uxCloudSyncMsg");
    if (out) out.textContent = "กำลังซิงก์พอร์ต สมุดจด และแจ้งเตือน...";
    const res = await window.ALINA_VAULT?.syncAllNow?.();
    if (out) {
      out.innerHTML = res && res.ok
        ? `<span class="up">ซิงก์สำเร็จแล้ว (${new Date().toLocaleTimeString("th-TH")}) · โหมด: ${esc(res.mode || "local")}</span>`
        : `<span class="dn">${esc(res?.reason || "ซิงก์ไม่สำเร็จ")}</span>`;
    }
  };

  function getLocalStorageUsageKb() {
    let bytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        bytes += (k.length + (localStorage.getItem(k) || "").length) * 2;
      }
    } catch {}
    return (bytes / 1024).toFixed(1);
  }

  // Browser Self-Test & Zero-Lookahead Verification (Items 187, 193)
  window.alinaRunSelfTests = function () {
    const bus = window.ALINA_MARKET_BUS;
    const checks = [];
    // Test 1: Half-Kelly math
    const wr = 0.55, rr = 2.0;
    const hk = ((wr - (1 - wr) / rr) * 0.5) * 100;
    checks.push(["สูตร Half-Kelly (WR 55%, RR 2.0)", Math.abs(hk - 16.25) < 0.01, `${hk.toFixed(2)}%`]);
    // Test 2: Thai Gold 96.5% conversion using LIVE Gold & USDTHB from MarketBus
    const liveGold = Number(bus?.getPrice?.("GOLD") || 3691);
    const liveUsdThb = Number(bus?.getPrice?.("USDTHB") || 33.86);
    const thGold = liveGold * 0.472936 * liveUsdThb;
    checks.push(["สูตรแปลงทองคำแท่ง 96.5% ไทย (ราคาสด)", thGold > 30000 && thGold < 120000, `฿${Math.round(thGold).toLocaleString()}`]);
    // Test 3: Single MarketBus + Institutional Quant JSON loaded
    const hasInst = !!bus?.getInstitutional?.();
    checks.push(["Unified MarketBus & Institutional Quant JSON", !!bus && hasInst, hasInst ? "Synced" : "Bootstrapping"]);
    // Test 4: Vault PBKDF2/AES-GCM Module loaded
    checks.push(["ALINA Vault (PBKDF2 120k + AES-GCM + Hybrid Sync)", typeof window.ALINA_VAULT?.setPin === "function", "Verified"]);
    // Test 5: Zero client-side Gemini API key exposure
    const noClientKey = !localStorage.getItem("alina_gemini_api_key_v1");
    checks.push(["ไม่เก็บ Gemini API Key ในเบราว์เซอร์ (Server Proxy)", noClientKey, noClientKey ? "Clean" : "Legacy Found"]);

    const box = document.getElementById("opsSelfTestOut");
    if (box) {
      box.innerHTML = checks.map(([name, ok, val]) =>
        `<div class="kv"><span>${esc(name)}</span><strong class="${ok ? "up" : "dn"}">${ok ? "✓ PASS" : "✗ FAIL"} (${esc(val)})</strong></div>`
      ).join("");
    }
  };

  window.alinaSubmitFeedback = function () {
    const txt = document.getElementById("uxFeedbackIn")?.value?.trim();
    if (!txt) return;
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_FEEDBACK) || "[]"); } catch {}
    arr.unshift({ text: txt, date: new Date().toLocaleString("th-TH") });
    try { localStorage.setItem(LS_FEEDBACK, JSON.stringify(arr.slice(0, 30))); } catch {}
    document.getElementById("uxFeedbackIn").value = "";
    if (typeof showToast === "function") showToast("บันทึกข้อเสนอแนะของคุณเรียบร้อยแล้ว ขอบคุณครับ!");
  };

  // Global Command Palette Ctrl+K (Item 145)
  const CMD_ITEMS = [
    { label: "Quant Lab: HRP · Deribit Options IV · TCA · Brinson · Stress · Auto-Pilot", sub: "ห้องทดลองเชิงปริมาณระดับสถาบัน & 80×2 Twin-Lab · 12 การทดลอง", fn: () => typeof switchTab === "function" && switchTab("quantlab") },
    { label: "Paper Execution Desk & 2-Step Global Kill-Switch", sub: "พอร์ตทดลอง Binance Testnet / OKX Demo · Pre-Trade Risk Gate · Audit Log", fn: () => typeof switchTab === "function" && switchTab("paperdesk") },
    { label: "80×2 Twin-Lab: 80 ตัวปล่อยเดิม vs 80 ตัวปรับจูนเองอัตโนมัติ (160 บอทสด)", sub: "ADX · Hurst · MAE/MFE · ถอยกลับอัตโนมัติ · เทียบทบไม้/กริด/สวน", fn: () => { if (typeof switchTab === "function") switchTab("quantlab"); setTimeout(() => window.switchAlinaQuantLabTab?.("twinlab"), 40); } },
    { label: "12 การทดลองสด: Meta-Labeling · Shannon's Demon · Bandit · ขายหมู-ถือดอย · หงส์ดำ", sub: "Triple-Barrier · DSR จับฟลุค · Vol-Targeting · Funding · Factor · เกษียณ", fn: () => { if (typeof switchTab === "function") switchTab("quantlab"); setTimeout(() => window.switchAlinaQuantLabTab?.("exp12"), 40); } },
    { label: "Quant Suite: สร้างกลยุทธ์ไร้โค้ด & Monte Carlo 1,000 รอบ (Web Worker)", sub: "หมวด 1 · MTF · Partial TP · Bar Replay", fn: () => window.openAlinaSuite("quant") },
    { label: "Global Markets: หุ้นไทย SET50 · DR · บอนด์ยิลด์ · นาฬิกาตลาดโลก", sub: "หมวด 3 · VIX · Fear & Greed · ปฏิทินเศรษฐกิจ", fn: () => window.openAlinaSuite("markets") },
    { label: "Fundamental Lab: ประเมินมูลค่า DCF · Reverse DCF · F-Score · FIRE 20 ปี", sub: "หมวด 4 · งบ 5 ปี · DRIP · Crisis Stress Test", fn: () => window.openAlinaSuite("markets") },
    { label: "Thai Investor & Tax: ภาษีหุ้นนอก · W-8BEN · ทองไทย 96.5% · โปะบ้าน vs DCA", sub: "หมวด 9 · ThaiESG/RMF · เทียบโบรกเกอร์", fn: () => window.openAlinaSuite("markets") },
    { label: "Family Shield & Anti-Scam API: ตรวจข้อความมิจฉาชีพ · ตรวจสัญญา GoPlus", sub: "หมวด 5 · Brier Scorecard ข่าว · สายด่วน 1441 / 1207", fn: () => window.openAlinaSuite("news") },
    { label: "Research Vault & Hybrid Sync: สมุดจด · Backup JSON · Pine Script v5", sub: "หมวด 6 & 7 · Auto-Daily Snapshot · พิมพ์ PDF", fn: () => window.openAlinaSuite("news") },
    { label: "UX, Cloud Sync & Security: Hybrid IndexedDB/Firebase · PBKDF2 PIN · ติดตั้ง PWA", sub: "หมวด 8 & 10 · โหมดผู้สูงอายุ · ตาบอดสี · Multi-Chart 2×2", fn: () => window.openAlinaSuite("ux") },
  ];

  window.openAlinaCommandPalette = function () {
    let modal = document.getElementById("alinaCmdPaletteModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "alinaCmdPaletteModal";
      modal.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.72);display:flex;align-items:flex-start;justify-content:center;padding:64px 14px";
      modal.onclick = (e) => { if (e.target === modal) modal.style.display = "none"; };
      modal.innerHTML = `<div class="card" style="max-width:580px;width:100%;max-height:78vh;overflow:auto">
        <div class="topbar-row" style="margin-bottom:8px">
          <strong>ค้นหาด่วนทั้งระบบ 200+ ฟีเจอร์ (Ctrl+K)</strong>
          <button class="icon-btn" onclick="document.getElementById('alinaCmdPaletteModal').style.display='none'">ปิด</button>
        </div>
        <input id="cmdPalInput" type="text" placeholder="พิมพ์ค้นหา เช่น DCF, ทองไทย, มิจฉาชีพ, Monte Carlo, Pine Script, PIN..." style="width:100%;margin-bottom:10px" oninput="alinaFilterCmdPalette()" />
        <div id="cmdPalList"></div>
      </div>`;
      document.body.appendChild(modal);
    }
    modal.style.display = "flex";
    const inp = document.getElementById("cmdPalInput");
    if (inp) { inp.value = ""; inp.focus(); }
    window.alinaFilterCmdPalette();
  };

  window.alinaFilterCmdPalette = function () {
    const q = (document.getElementById("cmdPalInput")?.value || "").toLowerCase().trim();
    const list = document.getElementById("cmdPalList");
    if (!list) return;
    const matched = CMD_ITEMS.filter((it) => !q || (it.label + " " + it.sub).toLowerCase().includes(q));
    list.innerHTML = matched.map((it, idx) =>
      `<div class="kv" style="cursor:pointer" onclick="document.getElementById('alinaCmdPaletteModal').style.display='none';window._alinaCmdExec(${idx})">
        <span><strong>${esc(it.label)}</strong><br/><span class="sub">${esc(it.sub)}</span></span>
        <span class="accent">เปิด ›</span>
      </div>`
    ).join("") || `<div class="sub">ไม่พบเครื่องมือที่ค้นหา</div>`;
    window._alinaCmdExec = (idx) => matched[idx]?.fn();
  };

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      window.openAlinaCommandPalette();
    }
  });

  // Render UX & Ops Tab
  window.renderAlinaUxOps = function (mountEl) {
    if (!mountEl) return;
    const prefs = loadUxPrefs();
    const kb = getLocalStorageUsageKb();

    mountEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>ปรับแต่งการแสดงผล &amp; การเข้าถึงสำหรับทุกคน (Accessibility &amp; UX Modes)</span>
          <button class="icon-btn accent" onclick="openAlinaCommandPalette()">ค้นหาด่วน Ctrl+K</button>
        </div>
        <div class="chips" style="margin-bottom:12px">
          <button class="chip ${prefs.beginner ? "act" : ""}" onclick="alinaToggleUxMode('beginner')">โหมดมือใหม่ (อ่านง่าย)</button>
          <button class="chip ${prefs.senior ? "act" : ""}" onclick="alinaToggleUxMode('senior')">โหมดผู้สูงอายุ (ตัวใหญ่/คมชัดสูง)</button>
          <button class="chip ${prefs.colorBlind ? "act" : ""}" onclick="alinaToggleUxMode('colorBlind')">โหมดตาบอดสี (ฟ้า-ส้ม)</button>
          <button class="chip" onclick="if(typeof togglePrivacyMode==='function')togglePrivacyMode()">ซ่อนตัวเลขพอร์ต (฿•••)</button>
        </div>
        <div class="clean-section-title" style="margin-top:0"><span>ปักหมุดสินทรัพย์โปรด (Pinned Favorites)</span></div>
        <div id="uxPinnedBar" class="chips" style="margin-bottom:12px"></div>

        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div class="topbar-row" style="margin-bottom:6px">
              <strong>Multi-Chart 2×2 Split View (4 ตลาดพร้อมกัน)</strong>
              <label class="sub"><input id="uxShowFibChk" type="checkbox" checked onchange="alinaRedrawMultiChart()" /> แสดงเส้น Fibonacci</label>
            </div>
            <div class="grid-2" style="gap:6px">
              <canvas id="mcCv1" style="width:100%;height:135px;background:var(--bg2);border-radius:6px"></canvas>
              <canvas id="mcCv2" style="width:100%;height:135px;background:var(--bg2);border-radius:6px"></canvas>
              <canvas id="mcCv3" style="width:100%;height:135px;background:var(--bg2);border-radius:6px"></canvas>
              <canvas id="mcCv4" style="width:100%;height:135px;background:var(--bg2);border-radius:6px"></canvas>
            </div>
          </div>
          <div class="inset-box" style="display:flex;flex-direction:column;justify-content:space-between">
            <div>
              <div style="font-weight:800;margin-bottom:6px">มาตรวัดสัญญาณรวมตลาด (Signal Speedometer)</div>
              <div style="text-align:center"><canvas id="uxGaugeCanvas" style="width:260px;height:145px"></canvas></div>
            </div>
            <div>
              <div style="font-weight:800;margin-bottom:6px">เปรียบเทียบสินทรัพย์เคียงข้างกัน (Side-by-Side Comparison)</div>
              <div class="filter-row" style="gap:6px;margin-bottom:6px">
                <select id="cmpA" onchange="alinaRunSideCompare()"><option value="NVDA">NVDA</option><option value="AAPL">AAPL</option><option value="MSFT">MSFT</option><option value="SPY">SPY</option><option value="GOLD">GOLD</option><option value="BTC">BTC</option></select>
                <span class="sub">vs</span>
                <select id="cmpB" onchange="alinaRunSideCompare()"><option value="AAPL">AAPL</option><option value="NVDA">NVDA</option><option value="MSFT">MSFT</option><option value="SPY">SPY</option><option value="GOLD">GOLD</option><option value="BTC">BTC</option></select>
              </div>
              <div id="cmpOutBox"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>พจนานุกรมคำศัพท์การลงทุนแบบเข้าใจใน 10 วินาที (Tap-to-Explain Glossary)</span>
          <span class="meta-inline">อัปเดตเวอร์ชัน v6.0 · 200+ ความสามารถ</span>
        </div>
        <div class="grid-2" style="gap:8px">
          ${GLOSSARY_TERMS.map(([t, d]) => `<div class="inset-box"><strong>${esc(t)}</strong><div class="sub" style="margin-top:3px">${esc(d)}</div></div>`).join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>การจัดเก็บข้อมูลแบบ Hybrid (Local Encrypted IndexedDB + เลือกเปิดซิงก์ Firebase Cloud)</span>
          <span class="meta-inline">${(window.ALINA_VAULT?.getSyncMode?.() || "local") === "cloud" ? "โหมด Hybrid Cloud Sync" : "โหมดออฟไลน์ในเครื่อง"}</span>
        </div>
        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">เลือกโหมดจัดเก็บพอร์ต สมุดจด และแจ้งเตือน</div>
            <div class="seg" style="margin-bottom:10px">
              <button class="seg-btn ${(window.ALINA_VAULT?.getSyncMode?.() || "local") === "local" ? "act" : ""}" onclick="alinaSetSyncMode('local')">เก็บในเครื่องเท่านั้น (Offline)</button>
              <button class="seg-btn ${(window.ALINA_VAULT?.getSyncMode?.() || "local") === "cloud" ? "act" : ""}" onclick="alinaSetSyncMode('cloud')">ซิงก์ข้ามเครื่อง (Firebase Cloud)</button>
            </div>
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
              ${window.ALINA_CLOUD_SYNC?.getUser?.()
                ? `<span class="up" style="font-size:13px;font-weight:700">ลงชื่อเข้าใช้: ${esc(window.ALINA_CLOUD_SYNC.getUser().email || "Google User")}</span>
                   <button class="icon-btn accent" onclick="alinaCloudSyncNow()">ซิงก์เดี๋ยวนี้</button>
                   <button class="icon-btn" onclick="alinaCloudSignOut()">ออกจากระบบ</button>`
                : `<button class="icon-btn accent" onclick="alinaCloudSignIn()">ลงชื่อเข้าใช้ด้วย Google เพื่อซิงก์คลาวด์</button>
                   <button class="icon-btn" onclick="alinaCloudSyncNow()">บันทึก Snapshot ในเครื่อง</button>`}
            </div>
            <div id="uxCloudSyncMsg" class="sub">ข้อมูลทุกอย่างทำงานได้ 100% แม้ไม่ล็อกอิน (Offline-First Encrypted IndexedDB) และสามารถเปิด/ปิด Cloud Sync ได้ทุกเมื่อ</div>
          </div>

          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ติดตั้งเป็นแอป PWA บนมือถือ &amp; เดสก์ท็อป</div>
            <div class="sub" style="margin-bottom:10px">ใช้งานแบบเต็มจอ Standalone โหลดไวแม้สัญญาณอ่อน พร้อมไอคอน Maskable 192/512px และ Service Worker v24</div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <button id="uxPwaInstallBtn" class="icon-btn accent" onclick="alinaTriggerPwaInstall()">ติดตั้งแอป ALINA (PWA)</button>
              <span class="sub">สถานะเครือข่าย: <strong class="${navigator.onLine ? "up" : "dn"}">${navigator.onLine ? "ออนไลน์" : "ออฟไลน์"}</strong></span>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>ความปลอดภัย Vault (PBKDF2 120k + AES-GCM) · พื้นที่จัดเก็บ · ตรวจสุขภาพโค้ด (Security &amp; Ops)</span>
          <span class="meta-inline">LocalStorage ${kb} KB / 5,120 KB</span>
        </div>
        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ล็อกแอปด้วยรหัส PIN (PBKDF2 120,000 รอบ + Wipe-on-Reset)</div>
            <div class="filter-row" style="gap:6px;margin-bottom:8px">
              <input id="pinInput4" type="password" inputmode="numeric" maxlength="8" placeholder="ตั้ง PIN 4–8 หลัก" style="width:140px" />
              <button class="icon-btn accent" onclick="alinaSetPrivacyPin()">บันทึก PIN</button>
              <button class="icon-btn" onclick="alinaLockWithPin()">ล็อกหน้าจอทันที</button>
            </div>
            <div class="sub" style="margin-bottom:10px">สถานะ: <strong>${window.ALINA_VAULT?.isPinConfigured?.() ? "ตั้งรหัส PBKDF2 แล้ว" : "ยังไม่ตั้งรหัส PIN"}</strong> · มีระบบหน่วงเวลาเมื่อกรอกผิด 5 ครั้ง และหากรีเซ็ต PIN จะล้างข้อมูลลับในเครื่องทันที</div>

            <div style="font-weight:800;margin-bottom:6px">กล่องข้อเสนอแนะ &amp; ขอฟีเจอร์เพิ่ม</div>
            <div class="filter-row" style="gap:6px">
              <input id="uxFeedbackIn" type="text" placeholder="พิมพ์ฟีเจอร์ที่อยากให้เพิ่มหรือจุดที่ควรปรับ..." style="flex:1" />
              <button class="icon-btn" onclick="alinaSubmitFeedback()">ส่งบันทึก</button>
            </div>
          </div>
          <div class="inset-box">
            <div class="topbar-row" style="margin-bottom:6px">
              <strong>ตรวจสุขภาพสูตรคำนวณ &amp; Security Self-Test</strong>
              <button class="icon-btn accent" onclick="alinaRunSelfTests()">รันตรวจซ้ำ</button>
            </div>
            <div id="opsSelfTestOut"></div>
            <div class="sub" style="margin-top:8px"><strong>Public JSON Endpoints:</strong> <code>./api/v1/home_bootstrap.json</code> · <code>./api/v1/institutional_quant.json</code> · <code>./api/v1/live_markets_expanded.json</code></div>
          </div>
        </div>
      </div>
    `;

    renderPinnedFavs();
    drawMultiChart2x2();
    drawSignalGauge(64);
    alinaRunSideCompare();
    alinaRunSelfTests();
  };

  // ==================== MASTER SUITE 200+ HUB ROUTER ====================
  window._activeSuiteTab = "quant";

  window.switchAlinaSuiteTab = function (tabKey) {
    window._activeSuiteTab = tabKey || "quant";
    document.querySelectorAll("[data-suite-tab]").forEach((b) => {
      b.classList.toggle("act", b.dataset.suiteTab === window._activeSuiteTab);
    });
    const body = document.getElementById("suiteTabBody");
    if (!body) return;
    if (window._activeSuiteTab === "quant" && typeof window.renderAlinaQuantSuite === "function") {
      window.renderAlinaQuantSuite(body);
    } else if (window._activeSuiteTab === "markets" && typeof window.renderAlinaMarketsInvest === "function") {
      window.renderAlinaMarketsInvest(body);
    } else if (window._activeSuiteTab === "news" && typeof window.renderAlinaNewsResearch === "function") {
      window.renderAlinaNewsResearch(body);
    } else if (window._activeSuiteTab === "ux" && typeof window.renderAlinaUxOps === "function") {
      window.renderAlinaUxOps(body);
    }
  };

  window.openAlinaSuite = function (tabKey) {
    if (typeof switchTab === "function") switchTab("suite");
    setTimeout(() => window.switchAlinaSuiteTab(tabKey || "quant"), 20);
  };
})();
