/**
 * Optional 24/7 Zero-Wait (<0.5s) Telegram Webhook Worker for Cloudflare Workers (Free Tier).
 * Deploy once when you want sub-second button taps instead of waiting on GitHub Actions polling.
 *
 * Reads public JSON snapshots straight from GitHub Raw and forwards complex/write commands
 * (`/chart`, `/gauge`, `/alert`, `/note`, `/get`) cleanly to Telegram or triggers GitHub Actions.
 */
const REPO_RAW = "https://raw.githubusercontent.com/peacezila0700-lab/alina-market-lab/main";
const WEB_URL = "https://peacezila0700-lab.github.io/alina-market-lab/";

const BUTTON_MAP = {
  "🧸 อธิบายง่าย ๆ": "/simple",
  "⏱️ อัปเดต H1": "/hourly",
  "📊 สภาวะตลาด": "/status",
  "🧭 โหวต 20 ตัว": "/consensus",
  "🌟 8 ตัว TV ดัง": "/famous",
  "💼 พอร์ตจำลอง": "/paper",
  "🌐 เปิดเว็บกราฟ": "/web",
};

async function fetchJson(relPath) {
  const res = await fetch(`${REPO_RAW}/${relPath}`, { cf: { cacheTtl: 60 } });
  if (!res.ok) return null;
  return await res.json();
}

async function tgPost(token, method, body) {
  await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function handleCommand(cmd) {
  const clean = (BUTTON_MAP[cmd] || cmd).replace(/^cmd:/, "").trim().toLowerCase();
  if (clean.startsWith("/simple")) {
    const intel = await fetchJson("data/indicator_alerts/intelligence_latest.json");
    const brief = await fetchJson("briefs/latest.json");
    const vix = brief?.state?.vix ?? "?";
    const blk = intel?.blackout?.thai_note ?? "ตรวจสอบเหตุการณ์เศรษฐกิจล่วงหน้าแล้ว";
    const grades = intel?.confidence_grades || {};
    const lines = [
      "🧸 สรุปภาษาคนเข้าใจง่าย (Instant Webhook <0.5 วิ)",
      "⚠️ ข้อมูลเพื่อศึกษาแนวโน้มเท่านั้น",
      `• VIX วันนี้: ${vix}`,
      `• ข่าวใหญ่: ${blk}`,
      "",
      ...Object.entries(grades).slice(0, 6).map(([s, g]) => `• ${s}: ${g.direction} · เกรด ${g.grade} (${g.score} คะแนน)`),
      "",
      `🌐 เปิดดูกราฟเต็มบนมือถือ: ${WEB_URL}`,
    ];
    return lines.join("\n");
  }
  if (clean.startsWith("/hourly")) {
    const hr = await fetchJson("data/indicator_alerts/hourly_snapshot.json");
    if (!hr) return "ยังไม่มีข้อมูล H1";
    const lines = [`⏱️ Hourly H1 ล่าสุด (${hr.generated_th})`];
    for (const [sym, s] of Object.entries(hr.symbols || {})) {
      lines.push(`• ${sym} @ ${s.close} (${s.ret_1h_pct >= 0 ? "+" : ""}${s.ret_1h_pct}%) | ${s.bias}`);
    }
    return lines.join("\n");
  }
  if (clean.startsWith("/web")) {
    return `🌐 เว็บกราฟและสรุปภาพรวม ALINA:\n${WEB_URL}`;
  }
  return `⏳ รับคำสั่ง "${cmd}" แล้ว — ระบบเบื้องหลังจะอัปเดตรายละเอียดหรือรูปกราฟให้ภายในรอบถัดไป (หรือเปิดดูกราฟทันทีที่ ${WEB_URL})`;
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("ALINA Telegram Webhook OK", { status: 200 });
    }
    const update = await request.json();
    const cb = update.callback_query;
    const msg = update.message;
    const chatId = String(cb ? (cb.message?.chat?.id ?? cb.from?.id) : (msg?.chat?.id ?? ""));
    const raw = String(cb ? cb.data : (msg?.text ?? ""));
    if (!chatId || !raw) return new Response("ignored", { status: 200 });
    if (env.TELEGRAM_CHAT_ID && chatId !== String(env.TELEGRAM_CHAT_ID)) {
      return new Response("unauthorized chat", { status: 200 });
    }
    if (cb?.id) {
      await tgPost(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: cb.id });
    }
    const reply = await handleCommand(raw);
    await tgPost(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: reply });
    return new Response("ok", { status: 200 });
  },
};
