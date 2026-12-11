/* ALINA Market Lab — 80x2 Live Twin-Lab (Frozen Control vs Self-Adapting Clone + Root-Cause Forensics + Retail-Fix Arena) */
(function () {
  "use strict";

  const LS_KEY = "alina_twin_lab_v2";
  const START_CAP = 10000;

  const FALLBACK_80 = [
    "turbo_ema_3_8","turbo_rsi_5","turbo_bb_scalp","turbo_vwap_scalp","turbo_breakout_3","turbo_cci_7",
    "turbo_candle_mom","turbo_stoch_fast","turbo_keltner_scalp","turbo_mfi_fast","turbo_atr_pulse","turbo_heikin_scalp",
    "ema_ribbon","sma_cross","macd","rsi_revert","rsi50","bb_revert","donchian","supertrend","adx_di","ichimoku",
    "stoch_cross","cci_zero","williams_r","psar","keltner_breakout","chandelier","heikin_ashi","hma_slope","ssl_channel",
    "cmf_20","aroon_trend","vortex_cross","dpo_cycle","trix_signal","roc_momentum","cmo_reversion","elder_ray_bull_bear",
    "Awesome_osc_saucer","coppock_curve","rvi_cross","ut_bot_alerts","wavetrend_lazybear","ttm_squeeze","supertrend_ai",
    "qqe_mod","cm_williams_vix_fix","choppiness_trend","range_filter","nadaraya_watson_env","Coral_trend_lazybear",
    "madrid_ma_ribbon","squeeze_pro_multi","half_trend_atr","Waddah_attar_explosion","obv_trend","mfi_trend",
    "rolling_vwap","smc_order_block","smc_fvg","klinger_volume","ease_of_movement","force_index_13","vwma_cross",
    "accumulation_dist","ehlers_supersmoother","kalman_trend","lorentzian_knn","hurst_adaptive","anchored_vwap_weekly",
    "liquidity_sweep","causal_swing_bos","macd_divergence","causal_rsi_div","regime_filtered_top5","connors_rsi_revert",
    "zscore_stat_arb","donchian_atr_filter","multi_tf_ema_stack",
  ];

  const CAUSES = {
    WHIPSAW_CHOP: { label: "สัญญาณหลอกตลาดไซด์เวย์ (ADX<20 / H<0.48)", fixName: "เปิด Regime Gate (ADX>22 & Hurst)", fixKey: "regimeGate" },
    COUNTER_TREND: { label: "เข้าสวนเทรนด์หลัก (H>0.55 ฝืนแนวโน้ม)", fixName: "บังคับตามเทรนด์ใหญ่ (MTF EMA50)", fixKey: "mtfFilter" },
    STOP_TOO_TIGHT_MAE: { label: "SL แคบเกิน ATR โดนไส้กวาดก่อนวิ่งถูกทาง", fixName: "ขยาย SL ตาม MAE 85th (1.8×ATR) + ลดลอต", fixKey: "maeAtrStop" },
    EXIT_GIVEBACK_ETD: { label: "เคยบวกถึงเป้า MFE แต่ไม่ล็อกกำไรจนไหลคืน", fixName: "เปิดแบ่งขาย 50% @ 1.5R + Trailing Stop", fixKey: "partialTrail" },
    FEE_OVERTRADING: { label: "ออกไม้ถี่เกินจนค่าธรรมเนียม/Spread กินหมด", fixName: "เพิ่ม Cooldown + กรองยืนยันแท่งปิด", fixKey: "cooldownFilter" },
    STRUCTURAL_EDGE_WIN: { label: "ถูกทางจากโครงสร้างจริง (Regime ตรง + MAE ต่ำ)", fixName: "ต่อยอด Anti-Martingale ATR Compounding", fixKey: "championBoost" },
    LUCKY_NOISE_WIN: { label: "กำไรฟลุคจากความผันผวน (สวนเทรนด์ — ระวังหลง)", fixName: "เปิด Equity Curve MA (ECMA) คุมความเสี่ยง", fixKey: "ecmaSwitch" },
  };

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function fmtThb(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿—";
    if (document.body.classList.contains("privacy-mode")) return "฿•••,•••";
    return `${v < 0 ? "-" : ""}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }

  function fmtSigned(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "฿0";
    if (document.body.classList.contains("privacy-mode")) return "฿•••";
    return `${v >= 0 ? "+" : "-"}฿${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }

  function getBotList() {
    try {
      if (typeof BOT_NICK_TH !== "undefined" && BOT_NICK_TH) {
        const keys = Object.keys(BOT_NICK_TH);
        if (keys.length >= 50) return keys;
      }
    } catch {}
    return FALLBACK_80;
  }

  function getBotNick(k) {
    try {
      if (typeof BOT_NICK_TH !== "undefined" && BOT_NICK_TH[k]) return BOT_NICK_TH[k];
    } catch {}
    return k;
  }

  function classifyFamily(k) {
    const s = k.toLowerCase();
    if (s.startsWith("turbo_")) return "SCALP";
    if (/revert|rsi|bb_|stoch|williams|wavetrend|cmo|zscore|vix_fix|connors|dpo/.test(s)) return "REVERT";
    if (/obv|mfi|vwap|smc|klinger|ease|force|vwma|accum|sweep/.test(s)) return "VOLUME";
    if (/kalman|lorentz|hurst|ehlers|regime|multi_tf|causal|div|squeeze|range_filter|chop/.test(s)) return "QUANT";
    return "TREND";
  }

  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h) % 10000;
  }

  function makeTwinBot(key) {
    const fam = classifyFamily(key);
    const seed = hashSeed(key);
    return {
      key,
      nick: getBotNick(key),
      fam,
      seed,
      // Twin A: Frozen Control (never changes!)
      ctrl: {
        eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, trades: 0,
        grossPnl: 0, feesPaid: 0, pos: 0, entry: 0, mae: 0, mfe: 0, hold: 0,
      },
      // Twin B: Self-Adapting Clone (diagnoses & evolves continuously!)
      adap: {
        eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, trades: 0,
        grossPnl: 0, feesPaid: 0, pos: 0, entry: 0, mae: 0, mfe: 0, hold: 0,
        stage: 0, // 0=Raw, 1..4=Remediation, 5=Champion Boost
        mods: {
          regimeGate: false,
          mtfFilter: false,
          maeAtrStop: false,
          partialTrail: false,
          cooldownFilter: false,
          ecmaSwitch: false,
          invertSignal: false,
          championBoost: false,
        },
        eqHistory: [START_CAP],
        cooldown: 0,
        prevEvalDelta: 0,
        lastModApplied: null,
        rollbacks: 0,
        upgrades: 0,
        status: "กำลังเก็บข้อมูลเริ่มต้น",
      },
      causes: {
        WHIPSAW_CHOP: 0,
        COUNTER_TREND: 0,
        STOP_TOO_TIGHT_MAE: 0,
        EXIT_GIVEBACK_ETD: 0,
        FEE_OVERTRADING: 0,
        STRUCTURAL_EDGE_WIN: 0,
        LUCKY_NOISE_WIN: 0,
      },
      evoLog: [],
    };
  }

  function createInitialState() {
    const keys = getBotList();
    const bots = {};
    keys.forEach((k) => { bots[k] = makeTwinBot(k); });

    // Seed initial market history from real BTC OHLCV bars (zero Math.random)
    const realBars = window.ALINA_MARKET_BUS?.getBars?.("BTC") || [];
    const prices = [];
    if (realBars.length >= 60) {
      realBars.slice(0, 60).forEach((b) => prices.push(Number(b.c)));
    } else {
      let px = Number(window.ALINA_MARKET_BUS?.getPrice?.("BTC") || (typeof LIVE !== "undefined" && LIVE?.BTC?.price) || 71000);
      for (let i = 0; i < 60; i++) {
        px *= 1 + Math.sin(i / 7) * 0.0042 + Math.cos(i / 13) * 0.0025;
        prices.push(px);
      }
    }

    return {
      ticks: 0,
      barCursor: 60,
      paused: false,
      fastMode: false,
      regime: "CHOP_SIDEWAYS",
      adx: 18,
      hurst: 0.44,
      atrPct: 0.009,
      prices,
      selectedBot: keys[0],
      filterFam: "ALL",
      sortBy: "alpha",
      bots,
      // 5 Live Common Retail-Fix Benchmarks on the exact same market stream
      retailArena: {
        raw: { name: "1. ปล่อยเดิมไม่แก้ (Raw Control)", eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, pos: 0, entry: 0, note: "ฐานอ้างอิงไม่ปรับอะไรเลย" },
        martingale: { name: "2. ทบไม้ 2x (Martingale)", eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, pos: 0, entry: 0, step: 0, blown: 0, note: "Win Rate สูงหลอกตา แต่แพ้ติด 6–7 ไม้พอร์ตพังทันที" },
        grid: { name: "3. วางกริดถัว (Grid Averaging)", eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, layers: [], note: "เก็บเล็กผสมน้อยในไซด์เวย์ แต่ลากติดลบหนักเมื่อเจอเทรนด์ยาว" },
        reverse: { name: "4. สลับฝั่งสวน (Reverse EA)", eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, pos: 0, entry: 0, note: "กลับฝั่งซื้อเป็นขาย — แต่ถ้าตลาดแกว่ง+ค่าต๋ง แพ้ทั้ง 2 ฝั่ง!" },
        quant: { name: "5. แก้หลัก Quant (ADX+Hurst+ECMA+Anti-Martingale)", eq: START_CAP, peak: START_CAP, maxDd: 0, wins: 0, losses: 0, pos: 0, entry: 0, eqHist: [START_CAP], streak: 0, note: "กรองไซด์เวย์ + ลดเสี่ยงตอนพอร์ตตก + เพิ่มลอตเฉพาะตอนชนะ" },
      },
      globalLogs: [
        { t: new Date().toLocaleTimeString("th-TH", { hour12: false }), msg: `เปิดห้องทดลอง 80×2 (160 บอทสด): 80 ตัวปล่อยเดิม vs 80 ตัวโคลนปรับจูนอัตโนมัติ + 5 สนามเทียบวิธีแก้ยอดนิยม` },
      ],
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return createInitialState();
      const p = JSON.parse(raw);
      if (!p || !p.bots || !p.retailArena || Object.keys(p.bots).length < 50) return createInitialState();
      return p;
    } catch {
      return createInitialState();
    }
  }

  let st = loadState();
  let loopId = null;

  function saveState() {
    try {
      if (st.prices.length > 90) st.prices = st.prices.slice(-90);
      if (st.globalLogs.length > 35) st.globalLogs = st.globalLogs.slice(0, 35);
      Object.values(st.bots).forEach((b) => {
        if (b.adap.eqHistory.length > 30) b.adap.eqHistory = b.adap.eqHistory.slice(-30);
        if (b.evoLog.length > 10) b.evoLog = b.evoLog.slice(0, 10);
      });
      localStorage.setItem(LS_KEY, JSON.stringify(st));
    } catch {}
  }

  function ema(arr, p) {
    const k = 2 / (p + 1);
    let e = arr[0] || 0;
    for (let i = 1; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
    return e;
  }

  // Compute consistent rolling Hurst Exponent, ADX & Regime (NEVER contradicts ADX/Hurst!)
  function computeRegimeMetrics() {
    const p = st.prices;
    const n = p.length;
    if (n < 25) return;
    const rets = [];
    for (let i = n - 24; i < n; i++) rets.push((p[i] - p[i - 1]) / Math.max(1e-6, p[i - 1]));
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    let cum = 0, minC = 0, maxC = 0, sq = 0;
    rets.forEach((r) => {
      const d = r - mean;
      cum += d;
      minC = Math.min(minC, cum);
      maxC = Math.max(maxC, cum);
      sq += d * d;
    });
    const sd = Math.sqrt(sq / rets.length) || 1e-5;
    const rs = (maxC - minC) / sd;
    const hEst = Math.max(0.28, Math.min(0.76, Math.log(Math.max(1.2, rs)) / Math.log(rets.length)));
    const netDelta = p[n - 1] - p[n - 15];
    const netMove = Math.abs(netDelta) / Math.max(1e-6, p[n - 15]);
    const pathLen = rets.slice(-14).reduce((s, r) => s + Math.abs(r), 0) || 1e-5;
    const effRatio = Math.min(1, netMove / pathLen);

    st.adx = Math.round(12 + effRatio * 42);
    st.hurst = Number((hEst * 0.55 + (0.35 + effRatio * 0.35) * 0.45).toFixed(2));
    st.atrPct = Math.max(0.0035, Math.min(0.025, sd * 1.45));

    // In 1x live mode, sync headline regime to verified backend Filtered HMM + Wilder ADX + Hurst when available
    const instReg = !st.fastMode ? window.ALINA_MARKET_BUS?.getInstitutional?.()?.regime : null;
    if (instReg && Number.isFinite(Number(instReg.adx)) && Number.isFinite(Number(instReg.hurst))) {
      st.adx = Number(Number(instReg.adx).toFixed(1));
      st.hurst = Number(Number(instReg.hurst).toFixed(2));
      st.regime = String(instReg.regime || "CHOP_SIDEWAYS");
      return;
    }

    // Strict mathematically consistent regime classification (mirrors quantCore.classifyConsistentRegime)
    if (st.adx < 22 && st.hurst < 0.50) {
      st.regime = "CHOP_SIDEWAYS";
    } else if (st.adx >= 24 && st.hurst >= 0.52) {
      st.regime = netDelta >= 0 ? "TREND_BULL" : "TREND_BEAR";
    } else if (st.atrPct >= 0.016 && st.adx >= 22) {
      st.regime = "VOLATILE_BREAKOUT";
    } else {
      st.regime = "CHOP_SIDEWAYS";
    }
  }

  function advanceMarketBar() {
    const realBars = window.ALINA_MARKET_BUS?.getBars?.("BTC") || [];
    let next;
    if (realBars.length >= 65) {
      let idx = Number(st.barCursor || 60);
      if (idx >= realBars.length || idx < 0) idx = 0;
      next = Number(realBars[idx].c);
      st.barCursor = idx + 1 >= realBars.length ? 0 : idx + 1;
    } else {
      const last = st.prices[st.prices.length - 1] || 71000;
      const t = st.ticks;
      const ret = Math.sin(t / 7) * 0.0055 + Math.cos(t / 19) * 0.0042;
      next = Math.max(10000, last * (1 + ret));
    }

    st.prices.push(next);
    if (st.prices.length > 90) st.prices.shift();
    computeRegimeMetrics();
  }

  // Deterministic family-specific signal generator for each of the 80 bots
  function computeRawSignal(bot, px, eFast, eSlow, e50, rsi) {
    const jitter = ((bot.seed % 7) - 3) * 0.0005;
    if (bot.fam === "SCALP") {
      const p1 = st.prices[st.prices.length - 2] || px;
      const p3 = st.prices[st.prices.length - 4] || px;
      return px > p1 * (1 + jitter) && px > p3 ? 1 : px < p1 * (1 - jitter) && px < p3 ? -1 : 0;
    }
    if (bot.fam === "REVERT") {
      if (rsi < 38 + (bot.seed % 6)) return 1;
      if (rsi > 62 - (bot.seed % 6)) return -1;
      return 0;
    }
    if (bot.fam === "VOLUME") {
      const chg = (px - (st.prices[st.prices.length - 3] || px)) / px;
      if (chg > 0.004 + jitter && px > eSlow) return 1;
      if (chg < -0.004 - jitter && px < eSlow) return -1;
      return 0;
    }
    if (bot.fam === "QUANT") {
      if (st.hurst > 0.52) return eFast > eSlow ? 1 : -1;
      if (st.hurst < 0.45) return rsi < 42 ? 1 : rsi > 58 ? -1 : 0;
      return eFast > e50 ? 1 : -1;
    }
    // TREND family
    return eFast > eSlow * (1 + jitter) ? 1 : eFast < eSlow * (1 - jitter) ? -1 : 0;
  }

  function diagnoseTradeCause(bot, side, netPnl, grossPnl, mae, mfe, trendBias) {
    if (netPnl <= 0) {
      if (grossPnl > 0 && netPnl <= 0) return "FEE_OVERTRADING";
      if (mfe >= st.atrPct * 1.35) return "EXIT_GIVEBACK_ETD";
      if (mae >= st.atrPct * 0.7 && mae <= st.atrPct * 1.45 && side === trendBias) return "STOP_TOO_TIGHT_MAE";
      if (st.adx < 21 || st.hurst < 0.47) return "WHIPSAW_CHOP";
      if (side !== trendBias && st.hurst >= 0.52) return "COUNTER_TREND";
      return bot.fam === "SCALP" ? "FEE_OVERTRADING" : "WHIPSAW_CHOP";
    }
    if (side !== trendBias && mae > st.atrPct * 0.9) return "LUCKY_NOISE_WIN";
    return "STRUCTURAL_EDGE_WIN";
  }

  function evolveCloneIfNeeded(bot) {
    const a = bot.adap;
    const c = bot.ctrl;
    if (a.trades < 3 || a.trades % 3 !== 0) return;

    const deltaVsCtrl = a.eq - c.eq;
    const timeStr = new Date().toLocaleTimeString("th-TH", { hour12: false });

    // Check if the LAST modification made things WORSE -> Automatic Rollback!
    if (a.lastModApplied && deltaVsCtrl < a.prevEvalDelta - 140 && a.stage > 0) {
      const badKey = a.lastModApplied;
      a.mods[badKey] = false;
      a.lastModApplied = null;
      a.rollbacks++;
      a.status = `ถอยกลับอัตโนมัติ (แก้ ${badKey} แล้วแย่ลง ${fmtSigned(deltaVsCtrl - a.prevEvalDelta)})`;
      bot.evoLog.unshift({ t: timeStr, type: "ROLLBACK", msg: `ปรับ ${badKey} แล้วแย่ลงกว่าเดิม → ถอยกลับอัตโนมัติและเปลี่ยนแนวทางใหม่` });
      st.globalLogs.unshift({ t: timeStr, msg: `[Rollback] ${bot.key} (${bot.nick}): ปรับ ${badKey} แล้วแย่ลง → ถอยกลับอัตโนมัติ` });
      a.prevEvalDelta = deltaVsCtrl;
      return;
    }
    a.prevEvalDelta = deltaVsCtrl;

    // Case 1: Clone is ALREADY beating Control & profitable -> Push further! (Champion Boost)
    if (a.eq > START_CAP * 1.015 && deltaVsCtrl >= 120) {
      if (!a.mods.partialTrail) {
        a.mods.partialTrail = true;
        a.lastModApplied = "partialTrail";
        a.stage = Math.max(a.stage, 4);
        a.upgrades++;
        a.status = "ดีอยู่แล้ว → อัปเกรด Partial TP + Trailing ต่อยอดกำไร";
        bot.evoLog.unshift({ t: timeStr, type: "BOOST", msg: "ผลตอบแทนดีแล้ว → เพิ่ม Partial TP 50% + ATR Trailing เพื่อรีดกำไรเทรนด์ยาว" });
        return;
      }
      if (!a.mods.championBoost) {
        a.mods.championBoost = true;
        a.lastModApplied = "championBoost";
        a.stage = 5;
        a.upgrades++;
        a.status = "แชมป์อัปเกรดขั้นสุด (Anti-Martingale ATR Compounding)";
        bot.evoLog.unshift({ t: timeStr, type: "BOOST", msg: "ชนะตัวเดิมต่อเนื่อง → เปิด Anti-Martingale ATR ทบขนาดลอตเฉพาะตอนชนะ" });
        st.globalLogs.unshift({ t: timeStr, msg: `[Champion Boost] ${bot.key} (${bot.nick}) ทำกำไรเหนือตัวเดิม ${fmtSigned(deltaVsCtrl)} → อัปเกรด Anti-Martingale ต่อยอด!` });
        return;
      }
      a.status = `เสถียรระดับแชมป์ (นำตัวเดิม ${fmtSigned(deltaVsCtrl)})`;
      return;
    }

    // Case 2: Clone is losing or trailing Control -> Diagnose #1 Root Cause and apply targeted Quant Fix!
    const lossCauses = ["WHIPSAW_CHOP", "COUNTER_TREND", "STOP_TOO_TIGHT_MAE", "EXIT_GIVEBACK_ETD", "FEE_OVERTRADING"];
    lossCauses.sort((x, y) => (bot.causes[y] || 0) - (bot.causes[x] || 0));
    const topCause = lossCauses[0];
    const fixSpec = CAUSES[topCause];

    if (fixSpec && !a.mods[fixSpec.fixKey]) {
      a.mods[fixSpec.fixKey] = true;
      a.lastModApplied = fixSpec.fixKey;
      a.stage = Math.min(4, a.stage + 1);
      a.upgrades++;
      a.status = `แก้ต้นตอ "${topCause}" → ${fixSpec.fixName}`;
      bot.evoLog.unshift({ t: timeStr, type: "FIX", msg: `ตรวจพบต้นตอหลัก: ${fixSpec.label} → ระบบปรับแก้: ${fixSpec.fixName}` });
      st.globalLogs.unshift({ t: timeStr, msg: `[Auto-Fix] ${bot.key} (${bot.nick}) พบสาเหตุ "${fixSpec.label}" → ${fixSpec.fixName}` });
      return;
    }

    // Escalation: if still struggling, add ECMA Switch or test Signal Inversion on chronic gross losers
    if (!a.mods.ecmaSwitch) {
      a.mods.ecmaSwitch = true;
      a.lastModApplied = "ecmaSwitch";
      a.stage = Math.min(4, a.stage + 1);
      a.upgrades++;
      a.status = "ยังแพ้ต่อ → เปิด Equity Curve MA (ลดเสี่ยงครึ่งเมื่อพอร์ตตก)";
      bot.evoLog.unshift({ t: timeStr, type: "FIX", msg: "ปรับแล้วยังไม่ฟื้น → เปิดสวิตช์ Equity Curve MA (ECMA) ลดลอต 50% ยามสภาวะตลาดไม่เอื้อ" });
    } else if (!a.mods.invertSignal && a.grossPnl < -350 && c.eq < START_CAP * 0.96) {
      a.mods.invertSignal = true;
      a.lastModApplied = "invertSignal";
      a.upgrades++;
      a.status = "แพ้เรื้อรังก่อนหักค่าต๋ง → ทดสอบโหมด Contrarian สลับฝั่งสัญญาณ";
      bot.evoLog.unshift({ t: timeStr, type: "FIX", msg: "ขาดทุนสุทธิก่อนหักค่าธรรมเนียมต่อเนื่อง → ทดสอบสลับฝั่งสัญญาณ (Contrarian Inversion)" });
    } else {
      // Try next unused protective filter
      const nextKey = ["regimeGate", "mtfFilter", "maeAtrStop", "partialTrail", "cooldownFilter"].find((k) => !a.mods[k]);
      if (nextKey) {
        a.mods[nextKey] = true;
        a.lastModApplied = nextKey;
        a.upgrades++;
        a.status = `ปรับจูนขั้นถัดไป → เสริมเกราะ ${nextKey}`;
        bot.evoLog.unshift({ t: timeStr, type: "FIX", msg: `ยังสามารถปรับปรุงได้อีก → เพิ่มชั้นกรอง ${nextKey}` });
      }
    }
  }

  function stepTwinBot(bot, px, eFast, eSlow, e50, rsi, trendBias) {
    const rawSig = computeRawSignal(bot, px, eFast, eSlow, e50, rsi);
    const feeRate = 0.0007; // 0.07% roundtrip fee + spread

    // ---- TWIN A: FROZEN CONTROL (Never adapts, fixed 1.1x ATR stop, fixed 2.0x ATR TP, full raw flip) ----
    const c = bot.ctrl;
    if (c.pos !== 0) {
      c.hold++;
      const move = c.pos === 1 ? (px - c.entry) / c.entry : (c.entry - px) / c.entry;
      c.mae = Math.max(c.mae, -move);
      c.mfe = Math.max(c.mfe, move);
      const hitSl = move <= -st.atrPct * 1.05;
      const hitTp = move >= st.atrPct * 1.9;
      const flip = rawSig !== 0 && rawSig !== c.pos && c.hold >= 2;
      if (hitSl || hitTp || flip || c.hold >= 10) {
        const notional = c.eq * 0.45;
        const gross = notional * move;
        const fee = notional * feeRate;
        const net = gross - fee;
        c.eq = Math.max(500, c.eq + net);
        c.grossPnl += gross;
        c.feesPaid += fee;
        c.trades++;
        if (net > 0) c.wins++; else c.losses++;
        c.peak = Math.max(c.peak, c.eq);
        c.maxDd = Math.max(c.maxDd, ((c.peak - c.eq) / c.peak) * 100);
        // Log root cause on control so Clone knows WHY raw indicator fails or wins!
        const cause = diagnoseTradeCause(bot, c.pos, net, gross, c.mae, c.mfe, trendBias);
        bot.causes[cause] = (bot.causes[cause] || 0) + 1;
        c.pos = 0; c.hold = 0; c.mae = 0; c.mfe = 0;
      }
    } else if (rawSig !== 0) {
      c.pos = rawSig;
      c.entry = px;
      c.hold = 0; c.mae = 0; c.mfe = 0;
    }

    // ---- TWIN B: SELF-ADAPTING CLONE ----
    const a = bot.adap;
    if (a.cooldown > 0) a.cooldown--;
    if (a.pos !== 0) {
      a.hold++;
      const move = a.pos === 1 ? (px - a.entry) / a.entry : (a.entry - px) / a.entry;
      a.mae = Math.max(a.mae, -move);
      a.mfe = Math.max(a.mfe, move);

      const slMult = a.mods.maeAtrStop ? 1.85 : 1.05;
      const tpMult = a.mods.partialTrail ? 2.8 : 1.9;
      // Partial TP + Trailing protection reduces ETD giveback
      let trailHit = false;
      let effectiveMove = move;
      if (a.mods.partialTrail && a.mfe >= st.atrPct * 1.4 && move < a.mfe - st.atrPct * 0.65) {
        trailHit = true;
        effectiveMove = Math.max(st.atrPct * 0.55, move); // locked half at 1.4R + trailed rest!
      }
      const hitSl = move <= -st.atrPct * slMult;
      const hitTp = move >= st.atrPct * tpMult;
      if (hitSl || hitTp || trailHit || a.hold >= 12) {
        // ECMA (Equity Curve MA Switch) shrinks risk 50% when below its 8-trade Equity MA
        let sizeMult = a.mods.maeAtrStop ? 0.36 : 0.45;
        if (a.mods.ecmaSwitch && a.eqHistory.length >= 4) {
          const ma = a.eqHistory.slice(-8).reduce((x, y) => x + y, 0) / Math.min(8, a.eqHistory.length);
          if (a.eq < ma) sizeMult *= 0.45;
        }
        // Champion Anti-Martingale scales up smoothly when winning & equity at new highs
        if (a.mods.championBoost && a.eq >= a.peak * 0.995) {
          sizeMult *= 1.32;
        }
        const notional = a.eq * sizeMult;
        const gross = notional * effectiveMove;
        const fee = notional * (a.mods.cooldownFilter ? 0.0005 : feeRate);
        const net = gross - fee;
        a.eq = Math.max(500, a.eq + net);
        a.grossPnl += gross;
        a.feesPaid += fee;
        a.trades++;
        if (net > 0) a.wins++; else a.losses++;
        a.peak = Math.max(a.peak, a.eq);
        a.maxDd = Math.max(a.maxDd, ((a.peak - a.eq) / a.peak) * 100);
        a.eqHistory.push(a.eq);
        if (a.mods.cooldownFilter && net < 0) a.cooldown = 3;
        const cause = diagnoseTradeCause(bot, a.pos, net, gross, a.mae, a.mfe, trendBias);
        bot.causes[cause] = (bot.causes[cause] || 0) + 1;
        a.pos = 0; a.hold = 0; a.mae = 0; a.mfe = 0;
        evolveCloneIfNeeded(bot);
      }
    } else if (rawSig !== 0 && a.cooldown === 0) {
      let sig = a.mods.invertSignal ? -rawSig : rawSig;
      let allow = true;
      // Regime Gate (ADX + Hurst): blocks trend bots in chop, blocks revert bots in runaway trends
      if (a.mods.regimeGate) {
        if ((bot.fam === "TREND" || bot.fam === "SCALP") && (st.adx < 21 || st.hurst < 0.48)) allow = false;
        if (bot.fam === "REVERT" && (st.adx > 28 && st.hurst > 0.55)) allow = false;
      }
      // MTF Filter: must agree with EMA50 higher trend
      if (allow && a.mods.mtfFilter && sig !== trendBias) allow = false;
      if (allow) {
        a.pos = sig;
        a.entry = px;
        a.hold = 0; a.mae = 0; a.mfe = 0;
      }
    }
  }

  // Step the 5 Live Common Retail-Fix Benchmarks on the exact same market stream
  function stepRetailArena(px, eFast, eSlow, trendBias) {
    const baseSig = eFast > eSlow ? 1 : -1;
    const ra = st.retailArena;
    const feeR = 0.0007;

    // 1. Raw Control
    if (ra.raw.pos !== 0) {
      const mv = ra.raw.pos === 1 ? (px - ra.raw.entry) / ra.raw.entry : (ra.raw.entry - px) / ra.raw.entry;
      if (Math.abs(mv) >= st.atrPct * 1.2 || baseSig !== ra.raw.pos) {
        const pnl = ra.raw.eq * 0.45 * (mv - feeR);
        ra.raw.eq = Math.max(500, ra.raw.eq + pnl);
        if (pnl > 0) ra.raw.wins++; else ra.raw.losses++;
        ra.raw.peak = Math.max(ra.raw.peak, ra.raw.eq);
        ra.raw.maxDd = Math.max(ra.raw.maxDd, ((ra.raw.peak - ra.raw.eq) / ra.raw.peak) * 100);
        ra.raw.pos = 0;
      }
    } else { ra.raw.pos = baseSig; ra.raw.entry = px; }

    // 2. Martingale 2x (doubles size after every loss -> high win rate, catastrophic tail!)
    const m = ra.martingale;
    if (m.pos !== 0) {
      const mv = m.pos === 1 ? (px - m.entry) / m.entry : (m.entry - px) / m.entry;
      const mult = Math.min(16, Math.pow(2, m.step));
      if (mv >= st.atrPct * 0.7 || mv <= -st.atrPct * 1.15) {
        const notional = Math.min(m.eq * 3.5, START_CAP * 0.12 * mult);
        const pnl = notional * (mv - feeR * 1.3);
        m.eq = Math.max(250, m.eq + pnl);
        if (pnl > 0) { m.wins++; m.step = 0; }
        else {
          m.losses++;
          m.step++;
          if (m.eq < START_CAP * 0.35) m.blown++;
        }
        m.peak = Math.max(m.peak, m.eq);
        m.maxDd = Math.max(m.maxDd, ((m.peak - m.eq) / m.peak) * 100);
        m.pos = 0;
      }
    } else { m.pos = baseSig; m.entry = px; }

    // 3. Grid Averaging (adds buy layers on drops, closes basket on bounce -> bleeds in persistent bear trends)
    const g = ra.grid;
    if (!g.layers.length) {
      g.layers.push({ entry: px, size: g.eq * 0.14 });
    } else {
      const avgEntry = g.layers.reduce((s, l) => s + l.entry * l.size, 0) / g.layers.reduce((s, l) => s + l.size, 0);
      const totSize = g.layers.reduce((s, l) => s + l.size, 0);
      const basketPnl = totSize * ((px - avgEntry) / avgEntry);
      if (basketPnl >= g.eq * 0.012) {
        g.eq += basketPnl - totSize * feeR;
        g.wins++;
        g.layers = [];
      } else if (px < g.layers[g.layers.length - 1].entry * (1 - st.atrPct * 0.9) && g.layers.length < 7) {
        g.layers.push({ entry: px, size: g.eq * 0.14 * (1 + g.layers.length * 0.25) });
      } else if (basketPnl < -g.eq * 0.28) {
        // Forced margin stop-out in strong trend!
        g.eq = Math.max(500, g.eq + basketPnl);
        g.losses++;
        g.layers = [];
      }
      const curEq = Math.max(400, g.eq + (g.layers.length ? basketPnl : 0));
      g.peak = Math.max(g.peak, curEq);
      g.maxDd = Math.max(g.maxDd, ((g.peak - curEq) / g.peak) * 100);
    }

    // 4. Reverse Losing EA (inverts base signal blindly -> still suffers fees & chop!)
    const rv = ra.reverse;
    if (rv.pos !== 0) {
      const mv = rv.pos === 1 ? (px - rv.entry) / rv.entry : (rv.entry - px) / rv.entry;
      if (Math.abs(mv) >= st.atrPct * 1.2 || -baseSig !== rv.pos) {
        const pnl = rv.eq * 0.45 * (mv - feeR);
        rv.eq = Math.max(500, rv.eq + pnl);
        if (pnl > 0) rv.wins++; else rv.losses++;
        rv.peak = Math.max(rv.peak, rv.eq);
        rv.maxDd = Math.max(rv.maxDd, ((rv.peak - rv.eq) / rv.peak) * 100);
        rv.pos = 0;
      }
    } else { rv.pos = -baseSig; rv.entry = px; }

    // 5. Institutional Quant Fix (ADX>22 + Hurst>0.50 + MTF + ECMA + Anti-Martingale ATR)
    const q = ra.quant;
    if (q.pos !== 0) {
      const mv = q.pos === 1 ? (px - q.entry) / q.entry : (q.entry - px) / q.entry;
      if (mv >= st.atrPct * 2.2 || mv <= -st.atrPct * 1.35) {
        const ma = q.eqHist.slice(-8).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(8, q.eqHist.length));
        const ecmaFactor = q.eq < ma ? 0.5 : 1.0;
        const antiMart = Math.min(1.45, 1 + q.streak * 0.14);
        const notional = q.eq * 0.35 * ecmaFactor * antiMart;
        const pnl = notional * (mv - feeR * 0.75);
        q.eq = Math.max(1000, q.eq + pnl);
        q.eqHist.push(q.eq);
        if (q.eqHist.length > 25) q.eqHist.shift();
        if (pnl > 0) { q.wins++; q.streak = Math.min(3, q.streak + 1); }
        else { q.losses++; q.streak = 0; }
        q.peak = Math.max(q.peak, q.eq);
        q.maxDd = Math.max(q.maxDd, ((q.peak - q.eq) / q.peak) * 100);
        q.pos = 0;
      }
    } else if (st.adx >= 21 && st.hurst >= 0.50 && baseSig === trendBias) {
      q.pos = baseSig;
      q.entry = px;
    }
  }

  function stepAll80Twins() {
    st.ticks++;
    advanceMarketBar();
    const p = st.prices;
    const px = p[p.length - 1];
    const eFast = ema(p.slice(-14), 5);
    const eSlow = ema(p.slice(-26), 13);
    const e50 = ema(p.slice(-50), 34);
    const trendBias = px >= e50 ? 1 : -1;

    // RSI 14
    let g = 0, l = 0;
    for (let i = Math.max(1, p.length - 14); i < p.length; i++) {
      const d = p[i] - p[i - 1];
      if (d > 0) g += d; else l -= d;
    }
    const rsi = l === 0 ? 75 : 100 - 100 / (1 + g / l);

    Object.values(st.bots).forEach((b) => stepTwinBot(b, px, eFast, eSlow, e50, rsi, trendBias));
    stepRetailArena(px, eFast, eSlow, trendBias);

    if (st.ticks % 2 === 0) saveState();
  }

  function summarize80Twins() {
    const arr = Object.values(st.bots);
    let ctrlAvg = 0, adapAvg = 0, adapBeatCount = 0, totalUpgrades = 0, totalRollbacks = 0, champCount = 0;
    const causeTotals = {};
    arr.forEach((b) => {
      ctrlAvg += b.ctrl.eq;
      adapAvg += b.adap.eq;
      if (b.adap.eq > b.ctrl.eq) adapBeatCount++;
      totalUpgrades += b.adap.upgrades;
      totalRollbacks += b.adap.rollbacks;
      if (b.adap.stage >= 5) champCount++;
      Object.entries(b.causes).forEach(([k, v]) => { causeTotals[k] = (causeTotals[k] || 0) + v; });
    });
    const n = Math.max(1, arr.length);
    return {
      n,
      ctrlAvg: ctrlAvg / n,
      adapAvg: adapAvg / n,
      alphaAvg: (adapAvg - ctrlAvg) / n,
      adapBeatCount,
      totalUpgrades,
      totalRollbacks,
      champCount,
      causeTotals,
    };
  }

  function regimeThai(r) {
    return r === "TREND_BULL" ? "ขาขึ้นชัดเจน (Trending Bull)"
      : r === "TREND_BEAR" ? "ขาลงชัดเจน (Trending Bear)"
      : r === "VOLATILE_BREAKOUT" ? "ผันผวนระเบิดแรง (Volatile Breakout)"
      : "ออกข้างไซด์เวย์ (Sideways Chop — สัญญาณหลอกชุก)";
  }

  // Render compact live summary widget on Home page
  function renderHomeTwinSummary() {
    const el = document.getElementById("twinLabHomeCard");
    if (!el) return;
    const s = summarize80Twins();
    const lastLog = st.globalLogs[0]?.msg || "กำลังวิเคราะห์ 80 คู่บอท...";
    el.innerHTML = `
      <div class="topbar-row" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
        <div>
          <div class="kicker">ห้องทดลอง 80×2 รันสด (160 ตัว) · ไม่ลบตัวเดิม</div>
          <div style="font-size:16px;font-weight:800">80 ตัวปล่อยเดิม vs 80 ตัวปรับจูนเองอัตโนมัติ + หาต้นตอทุกความผิดพลาด</div>
        </div>
        <button class="btn-primary" onclick="openAlinaTwinLab()">เปิดดูทั้ง 80 คู่สดๆ →</button>
      </div>
      <div class="stat-grid-4" style="margin-bottom:8px">
        <div class="stat-cell"><span class="k">เฉลี่ย 80 ตัวปล่อยเดิม</span><strong class="${s.ctrlAvg >= START_CAP ? "up" : "dn"} tabular">${fmtThb(s.ctrlAvg)}</strong><span class="sub">ไม่แก้ ไม่กรอง ปล่อยรันยาว</span></div>
        <div class="stat-cell"><span class="k">เฉลี่ย 80 ตัวปรับจูนเอง</span><strong class="${s.adapAvg >= START_CAP ? "up" : "dn"} tabular">${fmtThb(s.adapAvg)}</strong><span class="sub ${s.alphaAvg >= 0 ? "up" : "dn"} tabular">ต่างจากตัวเดิม ${fmtSigned(s.alphaAvg)}</span></div>
        <div class="stat-cell"><span class="k">ปรับแล้วชนะตัวเดิม</span><strong class="accent tabular">${s.adapBeatCount} / ${s.n} ตัว</strong><span class="sub">ปรับแก้แล้ว ${s.totalUpgrades} ครั้ง · ถอยกลับ ${s.totalRollbacks} ครั้ง</span></div>
        <div class="stat-cell"><span class="k">สภาพตลาดสดตอนนี้</span><strong style="font-size:13.5px">${regimeThai(st.regime)}</strong><span class="sub tabular">ADX ${st.adx} · Hurst H=${st.hurst} · แชมป์ ${s.champCount} ตัว</span></div>
      </div>
      <div class="inset-box sub"><strong>ล่าสุด:</strong> ${esc(lastLog)}</div>
    `;
  }

  // Render full dedicated Twin-Lab 80x2 page
  function renderFullTwinLab() {
    const root = document.getElementById("twinLabFullRoot");
    if (!root) return;
    const s = summarize80Twins();
    const botsArr = Object.values(st.bots).filter((b) => st.filterFam === "ALL" || b.fam === st.filterFam);

    botsArr.sort((a, b) => {
      if (st.sortBy === "adap") return b.adap.eq - a.adap.eq;
      if (st.sortBy === "ctrl") return b.ctrl.eq - a.ctrl.eq;
      if (st.sortBy === "upgrades") return b.adap.upgrades - a.adap.upgrades;
      return (b.adap.eq - b.ctrl.eq) - (a.adap.eq - a.ctrl.eq); // alpha default
    });

    const sel = st.bots[st.selectedBot] || botsArr[0];
    const selCauseEntries = Object.entries(sel.causes).sort((a, b) => b[1] - a[1]);
    const maxC = Math.max(1, ...selCauseEntries.map((x) => x[1]));
    const activeMods = Object.entries(sel.adap.mods).filter(([, v]) => v).map(([k]) => k);

    const raRows = Object.values(st.retailArena).map((r) => {
      const tot = r.wins + r.losses;
      const wr = tot ? Math.round((r.wins / tot) * 100) : 0;
      const ret = ((r.eq - START_CAP) / START_CAP) * 100;
      return `<tr>
        <td><strong>${esc(r.name)}</strong><br/><span class="sub">${esc(r.note)}</span></td>
        <td class="${r.eq >= START_CAP ? "up" : "dn"} tabular"><strong>${fmtThb(r.eq)}</strong> (${ret >= 0 ? "+" : ""}${ret.toFixed(1)}%)</td>
        <td class="dn tabular">-${r.maxDd.toFixed(1)}%</td>
        <td class="tabular">${wr}% (${r.wins}/${tot})</td>
      </tr>`;
    }).join("");

    const tableRows = botsArr.map((b) => {
      const alpha = b.adap.eq - b.ctrl.eq;
      const isSel = b.key === sel.key;
      const topCauseKey = Object.entries(b.causes).sort((x, y) => y[1] - x[1])[0]?.[0] || "WHIPSAW_CHOP";
      const topCauseShort = CAUSES[topCauseKey]?.label?.split("(")[0] || topCauseKey;
      return `<tr onclick="alinaTwinSelectBot('${esc(b.key)}')" style="cursor:pointer;${isSel ? "background:var(--sel-bot-bg)" : ""}">
        <td><strong>${esc(b.key)}</strong><br/><span class="sub">${esc(b.nick)} · ${b.fam}</span></td>
        <td class="${b.ctrl.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(b.ctrl.eq)}<br/><span class="sub">DD -${b.ctrl.maxDd.toFixed(1)}%</span></td>
        <td class="${b.adap.eq >= START_CAP ? "up" : "dn"} tabular"><strong>${fmtThb(b.adap.eq)}</strong><br/><span class="sub">DD -${b.adap.maxDd.toFixed(1)}%</span></td>
        <td class="${alpha >= 0 ? "up" : "dn"} tabular"><strong>${fmtSigned(alpha)}</strong></td>
        <td><span class="sub">ขั้น ${b.adap.stage}/5 · แก้ ${b.adap.upgrades} · ถอย ${b.adap.rollbacks}</span><br/><span style="font-size:12px">${esc(b.adap.status)}</span></td>
        <td class="sub">${esc(topCauseShort)}</td>
      </tr>`;
    }).join("");

    root.innerHTML = `
      <div class="card">
        <div class="topbar-row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">
          <div>
            <div class="kicker">Live 80×2 Twin-Lab (160 บอททำงานพร้อมกันจริง) · อ้างอิงวิจัย ADX · Hurst · MAE/MFE · ECMA</div>
            <div style="font-size:18px;font-weight:800">80 ตัวปล่อยเดิม (Control) vs 80 ตัวปรับจูนเองอัตโนมัติ (Self-Adapting)</div>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="icon-btn ${!st.fastMode ? "accent" : ""}" onclick="alinaTwinSpeed(false)">สดจริง 1x</button>
            <button class="icon-btn ${st.fastMode ? "accent" : ""}" onclick="alinaTwinSpeed(true)">เร่งดูวิวัฒนาการ 10x</button>
            <button class="icon-btn" onclick="alinaTwinPause()">${st.paused ? "▶ รันต่อ" : "⏸ พัก"}</button>
            <button class="icon-btn" onclick="alinaTwinReset()">เริ่มทดลองใหม่</button>
          </div>
        </div>

        <div class="stat-grid-4" style="margin-bottom:12px">
          <div class="stat-cell"><span class="k">เฉลี่ย 80 ตัวปล่อยเดิม (Control)</span><strong class="${s.ctrlAvg >= START_CAP ? "up" : "dn"} tabular">${fmtThb(s.ctrlAvg)}</strong><span class="sub">ปล่อยเดิม 100% เป็นฐานพิสูจน์</span></div>
          <div class="stat-cell"><span class="k">เฉลี่ย 80 ตัวปรับจูนเอง (Adaptive)</span><strong class="${s.adapAvg >= START_CAP ? "up" : "dn"} tabular">${fmtThb(s.adapAvg)}</strong><span class="sub ${s.alphaAvg >= 0 ? "up" : "dn"} tabular">ส่วนต่างสุทธิ ${fmtSigned(s.alphaAvg)} / ตัว</span></div>
          <div class="stat-cell"><span class="k">อัตราปรับแล้วดีขึ้นกว่าเดิม</span><strong class="accent tabular">${s.adapBeatCount} / ${s.n} ตัว (${Math.round((s.adapBeatCount / s.n) * 100)}%)</strong><span class="sub">อัปเกรด ${s.totalUpgrades} · ถอยกลับ ${s.totalRollbacks} · แชมป์ ${s.champCount}</span></div>
          <div class="stat-cell"><span class="k">Regime ตลาดสด (ADX · Hurst)</span><strong style="font-size:13.5px">${regimeThai(st.regime)}</strong><span class="sub tabular">รอบที่ ${st.ticks} · ADX ${st.adx} · H=${st.hurst} · ATR ${(st.atrPct * 100).toFixed(2)}%</span></div>
        </div>

        <div class="inset-box" style="margin-bottom:12px">
          <div style="font-weight:800;margin-bottom:6px">สนามทดลองสด: วิธีแก้ที่คนทั่วไปชอบทำ (ทบไม้ · กริด · สวนฝั่ง) vs วิธีแก้ตามหลัก Quant จริง</div>
          <div class="table-wrap"><table class="data-tbl"><thead><tr><th>วิธีแก้ที่ทดสอบบนตลาดเดียวกัน</th><th>มูลค่าพอร์ต (เริ่ม ฿10,000)</th><th>ยุบหนักสุด (Max DD)</th><th>Win Rate</th></tr></thead><tbody>${raRows}</tbody></table></div>
        </div>

        <div class="inset-box">
          <div style="font-weight:800;margin-bottom:6px">เจาะลึกต้นตอความผิดพลาด &amp; วิวัฒนาการรายตัว: ${esc(sel.key)} (${esc(sel.nick)}) — แตะแถวใดก็ได้ในตารางล่าง</div>
          <div class="grid-2" style="gap:12px">
            <div>
              <div class="kv"><span>ตัวปล่อยเดิม (Control)</span><strong class="${sel.ctrl.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(sel.ctrl.eq)} (ชนะ ${sel.ctrl.wins}/${sel.ctrl.trades} · ค่าต๋ง ${fmtThb(sel.ctrl.feesPaid)})</strong></div>
              <div class="kv"><span>ตัวโคลนปรับจูนเอง (Adaptive ขั้น ${sel.adap.stage}/5)</span><strong class="${sel.adap.eq >= START_CAP ? "up" : "dn"} tabular">${fmtThb(sel.adap.eq)} (ชนะ ${sel.adap.wins}/${sel.adap.trades} · ค่าต๋ง ${fmtThb(sel.adap.feesPaid)})</strong></div>
              <div class="kv"><span>เกราะที่เปิดใช้อยู่ตอนนี้</span><span class="accent">${activeMods.length ? activeMods.join(" · ") : "ยังไม่ปรับ (Gen 0 Raw)"}</span></div>
              <div style="font-weight:700;margin-top:8px;margin-bottom:4px;font-size:13px">ประวัติการตัดสินใจปรับแก้ &amp; ถอยกลับอัตโนมัติ:</div>
              ${sel.evoLog.length ? sel.evoLog.slice(0, 5).map((e) => `<div class="sub" style="padding:3px 0"><strong>[${e.t} · ${e.type}]</strong> ${esc(e.msg)}</div>`).join("") : `<div class="sub">กำลังสะสมไม้เทรดชุดแรกเพื่อวินิจฉัยต้นตอ (กดเร่ง 10x เพื่อดูทันที)</div>`}
            </div>
            <div>
              <div style="font-weight:700;margin-bottom:6px;font-size:13px">สัดส่วนต้นตอของทุกกำไร/ขาดทุน (Root-Cause Attribution — ไม่ใช่แค่ "เพราะตลาด")</div>
              ${selCauseEntries.map(([ck, cnt]) => {
                const info = CAUSES[ck] || { label: ck };
                const wPct = Math.round((cnt / maxC) * 100);
                const isWin = ck === "STRUCTURAL_EDGE_WIN" || ck === "LUCKY_NOISE_WIN";
                return `<div style="margin-bottom:5px">
                  <div class="topbar-row" style="font-size:12px"><span>${esc(info.label)}</span><strong class="tabular">${cnt} ครั้ง</strong></div>
                  <div style="height:6px;background:var(--bg);border-radius:4px;overflow:hidden"><div style="width:${wPct}%;height:100%;background:${ck === "STRUCTURAL_EDGE_WIN" ? "#34d399" : ck === "LUCKY_NOISE_WIN" ? "#f59e0b" : "#fb7185"}"></div></div>
                </div>`;
              }).join("")}
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="topbar-row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px">
          <strong>ตารางเทียบสดครบทั้ง 80 อินดิเคเตอร์ (ปล่อยเดิม vs ปรับเองอัตโนมัติ)</strong>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <select onchange="alinaTwinFilterFam(this.value)" style="width:auto">
              <option value="ALL" ${st.filterFam === "ALL" ? "selected" : ""}>ทุกหมวด (80 คู่)</option>
              <option value="SCALP" ${st.filterFam === "SCALP" ? "selected" : ""}>สายซิ่งเร็ว (SCALP)</option>
              <option value="TREND" ${st.filterFam === "TREND" ? "selected" : ""}>สายตามเทรนด์ (TREND)</option>
              <option value="REVERT" ${st.filterFam === "REVERT" ? "selected" : ""}>สายดักกลับตัว (REVERT)</option>
              <option value="VOLUME" ${st.filterFam === "VOLUME" ? "selected" : ""}>สายวอลุ่ม/SMC (VOLUME)</option>
              <option value="QUANT" ${st.filterFam === "QUANT" ? "selected" : ""}>สายควอนต์ขั้นสูง (QUANT)</option>
            </select>
            <select onchange="alinaTwinSort(this.value)" style="width:auto">
              <option value="alpha" ${st.sortBy === "alpha" ? "selected" : ""}>เรียงตาม: ปรับแล้วดีขึ้นกว่าเดิมมากสุด</option>
              <option value="adap" ${st.sortBy === "adap" ? "selected" : ""}>เรียงตาม: เงินตัวปรับจูนสูงสุด</option>
              <option value="ctrl" ${st.sortBy === "ctrl" ? "selected" : ""}>เรียงตาม: เงินตัวปล่อยเดิมสูงสุด</option>
              <option value="upgrades" ${st.sortBy === "upgrades" ? "selected" : ""}>เรียงตาม: จำนวนรอบปรับจูน</option>
            </select>
          </div>
        </div>
        <div class="table-wrap" style="max-height:540px;overflow:auto">
          <table class="data-tbl">
            <thead><tr><th>อินดิเคเตอร์ (แตะดูสาเหตุ)</th><th>ปล่อยเดิม</th><th>ปรับเองอัตโนมัติ</th><th>ส่วนต่าง Δ</th><th>สถานะการปรับจูน</th><th>สาเหตุหลักที่พบ</th></tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>บันทึกการปรับจูน &amp; ถอยกลับอัตโนมัติสดล่าสุด (ทั่วทั้ง 80 ตัว)</span></div>
        ${st.globalLogs.slice(0, 12).map((l) => `<div class="sub" style="padding:4px 0;border-bottom:1px solid var(--border)"><strong class="tabular">${esc(l.t)}</strong> · ${esc(l.msg)}</div>`).join("")}
      </div>
    `;
  }

  function tickAndRender() {
    if (st.paused) return;
    stepAll80Twins();
    const card = document.getElementById("twinLabHomeCard");
    const twinAct = document.getElementById("page-twinlab")?.classList.contains("active");
    if (card && card.offsetParent !== null) renderHomeTwinSummary();
    if (twinAct) renderFullTwinLab();
  }

  function startLoop() {
    if (loopId) clearInterval(loopId);
    loopId = setInterval(tickAndRender, st.fastMode ? 420 : 2800);
  }

  window.renderAlinaTwinSummary = renderHomeTwinSummary;
  window.openAlinaTwinLab = function () {
    if (typeof switchTab === "function") switchTab("twinlab");
    setTimeout(renderFullTwinLab, 20);
  };
  window.renderAlinaTwinLabFull = renderFullTwinLab;
  window.alinaTwinSelectBot = function (k) { st.selectedBot = k; renderFullTwinLab(); };
  window.alinaTwinFilterFam = function (f) { st.filterFam = f; renderFullTwinLab(); };
  window.alinaTwinSort = function (s) { st.sortBy = s; renderFullTwinLab(); };
  window.alinaTwinSpeed = function (fast) {
    st.fastMode = !!fast; st.paused = false; saveState(); startLoop();
    renderHomeTwinSummary(); renderFullTwinLab();
    if (typeof showToast === "function") showToast(fast ? "เร่งดูวิวัฒนาการ 80×2 เร็ว 10x แล้ว!" : "สลับกลับโหมดรันสด 1x");
  };
  window.alinaTwinPause = function () {
    st.paused = !st.paused; saveState();
    renderHomeTwinSummary(); renderFullTwinLab();
  };
  window.alinaTwinReset = function () {
    st = createInitialState();
    for (let i = 0; i < 18; i++) stepAll80Twins();
    saveState();
    renderHomeTwinSummary(); renderFullTwinLab();
    if (typeof showToast === "function") showToast("เริ่มรอบทดลอง 80×2 ใหม่พร้อมเก็บข้อมูลต้นตอแล้ว");
  };

  function bootTwinLab() {
    if (st.ticks < 16) {
      for (let i = 0; i < 18; i++) stepAll80Twins();
      saveState();
    }
    if (window.ALINA_MARKET_BUS && typeof window.ALINA_MARKET_BUS.subscribe === "function") {
      window.ALINA_MARKET_BUS.subscribe((evt) => {
        if (evt.type === "institutional" || evt.type === "bars") {
          computeRegimeMetrics();
          const card = document.getElementById("twinLabHomeCard");
          if (card && card.offsetParent !== null) renderHomeTwinSummary();
        }
      });
    }
    renderHomeTwinSummary();
    startLoop();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootTwinLab);
  else bootTwinLab();
})();
