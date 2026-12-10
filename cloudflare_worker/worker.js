/**
 * ALINA Market Lab — 24/7 Sub-0.5s Telegram Webhook Worker for Cloudflare Workers (Free Tier, ฿0).
 * Supports ALL 25-item buttons/commands, QuickChart PNG graphs, Archive .zip replay, and GitHub Live sync.
 */
const REPO_RAW = "https://peacezila0700-lab.github.io/alina-market-lab";
const REPO_RAW_FALLBACK = "https://raw.githubusercontent.com/peacezila0700-lab/alina-market-lab/main";
const WEB_URL = "https://peacezila0700-lab.github.io/alina-market-lab/";

const BUTTON_MAP = {
  "🧸 อธิบายง่าย ๆ": "/simple",
  "🕯️ กราฟ BTC": "/chart BTC",
  "🚦 มิเตอร์เสี่ยง": "/gauge",
  "💰 คำนวณเงินลง": "/size",
  "🌐 เปิดเว็บกราฟ": "/web",
  "⏱️ อัปเดต H1": "/hourly",
  "📊 สภาวะตลาด": "/status",
  "🧭 โหวต 20 ตัว": "/consensus",
  "📈 สัญญาณวันนี้": "/ind",
  "🌟 8 ตัว TV ดัง": "/famous",
  "💼 พอร์ตจำลอง": "/paper",
  "🎯 ผลแม่นยำ": "/scorecard",
  "🏆 อันดับ 20 ตัว": "/lb",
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
    ["⏱️ อัปเดต H1", "📊 สภาวะตลาด", "🧭 โหวต 20 ตัว"],
    ["💰 คำนวณเงินลง", "🎯 ผลแม่นยำ", "🌐 เปิดเว็บกราฟ"],
    ["🗂 รีแคปสัปดาห์", "📅 รีแคปเดือน", "🗄 ดึงไฟล์ .zip"],
  ],
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: "แตะปุ่มด้านล่าง หรือพิมพ์ /why BTC /squads /compare /winner ...",
};

const MAIN_INLINE_MENU = {
  inline_keyboard: [
    [{ text: "🌐 เปิดเว็บกราฟมือถือ (Live)", url: WEB_URL }],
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
      { text: "🧭 โหวต 20 ตัว", callback_data: "cmd:/consensus" },
      { text: "🌟 8 ตัว TV ดัง", callback_data: "cmd:/famous" },
      { text: "🧪 Stress & Stop", callback_data: "cmd:/stress" },
    ],
    [
      { text: "🗂 รีแคปสัปดาห์", callback_data: "cmd:/recap week" },
      { text: "📅 รีแคปเดือน", callback_data: "cmd:/recap month" },
      { text: "📦 โหลด .zip", callback_data: "cmd:/get latest" },
    ],
    [
      { text: "📍 แนวรับ-ต้าน BTC", callback_data: "cmd:/levels BTC" },
      { text: "🛡️ Risk Radar", callback_data: "cmd:/risk" },
      { text: "💚 Health", callback_data: "cmd:/health" },
    ],
    [
      { text: "🔔 ดู Alerts", callback_data: "cmd:/alerts" },
      { text: "📒 ดู Notes", callback_data: "cmd:/notes" },
      { text: "💼 พอร์ตจำลอง", callback_data: "cmd:/paper" },
    ],
  ],
};

const QUICK_FOLLOWUP_INLINE = {
  inline_keyboard: [
    [
      { text: "🧠 ทำไมขึ้น-ลง", callback_data: "cmd:/why BTC" },
      { text: "🏆 10 กลุ่มบอท", callback_data: "cmd:/squads h1" },
      { text: "🥇 ผู้นำ H1/D1", callback_data: "cmd:/winner" },
    ],
    [
      { text: "🧸 อธิบายง่าย ๆ", callback_data: "cmd:/simple" },
      { text: "💚 Health", callback_data: "cmd:/health" },
      { text: "📋 เมนูทั้งหมด", callback_data: "cmd:/menu" },
    ],
  ],
};

function timingSafeEqualStr(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  }
  return diff === 0 && sa.length > 0;
}

function isAllowedChat(chatId, env) {
  const cid = String(chatId || "").trim();
  if (!cid) return false;
  const allowSet = new Set();
  if (env?.TELEGRAM_CHAT_ID) allowSet.add(String(env.TELEGRAM_CHAT_ID).trim());
  if (env?.ALLOWED_CHAT_IDS) {
    for (const part of String(env.ALLOWED_CHAT_IDS).split(",")) {
      const p = part.trim();
      if (p) allowSet.add(p);
    }
  }
  if (allowSet.size === 0) return true;
  return allowSet.has(cid);
}

async function checkRateLimit(chatId, env, maxPerMin = 20) {
  if (!env?.ALINA_KV) return true;
  const bucket = Math.floor(Date.now() / 60000);
  const key = `rl:${chatId}:${bucket}`;
  try {
    const cur = Number((await env.ALINA_KV.get(key)) || "0");
    if (cur >= maxPerMin) return false;
    await env.ALINA_KV.put(key, String(cur + 1), { expirationTtl: 120 });
  } catch {}
  return true;
}

async function fetchText(relPath) {
  const cb = Math.floor(Date.now() / 60000);
  for (const base of [REPO_RAW, REPO_RAW_FALLBACK]) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(`${base}/${relPath}?cb=${cb}`, {
        cf: { cacheTtl: 30 },
        signal: ctrl.signal,
      });
      if (res.ok) return await res.text();
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchJson(relPath) {
  const txt = await fetchText(relPath);
  if (!txt) return null;
  try {
    const clean = String(txt)
      .replace(/:\s*-?Infinity\b/g, ": null")
      .replace(/:\s*NaN\b/g, ": null");
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

function parseCsvRows(txt) {
  if (!txt) return [];
  const lines = String(txt).trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const hdr = lines[0].split(",").map((s) => s.trim());
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const obj = {};
    for (let j = 0; j < hdr.length; j++) obj[hdr[j]] = cols[j];
    out.push(obj);
  }
  return out;
}

async function tgPost(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  try {
    return await res.json();
  } catch {
    return { ok: false };
  }
}

function fmtPx(px) {
  if (px === null || px === undefined || px === "") return "?";
  const n = Number(px);
  if (!Number.isFinite(n)) return String(px);
  if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (Math.abs(n) >= 10) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n.toFixed(4);
}

function fmtPct(v, d = 2) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  return `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`;
}

function computeRiskScore(brief, rr, intel) {
  const st = brief?.state || {};
  let score = 20.0;
  if (typeof st.vix_percentile_all_history === "number") score += 0.25 * st.vix_percentile_all_history;
  if (typeof st.vix_slope_3m === "number" && st.vix_slope_3m > 1.0) score += 15.0;
  const orc = String(rr?.overall_risk_classification || "MODERATE").toUpperCase();
  if (orc === "HIGH") score += 20.0;
  else if (orc === "ELEVATED") score += 10.0;
  const blk = String(intel?.blackout?.status || "CLEAR");
  if (blk === "RED_BLACKOUT_24H") score += 10.0;
  else if (blk === "YELLOW_CAUTION_72H") score += 5.0;
  return { score: Math.max(0, Math.min(100, Math.round(score))), orc, blk };
}

function quickChartUrl(cfg, w = 900, h = 500) {
  return `https://quickchart.io/chart?width=${w}&height=${h}&backgroundColor=%230b0f14&c=${encodeURIComponent(JSON.stringify(cfg))}`;
}

async function handleCommand(rawCmd, env = {}) {
  const mapped = (BUTTON_MAP[String(rawCmd || "").trim()] || String(rawCmd || "").trim()).replace(/^cmd:/, "").trim();
  const low = mapped.toLowerCase();
  const sp = mapped.indexOf(" ");
  const arg = sp >= 0 ? mapped.slice(sp + 1).trim() : "";

  if (low.startsWith("/menu")) {
    return {
      text: "📋 แผงปุ่มกดลัด ALINA Market Lab (ตอบทันที <0.5 วินาที · 24 ชม.)",
      markup: MAIN_INLINE_MENU,
    };
  }
  if (low.startsWith("/web")) {
    return { text: `🌐 เว็บกราฟและสรุปภาพรวม ALINA (เปิดบนมือถือได้ตลอด):\n${WEB_URL}` };
  }
  if (low.startsWith("/simple") || low.startsWith("/eli5")) {
    const [brief, rr, hr, dl, intel] = await Promise.all([
      fetchJson("briefs/latest.json"),
      fetchJson("data/risk_radar/latest.json"),
      fetchJson("data/indicator_alerts/hourly_snapshot.json"),
      fetchJson("data/indicator_alerts/latest_snapshot.json"),
      fetchJson("data/indicator_alerts/intelligence_latest.json"),
    ]);
    const { score } = computeRiskScore(brief, rr, intel);
    const light = score < 35 ? "🟢 ตลาดค่อนข้างสงบ" : score < 70 ? "🟡 ระวังตัวปานกลาง — แกว่งแรงกว่าปกติ" : "🔴 ความเสี่ยงสูง — ตลาดผันผวน/ข่าวใหญ่";
    const lines = [
      "🧸 สรุปภาษาคนเข้าใจง่าย (Instant 24/7 <0.5 วิ)",
      "⚠️ ข้อมูลเพื่อศึกษาแนวโน้มเท่านั้น",
      "",
      `🚦 ความปลอดภัยตลาด (${score}/100): ${light}`,
      `📅 ข่าวใหญ่: ${intel?.blackout?.thai_note ?? "ตรวจสอบเหตุการณ์เศรษฐกิจล่วงหน้าแล้ว"}`,
      "",
      "🎯 สินทรัพย์หลัก:",
    ];
    for (const [sym, th] of [["GOLD", "ทองคำ"], ["BTC", "บิตคอยน์"], ["ETH", "อีเธอเรียม"], ["USDTHB", "เงินบาท"], ["SPY", "S&P500"], ["EURUSD", "ยูโร"]]) {
      const g = intel?.confidence_grades?.[sym];
      const hs = hr?.symbols?.[sym];
      const ds = dl?.scan_by_symbol?.[sym];
      if (!g && !hs && !ds) continue;
      const px = fmtPx((hs || ds || {}).close ?? "?");
      const bias = g?.direction ?? hs?.bias ?? ds?.bias ?? "MIXED";
      const dirTh = bias === "BULL" ? "โน้มขึ้น" : bias === "BEAR" ? "โน้มลง" : "ออกข้าง";
      lines.push(`• ${th} (${sym} @ ${px}): ${dirTh}${g ? ` · เกรด ${g.grade} (${g.score})` : ""}`);
    }
    const news = intel?.news_digest_th || [];
    if (news.length) {
      lines.push("", "📰 ข่าวเด่น 3 ข้อ:");
      for (const n of news.slice(0, 3)) lines.push(`• [${n.tag_th || "ข่าวตลาด"}] ${String(n.title || "").slice(0, 100)}`);
    }
    lines.push("", `🌐 เว็บกราฟเต็มจอ: ${WEB_URL}`);
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/gauge")) {
    const [brief, rr, intel] = await Promise.all([
      fetchJson("briefs/latest.json"),
      fetchJson("data/risk_radar/latest.json"),
      fetchJson("data/indicator_alerts/intelligence_latest.json"),
    ]);
    const { score, orc, blk } = computeRiskScore(brief, rr, intel);
    const blkLbl = blk.replace(/_/g, " ");
    const cfg = {
      type: "radialGauge",
      data: { datasets: [{ data: [score], backgroundColor: score < 35 ? "#2ecc71" : score < 70 ? "#f59e0b" : "#ff5d5d" }] },
      options: {
        title: { display: true, text: `ALINA SAFETY GAUGE | ${blkLbl}`, fontColor: "#e8eef6", fontSize: 18 },
        domain: [0, 100],
        trackColor: "#1f2a38",
        centerArea: { displayText: true, fontColor: "#e8eef6", fontSize: 34 },
      },
    };
    return {
      text: `🚦 มิเตอร์ความปลอดภัยตลาด: ${score}/100 (${orc}) · ${blkLbl}\n• PAPER / OBSERVATION ONLY`,
      photoUrl: quickChartUrl(cfg, 800, 500),
    };
  }

  if (low.startsWith("/chart")) {
    const sym = (arg.split(/\s+/)[0] || "BTC").toUpperCase();
    const [cache, hr] = await Promise.all([
      fetchJson("data/indicator_alerts/hourly_bars_cache.json"),
      fetchJson("data/indicator_alerts/hourly_snapshot.json"),
    ]);
    let bars = (cache?.symbols?.[sym] || []).slice(-45);
    if (!bars.length) {
      const yMap = { BTC: "BTC-USD", ETH: "ETH-USD", SPY: "SPY", GOLD: "GC=F", EURUSD: "EURUSD=X", USDTHB: "THB=X", NVDA: "NVDA", AAPL: "AAPL", TSLA: "TSLA", SET_TH: "^SET.BK" };
      try {
        const yr = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yMap[sym] || sym)}?range=5d&interval=1h`, { headers: { "User-Agent": "ALINA-Worker" } });
        if (yr.ok) {
          const yj = await yr.json();
          const res0 = yj?.chart?.result?.[0] || {};
          const tsL = res0.timestamp || [];
          const cls = res0?.indicators?.quote?.[0]?.close || [];
          const cutoff = Date.now() - 3600 * 1000;
          const tmp = [];
          for (let i = 0; i < tsL.length; i++) {
            if (cls[i] != null && Number(cls[i]) > 0 && tsL[i] * 1000 <= cutoff) {
              tmp.push({ t: new Date(tsL[i] * 1000).toISOString().slice(0, 16), c: Number(cls[i]) });
            }
          }
          bars = tmp.slice(-45);
        }
      } catch {}
    }
    if (!bars.length) return { text: `ไม่พบข้อมูลกราฟสำหรับ ${sym} (ลอง BTC, ETH, SPY, GOLD, EURUSD, USDTHB, NVDA, AAPL, TSLA, SET_TH)` };
    const closes = bars.map((b) => Number(b.c));
    const labels = bars.map((b) => String(b.t || "").slice(5, 16).replace("T", " "));
    let ema = closes[0];
    const ema20 = closes.map((v) => {
      ema = v * (2 / 21) + ema * (1 - 2 / 21);
      return Number(ema.toFixed(4));
    });
    const hrow = hr?.symbols?.[sym] || {};
    const biasS = hrow.bias ? ` | H1: ${hrow.bias} (${Math.round(hrow.net_vote_pct || 0)}%)` : "";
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
        title: { display: true, text: `ALINA ${sym} (H1 Closed)${biasS}`, fontColor: "#e8eef6", fontSize: 16 },
        legend: { labels: { fontColor: "#e8eef6" } },
        scales: {
          xAxes: [{ ticks: { fontColor: "#8fa2b8", maxTicksLimit: 7 }, gridLines: { color: "#1f2a38" } }],
          yAxes: [{ position: "right", ticks: { fontColor: "#8fa2b8" }, gridLines: { color: "#1f2a38" } }],
        },
      },
    };
    return {
      text: `🕯️ กราฟ ${sym} @ ${fmtPx(closes[closes.length - 1])}${biasS}\n🌐 ดูแท่งเทียนเต็มจอ: ${WEB_URL}`,
      photoUrl: quickChartUrl(cfg, 960, 520),
    };
  }

  if (low.startsWith("/equity")) {
    const intel = await fetchJson("data/indicator_alerts/intelligence_latest.json");
    const curve = intel?.oos_equity_curve_10k;
    if (!curve?.strategy_thb?.length) return { text: "ยังไม่มีข้อมูลกราฟ Equity" };
    const step = Math.max(1, Math.ceil(curve.strategy_thb.length / 40));
    const sSub = [], bSub = [], dSub = [];
    for (let i = 0; i < curve.strategy_thb.length; i += step) {
      sSub.push(Math.round(curve.strategy_thb[i]));
      bSub.push(Math.round(curve.bh_thb?.[i] ?? 10000));
      dSub.push(curve.dates?.[i] ?? "");
    }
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
        title: { display: true, text: `ALINA 10,000 THB OOS EQUITY (${curve.symbol || "SPY"})`, fontColor: "#e8eef6", fontSize: 16 },
        legend: { labels: { fontColor: "#e8eef6" } },
        scales: { xAxes: [{ ticks: { fontColor: "#8fa2b8", maxTicksLimit: 6 } }], yAxes: [{ position: "right", ticks: { fontColor: "#8fa2b8" } }] },
      },
    };
    return {
      text: `📈 พอร์ต 10,000 บาท (${curve.symbol}): กลยุทธ์ ${sSub[sSub.length - 1].toLocaleString()}฿ vs B&H ${bSub[bSub.length - 1].toLocaleString()}฿`,
      photoUrl: quickChartUrl(cfg, 960, 520),
    };
  }

  if (low.startsWith("/lbchart")) {
    const lb = await fetchJson("data/indicator_alerts/historical_leaderboard.json");
    const top = (lb?.leaderboard || []).slice(0, 10);
    if (!top.length) return { text: "ยังไม่มี historical_leaderboard.json" };
    const cfg = {
      type: "horizontalBar",
      data: {
        labels: top.map((r) => r.indicator),
        datasets: [{ data: top.map((r) => r.mean_oos_sharpe), backgroundColor: top.map((r) => (r.mean_oos_sharpe >= 0 ? "#2ecc71" : "#ff5d5d")) }],
      },
      options: {
        title: { display: true, text: "ALINA TOP 10 INDICATOR LEADERBOARD (OOS SHARPE)", fontColor: "#e8eef6", fontSize: 15 },
        legend: { display: false },
      },
    };
    return { text: `🏆 อันดับ Top 10 Indicator | #1 ${top[0].indicator} (+${top[0].mean_oos_sharpe})`, photoUrl: quickChartUrl(cfg, 920, 540) };
  }

  if (low.startsWith("/hourly") || low === "/h1") {
    const hr = await fetchJson("data/indicator_alerts/hourly_snapshot.json");
    if (!hr?.symbols) return { text: "ยังไม่มีข้อมูล H1" };
    const lines = [`⏱️ Hourly H1 ล่าสุด (${hr.generated_th})`, ""];
    for (const [sym, s] of Object.entries(hr.symbols)) {
      lines.push(`• ${sym} @ ${fmtPx(s.close)} (${fmtPct(s.ret_1h_pct)}) | ${s.bias} (${Math.round(s.net_vote_pct)}%)`);
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/h1audit")) {
    const hr = await fetchJson("data/indicator_alerts/hourly_snapshot.json");
    const sc = hr?.h1_scorecard || {};
    const lines = [`⏱️ H1 Forward Self-Audit (${hr?.generated_th || "?"})`, `• สะสม: ${sc.total_entries || 0} สัญญาณ`];
    for (const hk of ["1h", "4h", "24h"]) {
      const st = sc.by_horizon?.[hk] || {};
      lines.push(`• ${hk}: ตรวจ ${st.n_graded || 0} (รอ ${st.n_pending || 0}) | แม่น ${st.hit_rate_pct ?? "รอครบ"}%`);
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/status")) {
    const b = await fetchJson("briefs/latest.json");
    const st = b?.state || {};
    return {
      text: `📊 สภาวะตลาด ณ ${b?.as_of || "?"}\n• VIX: ${st.vix} (pct ${st.vix_percentile_all_history}) | Slope3m: ${st.vix_slope_3m}\n• DIX: ${st.dix} | GEX: ${st.gex_usd_bn} bn\n• ธงเตือน: ${(b?.flags || []).join(" / ") || "ไม่มี"}`,
    };
  }

  if (low.startsWith("/consensus")) {
    const dl = await fetchJson("data/indicator_alerts/latest_snapshot.json");
    if (!dl?.scan_by_symbol) return { text: "ยังไม่มี latest_snapshot.json" };
    const lines = [`🧭 โหวต 20 อินดิเคเตอร์ (${String(dl.as_of_utc || "").slice(0, 10)}):`];
    for (const [sym, r] of Object.entries(dl.scan_by_symbol)) {
      lines.push(`• ${sym} @ ${fmtPx(r.close)}: ${r.consensus_label} (${r.net_vote_pct >= 0 ? "+" : ""}${r.net_vote_pct}%) [L${r.long_count}/S${r.short_count}/F${r.flat_count}]`);
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/ind")) {
    const sym = arg.split(/\s+/)[0]?.toUpperCase();
    const dl = await fetchJson("data/indicator_alerts/latest_snapshot.json");
    if (!dl?.scan_by_symbol) return { text: "ยังไม่มี latest_snapshot.json" };
    if (sym && dl.scan_by_symbol[sym]) {
      const r = dl.scan_by_symbol[sym];
      const lines = [`📈 สัญญาณรายตัว ${sym} (${r.bar_date} @ ${fmtPx(r.close)}): ${r.consensus_label} (${r.net_vote_pct}%)`, ""];
      for (const x of r.indicators || []) lines.push(`• ${x.indicator}: ${x.signal > 0 ? "🟢LONG" : x.signal < 0 ? "🔴SHORT" : "⚪FLAT"}${x.changed ? " ★" : ""}`);
      return { text: lines.join("\n") };
    }
    const lines = ["📈 สัญญาณล่าสุด (พิมพ์ /ind BTC เพื่อดูทั้ง 20 ตัว):"];
    for (const [s, r] of Object.entries(dl.scan_by_symbol)) lines.push(`• ${s}: ${r.consensus_label} (${r.net_vote_pct}%) @ ${fmtPx(r.close)}`);
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/famous")) {
    const fam = await fetchJson("data/indicator_alerts/famous_tv_benchmark.json");
    if (!fam?.leaderboard) return { text: "ยังไม่มี famous_tv_benchmark.json" };
    return { text: ["🌟 8 อินดิเคเตอร์ดัง TradingView:", ...fam.leaderboard.map((r, i) => `${i + 1}. ${r.indicator}: Sh ${r.mean_oos_sharpe >= 0 ? "+" : ""}${r.mean_oos_sharpe} (${r.best_asset})`)].join("\n") };
  }

  if (low.startsWith("/lb")) {
    const lb = await fetchJson("data/indicator_alerts/historical_leaderboard.json");
    if (!lb?.leaderboard) return { text: "ยังไม่มี historical_leaderboard.json" };
    return { text: ["🏆 Top 8 Indicator (OOS Sharpe):", ...lb.leaderboard.slice(0, 8).map((r, i) => `${i + 1}. ${r.indicator}: Sh +${r.mean_oos_sharpe} (${r.best_asset})`)].join("\n") };
  }

  if (low.startsWith("/paper")) {
    const pp = await fetchJson("data/indicator_alerts/paper_equity.json");
    return { text: pp ? `💼 พอร์ตจำลอง: กำลังติดตาม ${pp.n_pairs_tracked} คู่ | Open ${pp.n_open_positions} | Closed ${pp.n_closed_trades} (${fmtPct(pp.cum_closed_net_pct)})` : "ยังไม่มี paper_equity.json" };
  }

  if (low.startsWith("/scorecard")) {
    const dl = await fetchJson("data/indicator_alerts/latest_snapshot.json");
    const sc = dl?.scorecard;
    if (!sc) return { text: "ยังไม่มี scorecard" };
    return { text: ["🎯 ผลแม่นยำย้อนหลัง:", ...["1d", "5d", "21d"].map((h) => `• ${h}: ตรวจ ${sc.by_horizon?.[h]?.n_graded ?? 0} / รอ ${sc.by_horizon?.[h]?.n_pending ?? 0} | แม่น ${sc.by_horizon?.[h]?.hit_rate_pct ?? "รอครบ"}%`)].join("\n") };
  }

  if (low.startsWith("/risk")) {
    const rr = await fetchJson("data/risk_radar/latest.json");
    return { text: rr ? `🛡️ Risk Radar (${rr.run_date}): ${rr.overall_risk_classification} (${rr.fresh_panels}/${rr.total_panels} Fresh)\n` + (rr.active_alerts || []).map((a) => `• [${a.severity}] ${a.msg}`).join("\n") : "ไม่มีข้อมูล Risk Radar" };
  }

  if (low.startsWith("/health")) {
    const [sysH, hd, ov] = await Promise.all([
      fetchJson("api/v1/system_health.json"),
      fetchJson("data/collect/pipeline_health.json"),
      fetchJson("api/v1/overview.json"),
    ]);
    const st = sysH?.overall_status || hd?.status || "UNKNOWN";
    const icon = st === "GREEN" || st === "HEALTHY" ? "🟢" : st === "YELLOW" ? "🟡" : "🔴";
    const lastUtc = ov?.generated_utc || sysH?.last_run_utc || hd?.generated_utc || "?";
    let ageMin = "?";
    if (lastUtc && lastUtc !== "?") {
      const ms = Date.now() - Date.parse(lastUtc);
      if (Number.isFinite(ms)) ageMin = `${Math.max(0, Math.round(ms / 60000))} นาทีที่แล้ว`;
    }
    const lines = [
      `${icon} ALINA System Health: ${st}`,
      `• อัปเดตล่าสุด: ${String(lastUtc).slice(0, 16)} UTC (${ageMin})`,
    ];
    const mods = sysH?.modules || {};
    const badMods = Object.entries(mods).filter(([, v]) => String(v?.status || "").toUpperCase() !== "GREEN");
    if (badMods.length) {
      lines.push("• โมดูลที่ควรตรวจ:");
      for (const [k, v] of badMods.slice(0, 5)) lines.push(`  - ${k}: ${v.status} (${v.detail || ""})`);
    } else if (Object.keys(mods).length) {
      lines.push(`• โมดูลทั้งหมด ${Object.keys(mods).length} ตัวทำงานปกติ (GREEN)`);
    }
    if (env?.ALINA_KV) {
      try {
        const lastPing = await env.ALINA_KV.get("dms_last_hourly");
        if (lastPing) lines.push(`• Dead Man's Switch ping ล่าสุด: ${String(lastPing).slice(0, 16)} UTC`);
      } catch {}
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/stress")) {
    const intel = await fetchJson("data/indicator_alerts/intelligence_latest.json");
    if (!intel) return { text: "ยังไม่มี intelligence_latest.json" };
    const evs = intel?.stress_test?.events || [];
    const st = intel?.stop_comparison?.assets || [];
    const lines = ["🌪️ ผลจำลองวิกฤตตลาด + Stop Loss 2×ATR (PAPER ONLY)", ""];
    for (const e of evs.slice(0, 6)) {
      const top5 = e?.strategies?.Top5_Consensus || e?.strategies?.ema_ribbon || {};
      lines.push(`• ${e.event} ${e.symbol}: ถือเฉย DD -${Math.abs(Number(e.bh_max_dd_pct || 0)).toFixed(1)}% | Top5 Net ${fmtPct(top5.net_ret_pct, 1)} (DD -${Math.abs(Number(top5.max_dd_pct || 0)).toFixed(1)}%)`);
    }
    if (st.length) {
      lines.push("", "🛑 เทียบไม่ใส่ Stop vs ใส่ Stop 2×ATR (OOS):");
      for (const r of st) {
        lines.push(`• ${r.symbol}: ไม่ใส่ DD -${Math.abs(r.no_stop_max_dd_pct).toFixed(1)}% → ใส่ Stop DD -${Math.abs(r.with_stop_max_dd_pct).toFixed(1)}% (ลดขาดทุนหนักได้ ${fmtPct(r.dd_saved_pct, 1)})`);
      }
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/corr")) {
    const intel = await fetchJson("data/indicator_alerts/intelligence_latest.json");
    const pairs = intel?.cross_asset_correlation?.crowded_pairs || [];
    return { text: pairs.length ? "🕸 คู่วิ่งทับซ้อนสูง:\n" + pairs.map((p) => `• ${p.a} ↔ ${p.b}: ${p.corr}`).join("\n") : "✅ ไม่มีคู่สินทรัพย์ซ้อนทับรุนแรง" };
  }

  if (low.startsWith("/levels")) {
    const sym = (arg.split(/\s+/)[0] || "BTC").toUpperCase();
    const rows = parseCsvRows(await fetchText("data/levels/levels_latest.csv"));
    const hit = rows.find((r) => String(r.instrument || "").toUpperCase() === sym)
      || rows.find((r) => String(r.instrument || "").toUpperCase().startsWith(sym));
    if (!hit) return { text: `ไม่พบ ${sym} ใน levels_latest.csv (ลอง SPY, BTC, ETH, EURUSD, GOLD)` };
    return {
      text: [
        `📐 ระดับวัดผล ${hit.instrument || sym} (ณ ${String(hit.as_of || "").slice(0, 10)})`,
        `• Close: ${fmtPx(hit.close)} | ATR14: ${fmtPx(hit.atr14)}`,
        `• Prior Day: PDH ${fmtPx(hit.pdh)} / PDL ${fmtPx(hit.pdl)}`,
        `• Pivot: P ${fmtPx(hit.pivot)} | R1 ${fmtPx(hit.pivot_r1)} | S1 ${fmtPx(hit.pivot_s1)}`,
        `• Volume Profile POC: ${fmtPx(hit.vp_poc)} (52W ${fmtPx(hit.y52_lo)}–${fmtPx(hit.y52_hi)})`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/size")) {
    const p = arg.split(/\s+/).filter(Boolean);
    const sym = (p[0] || "BTC").toUpperCase();
    const budget = Number((p[1] || "10000").replace(/,/g, ""));
    const riskPct = Number((p[2] || "1").replace(/%/g, ""));
    if (!Number.isFinite(budget) || budget <= 0 || !Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 25) {
      return { text: "รูปแบบ: /size [SYMBOL] [งบบาท] [ความเสี่ยง%]\nตัวอย่าง: /size BTC 10000 1" };
    }
    let closePx = null;
    let atr14 = null;
    const rows = parseCsvRows(await fetchText("data/levels/levels_latest.csv"));
    const hit = rows.find((r) => String(r.instrument || "").toUpperCase() === sym);
    if (hit && Number(hit.close) > 0) {
      closePx = Number(hit.close);
      atr14 = Number(hit.atr14) > 0 ? Number(hit.atr14) : closePx * 0.02;
    } else {
      const [hr, dl] = await Promise.all([
        fetchJson("data/indicator_alerts/hourly_snapshot.json"),
        fetchJson("data/indicator_alerts/latest_snapshot.json"),
      ]);
      const h = hr?.symbols?.[sym];
      const d = dl?.scan_by_symbol?.[sym];
      if (h && Number(h.close) > 0) {
        closePx = Number(h.close);
        atr14 = Number(h.atr14_h1) > 0 ? Number(h.atr14_h1) * 2.5 : closePx * 0.02;
      } else if (d && Number(d.close) > 0) {
        closePx = Number(d.close);
        atr14 = closePx * 0.02;
      }
    }
    if (!closePx) return { text: `ไม่พบข้อมูลราคาของ ${sym} (ลอง BTC, ETH, SPY, EURUSD, GOLD)` };
    const stopDist = 2.0 * atr14;
    const stopPct = (stopDist / closePx) * 100.0;
    const maxLoss = budget * (riskPct / 100.0);
    const rec = Math.min(budget, maxLoss / Math.max(1e-6, stopPct / 100.0));
    const cashRes = Math.max(0, budget - rec);
    return {
      text: [
        `🛡️ คำนวณงบและจุดตัดขาดทุนจำลอง — ${sym}`,
        "⚠️ ใช้ศึกษาการบริหารความเสี่ยงเท่านั้น (PAPER ONLY)",
        "",
        `• งบจำลองทั้งหมด: ${Math.round(budget).toLocaleString()} บาท (ยอมเสียสูงสุด ${riskPct.toFixed(1)}% = ${Math.round(maxLoss).toLocaleString()} บาท)`,
        `• ราคาล่าสุด: ${fmtPx(closePx)} | ATR14: ${fmtPx(atr14)}`,
        `• ระยะวาง Stop Loss (2×ATR): ±${stopPct.toFixed(2)}% (ขึ้น ${fmtPx(closePx - stopDist)} / ลง ${fmtPx(closePx + stopDist)})`,
        `• แนะนำลงสัดส่วนไม่เกิน: ${Math.round(rec).toLocaleString()} บาท (กันเงินสด ${Math.round(cashRes).toLocaleString()} บาท)`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/prob") || low.startsWith("/ood")) {
    const intel = await fetchJson("data/indicator_alerts/intelligence_latest.json");
    const mp = intel?.meta_probability?.assets || {};
    const od = intel?.ood_dissimilarity?.assets || {};
    const symU = arg ? arg.split(/\s+/)[0].toUpperCase() : "";
    const syms = symU && (mp[symU] || od[symU]) ? [symU] : Array.from(new Set([...Object.keys(mp), ...Object.keys(od)]));
    if (!syms.length) return { text: "ยังไม่มีข้อมูล Meta-Prob / DI ใน intelligence_latest.json" };
    const lines = ["🎲 โอกาสถูกจริง (Meta-Prob) + 🛡️ FreqAI DI OOD Guard:", "⚠️ Walk-Forward ไม่เห็นอนาคต (PAPER ONLY)", ""];
    for (const s of syms) {
      const m = mp[s] || {}, d = od[s] || {};
      const wp = m.win_prob_pct != null ? `${Number(m.win_prob_pct).toFixed(1)}%` : "FLAT";
      const ic = d.status === "OUTLIER_BLOCK" ? "⛔" : d.status === "ELEVATED" ? "🟡" : "🟢";
      lines.push(`• ${s} [${m.direction || "?"}]: โอกาสถูก ${wp} (OOS ${m.baseline_hit_rate_pct ?? "?"}%, ECE ${m.ece_pct ?? "?"}%) | ${ic} DI=${d.di ?? "?"} (${d.status || "NORMAL"})`);
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/cone")) {
    const sym = (arg.split(/\s+/)[0] || "BTC").toUpperCase();
    const [cache, intel] = await Promise.all([
      fetchJson("data/indicator_alerts/hourly_bars_cache.json"),
      fetchJson("data/indicator_alerts/intelligence_latest.json"),
    ]);
    const ce = intel?.price_cones?.assets?.[sym];
    if (!ce?.horizons) return { text: `ยังไม่มีข้อมูลกรอบราคาคาดการณ์สำหรับ ${sym} (ลอง BTC, ETH, SPY, GOLD, EURUSD)` };
    const h1 = ce.horizons["1d"], h5 = ce.horizons["5d"];
    const bars = (cache?.symbols?.[sym] || []).slice(-30);
    const baseC = bars.length ? bars.map((b) => Number(b.c)) : [Number(ce.close || 100)];
    const lastPx = Number(ce.close || baseC[baseC.length - 1]);
    const labels = (bars.length ? bars.map((b) => String(b.t || "").slice(5, 16).replace("T", " ")) : ["Now"]).concat(["+1d Cone", "+5d Cone"]);
    const nulls = new Array(Math.max(0, baseC.length - 1)).fill(null);
    const cfg = {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: `${sym} Close`, data: baseC.concat([null, null]), borderColor: "#4cc9f0", borderWidth: 2.5, pointRadius: 0, fill: false },
          { label: "80% High", data: nulls.concat([lastPx, h1?.high ?? lastPx, h5?.high ?? lastPx]), borderColor: "#2ecc71", backgroundColor: "rgba(46,204,113,0.12)", borderWidth: 2, pointRadius: 3, fill: "+2" },
          { label: "Median", data: nulls.concat([lastPx, h1?.mid ?? lastPx, h5?.mid ?? lastPx]), borderColor: "#a78bfa", borderWidth: 2, borderDash: [4, 4], pointRadius: 3, fill: false },
          { label: "80% Low", data: nulls.concat([lastPx, h1?.low ?? lastPx, h5?.low ?? lastPx]), borderColor: "#f59e0b", borderWidth: 2, pointRadius: 3, fill: false },
        ],
      },
      options: {
        title: { display: true, text: `ALINA ${sym} 80% CONFORMAL FORECAST CONE`, fontColor: "#e8eef6", fontSize: 15 },
        legend: { labels: { fontColor: "#e8eef6" } },
        scales: { xAxes: [{ ticks: { fontColor: "#8fa2b8", maxTicksLimit: 7 }, gridLines: { color: "#1f2a38" } }], yAxes: [{ position: "right", ticks: { fontColor: "#8fa2b8" }, gridLines: { color: "#1f2a38" } }] },
      },
    };
    const cap = [`📐 กรอบราคาคาดการณ์ 80% Conformal Cone — ${sym} @ ${fmtPx(lastPx)}`];
    if (h1) cap.push(`• อีก 1d: ${fmtPx(h1.low)} .. ${fmtPx(h1.high)} (กลาง ${fmtPx(h1.mid)}, คุมจริง ${h1.empirical_coverage_pct ?? "?"}%)`);
    if (h5) cap.push(`• อีก 5d: ${fmtPx(h5.low)} .. ${fmtPx(h5.high)} (กลาง ${fmtPx(h5.mid)}, คุมจริง ${h5.empirical_coverage_pct ?? "?"}%)`);
    return { text: cap.join("\n"), photoUrl: quickChartUrl(cfg, 960, 520) };
  }

  if (low.startsWith("/debate")) {
    const sym = (arg.split(/\s+/)[0] || "BTC").toUpperCase();
    return { text: await runDebateWorker(sym, env?.GEMINI_API_KEY || "") };
  }

  if (low.startsWith("/recap") || low.startsWith("/summary")) {
    const a = String(arg || "").trim().toLowerCase();
    const idx = await fetchJson("data/recaps/telegram_archive_index.json");
    const entries = idx?.entries || [];
    if (!entries.length) return { text: "ยังไม่มีข้อมูล Recap ใน Archive (พิมพ์ /archive เพื่อตรวจ)" };
    let entry = null;
    if (!a || a === "week" || a === "weekly") entry = entries.find((e) => e.period === "weekly") || entries[0];
    else if (a === "month" || a === "monthly") entry = entries.find((e) => e.period === "monthly") || entries[0];
    else entry = entries.find((e) => String(e.key || "").toLowerCase() === a) || entries[0];
    const recap = entry?.recap_json ? await fetchJson(entry.recap_json) : null;
    if (!recap) {
      return { text: `พบชุด ${entry.period} ${entry.key} (${entry.window_start || "?"} → ${entry.window_end || "?"}) · พิมพ์ /get ${entry.key} เพื่อโหลด .zip` };
    }
    const mr = recap.market_risk || {};
    const pp = recap.paper || {};
    return {
      text: [
        `${recap.hashtag || ""} #ALINA`,
        `🗂 สรุป${recap.period === "weekly" ? "รายสัปดาห์" : "รายเดือน"} ALINA Lab — ${recap.key} (${recap.window_start} → ${recap.window_end})`,
        `• ความเสี่ยงตลาด: ${mr.risk_classification || "?"} | VIX ${mr.vix ?? "?"} | Health ${mr.pipeline_health_status || "?"}`,
        `• Forward Journal: สะสม ${(recap.journal || {}).total_entries || 0} | Paper Closed ${pp.n_closed_trades || 0} (${fmtPct(pp.cum_closed_net_pct || 0)})`,
        `• ดึงไฟล์สำรองคืนได้ทันทีด้วย: /get ${recap.key}`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/archive") || low.startsWith("/vault")) {
    const idx = await fetchJson("data/recaps/telegram_archive_index.json");
    const entries = idx?.entries || [];
    return { text: entries.length ? [`🗄 คลังไฟล์สำรอง Telegram Cloud Vault (${entries.length} ชุด):`, ...entries.map((e) => `• [${e.period}] ${e.key} (${e.window_start || "?"} → ${e.window_end || "?"}) · ${e.zip_filename || ".zip"} → พิมพ์ /get ${e.key}`)].join("\n") : "🗄 คลัง Archive ยังว่างอยู่" };
  }

  if (low.startsWith("/delalert")) {
    const q = String(arg || "").trim();
    if (!env?.ALINA_KV) return { text: "🔔 ฟีเจอร์ Alerts บน Cloudflare Worker ต้องผูก KV (ALINA_KV) หรือใช้ Alerts บนเว็บแอป Pro v5:\n" + WEB_URL };
    if (!q) return { text: "ระบุรหัสที่ต้องการลบ เช่น /delalert A1 หรือ /delalert all" };
    const list = JSON.parse((await env.ALINA_KV.get("alina_price_alerts")) || "[]");
    if (q.toLowerCase() === "all") {
      await env.ALINA_KV.put("alina_price_alerts", "[]");
      return { text: `🗑️ ลบการแจ้งเตือนราคาทั้งหมด (${list.length} รายการ) แล้ว` };
    }
    const kept = list.filter((a) => String(a.id || "").toLowerCase() !== q.toLowerCase());
    if (kept.length === list.length) return { text: `ไม่พบรหัส '${q}' (ดู: /alerts)` };
    await env.ALINA_KV.put("alina_price_alerts", JSON.stringify(kept));
    return { text: `🗑️ ลบแจ้งเตือน [${q.toUpperCase()}] แล้ว (คงเหลือ ${kept.length} รายการ)` };
  }

  if (low.startsWith("/alerts")) {
    if (!env?.ALINA_KV) return { text: "🔔 ตั้งและดู Alerts แบบส่วนตัวได้ทันทีบนแท็บ 🚀 โปร v5 → จิตวิทยา & แจ้งเตือน หรือเชื่อม ALINA_KV บน Worker:\n" + WEB_URL };
    const list = JSON.parse((await env.ALINA_KV.get("alina_price_alerts")) || "[]");
    if (!list.length) return { text: "🔔 ยังไม่มีรายการเตือนราคา (ตั้งใหม่เช่น /alert BTC 100000)" };
    return { text: [`🔔 รายการแจ้งเตือนราคา (${list.length} รายการ):`, ...list.slice(-15).map((a) => `• [${a.id}] ${a.symbol} ${a.direction === "above" ? "≥" : "≤"} ${fmtPx(a.target_price)}`), "• ลบ: /delalert A1 หรือ /delalert all"].join("\n") };
  }

  if (low.startsWith("/alert")) {
    if (!env?.ALINA_KV) return { text: "🔔 ตั้ง Price Alert แบบ 24/7 ได้บนแท็บ 🚀 โปร v5 (เว็บแอป) หรือผูก KV namespace ชื่อ ALINA_KV ใน Cloudflare Worker:\n" + WEB_URL };
    const parts = String(arg || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return { text: "🔔 ตัวอย่างตั้งเตือน: /alert BTC 100000 หรือ /alert GOLD below 2550 (ดูทั้งหมด /alerts)" };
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
    if (!Number.isFinite(target) || target <= 0) return { text: "กรุณาระบุตัวเลขราคาที่ถูกต้อง (เช่น /alert BTC 100000)" };
    if (!dirIn) {
      const hr = await fetchJson("data/indicator_alerts/hourly_snapshot.json");
      const curPx = hr?.symbols?.[sym]?.close;
      dirIn = curPx !== undefined && target < Number(curPx) ? "below" : "above";
    }
    const list = JSON.parse((await env.ALINA_KV.get("alina_price_alerts")) || "[]");
    const maxN = list.reduce((m, x) => Math.max(m, Number(String(x.id || "A0").slice(1)) || 0), 0);
    const aid = `A${maxN + 1}`;
    list.push({ id: aid, symbol: sym, direction: dirIn, target_price: target, created_utc: new Date().toISOString() });
    await env.ALINA_KV.put("alina_price_alerts", JSON.stringify(list));
    return { text: `🔔 บันทึกแจ้งเตือน [${aid}] ${sym} ${dirIn === "above" ? "ทะลุ >=" : "ต่ำกว่า <="} ${fmtPx(target)} แล้ว` };
  }

  if (low.startsWith("/notes")) {
    if (!env?.ALINA_KV) return { text: "📒 จดสมุดเทรดและบันทึกจิตวิทยาได้ฟรีทันทีในเว็บแอปแท็บ 🚀 โปร v5 (หรือผูก ALINA_KV ใน Worker):\n" + WEB_URL };
    const notes = JSON.parse((await env.ALINA_KV.get("alina_trade_notes")) || "[]");
    if (!notes.length) return { text: "📒 ยังไม่มีบันทึกในสมุดเทรด (เริ่มจดด้วย /note BTC ข้อความ)" };
    return { text: [`📒 สมุดบันทึกเทรดล่าสุด (${notes.length}):`, ...notes.slice(-10).reverse().map((r) => `• [${r.id}] ${r.ts_utc} · ${r.symbol}: ${r.text}`)].join("\n") };
  }

  if (low.startsWith("/note")) {
    if (!env?.ALINA_KV) return { text: "📒 จดสมุดเทรดและบันทึกจิตวิทยาได้ทันทีในเว็บแอปแท็บ 🚀 โปร v5 (หรือผูก ALINA_KV ใน Worker):\n" + WEB_URL };
    const txt = String(arg || "").trim();
    if (!txt) return { text: "📒 จดบันทึกเทรดส่วนตัว: /note BTC รอย่อค่อยดู (ดูทั้งหมด: /notes)" };
    const notes = JSON.parse((await env.ALINA_KV.get("alina_trade_notes")) || "[]");
    const maxN = notes.reduce((m, x) => Math.max(m, Number(String(x.id || "N0").slice(1)) || 0), 0);
    const nid = `N${maxN + 1}`;
    const parts = txt.split(/\s+/);
    const syms = { SPY: 1, BTC: 1, ETH: 1, EURUSD: 1, GOLD: 1, USDTHB: 1, NVDA: 1, AAPL: 1, TSLA: 1, SET_TH: 1 };
    const sym = parts.length >= 2 && syms[parts[0].toUpperCase()] ? parts[0].toUpperCase() : "GENERAL";
    const body = sym === "GENERAL" ? txt : txt.slice(parts[0].length).trim();
    notes.push({ id: nid, ts_utc: new Date().toISOString().slice(0, 16), symbol: sym, text: body });
    await env.ALINA_KV.put("alina_trade_notes", JSON.stringify(notes.slice(-100)));
    return { text: `📒 บันทึก [${nid}] (${sym}) แล้ว: ${body.slice(0, 120)} (ดูย้อนหลัง: /notes)` };
  }

  if (low.startsWith("/thai")) {
    const [deriv, hr] = await Promise.all([
      fetchJson("api/v1/derivatives_macro.json"),
      fetchJson("data/indicator_alerts/hourly_snapshot.json"),
    ]);
    const tg = deriv?.thai_gold_965 || {};
    const thb = hr?.symbols?.USDTHB?.close ?? tg.usdthb ?? "?";
    const xau = hr?.symbols?.GOLD?.close ?? tg.xau_usd ?? "?";
    const btc = hr?.symbols?.BTC || {};
    const fair = tg.fair_thb_per_baht ?? ((Number(xau) > 0 && Number(thb) > 0) ? Math.round(Number(xau) * Number(thb) * 0.47296) : "?");
    return {
      text: [
        `🇹🇭 ALINA สรุปทองไทย 96.5% & ค่าบาท`,
        `• ทองคำโลก (XAU): $${fmtPx(xau)} | เงินบาท (USDTHB): ${fmtPx(thb)}`,
        `• Fair Value ทองคำแท่ง 96.5%: ฿${Number.isFinite(Number(fair)) ? Number(fair).toLocaleString() : "?"} / บาท`,
        `• BTC ล่าสุด: $${fmtPx(btc.close)} (${btc.bias || "?"} · 1h ${fmtPct(btc.ret_1h_pct)})`,
        `• อัปเดต: ${hr?.generated_th || deriv?.generated_utc || "?"}`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/why")) {
    const attr = await fetchJson("api/v1/attribution.json");
    if (!attr?.by_asset) return { text: "ยังไม่มีข้อมูลวิเคราะห์สาเหตุราคา (api/v1/attribution.json) รอรอบอัปเดตถัดไป" };
    const symU = (arg.split(/\s+/)[0] || "").toUpperCase();
    const lines = [
      `🧠 ทำไมราคาขึ้น-ลง (ระบบวิเคราะห์อัตโนมัติ ไม่พึ่ง AI)`,
      `• อัปเดต: ${String(attr.updated_utc || "?").slice(0, 16)} UTC`,
      `• ภาพรวม: ${attr.market_summary_th || "-"}`,
      "",
    ];
    const syms = symU && attr.by_asset[symU] ? [symU] : ["BTC", "ETH", "GOLD", "SPY", "EURUSD"];
    for (const s of syms) {
      const a = attr.by_asset[s];
      if (!a) continue;
      lines.push(`📌 ${s} (${fmtPct(a.ret_24h_pct)} | ความมั่นใจ ${a.confidence || "?"}): ${a.quadrant_th || a.quadrant}`);
      for (const ln of (a.why_3lines_th || []).slice(0, 3)) {
        lines.push(`  • ${ln}`);
      }
    }
    const up = (attr.upcoming_high_impact_48h || []).slice(0, 3);
    if (up.length) {
      lines.push("", "📅 ข่าวเศรษฐกิจแรง 48 ชม. ข้างหน้า:");
      for (const e of up) lines.push(`  • ${e.country}: ${e.title} (อีก ~${e.hours_until} ชม.)`);
    }
    return { text: lines.join("\n") };
  }

  if (low.startsWith("/topbots") || low.startsWith("/bots")) {
    const mode = arg.toLowerCase().includes("d1") ? "long_d1" : "short_h1";
    const bots = await fetchJson("api/v1/live_bots_summary.json");
    const list = bots?.modes?.[mode]?.overall_leaderboard || [];
    if (!list.length) return { text: "ยังไม่มีข้อมูลลีกบอท 50 ตัว" };
    return {
      text: [
        `🤖 Top 5 บอทเดี่ยวจาก 50 ตัว (${mode === "short_h1" ? "เทรดสั้น H1" : "ถือยาว D1"} · เริ่ม ฿10,000):`,
        ...list.slice(0, 5).map((b, i) => {
          const eq = Math.round(Number(b.avg_equity ?? b.equity_thb ?? 10000));
          const ret = b.cum_ret_pct ?? b.mean_cum_ret_pct;
          return `${i + 1}. ${b.indicator}: ${fmtPct(ret)} (฿${eq.toLocaleString()} · WR ${Number(b.win_rate_pct || 0).toFixed(0)}%)`;
        }),
        `• พิมพ์ /topbots d1 เพื่อดูถือยาว หรือเปิดเว็บ: ${WEB_URL}`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/squads") || low.startsWith("/teams")) {
    const mode = arg.toLowerCase().includes("d1") ? "long_d1" : "short_h1";
    const bots = await fetchJson("api/v1/live_bots_summary.json");
    const root = bots?.modes?.[mode]?.bot_squads || {};
    const sqs = root.squads || [];
    if (!sqs.length) return { text: "ยังไม่มีข้อมูลทีมบอท 10 กลุ่ม (รอรอบอัปเดตถัดไป)" };
    const vd = root.squad_verdict || {};
    const vdTxt = vd.best_overall_name
      ? `📌 นำสุด: ${vd.best_overall_name} (฿${Math.round(Number(vd.best_overall_100k || 100000)).toLocaleString()}) · ${vd.better_tier === "elite" ? "คัดตัวเก่งนำกลุ่มเดิม" : "กลุ่มเดิมนำ"} · ${vd.better_exec === "vote" ? "โหวตรวมดีกว่า" : "แยกกระเป๋าดีกว่า"}`
      : "";
    return {
      text: [
        `🏆 ศึก 10 กลุ่มบอท (${mode === "short_h1" ? "เทรดสั้น H1" : "ถือยาว D1"} · 6 กลุ่มเดิม + 4 กลุ่มคัดตัวเก่ง · ทุน ฿100,000):`,
        ...(vdTxt ? [vdTxt] : []),
        ...sqs.map((s, i) => {
          const b = s.best_mode === "vote" ? s.vote : s.split;
          const eq = Math.round(Number(b?.equity_100k ?? s.equity ?? (Number(b?.avg_equity || 10000) * 10)));
          const pnl = eq - 100000;
          const pnlStr = `${pnl >= 0 ? "+" : "-"}฿${Math.abs(pnl).toLocaleString()}`;
          const mLbl = s.best_mode === "vote" ? "โหวตรวม" : "แยกกระเป๋า";
          const tLbl = (s.tier === "elite" || s.squad_type === "elite") ? "คัดเก่ง" : "เดิม";
          const nm = s.name_th || s.label_th || s.squad_id || `กลุ่ม ${i + 1}`;
          return `${i + 1}. [${tLbl}] ${nm} [${mLbl}]: ฿${eq.toLocaleString()} (${pnlStr} | ${fmtPct(b?.cum_ret_pct ?? s.cum_ret_pct)})`;
        }),
        `• พิมพ์ /squads d1 ดูถือยาว | /compare ดูเทียบเดิม vs คัดเก่ง`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/compare")) {
    const mode = arg.toLowerCase().includes("d1") ? "long_d1" : "short_h1";
    const bots = await fetchJson("api/v1/live_bots_summary.json");
    const root = bots?.modes?.[mode]?.bot_squads || {};
    const sqs = root.squads || [];
    if (!sqs.length) return { text: "ยังไม่มีข้อมูลกลุ่มบอทสำหรับเปรียบเทียบ" };
    const eqOf = (s) => {
      const b = s.best_mode === "vote" ? s.vote : s.split;
      return Number(b?.equity_100k ?? s.equity ?? 100000);
    };
    const base = sqs.filter((s) => (s.tier || s.squad_type) !== "elite");
    const elite = sqs.filter((s) => (s.tier || s.squad_type) === "elite");
    const avg = (arr) => arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 100000;
    const baseAvg = avg(base.map(eqOf));
    const eliteAvg = avg(elite.map(eqOf));
    const voteAvg = avg(sqs.map((s) => Number(s.vote?.equity_100k ?? 100000)));
    const splitAvg = avg(sqs.map((s) => Number(s.split?.equity_100k ?? 100000)));
    const bm = root.benchmarks || {};
    const bh = Math.round(Number(bm.buy_hold_100k ?? 100000));
    const cash = Math.round(Number(bm.cash_rf_100k ?? 100000));
    return {
      text: [
        `⚖️ เปรียบเทียบระบบจัดกลุ่ม (${mode === "short_h1" ? "เทรดสั้น H1" : "ถือยาว D1"} · ทุน ฿100,000):`,
        `• 6 กลุ่มเดิม (เฉลี่ย): ฿${baseAvg.toLocaleString()} (${fmtPct((baseAvg / 100000 - 1) * 100)})`,
        `• 4 กลุ่มคัดตัวเก่ง (เฉลี่ย): ฿${eliteAvg.toLocaleString()} (${fmtPct((eliteAvg / 100000 - 1) * 100)})`,
        `• วิธีโหวตรวม (เฉลี่ย): ฿${voteAvg.toLocaleString()} vs แยกกระเป๋า: ฿${splitAvg.toLocaleString()}`,
        `• เกณฑ์มาตรฐาน: ถือเฉย B&H ฿${bh.toLocaleString()} | ฝากเงินสด 3.5%/ปี ฿${cash.toLocaleString()}`,
        `• สรุป: ${eliteAvg >= baseAvg ? "กลุ่มคัดตัวเก่งกำลังนำกลุ่มเดิม" : "กลุ่มเดิมตามสไตล์กำลังนำกลุ่มคัดตัวเก่ง"} · ${voteAvg >= splitAvg ? "โหวตรวมได้เปรียบกว่า" : "แยกกระเป๋าได้เปรียบกว่า"}`,
      ].join("\n"),
    };
  }

  if (low.startsWith("/winner")) {
    const bots = await fetchJson("api/v1/live_bots_summary.json");
    if (!bots?.modes) return { text: "ยังไม่มีข้อมูลลีกบอท" };
    const pick = (mk, title) => {
      const m = bots.modes[mk] || {};
      const sq0 = (m.bot_squads?.squads || [])[0];
      const bot0 = (m.overall_leaderboard || [])[0];
      const sqEq = sq0 ? Math.round(Number((sq0.best_mode === "vote" ? sq0.vote : sq0.split)?.equity_100k ?? sq0.equity ?? 100000)) : null;
      const botEq = bot0 ? Math.round(Number(bot0.avg_equity ?? bot0.equity_thb ?? 10000)) : null;
      return [
        `${title}:`,
        sq0 ? `  🏆 กลุ่มอันดับ 1: ${sq0.name_th || sq0.label_th} → ฿${sqEq.toLocaleString()} (${fmtPct((sqEq / 100000 - 1) * 100)})` : "  • ยังไม่มีข้อมูลกลุ่ม",
        bot0 ? `  🤖 บอทเดี่ยวอันดับ 1: ${bot0.indicator} → ฿${botEq.toLocaleString()} (${fmtPct(bot0.cum_ret_pct ?? bot0.mean_cum_ret_pct)})` : "  • ยังไม่มีข้อมูลบอท",
      ].join("\n");
    };
    return {
      text: [
        "🥇 ผู้นำล่าสุด ALINA Market Lab (H1 vs D1)",
        `• อัปเดต: ${String(bots.updated_utc || "?").slice(0, 16)} UTC`,
        "",
        pick("short_h1", "⚡ เทรดสั้น (H1)"),
        "",
        pick("long_d1", "🐢 ถือยาว (D1)"),
      ].join("\n"),
    };
  }

  if (low.startsWith("/get")) {
    return { text: "📦 กำลังส่งไฟล์ .zip จาก Telegram Cloud Vault...", sendArchiveKey: arg || "latest" };
  }

  if (env?.GEMINI_API_KEY && !low.startsWith("/")) {
    const aiText = await callGeminiWorker(mapped, env.GEMINI_API_KEY);
    if (aiText) return { text: aiText };
  }

  return { text: `⚡ ALINA Worker 24 ชม. (<0.5 วิ) — พิมพ์ /why BTC /squads /compare /winner /topbots /health /simple /chart BTC /menu` };
}

async function callGeminiPromptWorker(sysPrompt, userPrompt, apiKey) {
  const body = JSON.stringify({
    system_instruction: { parts: [{ text: sysPrompt }] },
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    generationConfig: { temperature: 0.2 },
  });
  for (const mdl of ["gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"]) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-goog-api-key": apiKey },
        body,
      });
      if (r.status === 429 || r.status === 503) continue;
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, text: "" };
      const data = await r.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const txt = parts.map((p) => p.text || "").filter(Boolean).join("\n").trim();
      if (txt) return { ok: true, text: txt };
    } catch {}
  }
  return { ok: false, error: "503/429 unavailable", text: "" };
}

async function runDebateWorker(sym, apiKey) {
  const [intel, dl, hr] = await Promise.all([
    fetchJson("data/indicator_alerts/intelligence_latest.json"),
    fetchJson("data/indicator_alerts/latest_snapshot.json"),
    fetchJson("data/indicator_alerts/hourly_snapshot.json"),
  ]);
  const dr = dl?.scan_by_symbol?.[sym] || {};
  const hrRow = hr?.symbols?.[sym] || {};
  const gr = intel?.confidence_grades?.[sym] || {};
  const meta = intel?.meta_probability?.assets?.[sym] || {};
  const od = intel?.ood_dissimilarity?.assets?.[sym] || {};
  const h1 = intel?.price_cones?.assets?.[sym]?.horizons?.["1d"] || {};
  const h5 = intel?.price_cones?.assets?.[sym]?.horizons?.["5d"] || {};
  const blk = intel?.blackout || {};
  const bias = gr.direction || hrRow.bias || dr.consensus_label || "MIXED";
  const px = hrRow.close ?? dr.close ?? "?";
  const oodSt = od.status || "NORMAL";
  const blkSt = blk.status || "CLEAR";
  let gate = "🟢 PASS (ผ่านเกณฑ์ความเสี่ยงเบื้องต้น)";
  if (oodSt === "OUTLIER_BLOCK" || blkSt === "RED_BLACKOUT_24H") gate = "🔴 BLOCK (เบรกก่อน — ตลาดผิดปกติ/ข่าวใหญ่ 24 ชม.)";
  else if (oodSt === "ELEVATED" || blkSt.startsWith("YELLOW") || (meta.win_prob_pct != null && meta.win_prob_pct < 55) || ["MIXED", "FLAT", "NEUTRAL"].includes(bias)) {
    gate = "🟡 CAUTION (ระวัง/ลดขนาดไม้)";
  }
  const pkt = [
    `Symbol: ${sym} @ ${px} | Bias: ${bias} (${hrRow.net_vote_pct ?? dr.net_vote_pct ?? "?"}%) | Grade: ${gr.grade || "?"} (${gr.score || "?"})`,
    `Meta WinProb (5d): ${meta.win_prob_pct ?? "FLAT"}% (OOS Base=${meta.baseline_hit_rate_pct ?? "?"}%, ECE=${meta.ece_pct ?? "?"}%)`,
    `FreqAI DI: ${od.di ?? "?"} (${oodSt}) | Blackout: ${blkSt} (${blk.headline_event || "None"})`,
    h1.low ? `1d Cone: ${h1.low}..${h1.high} | 5d Cone: ${h5.low ?? "?"}..${h5.high ?? "?"}` : "",
    `Hard Gate: ${gate}`,
  ].filter(Boolean).join("\n");
  const sys = "You are ALINA Market Lab quant debate agent. Reply concisely in Thai using ONLY numbers in the packet. Never fabricate prices or give financial advice.";
  if (apiKey) {
    const rBull = await callGeminiPromptWorker(sys, `${pkt}\n\nหน้าที่ Bull Researcher: สรุปจุดแข็ง/โอกาสขึ้น 3 ข้อสั้นๆ ภาษาไทย`, apiKey);
    if (rBull.ok) {
      const rBear = await callGeminiPromptWorker(sys, `${pkt}\n\nBull:\n${rBull.text}\n\nหน้าที่ Bear Researcher: จับผิดความเสี่ยง 3 ข้อสั้นๆ ภาษาไทย`, apiKey);
      if (rBear.ok) {
        const rJudge = await callGeminiPromptWorker(sys, `${pkt}\n\nBull:\n${rBull.text}\n\nBear:\n${rBear.text}\n\nหน้าที่ Risk Judge: ตัดสินสอดคล้องกับ ${gate} พร้อมจุดเสียทรงและสรุปสำหรับมือใหม่ 3 บรรทัด`, apiKey);
        if (rJudge.ok) {
          return `⚔️ Bull vs Bear Debate — ${sym} @ ${fmtPx(px)}\nโหมด: 🤖 Gemini 3-Agent AI Debate | Gate: ${gate}\n\n🐂 ฝ่าย Bull:\n${rBull.text}\n\n🐻 ฝ่าย Bear:\n${rBear.text}\n\n⚖️ Risk Judge:\n${rJudge.text}\n\n⚠️ PAPER / OBSERVATION ONLY`;
        }
      }
    }
  }
  return `⚔️ Bull vs Bear Debate — ${sym} @ ${fmtPx(px)}\nโหมด: 🧮 Deterministic Quant Debate (฿0) | Gate: ${gate}\n\n🐂 ฝ่าย Bull:\n• ทิศทางรวม ${bias} (Grade ${gr.grade || "?"} ${gr.score || "?"}/100)\n• Meta WinProb: ${meta.win_prob_pct ?? "FLAT"}% (OOS ${meta.baseline_hit_rate_pct ?? "?"}%)\n\n🐻 ฝ่าย Bear:\n• FreqAI DI: ${od.di ?? "?"} [${oodSt}] | Blackout: ${blkSt}\n• กรอบล่าง 5d: ${h5.low ? fmtPx(h5.low) : "?"}\n\n⚖️ Risk Judge:\n• ${gate}\n• PAPER / OBSERVATION ONLY`;
}

async function callGeminiWorker(question, apiKey) {
  const [brief, intel, hr] = await Promise.all([
    fetchJson("briefs/latest.json"),
    fetchJson("data/indicator_alerts/intelligence_latest.json"),
    fetchJson("data/indicator_alerts/hourly_snapshot.json"),
  ]);
  const st = brief?.state || {};
  const grades = intel?.confidence_grades || {};
  const ctx = [
    `Date: ${brief?.as_of || "?"} | VIX=${st.vix} DIX=${st.dix} GEX=${st.gex_usd_bn}bn`,
    `Blackout: ${intel?.blackout?.status || "CLEAR"} (${intel?.blackout?.headline_event || "None"})`,
    "Grades: " + Object.entries(grades).slice(0, 8).map(([s, g]) => `${s}:${g.direction}(${g.grade}/${g.score})`).join(", "),
    "H1: " + Object.entries(hr?.symbols || {}).map(([s, r]) => `${s}@${r.close}(${r.bias})`).join(", "),
  ].join("\n");
  const sysPrompt = "You are ALINA Market Lab analyst. Reply concisely in Thai. Quote ONLY provided numbers. Never fabricate prices or give buy/sell financial advice.";
  const res = await callGeminiPromptWorker(sysPrompt, `${ctx}\n\nQuestion: ${question}`, apiKey);
  return res.ok ? res.text : `⚠️ Gemini AI กำลังมีผู้ใช้งานหนาแน่นชั่วคราว (${res.error}) — ลองใหม่อีกครั้ง หรือกดปุ่มด้านล่างใช้งานได้ทันที`;
}

async function sendChunkedTg(token, chatId, fullText, markup) {
  const txt = String(fullText || "");
  if (txt.length <= 3900) {
    return tgPost(token, "sendMessage", { chat_id: chatId, text: txt, reply_markup: markup });
  }
  const chunks = [];
  for (let i = 0; i < txt.length; i += 3800) chunks.push(txt.slice(i, i + 3800));
  for (let i = 0; i < chunks.length; i++) {
    await tgPost(token, "sendMessage", {
      chat_id: chatId,
      text: chunks[i],
      reply_markup: i === chunks.length - 1 ? markup : undefined,
    });
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Dead Man's Switch Heartbeat Endpoint: GET/POST /ping?job=hourly|daily|weekend|weekly
    if (url.pathname === "/ping" || url.pathname === "/heartbeat") {
      if (env?.DEADMAN_SECRET_TOKEN) {
        const qTok = url.searchParams.get("token") || "";
        const authHdr = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
        const hdrTok = request.headers.get("X-Deadman-Token") || authHdr || qTok;
        if (!timingSafeEqualStr(hdrTok, env.DEADMAN_SECRET_TOKEN)) {
          return new Response("unauthorized", { status: 401 });
        }
      }
      const job = String(url.searchParams.get("job") || "hourly").replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || "hourly";
      const nowIso = new Date().toISOString();
      if (env?.ALINA_KV) {
        ctx.waitUntil((async () => {
          try {
            await env.ALINA_KV.put(`dms_last_${job}`, nowIso, { expirationTtl: 86400 * 14 });
            const rawHist = (await env.ALINA_KV.get("dms_history_7d")) || "[]";
            const hist = JSON.parse(rawHist);
            hist.push({ job, ts: nowIso });
            await env.ALINA_KV.put("dms_history_7d", JSON.stringify(hist.slice(-200)), { expirationTtl: 86400 * 14 });
          } catch {}
        })());
      }
      return new Response(JSON.stringify({ ok: true, job, received_utc: nowIso }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (request.method !== "POST") {
      return new Response("ALINA 24/7 Telegram Webhook Worker OK", { status: 200 });
    }

    // Verify Telegram Webhook Secret Token header when configured
    if (env?.TELEGRAM_SECRET_TOKEN) {
      const incomingSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (!timingSafeEqualStr(incomingSecret, env.TELEGRAM_SECRET_TOKEN)) {
        return new Response("unauthorized webhook", { status: 401 });
      }
    }

    let update = {};
    try {
      update = await request.json();
    } catch {
      return new Response("bad json", { status: 400 });
    }

    const cb = update.callback_query;
    const msg = update.message;
    const fromCb = Boolean(cb);
    const chatId = String(cb ? (cb.message?.chat?.id ?? cb.from?.id) : (msg?.chat?.id ?? ""));
    const raw = String(cb ? cb.data : (msg?.text ?? ""));
    if (!chatId || !raw) return new Response("ignored", { status: 200 });
    if (!isAllowedChat(chatId, env)) return new Response("unauthorized chat", { status: 200 });

    const allowedRate = await checkRateLimit(chatId, env, 25);
    if (!allowedRate) {
      await tgPost(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
        chat_id: chatId,
        text: "⏳ กดคำสั่งถี่เกินไป กรุณารอสักครู่ (จำกัด 25 ครั้ง/นาที)",
      });
      return new Response("rate limited", { status: 200 });
    }

    if (cb?.id) await tgPost(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: cb.id });
    const out = await handleCommand(raw, env);
    const markup = out.markup || (fromCb ? QUICK_FOLLOWUP_INLINE : MAIN_REPLY_KEYBOARD);

    if (out.photoUrl) {
      const pRes = await tgPost(env.TELEGRAM_BOT_TOKEN, "sendPhoto", {
        chat_id: chatId,
        photo: out.photoUrl,
        caption: String(out.text || "").slice(0, 950),
        reply_markup: markup,
      });
      if (!pRes?.ok) await sendChunkedTg(env.TELEGRAM_BOT_TOKEN, chatId, out.text, markup);
    } else if (out.sendArchiveKey) {
      const idx = await fetchJson("data/recaps/telegram_archive_index.json");
      const entries = idx?.entries || [];
      const q = String(out.sendArchiveKey || "latest").trim().toLowerCase();
      const entry = (!q || q === "latest")
        ? entries[0]
        : entries.find((e) => String(e.key || "").toLowerCase() === q || String(e.period || "").toLowerCase() === q) || entries[0];
      if (entry?.telegram?.file_id) {
        await tgPost(env.TELEGRAM_BOT_TOKEN, "sendDocument", { chat_id: chatId, document: entry.telegram.file_id, caption: `#vault ${entry.hashtag || ""} — ALINA ${entry.period} ${entry.key}`, reply_markup: markup });
      } else {
        await sendChunkedTg(env.TELEGRAM_BOT_TOKEN, chatId, "ยังไม่พบ file_id ของไฟล์ .zip รอบนี้ในดัชนี Archive", markup);
      }
    } else {
      await sendChunkedTg(env.TELEGRAM_BOT_TOKEN, chatId, String(out.text || "OK"), markup);
    }

    // Optional async R2 command audit log
    if (env?.ALINA_R2) {
      ctx.waitUntil((async () => {
        try {
          const day = new Date().toISOString().slice(0, 10);
          const ts = Date.now();
          await env.ALINA_R2.put(`audit/${day}/${ts}.json`, JSON.stringify({
            ts_utc: new Date(ts).toISOString(),
            cmd: raw.slice(0, 120),
            ok: true,
          }));
        } catch {}
      })());
    }

    return new Response("ok", { status: 200 });
  },

  async scheduled(event, env, ctx) {
    const repo = env.GITHUB_REPO || "peacezila0700-lab/alina-market-lab";
    const ghToken = env?.GITHUB_PAT || env?.GH_TOKEN || "";

    const dispatch = async (wf, inputs) => {
      if (!ghToken) return;
      try {
        await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${ghToken}`,
            "Accept": "application/vnd.github+json",
            "User-Agent": "alina-cloudflare-cron",
          },
          body: JSON.stringify({ ref: "main", ...(inputs ? { inputs } : {}) }),
        });
      } catch {}
    };

    const runChecks = async () => {
      // 1. Trigger hourly_pulse reliably via GitHub API (backup to GitHub Actions cron)
      if (ghToken) await dispatch("hourly_pulse.yml", { force_send: "false" });

      // 2. Dead Man's Switch: detect if GitHub Actions stopped updating > 2.5 hours
      const ov = await fetchJson("api/v1/overview.json");
      const genTs = ov?.generated_utc ? Date.parse(ov.generated_utc) : 0;
      const ageHours = genTs ? (Date.now() - genTs) / 3600000 : 999;

      let kvStale = false;
      if (env?.ALINA_KV) {
        try {
          const lastPing = await env.ALINA_KV.get("dms_last_hourly");
          if (lastPing) {
            const pAgeH = (Date.now() - Date.parse(lastPing)) / 3600000;
            if (pAgeH > 2.5) kvStale = true;
          }
        } catch {}
      }

      if ((ageHours > 2.5 || kvStale) && env?.TELEGRAM_BOT_TOKEN && env?.TELEGRAM_CHAT_ID) {
        let canAlert = true;
        if (env?.ALINA_KV) {
          try {
            const prevTs = Number((await env.ALINA_KV.get("dms_alert_last_ts")) || "0");
            if (Date.now() - prevTs < 2 * 3600 * 1000) canAlert = false;
            else await env.ALINA_KV.put("dms_alert_last_ts", String(Date.now()), { expirationTtl: 86400 });
          } catch {}
        }
        if (canAlert) {
          await tgPost(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: env.TELEGRAM_CHAT_ID,
            text: `🚨 [P1 Dead Man's Switch] ระบบ ALINA ไม่มีการอัปเดตข้อมูลมานาน ${Number.isFinite(ageHours) && ageHours < 500 ? ageHours.toFixed(1) + " ชม." : "เกิน 2.5 ชม."}\n• อัปเดตล่าสุด: ${ov?.generated_utc || "ไม่พบ"}\n• Worker ได้ส่งคำสั่งกระตุ้น hourly_pulse ซ้ำแล้ว กรุณาตรวจ GitHub Actions`,
          });
        }
      }

      // 3. Twice-daily P2 Deterministic Summary (00:17 UTC = 07:17 BKK, 14:17 UTC = 21:17 BKK)
      const nowUtc = new Date();
      const hrUtc = nowUtc.getUTCHours();
      if ((hrUtc === 0 || hrUtc === 14) && env?.TELEGRAM_BOT_TOKEN && env?.TELEGRAM_CHAT_ID && ov?.daily_brief_th?.length) {
        const slotKey = `digest_${nowUtc.toISOString().slice(0, 13)}`;
        let alreadySent = false;
        if (env?.ALINA_KV) {
          try {
            alreadySent = Boolean(await env.ALINA_KV.get(slotKey));
            if (!alreadySent) await env.ALINA_KV.put(slotKey, "1", { expirationTtl: 7200 });
          } catch {}
        }
        if (!alreadySent) {
          const title = hrUtc === 0 ? "🌅 สรุปเช้า ALINA (07:17 น. · No-AI)" : "🌙 สรุปค่ำ ALINA (21:17 น. · No-AI)";
          const msgTxt = [
            title,
            ...ov.daily_brief_th.map((x, idx) => `${idx + 1}. ${x}`),
            `• กดดูละเอียด: /why BTC | /squads | /winner`,
          ].join("\n");
          await tgPost(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: env.TELEGRAM_CHAT_ID,
            text: msgTxt,
          });
        }
      }
    };

    ctx.waitUntil(runChecks());
  },
};
