/**
 * ALINA Market Lab — Free 24/7 Always-On Telegram Webhook for Google Apps Script (฿0)
 *
 * วิธีตั้งค่าบนมือถือ/แท็บเล็ตใน 2 นาที (ไม่ต้องเปิดคอม, ไม่ต้องมีบัตรเครดิต):
 *   1) เปิด https://script.google.com ด้วยบัญชี Gmail แล้วกด "โปรเจกต์ใหม่"
 *   2) ลบโค้ดเดิมออกทั้งหมด แล้ววางโค้ดไฟล์นี้ลงไป
 *   3) ใส่ Token จาก @BotFather ที่บรรทัด BOT_TOKEN ด้านล่าง แล้วกด Deploy -> New deployment -> Web app (Who has access: Anyone)
 *   4) คัดลอก Web app URL มาใส่บรรทัด WEBAPP_URL แล้วเลือกฟังก์ชัน connectTelegramWebhook ด้านบนแล้วกด Run (อนุญาตสิทธิ์ 1 ครั้ง)
 * หลังจากนั้นปุ่มและคำสั่งทั้งหมดใน Telegram จะตอบอัตโนมัติ 24 ชม. ใน ~1 วินาที ตลอดไป!
 */

const BOT_TOKEN = "PASTE_BOT_TOKEN_HERE";
const ALLOWED_CHAT_ID = "PASTE_CHAT_ID_OR_LEAVE_BLANK";
const WEBAPP_URL = "PASTE_WEBAPP_URL_HERE";
const GEMINI_API_KEY = "PASTE_GEMINI_KEY_OR_LEAVE_BLANK";

const REPO_RAW = "https://peacezila0700-lab.github.io/alina-market-lab";
const REPO_RAW_FALLBACK = "https://raw.githubusercontent.com/peacezila0700-lab/alina-market-lab/main";
const WEB_DASHBOARD_URL = "https://peacezila0700-lab.github.io/alina-market-lab/";

const BOT_COMMANDS = [
  { command: "menu", description: "เปิดแผงปุ่มกดคำสั่งลัดทั้งหมด" },
  { command: "simple", description: "สรุปภาษาคนเข้าใจง่าย + ไฟจราจรตลาด" },
  { command: "debate", description: "AI ฝ่าย Bull vs Bear เถียงกัน + Judge (เช่น /debate BTC)" },
  { command: "prob", description: "โอกาสถูกจริง % (Meta-Prob) + จับตลาดเพี้ยน DI" },
  { command: "ood", description: "เช็กความผิดปกติตลาด FreqAI DI OOD Guard" },
  { command: "cone", description: "ส่งกราฟกรอบราคา 80% Conformal Cone (เช่น /cone BTC)" },
  { command: "chart", description: "ส่งรูปกราฟราคา (เช่น /chart BTC)" },
  { command: "gauge", description: "ส่งรูปมิเตอร์ไฟจราจรความเสี่ยง 0-100" },
  { command: "equity", description: "ส่งกราฟพอร์ตจำลอง 10,000 บาท" },
  { command: "lbchart", description: "ส่งกราฟแท่งจัดอันดับอินดิเคเตอร์" },
  { command: "hourly", description: "สรุปรายชั่วโมง H1 10 สินทรัพย์" },
  { command: "h1audit", description: "ผลตรวจความแม่นยำกราฟ H1" },
  { command: "status", description: "สภาวะตลาดวันนี้ VIX/DIX/GEX" },
  { command: "consensus", description: "ผลโหวต 3 สาย 80 อินดิเคเตอร์" },
  { command: "ind", description: "ดูสัญญาณรายตัว (เช่น /ind BTC)" },
  { command: "topbots", description: "Top บอทลีก 80 ตัว (/topbots h1|d1)" },
  { command: "squads", description: "ศึก 10 กลุ่มบอท (6 เดิม + 4 คัดเก่ง)" },
  { command: "compare", description: "เทียบกลุ่มเดิม vs คัดตัวเก่ง" },
  { command: "winner", description: "ผู้นำ H1 vs D1 ล่าสุด" },
  { command: "why", description: "วิเคราะห์สาเหตุราคาขึ้น-ลง (No-AI)" },
  { command: "famous", description: "8 อินดิเคเตอร์ TV ดัง เทียบ 80 ตัว" },
  { command: "paper", description: "พอร์ตจำลอง Position-to-Flip" },
  { command: "size", description: "คำนวณขนาดไม้+ATR (เช่น /size BTC 10000 1)" },
  { command: "stress", description: "ผลทดสอบวิกฤต 2020/2022 + Stop 2xATR" },
  { command: "corr", description: "เช็กสินทรัพย์วิ่งซ้ำกัน (Correlation)" },
  { command: "alert", description: "ตั้งเตือนราคา (/alerts ดู, /delalert ลบ)" },
  { command: "note", description: "จดบันทึกเทรดส่วนตัว (/notes ดูย้อนหลัง)" },
  { command: "scorecard", description: "ผลตรวจความแม่นยำ 1d / 5d / 21d" },
  { command: "lb", description: "อันดับ Historical 80 อินดิเคเตอร์" },
  { command: "recap", description: "สรุปรีแคปสัปดาห์/เดือน" },
  { command: "archive", description: "ดูคลังไฟล์สำรอง Telegram Vault" },
  { command: "get", description: "ดึงไฟล์ .zip สำรองล่าสุดคืนในแชต" },
  { command: "risk", description: "ตรวจ Daily Risk Radar" },
  { command: "health", description: "ตรวจสุขภาพระบบและข้อมูล" },
  { command: "levels", description: "แนวรับ-ต้านวัดจากสถิติ (เช่น /levels SPY)" },
  { command: "web", description: "เปิดเว็บกราฟมือถือ GitHub Pages" },
];

const BUTTON_MAP = {
  "🧸 อธิบายง่าย ๆ": "/simple",
  "🕯️ กราฟ BTC": "/chart BTC",
  "🚦 มิเตอร์เสี่ยง": "/gauge",
  "💰 คำนวณเงินลง": "/size",
  "🌐 เปิดเว็บกราฟ": "/web",
  "⏱️ อัปเดต H1": "/hourly",
  "📊 สภาวะตลาด": "/status",
  "🧭 โหวต 80 ตัว": "/consensus",
  "📈 สัญญาณวันนี้": "/ind",
  "🌟 8 ตัว TV ดัง": "/famous",
  "💼 พอร์ตจำลอง": "/paper",
  "🎯 ผลแม่นยำ": "/scorecard",
  "🏆 อันดับ 80 ตัว": "/lb",
  "🛡️ Risk Radar": "/risk",
  "🗂 รีแคปสัปดาห์": "/recap week",
  "📅 รีแคปเดือน": "/recap month",
  "🗄 ดึงไฟล์ .zip": "/get latest",
  "⚔️ Bull vs Bear BTC": "/debate BTC",
  "🎲 โอกาสถูก % + OOD": "/prob",
  "📐 กรอบราคา BTC": "/cone BTC",
  "🧠 ทำไมขึ้น-ลง": "/why BTC",
  "🏆 10 กลุ่มบอท": "/squads h1",
  "🥇 ผู้นำ H1 vs D1": "/winner",
  "📋 เมนู": "/menu",
  "เมนู": "/menu",
};

const MAIN_REPLY_KEYBOARD = {
  keyboard: [
    ["🧸 อธิบายง่าย ๆ", "🧠 ทำไมขึ้น-ลง", "🏆 10 กลุ่มบอท"],
    ["🥇 ผู้นำ H1 vs D1", "🕯️ กราฟ BTC", "🚦 มิเตอร์เสี่ยง"],
    ["⏱️ อัปเดต H1", "📊 สภาวะตลาด", "🧭 โหวต 80 ตัว"],
    ["💰 คำนวณเงินลง", "🎯 ผลแม่นยำ", "🌐 เปิดเว็บกราฟ"],
    ["🗂 รีแคปสัปดาห์", "📅 รีแคปเดือน", "🗄 ดึงไฟล์ .zip"],
  ],
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: "แตะปุ่มด้านล่าง หรือพิมพ์ /why BTC /squads /topbots /debate BTC ...",
};

const MAIN_INLINE_MENU = {
  inline_keyboard: [
    [{ text: "🌐 เปิดเว็บกราฟมือถือ (Live)", url: WEB_DASHBOARD_URL }],
    [
      { text: "🧠 ทำไมขึ้น-ลง (No-AI)", callback_data: "cmd:/why BTC" },
      { text: "🏆 10 กลุ่มบอท H1", callback_data: "cmd:/squads h1" },
      { text: "🥇 ผู้นำ H1 vs D1", callback_data: "cmd:/winner" },
    ],
    [
      { text: "⚖️ เทียบเดิม vs หัวกะทิ", callback_data: "cmd:/compare h1" },
      { text: "🧸 ภาษาคนเข้าใจง่าย", callback_data: "cmd:/simple" },
      { text: "🚦 รูปมิเตอร์เสี่ยง", callback_data: "cmd:/gauge" },
    ],
    [
      { text: "⚔️ Bull vs Bear BTC", callback_data: "cmd:/debate BTC" },
      { text: "🎲 โอกาสถูก % + OOD", callback_data: "cmd:/prob" },
      { text: "📐 กรอบราคา BTC", callback_data: "cmd:/cone BTC" },
    ],
    [
      { text: "🕯️ กราฟ BTC", callback_data: "cmd:/chart BTC" },
      { text: "🕯️ กราฟ GOLD", callback_data: "cmd:/chart GOLD" },
      { text: "🕯️ กราฟ SPY", callback_data: "cmd:/chart SPY" },
    ],
    [
      { text: "📈 พอร์ต 10k PNG", callback_data: "cmd:/equity" },
      { text: "🏆 กราฟอันดับ PNG", callback_data: "cmd:/lbchart" },
    ],
    [
      { text: "⏱️ เช็ก H1 (10 ตัว)", callback_data: "cmd:/hourly" },
      { text: "📊 ความแม่น H1", callback_data: "cmd:/h1audit" },
    ],
    [
      { text: "SPY", callback_data: "cmd:/ind SPY" },
      { text: "BTC", callback_data: "cmd:/ind BTC" },
      { text: "ETH", callback_data: "cmd:/ind ETH" },
      { text: "EURUSD", callback_data: "cmd:/ind EURUSD" },
      { text: "GOLD", callback_data: "cmd:/ind GOLD" },
    ],
    [
      { text: "🧭 โหวต 80 ตัว", callback_data: "cmd:/consensus" },
      { text: "🌟 8 ตัว TV ดัง", callback_data: "cmd:/famous" },
      { text: "🧪 Stress & Stop", callback_data: "cmd:/stress" },
    ],
    [
      { text: "💼 พอร์ตจำลอง", callback_data: "cmd:/paper" },
      { text: "🔔 เตือนราคา", callback_data: "cmd:/alerts" },
      { text: "📒 บันทึกเทรด", callback_data: "cmd:/notes" },
    ],
    [
      { text: "🗂 รีแคปสัปดาห์", callback_data: "cmd:/recap week" },
      { text: "📅 รีแคปเดือน", callback_data: "cmd:/recap month" },
      { text: "📦 โหลด .zip", callback_data: "cmd:/get latest" },
    ],
    [
      { text: "🛡️ Risk Radar", callback_data: "cmd:/risk" },
      { text: "💚 เช็กระบบ", callback_data: "cmd:/health" },
    ],
  ],
};

const QUICK_FOLLOWUP_INLINE = {
  inline_keyboard: [
    [
      { text: "🧸 อธิบายง่าย ๆ", callback_data: "cmd:/simple" },
      { text: "🕯️ กราฟ BTC", callback_data: "cmd:/chart BTC" },
      { text: "🚦 มิเตอร์เสี่ยง", callback_data: "cmd:/gauge" },
    ],
    [
      { text: "⏱️ H1 ล่าสุด", callback_data: "cmd:/hourly" },
      { text: "📈 พอร์ต 10k", callback_data: "cmd:/equity" },
      { text: "📋 เมนูทั้งหมด", callback_data: "cmd:/menu" },
    ],
  ],
};

function fetchRepoText(relPath) {
  const cb = Math.floor(Date.now() / 60000);
  const urls = [`${REPO_RAW}/${relPath}?cb=${cb}`, `${REPO_RAW_FALLBACK}/${relPath}?cb=${cb}`];
  for (let i = 0; i < urls.length; i++) {
    try {
      const res = UrlFetchApp.fetch(urls[i], { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) return res.getContentText("UTF-8");
    } catch (err) {}
  }
  return null;
}

function fetchRepoJson(relPath) {
  const txt = fetchRepoText(relPath);
  if (!txt) return null;
  try {
    const clean = String(txt)
      .replace(/:\s*-?Infinity\b/g, ": null")
      .replace(/:\s*NaN\b/g, ": null");
    return JSON.parse(clean);
  } catch (err) {
    return null;
  }
}

function tgApi(method, payload) {
  const url = `https://api.telegram.org/bot${BOT_TOKEN}/${method}`;
  const res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload || {}),
    muteHttpExceptions: true,
  });
  try {
    return JSON.parse(res.getContentText("UTF-8"));
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

function fmtPx(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return String(px);
  if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (Math.abs(n) >= 10) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n.toFixed(4);
}

function fmtPct(v, digits) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits === undefined ? 2 : digits)}%`;
}

function biasEmoji(b) {
  if (b === "BULL") return "🟢BULL";
  if (b === "BEAR") return "🔴BEAR";
  return "⚪MIXED";
}

function normalizeCmd(raw) {
  let t = String(raw || "").trim();
  if (t.startsWith("cmd:")) t = t.slice(4).trim();
  return BUTTON_MAP[t] || t;
}

function computeRiskScore(brief, rr, intel) {
  const st = (brief && brief.state) || {};
  const rrD = rr || {};
  let score = 20.0;
  if (typeof st.vix_percentile_all_history === "number") score += 0.25 * st.vix_percentile_all_history;
  if (typeof st.vix_slope_3m === "number" && st.vix_slope_3m > 1.0) score += 15.0;
  const orc = String(rrD.overall_risk_classification || "MODERATE").toUpperCase();
  if (orc === "HIGH") score += 20.0;
  else if (orc === "ELEVATED") score += 10.0;
  const blk = String(((intel && intel.blackout) || {}).status || "CLEAR");
  if (blk === "RED_BLACKOUT_24H") score += 10.0;
  else if (blk === "YELLOW_CAUTION_72H") score += 5.0;
  const sInt = Math.max(0, Math.min(100, Math.round(score)));
  if (sInt < 35) return { score: sInt, zone: "SAFE (LOW RISK)" };
  if (sInt < 70) return { score: sInt, zone: `CAUTION (${orc})` };
  return { score: sInt, zone: `DANGER (${orc})` };
}

function buildQuickChartUrl(configObj, w, h) {
  const encoded = encodeURIComponent(JSON.stringify(configObj));
  return `https://quickchart.io/chart?width=${w || 900}&height=${h || 500}&backgroundColor=%230b0f14&c=${encoded}`;
}

function parseCsvRows(csvText) {
  if (!csvText) return [];
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((s) => s.trim());
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < headers.length) continue;
    const row = {};
    for (let j = 0; j < headers.length; j++) row[headers[j]] = cols[j];
    out.push(row);
  }
  return out;
}

function cmdSimple() {
  const brief = fetchRepoJson("briefs/latest.json") || {};
  const rr = fetchRepoJson("data/risk_radar/latest.json") || {};
  const hr = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
  const dl = fetchRepoJson("data/indicator_alerts/latest_snapshot.json") || {};
  const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};

  const { score } = computeRiskScore(brief, rr, intel);
  const light =
    score < 35
      ? "🟢 ตลาดค่อนข้างสงบ — ผันผวนต่ำ"
      : score < 70
      ? "🟡 ระวังตัวปานกลาง — ตลาดเริ่มแกว่งแรงกว่าปกติ"
      : "🔴 เตือนภัยความเสี่ยงสูง — ตลาดผันผวน/มีข่าวใหญ่";

  const blk = intel.blackout || {};
  const blkTxt = blk.thai_note || "ช่วง 7 วันนี้ยังไม่มีวันประชุมธนาคารกลางใหญ่";

  const lines = [
    "🧸 สรุปภาษาคนเข้าใจง่าย (โหมดตอบทันที 24 ชม.)",
    "⚠️ ข้อมูลฝึกดูแนวโน้มเท่านั้น — ไม่ใช่คำแนะนำให้ซื้อขาย",
    "",
    `🚦 ความปลอดภัยตลาดวันนี้ (${score}/100): ${light}`,
    `📅 เตือนข่าวใหญ่ล่วงหน้า: ${blkTxt}`,
    "",
    "🎯 สรุปสินทรัพย์หลัก (เกรดความชัดของสัญญาณ):",
  ];

  const grades = intel.confidence_grades || {};
  const hSyms = hr.symbols || {};
  const dSyms = dl.scan_by_symbol || {};
  const pairs = [
    ["GOLD", "ทองคำ"],
    ["BTC", "บิตคอยน์"],
    ["ETH", "อีเธอเรียม"],
    ["USDTHB", "เงินบาท/ดอลลาร์"],
    ["SPY", "หุ้นสหรัฐ S&P500"],
    ["EURUSD", "ค่าเงินยูโร"],
  ];
  for (const [sym, labelTh] of pairs) {
    const g = grades[sym];
    const hs = hSyms[sym];
    const ds = dSyms[sym];
    if (!g && !hs && !ds) continue;
    const px = (hs || ds || {}).close;
    const pxS = px !== undefined ? fmtPx(px) : "?";
    const bias = (g && g.direction) || (hs || ds || {}).bias || "MIXED";
    const dirTh = bias === "BULL" ? "โน้มขึ้น" : bias === "BEAR" ? "โน้มลง" : "ออกข้าง/ไม่ชัด";
    const gradeS = g ? `เกรด ${g.grade} (${g.score} คะแนน)` : dirTh;
    lines.push(`• ${labelTh} (${sym} @ ${pxS}): ${dirTh} · ${gradeS}`);
  }

  const news = intel.news_digest_th || [];
  if (news.length) {
    lines.push("", "📰 ข่าวเด่นคัดสั้น 3 ข้อ:");
    for (const item of news.slice(0, 3)) {
      lines.push(`• [${item.tag_th || "ข่าวตลาด"}] ${String(item.title || "").slice(0, 110)}`);
    }
  }
  lines.push("", `🌐 ดูกราฟสวย ๆ บนเว็บมือถือ: ${WEB_DASHBOARD_URL}`, "🖼️ อยากดูรูปกราฟกด: /chart BTC หรือ /gauge หรือ /equity");
  return lines.join("\n");
}

function cmdHourly() {
  const snap = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json");
  if (!snap || !snap.symbols) return "ยังไม่มีข้อมูล hourly_snapshot.json";
  const lines = [
    `⏱️ ALINA Hourly H1 Pulse (${snap.generated_th || "?"})`,
    "⚠️ PAPER / OBSERVATION ONLY (คำนวณจากแท่ง H1 ที่ปิดแล้วเท่านั้น)",
    "",
  ];
  const coreSet = { SPY: true, BTC: true, ETH: true, EURUSD: true, GOLD: true };
  const extParts = [];
  const flips = [];
  for (const [sym, s] of Object.entries(snap.symbols)) {
    if (!s.is_core && !coreSet[sym]) {
      extParts.push(`${sym} ${fmtPx(s.close)} (${fmtPct(s.ret_1h_pct)} · ${s.bias})`);
      continue;
    }
    const r24 = s.ret_24h_pct !== null && s.ret_24h_pct !== undefined ? `, 24h ${fmtPct(s.ret_24h_pct)}` : "";
    const statusNote = s.market_active ? s.closed_bar_th : `ตลาดปิด (${s.closed_bar_th})`;
    lines.push(
      `• ${sym} @ ${fmtPx(s.close)} (${fmtPct(s.ret_1h_pct)}${r24})\n` +
        `  20ตัว: ${biasEmoji(s.bias)} (${s.net_vote_pct >= 0 ? "+" : ""}${Math.round(s.net_vote_pct)}% · L${s.long_count}/S${s.short_count}/F${s.flat_count}) | ` +
        `TVดัง: ${s.famous_bias || "—"} (${Math.round(s.famous_net_vote_pct || 0)}%) | ${statusNote}`
    );
    if (s.market_active) {
      for (const fl of s.flips || []) flips.push(`  - ${sym} · ${fl.indicator}: ${fl.prev} → ${fl.signal}`);
      for (const fl of s.famous_flips || []) flips.push(`  - ${sym} · [TV] ${fl.indicator}: ${fl.prev} → ${fl.signal}`);
    }
  }
  if (extParts.length) lines.push("", "🌏 สินทรัพย์เสริม (ไทย/หุ้นเทค): " + extParts.join(" | "));
  if (flips.length) lines.push("", `🔔 พลิกฝั่งรอบ H1 ล่าสุด (${flips.length} ตัว):`, ...flips.slice(0, 6));
  lines.push("", "👆 แตะ /simple (ภาษาคน) หรือ /chart BTC (รูปกราฟ) ด้านล่างได้เลย");
  return lines.join("\n");
}

function cmdH1Audit() {
  const snap = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
  const sc = snap.h1_scorecard || {};
  const byH = sc.by_horizon || {};
  const lines = [
    `⏱️ ผลตรวจความแม่นยำกราฟ H1 (1h / 4h / 24h) (${snap.generated_th || "?"})`,
    "⚠️ PAPER / OBSERVATION ONLY — บันทึกตอนปิดแท่ง H1 และตรวจแท่งถัดไป",
    `• รอบที่บันทึกสะสม: ${sc.total_entries || 0} สัญญาณ (ใหม่รอบนี้ +${sc.new_entries || 0})`,
    "",
  ];
  for (const hk of ["1h", "4h", "24h"]) {
    const st = byH[hk] || {};
    const hr = st.hit_rate_pct !== null && st.hit_rate_pct !== undefined ? `${Number(st.hit_rate_pct).toFixed(1)}%` : "รอครบชั่วโมง";
    const av = st.avg_net_ret_pct !== null && st.avg_net_ret_pct !== undefined ? fmtPct(st.avg_net_ret_pct, 3) : "—";
    lines.push(`• ระยะ ${hk}: ตรวจแล้ว ${st.n_graded || 0} (รอ ${st.n_pending || 0}) | แม่น ${hr} | เฉลี่ย ${av}`);
  }
  return lines.join("\n");
}

function cmdStatus() {
  const brief = fetchRepoJson("briefs/latest.json") || {};
  const st = brief.state || {};
  const flags = brief.flags || [];
  return [
    `สภาวะตลาด ณ ${brief.date || brief.as_of || "?"}`,
    `• VIX: ${st.vix ?? "?"} (pct ${st.vix_percentile_all_history ?? "?"})`,
    `• VIX/VIX3M: ${st.vix_slope_3m ?? "?"} | VIX9D/VIX: ${st.vix_slope_9d ?? "?"}`,
    `• VVIX pct: ${st.vvix_percentile ?? "?"} | SKEW: ${st.skew ?? "?"}`,
    `• DIX: ${st.dix ?? "?"} (pct ${st.dix_percentile ?? "?"}) | GEX: ${st.gex_usd_bn ?? "?"} bn`,
    `• ธงเตือน (${flags.length}): ${flags.length ? flags.slice(0, 3).join(" / ") : "ไม่มี"}`,
  ].join("\n");
}

function cmdConsensus() {
  const snap = fetchRepoJson("data/indicator_alerts/latest_snapshot.json");
  if (!snap || !snap.scan_by_symbol) return "ยังไม่มีไฟล์ latest_snapshot.json";
  const lines = [`🧭 สรุปผลโหวต 3 สาย 20 อินดิเคเตอร์ (${String(snap.as_of_utc || "").slice(0, 10)})`, "⚠️ PAPER / OBSERVATION ONLY", ""];
  for (const [sym, info] of Object.entries(snap.scan_by_symbol)) {
    const fv = info.family_votes || {};
    const tr = fv.trend || {};
    const mo = fv.momentum || {};
    const mr = fv.mean_reversion || {};
    lines.push(
      `• ${sym} (${info.bar_date} @ ${fmtPx(info.close)}): ${info.consensus_label} (${info.net_vote_pct >= 0 ? "+" : ""}${info.net_vote_pct}%) [L${info.long_count}/S${info.short_count}/F${info.flat_count}]\n` +
        `  Trend L${tr.long || 0}/S${tr.short || 0} | Mom L${mo.long || 0}/S${mo.short || 0} | Osc L${mr.long || 0}/S${mr.short || 0}`
    );
  }
  return lines.join("\n");
}

function cmdIndicators(symArg) {
  const snap = fetchRepoJson("data/indicator_alerts/latest_snapshot.json");
  if (!snap || !snap.scan_by_symbol) return "ยังไม่มีไฟล์ latest_snapshot.json";
  const symFilter = String(symArg || "").trim().toUpperCase();
  const scan = snap.scan_by_symbol;
  if (symFilter && scan[symFilter]) {
    const info = scan[symFilter];
    const lines = [
      `📈 สัญญาณรายตัว ${symFilter} (${info.bar_date} @ ${fmtPx(info.close)})`,
      `• สรุปโหวต: ${info.consensus_label} (${info.net_vote_pct >= 0 ? "+" : ""}${info.net_vote_pct}%) | L${info.long_count}/S${info.short_count}/F${info.flat_count}`,
      "",
    ];
    for (const r of info.indicators || []) {
      const side = r.signal > 0 ? "🟢LONG" : r.signal < 0 ? "🔴SHORT" : "⚪FLAT";
      const chg = r.changed ? " ★พลิกวันนี้" : "";
      lines.push(`• ${r.indicator}: ${side}${chg}`);
    }
    return lines.join("\n");
  }
  const lines = [`📡 ALINA Indicator Watcher (${String(snap.as_of_utc || "").slice(0, 10)})`, "⚠️ PAPER / OBSERVATION ONLY", ""];
  for (const [sym, info] of Object.entries(scan)) {
    lines.push(`• ${sym} (${info.bar_date} | ${fmtPx(info.close)}) [${info.consensus_label} ${info.net_vote_pct >= 0 ? "+" : ""}${info.net_vote_pct}%] L${info.long_count}/S${info.short_count}/F${info.flat_count}`);
  }
  lines.push("", "💡 พิมพ์ /ind BTC หรือ /ind GOLD เพื่อดูรายชื่อครบทั้ง 20 ตัว");
  return lines.join("\n");
}

function cmdScorecard() {
  const snap = fetchRepoJson("data/indicator_alerts/latest_snapshot.json");
  if (!snap || !snap.scorecard) return "ยังไม่มีไฟล์ scorecard";
  const sc = snap.scorecard;
  const lines = [`🎯 ผลตรวจความแม่นยำย้อนหลัง (สะสม ${sc.total_journal_entries || 0} สัญญาณ)`, "⚠️ PAPER / OBSERVATION ONLY", ""];
  for (const hk of ["1d", "5d", "21d"]) {
    const st = (sc.by_horizon || {})[hk] || {};
    const hr = st.hit_rate_pct !== null && st.hit_rate_pct !== undefined ? `${Number(st.hit_rate_pct).toFixed(1)}%` : "รอครบอายุ";
    const av = st.avg_net_ret_pct !== null && st.avg_net_ret_pct !== undefined ? fmtPct(st.avg_net_ret_pct, 2) : "—";
    lines.push(`• ระยะ ${hk}: ตรวจ ${st.n_graded || 0} (รอ ${st.n_pending || 0}) | แม่น ${hr} | เฉลี่ย ${av}`);
  }
  return lines.join("\n");
}

function cmdLeaderboard() {
  const lb = fetchRepoJson("data/indicator_alerts/historical_leaderboard.json");
  if (!lb || !lb.leaderboard) return "ยังไม่มี historical_leaderboard.json";
  const lines = [`🏆 อันดับ 80 อินดิเคเตอร์ย้อนหลัง (OOS Net Sharpe)`, `• Assets: ${(lb.assets || []).join(", ")}`, ""];
  lb.leaderboard.slice(0, 8).forEach((r, idx) => {
    lines.push(`${idx + 1}. ${r.indicator} | Sh ${r.mean_oos_sharpe >= 0 ? "+" : ""}${r.mean_oos_sharpe} | WF ${r.mean_wf_pos_pct}% | Best ${r.best_asset}(+${r.best_oos_sharpe})`);
  });
  return lines.join("\n");
}

function cmdFamous() {
  const fam = fetchRepoJson("data/indicator_alerts/famous_tv_benchmark.json");
  if (!fam || !fam.leaderboard) return "ยังไม่มี famous_tv_benchmark.json";
  const lines = ["🌟 8 อินดิเคเตอร์ดัง TradingView — ผ่าน Anti-Repaint 6 ด่าน", `• G2 Pass: ${fam.all_g2_pass ? "8/8" : "CHECK"}`, ""];
  fam.leaderboard.forEach((r, idx) => {
    lines.push(`${idx + 1}. ${r.indicator} | Sh ${r.mean_oos_sharpe >= 0 ? "+" : ""}${r.mean_oos_sharpe} | WF ${r.mean_wf_pos_pct}% | Best ${r.best_asset}(+${r.best_oos_sharpe})`);
  });
  return lines.join("\n");
}

function cmdPaper() {
  const pp = fetchRepoJson("data/indicator_alerts/paper_equity.json");
  if (!pp) return "ยังไม่มี paper_equity.json";
  const lines = [
    "💼 พอร์ตจำลอง Position-to-Flip (PAPER ONLY)",
    `• กำลังติดตาม: ${pp.n_pairs_tracked || 0} คู่ (รอเปิดแท่งถัดไป ${pp.n_pending_next_open || 0})`,
    `• ขาเปิดอยู่: ${pp.n_open_positions || 0} | ขาปิดแล้ว: ${pp.n_closed_trades || 0} (Sum ${fmtPct(pp.cum_closed_net_pct || 0)})`,
  ];
  return lines.join("\n");
}

function cmdRisk() {
  const rr = fetchRepoJson("data/risk_radar/latest.json");
  if (!rr) return "ยังไม่มี risk_radar/latest.json";
  const lines = [
    `🛡️ ALINA Risk Radar (${rr.run_date}) — MONITOR ONLY`,
    `• Overall Risk: ${rr.overall_risk_classification} | Fresh: ${rr.fresh_panels}/${rr.total_panels}`,
  ];
  for (const a of (rr.active_alerts || []).slice(0, 4)) lines.push(`• ALERT [${a.severity}] ${a.panel}: ${a.msg}`);
  return lines.join("\n");
}

function cmdHealth() {
  const hd = fetchRepoJson("data/collect/pipeline_health.json");
  if (!hd) return "ยังไม่มี pipeline_health.json";
  const ch = hd.checks || {};
  return [
    `💚 Pipeline Health: ${hd.status} (${String(hd.generated_utc || "").slice(0, 16)} UTC)`,
    `• Risk Radar: ${(ch.risk_radar || {}).fresh_panels}/${(ch.risk_radar || {}).total_panels} Fresh`,
    `• News Feeds: ${(ch.news_feeds || {}).ok}/${(ch.news_feeds || {}).total} OK`,
    `• Watcher Journal: ${(ch.indicator_watcher || {}).journal_entries} entries (dups ${(ch.indicator_watcher || {}).journal_duplicate_ids})`,
  ].join("\n");
}

function cmdStress() {
  const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json");
  if (!intel) return "ยังไม่มี intelligence_latest.json";
  const evs = (intel.stress_test || {}).events || [];
  const stops = (intel.stop_comparison || {}).assets || [];
  const lines = ["🌪️ ผลจำลองวิกฤตตลาด + Stop Loss 2×ATR (PAPER ONLY)", ""];
  for (const e of evs.slice(0, 6)) {
    const er = (e.strategies || {}).ema_ribbon || {};
    lines.push(`• ${e.event} ${e.symbol}: ถือเฉย DD -${Math.abs(Number(e.bh_max_dd_pct)).toFixed(1)}% | EMA Net ${fmtPct(er.net_ret_pct, 1)} (DD -${Math.abs(Number(er.max_dd_pct || 0)).toFixed(1)}%)`);
  }
  if (stops.length) {
    lines.push("", "🛑 เทียบไม่ใส่ Stop vs ใส่ Stop 2×ATR (OOS):");
    for (const r of stops) {
      lines.push(`• ${r.symbol}: ไม่ใส่ DD -${Math.abs(Number(r.no_stop_max_dd_pct)).toFixed(1)}% → ใส่ Stop DD -${Math.abs(Number(r.with_stop_max_dd_pct)).toFixed(1)}% (ลดขาดทุนหนักได้ ${fmtPct(r.dd_saved_pct, 1)})`);
    }
  }
  return lines.join("\n");
}

function cmdCorr() {
  const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json");
  if (!intel) return "ยังไม่มี intelligence_latest.json";
  const ca = intel.cross_asset_correlation || {};
  const pairs = ca.crowded_pairs || [];
  const lines = [`🕸 ความสัมพันธ์สินทรัพย์ ${ca.window_days || 60} วันล่าสุด`, "⚠️ PAPER / OBSERVATION ONLY", ""];
  if (!pairs.length) lines.push("✅ ยังไม่มีคู่สินทรัพย์ที่วิ่งทับซ้อนกันรุนแรง (>= 0.70)");
  else for (const p of pairs.slice(0, 6)) lines.push(`• ${p.a} ↔ ${p.b}: ${p.corr >= 0 ? "+" : ""}${Number(p.corr).toFixed(2)}`);
  return lines.join("\n");
}

function cmdLevels(symArg) {
  const sym = String(symArg || "").trim().toUpperCase();
  if (!sym) return "ระบุชื่อสินทรัพย์ด้วย เช่น /levels SPY หรือ /levels BTC";
  const rows = parseCsvRows(fetchRepoText("data/levels/levels_latest.csv"));
  const hit = rows.find((r) => String(r.instrument || "").toUpperCase() === sym);
  if (!hit) return `ไม่พบ ${sym} ใน levels_latest.csv (ลอง SPY, BTC, ETH, EURUSD, GOLD)`;
  return [
    `📐 ระดับวัดผล ${sym} (ณ ${String(hit.as_of || "").slice(0, 10)})`,
    `• Close: ${fmtPx(hit.close)} | ATR14: ${fmtPx(hit.atr14)}`,
    `• Prior Day: PDH ${fmtPx(hit.pdh)} / PDL ${fmtPx(hit.pdl)}`,
    `• Pivot: P ${fmtPx(hit.pivot)} | R1 ${fmtPx(hit.pivot_r1)} | S1 ${fmtPx(hit.pivot_s1)}`,
    `• Volume Profile POC: ${fmtPx(hit.vp_poc)}`,
  ].join("\n");
}

function cmdSize(arg) {
  const parts = String(arg || "").trim().split(/\s+/).filter(Boolean);
  const sym = (parts[0] || "BTC").toUpperCase();
  const budget = parts[1] ? Number(parts[1].replace(/,/g, "")) : 10000;
  const riskPct = parts[2] ? Number(parts[2].replace(/%/g, "")) : 1.0;
  if (!Number.isFinite(budget) || budget <= 0 || !Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 25) {
    return "รูปแบบคำสั่ง: /size [SYMBOL] [งบบาท] [ความเสี่ยง%]\nตัวอย่าง: /size BTC 10000 1 หรือ /size GOLD 20000 1.5";
  }
  let closePx = null;
  let atr14 = null;
  const rows = parseCsvRows(fetchRepoText("data/levels/levels_latest.csv"));
  const hit = rows.find((r) => String(r.instrument || "").toUpperCase() === sym);
  if (hit && Number(hit.close) > 0) {
    closePx = Number(hit.close);
    atr14 = Number(hit.atr14) > 0 ? Number(hit.atr14) : closePx * 0.02;
  } else {
    const hr = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
    const hrow = (hr.symbols || {})[sym];
    if (hrow && Number(hrow.close) > 0) {
      closePx = Number(hrow.close);
      atr14 = Number(hrow.atr14_h1) > 0 ? Number(hrow.atr14_h1) * 2.5 : closePx * 0.02;
    }
  }
  if (!closePx) return `ไม่พบข้อมูลราคาของ ${sym} (ลอง BTC, ETH, SPY, EURUSD, GOLD)`;
  const stopDist = 2.0 * atr14;
  const stopPct = (stopDist / closePx) * 100.0;
  const maxLoss = budget * (riskPct / 100.0);
  const recPos = Math.min(budget, maxLoss / Math.max(1e-6, stopPct / 100.0));
  const cashRes = Math.max(0, budget - recPos);
  return [
    `🛡️ คำนวณงบและจุดตัดขาดทุนจำลอง — ${sym}`,
    "⚠️ ใช้ศึกษาการบริหารความเสี่ยงเท่านั้น (PAPER ONLY)",
    "",
    `• งบจำลองทั้งหมด: ${Math.round(budget).toLocaleString()} บาท (ยอมเสียสูงสุด ${riskPct.toFixed(1)}% = ${Math.round(maxLoss).toLocaleString()} บาท)`,
    `• ราคาล่าสุด: ${fmtPx(closePx)} | ATR14: ${fmtPx(atr14)}`,
    `• ระยะวาง Stop Loss (2×ATR): ±${stopPct.toFixed(2)}%`,
    `  - ขาขึ้น Stop: ${fmtPx(closePx - stopDist)} | ขาลง Stop: ${fmtPx(closePx + stopDist)}`,
    `• แนะนำลงสัดส่วนไม่เกิน: ${Math.round(recPos).toLocaleString()} บาท (กันเงินสดไว้ ${Math.round(cashRes).toLocaleString()} บาท)`,
  ].join("\n");
}

function cmdRecap(arg) {
  const a = String(arg || "").trim().toLowerCase();
  const idx = fetchRepoJson("data/recaps/telegram_archive_index.json") || { entries: [] };
  const entries = idx.entries || [];
  let entry = null;
  if (!a || a === "week" || a === "weekly") entry = entries.find((e) => e.period === "weekly") || entries[0];
  else if (a === "month" || a === "monthly") entry = entries.find((e) => e.period === "monthly") || entries[0];
  else entry = entries.find((e) => String(e.key || "").toLowerCase() === a) || entries[0];
  if (!entry) return "ยังไม่มีข้อมูล Recap ใน Archive (พิมพ์ /archive เพื่อตรวจ)";
  const recap = fetchRepoJson(entry.recap_json);
  if (!recap) return `พบชุด ${entry.period} ${entry.key} (${entry.window_start} → ${entry.window_end}) · พิมพ์ /get ${entry.key} เพื่อโหลด .zip`;
  const mr = recap.market_risk || {};
  const pp = recap.paper || {};
  return [
    `${recap.hashtag || ""} #ALINA`,
    `🗂 สรุป${recap.period === "weekly" ? "รายสัปดาห์" : "รายเดือน"} ALINA Lab — ${recap.key} (${recap.window_start} → ${recap.window_end})`,
    `• ความเสี่ยงตลาด: ${mr.risk_classification || "?"} | VIX ${mr.vix ?? "?"} | Health ${mr.pipeline_health_status || "?"}`,
    `• Forward Journal: สะสม ${(recap.journal || {}).total_entries || 0} | Paper Closed ${pp.n_closed_trades || 0} (${fmtPct(pp.cum_closed_net_pct || 0)})`,
    `• ดึงไฟล์สำรองคืนได้ทันทีด้วย: /get ${recap.key}`,
  ].join("\n");
}

function cmdArchive() {
  const idx = fetchRepoJson("data/recaps/telegram_archive_index.json");
  if (!idx || !(idx.entries || []).length) return "🗄 คลัง Archive ยังว่างอยู่";
  const lines = [`🗄 คลังไฟล์สำรอง Telegram Cloud Vault (${idx.entries.length} ชุด):`];
  for (const e of idx.entries) {
    lines.push(`• [${e.period}] ${e.key} (${e.window_start} → ${e.window_end}) · ${e.zip_filename} → พิมพ์ /get ${e.key}`);
  }
  return lines.join("\n");
}

function getPropsSafe() {
  try {
    return PropertiesService.getScriptProperties();
  } catch (err) {
    return null;
  }
}

function cmdAlert(arg) {
  const parts = String(arg || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return "🔔 ตัวอย่างตั้งเตือน: /alert BTC 100000 หรือ /alert GOLD below 2550 (ดูทั้งหมด /alerts)";
  const sym = parts[0].toUpperCase();
  let dirIn = null;
  let priceTok = parts[1];
  if (parts.length >= 3) {
    const dLow = parts[1].toLowerCase();
    if (["above", "up", ">", ">=", "สูงกว่า"].includes(dLow)) dirIn = "above";
    else if (["below", "down", "<", "<=", "ต่ำกว่า"].includes(dLow)) dirIn = "below";
    priceTok = parts[2];
  }
  const target = Number(String(priceTok).replace(/,/g, ""));
  if (!Number.isFinite(target) || target <= 0) return "กรุณาระบุตัวเลขราคาที่ถูกต้อง (เช่น /alert BTC 100000)";
  const hr = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
  const curPx = ((hr.symbols || {})[sym] || {}).close;
  if (!dirIn) dirIn = curPx !== undefined && target < Number(curPx) ? "below" : "above";
  const props = getPropsSafe();
  if (!props) return "ตั้งเตือนชั่วคราวไม่สำเร็จ (ไม่พบ ScriptProperties)";
  const list = JSON.parse(props.getProperty("alina_price_alerts") || "[]");
  const maxN = list.reduce((m, x) => Math.max(m, Number(String(x.id || "A0").slice(1)) || 0), 0);
  const aid = `A${maxN + 1}`;
  list.push({ id: aid, symbol: sym, direction: dirIn, target_price: target, created_utc: new Date().toISOString() });
  props.setProperty("alina_price_alerts", JSON.stringify(list));
  return `🔔 บันทึกแจ้งเตือน [${aid}] ${sym} ${dirIn === "above" ? "ทะลุ >=" : "ต่ำกว่า <="} ${fmtPx(target)} แล้ว (ดู: /alerts | ลบ: /delalert ${aid})`;
}

function cmdAlerts() {
  const props = getPropsSafe();
  const list = props ? JSON.parse(props.getProperty("alina_price_alerts") || "[]") : [];
  if (!list.length) return "🔔 ยังไม่มีรายการเตือนราคา (ตั้งใหม่เช่น /alert BTC 100000)";
  const lines = [`🔔 รายการแจ้งเตือนราคา (${list.length} รายการ):`];
  for (const a of list.slice(-15)) lines.push(`• [${a.id}] ${a.symbol} ${a.direction === "above" ? "≥" : "≤"} ${fmtPx(a.target_price)}`);
  lines.push("• ลบ: /delalert A1 หรือ /delalert all");
  return lines.join("\n");
}

function cmdDelAlert(arg) {
  const q = String(arg || "").trim();
  const props = getPropsSafe();
  if (!q || !props) return "ระบุรหัสที่ต้องการลบ เช่น /delalert A1 หรือ /delalert all";
  const list = JSON.parse(props.getProperty("alina_price_alerts") || "[]");
  if (q.toLowerCase() === "all") {
    props.setProperty("alina_price_alerts", "[]");
    return `🗑️ ลบการแจ้งเตือนราคาทั้งหมด (${list.length} รายการ) แล้ว`;
  }
  const kept = list.filter((a) => String(a.id || "").toLowerCase() !== q.toLowerCase());
  if (kept.length === list.length) return `ไม่พบรหัส '${q}' (ดู: /alerts)`;
  props.setProperty("alina_price_alerts", JSON.stringify(kept));
  return `🗑️ ลบแจ้งเตือน [${q.toUpperCase()}] แล้ว (คงเหลือ ${kept.length} รายการ)`;
}

function cmdNote(arg) {
  const txt = String(arg || "").trim();
  if (!txt) return "📒 จดบันทึกเทรดส่วนตัว: /note BTC รอย่อค่อยดู (ดูทั้งหมด: /notes)";
  const props = getPropsSafe();
  if (!props) return "บันทึกไม่สำเร็จ (ไม่พบ ScriptProperties)";
  const notes = JSON.parse(props.getProperty("alina_trade_notes") || "[]");
  const maxN = notes.reduce((m, x) => Math.max(m, Number(String(x.id || "N0").slice(1)) || 0), 0);
  const nid = `N${maxN + 1}`;
  const parts = txt.split(/\s+/);
  const syms = { SPY: 1, BTC: 1, ETH: 1, EURUSD: 1, GOLD: 1, USDTHB: 1, NVDA: 1, AAPL: 1, TSLA: 1, SET_TH: 1 };
  const sym = parts.length >= 2 && syms[parts[0].toUpperCase()] ? parts[0].toUpperCase() : "GENERAL";
  const body = sym === "GENERAL" ? txt : txt.slice(parts[0].length).trim();
  notes.push({ id: nid, ts_utc: new Date().toISOString().slice(0, 16), symbol: sym, text: body });
  props.setProperty("alina_trade_notes", JSON.stringify(notes.slice(-100)));
  return `📒 บันทึก [${nid}] (${sym}) แล้ว: ${body.slice(0, 120)} (ดูย้อนหลัง: /notes)`;
}

function cmdNotes() {
  const props = getPropsSafe();
  const notes = props ? JSON.parse(props.getProperty("alina_trade_notes") || "[]") : [];
  if (!notes.length) return "📒 ยังไม่มีบันทึกในสมุดเทรด (เริ่มจดด้วย /note BTC ข้อความ)";
  const lines = [`📒 สมุดบันทึกเทรดล่าสุด (${notes.length}):`];
  for (const r of notes.slice(-10).reverse()) lines.push(`• [${r.id}] ${r.ts_utc} · ${r.symbol}: ${r.text}`);
  return lines.join("\n");
}

function buildChartPayload(cmdNorm) {
  const parts = cmdNorm.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  if (cmd.startsWith("/gauge")) {
    const brief = fetchRepoJson("briefs/latest.json") || {};
    const rr = fetchRepoJson("data/risk_radar/latest.json") || {};
    const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};
    const { score, zone } = computeRiskScore(brief, rr, intel);
    const blk = ((intel.blackout || {}).status || "CLEAR").replace(/_/g, " ");
    const caption = `🚦 มิเตอร์ความปลอดภัยตลาด: ${score}/100 (${zone})\n• Event Blackout: ${blk}\n• PAPER / OBSERVATION ONLY`;
    const cfg = {
      type: "radialGauge",
      data: { datasets: [{ data: [score], backgroundColor: score < 35 ? "#2ecc71" : score < 70 ? "#f59e0b" : "#ff5d5d" }] },
      options: {
        title: { display: true, text: `ALINA SAFETY GAUGE | ${blk}`, fontColor: "#e8eef6", fontSize: 18 },
        domain: [0, 100],
        trackColor: "#1f2a38",
        centerPercentage: 72,
        centerArea: { displayText: true, fontColor: "#e8eef6", fontSize: 34, text: (val) => `${val} / 100` },
      },
    };
    return { url: buildChartChartUrlSafe(cfg, 800, 500), caption };
  }

  if (cmd.startsWith("/chart")) {
    const sym = (parts[1] || "BTC").toUpperCase();
    const cache = fetchRepoJson("data/indicator_alerts/hourly_bars_cache.json") || {};
    let bars = ((cache.symbols || {})[sym] || []).slice(-45);
    if (!bars.length) {
      const yMap = { BTC: "BTC-USD", ETH: "ETH-USD", SPY: "SPY", GOLD: "GC=F", EURUSD: "EURUSD=X", USDTHB: "THB=X", NVDA: "NVDA", AAPL: "AAPL", TSLA: "TSLA", SET_TH: "^SET.BK" };
      const ySym = yMap[sym] || sym;
      try {
        const yRes = UrlFetchApp.fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?range=5d&interval=1h`, { muteHttpExceptions: true });
        if (yRes.getResponseCode() === 200) {
          const yj = JSON.parse(yRes.getContentText("UTF-8"));
          const res0 = ((yj.chart || {}).result || [])[0] || {};
          const tsL = res0.timestamp || [];
          const cls = (((res0.indicators || {}).quote || [{}])[0] || {}).close || [];
          const cutoffMs = Date.now() - 3600 * 1000;
          const tmp = [];
          for (let i = 0; i < tsL.length; i++) {
            if (cls[i] != null && Number(cls[i]) > 0 && tsL[i] * 1000 <= cutoffMs) {
              tmp.push({ t: new Date(tsL[i] * 1000).toISOString().slice(0, 16), c: Number(cls[i]) });
            }
          }
          bars = tmp.slice(-45);
        }
      } catch (err) {}
    }
    const hr = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
    const hrow = (hr.symbols || {})[sym] || {};
    if (!bars.length) return { url: null, caption: `ไม่พบกราฟสำหรับ ${sym} (ลอง BTC, ETH, SPY, EURUSD, GOLD, USDTHB, NVDA, AAPL, TSLA, SET_TH)` };
    const closes = bars.map((b) => Number(b.c));
    const labels = bars.map((b) => String(b.t || "").slice(5, 16).replace("T", " "));
    let ema = closes[0];
    const k = 2 / 21;
    const ema20 = closes.map((v) => {
      ema = v * k + ema * (1 - k);
      return Number(ema.toFixed(4));
    });
    const biasS = hrow.bias ? ` | H1: ${hrow.bias} (${hrow.net_vote_pct >= 0 ? "+" : ""}${Math.round(hrow.net_vote_pct || 0)}%)` : "";
    const caption = `🕯️ กราฟ ${sym} @ ${fmtPx(closes[closes.length - 1])}${biasS}\n• Cyan: ราคาปิด H1 | Amber: EMA20\n🌐 ดูกราฟแท่งเทียนเต็มจอ: ${WEB_DASHBOARD_URL}`;
    const cfg = {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: `${sym} Close`, data: closes, borderColor: "#4cc9f0", backgroundColor: "rgba(76,201,240,0.12)", borderWidth: 2.5, pointRadius: 0, fill: true },
          { label: "EMA20", data: ema20, borderColor: "#f59e0b", borderWidth: 2, pointRadius: 0, fill: false },
        ],
      },
      options: {
        title: { display: true, text: `ALINA ${sym} (H1 Closed Bars)${biasS}`, fontColor: "#e8eef6", fontSize: 16 },
        legend: { labels: { fontColor: "#e8eef6" } },
        scales: {
          xAxes: [{ ticks: { fontColor: "#8fa2b8", maxTicksLimit: 7 }, gridLines: { color: "#1f2a38" } }],
          yAxes: [{ position: "right", ticks: { fontColor: "#8fa2b8" }, gridLines: { color: "#1f2a38" } }],
        },
      },
    };
    return { url: buildChartChartUrlSafe(cfg, 960, 520), caption };
  }

  if (cmd.startsWith("/cone")) {
    const sym = (parts[1] || "BTC").toUpperCase();
    const cache = fetchRepoJson("data/indicator_alerts/hourly_bars_cache.json") || {};
    const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};
    const coneEntry = ((intel.price_cones || {}).assets || {})[sym];
    const bars = ((cache.symbols || {})[sym] || []).slice(-30);
    if (!coneEntry || !coneEntry.horizons) {
      return { url: null, caption: `ยังไม่มีข้อมูลกรอบราคาคาดการณ์สำหรับ ${sym} (ลอง BTC, ETH, SPY, GOLD, EURUSD)` };
    }
    const hs = coneEntry.horizons || {};
    const h1 = hs["1d"];
    const h5 = hs["5d"];
    const baseCloses = bars.length ? bars.map((b) => Number(b.c)) : [Number(coneEntry.close || 100)];
    const lastPx = Number(coneEntry.close || baseCloses[baseCloses.length - 1]);
    const baseLabels = bars.length ? bars.map((b) => String(b.t || "").slice(5, 16).replace("T", " ")) : ["Now"];
    const labels = baseLabels.concat(["+1d Cone", "+5d Cone"]);
    const nulls = new Array(Math.max(0, baseCloses.length - 1)).fill(null);
    const closeData = baseCloses.concat([null, null]);
    const hiData = nulls.concat([lastPx, h1 ? h1.high : lastPx, h5 ? h5.high : (h1 ? h1.high : lastPx)]);
    const midData = nulls.concat([lastPx, h1 ? h1.mid : lastPx, h5 ? h5.mid : (h1 ? h1.mid : lastPx)]);
    const loData = nulls.concat([lastPx, h1 ? h1.low : lastPx, h5 ? h5.low : (h1 ? h1.low : lastPx)]);
    const lines = [`📐 กรอบราคาคาดการณ์ 80% Conformal Cone — ${sym} @ ${fmtPx(lastPx)}`];
    if (h1) lines.push(`• อีก 1d: ${fmtPx(h1.low)} .. ${fmtPx(h1.high)} (กลาง ${fmtPx(h1.mid)}, คุมจริง ${h1.empirical_coverage_pct ?? "?"}%)`);
    if (h5) lines.push(`• อีก 5d: ${fmtPx(h5.low)} .. ${fmtPx(h5.high)} (กลาง ${fmtPx(h5.mid)}, คุมจริง ${h5.empirical_coverage_pct ?? "?"}%)`);
    const cfg = {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: `${sym} Close`, data: closeData, borderColor: "#4cc9f0", borderWidth: 2.5, pointRadius: 0, fill: false },
          { label: "80% High", data: hiData, borderColor: "#2ecc71", backgroundColor: "rgba(46,204,113,0.12)", borderWidth: 2, pointRadius: 3, fill: "+2" },
          { label: "Median", data: midData, borderColor: "#a78bfa", borderWidth: 2, borderDash: [4, 4], pointRadius: 3, fill: false },
          { label: "80% Low", data: loData, borderColor: "#f59e0b", borderWidth: 2, pointRadius: 3, fill: false },
        ],
      },
      options: {
        title: { display: true, text: `ALINA ${sym} 80% CONFORMAL FORECAST CONE`, fontColor: "#e8eef6", fontSize: 15 },
        legend: { labels: { fontColor: "#e8eef6" } },
        scales: {
          xAxes: [{ ticks: { fontColor: "#8fa2b8", maxTicksLimit: 7 }, gridLines: { color: "#1f2a38" } }],
          yAxes: [{ position: "right", ticks: { fontColor: "#8fa2b8" }, gridLines: { color: "#1f2a38" } }],
        },
      },
    };
    return { url: buildChartChartUrlSafe(cfg, 960, 520), caption: lines.join("\n") };
  }

  if (cmd.startsWith("/equity")) {
    const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};
    const curve = intel.oos_equity_curve_10k || {};
    const strat = curve.strategy_thb || [];
    const bh = curve.bh_thb || [];
    const dates = curve.dates || [];
    if (strat.length < 2) return { url: null, caption: "ยังไม่มีข้อมูลกราฟ Equity 10,000 บาท" };
    const step = Math.max(1, Math.ceil(strat.length / 40));
    const sSub = [];
    const bSub = [];
    const dSub = [];
    for (let i = 0; i < strat.length; i += step) {
      sSub.push(Math.round(strat[i]));
      bSub.push(Math.round(bh[i] || 10000));
      dSub.push(dates[i] || "");
    }
    const caption = `📈 พอร์ตจำลอง 10,000 บาท (${curve.symbol || "SPY"} OOS)\n• กลยุทธ์ Top5 ล่าสุด: ${sSub[sSub.length - 1].toLocaleString()} บาท vs Buy&Hold: ${bSub[bSub.length - 1].toLocaleString()} บาท\n⚠️ PAPER ONLY`;
    const cfg = {
      type: "line",
      data: {
        labels: dSub,
        datasets: [
          { label: "Top5 Strategy (THB)", data: sSub, borderColor: "#2ecc71", borderWidth: 3, pointRadius: 0, fill: false },
          { label: "Buy & Hold (THB)", data: bSub, borderColor: "#f59e0b", borderWidth: 2, pointRadius: 0, fill: false },
        ],
      },
      options: {
        title: { display: true, text: `ALINA 10,000 THB PAPER EQUITY (${curve.symbol || "SPY"} OOS)`, fontColor: "#e8eef6", fontSize: 16 },
        legend: { labels: { fontColor: "#e8eef6" } },
        scales: {
          xAxes: [{ ticks: { fontColor: "#8fa2b8", maxTicksLimit: 6 }, gridLines: { color: "#1f2a38" } }],
          yAxes: [{ position: "right", ticks: { fontColor: "#8fa2b8" }, gridLines: { color: "#1f2a38" } }],
        },
      },
    };
    return { url: buildChartChartUrlSafe(cfg, 960, 520), caption };
  }

  if (cmd.startsWith("/lbchart")) {
    const lb = fetchRepoJson("data/indicator_alerts/historical_leaderboard.json") || {};
    const top = (lb.leaderboard || []).slice(0, 10);
    if (!top.length) return { url: null, caption: "ยังไม่มีข้อมูล Leaderboard" };
    const caption = `🏆 กราฟอันดับ 10 ตัวเด่น (Mean OOS Net Sharpe)\n• #1 ${top[0].indicator}: +${top[0].mean_oos_sharpe}\n⚠️ PAPER ONLY`;
    const cfg = {
      type: "horizontalBar",
      data: {
        labels: top.map((r) => r.indicator),
        datasets: [{
          label: "OOS Sharpe",
          data: top.map((r) => r.mean_oos_sharpe),
          backgroundColor: top.map((r) => (r.mean_oos_sharpe >= 0 ? "#2ecc71" : "#ff5d5d")),
        }],
      },
      options: {
        title: { display: true, text: "ALINA TOP 10 INDICATOR LEADERBOARD (OOS SHARPE)", fontColor: "#e8eef6", fontSize: 15 },
        legend: { display: false },
        scales: {
          xAxes: [{ ticks: { fontColor: "#8fa2b8" }, gridLines: { color: "#1f2a38" } }],
          yAxes: [{ ticks: { fontColor: "#e8eef6" }, gridLines: { color: "#1f2a38" } }],
        },
      },
    };
    return { url: buildChartChartUrlSafe(cfg, 920, 540), caption };
  }

  return null;
}

function buildChartChartUrlSafe(cfg, w, h) {
  return buildQuickChartUrl(cfg, w, h);
}

function handleTextCommand(rawText) {
  const norm = normalizeCmd(rawText);
  const low = norm.toLowerCase();
  const spaceIdx = norm.indexOf(" ");
  const arg = spaceIdx >= 0 ? norm.slice(spaceIdx + 1).trim() : "";

  if (low.startsWith("/menu")) {
    return {
      text: "📋 แผงปุ่มกดลัด ALINA Market Lab (ตอบทันที 24 ชม. · 0 บาท)\n• แตะปุ่มด้านล่างข้อความนี้ หรือเปิดเว็บกราฟบนมือถือได้เลย",
      markup: MAIN_INLINE_MENU,
    };
  }
  if (low.startsWith("/web")) {
    return { text: `🌐 แดชบอร์ดกราฟมือถือ ALINA (Live 24 ชม.):\n${WEB_DASHBOARD_URL}\n• มีไฟจราจร, ภาษาคน, H1 10 สินทรัพย์, วิกฤต 2020/2022, Stop 2×ATR` };
  }
  if (low.startsWith("/simple") || low.startsWith("/eli5")) return { text: cmdSimple() };
  if (low.startsWith("/h1audit")) return { text: cmdH1Audit() };
  if (low.startsWith("/hourly") || low === "/h1") return { text: cmdHourly() };
  if (low.startsWith("/status")) return { text: cmdStatus() };
  if (low.startsWith("/consensus") || low.startsWith("/vote")) return { text: cmdConsensus() };
  if (low.startsWith("/indicators") || low.startsWith("/ind") || low.startsWith("/signals")) return { text: cmdIndicators(arg) };
  if (low.startsWith("/scorecard") || low.startsWith("/audit")) return { text: cmdScorecard() };
  if ((low.startsWith("/leaderboard") || low.startsWith("/lb")) && !low.startsWith("/lbchart")) return { text: cmdLeaderboard() };
  if (low.startsWith("/famous") || low.startsWith("/tv")) return { text: cmdFamous() };
  if (low.startsWith("/paper") || low.startsWith("/pnl")) return { text: cmdPaper() };
  if (low.startsWith("/risk")) return { text: cmdRisk() };
  if (low.startsWith("/health") || low.startsWith("/check")) return { text: cmdHealth() };
  if (low.startsWith("/stress")) return { text: cmdStress() };
  if (low.startsWith("/corr")) return { text: cmdCorr() };
  if (low.startsWith("/levels")) return { text: cmdLevels(arg) };
  if (low.startsWith("/size")) return { text: cmdSize(arg) };
  if (low.startsWith("/recap") || low.startsWith("/summary")) return { text: cmdRecap(arg) };
  if (low.startsWith("/archive") || low.startsWith("/vault")) return { text: cmdArchive() };
  if (low.startsWith("/delalert")) return { text: cmdDelAlert(arg) };
  if (low.startsWith("/alerts")) return { text: cmdAlerts() };
  if (low.startsWith("/alert")) return { text: cmdAlert(arg) };
  if (low.startsWith("/notes")) return { text: cmdNotes() };
  if (low.startsWith("/note")) return { text: cmdNote(arg) };
  if (low.startsWith("/prob") || low.startsWith("/ood")) return { text: cmdProb(arg) };
  if (low.startsWith("/debate")) return { text: cmdDebate(arg) };
  if (low.startsWith("/thai")) {
    const deriv = fetchRepoJson("api/v1/derivatives_macro.json") || {};
    const hr = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
    const tg = deriv.thai_gold_965 || {};
    const thb = ((hr.symbols || {}).USDTHB || {}).close || tg.usdthb || "?";
    const xau = ((hr.symbols || {}).GOLD || {}).close || tg.xau_usd || "?";
    const btc = (hr.symbols || {}).BTC || {};
    const fair = tg.fair_thb_per_baht || ((Number(xau) > 0 && Number(thb) > 0) ? Math.round(Number(xau) * Number(thb) * 0.47296) : "?");
    return {
      text: [
        "🇹🇭 ALINA สรุปทองไทย 96.5% & ค่าบาท",
        `• ทองคำโลก (XAU): $${fmtPx(xau)} | เงินบาท (USDTHB): ${fmtPx(thb)}`,
        `• Fair Value ทองคำแท่ง 96.5%: ฿${Number(fair || 0).toLocaleString()} / บาท`,
        `• BTC ล่าสุด: $${fmtPx(btc.close)} (${btc.bias || "?"} · 1h ${fmtPct(btc.ret_1h_pct)})`,
        `• อัปเดต: ${hr.generated_th || deriv.generated_utc || "?"}`,
      ].join("\n"),
    };
  }
  if (low.startsWith("/why")) {
    const attr = fetchRepoJson("api/v1/attribution.json");
    if (!attr || !attr.by_asset) return { text: "ยังไม่มีข้อมูลวิเคราะห์สาเหตุราคา (api/v1/attribution.json)" };
    const symU = (arg.split(/\s+/)[0] || "").toUpperCase();
    const lines = [
      "🧠 ทำไมราคาขึ้น-ลง (ระบบวิเคราะห์อัตโนมัติ ไม่พึ่ง AI)",
      `• อัปเดต: ${String(attr.updated_utc || "?").slice(0, 16)} UTC`,
      `• ภาพรวม: ${attr.market_summary_th || "-"}`,
      "",
    ];
    const syms = symU && attr.by_asset[symU] ? [symU] : ["BTC", "ETH", "GOLD", "SPY", "EURUSD"];
    for (let i = 0; i < syms.length; i++) {
      const s = syms[i];
      const a = attr.by_asset[s];
      if (!a) continue;
      lines.push(`📌 ${s} (${fmtPct(a.ret_24h_pct)} | ความมั่นใจ ${a.confidence || "?"}): ${a.quadrant_th || a.quadrant}`);
      const whyLines = a.why_3lines_th || [];
      for (let j = 0; j < Math.min(3, whyLines.length); j++) lines.push(`  • ${whyLines[j]}`);
    }
    return { text: lines.join("\n") };
  }
  if (low.startsWith("/topbots") || low.startsWith("/bots")) {
    const mode = arg.toLowerCase().includes("d1") ? "long_d1" : "short_h1";
    const bots = fetchRepoJson("api/v1/live_bots_summary.json") || {};
    const list = (((bots.modes || {})[mode] || {}).overall_leaderboard) || [];
    if (!list.length) return { text: "ยังไม่มีข้อมูลลีกบอท 80 ตัว" };
    return {
      text: [
        `🤖 Top 5 บอทเดี่ยวจาก 80 ตัว (${mode === "short_h1" ? "เทรดสั้น H1" : "ถือยาว D1"} · เริ่ม ฿10,000):`,
        ...list.slice(0, 5).map((b, i) => {
          const eq = Math.round(Number(b.avg_equity ?? b.equity_thb ?? 10000));
          const ret = b.cum_ret_pct ?? b.mean_cum_ret_pct;
          return `${i + 1}. ${b.indicator}: ${fmtPct(ret)} (฿${eq.toLocaleString()} · WR ${Number(b.win_rate_pct || 0).toFixed(0)}%)`;
        }),
        `• พิมพ์ /topbots d1 เพื่อดูถือยาว | ดูครบ 80 ตัว: ${WEB_DASHBOARD_URL}`,
      ].join("\n"),
    };
  }
  if (low.startsWith("/squads") || low.startsWith("/teams")) {
    const mode = arg.toLowerCase().includes("d1") ? "long_d1" : "short_h1";
    const bots = fetchRepoJson("api/v1/live_bots_summary.json") || {};
    const root = (((bots.modes || {})[mode] || {}).bot_squads) || {};
    const sqs = root.squads || [];
    if (!sqs.length) return { text: "ยังไม่มีข้อมูลทีมบอท 10 กลุ่ม" };
    return {
      text: [
        `🏆 ศึก 10 กลุ่มบอท (${mode === "short_h1" ? "เทรดสั้น H1" : "ถือยาว D1"} · ทุน ฿100,000):`,
        ...sqs.map((s, i) => {
          const b = s.best_mode === "vote" ? (s.vote || {}) : (s.split || {});
          const eq = Math.round(Number(b.equity_100k ?? s.equity ?? (Number(b.avg_equity || 10000) * 10)));
          const pnl = eq - 100000;
          const mLbl = s.best_mode === "vote" ? "โหวตรวม" : "แยกกระเป๋า";
          const tLbl = (s.tier === "elite" || s.squad_type === "elite") ? "คัดเก่ง" : "เดิม";
          return `${i + 1}. [${tLbl}] ${s.name_th || s.label_th || s.squad_id} [${mLbl}]: ฿${eq.toLocaleString()} (${pnl >= 0 ? "+" : "-"}฿${Math.abs(pnl).toLocaleString()} | ${fmtPct(b.cum_ret_pct ?? s.cum_ret_pct)})`;
        }),
      ].join("\n"),
    };
  }
  if (low.startsWith("/compare")) {
    const mode = arg.toLowerCase().includes("d1") ? "long_d1" : "short_h1";
    const bots = fetchRepoJson("api/v1/live_bots_summary.json") || {};
    const sqs = (((((bots.modes || {})[mode] || {}).bot_squads) || {}).squads) || [];
    if (!sqs.length) return { text: "ยังไม่มีข้อมูลกลุ่มบอทสำหรับเปรียบเทียบ" };
    const eqOf = (s) => Number(((s.best_mode === "vote" ? s.vote : s.split) || {}).equity_100k ?? s.equity ?? 100000);
    const avg = (arr) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 100000;
    const baseAvg = avg(sqs.filter((s) => (s.tier || s.squad_type) !== "elite").map(eqOf));
    const eliteAvg = avg(sqs.filter((s) => (s.tier || s.squad_type) === "elite").map(eqOf));
    return {
      text: [
        `⚖️ เปรียบเทียบกลุ่มบอท (${mode === "short_h1" ? "H1" : "D1"} · ทุน ฿100,000):`,
        `• 6 กลุ่มเดิม (เฉลี่ย): ฿${baseAvg.toLocaleString()} (${fmtPct((baseAvg / 100000 - 1) * 100)})`,
        `• 4 กลุ่มคัดตัวเก่ง (เฉลี่ย): ฿${eliteAvg.toLocaleString()} (${fmtPct((eliteAvg / 100000 - 1) * 100)})`,
        `• สรุป: ${eliteAvg >= baseAvg ? "กลุ่มคัดตัวเก่งกำลังนำกลุ่มเดิม" : "กลุ่มเดิมกำลังนำกลุ่มคัดตัวเก่ง"}`,
      ].join("\n"),
    };
  }
  if (low.startsWith("/winner")) {
    const bots = fetchRepoJson("api/v1/live_bots_summary.json") || {};
    const modes = bots.modes || {};
    if (!bots.modes) return { text: "ยังไม่มีข้อมูลลีกบอท" };
    const pick = (mk, title) => {
      const m = modes[mk] || {};
      const sq0 = ((m.bot_squads || {}).squads || [])[0];
      const bot0 = (m.overall_leaderboard || [])[0];
      const sqEq = sq0 ? Math.round(Number(((sq0.best_mode === "vote" ? sq0.vote : sq0.split) || {}).equity_100k ?? sq0.equity ?? 100000)) : 100000;
      const botEq = bot0 ? Math.round(Number(bot0.avg_equity ?? bot0.equity_thb ?? 10000)) : 10000;
      return `${title}:\n  🏆 กลุ่ม #1: ${sq0 ? (sq0.name_th || sq0.label_th) + " ฿" + sqEq.toLocaleString() : "—"}\n  🤖 บอทเดี่ยว #1: ${bot0 ? bot0.indicator + " ฿" + botEq.toLocaleString() + " (" + fmtPct(bot0.cum_ret_pct ?? bot0.mean_cum_ret_pct) + ")" : "—"}`;
    };
    return { text: `🥇 ผู้นำล่าสุด (${String(bots.updated_utc || "?").slice(0, 16)} UTC)\n\n${pick("short_h1", "⚡ เทรดสั้น H1")}\n\n${pick("long_d1", "🐢 ถือยาว D1")}` };
  }
  if (low.startsWith("/get")) return { text: "📦 กำลังส่งไฟล์ .zip จาก Telegram Cloud Vault...", sendArchiveKey: arg || "latest" };

  if (low.startsWith("/chart") || low.startsWith("/cone") || low.startsWith("/gauge") || low.startsWith("/equity") || low.startsWith("/lbchart")) {
    const ch = buildChartPayload(norm);
    return { text: ch.caption, photoUrl: ch.url };
  }
  const hasGemini = Boolean(getGeminiKey_());
  if (low === "/start" || low === "/help" || low === "help") {
    return {
      text:
        "⚡ ALINA Bot โหมด 24 ชม. (ตอบทันที 0 บาท)\n" +
        "• แตะปุ่มด้านล่าง หรือพิมพ์: /why BTC /squads /topbots /winner /debate BTC /prob /cone BTC /simple /chart BTC /gauge /equity /hourly /size BTC 10000 1 /stress /alert BTC 100000 /note ข้อความ /menu /web" +
        (hasGemini ? "\n• หรือพิมพ์ถามภาษาไทยตรงๆ เพื่อให้ Gemini AI ตอบได้เลยครับ" : ""),
    };
  }
  if (hasGemini && !low.startsWith("/")) {
    return { text: callGeminiAppsScript(norm) };
  }
  return {
    text: "🤖 โหมดตอบทันที 0 บาท — แตะปุ่มด้านล่างจอ หรือพิมพ์ /menu /why BTC /squads /topbots /debate BTC /prob /cone BTC /simple /chart BTC /gauge /hourly /size /alert /note ได้เลยครับ",
  };
}

function cmdProb(arg) {
  const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};
  const mp = (intel.meta_probability || {}).assets || {};
  const od = (intel.ood_dissimilarity || {}).assets || {};
  const symU = arg ? arg.trim().split(/\s+/)[0].toUpperCase() : "";
  const syms = symU && (mp[symU] || od[symU]) ? [symU] : Array.from(new Set(Object.keys(mp).concat(Object.keys(od))));
  if (!syms.length) return "ยังไม่มีข้อมูล Meta-Prob / DI ใน intelligence_latest.json";
  const lines = ["🎲 โอกาสถูกจริง (Meta-Prob) + 🛡️ FreqAI DI OOD Guard:", "⚠️ Walk-Forward ไม่เห็นอนาคต (PAPER ONLY)", ""];
  for (let i = 0; i < syms.length; i++) {
    const s = syms[i];
    const m = mp[s] || {};
    const d = od[s] || {};
    const wp = m.win_prob_pct != null ? Number(m.win_prob_pct).toFixed(1) + "%" : "FLAT";
    const ic = d.status === "OUTLIER_BLOCK" ? "⛔" : (d.status === "ELEVATED" ? "🟡" : "🟢");
    lines.push(`• ${s} [${m.direction || "?"}]: โอกาสถูก ${wp} (OOS ${m.baseline_hit_rate_pct ?? "?"}%, ECE ${m.ece_pct ?? "?"}%) | ${ic} DI=${d.di ?? "?"} (${d.status || "NORMAL"})`);
  }
  return lines.join("\n");
}

function cmdDebate(arg) {
  const sym = (arg ? arg.trim().split(/\s+/)[0].toUpperCase() : "BTC") || "BTC";
  const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};
  const dl = fetchRepoJson("data/indicator_alerts/latest_snapshot.json") || {};
  const hr = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
  const dr = (dl.scan_by_symbol || {})[sym] || {};
  const hrow = (hr.symbols || {})[sym] || {};
  const gr = (intel.confidence_grades || {})[sym] || {};
  const meta = ((intel.meta_probability || {}).assets || {})[sym] || {};
  const od = ((intel.ood_dissimilarity || {}).assets || {})[sym] || {};
  const cone = (((intel.price_cones || {}).assets || {})[sym] || {}).horizons || {};
  const h1 = cone["1d"] || {};
  const h5 = cone["5d"] || {};
  const blk = intel.blackout || {};
  const bias = gr.direction || hrow.bias || dr.consensus_label || "MIXED";
  const px = hrow.close ?? dr.close ?? "?";
  const oodSt = od.status || "NORMAL";
  const blkSt = blk.status || "CLEAR";
  let gate = "🟢 PASS (ผ่านเกณฑ์ความเสี่ยงเบื้องต้น)";
  if (oodSt === "OUTLIER_BLOCK" || blkSt === "RED_BLACKOUT_24H") {
    gate = "🔴 BLOCK (เบรกก่อน — ตลาดผิดปกติ/ข่าวใหญ่ 24 ชม.)";
  } else if (oodSt === "ELEVATED" || String(blkSt).startsWith("YELLOW") || (meta.win_prob_pct != null && meta.win_prob_pct < 55) || ["MIXED", "FLAT", "NEUTRAL"].indexOf(bias) >= 0) {
    gate = "🟡 CAUTION (ระวัง/ลดขนาดไม้)";
  }
  const pkt = [
    `Symbol: ${sym} @ ${px} | Bias: ${bias} (${hrow.net_vote_pct ?? dr.net_vote_pct ?? "?"}%) | Grade: ${gr.grade || "?"} (${gr.score || "?"})`,
    `Meta WinProb (5d): ${meta.win_prob_pct ?? "FLAT"}% (OOS Base=${meta.baseline_hit_rate_pct ?? "?"}%, ECE=${meta.ece_pct ?? "?"}%)`,
    `FreqAI DI: ${od.di ?? "?"} (${oodSt}) | Blackout: ${blkSt} (${blk.headline_event || "None"})`,
    h1.low ? `1d Cone: ${h1.low}..${h1.high} | 5d Cone: ${h5.low ?? "?"}..${h5.high ?? "?"}` : "",
    `Hard Gate: ${gate}`,
  ].filter(Boolean).join("\n");

  const apiKey = getGeminiKey_();
  const sys = "คุณคือคณะกรรมการวิเคราะห์เชิงปริมาณ 3 มุมมองของ ALINA Market Lab (Bull, Bear, Risk Judge) ตอบสั้น กระชับ เป็นภาษาไทย ใช้เฉพาะตัวเลขที่ให้มา ห้ามแต่งตัวเลขและห้ามแนะนำซื้อขาย";
  if (apiKey) {
    const prompt = pkt + "\n\nจงสร้างบทสรุปโต้วาที 3 ส่วนภายในการตอบเดียว:\n🐂 ฝ่าย Bull: 3 ข้อสั้นๆ\n🐻 ฝ่าย Bear: 3 ข้อสั้นๆ\n⚖️ Risk Judge: ตัดสินให้สอดคล้องกับ " + gate + " พร้อมจุดเสียทรง";
    const oneCall = callGeminiWithSys_(sys, prompt, apiKey, 750);
    if (oneCall.ok) {
      return `⚔️ Bull vs Bear Debate — ${sym} @ ${fmtPx(px)}\nโหมด: 🤖 Gemini 3-Persona Synthesis (1-Call Quota Safe) | Gate: ${gate}\n\n${oneCall.text}\n\n⚠️ PAPER / OBSERVATION ONLY`;
    }
  }
  return `⚔️ Bull vs Bear Debate — ${sym} @ ${fmtPx(px)}\nโหมด: 🧮 Deterministic Quant Debate (฿0) | Gate: ${gate}\n\n🐂 ฝ่าย Bull:\n• ทิศทางรวม ${bias} (Grade ${gr.grade || "?"} ${gr.score || "?"}/100)\n• Meta WinProb: ${meta.win_prob_pct ?? "FLAT"}% (OOS ${meta.baseline_hit_rate_pct ?? "?"}%)\n\n🐻 ฝ่าย Bear:\n• FreqAI DI: ${od.di ?? "?"} [${oodSt}] | Blackout: ${blkSt}\n• กรอบล่าง 5d: ${h5.low ? fmtPx(h5.low) : "?"}\n\n⚖️ Risk Judge:\n• ${gate}\n• PAPER / OBSERVATION ONLY`;
}

function getGeminiKey_() {
  if (typeof GEMINI_API_KEY === "string" && GEMINI_API_KEY && GEMINI_API_KEY !== "PASTE_GEMINI_KEY_OR_LEAVE_BLANK") {
    return GEMINI_API_KEY.trim();
  }
  if (typeof PropertiesService !== "undefined") {
    try {
      const pKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
      if (pKey) return pKey.trim();
    } catch (e) {}
  }
  return "";
}

function callGeminiWithSys_(sysPrompt, userPrompt, apiKey, maxTok) {
  const models = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
  let lastErr = "";
  for (let i = 0; i < models.length; i++) {
    const mdl = models[i];
    try {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/" + mdl + ":generateContent";
      const payload = {
        systemInstruction: { parts: [{ text: sysPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: maxTok || 700 },
      };
      const res = UrlFetchApp.fetch(url, {
        method: "post",
        contentType: "application/json",
        headers: { "X-goog-api-key": apiKey },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
      });
      const code = res.getResponseCode();
      const bodyText = res.getContentText();
      if (code >= 200 && code < 300) {
        const data = JSON.parse(bodyText);
        const cands = data.candidates || [];
        if (cands.length > 0 && cands[0].content && cands[0].content.parts) {
          const reply = cands[0].content.parts.map((p) => p.text || "").join("").trim();
          if (reply) return { ok: true, text: reply };
        }
      }
      lastErr = "HTTP " + code;
      if (code !== 429 && code !== 503 && code !== 500) {
        break;
      }
    } catch (err) {
      lastErr = String(err);
    }
  }
  return { ok: false, error: lastErr || "unavailable", text: "" };
}

function callGeminiAppsScript(question) {
  const apiKey = getGeminiKey_();
  if (!apiKey) {
    return "🤖 ยังไม่ได้ตั้งค่า GEMINI_API_KEY — กดปุ่มด้านล่างเพื่อดูข้อมูลทันทีได้ครับ";
  }
  const latest = fetchRepoJson("briefs/latest.json") || {};
  const intel = fetchRepoJson("data/indicator_alerts/intelligence_latest.json") || {};
  const hourly = fetchRepoJson("data/indicator_alerts/hourly_snapshot.json") || {};
  const bots = fetchRepoJson("api/v1/live_bots_summary.json") || {};
  const st = latest.state || {};
  const grades = intel.confidence_grades || {};
  const ctxLines = [];
  ctxLines.push(`Macro (${latest.as_of || latest.date || "?"}): VIX=${st.vix ?? "?"}, DIX=${st.dix ?? "?"}, GEX=${st.gex_usd_bn ?? "?"}bn, Flags=${(latest.flags || []).join("/") || "None"}`);
  if (intel.blackout && intel.blackout.thai_note) {
    ctxLines.push(`Blackout: ${intel.blackout.status || "CLEAR"} — ${intel.blackout.thai_note}`);
  }
  const gradePairs = Object.entries(grades).slice(0, 8).map(([s, g]) => `${s}:${g.direction}(${g.grade}/${g.score})`);
  if (gradePairs.length) ctxLines.push("Confidence Grades: " + gradePairs.join(", "));
  const mp = (intel.meta_probability || {}).assets || {};
  const mpPairs = Object.entries(mp).slice(0, 6).map(([s, m]) => `${s}:${m.win_prob_pct ?? "FLAT"}%`);
  if (mpPairs.length) ctxLines.push("Meta WinProb: " + mpPairs.join(", "));
  const hSyms = Object.entries(hourly.symbols || {}).slice(0, 8).map(([s, r]) => `${s}@${r.close}(${r.bias},${r.net_vote_pct ?? 0}%)`);
  if (hSyms.length) ctxLines.push(`Hourly (${hourly.generated_th || hourly.generated_utc || "?"}): ` + hSyms.join(", "));
  const topH1 = ((((bots.modes || {}).short_h1 || {}).overall_leaderboard || [])[0]);
  const topD1 = ((((bots.modes || {}).long_d1 || {}).overall_leaderboard || [])[0]);
  if (topH1 || topD1) {
    ctxLines.push(`Live Bots (${bots.updated_utc || "?"}): H1 #1=${topH1 ? topH1.indicator + " (" + topH1.cum_ret_pct + "%)" : "-"}, D1 #1=${topD1 ? topD1.indicator + " (" + topD1.cum_ret_pct + "%)" : "-"}`);
  }
  const sysPrompt =
    "คุณคือผู้ช่วย Quant ประจำ ALINA Market Lab ตอบสั้น กระชับ เข้าใจง่าย เป็นภาษาไทย " +
    "อธิบายให้คนไม่เคยเล่นหุ้นเข้าใจได้ง่าย อย่าแต่งตัวเลขเกินกว่าข้อมูลที่ให้ และเตือนความเสี่ยงสั้นๆ เสมอ\n\n" +
    (ctxLines.length ? "ข้อมูลล่าสุดของระบบ:\n" + ctxLines.join("\n") : JSON.stringify(latest).slice(0, 1500));

  const res = callGeminiWithSys_(sysPrompt, question, apiKey, 700);
  if (res.ok) return res.text;
  return "⏳ ตอนนี้เซิร์ฟเวอร์ Gemini AI กำลังหนาแน่น (" + res.error + ") ลองถามใหม่อีกครั้ง หรือกดปุ่มด้านล่างเพื่อดูข้อมูลทันทีได้ครับ";
}

function sendArchiveByKey(chatId, qKey, markup) {
  const idx = fetchRepoJson("data/recaps/telegram_archive_index.json") || { entries: [] };
  const entries = idx.entries || [];
  const q = String(qKey || "latest").trim().toLowerCase();
  let entry = null;
  if (q === "latest" || !q) entry = entries[0];
  else entry = entries.find((e) => String(e.key || "").toLowerCase() === q || String(e.period || "").toLowerCase() === q) || entries[0];
  if (!entry || !(entry.telegram && entry.telegram.file_id)) {
    tgApi("sendMessage", { chat_id: chatId, text: "ยังไม่พบ file_id ของไฟล์ .zip รอบนี้ในดัชนี Archive", reply_markup: markup });
    return;
  }
  tgApi("sendDocument", {
    chat_id: chatId,
    document: entry.telegram.file_id,
    caption: `#vault ${entry.hashtag || ""} — ALINA ${entry.period} ${entry.key}`,
    reply_markup: markup,
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return ContentService.createTextOutput("ok");
    const u = JSON.parse(e.postData.contents);
    const cb = u.callback_query;
    const msg = u.message;
    const fromCb = Boolean(cb);
    const chatId = String(cb ? ((cb.message && cb.message.chat && cb.message.chat.id) || (cb.from && cb.from.id) || "") : ((msg && msg.chat && msg.chat.id) || ""));
    const raw = String(cb ? (cb.data || "") : ((msg && msg.text) || ""));
    if (!chatId || !raw) return ContentService.createTextOutput("ok");
    if (ALLOWED_CHAT_ID && ALLOWED_CHAT_ID !== "PASTE_CHAT_ID_OR_LEAVE_BLANK" && chatId !== String(ALLOWED_CHAT_ID)) {
      return ContentService.createTextOutput("unauthorized");
    }
    if (cb && cb.id) tgApi("answerCallbackQuery", { callback_query_id: cb.id });

    const out = handleTextCommand(raw);
    const markup = out.markup || (fromCb ? QUICK_FOLLOWUP_INLINE : MAIN_REPLY_KEYBOARD);

    if (out.photoUrl) {
      const pRes = tgApi("sendPhoto", {
        chat_id: chatId,
        photo: out.photoUrl,
        caption: String(out.text || "").slice(0, 950),
        reply_markup: markup,
      });
      if (!pRes || !pRes.ok) {
        tgApi("sendMessage", { chat_id: chatId, text: out.text, reply_markup: markup });
      }
    } else if (out.sendArchiveKey) {
      sendArchiveByKey(chatId, out.sendArchiveKey, markup);
    } else {
      const text = String(out.text || "OK");
      if (text.length <= 3900) {
        tgApi("sendMessage", { chat_id: chatId, text, reply_markup: markup });
      } else {
        for (let i = 0; i < text.length; i += 3800) {
          const part = text.slice(i, i + 3800);
          tgApi("sendMessage", {
            chat_id: chatId,
            text: part,
            reply_markup: i + 3800 >= text.length ? markup : undefined,
          });
        }
      }
    }
  } catch (err) {
    Logger.log("doPost error: " + String(err));
  }
  return ContentService.createTextOutput("ok");
}

function doGet() {
  return ContentService.createTextOutput("ALINA 24/7 Telegram Webhook is running OK.");
}

/**
 * กด Run ฟังก์ชันนี้ 1 ครั้งหลัง Deploy Web app เพื่อเชื่อม Telegram ให้ตอบตลอด 24 ชม.
 */
function connectTelegramWebhook() {
  if (!BOT_TOKEN || BOT_TOKEN === "PASTE_BOT_TOKEN_HERE") throw new Error("กรุณาใส่ BOT_TOKEN ก่อน");
  if (!WEBAPP_URL || WEBAPP_URL === "PASTE_WEBAPP_URL_HERE") throw new Error("กรุณาใส่ WEBAPP_URL จากขั้นตอน Deploy ก่อน");
  const r1 = tgApi("setWebhook", { url: WEBAPP_URL, allowed_updates: ["message", "callback_query"], drop_pending_updates: false });
  const r2 = tgApi("setMyCommands", { commands: BOT_COMMANDS });
  if (ALLOWED_CHAT_ID && ALLOWED_CHAT_ID !== "PASTE_CHAT_ID_OR_LEAVE_BLANK") {
    tgApi("sendMessage", {
      chat_id: ALLOWED_CHAT_ID,
      text: "⚡ เชื่อมต่อ ALINA Bot แบบตอบทันที 24 ชม. (Google Apps Script) สำเร็จแล้ว! กดปุ่มล่างจอทดสอบได้เลย (ตอบใน ~1 วินาที)",
      reply_markup: MAIN_REPLY_KEYBOARD,
    });
  }
  Logger.log(JSON.stringify({ setWebhook: r1, setMyCommands: r2 }));
}

/**
 * ใช้เมื่ออยากยกเลิก Webhook เพื่อกลับไปใช้การ Poll บน GitHub Actions
 */
function disconnectTelegramWebhook() {
  if (!BOT_TOKEN || BOT_TOKEN === "PASTE_BOT_TOKEN_HERE") throw new Error("กรุณาใส่ BOT_TOKEN ก่อน");
  const r = tgApi("deleteWebhook", { drop_pending_updates: false });
  Logger.log(JSON.stringify(r));
}
