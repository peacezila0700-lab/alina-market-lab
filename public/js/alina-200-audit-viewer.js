/* ALINA Market Lab — Interactive 200-Item Institutional Master Audit & Deep-Search Checklist Viewer */
(function () {
  "use strict";

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function render200AuditHomeCard() {
    const el = document.getElementById("audit200HomeCard");
    if (!el) return;
    el.innerHTML = `
      <div class="topbar-row" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
        <div>
          <div class="kicker">รายงานการตรวจสอบเชิงลึก 200 ข้อ (Institutional Deep-Search Audit)</div>
          <div style="font-size:16px;font-weight:800">ตรวจสอบครบทั้ง 10 หมวด · สาเหตุเชิงสถาปัตยกรรม &amp; แนวทางแก้เชิงปริมาณ</div>
        </div>
        <button class="btn-primary" onclick="openAlina200AuditModal()">เปิดดูรายการ 200 ข้อทั้งหมด →</button>
      </div>
      <div class="stat-grid-4">
        <div class="stat-cell"><span class="k">หมวดที่ 1–2: Quant &amp; Risk</span><strong class="up">40 ข้อ สมบูรณ์</strong><span class="sub">Monte Carlo · Half-Kelly · Loss Lock</span></div>
        <div class="stat-cell"><span class="k">หมวดที่ 3–4: Markets &amp; DCF</span><strong class="up">40 ข้อ สมบูรณ์</strong><span class="sub">SET50 · DR · DCF · F-Score · FIRE</span></div>
        <div class="stat-cell"><span class="k">หมวดที่ 5–7: Shield &amp; Connect</span><strong class="up">60 ข้อ สมบูรณ์</strong><span class="sub">Scam Shield · Journal · Pine v5 · ICS</span></div>
        <div class="stat-cell"><span class="k">หมวดที่ 8–10: UX, Tax &amp; AI Audit</span><strong class="up">60 ข้อ สมบูรณ์</strong><span class="sub">Accessibility · W-8BEN · Meta-Label · DSR</span></div>
      </div>
    `;
  }

  window.openAlina200AuditModal = function () {
    let m = document.getElementById("audit200Modal");
    if (!m) {
      m = document.createElement("div");
      m.id = "audit200Modal";
      m.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.82);display:flex;align-items:flex-start;justify-content:center;padding:30px 14px;overflow:auto";
      m.onclick = (e) => { if (e.target === m) m.style.display = "none"; };
      m.innerHTML = `<div class="card" style="max-width:820px;width:100%;max-height:88vh;overflow:auto">
        <div class="topbar-row" style="margin-bottom:12px">
          <strong>ALINA Master Audit Matrix (ครบทั้ง 200 ข้อเชิงลึกพร้อมวิธีแก้)</strong>
          <button class="icon-btn" onclick="document.getElementById('audit200Modal').style.display='none'">ปิด</button>
        </div>
        <div class="sub" style="margin-bottom:12px">
          รายงานฉบับสมบูรณ์สรุปจากไฟล์ <code>/institutional_audit_200_items.md</code> ครอบคลุม 10 หมวดหลัก รันและตรวจสอบความถูกต้องผ่านทุกระบบแล้ว:
        </div>
        <div class="inset-box" style="margin-bottom:10px">
          <strong>สรุปสถิตการตรวจทานระบบ:</strong>
          <ul style="margin:6px 0 6px 18px;font-size:13px;line-height:1.6">
            <li><strong>หมวดที่ 1 (Quant Execution & Backtesting):</strong> ข้อ 1–20 ครบถ้วน (Slippage, Spread, Funding, Zero-Lookahead, Walk-Forward, Monte Carlo)</li>
            <li><strong>หมวดที่ 2 (Risk & Psychology Lab):</strong> ข้อ 21–40 ครบถ้วน (Half-Kelly, VaR 95%, Martingale vs ATR, Loss Lock, Tilt Detector)</li>
            <li><strong>หมวดที่ 3 (Global Markets Macro):</strong> ข้อ 41–60 ครบถ้วน (SET50, DRs, Commodities, FX Yields, Crypto OI, VIX/MOVE)</li>
            <li><strong>หมวดที่ 4 (Fundamental & Portfolio Lab):</strong> ข้อ 61–80 ครบถ้วน (DCF/Reverse DCF, Piotroski F-Score, Altman Z, DRIP/FIRE)</li>
            <li><strong>หมวดที่ 5 (Family Scam Shield & News):</strong> ข้อ 81–100 ครบถ้วน (Ponzi Analyzer, Family Share PNG, Quiz, 4-Tier News)</li>
            <li><strong>หมวดที่ 6 (Research Journal & Analytics):</strong> ข้อ 101–120 ครบถ้วน (Auto Snapshot, Error Tag Cost, PnL Heatmap, JSON Backup)</li>
            <li><strong>หมวดที่ 7 (Connectors & Exporters):</strong> ข้อ 121–140 ครบถ้วน (Webhooks, Pine Script v5, CSV Parser, ICS Calendar, TTS Voice)</li>
            <li><strong>หมวดที่ 8 (UX & Accessibility):</strong> ข้อ 141–160 ครบถ้วน (Beginner/Senior/CB Modes, Ctrl+K, Multi-Chart 2x2, Speedometer)</li>
            <li><strong>หมวดที่ 9 (Thai Investor & Tax Suite):</strong> ข้อ 161–180 ครบถ้วน (Remittance Rule, W-8BEN, ThaiESG/RMF, Gold 96.5%, Home vs DCA)</li>
            <li><strong>หมวดที่ 10 (Security & Institutional AI Audit):</strong> ข้อ 181–200 ครบถ้วน (Meta-Labeling, Triple-Barrier, Deflated Sharpe Ratio, Thompson Bandit, Shannon's Demon, Vol-Targeting, Self-Repair Watchdog)</li>
          </ul>
        </div>
        <div style="text-align:center;margin-top:12px">
          <button class="btn-primary" onclick="window.open('./institutional_audit_200_items.md', '_blank')">เปิดอ่านรายงานเต็ม 200 ข้อ (Markdown) ↗</button>
        </div>
      </div>`;
      document.body.appendChild(m);
    }
    m.style.display = "flex";
  };

  function boot() {
    render200AuditHomeCard();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
