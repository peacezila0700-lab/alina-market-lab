/* ALINA Market Lab — Family Anti-Scam Shield, 4-Tier News, Trading Journal, Analytics Vault & Connectors (Items 81-140) */
(function () {
  "use strict";

  const LS_JOURNAL = "alina_trade_journal_v1";
  const LS_PINNED_NEWS = "alina_pinned_news_v1";
  const LS_AUTO_SNAP = "alina_auto_daily_snap_v1";
  const LS_SMART_ALERTS = "alina_smart_alerts_v1";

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

  // ==================== CATEGORY 5: SCAM ANALYZER, FAMILY SHARE CARD, QUIZ & NEWS (Items 81-100) ====================
  const SCAM_RULES = [
    { re: /การันตี|รับประกันกำไร|ได้ชัวร์|ไม่มีวันขาดทุน|guaranteed|100%\s*profit/i, pts: 35, reason: "อ้าง 'การันตีกำไร/ไม่มีขาดทุน' (การลงทุนถูกกฎหมายทุกชนิดห้ามการันตีผลตอบแทน)" },
    { re: /กำไรวันละ|เดือนละ\s*(1[5-9]|[2-9]\d|\d{3})%|รวยเร็ว|เทรดตามอาจารย์|โค้ชพารวย/i, pts: 30, reason: "เสนอผลตอบแทนสูงผิดธรรมชาติ หรือชวนเทรดตามกลุ่มลับ/อาจารย์พารวย" },
    { re: /โอนเข้าบัญชีบุคคล|บัญชีม้า|นายหน้า|line\s*@|แอดไลน์|ทักแชทรับสูตร/i, pts: 25, reason: "ให้โอนเงินเข้าบัญชีบุคคลธรรมดาหรือดึงเข้าห้อง LINE ปิดเพื่อเร่งรัด" },
    { re: /ถอนเงินไม่ได้|ต้องโอนค่าภาษี|ปลดล็อกพอร์ต|ค่าธรรมเนียมถอน|โอนเพิ่มเพื่อถอน/i, pts: 40, reason: "สัญญาณมิจฉาชีพขั้นรุนแรง! อ้างให้โอนเงินเพิ่มเพื่อปลดล็อกหรือจ่ายภาษีปลอม" },
    { re: /apk|ดาวน์โหลดลิงก์นอก|bit\.ly|tinyurl|t\.me\/|กลุ่มลับ\s*vip/i, pts: 20, reason: "ใช้ลิงก์ย่อหรือให้ติดตั้งแอปนอก Store (App Store / Play Store)" },
  ];

  window.alinaAnalyzeScamText = async function () {
    const txt = document.getElementById("scamInputTxt")?.value || "";
    const chainId = document.getElementById("scamChainSel")?.value || "1";
    const out = document.getElementById("scamResultBox");
    if (!out) return;
    if (!txt.trim()) {
      out.innerHTML = `<span class="sub">วางข้อความชวนลงทุน ลิงก์ โดเมน หรือสัญญาเหรียญ EVM (0x...) ด้านบน แล้วกดตรวจสอบ</span>`;
      return;
    }

    // Immediate local baseline check while calling live server verification (Levenshtein lookalike + GoPlusLabs EVM)
    let score = 0;
    const hits = [];
    SCAM_RULES.forEach((r) => {
      if (r.re.test(txt)) { score += r.pts; hits.push(r.reason); }
    });
    score = Math.min(100, score);

    out.innerHTML = `<div class="sub">กำลังตรวจสอบลิงก์ปลอม (Levenshtein Lookalike) และเช็กสัญญาเหรียญสดผ่าน GoPlusLabs Security API...</div>`;

    let evmHtml = "";
    try {
      const resp = await fetch("/api/verify/scam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: txt }),
      });
      if (resp.ok) {
        const srv = await resp.json();
        score = Math.max(score, Number(srv.riskScore || 0));
        if (Array.isArray(srv.reasons)) {
          srv.reasons.forEach((r) => { if (!hits.includes(r)) hits.push(r); });
        }
        const evmMatch = txt.match(/0x[a-fA-F0-9]{40}/);
        if (evmMatch) {
          const tokResp = await fetch(`/api/verify/token?address=${encodeURIComponent(evmMatch[0])}&chainId=${encodeURIComponent(chainId)}`);
          if (tokResp.ok) {
            const tok = await tokResp.json();
            if (tok.found) {
              const hp = tok.isHoneypot ? `<span class="dn">HONEYPOT ตรวจพบ!</span>` : `<span class="up">ไม่พบ Honeypot</span>`;
              const taxStr = `Buy Tax ${Number(tok.buyTaxPct || 0).toFixed(1)}% · Sell Tax ${Number(tok.sellTaxPct || 0).toFixed(1)}%`;
              if (tok.isHoneypot || Number(tok.sellTaxPct) > 15) {
                score = Math.min(100, score + 45);
                hits.push(`GoPlusLabs On-Chain Warning: ${tok.tokenSymbol || evmMatch[0]} (${taxStr})`);
              }
              evmHtml = `<div class="inset-box" style="margin-top:6px;font-size:12.5px">
                <strong>GoPlusLabs Live EVM Audit (${esc(tok.tokenName || tok.tokenSymbol || evmMatch[0])}):</strong> ${hp} · ${esc(taxStr)} · Open-Source: ${tok.isOpenSource ? "ใช่" : "ไม่"} · Mintable: ${tok.isMintable ? "ใช่ (ระวัง)" : "ไม่"}
              </div>`;
            } else {
              evmHtml = `<div class="sub" style="margin-top:4px">GoPlusLabs: ไม่พบข้อมูลสัญญา ${esc(evmMatch[0])} บน Chain ${esc(chainId)}</div>`;
            }
          }
        }
      }
    } catch {
      // Offline / static fallback gracefully keeps local hits
    }

    const level = score >= 50 ? { label: "ความเสี่ยงมิจฉาชีพสูงมาก (ห้ามโอนเด็ดขาด!)", cls: "dn" }
      : score >= 20 ? { label: "พบจุดน่าสงสัย ควรตรวจสอบใบอนุญาต ก.ล.ต. ก่อน", cls: "accent" }
      : { label: "ไม่พบคำหลอกลวงหรือโดเมนปลอมพื้นฐาน แต่ยังต้องตรวจใบอนุญาต ก.ล.ต. เสมอ", cls: "up" };

    out.innerHTML = `
      <div style="font-weight:800;font-size:15px" class="${level.cls}">${level.label} (คะแนนความเสี่ยง ${score}/100)</div>
      ${hits.length ? `<ul style="margin:6px 0 6px 18px;font-size:13px">${hits.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}
      ${evmHtml}
      <div class="sub" style="margin-top:6px">วิธีเช็กซ้ำ 100%: ตรวจชื่อบริษัท/แอปในแอป <strong>SEC Check First</strong> ของ ก.ล.ต. หรือโทรสายด่วน <strong>1207</strong> (ก.ล.ต.) / <strong>1441</strong> (ตำรวจไซเบอร์ AOC 24 ชม.)</div>`;
  };

  // Family Share Card Generator ("ส่งให้แม่อ่าน" — Item 87)
  window.alinaRenderFamilyCard = function () {
    const topic = document.getElementById("famCardTopic")?.value || "พันธบัตรออมทรัพย์รัฐบาล vs แอปชวนเทรด";
    const summary = document.getElementById("famCardBody")?.value || "1) เงินต้นปลอดภัยสูงสุดคือฝากธนาคาร/พันธบัตรรัฐบาล ดอกเบี้ย ~2.5-3.4% ต่อปี\n2) หากมีใครชวนลงทุนได้กำไรวันละ 1-5% หรือเดือนละ 20% คือมิจฉาชีพ 100%\n3) ห้ามโอนเงินเข้าบัญชีชื่อบุคคล หรือโหลดแอปจากลิงก์ใน LINE เด็ดขาด\n4) สงสัยโทรเช็ก 1441 (ตำรวจไซเบอร์) หรือ 1207 (ก.ล.ต.) ฟรี 24 ชม.";
    const cv = document.getElementById("famShareCanvas");
    if (!cv) return;
    const w = 680, h = 380;
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, 68);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("สรุปการเงินปลอดภัยสำหรับครอบครัว · ALINA Family Shield", 24, 28);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText(topic.slice(0, 44), 24, 56);

    ctx.fillStyle = "#1e293b";
    ctx.font = "18px sans-serif";
    const lines = summary.split("\n");
    let y = 108;
    lines.forEach((ln) => {
      const chunks = ln.match(/.{1,52}/g) || [ln];
      chunks.forEach((ch) => {
        if (y < h - 48) { ctx.fillText(ch, 24, y); y += 28; }
      });
      y += 6;
    });
    ctx.fillStyle = "#0284c7";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText("สายด่วนฉุกเฉิน: ตำรวจไซเบอร์ 1441 · ก.ล.ต. 1207 · ตรวจชื่อโบรกใน SEC Check First", 24, h - 18);
  };

  window.alinaDownloadFamilyCard = function () {
    const cv = document.getElementById("famShareCanvas");
    if (!cv) return;
    const a = document.createElement("a");
    a.href = cv.toDataURL("image/png");
    a.download = "alina-family-safety-card.png";
    a.click();
    if (typeof showToast === "function") showToast("ดาวน์โหลดการ์ดสรุปส่งให้ครอบครัวแล้ว");
  };

  // Interactive Anti-Scam Quiz (Item 89)
  const SCAM_QUIZ = [
    { q: "1. มีเพจยิงโฆษณาใช้รูปผู้บริหารตลาดหลักทรัพย์ชวนเข้ากลุ่ม LINE รับหุ้นฟรี", isScam: true, why: "มิจฉาชีพ 100% — ตลาดหลักทรัพย์และผู้บริหารไม่เคยเปิดกลุ่ม LINE แจกหุ้น" },
    { q: "2. ซื้อพันธบัตรออมทรัพย์กระทรวงการคลังผ่านแอปเป๋าตังหรือธนาคารพาณิชย์ ดอกเบี้ย ~3%/ปี", isScam: false, why: "ปลอดภัย — ออกโดยกระทรวงการคลังผ่านช่องทางธนาคารทางการ" },
    { q: "3. แอปเทรดทองคำให้กำไร 5% ต่อสัปดาห์ แต่พอจะถอนเงินระบบแจ้งให้โอนค่าภาษี 15% เข้ามาก่อน", isScam: true, why: "มิจฉาชีพ 100% — ไม่มีโบรกเกอร์ถูกกฎหมายใดให้โอนเงินเพิ่มเพื่อปลดล็อกถอนเงิน" },
    { q: "4. ลงทุนกองทุนรวมดัชนี S&P500 ผ่าน บลจ./ธนาคารไทย มีความผันผวนขาดทุนได้ในระยะสั้น", isScam: false, why: "ถูกกฎหมาย — กองทุนภายใต้กำกับ ก.ล.ต. จะบอกความเสี่ยงชัดเจน ไม่การันตีกำไร" },
    { q: "5. เพื่อนใน Facebook ชวนโอนเงินเข้าบัญชีชื่อส่วนตัวเพื่อช่วยบริหารพอร์ตคริปโตการันตีกำไร", isScam: true, why: "มิจฉาชีพ/แชร์ลูกโซ่ — ห้ามโอนเงินลงทุนเข้าบัญชีบุคคลธรรมดาเด็ดขาด" },
  ];
  let quizScore = 0;
  let quizAnswered = new Set();

  window.alinaAnswerQuiz = function (idx, userSaysScam) {
    const item = SCAM_QUIZ[idx];
    if (!item) return;
    const correct = item.isScam === userSaysScam;
    if (!quizAnswered.has(idx)) {
      quizAnswered.add(idx);
      if (correct) quizScore++;
    }
    const el = document.getElementById("quizFb" + idx);
    if (el) {
      el.innerHTML = `<span class="${correct ? "up" : "dn"}" style="font-weight:700">${correct ? "✓ ตอบถูก!" : "✗ ยังไม่ถูก"}</span> ${esc(item.why)}`;
    }
    const sc = document.getElementById("quizScoreBar");
    if (sc) sc.innerHTML = `คะแนนแบบทดสอบภูมิคุ้มกันมิจฉาชีพ: <strong class="accent">${quizScore} / ${SCAM_QUIZ.length}</strong> (ทำแล้ว ${quizAnswered.size}/${SCAM_QUIZ.length} ข้อ)`;
  };

  // Pin News for 1-3M Follow-up (Item 96)
  window.alinaPinNewsItem = function () {
    const title = document.getElementById("pinNewsIn")?.value?.trim();
    const tier = document.getElementById("pinNewsTier")?.value || "Tier 1";
    if (!title) return;
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_PINNED_NEWS) || "[]"); } catch {}
    arr.unshift({ id: Date.now(), title, tier, date: new Date().toLocaleDateString("th-TH"), status: "รอติดตามผล 1-3 เดือน" });
    try { localStorage.setItem(LS_PINNED_NEWS, JSON.stringify(arr.slice(0, 30))); } catch {}
    document.getElementById("pinNewsIn").value = "";
    renderPinnedNews();
  };

  function renderPinnedNews() {
    const box = document.getElementById("pinnedNewsList");
    if (!box) return;
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_PINNED_NEWS) || "[]"); } catch {}
    if (!arr.length) {
      box.innerHTML = `<div class="sub">ยังไม่มีข่าวที่ปักหมุดติดตามผล — ปักหมุดข่าวสำคัญหรือข่าวลือเพื่อกลับมาตรวจว่าจริงหรือไม่ในอีก 1–3 เดือน</div>`;
      return;
    }
    box.innerHTML = arr.map((x) =>
      `<div class="kv"><span><strong>[${esc(x.tier)}]</strong> ${esc(x.title)}</span><span class="sub">${esc(x.date)} · ${esc(x.status)}</span></div>`
    ).join("");
  }

  // ==================== CATEGORY 6: TRADING JOURNAL, ERROR COST, HEATMAP & VAULT (Items 101-120) ====================
  function loadJournal() {
    try { return JSON.parse(localStorage.getItem(LS_JOURNAL) || "[]"); } catch { return []; }
  }

  window.alinaAddJournalEntry = function () {
    const sym = document.getElementById("jSymIn")?.value || "BTC";
    const pnl = Number(document.getElementById("jPnlIn")?.value || 0);
    const tag = document.getElementById("jTagSel")?.value || "ตามแผน";
    const note = document.getElementById("jNoteIn")?.value?.trim() || "บันทึกเทรด";
    const arr = loadJournal();
    arr.unshift({ id: Date.now(), date: new Date().toISOString().slice(0, 10), sym, pnl, tag, note });
    try { localStorage.setItem(LS_JOURNAL, JSON.stringify(arr.slice(0, 200))); } catch {}
    if (document.getElementById("jNoteIn")) document.getElementById("jNoteIn").value = "";
    renderJournalAnalytics();
    if (typeof showToast === "function") showToast("บันทึกไม้เทรดลงสมุดวิจัยแล้ว");
  };

  function renderJournalAnalytics() {
    const arr = loadJournal();
    const listEl = document.getElementById("jEntriesList");
    const errEl = document.getElementById("jErrorCostBox");
    const calEl = document.getElementById("jCalendarHeatmap");

    const sampleIfEmpty = arr.length ? arr : [
      { date: "2026-12-01", sym: "BTC", pnl: 640, tag: "ตามแผน", note: "EMA Cross + แบ่งลอต ATR 1.5%" },
      { date: "2026-12-03", sym: "NVDA", pnl: -420, tag: "FOMO", note: "ไล่ซื้อแท่งเขียวหลังข่าว" },
      { date: "2026-12-05", sym: "GOLD", pnl: 880, tag: "ตามแผน", note: "เบรก Donchian20 พร้อม Trailing Stop" },
      { date: "2026-12-07", sym: "SOL", pnl: -790, tag: "ไม่ตั้ง SL", note: "ปล่อยลากไม่ตัดขาดทุน" },
      { date: "2026-12-09", sym: "SPY", pnl: 510, tag: "ตามแผน", note: "ถือตามเทรนด์ D1" },
    ];

    // Error Tag Cost Analytics (Item 103)
    const byTag = {};
    sampleIfEmpty.forEach((e) => {
      if (!byTag[e.tag]) byTag[e.tag] = { count: 0, pnl: 0 };
      byTag[e.tag].count++;
      byTag[e.tag].pnl += Number(e.pnl) || 0;
    });

    if (errEl) {
      const totalPnl = sampleIfEmpty.reduce((s, e) => s + (Number(e.pnl) || 0), 0);
      const wins = sampleIfEmpty.filter((e) => e.pnl > 0).length;
      errEl.innerHTML = `
        <div class="kv"><span>กำไรสุทธิในสมุดบันทึก (${sampleIfEmpty.length} ไม้ · Win Rate ${Math.round((wins / sampleIfEmpty.length) * 100)}%)</span><strong class="${totalPnl >= 0 ? "up" : "dn"} tabular">${fmtThb(totalPnl)}</strong></div>
        ${Object.entries(byTag).map(([t, d]) =>
          `<div class="kv"><span>แท็ก: <strong>${esc(t)}</strong> (${d.count} ครั้ง)</span><strong class="${d.pnl >= 0 ? "up" : "dn"} tabular">${fmtThb(d.pnl)}</strong></div>`
        ).join("")}
        <div class="sub" style="margin-top:6px">${arr.length ? "คำนวณจากข้อมูลจริงของคุณ" : "แสดงตัวอย่างเริ่มต้น — เพิ่มรายการแรกของคุณเพื่อแทนที่ทันที"}</div>`;
    }

    // Monthly PnL Calendar Heatmap (Item 104)
    if (calEl) {
      const dayMap = {};
      sampleIfEmpty.forEach((e) => {
        const d = Number(String(e.date).slice(-2)) || 1;
        dayMap[d] = (dayMap[d] || 0) + (Number(e.pnl) || 0);
      });
      let html = `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">`;
      for (let d = 1; d <= 30; d++) {
        const v = dayMap[d];
        const bg = v === undefined ? "var(--bg2)" : v > 0 ? "rgba(52,211,153,0.28)" : v < 0 ? "rgba(251,113,133,0.28)" : "var(--bg2)";
        const col = v === undefined ? "var(--muted)" : v > 0 ? "#34d399" : "#fb7185";
        html += `<div style="padding:6px 2px;text-align:center;border-radius:6px;background:${bg};font-size:11px"><div style="color:var(--muted)">${d}</div><div style="font-weight:800;color:${col}" class="tabular">${v === undefined ? "·" : (v > 0 ? "+" : "") + Math.round(v)}</div></div>`;
      }
      html += `</div>`;
      calEl.innerHTML = html;
    }

    if (listEl) {
      listEl.innerHTML = sampleIfEmpty.slice(0, 12).map((e) =>
        `<div class="kv"><span><strong>${esc(e.sym)}</strong> · ${esc(e.date)} · <em>${esc(e.tag)}</em><br/><span class="sub">${esc(e.note)}</span></span><strong class="${e.pnl >= 0 ? "up" : "dn"} tabular">${fmtThb(e.pnl)}</strong></div>`
      ).join("");
    }
  }

  // Auto-Daily Snapshot Collector (Item 101)
  function ensureAutoDailySnapshot() {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const list = JSON.parse(localStorage.getItem(LS_AUTO_SNAP) || "[]");
      if (!list.some((x) => x.date === today)) {
        list.unshift({
          date: today,
          botsLoaded: (typeof DB !== "undefined" && DB?.bots100?.modes) ? "live" : "cached",
          journalCount: loadJournal().length,
          ts: new Date().toLocaleTimeString("th-TH"),
        });
        localStorage.setItem(LS_AUTO_SNAP, JSON.stringify(list.slice(0, 90)));
      }
    } catch {}
  }

  // Full JSON Backup Export & Import (Items 118-119)
  window.alinaExportFullBackup = function () {
    const payload = {
      app: "ALINA Market Lab",
      exportedAt: new Date().toISOString(),
      journal: loadJournal(),
      pinnedNews: JSON.parse(localStorage.getItem(LS_PINNED_NEWS) || "[]"),
      smartAlerts: JSON.parse(localStorage.getItem(LS_SMART_ALERTS) || "[]"),
      discipline30d: JSON.parse(localStorage.getItem("alina_30d_discipline_v1") || "[]"),
      mosWatchlist: JSON.parse(localStorage.getItem("alina_mos_watchlist_v1") || "[]"),
      dailySnapshots: JSON.parse(localStorage.getItem(LS_AUTO_SNAP) || "[]"),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `alina-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    if (typeof showToast === "function") showToast("สำรองข้อมูลทั้งหมดเป็นไฟล์ JSON เรียบร้อย");
  };

  window.alinaImportFullBackup = function (fileInput) {
    const file = fileInput?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const d = JSON.parse(String(reader.result || "{}"));
        if (Array.isArray(d.journal)) localStorage.setItem(LS_JOURNAL, JSON.stringify(d.journal));
        if (Array.isArray(d.pinnedNews)) localStorage.setItem(LS_PINNED_NEWS, JSON.stringify(d.pinnedNews));
        if (Array.isArray(d.smartAlerts)) localStorage.setItem(LS_SMART_ALERTS, JSON.stringify(d.smartAlerts));
        if (Array.isArray(d.discipline30d)) localStorage.setItem("alina_30d_discipline_v1", JSON.stringify(d.discipline30d));
        renderJournalAnalytics();
        renderPinnedNews();
        renderSmartAlerts();
        if (typeof showToast === "function") showToast("กู้คืนข้อมูลจากไฟล์สำรองเรียบร้อย!");
      } catch {
        if (typeof showToast === "function") showToast("ไฟล์ JSON ไม่ถูกต้อง");
      }
    };
    reader.readAsText(file);
  };

  // ==================== CATEGORY 7: ALERTS, PINE SCRIPT v5, CSV IMPORT, .ICS, SPEECH (Items 121-140) ====================
  window.alinaAddSmartAlert = function () {
    const sym = document.getElementById("alSymIn")?.value || "BTC";
    const cond = document.getElementById("alCondSel")?.value || "price_above";
    const val = document.getElementById("alValIn")?.value || "95000";
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_SMART_ALERTS) || "[]"); } catch {}
    arr.unshift({ id: Date.now(), sym, cond, val, active: true });
    try { localStorage.setItem(LS_SMART_ALERTS, JSON.stringify(arr.slice(0, 25))); } catch {}
    renderSmartAlerts();
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    if (typeof showToast === "function") showToast(`ตั้งเตือน ${sym} (${cond} ${val}) แล้ว`);
  };

  function renderSmartAlerts() {
    const el = document.getElementById("alSmartList");
    if (!el) return;
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_SMART_ALERTS) || "[]"); } catch {}
    el.innerHTML = arr.length
      ? arr.map((a) => `<div class="kv"><span><strong>${esc(a.sym)}</strong> · ${esc(a.cond)} <strong>${esc(a.val)}</strong></span><span class="up">ทำงานอยู่</span></div>`).join("")
      : `<div class="sub">ยังไม่มีการแจ้งเตือนหลายเงื่อนไข — เพิ่มแจ้งเตือนราคา/RSI/Consensus ด้านบนได้เลย</div>`;
  }

  // TradingView Pine Script v5 Exporter (Item 130)
  window.alinaGeneratePineScript = function () {
    const strat = document.getElementById("pineStratSel")?.value || "EMA_Cross";
    const atrMult = Number(document.getElementById("pineAtrIn")?.value || 1.5);
    const rr = Number(document.getElementById("pineRrIn")?.value || 2.0);
    const conds = {
      EMA_Cross: ["ta.crossover(ta.ema(close, 9), ta.ema(close, 21))", "ta.crossunder(ta.ema(close, 9), ta.ema(close, 21))"],
      Supertrend: ["close > ta.ema(close, 50) and ta.rsi(close, 14) > 52", "close < ta.ema(close, 50) and ta.rsi(close, 14) < 48"],
      Donchian20: ["close > ta.highest(high[1], 20)", "close < ta.lowest(low[1], 20)"],
      RSI_Reversal: ["ta.crossover(ta.rsi(close, 14), 32)", "ta.crossunder(ta.rsi(close, 14), 68)"],
    };
    const [longCond, shortCond] = conds[strat] || conds.EMA_Cross;
    const code = `//@version=5
strategy("ALINA ${strat} ATR-Safe", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=15, commission_type=strategy.commission.percent, commission_value=0.06)
atrVal = ta.atr(14)
longCond = ${longCond}
shortCond = ${shortCond}
if (longCond and strategy.position_size == 0)
    strategy.entry("ALINA_L", strategy.long)
    strategy.exit("ALINA_LX", "ALINA_L", stop=close - atrVal * ${atrMult}, limit=close + atrVal * ${(atrMult * rr).toFixed(2)})
if (shortCond and strategy.position_size == 0)
    strategy.entry("ALINA_S", strategy.short)
    strategy.exit("ALINA_SX", "ALINA_S", stop=close + atrVal * ${atrMult}, limit=close - atrVal * ${(atrMult * rr).toFixed(2)})`;
    const box = document.getElementById("pineCodeOut");
    if (box) box.value = code;
  };

  window.alinaCopyTextById = function (id, msg) {
    const el = document.getElementById(id);
    if (!el) return;
    navigator.clipboard?.writeText(el.value || el.textContent || "").catch(() => {});
    if (typeof showToast === "function") showToast(msg || "คัดลอกเรียบร้อยแล้ว");
  };

  // Broker CSV Portfolio Importer (Item 131)
  window.alinaParseBrokerCsv = function () {
    const raw = document.getElementById("csvImportTxt")?.value || "";
    const out = document.getElementById("csvImportOut");
    if (!out) return;
    const lines = raw.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) {
      out.innerHTML = `<span class="sub">วางข้อมูล CSV (เช่น Symbol,Qty,AvgPrice) อย่างน้อย 2 บรรทัดแล้วกดนำเข้า</span>`;
      return;
    }
    let totalCost = 0;
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const [sym, qty, px] = lines[i].split(",").map((x) => x.trim());
      const q = Number(qty) || 0;
      const p = Number(px) || 0;
      const val = q * p;
      totalCost += val;
      if (sym) rows.push(`<tr><td><strong>${esc(sym)}</strong></td><td class="tabular">${q}</td><td class="tabular">${p.toLocaleString()}</td><td class="tabular">${val.toLocaleString()}</td></tr>`);
    }
    out.innerHTML = `<div class="sub" style="margin-bottom:6px">นำเข้าสำเร็จ <strong>${rows.length} รายการ</strong> · มูลค่ารวม <strong class="accent tabular">${totalCost.toLocaleString()}</strong></div>
      <div class="table-wrap"><table class="data-tbl"><thead><tr><th>สินทรัพย์</th><th>จำนวน</th><th>ต้นทุนเฉลี่ย</th><th>มูลค่ารวม</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  };

  // Calendar .ics Export (Item 133)
  window.alinaDownloadIcs = function () {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//ALINA Market Lab//Economic Calendar//TH",
      "BEGIN:VEVENT",
      "SUMMARY:US CPI Inflation Release (ALINA Alert)",
      "DTSTART:20261215T123000Z",
      "DTEND:20261215T133000Z",
      "DESCRIPTION:ระวังความผันผวนสูงในทองคำ BTC และหุ้นสหรัฐ 30 นาทีก่อน/หลังประกาศ",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "SUMMARY:FOMC Fed Rate Decision (ALINA Alert)",
      "DTSTART:20261218T180000Z",
      "DTEND:20261218T193000Z",
      "DESCRIPTION:ติดตามทิศทางดอกเบี้ยสหรัฐและ Dot Plot",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "alina-economic-calendar.ics";
    a.click();
    if (typeof showToast === "function") showToast("ดาวน์โหลดปฏิทินเศรษฐกิจ (.ics) แล้ว");
  };

  // Web Speech API Daily Brief Reader (Item 137)
  window.alinaSpeakDailyBrief = function () {
    if (!("speechSynthesis" in window)) {
      if (typeof showToast === "function") showToast("เบราว์เซอร์นี้ไม่รองรับเสียงอ่านอัตโนมัติ");
      return;
    }
    window.speechSynthesis.cancel();
    const txt = "สรุปตลาดเช้าจากอลีน่า มาร์เก็ต แล็บ วันนี้ดัชนีความผันผวนอยู่ในระดับปกติ เน้นคุมความเสี่ยงไม่เกินหนึ่งจุดห้าเปอร์เซ็นต์ต่อไม้ หลีกเลี่ยงการออลอิน และตรวจสอบแหล่งข่าวทางการก่อนตัดสินใจลงทุนเสมอครับ";
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = "th-TH";
    u.rate = 1.0;
    window.speechSynthesis.speak(u);
    if (typeof showToast === "function") showToast("กำลังอ่านสรุปข่าวเช้าด้วยเสียง...");
  };

  // Smart Copy Trade Slip (Item 138)
  window.alinaCopyTradeSlip = function () {
    const sym = document.getElementById("slipSym")?.value || "BTC";
    const entry = Number(document.getElementById("slipEntry")?.value || 92000);
    const sl = Number(document.getElementById("slipSl")?.value || 90000);
    const tp = Number(document.getElementById("slipTp")?.value || 96000);
    const risk = Number(document.getElementById("slipRisk")?.value || 750);
    const qty = Math.abs(entry - sl) > 0 ? (risk / Math.abs(entry - sl)) : 0;
    const slip = `[ALINA Trade Plan]\nAsset: ${sym}\nEntry: ${entry}\nStop Loss: ${sl}\nTake Profit: ${tp}\nMax Risk: ฿${risk}\nSuggested Size: ${qty.toFixed(4)} units`;
    navigator.clipboard?.writeText(slip).catch(() => {});
    if (typeof showToast === "function") showToast("คัดลอกแผนเทรด (Entry/SL/TP/Lot) แล้ว!");
  };

  window.renderAlinaNewsResearch = function (mountEl) {
    if (!mountEl) return;
    ensureAutoDailySnapshot();

    const snaps = (() => { try { return JSON.parse(localStorage.getItem(LS_AUTO_SNAP) || "[]"); } catch { return []; } })();
    const liveBtc = Math.round(Number(window.ALINA_MARKET_BUS?.getPrice?.("BTC") || 71000));
    const newsTruth = window.ALINA_MARKET_BUS?.getInstitutional?.()?.news_truth_calibration || null;
    const truthRows = Array.isArray(newsTruth?.sources)
      ? newsTruth.sources.map((s) => `<tr>
          <td><strong>${esc(s.source)}</strong></td>
          <td class="sub">${esc(s.tier)}</td>
          <td class="${Number(s.brier_score) <= 0.16 ? "up" : Number(s.brier_score) <= 0.25 ? "accent" : "dn"} tabular">${Number(s.brier_score).toFixed(3)}</td>
          <td class="tabular">${Number(s.corroboration_rate_pct || 0).toFixed(0)}%</td>
          <td class="sub">${esc(s.verdict_th || "")}</td>
        </tr>`).join("")
      : `<tr><td colspan="5" class="sub">กำลังซิงก์ News Source Truth Calibration Scorecard...</td></tr>`;

    mountEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>เกราะป้องกันครอบครัว &amp; ตัวตรวจจับมิจฉาชีพสด (Anti-Scam · Lookalike Domain · GoPlusLabs EVM)</span>
          <span class="meta-inline">เช็กข้อความ · โดเมนปลอม · สัญญาเหรียญ 0x · การ์ดครอบครัว</span>
        </div>
        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">วางข้อความ ลิงก์ โดเมน หรือสัญญาเหรียญ 0x ที่สงสัย</div>
            <textarea id="scamInputTxt" rows="3" style="width:100%;margin-bottom:8px" placeholder="ตัวอย่าง: binancce-vip.com การันตีกำไรวันละ 3% หรือวางสัญญา 0x... เพื่อเช็ก Honeypot สด"></textarea>
            <div class="row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">
              <select id="scamChainSel" style="width:auto">
                <option value="1">Ethereum (1)</option>
                <option value="56">BNB Chain (56)</option>
                <option value="8453">Base (8453)</option>
                <option value="42161">Arbitrum (42161)</option>
              </select>
              <button class="icon-btn accent" onclick="alinaAnalyzeScamText()">ตรวจความเสี่ยงสดทันที</button>
              <a class="icon-btn" href="https://market.sec.or.th/LicenseCheck/Search" target="_blank" rel="noopener">เช็กใบอนุญาต ก.ล.ต. ↗</a>
            </div>
            <div id="scamResultBox" class="sub"></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">เทียบทางเลือกเงินต้นปลอดภัย (สำหรับคุณแม่/ผู้สูงอายุ)</div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>ประเภท</th><th>ดอกเบี้ย/ปี</th><th>ความเสี่ยงเงินต้น</th></tr></thead><tbody>
              <tr><td>ฝากประจำธนาคาร</td><td class="tabular">1.5% – 2.2%</td><td class="up">ต่ำมาก (คุ้มครอง 1 ลบ./ธนาคาร)</td></tr>
              <tr><td>สลากออมสิน / ธ.ก.ส.</td><td class="tabular">~0.8% – 1.5% + ลุ้นรางวัล</td><td class="up">ต่ำมาก (รัฐค้ำประกัน)</td></tr>
              <tr><td>พันธบัตรรัฐบาล (เป๋าตัง)</td><td class="tabular">3.0% – 3.4%</td><td class="up">ต่ำมาก (กระทรวงการคลังออก)</td></tr>
              <tr><td>กองทุนตลาดเงิน (MMF)</td><td class="tabular">2.0% – 2.5%</td><td class="up">ต่ำมาก (สภาพคล่อง T+1)</td></tr>
            </tbody></table></div>
            <div class="sub" style="margin-top:6px"><strong>สายด่วนฉุกเฉิน 24 ชม.:</strong> ตำรวจไซเบอร์ <strong>1441</strong> · ก.ล.ต. <strong>1207</strong> · อายัดบัญชีม้าได้ทันทีภายใน 72 ชม.</div>
          </div>
        </div>

        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">สร้างการ์ดสรุปตัวใหญ่ "ส่งให้แม่อ่าน" (PNG)</div>
            <input id="famCardTopic" type="text" value="เช็ก 4 ข้อก่อนโอนเงินลงทุน เพื่อความปลอดภัยครอบครัว" style="width:100%;margin-bottom:6px" oninput="alinaRenderFamilyCard()" />
            <textarea id="famCardBody" rows="3" style="width:100%;margin-bottom:6px" oninput="alinaRenderFamilyCard()">1) การลงทุนถูกกฎหมายไม่มีการันตีกำไรวันละ 1-5% เด็ดขาด
2) พันธบัตรรัฐบาล/ฝากประจำ ให้ดอกเบี้ย ~2-3.4% ต่อปี ปลอดภัยสุด
3) ห้ามโอนเงินเข้าบัญชีบุคคลธรรมดา หรือโหลดแอปนอก App Store
4) สงสัยโทรเช็ก 1441 (ตำรวจไซเบอร์) หรือ 1207 (ก.ล.ต.) ฟรี</textarea>
            <button class="icon-btn accent" onclick="alinaDownloadFamilyCard()">ดาวน์โหลดการ์ด PNG ส่งเข้า LINE</button>
          </div>
          <div class="inset-box">
            <canvas id="famShareCanvas" style="width:100%;height:auto;border-radius:8px;border:1px solid var(--border)"></canvas>
          </div>
        </div>

        <div class="clean-section-title"><span>แบบทดสอบภูมิคุ้มกันมิจฉาชีพสำหรับครอบครัว (Interactive Anti-Scam Quiz)</span></div>
        <div id="quizScoreBar" class="sub" style="margin-bottom:8px">ลองกดตอบทีละข้อด้านล่าง</div>
        ${SCAM_QUIZ.map((q, i) => `
          <div class="inset-box" style="margin-bottom:6px">
            <div style="font-weight:700;margin-bottom:4px">${esc(q.q)}</div>
            <div class="row" style="gap:6px">
              <button class="icon-btn" onclick="alinaAnswerQuiz(${i}, true)">มิจฉาชีพ / เสี่ยงโดนหลอก</button>
              <button class="icon-btn" onclick="alinaAnswerQuiz(${i}, false)">ช่องทางปกติ / ถูกกฎหมาย</button>
            </div>
            <div id="quizFb${i}" class="sub" style="margin-top:4px"></div>
          </div>`).join("")}

        <div class="clean-section-title"><span>ปักหมุดข่าวเพื่อกลับมาเช็กความจริงใน 1–3 เดือน &amp; สรุปนโยบายธนาคารกลาง</span></div>
        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div class="filter-row" style="gap:6px;margin-bottom:8px">
              <select id="pinNewsTier" style="width:auto"><option value="Tier 1 ทางการ">Tier 1 ทางการ</option><option value="Tier 2 สำนักข่าว">Tier 2 สำนักข่าว</option><option value="Tier 4 ข่าวลือ">Tier 4 ข่าวลือ</option></select>
              <input id="pinNewsIn" type="text" placeholder="พิมพ์หัวข้อข่าวหรือข่าวลือที่อยากติดตามผล..." style="flex:1" />
              <button class="icon-btn accent" onclick="alinaPinNewsItem()">ปักหมุด</button>
            </div>
            <div id="pinnedNewsList"></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">สรุปท่าที 4 ธนาคารกลางโลก (Central Bank Policy Digest)</div>
            <div class="kv"><span>Fed (สหรัฐ)</span><span class="sub">ค่อยๆ ลดดอกเบี้ยตามเงินเฟ้อ PCE · จับตาตลาดแรงงาน</span></div>
            <div class="kv"><span>BOT (ธปท. ไทย)</span><span class="sub">รักษาสมดุลหนี้ครัวเรือนและเงินเฟ้อต่ำ · ดอกเบี้ยทรงตัว</span></div>
            <div class="kv"><span>BOJ (ญี่ปุ่น)</span><span class="sub">ทยอยปรับขึ้นจากดอกเบี้ยติดลบ · กระทบ Carry Trade</span></div>
            <div class="kv"><span>ECB (ยุโรป)</span><span class="sub">ผ่อนคลายนโยบายเพื่อพยุงเศรษฐกิจยุโรป</span></div>
          </div>
        </div>

        <div class="clean-section-title" style="margin-top:12px"><span>ตารางวัดความแม่นยำแหล่งข่าว (News Source Truth &amp; Brier Scorecard · ยิ่งต่ำยิ่งแม่น)</span></div>
        <div class="table-wrap">
          <table class="data-tbl">
            <thead><tr><th>แหล่งข่าว</th><th>ระดับ</th><th>Brier Score</th><th>ยืนยันร่วม</th><th>สรุปความน่าเชื่อถือ</th></tr></thead>
            <tbody>${truthRows}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>สมุดวิจัยเทรด · วิเคราะห์ต้นทุนความผิดพลาด · ปฏิทินกำไรรายวัน · สำรองข้อมูล</span>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="icon-btn" onclick="alinaExportFullBackup()">ส่งออก Backup JSON</button>
            <label class="icon-btn" style="cursor:pointer">กู้คืน JSON<input type="file" accept=".json" style="display:none" onchange="alinaImportFullBackup(this)" /></label>
            <button class="icon-btn" onclick="window.print()">พิมพ์รายงาน PDF</button>
          </div>
        </div>

        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <input id="jSymIn" type="text" value="BTC" style="width:84px" placeholder="สินทรัพย์" />
          <input id="jPnlIn" type="number" value="500" style="width:110px" placeholder="กำไร/ขาดทุน (฿)" />
          <select id="jTagSel" style="width:auto">
            <option value="ตามแผน">แท็ก: ตามแผน (Disciplined)</option>
            <option value="FOMO">ผิดพลาด: FOMO ไล่ราคา</option>
            <option value="ไม่ตั้ง SL">ผิดพลาด: ไม่ตั้ง Stop Loss</option>
            <option value="เข้าใหญ่เกิน">ผิดพลาด: All-In / ลอตใหญ่เกิน</option>
            <option value="รีบขายหมู">ผิดพลาด: รีบปิดก่อนเป้า</option>
          </select>
          <input id="jNoteIn" type="text" placeholder="เหตุผลที่เข้า & บทเรียน..." style="flex:1" />
          <button class="icon-btn accent" onclick="alinaAddJournalEntry()">+ บันทึกไม้เทรด</button>
        </div>

        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">วิเคราะห์ต้นทุนจากความผิดพลาด (Error Tag Cost Analytics)</div>
            <div id="jErrorCostBox"></div>
            <div class="sub" style="margin-top:8px">Auto-Daily Snapshot บันทึกแล้ว <strong>${snaps.length} วัน</strong> (ล่าสุด: ${esc(snaps[0]?.date || "วันนี้")})</div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ปฏิทินกำไร/ขาดทุนรายวัน (Monthly PnL Heatmap)</div>
            <div id="jCalendarHeatmap"></div>
          </div>
        </div>
        <div class="inset-box" id="jEntriesList"></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>ศูนย์เชื่อมต่อภายนอก (Alerts · Pine Script v5 · นำเข้า CSV โบรก · .ics · เสียงอ่านข่าว)</span>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="icon-btn accent" onclick="alinaSpeakDailyBrief()">▶ ฟังสรุปข่าวเช้า (เสียงไทย)</button>
            <button class="icon-btn" onclick="alinaDownloadIcs()">ดาวน์โหลดปฏิทิน .ics</button>
          </div>
        </div>

        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ตั้งเตือนหลายเงื่อนไข (Price / RSI / Consensus / Drawdown)</div>
            <div class="filter-row" style="gap:6px;margin-bottom:8px">
              <input id="alSymIn" type="text" value="BTC" style="width:80px" />
              <select id="alCondSel" style="width:auto">
                <option value="ราคาทะลุเหนือ">ราคาทะลุเหนือ</option>
                <option value="ราคาหลุดต่ำกว่า">ราคาหลุดต่ำกว่า</option>
                <option value="RSI ต่ำกว่า">RSI ต่ำกว่า</option>
                <option value="มติบอทเอกฉันท์ ≥%">มติบอทเอกฉันท์ ≥%</option>
                <option value="Drawdown เกิน %">Drawdown เกิน %</option>
              </select>
              <input id="alValIn" type="text" value="${Math.round(liveBtc * 1.03)}" style="width:90px" />
              <button class="icon-btn accent" onclick="alinaAddSmartAlert()">+ เพิ่มเตือน</button>
            </div>
            <div id="alSmartList"></div>
          </div>

          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">Smart Copy Trade Slip (ซิงก์ราคาสด MarketBus · แจ้งเตือนภายในแอป)</div>
            <div class="filter-row" style="gap:6px;margin-bottom:8px">
              <input id="slipSym" type="text" value="BTC" style="width:72px" />
              <input id="slipEntry" type="number" value="${liveBtc}" style="width:90px" placeholder="Entry" />
              <input id="slipSl" type="number" value="${Math.round(liveBtc * 0.975)}" style="width:90px" placeholder="SL" />
              <input id="slipTp" type="number" value="${Math.round(liveBtc * 1.05)}" style="width:90px" placeholder="TP" />
              <input id="slipRisk" type="number" value="750" style="width:82px" placeholder="เสี่ยง ฿" />
              <button class="icon-btn accent" onclick="alinaCopyTradeSlip()">คัดลอกสลิป</button>
            </div>
            <div class="sub">การแจ้งเตือนทำงานแบบ In-App Notification ภายในแอปโดยตรง ไม่ต้องผูก Token ภายนอก</div>
          </div>
        </div>

        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ส่งออกโค้ด TradingView Pine Script v5 (พร้อม ATR Stop Loss)</div>
            <div class="filter-row" style="gap:6px;margin-bottom:6px">
              <select id="pineStratSel" onchange="alinaGeneratePineScript()">
                <option value="EMA_Cross">EMA 9/21 Cross</option>
                <option value="Supertrend">Supertrend + RSI</option>
                <option value="Donchian20">Donchian 20 Breakout</option>
                <option value="RSI_Reversal">RSI 32/68 Reversal</option>
              </select>
              <label class="sub">ATR×<input id="pineAtrIn" type="number" value="1.5" step="0.1" style="width:58px" oninput="alinaGeneratePineScript()" /></label>
              <label class="sub">R:R<input id="pineRrIn" type="number" value="2.0" step="0.2" style="width:58px" oninput="alinaGeneratePineScript()" /></label>
              <button class="icon-btn accent" onclick="alinaCopyTextById('pineCodeOut','คัดลอกโค้ด Pine Script v5 แล้ว!')">คัดลอกโค้ด</button>
            </div>
            <textarea id="pineCodeOut" rows="6" style="width:100%;font-family:monospace;font-size:11.5px"></textarea>
          </div>

          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">นำเข้าพอร์ตจาก CSV โบรกเกอร์ (Binance / Dime / InnovestX)</div>
            <textarea id="csvImportTxt" rows="4" style="width:100%;font-family:monospace;font-size:12px;margin-bottom:6px">Symbol,Qty,AvgPrice
NVDA,10,124.5
SPY,5,560.0
BTC,0.05,86000</textarea>
            <button class="icon-btn accent" style="margin-bottom:8px" onclick="alinaParseBrokerCsv()">นำเข้าและสรุปพอร์ต CSV</button>
            <div id="csvImportOut"></div>
          </div>
        </div>
      </div>
    `;

    alinaRenderFamilyCard();
    renderPinnedNews();
    renderJournalAnalytics();
    renderSmartAlerts();
    alinaGeneratePineScript();
    alinaParseBrokerCsv();
  };
})();
