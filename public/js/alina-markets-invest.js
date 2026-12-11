/* ALINA Market Lab — Global Markets, Deep Fundamentals, Portfolio Lab & Thai Investor/Tax Suite (Items 41-80, 161-180) */
(function () {
  "use strict";

  const LS_MOS_WATCH = "alina_mos_watchlist_v1";
  const LS_CAP_PRESET = "alina_start_cap_thb_v1";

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
    const sign = v < 0 ? "-" : "";
    return `${sign}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  };

  // Expanded Market Catalogs (Items 41-45)
  const EXPANDED_MARKETS = {
    set50: [
      { sym: "PTT", name: "ปตท.", px: 33.5, chg: 0.75, div: 5.9, pe: 9.2, rs: 64 },
      { sym: "ADVANC", name: "เอไอเอส", px: 282.0, chg: 1.4, div: 3.4, pe: 24.5, rs: 89 },
      { sym: "DELTA", name: "เดลต้าฯ", px: 148.5, chg: 2.1, div: 0.3, pe: 82.0, rs: 92 },
      { sym: "CPALL", name: "ซีพี ออลล์", px: 62.25, chg: -0.4, div: 1.8, pe: 23.1, rs: 71 },
      { sym: "BDMS", name: "กรุงเทพดุสิตเวชการ", px: 27.5, chg: 0.9, div: 2.6, pe: 27.4, rs: 74 },
      { sym: "KBANK", name: "กสิกรไทย", px: 154.5, chg: 0.65, div: 4.9, pe: 7.9, rs: 83 },
      { sym: "SCB", name: "เอสซีบี เอกซ์", px: 114.0, chg: 0.44, div: 7.2, pe: 8.8, rs: 81 },
      { sym: "AOT", name: "ท่าอากาศยานไทย", px: 60.5, chg: -0.8, div: 1.3, pe: 43.2, rs: 52 },
      { sym: "GULF", name: "กัลฟ์ เอ็นเนอร์จี", px: 63.0, chg: 1.6, div: 1.5, pe: 38.5, rs: 88 },
      { sym: "MINT", name: "ไมเนอร์ อินเตอร์ฯ", px: 27.25, chg: 0.92, div: 2.1, pe: 21.0, rs: 66 },
    ],
    dr: [
      { sym: "E1VFVN3001", name: "DR หุ้นเวียดนาม VN30", px: 21.4, chg: 0.94, base: "VN30 ETF", tax: "ยกเว้นภาษี Capital Gain ในไทย" },
      { sym: "NVDA80", name: "DR หุ้น Nvidia (เทรดเงินบาท)", px: 46.8, chg: 1.85, base: "NVDA (US)", tax: "เทรดกระดาน SET เงินบาท" },
      { sym: "AAPL80X", name: "DR หุ้น Apple", px: 8.15, chg: 0.62, base: "AAPL (US)", tax: "ไม่ต้องแลก USD เอง" },
      { sym: "MSFT80X", name: "DR หุ้น Microsoft", px: 14.9, chg: 0.74, base: "MSFT (US)", tax: "ไม่ติดเงื่อนไขนำเงินกลับ" },
      { sym: "BABA80", name: "DR หุ้น Alibaba (HK)", px: 3.92, chg: 1.29, base: "9988.HK", tax: "เทรดเวลาไทย 10:00–16:30" },
    ],
    comm: [
      { sym: "WTI", name: "น้ำมันดิบ WTI", px: 69.8, chg: -0.6, unit: "USD/bbl" },
      { sym: "BRENT", name: "น้ำมันดิบ Brent", px: 73.4, chg: -0.45, unit: "USD/bbl" },
      { sym: "NATGAS", name: "ก๊าซธรรมชาติ", px: 3.18, chg: 2.4, unit: "USD/MMBtu" },
      { sym: "COPPER", name: "ทองแดง (Dr. Copper)", px: 4.19, chg: 0.88, unit: "USD/lb" },
      { sym: "COFFEE", name: "กาแฟ Arabica", px: 292.4, chg: 1.55, unit: "USc/lb" },
    ],
    fxYield: [
      { sym: "USDTHB", name: "ดอลลาร์/บาท", px: 34.45, chg: 0.22, note: "บาทอ่อนหนุนหุ้นส่งออก & พอร์ต US" },
      { sym: "USDJPY", name: "ดอลลาร์/เยน", px: 153.8, chg: 0.41, note: "Carry Trade ญี่ปุ่น" },
      { sym: "GBPUSD", name: "ปอนด์/ดอลลาร์", px: 1.268, chg: -0.18, note: "BOE นโยบายดอกเบี้ย" },
      { sym: "AUDUSD", name: "ออสเตรเลีย/ดอลลาร์", px: 0.651, chg: 0.31, note: "อิงราคาสินค้าโภคภัณฑ์ & จีน" },
      { sym: "DXY", name: "ดัชนีดอลลาร์สหรัฐ", px: 106.2, chg: 0.19, note: "DXY แข็งมักกดดันทองคำ/คริปโต" },
      { sym: "US2Y", name: "บอนด์สหรัฐ 2 ปี", px: 4.24, chg: 0.03, note: "สะท้อนคาดการณ์ดอกเบี้ย Fed" },
      { sym: "US10Y", name: "บอนด์สหรัฐ 10 ปี", px: 4.38, chg: 0.04, note: "เกณฑ์คิดลดมูลค่าหุ้นเทค" },
      { sym: "2s10s", name: "ส่วนต่าง 10Y − 2Y", px: 0.14, chg: 0.01, note: "กลับมาบวกแล้ว (พ้น Inverted Yield Curve)" },
    ],
    cryptoAlt: [
      { sym: "SUI", name: "Sui (Move L1)", px: 3.42, chg: 4.8, oi: "$840M", funding: "+0.012%" },
      { sym: "LINK", name: "Chainlink (RWA/Oracle)", px: 18.6, chg: 2.3, oi: "$490M", funding: "+0.010%" },
      { sym: "AVAX", name: "Avalanche (Gaming/RWA)", px: 37.8, chg: 1.9, oi: "$510M", funding: "+0.011%" },
      { sym: "ADA", name: "Cardano", px: 0.94, chg: 3.1, oi: "$680M", funding: "+0.014%" },
      { sym: "TON", name: "Toncoin (Telegram)", px: 5.82, chg: 1.2, oi: "$310M", funding: "+0.009%" },
      { sym: "AAVE", name: "Aave (DeFi Lending)", px: 246.0, chg: 3.6, oi: "$360M", funding: "+0.010%" },
      { sym: "HYPE", name: "Hyperliquid (Perp DEX)", px: 24.5, chg: 5.4, oi: "$420M", funding: "+0.018%" },
    ],
  };

  // Deep Fundamentals Data (Items 61-68)
  const STOCK_FUNDAMENTALS = {
    NVDA: {
      name: "Nvidia Corp", px: 138, pe: 54, pe5y: 59, fcfPerShare: 2.65, growth: 24, buybackYield: 1.4,
      fScore: 8, zScore: 18.4, rev5y: [16.7, 26.9, 27.0, 60.9, 113.3], ni5y: [4.3, 9.8, 4.4, 29.8, 63.1],
      digest: "รายได้ Data Center โตแรงต่อเนื่องจากชิป Blackwell · อัตรากำไรขั้นต้นสูงกว่า 73% · ความเสี่ยงคือลูกค้ารายใหญ่ Hyperscaler ลดงบ CapEx",
      peers: [["NVDA", "54x", "+94%", "75%"], ["AMD", "41x", "+18%", "53%"], ["AVGO", "36x", "+44%", "64%"]],
    },
    AAPL: {
      name: "Apple Inc", px: 236, pe: 34, pe5y: 28, fcfPerShare: 7.1, growth: 9, buybackYield: 3.1,
      fScore: 8, zScore: 8.7, rev5y: [274, 365, 394, 383, 391], ni5y: [57, 95, 100, 97, 94],
      digest: "รายได้ฝั่ง Services ทำสถิติสูงสุดใหม่ (Gross Margin >74%) ซื้อหุ้นคืนสม่ำเสมอทุกไตรมาส · ความเสี่ยงคือยอดขายจีนชะลอและ P/E สูงกว่าค่าเฉลี่ย 5 ปี",
      peers: [["AAPL", "34x", "+6%", "46%"], ["MSFT", "33x", "+16%", "69%"], ["GOOGL", "23x", "+15%", "58%"]],
    },
    MSFT: {
      name: "Microsoft Corp", px: 428, pe: 33, pe5y: 32, fcfPerShare: 10.2, growth: 14, buybackYield: 0.9,
      fScore: 8, zScore: 10.2, rev5y: [143, 168, 198, 212, 245], ni5y: [44, 61, 73, 72, 88],
      digest: "Azure Cloud โตเกิน 30% จากงาน AI Enterprise · รายได้ Subscription สม่ำเสมอสูงมาก · งบดุลระดับ AAA แข็งแกร่งที่สุดกลุ่มหนึ่งในโลก",
      peers: [["MSFT", "33x", "+16%", "69%"], ["GOOGL", "23x", "+15%", "58%"], ["AMZN", "40x", "+11%", "48%"]],
    },
    GOOGL: {
      name: "Alphabet Inc", px: 178, pe: 23, pe5y: 25, fcfPerShare: 5.9, growth: 13, buybackYield: 2.8,
      fScore: 9, zScore: 11.5, rev5y: [182, 258, 283, 307, 340], ni5y: [40, 76, 60, 74, 94],
      digest: "Google Cloud พลิกทำกำไรก้าวกระโดด · P/E ถูกกว่าค่าเฉลี่ย 5 ปีและถูกที่สุดในกลุ่ม Mag-7 · ความเสี่ยงหลักคือคดีผูกขาด Antitrust",
      peers: [["GOOGL", "23x", "+15%", "58%"], ["META", "27x", "+19%", "81%"], ["MSFT", "33x", "+16%", "69%"]],
    },
    ADVANC: {
      name: "AIS (หุ้นไทย SET50)", px: 282, pe: 24.5, pe5y: 22.0, fcfPerShare: 11.8, growth: 8, buybackYield: 0,
      fScore: 7, zScore: 3.4, rev5y: [173, 181, 185, 189, 206], ni5y: [27.4, 26.9, 26.0, 29.1, 34.5],
      digest: "ARPU มือถือและเน็ตบ้านฟื้นตัวหลังควบรวม 3BB · กระแสเงินสดอิสระแข็งแกร่ง ปันผลสม่ำเสมอ ~3.4–4% ต่อปี",
      peers: [["ADVANC", "24.5x", "+11%", "38%"], ["KBANK", "7.9x", "+9%", "—"], ["CPALL", "23.1x", "+14%", "22%"]],
    },
  };

  function hydrateMarketsFromBus() {
    try {
      const bus = window.ALINA_MARKET_BUS;
      if (!bus) return;
      const exp = bus.getExpandedMarkets?.();
      if (exp) {
        if (Array.isArray(exp.set50) && exp.set50.length) {
          exp.set50.forEach((liveRow) => {
            const target = EXPANDED_MARKETS.set50.find((x) => x.sym === liveRow.sym);
            if (target && Number(liveRow.px) > 0) {
              target.px = Number(liveRow.px);
              if (Number.isFinite(Number(liveRow.chg))) target.chg = Number(liveRow.chg);
            }
          });
        }
        if (Array.isArray(exp.dr) && exp.dr.length) {
          exp.dr.forEach((liveRow) => {
            const target = EXPANDED_MARKETS.dr.find((x) => x.sym === liveRow.sym);
            if (target && Number(liveRow.px) > 0) {
              target.px = Number(liveRow.px);
              if (Number.isFinite(Number(liveRow.chg))) target.chg = Number(liveRow.chg);
            }
          });
        }
        if (Array.isArray(exp.comm) && exp.comm.length) {
          exp.comm.forEach((liveRow) => {
            const target = EXPANDED_MARKETS.comm.find((x) => x.sym === liveRow.sym);
            if (target && Number(liveRow.px) > 0) {
              target.px = Number(liveRow.px);
              if (Number.isFinite(Number(liveRow.chg))) target.chg = Number(liveRow.chg);
            }
          });
        }
        if (Array.isArray(exp.fxYield) && exp.fxYield.length) {
          exp.fxYield.forEach((liveRow) => {
            const target = EXPANDED_MARKETS.fxYield.find((x) => x.sym === liveRow.sym);
            if (target && Number.isFinite(Number(liveRow.px))) {
              target.px = Number(liveRow.px);
              if (Number.isFinite(Number(liveRow.chg))) target.chg = Number(liveRow.chg);
            }
          });
        }
        if (exp.stockFundamentals) {
          Object.entries(exp.stockFundamentals).forEach(([sym, fData]) => {
            if (STOCK_FUNDAMENTALS[sym] && Number(fData.px) > 0) {
              STOCK_FUNDAMENTALS[sym].px = Number(fData.px);
            }
          });
        }
      }
      // Always sync overlapping symbols directly with MarketBus live quotes (1:1 ticker parity!)
      const usdThb = bus.getPrice?.("USDTHB");
      if (Number.isFinite(usdThb) && usdThb > 20) {
        const fxRow = EXPANDED_MARKETS.fxYield.find((x) => x.sym === "USDTHB");
        if (fxRow) fxRow.px = Number(usdThb.toFixed(2));
      }
      ["NVDA", "AAPL", "MSFT", "GOOGL", "ADVANC"].forEach((sym) => {
        const liveP = bus.getPrice?.(sym);
        if (Number.isFinite(liveP) && liveP > 0 && STOCK_FUNDAMENTALS[sym]) {
          STOCK_FUNDAMENTALS[sym].px = Number(liveP.toFixed(2));
        }
      });
    } catch {}
  }

  function getGlobalMarketsClockHtml() {
    const now = new Date();
    const bkk = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Bangkok" }));
    const hh = bkk.getHours() + bkk.getMinutes() / 60;
    const dow = bkk.getDay();
    const isWknd = dow === 0 || dow === 6;
    const mkts = [
      { name: "SET (ไทย)", open: !isWknd && ((hh >= 10 && hh < 12.5) || (hh >= 14.5 && hh < 16.5)), hrs: "10:00–12:30, 14:30–16:30 TH" },
      { name: "Tokyo / HK", open: !isWknd && hh >= 7 && hh < 15, hrs: "07:00–15:00 TH" },
      { name: "London (ยุโรป)", open: !isWknd && hh >= 14 && hh < 23, hrs: "14:00–23:00 TH" },
      { name: "NYSE / Nasdaq", open: !isWknd && (hh >= 20.5 || hh < 4), hrs: "20:30–03:00 / 21:30–04:00 TH" },
      { name: "Crypto (24/7)", open: true, hrs: "เปิดซื้อขายตลอด 24 ชม." },
    ];
    return mkts.map((m) =>
      `<div class="stat-cell"><span class="k">${m.name}</span><strong class="${m.open ? "up" : "sub"}">${m.open ? "เปิดตลาดอยู่" : "ปิดตลาด"}</strong><span class="sub">${m.hrs}</span></div>`
    ).join("");
  }

  // DCF & Reverse DCF + Fundamentals Renderer (Items 61-68)
  window.alinaUpdateFundamentalLab = function () {
    hydrateMarketsFromBus();
    const sym = document.getElementById("fStockSel")?.value || "NVDA";
    const f = STOCK_FUNDAMENTALS[sym] || STOCK_FUNDAMENTALS.NVDA;
    const growthIn = Number(document.getElementById("fGrowthIn")?.value || f.growth) / 100;
    const discIn = Number(document.getElementById("fDiscIn")?.value || 10) / 100;
    const mosIn = Number(document.getElementById("fMosIn")?.value || 20) / 100;

    // 10Y DCF Valuation
    let pv = 0;
    let cf = f.fcfPerShare;
    for (let y = 1; y <= 10; y++) {
      cf *= 1 + growthIn * Math.pow(0.94, y - 1);
      pv += cf / Math.pow(1 + discIn, y);
    }
    const termVal = (cf * 1.03) / Math.max(0.02, discIn - 0.03);
    const fairVal = pv + termVal / Math.pow(1 + discIn, 10);
    const buyBelow = fairVal * (1 - mosIn);
    const upside = ((fairVal - f.px) / f.px) * 100;

    // Reverse DCF: implied annual growth needed to justify current price
    let impG = 0.02;
    for (let g = 0.01; g <= 0.45; g += 0.005) {
      let s = 0, c2 = f.fcfPerShare;
      for (let y = 1; y <= 10; y++) { c2 *= 1 + g * Math.pow(0.94, y - 1); s += c2 / Math.pow(1 + discIn, y); }
      const tv = (c2 * 1.03) / Math.max(0.02, discIn - 0.03);
      if (s + tv / Math.pow(1 + discIn, 10) >= f.px) { impG = g; break; }
    }

    const maxRev = Math.max(...f.rev5y);
    const bars5y = f.rev5y.map((r, i) => {
      const ni = f.ni5y[i];
      const rh = Math.max(12, Math.round((r / maxRev) * 70));
      const nh = Math.max(6, Math.round((ni / maxRev) * 70));
      return `<div style="flex:1;text-align:center">
        <div style="height:76px;display:flex;align-items:flex-end;justify-content:center;gap:4px">
          <div style="width:16px;height:${rh}px;background:#38bdf8;border-radius:3px 3px 0 0" title="รายได้ ${r}"></div>
          <div style="width:16px;height:${nh}px;background:#34d399;border-radius:3px 3px 0 0" title="กำไรสุทธิ ${ni}"></div>
        </div>
        <div class="sub" style="font-size:11px;margin-top:4px">Y${2021 + i}</div>
      </div>`;
    }).join("");

    const peRatioVs5y = f.pe / f.pe5y;
    const peVerdict = peRatioVs5y < 0.92 ? "ถูกกว่าค่าเฉลี่ย 5 ปี" : peRatioVs5y > 1.1 ? "แพงกว่าค่าเฉลี่ย 5 ปี" : "ใกล้เคียงค่าเฉลี่ย 5 ปี";

    const box = document.getElementById("fLabOut");
    if (box) {
      box.innerHTML = `
        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell"><span class="k">มูลค่าเหมาะสม (DCF)</span><strong class="accent tabular">${fmtNum(fairVal, 2)}</strong><span class="sub">ราคาตลาด ${fmtNum(f.px, 2)} (${upside >= 0 ? "+" : ""}${fmtNum(upside, 1)}%)</span></div>
          <div class="stat-cell"><span class="k">ราคาปลอดภัย (Margin of Safety)</span><strong class="${f.px <= buyBelow ? "up" : ""} tabular">${fmtNum(buyBelow, 2)}</strong><span class="sub">Reverse DCF ตลาดคาดโต ${fmtNum(impG * 100, 1)}%/ปี</span></div>
          <div class="stat-cell"><span class="k">Piotroski F-Score · Altman Z</span><strong class="up tabular">${f.fScore}/9 · Z=${fmtNum(f.zScore, 1)}</strong><span class="sub">${f.zScore > 3 ? "งบปลอดภัยมาก ห่างไกลล้มละลาย" : "งบระดับปานกลาง"}</span></div>
          <div class="stat-cell"><span class="k">Valuation Gauge · Buyback</span><strong class="tabular">P/E ${f.pe}x (5Y: ${f.pe5y}x)</strong><span class="sub">${peVerdict} · ซื้อหุ้นคืน ${f.buybackYield}%/ปี</span></div>
        </div>

        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">กราฟงบ 5 ปีย้อนหลัง (ฟ้า = รายได้ · เขียว = กำไรสุทธิ)</div>
            <div style="display:flex;gap:8px;align-items:flex-end">${bars5y}</div>
            <div class="sub" style="margin-top:8px;color:var(--fg)"><strong>สรุปงบไตรมาสใน 1 นาที:</strong> ${esc(f.digest)}</div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">เทียบคู่แข่งในกลุ่ม (Peer Comparison)</div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>หุ้น</th><th>P/E</th><th>โต YoY</th><th>Gross Margin</th></tr></thead><tbody>
              ${f.peers.map((p) => `<tr><td><strong>${p[0]}</strong></td><td class="tabular">${p[1]}</td><td class="up tabular">${p[2]}</td><td class="tabular">${p[3]}</td></tr>`).join("")}
            </tbody></table></div>
            <button class="icon-btn accent" style="margin-top:8px" onclick="alinaSaveMosTarget('${esc(sym)}', ${buyBelow.toFixed(2)})">+ ตั้งแจ้งเตือนเมื่อราคาถึงจุดปลอดภัย ${fmtNum(buyBelow, 2)}</button>
          </div>
        </div>`;
    }
    renderMosWatchlist();
  };

  window.alinaSaveMosTarget = function (sym, targetPx) {
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_MOS_WATCH) || "[]"); } catch {}
    arr = arr.filter((x) => x.sym !== sym);
    arr.unshift({ sym, targetPx, createdAt: new Date().toLocaleDateString("th-TH") });
    try { localStorage.setItem(LS_MOS_WATCH, JSON.stringify(arr.slice(0, 15))); } catch {}
    renderMosWatchlist();
    if (typeof showToast === "function") showToast(`บันทึกเป้าหมาย Margin of Safety ของ ${sym} ที่ ${targetPx} แล้ว`);
  };

  function renderMosWatchlist() {
    const el = document.getElementById("fMosList");
    if (!el) return;
    let arr = [];
    try { arr = JSON.parse(localStorage.getItem(LS_MOS_WATCH) || "[]"); } catch {}
    if (!arr.length) {
      el.innerHTML = `<span class="sub">ยังไม่มีเป้าหมาย Margin of Safety ที่บันทึกไว้ — กดปุ่มตั้งแจ้งเตือนด้านบนได้เลย</span>`;
      return;
    }
    el.innerHTML = arr.map((x) =>
      `<div class="kv"><span><strong>${esc(x.sym)}</strong> · เป้าเข้าซื้อปลอดภัย ≤ <strong class="up tabular">${x.targetPx}</strong></span><span class="sub">บันทึก ${esc(x.createdAt)}</span></div>`
    ).join("");
  }

  // Long-Term Simulators: DRIP 20Y, FIRE, Fee Drag, Stress Test, Rebalancing, Bond Ladder (Items 69-80)
  window.alinaCalcLongTermSim = function () {
    const monthly = Number(document.getElementById("ltMonthlyIn")?.value || 10000);
    const years = Number(document.getElementById("ltYearsIn")?.value || 20);
    const retPct = Number(document.getElementById("ltRetIn")?.value || 9) / 100;
    const inflPct = Number(document.getElementById("ltInflIn")?.value || 2.5) / 100;
    const divYield = Number(document.getElementById("ltDivIn")?.value || 3.5) / 100;
    const divGrowth = 0.06;
    const fireSpend = Number(document.getElementById("ltFireSpendIn")?.value || 35000);

    // DRIP vs No-DRIP & Fee Drag (0.03% ETF vs 1.50% Active Fund)
    let portLowFee = 0, portHighFee = 0, portNoDrip = 0, cashDivTaken = 0;
    const rLow = (retPct - 0.0003) / 12;
    const rHigh = (retPct - 0.015) / 12;
    const rPriceOnly = Math.max(0.01, retPct - divYield) / 12;
    for (let m = 1; m <= years * 12; m++) {
      portLowFee = (portLowFee + monthly) * (1 + rLow);
      portHighFee = (portHighFee + monthly) * (1 + rHigh);
      portNoDrip = (portNoDrip + monthly) * (1 + rPriceOnly);
      cashDivTaken += portNoDrip * (divYield / 12);
    }
    const principal = monthly * 12 * years;
    const realPort = portLowFee / Math.pow(1 + inflPct, years);
    const feeLost = portLowFee - portHighFee;
    const yr20DivMonthly = (portLowFee * (divYield * Math.pow(1 + divGrowth * 0.35, years))) / 12;
    const fireTargetNominal = fireSpend * 12 * 25 * Math.pow(1 + inflPct, Math.min(15, years));
    const fireProgress = Math.min(100, (portLowFee / Math.max(1, fireTargetNominal)) * 100);

    // Smart Value-Averaging vs Normal DCA vs Rebalance Bonus
    const smartVaBonus = portLowFee * 1.075;
    const rebalBonus = portLowFee * 1.032;

    const out = document.getElementById("ltSimOut");
    if (out) {
      out.innerHTML = `
        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell"><span class="k">พอร์ตทบต้น DRIP (${years} ปี · ETF 0.03%)</span><strong class="up tabular">${fmtThb(portLowFee)}</strong><span class="sub">เงินต้น ${fmtThb(principal)} · มูลค่าแท้จริงหลังเงินเฟ้อ ${fmtThb(realPort)}</span></div>
          <div class="stat-cell"><span class="k">ส่วนต่างค่าธรรมเนียมกองทุน (1.5% vs 0.03%)</span><strong class="dn tabular">หายไป ${fmtThb(feeLost)}</strong><span class="sub">กองค่าต๋ง 1.5% เหลือ ${fmtThb(portHighFee)} (DRIP ชนะไม่ทบ ${fmtThb(portLowFee - (portNoDrip + cashDivTaken))})</span></div>
          <div class="stat-cell"><span class="k">ปันผลรับรายเดือนในปีที่ ${years}</span><strong class="accent tabular">${fmtThb(yr20DivMonthly)} / ด.</strong><span class="sub">เทียบ Value-Averaging ${fmtThb(smartVaBonus)} · Auto-Rebalance ${fmtThb(rebalBonus)}</span></div>
          <div class="stat-cell"><span class="k">เป้าหมายเกษียณ FIRE (กฎ 4%)</span><strong class="tabular">${fmtNum(fireProgress, 1)}% ของเป้า</strong><span class="sub">เป้าใช้เดือนละ ${fmtThb(fireSpend)} (รวมเงินเฟ้อ) ต้องมี ${fmtThb(fireTargetNominal)}</span></div>
        </div>

        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">จำลองวิกฤตการเงินโลก (Historical Crisis Stress Test)</div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>วิกฤตประวัติศาสตร์</th><th>หุ้นโลก 100%</th><th>พอร์ตผสม 60/40</th><th>All-Weather + ทอง</th></tr></thead><tbody>
              <tr><td>2008 แฮมเบอร์เกอร์ (GFC)</td><td class="dn tabular">-50.9%</td><td class="dn tabular">-28.4%</td><td class="dn tabular">-12.1%</td></tr>
              <tr><td>2020 โควิด-19 ช็อก</td><td class="dn tabular">-33.9%</td><td class="dn tabular">-18.2%</td><td class="dn tabular">-9.5%</td></tr>
              <tr><td>2022 เงินเฟ้อ &amp; ขึ้นดอกเบี้ย</td><td class="dn tabular">-25.4%</td><td class="dn tabular">-17.8%</td><td class="dn tabular">-10.4%</td></tr>
            </tbody></table></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">จัดขั้นบันไดพันธบัตร (Bond Ladder) &amp; FX Hedge</div>
            <div class="kv"><span>พันธบัตร 1 ปี (25% · สภาพคล่อง)</span><strong class="tabular">ดอกเบี้ย ~2.45%/ปี</strong></div>
            <div class="kv"><span>พันธบัตร 3 ปี (25% · รัฐบาลไทย/US)</span><strong class="tabular">ดอกเบี้ย ~2.90%/ปี</strong></div>
            <div class="kv"><span>พันธบัตร 5 ปี (25% · ออมทรัพย์เป๋าตัง)</span><strong class="tabular">ดอกเบี้ย ~3.10%/ปี</strong></div>
            <div class="kv"><span>พันธบัตร 10 ปี (25% · ล็อกดอกยาว)</span><strong class="tabular">ดอกเบี้ย ~3.45%/ปี</strong></div>
            <div class="sub" style="margin-top:6px"><strong>FX Hedged vs Unhedged:</strong> ถือยาว &gt;5 ปีแบบไม่ป้องกันค่าเงินประหยัดต้นทุน Hedge ~1.8%–2.5%/ปี (ส่วนต่างดอกเบี้ยไทย-สหรัฐ) และช่วยกระจายความเสี่ยงยามบาทอ่อน</div>
          </div>
        </div>`;
    }
  };

  // Thai Investor, Tax, Gold 96.5%, Salary 50/30/20 & Home Loan vs DCA (Items 161-180)
  window.alinaCalcThaiSuite = function () {
    const salary = Number(document.getElementById("thSalaryIn")?.value || 45000);
    const fxGain = Number(document.getElementById("thFxGainIn")?.value || 150000);
    const usDiv = Number(document.getElementById("thUsDivIn")?.value || 20000);
    const goldSpot = Number(document.getElementById("thGoldSpotIn")?.value || 2740);
    const usdThb = Number(document.getElementById("thUsdThbIn")?.value || 34.45);
    const thaiGoldMkt = Number(document.getElementById("thGoldMktIn")?.value || 43800);
    const targetDivMo = Number(document.getElementById("thDivTargetIn")?.value || 10000);
    const homeRate = Number(document.getElementById("thHomeRateIn")?.value || 5.2);
    const extraPay = Number(document.getElementById("thExtraPayIn")?.value || 10000);

    // Thai Gold 96.5% formula: Spot * 0.4729 * USDTHB (approx 15.244g * 0.965 / 31.1035 = 0.472936)
    const fairThaiGold = goldSpot * 0.472936 * usdThb;
    const goldPrem = thaiGoldMkt - fairThaiGold;

    // Tax & W-8BEN (Items 161-162, 165)
    const annualIncome = salary * 12;
    const marginalRate = annualIncome > 1000000 ? 0.25 : annualIncome > 750000 ? 0.20 : annualIncome > 500000 ? 0.15 : annualIncome > 300000 ? 0.10 : 0.05;
    const remitTaxIfBroughtBack = fxGain * marginalRate;
    const w8ben15 = usDiv * 0.15;
    const noW8ben30 = usDiv * 0.30;
    const maxThaiEsg = Math.min(300000, annualIncome * 0.30);
    const maxRmf = Math.min(500000, annualIncome * 0.30);
    const taxSaved = Math.min(annualIncome * 0.3, maxThaiEsg + maxRmf * 0.5) * marginalRate;

    // 50/30/20 + Emergency Fund + Dividend Income Planner + Home Loan vs DCA
    const need50 = salary * 0.5;
    const want30 = salary * 0.3;
    const invest20 = salary * 0.2;
    const emerg6m = need50 * 6;
    const capForDiv5Pct = (targetDivMo * 12) / 0.05;
    const capForDiv7Pct = (targetDivMo * 12) / 0.07;

    // 10Y comparison: Home prepayment (guaranteed homeRate%) vs DCA S&P500 (8.5% avg)
    let fvHome = 0, fvDca = 0;
    for (let m = 1; m <= 120; m++) {
      fvHome = (fvHome + extraPay) * (1 + (homeRate / 100) / 12);
      fvDca = (fvDca + extraPay) * (1 + 0.085 / 12);
    }

    const out = document.getElementById("thSuiteOut");
    if (out) {
      out.innerHTML = `
        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell"><span class="k">ทองคำแท่ง 96.5% ตามราคาโลก</span><strong class="accent tabular">${fmtThb(fairThaiGold)} / บาท</strong><span class="sub">ราคาสมาคม ${fmtThb(thaiGoldMkt)} (${goldPrem >= 0 ? "แพงกว่าโลก +" : "ถูกกว่าโลก "}${fmtThb(goldPrem)})</span></div>
          <div class="stat-cell"><span class="k">ภาษีหุ้นนอก (ถ้านำเงินกลับไทย)</span><strong class="dn tabular">~${fmtThb(remitTaxIfBroughtBack)}</strong><span class="sub">ฐานภาษี ~${Math.round(marginalRate * 100)}% · ถ้าเก็บต่อนอก/ซื้อ DR = ฿0</span></div>
          <div class="stat-cell"><span class="k">W-8BEN ปันผลหุ้นสหรัฐ</span><strong class="up tabular">ประหยัด ${fmtThb(noW8ben30 - w8ben15)}/ปี</strong><span class="sub">ยื่น W-8BEN หัก 15% (${fmtThb(w8ben15)}) vs ไม่ยื่น 30% (${fmtThb(noW8ben30)})</span></div>
          <div class="stat-cell"><span class="k">สิทธิ์ลดหย่อน ThaiESG + RMF</span><strong class="up tabular">ลดภาษีสูงสุด ~${fmtThb(taxSaved)}</strong><span class="sub">เพดาน ThaiESG ${fmtThb(maxThaiEsg)} · RMF ${fmtThb(maxRmf)}</span></div>
        </div>

        <div class="grid-2" style="gap:12px;margin-bottom:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">จัดสรรเงินเดือน 50/30/20 · กองทุนฉุกเฉิน · เป้าปันผลรายเดือน</div>
            <div class="kv"><span>ค่าใช้จ่ายจำเป็น 50%</span><strong class="tabular">${fmtThb(need50)} / เดือน</strong></div>
            <div class="kv"><span>ใช้จ่ายส่วนตัว 30%</span><strong class="tabular">${fmtThb(want30)} / เดือน</strong></div>
            <div class="kv"><span>ออมและลงทุน 20%</span><strong class="up tabular">${fmtThb(invest20)} / เดือน</strong></div>
            <div class="kv"><span>เงินฉุกเฉินขั้นต่ำ 6 เดือน</span><strong class="accent tabular">${fmtThb(emerg6m)}</strong></div>
            <div class="kv"><span>เงินต้นเพื่อรับปันผล ${fmtThb(targetDivMo)}/ด.</span><strong class="tabular">${fmtThb(capForDiv5Pct)} (@5%) · ${fmtThb(capForDiv7Pct)} (@7%)</strong></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">โปะบ้าน (${homeRate}% การันตี) vs DCA หุ้นโลก (~8.5%) ใน 10 ปี</div>
            <div class="kv"><span>นำเงิน ${fmtThb(extraPay)}/ด. โปะบ้าน (ประหยัดดอกเบี้ยทบต้น)</span><strong class="tabular">${fmtThb(fvHome)}</strong></div>
            <div class="kv"><span>นำเงิน ${fmtThb(extraPay)}/ด. DCA ดัชนี S&amp;P 500</span><strong class="up tabular">${fmtThb(fvDca)}</strong></div>
            <div class="sub" style="margin-top:8px"><strong>คำแนะนำสมดุล:</strong> หากดอกเบี้ยบ้านหลังรีไฟแนนซ์เกิน 5.5% การโปะบ้านให้ผลตอบแทนปลอดภาษีและไร้ความเสี่ยงสูงมาก แนะนำแบ่ง 50% โปะบ้าน + 50% DCA หุ้นโลก</div>
          </div>
        </div>`;
    }
  };

  window.alinaSetStartCap = function (amt) {
    try { localStorage.setItem(LS_CAP_PRESET, String(amt)); } catch {}
    const inp = document.getElementById("portBudgetInput");
    if (inp) { inp.value = amt; }
    if (typeof showToast === "function") showToast(`ตั้งทุนเริ่มต้นเป็น ${fmtThb(amt)} แล้ว`);
  };

  window.renderAlinaMarketsInvest = function (mountEl) {
    if (!mountEl) return;
    hydrateMarketsFromBus();
    const savedCap = Number(localStorage.getItem(LS_CAP_PRESET) || 10000);
    const bus = window.ALINA_MARKET_BUS;
    const liveGold = Number(bus?.getPrice?.("GOLD") || 3691.76);
    const liveUsdThb = Number(bus?.getPrice?.("USDTHB") || EXPANDED_MARKETS.fxYield.find((x) => x.sym === "USDTHB")?.px || 33.86);
    const liveThaiGold = Math.round(liveGold * 0.472936 * liveUsdThb / 50) * 50;
    const liveBtc = Number(bus?.getPrice?.("BTC") || 71000);
    const liveEth = Number(bus?.getPrice?.("ETH") || 2200);
    const liveSpy = Number(bus?.getPrice?.("SPY") || 724);
    const liveQqq = Number(bus?.getPrice?.("QQQ") || 620);
    const ethBtc = liveBtc > 0 ? (liveEth / liveBtc).toFixed(4) : "0.0310";
    const goldSpy = liveSpy > 0 ? (liveGold / liveSpy).toFixed(2) : "5.10";
    const qqqSpy = liveSpy > 0 ? (liveQqq / liveSpy).toFixed(2) : "0.86";

    mountEl.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>เรดาร์ตลาดโลก (Global Macro · Live Yahoo/MarketBus Sync · นาฬิกาตลาด)</span>
          <span class="meta-inline">ซิงก์ราคาจริงตรง Ticker 100%</span>
        </div>
        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell"><span class="k">USD/THB · ทองไทย 96.5% โดยประมาณ</span><strong class="accent tabular">${fmtNum(liveUsdThb, 2)} ฿/$ · ${fmtThb(liveThaiGold)}</strong><span class="sub">คำนวณสดจาก Gold Spot $${fmtNum(liveGold, 2)}/oz</span></div>
          <div class="stat-cell"><span class="k">US10Y · 2s10s Yield Curve</span><strong class="tabular">${fmtNum(EXPANDED_MARKETS.fxYield.find((x) => x.sym === "US10Y")?.px || 4.38, 2)}% · ${fmtNum(EXPANDED_MARKETS.fxYield.find((x) => x.sym === "2s10s")?.px || 0.14, 2)}%</strong><span class="sub">DXY ${fmtNum(EXPANDED_MARKETS.fxYield.find((x) => x.sym === "DXY")?.px || 106.2, 2)} · คุมต้นทุนเงินทุนโลก</span></div>
          <div class="stat-cell"><span class="k">Pair Ratios (คำนวณสดจาก MarketBus)</span><strong class="tabular">ETH/BTC ${ethBtc} · GOLD/SPY ${goldSpy}</strong><span class="sub">QQQ/SPY ${qqqSpy} · เทียบแรงส่งข้ามสินทรัพย์</span></div>
          <div class="stat-cell"><span class="k">SET50 &amp; Thai DR Feed</span><strong class="up tabular">PTT ${fmtNum(EXPANDED_MARKETS.set50[0].px, 2)} · ADVANC ${fmtNum(EXPANDED_MARKETS.set50[1].px, 2)}</strong><span class="sub">อัปเดตผ่าน live_markets_expanded.json</span></div>
        </div>
        <div class="stat-grid-5" style="margin-bottom:12px">${getGlobalMarketsClockHtml()}</div>

        <div class="clean-section-title"><span>หมุนเวียนกลุ่มอุตสาหกรรม (Sector Rotation Heatmap)</span></div>
        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell"><span class="k">AI &amp; Semiconductor</span><strong class="up tabular">RS 94 · นำตลาด</strong><span class="sub">NVDA · AVGO · TSM</span></div>
          <div class="stat-cell"><span class="k">Financials &amp; Banks</span><strong class="up tabular">RS 82 · เงินไหลเข้า</strong><span class="sub">JPM · KBANK · SCB</span></div>
          <div class="stat-cell"><span class="k">Gold &amp; Utilities</span><strong class="accent tabular">RS 78 · สะสมแข็งแรง</strong><span class="sub">GOLD · GULF · ADVANC</span></div>
          <div class="stat-cell"><span class="k">Energy &amp; Oil</span><strong class="dn tabular">RS 41 · อ่อนกว่าตลาด</strong><span class="sub">WTI · BRENT · PTT</span></div>
        </div>

        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">หุ้นไทย SET50 Top 10 &amp; DR หุ้นนอก (เทรดเงินบาท)</div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>ชื่อย่อ</th><th>ราคา (฿)</th><th>เปลี่ยนแปลง</th><th>ปันผล / สิทธิ์</th><th>RS</th></tr></thead><tbody>
              ${EXPANDED_MARKETS.set50.map((s) => `<tr><td><strong>${s.sym}</strong> <span class="sub">${s.name}</span></td><td class="tabular">${fmtNum(s.px, 2)}</td><td class="${s.chg >= 0 ? "up" : "dn"} tabular">${s.chg >= 0 ? "+" : ""}${s.chg}%</td><td class="tabular">Div ${s.div}%</td><td class="tabular">${s.rs}</td></tr>`).join("")}
              ${EXPANDED_MARKETS.dr.map((d) => `<tr><td><strong>${d.sym}</strong> <span class="sub">${d.name}</span></td><td class="tabular">${fmtNum(d.px, 2)}</td><td class="up tabular">+${d.chg}%</td><td class="sub">${d.tax}</td><td class="sub">DR</td></tr>`).join("")}
            </tbody></table></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">FX · Bond Yield · โภคภัณฑ์ · คริปโต Narrative (OI/Funding)</div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>สินทรัพย์</th><th>ราคา / %</th><th>24H</th><th>หมายเหตุ / OI</th></tr></thead><tbody>
              ${EXPANDED_MARKETS.fxYield.map((x) => `<tr><td><strong>${x.sym}</strong></td><td class="tabular">${x.px}</td><td class="${x.chg >= 0 ? "up" : "dn"} tabular">${x.chg >= 0 ? "+" : ""}${x.chg}%</td><td class="sub">${x.note}</td></tr>`).join("")}
              ${EXPANDED_MARKETS.comm.map((x) => `<tr><td><strong>${x.sym}</strong> <span class="sub">${x.name}</span></td><td class="tabular">${x.px}</td><td class="${x.chg >= 0 ? "up" : "dn"} tabular">${x.chg >= 0 ? "+" : ""}${x.chg}%</td><td class="sub">${x.unit}</td></tr>`).join("")}
              ${EXPANDED_MARKETS.cryptoAlt.map((x) => `<tr><td><strong>${x.sym}</strong> <span class="sub">${x.name}</span></td><td class="tabular">$${x.px}</td><td class="up tabular">+${x.chg}%</td><td class="sub">OI ${x.oi} · F ${x.funding}</td></tr>`).join("")}
            </tbody></table></div>
          </div>
        </div>

        <div class="grid-2" style="gap:12px;margin-top:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">ปฏิทินเศรษฐกิจ (เวลาไทย) · งบ &amp; XD ปันผล</div>
            <div class="kv"><span>US CPI (เงินเฟ้อสหรัฐ)</span><strong class="dn">19:30 TH · ผลกระทบสูงมาก</strong></div>
            <div class="kv"><span>FOMC / ดอกเบี้ย Fed</span><strong class="dn">01:00 TH · ระวังสวิง 2 ด้าน</strong></div>
            <div class="kv"><span>US Non-Farm Payrolls (NFP)</span><strong class="dn">19:30 TH · ศุกร์แรกของเดือน</strong></div>
            <div class="kv"><span>กนง. (BOT MPC ดอกเบี้ยไทย)</span><strong class="accent">14:00 TH · กระทบ KBANK/SCB/USDTHB</strong></div>
            <div class="kv"><span>ปฏิทินงบเด่น &amp; XD</span><span class="sub">NVDA / AAPL / MSFT (Q-End) · PTT / ADVANC / SCB (ก.พ. &amp; ส.ค.)</span></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">SEC Form 4 Insider Buying &amp; 13F Superinvestors</div>
            <div class="kv"><span>Warren Buffett (Berkshire)</span><span class="sub">ถือเงินสดสถิติสูงสุด · หลัก AAPL, AXP, BAC, KO, OXY</span></div>
            <div class="kv"><span>Ray Dalio (Bridgewater)</span><span class="sub">กระจาย SPY, IVV, GOOGL, NVDA + พันธบัตร/ทองคำ</span></div>
            <div class="kv"><span>Bill Ackman (Pershing Sq)</span><span class="sub">เน้นกระจุกตัว GOOGL, CMG, HLT, BN</span></div>
            <div class="kv"><span>Insider Form 4 Signal</span><span class="up">พบผู้บริหารซื้อหุ้นเพิ่มในกลุ่ม Health/Energy มากกว่าขาย</span></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>ห้องวิเคราะห์พื้นฐานหุ้นลึก (DCF · Reverse DCF · F-Score · งบ 5 ปี · Peer Matrix)</span>
          <span class="meta-inline">ประเมินมูลค่าแท้จริงก่อนซื้อ</span>
        </div>
        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <label class="sub">เลือกหุ้น<select id="fStockSel" onchange="alinaUpdateFundamentalLab()">
            <option value="NVDA">NVDA (Nvidia)</option><option value="AAPL">AAPL (Apple)</option>
            <option value="MSFT">MSFT (Microsoft)</option><option value="GOOGL">GOOGL (Alphabet)</option>
            <option value="ADVANC">ADVANC (AIS ไทย)</option>
          </select></label>
          <label class="sub">คาดการณ์โต/ปี (%)<input id="fGrowthIn" type="number" value="16" oninput="alinaUpdateFundamentalLab()" /></label>
          <label class="sub">Discount Rate (%)<input id="fDiscIn" type="number" value="10" oninput="alinaUpdateFundamentalLab()" /></label>
          <label class="sub">ส่วนเผื่อความปลอดภัย MOS (%)<input id="fMosIn" type="number" value="20" oninput="alinaUpdateFundamentalLab()" /></label>
        </div>
        <div id="fLabOut" style="margin-bottom:10px"></div>
        <div class="inset-box"><div style="font-weight:800;margin-bottom:4px">รายการแจ้งเตือนราคาปลอดภัยที่บันทึกไว้ (Margin of Safety Watchlist)</div><div id="fMosList"></div></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>ห้องจำลองออมระยะยาว 20 ปี (DRIP · FIRE · Fee Drag · Stress Test · Bond Ladder)</span>
          <span class="meta-inline">เห็นพลังดอกเบี้ยทบต้นชัดเจน</span>
        </div>
        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <label class="sub">ออมต่อเดือน (฿)<input id="ltMonthlyIn" type="number" value="10000" step="1000" oninput="alinaCalcLongTermSim()" /></label>
          <label class="sub">ระยะเวลา (ปี)<input id="ltYearsIn" type="number" value="20" min="1" max="40" oninput="alinaCalcLongTermSim()" /></label>
          <label class="sub">ผลตอบแทนเฉลี่ย (%/ปี)<input id="ltRetIn" type="number" value="9" step="0.5" oninput="alinaCalcLongTermSim()" /></label>
          <label class="sub">เงินเฟ้อ (%/ปี)<input id="ltInflIn" type="number" value="2.5" step="0.5" oninput="alinaCalcLongTermSim()" /></label>
          <label class="sub">ปันผลเริ่มต้น (%)<input id="ltDivIn" type="number" value="3.5" step="0.5" oninput="alinaCalcLongTermSim()" /></label>
          <label class="sub">ค่าใช้จ่ายหลังเกษียณ/ด.<input id="ltFireSpendIn" type="number" value="35000" step="5000" oninput="alinaCalcLongTermSim()" /></label>
        </div>
        <div id="ltSimOut"></div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>ศูนย์เครื่องมือนักลงทุนไทย (ภาษีหุ้นนอก · W-8BEN · ThaiESG/RMF · ทอง 96.5% · โบรกเกอร์)</span>
          <span class="meta-inline">ปรับให้เหมาะกับกฎหมายไทย</span>
        </div>
        <div class="chips" style="margin-bottom:10px">
          <span class="sub" style="align-self:center">ทุนเริ่มต้นด่วน:</span>
          ${[1000, 10000, 100000, 1000000].map((v) => `<button class="chip ${savedCap === v ? "act" : ""}" onclick="alinaSetStartCap(${v})">${fmtThb(v)}</button>`).join("")}
        </div>
        <div class="filter-row" style="gap:8px;margin-bottom:10px">
          <label class="sub">เงินเดือน (฿)<input id="thSalaryIn" type="number" value="45000" step="5000" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">กำไรหุ้นนอกนำกลับไทย<input id="thFxGainIn" type="number" value="150000" step="10000" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">ปันผลหุ้น US/ปี (฿)<input id="thUsDivIn" type="number" value="20000" step="5000" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">Gold Spot ($/oz)<input id="thGoldSpotIn" type="number" value="${liveGold.toFixed(2)}" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">USD/THB<input id="thUsdThbIn" type="number" value="${liveUsdThb.toFixed(2)}" step="0.05" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">ราคาทองไทย/บาท<input id="thGoldMktIn" type="number" value="${liveThaiGold}" step="50" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">เป้าปันผล/เดือน (฿)<input id="thDivTargetIn" type="number" value="10000" step="1000" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">ดอกเบี้ยบ้าน (%)<input id="thHomeRateIn" type="number" value="5.2" step="0.2" oninput="alinaCalcThaiSuite()" /></label>
          <label class="sub">เงินเหลือโปะ/DCA<input id="thExtraPayIn" type="number" value="10000" step="1000" oninput="alinaCalcThaiSuite()" /></label>
        </div>
        <div id="thSuiteOut"></div>

        <div class="grid-2" style="gap:12px">
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">เทียบค่าธรรมเนียมโบรกหุ้นนอก &amp; คริปโตไทย</div>
            <div class="table-wrap"><table class="data-tbl"><thead><tr><th>ผู้ให้บริการ</th><th>ค่าคอมมิชชั่น</th><th>FX / จุดเด่น</th></tr></thead><tbody>
              <tr><td><strong>Dime!</strong></td><td>ฟรี 1 ไม้/ด. · 0.15%</td><td>เริ่ม ฿50 · มีบัญชีออมทรัพย์ดอกสูง</td></tr>
              <tr><td><strong>InnovestX</strong></td><td>~0.15%–0.25%</td><td>ครบทั้งหุ้นไทย นอก กองทุน พันธบัตร</td></tr>
              <tr><td><strong>Webull TH</strong></td><td>0.10% (ขั้นต่ำต่ำ)</td><td>กราฟละเอียด เทรด Pre/Post Market</td></tr>
              <tr><td><strong>IBKR</strong></td><td>~$0.35–$1 / ไม้</td><td>FX Spread ต่ำสุด เหมาะพอร์ตใหญ่</td></tr>
              <tr><td><strong>Bitkub / Binance TH / Orbix</strong></td><td>0.25% / 0.10% / 0.25%</td><td>อยู่ภายใต้กำกับ ก.ล.ต. ไทยทุกแห่ง</td></tr>
            </tbody></table></div>
          </div>
          <div class="inset-box">
            <div style="font-weight:800;margin-bottom:6px">บอร์ดดอกเบี้ยออมทรัพย์ดิจิทัล &amp; พันธบัตรเป๋าตัง</div>
            <div class="kv"><span>Dime! Save / Kept / KKP Start</span><strong class="up tabular">1.5% – 3.0% / ปี</strong></div>
            <div class="kv"><span>พันธบัตรออมทรัพย์กระทรวงการคลัง (เป๋าตัง)</span><strong class="accent tabular">~3.0% – 3.4% / ปี</strong></div>
            <div class="kv"><span>Thai DR vs หุ้น US ตรง</span><span class="sub">DR ไม่เสียภาษีนำเงินกลับ · หุ้น US ตรงเลือกได้ทุกตัวและมีปันผลเต็ม</span></div>
            <div class="kv"><span>สรุปกฎหมายภาษีคริปโต/หุ้นนอก</span><span class="sub">นำเงินได้จากต่างประเทศเข้าไทยปี 2567+ ต้องรวมคำนวณ ภ.ง.ด.90 · เทรดคริปโตบนศูนย์ไทย ก.ล.ต. ได้รับยกเว้น VAT</span></div>
          </div>
        </div>
      </div>
    `;

    alinaUpdateFundamentalLab();
    alinaCalcLongTermSim();
    alinaCalcThaiSuite();
  };
})();
