/**
 * ALINA Market Lab — Pure Institutional Quant, Risk Engine, Reconciliation & Safety Logic.
 * Shared across server.ts and automated node:test unit suites.
 */

export interface RiskLimits {
  maxOrderUsd: number;
  maxDailyLossPct: number;
  maxAssetWeightPct: number;
  maxOrdersPerMin: number;
  killSwitchActive: boolean;
}

export interface PaperOrderIntent {
  clientOrderId: string;
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo';
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
}

export interface RiskGateResult {
  allowed: boolean;
  reasons: string[];
  notionalUsd: number;
  projectedWeightPct: number;
}

export function evaluatePreTradeRisk(params: {
  intent: PaperOrderIntent;
  limits: RiskLimits;
  portfolioEquityUsd: number;
  dailyRealizedPnlUsd: number;
  currentSymbolExposureUsd: number;
  ordersInLastMinute: number;
}): RiskGateResult {
  const { intent, limits, portfolioEquityUsd, dailyRealizedPnlUsd, currentSymbolExposureUsd, ordersInLastMinute } = params;
  const reasons: string[] = [];
  const notionalUsd = Math.max(0, Number(intent.qty) * Number(intent.price));
  const equity = Math.max(1, Number(portfolioEquityUsd));

  if (limits.killSwitchActive) {
    reasons.push('Global Kill-Switch is ACTIVE — all new orders are blocked until re-armed');
  }
  if (!Number.isFinite(intent.qty) || intent.qty <= 0 || !Number.isFinite(intent.price) || intent.price <= 0) {
    reasons.push('Invalid order quantity or price (must be positive finite numbers)');
  }
  if (notionalUsd > limits.maxOrderUsd) {
    reasons.push(`Order notional ($${notionalUsd.toFixed(2)}) exceeds Max Order cap ($${limits.maxOrderUsd.toFixed(2)})`);
  }
  const dailyLossPct = dailyRealizedPnlUsd < 0 ? (Math.abs(dailyRealizedPnlUsd) / equity) * 100 : 0;
  if (dailyLossPct >= limits.maxDailyLossPct) {
    reasons.push(`Daily loss (${dailyLossPct.toFixed(2)}%) breached Max Daily Loss limit (${limits.maxDailyLossPct}%)`);
  }
  const signedDelta = intent.side === 'BUY' ? notionalUsd : -notionalUsd;
  const projectedExposure = Math.abs(currentSymbolExposureUsd + signedDelta);
  const projectedWeightPct = (projectedExposure / equity) * 100;
  if (projectedWeightPct > limits.maxAssetWeightPct) {
    reasons.push(`Projected ${intent.symbol} exposure (${projectedWeightPct.toFixed(1)}%) exceeds concentration limit (${limits.maxAssetWeightPct}%)`);
  }
  if (ordersInLastMinute >= limits.maxOrdersPerMin) {
    reasons.push(`Order rate throttle exceeded (${ordersInLastMinute}/${limits.maxOrdersPerMin} orders in 60s)`);
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    notionalUsd: Number(notionalUsd.toFixed(2)),
    projectedWeightPct: Number(projectedWeightPct.toFixed(2)),
  };
}

export interface PositionSnapshot {
  symbol: string;
  qty: number;
  avgPrice: number;
}

export interface ReconciliationDrift {
  symbol: string;
  internalQty: number;
  venueQty: number;
  diffQty: number;
  status: 'MATCH' | 'DRIFT';
}

export function reconcilePositions(
  internal: PositionSnapshot[],
  venue: PositionSnapshot[],
  tolerance = 1e-6
): { matched: boolean; drifts: ReconciliationDrift[] } {
  const mapInt = new Map<string, number>();
  const mapVen = new Map<string, number>();
  for (const p of internal) mapInt.set(p.symbol.toUpperCase(), (mapInt.get(p.symbol.toUpperCase()) || 0) + p.qty);
  for (const p of venue) mapVen.set(p.symbol.toUpperCase(), (mapVen.get(p.symbol.toUpperCase()) || 0) + p.qty);

  const allSyms = Array.from(new Set([...mapInt.keys(), ...mapVen.keys()])).sort();
  const drifts: ReconciliationDrift[] = allSyms.map((sym) => {
    const iQty = mapInt.get(sym) || 0;
    const vQty = mapVen.get(sym) || 0;
    const diff = Number((iQty - vQty).toFixed(8));
    return {
      symbol: sym,
      internalQty: iQty,
      venueQty: vQty,
      diffQty: diff,
      status: Math.abs(diff) <= tolerance ? 'MATCH' : 'DRIFT',
    };
  });
  return {
    matched: drifts.every((d) => d.status === 'MATCH'),
    drifts,
  };
}

export function classifyConsistentRegime(params: {
  adx: number;
  hurst: number;
  realizedVolAnnPct: number;
  drift: number;
}): { code: string; labelTh: string } {
  const { adx, hurst, realizedVolAnnPct, drift } = params;
  if (realizedVolAnnPct >= 38) {
    return { code: 'VOLATILE_SHOCK', labelTh: 'ผันผวนสูง / เสี่ยงแกว่งแรง (High-Vol Regime)' };
  }
  if (adx >= 25 && hurst >= 0.52) {
    return drift >= 0
      ? { code: 'TREND_BULL', labelTh: 'ขาขึ้นมีเทรนด์ชัด (Trending Bull)' }
      : { code: 'TREND_BEAR', labelTh: 'ขาลงมีเทรนด์ชัด (Trending Bear)' };
  }
  if (adx < 22 && hurst <= 0.50) {
    return { code: 'SIDEWAYS_MEAN_REVERT', labelTh: 'ไซด์เวย์ / สวิงกรอบ (Sideways Mean-Reverting)' };
  }
  return { code: 'TRANSITIONAL', labelTh: 'ช่วงเปลี่ยนผ่านเทรนด์ (Transitional Regime)' };
}

export function computeGold965ThbPerBaht(goldUsdPerOz: number, usdThb: number): number {
  if (!Number.isFinite(goldUsdPerOz) || !Number.isFinite(usdThb) || goldUsdPerOz <= 0 || usdThb <= 0) {
    return 0;
  }
  // Standard Thai Gold Traders Association formula: (Spot * FX * 15.244 / 31.1034768) * 0.965
  return Math.round(((goldUsdPerOz * usdThb * 15.244) / 31.1034768) * 0.965);
}

export function computeIntrinsicDcfPerShare(params: {
  fcfPerShare: number;
  growthPct: number;
  discountPct: number;
  terminalGrowthPct?: number;
  years?: number;
}): number {
  const { fcfPerShare, growthPct, discountPct, terminalGrowthPct = 3.0, years = 5 } = params;
  const r = discountPct / 100;
  const g = growthPct / 100;
  const tg = Math.min(terminalGrowthPct / 100, r - 0.01);
  if (r <= tg || fcfPerShare <= 0) return 0;
  let pv = 0;
  let fcf = fcfPerShare;
  for (let y = 1; y <= years; y++) {
    fcf *= 1 + g;
    pv += fcf / Math.pow(1 + r, y);
  }
  const tv = (fcf * (1 + tg)) / (r - tg);
  pv += tv / Math.pow(1 + r, years);
  return Number(pv.toFixed(2));
}

export function computeHalfKellyFraction(winRatePct: number, rewardRiskRatio: number): number {
  const p = Math.min(0.99, Math.max(0.01, winRatePct / 100));
  const b = Math.max(0.1, rewardRiskRatio);
  const fullKelly = p - (1 - p) / b;
  return Number(Math.max(0, Math.min(0.25, fullKelly * 0.5)).toFixed(4));
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

const TRUSTED_FINANCIAL_DOMAINS = [
  'binance.com',
  'binance.th',
  'bitkub.com',
  'okx.com',
  'set.or.th',
  'sec.or.th',
  'settrade.com',
  'interactivebrokers.com',
  'tradingview.com',
];

const SCAM_PATTERNS: Array<{ re: RegExp; weight: number; label: string }> = [
  { re: /(การันตีกำไร|รับประกันกำไร|guaranteed\s+profit|risk[- ]?free\s+\d+%)/i, weight: 35, label: 'อ้างการันตีกำไรไร้ความเสี่ยง (ผิด พ.ร.ก. สินทรัพย์ดิจิทัล / ก.ล.ต.)' },
  { re: /(โอนเข้าบัญชีบุคคล|โอนเข้าบัญชีส่วนตัว|บัญชีม้า|personal\s+bank\s+account)/i, weight: 35, label: 'ให้โอนเงินเข้าบัญชีบุคคลธรรมดา ไม่ใช่บัญชีบริษัทรับอนุญาต' },
  { re: /(กำไรวันละ\s*[1-9]|ปันผลรายวัน|daily\s+return\s+[1-9]%|300%\s+ต่อเดือน)/i, weight: 30, label: 'สัญญาผลตอบแทนรายวันสูงผิดปกติ (รูปแบบแชร์ลูกโซ่)' },
  { re: /(แอดไลน์\s*@|เข้ากลุ่ม\s*vip|อาจารย์พาเทรด|โค้ชสอนเทรดลับ|signal\s+vip)/i, weight: 20, label: 'ชักชวนเข้ากลุ่มลับ VIP / อาจารย์พาเทรด' },
  { re: /(ค่าปลดล็อกถอนเงิน|จ่ายภาษีก่อนถอน|เติมเงินเพื่อปลดอายัด|unlock\s+withdrawal\s+fee)/i, weight: 40, label: 'เรียกเก็บค่าธรรมเนียม/ภาษีก่อนถอนเงิน (กลโกง Pig Butchering)' },
  { re: /(seed\s+phrase|12\s*คำ|24\s*คำ|private\s+key|เชื่อมกระเป๋าเพื่อรับแอร์ดรอป)/i, weight: 40, label: 'ขอ Seed Phrase / Private Key หรือให้เชื่อมกระเป๋าปลอม' },
];

export interface ScamAuditResult {
  score: number;
  verdict: 'HIGH_RISK' | 'CAUTION' | 'LOW_SIGNAL';
  flags: string[];
  lookalikeDomains: string[];
  detectedAddresses: string[];
}

export function analyzeScamPayload(input: string): ScamAuditResult {
  const text = String(input || '').trim();
  const flags: string[] = [];
  const lookalikeDomains: string[] = [];
  let score = 0;

  for (const p of SCAM_PATTERNS) {
    if (p.re.test(text)) {
      score += p.weight;
      flags.push(p.label);
    }
  }

  // Extract URLs / domains and detect typosquatting / lookalike phishing domains
  const domainMatches = text.match(/(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi) || [];
  for (const raw of domainMatches) {
    const host = raw.replace(/^https?:\/\//i, '').toLowerCase().replace(/^www\./, '');
    if (TRUSTED_FINANCIAL_DOMAINS.includes(host)) continue;
    for (const trusted of TRUSTED_FINANCIAL_DOMAINS) {
      const dist = levenshtein(host, trusted);
      if ((dist > 0 && dist <= 2) || (host.includes(trusted.split('.')[0]) && !host.endsWith('.' + trusted))) {
        lookalikeDomains.push(`${host} (คล้ายเว็บจริง ${trusted})`);
        score += 35;
        flags.push(`ตรวจพบโดเมนเลียนแบบ (Lookalike/Phishing): ${host} คล้าย ${trusted}`);
        break;
      }
    }
  }

  const detectedAddresses = Array.from(new Set(text.match(/0x[a-fA-F0-9]{40}/g) || []));
  const clamped = Math.min(100, score);
  const verdict = clamped >= 50 ? 'HIGH_RISK' : clamped >= 20 ? 'CAUTION' : 'LOW_SIGNAL';
  return {
    score: clamped,
    verdict,
    flags: Array.from(new Set(flags)),
    lookalikeDomains: Array.from(new Set(lookalikeDomains)),
    detectedAddresses,
  };
}

// ==================== ZERO-KEY AUTONOMOUS PAPER ENGINE LOGIC ====================
export interface AutoMarketSnapshot {
  symbol: string;
  price: number;
  change24hPct: number;
  momentumScore?: number; // -100..+100
}

export interface ManagedPosition extends PositionSnapshot {
  stopLossPrice?: number;
  takeProfitPrice?: number;
  openedAt?: string;
}

export interface AutonomousDecision {
  action: 'BUY' | 'SELL' | 'HOLD';
  symbol: string;
  qty: number;
  price: number;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  reason: string;
}

export function evaluateAutonomousTick(params: {
  markets: AutoMarketSnapshot[];
  positions: Record<string, ManagedPosition>;
  equityUsd: number;
  cashUsd: number;
  limits: RiskLimits;
  strategy?: 'balanced_momentum' | 'trend_breakout' | 'defensive_mean_revert';
}): AutonomousDecision[] {
  const { markets, positions, equityUsd, cashUsd, limits, strategy = 'balanced_momentum' } = params;
  if (limits.killSwitchActive) return [];

  const decisions: AutonomousDecision[] = [];
  const priceMap = new Map<string, AutoMarketSnapshot>();
  for (const m of markets) {
    if (Number.isFinite(m.price) && m.price > 0) {
      priceMap.set(m.symbol.toUpperCase(), m);
    }
  }

  // 1. Always evaluate existing open positions for SL / TP / trailing exit first
  for (const pos of Object.values(positions)) {
    const sym = pos.symbol.toUpperCase();
    const mkt = priceMap.get(sym);
    if (!mkt || pos.qty <= 0) continue;
    const pnlPct = ((mkt.price - pos.avgPrice) / Math.max(1e-9, pos.avgPrice)) * 100;
    const slHit = pos.stopLossPrice ? mkt.price <= pos.stopLossPrice : pnlPct <= -2.5;
    const tpHit = pos.takeProfitPrice ? mkt.price >= pos.takeProfitPrice : pnlPct >= 4.5;

    if (slHit) {
      decisions.push({
        action: 'SELL',
        symbol: sym,
        qty: pos.qty,
        price: mkt.price,
        reason: `Auto Stop-Loss ทำงาน (${pnlPct.toFixed(2)}% @ $${mkt.price.toFixed(2)})`,
      });
    } else if (tpHit) {
      decisions.push({
        action: 'SELL',
        symbol: sym,
        qty: pos.qty,
        price: mkt.price,
        reason: `Auto Take-Profit ทำกำไรตามเป้า (+${pnlPct.toFixed(2)}% @ $${mkt.price.toFixed(2)})`,
      });
    }
  }

  // 2. Entry scan if we have cash and fewer than 3 active positions
  const openCount = Object.keys(positions).length - decisions.filter((d) => d.action === 'SELL').length;
  const maxNotional = Math.min(limits.maxOrderUsd * 0.65, equityUsd * (limits.maxAssetWeightPct / 100) * 0.6, cashUsd * 0.25);
  if (openCount >= 3 || maxNotional < 150) {
    return decisions;
  }

  const buyThreshold =
    strategy === 'trend_breakout' ? 1.2 : strategy === 'defensive_mean_revert' ? -2.2 : 0.35;
  const slPct = strategy === 'trend_breakout' ? 0.03 : 0.022;
  const tpPct = strategy === 'trend_breakout' ? 0.06 : 0.042;

  const candidates = markets
    .filter((m) => Number.isFinite(m.price) && m.price > 0 && !positions[m.symbol.toUpperCase()])
    .map((m) => {
      const score =
        strategy === 'defensive_mean_revert'
          ? -m.change24hPct + (m.momentumScore || 0) * 0.05
          : m.change24hPct + (m.momentumScore || 0) * 0.05;
      return { m, score };
    })
    .sort((a, b) => b.score - a.score);

  for (const { m } of candidates) {
    const qualified =
      strategy === 'defensive_mean_revert'
        ? m.change24hPct <= buyThreshold
        : m.change24hPct >= buyThreshold || (m.momentumScore ?? 0) >= 15;
    if (!qualified) continue;

    const sym = m.symbol.toUpperCase();
    const targetUsd = Math.max(150, Math.min(maxNotional, 2500));
    const qty = Number((targetUsd / m.price).toFixed(sym === 'BTC' || sym === 'ETH' ? 4 : 2));
    if (qty <= 0) continue;

    decisions.push({
      action: 'BUY',
      symbol: sym,
      qty,
      price: m.price,
      stopLossPrice: Number((m.price * (1 - slPct)).toFixed(2)),
      takeProfitPrice: Number((m.price * (1 + tpPct)).toFixed(2)),
      reason: `Auto-Pilot (${strategy}): สัญญาณ ${sym} 24h ${m.change24hPct >= 0 ? '+' : ''}${m.change24hPct.toFixed(2)}% ผ่านเกณฑ์เสี่ยง`,
    });
    break; // Max 1 new entry per tick for clean discipline
  }

  return decisions;
}

// ==================== ZERO-KEY LOCAL QUANT ASSISTANT FALLBACK ====================
export function buildLocalQuantAnswer(prompt: string, context: string): string {
  const q = String(prompt || '').trim();
  const ctx = String(context || '').trim();
  const lines = ctx
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);

  const lower = q.toLowerCase();
  const isRiskQuery = /(เสี่ยง|risk|pbo|dsr|overfit|drawdown|ขาดทุน|sl|stop)/i.test(lower);
  const isGoldQuery = /(ทอง|gold|xau)/i.test(lower);
  const isBtcQuery = /(btc|bitcoin|eth|crypto|คริปโต)/i.test(lower);
  const isPaperQuery = /(paper|พอร์ต|บอท|auto|ไม้|สัญญาณ)/i.test(lower);

  const summaryBlock = lines.length
    ? `ข้อมูลตลาดล่าสุดจากระบบ:\n- ${lines.slice(0, 6).join('\n- ')}`
    : 'ระบบกำลังใช้ข้อมูลราคาและสถิติ Quant ล่าสุดภายในแอปแบบ Zero-Key (ไม่ต้องใช้ API Key ภายนอก)';

  let guidance = '';
  if (isRiskQuery) {
    guidance =
      'แนวทางคุมความเสี่ยง: ยึดหลัก Half-Kelly และเพดาน Pre-Trade Risk Gate (ไม่เกินสัดส่วนต่อสินทรัพย์และขาดทุนรายวันสูงสุด) หากค่า CPCV PBO สูงกว่า 50% ให้ลดขนาดไม้และรอดูสัญญาณยืนยันจาก Regime ก่อนเพิ่มความเสี่ยง';
  } else if (isGoldQuery) {
    guidance =
      'มุมมองทองคำ (GOLD / ทองไทย 96.5%): ติดตามความสัมพันธ์ระหว่าง Spot XAU/USD กับอัตราแลกเปลี่ยน USD/THB ควบคู่กับสภาวะความผันผวน (Regime) และใช้ Stop-Loss ตาม ATR แทนการไล่ราคา';
  } else if (isBtcQuery) {
    guidance =
      'มุมมองคริปโต (BTC / ETH / SOL): ใช้ Deribit Options IV Skew ประกอบกับทิศทางเทรนด์ (ADX/Hurst) หาก Skew เอียงฝั่ง Put สูงให้ระวังแรงเหวี่ยงขาลงและแบ่งไม้ทยอยเข้าผ่าน Auto-Pilot Paper Engine';
  } else if (isPaperQuery) {
    guidance =
      'สถานะ Zero-Key Auto-Pilot: ระบบพอร์ตจำลองสามารถสแกนราคาสดและบริหาร SL/TP อัตโนมัติได้ทันทีโดยไม่ต้องใส่คีย์โบรกเกอร์ คุณสามารถกด "รันรอบสแกนทันที" หรือเปิดโหมด Auto-Runner ในแท็บพอร์ตจำลองได้เลย';
  } else {
    guidance =
      'ข้อสรุปเชิงปริมาณ: ใช้ข้อมูลราคาจาก MarketBus ร่วมกับการจัดพอร์ตแบบ Ledoit-Wolf HRP เพื่อกระจายความเสี่ยง และตรวจสอบสัญญาณซ้ำด้วยค่า DSR/Brier Score ในแท็บ Quant Lab ก่อนตัดสินใจทุกครั้ง';
  }

  return `[โหมดวิเคราะห์อัตโนมัติในเครื่อง · Zero-Key Quant Engine]\nคำถาม: "${q.slice(0, 180)}"\n\n${summaryBlock}\n\n${guidance}\n\nหมายเหตุ: เป็นการวิเคราะห์เชิงสถิติเพื่อการวิจัยและจำลองเท่านั้น ไม่ใช่คำแนะนำการลงทุนและไม่การันตีผลกำไร`;
}

