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
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper';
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
  availableCashUsd?: number;
}): RiskGateResult {
  const {
    intent,
    limits,
    portfolioEquityUsd,
    dailyRealizedPnlUsd,
    currentSymbolExposureUsd,
    ordersInLastMinute,
    availableCashUsd,
  } = params;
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
  if (
    intent.side === 'BUY' &&
    typeof availableCashUsd === 'number' &&
    Number.isFinite(availableCashUsd) &&
    notionalUsd * 1.001 > availableCashUsd
  ) {
    reasons.push(
      `Insufficient cash ($${availableCashUsd.toFixed(2)}) for BUY notional + slippage/fee (~$${(notionalUsd * 1.001).toFixed(2)})`
    );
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
  'coinbase.com',
  'bybit.com',
  'kraken.com',
  'metamask.io',
  'set.or.th',
  'sec.or.th',
  'settrade.com',
  'interactivebrokers.com',
  'tradingview.com',
];

const SCAM_PATTERNS: Array<{ re: RegExp; weight: number; label: string }> = [
  { re: /(การันตี|รับประกันกำไร|กำไรแน่นอน|ไม่ขาดทุน|guaranteed\s+profit|risk[- ]?free\s+\d+%)/i, weight: 35, label: 'อ้างการันตีกำไร/ผลตอบแทนแน่นอน (ผิด พ.ร.ก. สินทรัพย์ดิจิทัล / ก.ล.ต.)' },
  { re: /(โอนเข้าบัญชีบุคคล|โอนเข้าบัญชีส่วนตัว|บัญชีม้า|บัญชีชื่อบุคคล|personal\s+bank\s+account)/i, weight: 35, label: 'ให้โอนเงินเข้าบัญชีบุคคลธรรมดา ไม่ใช่บัญชีบริษัทรับอนุญาต' },
  { re: /(กำไรวันละ\s*\d|ต่อวัน\s*\d|\d+\s*%\s*ต่อวัน|\d+\s*%\s*ต่อสัปดาห์|ปันผลรายวัน|daily\s+return\s+[1-9]%|300%\s+ต่อเดือน)/i, weight: 35, label: 'สัญญาผลตอบแทนรายวัน/รายสัปดาห์สูงผิดปกติ (รูปแบบแชร์ลูกโซ่)' },
  { re: /(แอดไลน์|ไลน์\s*@|line\s*@|เข้ากลุ่ม\s*vip|กลุ่ม\s*vip|อาจารย์พาเทรด|ครูสอนเทรด|โค้ชสอนเทรด|signal\s+vip|กดรับออเดอร์|ทำภารกิจรับเงิน)/i, weight: 25, label: 'ชักชวนแอดไลน์ @ / เข้ากลุ่มลับ VIP / อาจารย์พาเทรด / กดรับออเดอร์ทำภารกิจ' },
  { re: /(ค่าปลดล็อกถอนเงิน|ค่าปลดล็อกบัญชี|ถอนไม่ได้|จ่ายภาษีก่อนถอน|เติมเงินเพื่อปลดอายัด|ต้องเติมเพิ่ม|โอนค่าภาษี|unlock\s+withdrawal\s+fee)/i, weight: 40, label: 'เรียกเก็บค่าธรรมเนียม/ภาษีก่อนถอนเงิน หรืออ้างบัญชีถูกอายัด (กลโกง Pig Butchering)' },
  { re: /(seed\s+phrase|12\s*คำ|24\s*คำ|private\s+key|เชื่อมกระเป๋าเพื่อรับแอร์ดรอป|connect\s+wallet\s+to\s+claim)/i, weight: 40, label: 'ขอ Seed Phrase / Private Key หรือให้เชื่อมกระเป๋าปลอม' },
  { re: /(ส่ง\s*[\d.,]+\s*(?:btc|eth|usdt|sol|bnb|xrp).{0,32}รับคืน|send\s+[\d.,]+\s*(?:btc|eth|usdt|sol|bnb|xrp).{0,32}(?:get|receive)\s+[\d.,]+|airdrop[- ]?claim|claim[- ]?airdrop|รับแอร์ดรอปฟรี)/i, weight: 40, label: 'กลโกงหลอกโอนเหรียญเพื่อรับคืนทวีคูณ หรือเว็บเคลม Airdrop ปลอม' },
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

  // Punycode (xn--) or Cyrillic/Greek mixed-script homograph attack detection
  if (/xn--[a-z0-9-]+/i.test(text)) {
    score += 35;
    flags.push('ตรวจพบโดเมน Punycode (xn--) ซึ่งมักใช้ปลอมอักษรให้ดูเหมือนเว็บจริง');
  }
  if (/[a-zA-Z]/.test(text) && /[\u0400-\u04FF\u0370-\u03FF]/.test(text)) {
    score += 35;
    flags.push('ตรวจพบอักษรต่างชุดผสม (Cyrillic/Greek Homograph) เพื่อลวงตาให้คล้ายเว็บการเงิน');
  }

  // Extract URLs / real domains (strictly require TLD letters >= 2 chars so decimals like 3.5% never match)
  const normalizeLeet = (s: string) =>
    s
      .replace(/0/g, 'o')
      .replace(/1/g, 'l')
      .replace(/3/g, 'e')
      .replace(/4/g, 'a')
      .replace(/5/g, 's')
      .replace(/7/g, 't');

  const domainMatches = text.match(/(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,12})/gi) || [];
  for (const raw of domainMatches) {
    const host = raw.replace(/^https?:\/\//i, '').toLowerCase().replace(/^www\./, '');
    if (TRUSTED_FINANCIAL_DOMAINS.includes(host)) continue;
    const normHost = normalizeLeet(host);
    const hostTokens = normHost.split(/[.-]+/).filter((t) => t.length >= 3);

    for (const trusted of TRUSTED_FINANCIAL_DOMAINS) {
      if (host.endsWith('.' + trusted)) break;
      const brandStem = trusted.split('.')[0];
      const dist = levenshtein(normHost, trusted);
      const tokenImpersonation =
        brandStem.length >= 4 &&
        hostTokens.some(
          (tok) => tok === brandStem || (tok.length >= 4 && levenshtein(tok, brandStem) <= 1)
        );
      if (
        (dist > 0 && dist <= 2) ||
        normHost.includes(brandStem) && brandStem.length >= 4 ||
        tokenImpersonation
      ) {
        lookalikeDomains.push(`${host} (คล้ายเว็บจริง ${trusted})`);
        score += 35;
        flags.push(`ตรวจพบโดเมนเลียนแบบ (Lookalike/Phishing): ${host} คล้าย ${trusted}`);
        break;
      }
    }
  }

  const evmAddrs = text.match(/0x[a-fA-F0-9]{40}/g) || [];
  const solAddrs = text.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g)?.filter((s) => /[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s)) || [];
  const detectedAddresses = Array.from(new Set([...evmAddrs, ...solAddrs]));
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

export type CommanderFocusFilter = 'ALL' | 'CRYPTO' | 'US_EQUITY' | 'GOLD_MACRO' | 'THAILAND';

const FOCUS_ASSET_ALLOWLIST: Record<CommanderFocusFilter, Set<string> | null> = {
  ALL: null,
  CRYPTO: new Set(['BTC', 'ETH', 'SOL']),
  US_EQUITY: new Set(['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'TSLA']),
  GOLD_MACRO: new Set(['GOLD', 'SILVER', 'EURUSD']),
  THAILAND: new Set(['SET_TH', 'GOLD']),
};

export function evaluateAutonomousTick(params: {
  markets: AutoMarketSnapshot[];
  positions: Record<string, ManagedPosition>;
  equityUsd: number;
  cashUsd: number;
  limits: RiskLimits;
  strategy?:
    | 'balanced_momentum'
    | 'trend_breakout'
    | 'defensive_mean_revert'
    | 'dual_momentum_gem'
    | 'cta_long_short';
  focus?: CommanderFocusFilter;
  championRule?: {
    family?: string;
    slPct?: number;
    tpPct?: number;
    oosNetReturnPct?: number;
  };
  omegaBotAllocationPct?: number;
}): AutonomousDecision[] {
  const {
    markets,
    positions,
    equityUsd,
    cashUsd,
    limits,
    strategy = 'balanced_momentum',
    focus = 'ALL',
    championRule,
    omegaBotAllocationPct,
  } = params;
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
    if (!mkt || Math.abs(pos.qty) < 1e-8) continue;

    if (pos.qty > 0) {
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
    } else {
      const absQty = Math.abs(pos.qty);
      const pnlPct = ((pos.avgPrice - mkt.price) / Math.max(1e-9, pos.avgPrice)) * 100;
      const slHit = pos.stopLossPrice ? mkt.price >= pos.stopLossPrice : pnlPct <= -2.5;
      const tpHit = pos.takeProfitPrice ? mkt.price <= pos.takeProfitPrice : pnlPct >= 4.5;

      if (slHit) {
        decisions.push({
          action: 'BUY',
          symbol: sym,
          qty: absQty,
          price: mkt.price,
          reason: `Auto Short Stop-Loss ทำงาน (${pnlPct.toFixed(2)}% @ $${mkt.price.toFixed(2)})`,
        });
      } else if (tpHit) {
        decisions.push({
          action: 'BUY',
          symbol: sym,
          qty: absQty,
          price: mkt.price,
          reason: `Auto Short Take-Profit ปิดกำไรตามเป้า (+${pnlPct.toFixed(2)}% @ $${mkt.price.toFixed(2)})`,
        });
      }
    }
  }

  // 2. Entry scan: halt new entries if Omega Commander suspended ML bot capital to 0%
  if (typeof omegaBotAllocationPct === 'number' && omegaBotAllocationPct <= 0) {
    return decisions;
  }
  const closedSyms = new Set(decisions.map((d) => d.symbol));
  const openCount = Object.keys(positions).filter((s) => !closedSyms.has(s.toUpperCase())).length;
  const maxNotional = Math.min(limits.maxOrderUsd * 0.65, equityUsd * (limits.maxAssetWeightPct / 100) * 0.6, cashUsd * 0.25);
  if (openCount >= 3 || maxNotional < 150) {
    return decisions;
  }

  const buyThreshold =
    strategy === 'trend_breakout'
      ? 1.2
      : strategy === 'dual_momentum_gem'
      ? 0.8
      : strategy === 'cta_long_short'
      ? 0.9
      : strategy === 'defensive_mean_revert'
      ? -2.2
      : 0.35;
  const champSlFrac =
    championRule?.slPct && Number.isFinite(championRule.slPct)
      ? Math.min(0.08, Math.max(0.01, championRule.slPct / 100))
      : null;
  const champTpFrac =
    championRule?.tpPct && Number.isFinite(championRule.tpPct)
      ? Math.min(0.15, Math.max(0.02, championRule.tpPct / 100))
      : null;
  const slPct = champSlFrac ?? (strategy === 'trend_breakout' || strategy === 'cta_long_short' ? 0.03 : 0.022);
  const tpPct = champTpFrac ?? (strategy === 'trend_breakout' || strategy === 'cta_long_short' ? 0.06 : 0.042);

  const allowSet = FOCUS_ASSET_ALLOWLIST[focus] || null;
  // Strictly respect Commander focus allowlist — never leak into crypto/foreign assets when focus !== 'ALL'
  const poolMarkets = markets.filter((m) => {
    if (!Number.isFinite(m.price) || m.price <= 0 || positions[m.symbol.toUpperCase()]) return false;
    if (!allowSet) return true;
    return allowSet.has(m.symbol.toUpperCase());
  });

  const candidates = poolMarkets
    .map((m) => {
      const mom = m.momentumScore || 0;
      const score =
        strategy === 'defensive_mean_revert'
          ? -m.change24hPct + mom * 0.05
          : strategy === 'cta_long_short'
          ? Math.abs(m.change24hPct) + Math.abs(mom) * 0.06
          : m.change24hPct + mom * 0.05;
      return { m, score };
    })
    .sort((a, b) => b.score - a.score);

  for (const { m } of candidates) {
    const mom = m.momentumScore ?? 0;
    const isCtaShort =
      strategy === 'cta_long_short' && m.change24hPct <= -1.2 && mom <= -18;
    const qualified =
      strategy === 'defensive_mean_revert'
        ? m.change24hPct <= buyThreshold
        : strategy === 'dual_momentum_gem'
        ? m.change24hPct >= buyThreshold && mom >= 10
        : strategy === 'cta_long_short'
        ? isCtaShort || (m.change24hPct >= buyThreshold && mom >= 15)
        : m.change24hPct >= buyThreshold || mom >= 15;
    if (!qualified) continue;

    const sym = m.symbol.toUpperCase();
    const targetUsd = Math.max(150, Math.min(maxNotional, 2500));
    const qty = Number((targetUsd / m.price).toFixed(sym === 'BTC' || sym === 'ETH' ? 4 : 2));
    if (qty <= 0) continue;

    const champTag = championRule?.family ? ` · Champion:${championRule.family}` : '';
    const focusTag = focus !== 'ALL' ? ` · Focus:${focus}` : '';
    const side: 'BUY' | 'SELL' = isCtaShort ? 'SELL' : 'BUY';
    decisions.push({
      action: side,
      symbol: sym,
      qty,
      price: m.price,
      stopLossPrice: Number((m.price * (side === 'BUY' ? 1 - slPct : 1 + slPct)).toFixed(2)),
      takeProfitPrice: Number((m.price * (side === 'BUY' ? 1 + tpPct : 1 - tpPct)).toFixed(2)),
      reason: `Auto-Pilot (${strategy}${focusTag}${champTag}): สัญญาณ ${side} ${sym} 24h ${m.change24hPct >= 0 ? '+' : ''}${m.change24hPct.toFixed(2)}% (Mom ${mom}) ผ่านเกณฑ์เสี่ยง`,
    });
    break;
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
    .slice(0, 14);

  const lower = q.toLowerCase();
  const isRiskQuery = /(เสี่ยง|risk|pbo|dsr|overfit|drawdown|ขาดทุน|sl|stop)/i.test(lower);
  const isGoldQuery = /(ทอง|gold|xau)/i.test(lower);
  const isBtcQuery = /(btc|bitcoin|eth|crypto|คริปโต)/i.test(lower);
  const isPaperQuery = /(paper|พอร์ต|บอท|auto|ไม้|สัญญาณ)/i.test(lower);

  const summaryBlock = lines.length
    ? `ข้อมูลตลาดและสถาบันล่าสุดจากระบบ:\n- ${lines.slice(0, 8).join('\n- ')}`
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
      'สถานะ Zero-Key Auto-Pilot: ระบบพอร์ตจำลองเชื่อมต่อกับโฟกัสของ Omega Commander และกลยุทธ์ Champion ของ Evolution Lab แล้ว สามารถกด "รันรอบสแกนทันที" หรือสลับกลยุทธ์ได้ในแท็บพอร์ตจำลอง';
  } else {
    guidance =
      'ข้อสรุปเชิงปริมาณ: ใช้ข้อมูลราคาจาก MarketBus ร่วมกับการจัดพอร์ตแบบ Ledoit-Wolf HRP เพื่อกระจายความเสี่ยง และตรวจสอบสัญญาณซ้ำด้วยค่า DSR/Brier Score ในแท็บ Quant Lab ก่อนตัดสินใจทุกครั้ง';
  }

  return `[โหมดวิเคราะห์อัตโนมัติในเครื่อง · Zero-Key Quant Engine]\nคำถาม: "${q.slice(0, 180)}"\n\n${summaryBlock}\n\n${guidance}\n\nหมายเหตุ: ตั้งค่า GEMINI_API_KEY ใน Settings > Secrets เพื่อเปิดสมองหลัก Gemini AI Co-Brain (รองรับทุกโมเดลและเลือกโมเดลที่ใช้งานได้ให้อัตโนมัติ · ข้อมูลนี้เป็นการวิเคราะห์เชิงสถิติ ไม่ใช่คำแนะนำการลงทุน)`;
}

// ==================== 4 FREQTRADE-STYLE PROTECTION PLUGINS ====================
export interface ProtectionConfig {
  cooldownMinutes?: number;
  stoplossGuardLookbackMin?: number;
  stoplossGuardMaxHits?: number;
  maxDrawdownStopPct?: number;
  lowProfitMinTrades?: number;
  lowProfitMinReturnPct?: number;
}

export interface ProtectionTradeRecord {
  symbol: string;
  closedAtIso: string;
  pnlUsd: number;
  notionalUsd: number;
  reason?: string;
}

export interface ProtectionPluginStatus {
  plugin: 'CooldownPeriod' | 'StoplossGuard' | 'MaxDrawdown' | 'LowProfitPairs';
  labelTh: string;
  triggered: boolean;
  detailTh: string;
}

export interface ProtectionEvaluationResult {
  globalBlocked: boolean;
  blockedSymbols: string[];
  plugins: ProtectionPluginStatus[];
  summaryTh: string;
}

export function evaluateProtections(params: {
  nowMs?: number;
  symbolToCheck?: string;
  recentTrades: ProtectionTradeRecord[];
  currentEquityUsd: number;
  peakEquityUsd: number;
  config?: ProtectionConfig;
}): ProtectionEvaluationResult {
  const nowMs = params.nowMs ?? Date.now();
  const cfg = {
    cooldownMinutes: params.config?.cooldownMinutes ?? 45,
    stoplossGuardLookbackMin: params.config?.stoplossGuardLookbackMin ?? 720,
    stoplossGuardMaxHits: params.config?.stoplossGuardMaxHits ?? 3,
    maxDrawdownStopPct: params.config?.maxDrawdownStopPct ?? 12,
    lowProfitMinTrades: params.config?.lowProfitMinTrades ?? 3,
    lowProfitMinReturnPct: params.config?.lowProfitMinReturnPct ?? -4.5,
  };

  const trades = [...params.recentTrades]
    .map((t) => ({ ...t, tsMs: Date.parse(t.closedAtIso) || 0 }))
    .filter((t) => t.tsMs > 0)
    .sort((a, b) => b.tsMs - a.tsMs);

  // 1. CooldownPeriod
  const latestTrade = trades[0];
  const minsSinceLast = latestTrade ? (nowMs - latestTrade.tsMs) / 60_000 : Infinity;
  const cooldownTriggered = latestTrade ? minsSinceLast >= 0 && minsSinceLast < cfg.cooldownMinutes : false;

  // 2. StoplossGuard
  const lookbackCutoff = nowMs - cfg.stoplossGuardLookbackMin * 60_000;
  const slHits = trades.filter(
    (t) => t.tsMs >= lookbackCutoff && (t.pnlUsd < 0 || /stop-?loss/i.test(t.reason || ''))
  ).length;
  const slGuardTriggered = slHits >= cfg.stoplossGuardMaxHits;

  // 3. MaxDrawdown
  const peak = Math.max(1, params.peakEquityUsd);
  const ddPct = Math.max(0, ((peak - params.currentEquityUsd) / peak) * 100);
  const maxDdTriggered = ddPct >= cfg.maxDrawdownStopPct;

  // 4. LowProfitPairs (per-symbol cumulative PnL % lock)
  const bySym = new Map<string, { count: number; pnl: number; notional: number }>();
  for (const t of trades) {
    const sym = t.symbol.toUpperCase();
    const cur = bySym.get(sym) || { count: 0, pnl: 0, notional: 0 };
    cur.count += 1;
    cur.pnl += t.pnlUsd;
    cur.notional += Math.max(1, t.notionalUsd);
    bySym.set(sym, cur);
  }
  const blockedSymbols: string[] = [];
  for (const [sym, stat] of bySym.entries()) {
    const retPct = (stat.pnl / Math.max(1, stat.notional)) * 100;
    if (stat.count >= cfg.lowProfitMinTrades && retPct <= cfg.lowProfitMinReturnPct) {
      blockedSymbols.push(sym);
    }
  }
  const checkSym = params.symbolToCheck?.toUpperCase();
  const lowProfitTriggered = checkSym ? blockedSymbols.includes(checkSym) : blockedSymbols.length > 0;

  const globalBlocked = cooldownTriggered || slGuardTriggered || maxDdTriggered;
  const plugins: ProtectionPluginStatus[] = [
    {
      plugin: 'CooldownPeriod',
      labelTh: 'CooldownPeriod (เว้นระยะหลังปิดไม้)',
      triggered: cooldownTriggered,
      detailTh: cooldownTriggered
        ? `เพิ่งปิดไม้เมื่อ ${Math.max(1, Math.round(minsSinceLast))} นาทีก่อน (พัก ${cfg.cooldownMinutes} นาที)`
        : `พร้อมเปิดไม้ (เกินระยะพัก ${cfg.cooldownMinutes} นาที)`,
    },
    {
      plugin: 'StoplossGuard',
      labelTh: 'StoplossGuard (เบรกเมื่อตัดขาดทุนถี่)',
      triggered: slGuardTriggered,
      detailTh: slGuardTriggered
        ? `ตัดขาดทุน ${slHits} ครั้งใน ${(cfg.stoplossGuardLookbackMin / 60).toFixed(0)} ชม. ล็อกชั่วคราว`
        : `ตัดขาดทุน ${slHits}/${cfg.stoplossGuardMaxHits} ครั้งใน ${(cfg.stoplossGuardLookbackMin / 60).toFixed(0)} ชม.`,
    },
    {
      plugin: 'MaxDrawdown',
      labelTh: 'MaxDrawdown (ตัดวงจรพอร์ตย่อลึก)',
      triggered: maxDdTriggered,
      detailTh: maxDdTriggered
        ? `Drawdown ปัจจุบัน -${ddPct.toFixed(1)}% เกินเพดาน -${cfg.maxDrawdownStopPct}%`
        : `Drawdown ปัจจุบัน -${ddPct.toFixed(1)}% (เพดาน -${cfg.maxDrawdownStopPct}%)`,
    },
    {
      plugin: 'LowProfitPairs',
      labelTh: 'LowProfitPairs (ล็อกคู่เหรียญ/หุ้นที่ขาดทุนสะสม)',
      triggered: lowProfitTriggered,
      detailTh: blockedSymbols.length
        ? `ระงับคู่ที่ผลงานแย่: ${blockedSymbols.join(', ')}`
        : 'ไม่มีสินทรัพย์ถูกระงับจากผลตอบแทนสะสมต่ำ',
    },
  ];

  const activeFlags = plugins.filter((p) => p.triggered).map((p) => p.plugin);
  return {
    globalBlocked,
    blockedSymbols,
    plugins,
    summaryTh: activeFlags.length
      ? `Protection ทำงาน (${activeFlags.join(', ')}) — ป้องกัน Overtrading เรียบร้อย`
      : 'ผ่านด่าน Protection 4 ชั้นครบ (Cooldown · SL Guard · MaxDD · LowProfitPairs)',
  };
}

// ==================== CUSUM + 3-STATE HMM + VOL TARGETING ====================
export interface CusumHmmVolTargetResult {
  cusumBreakDetected: boolean;
  cusumDirection: 'UP_BREAK' | 'DOWN_BREAK' | 'NONE';
  cusumScore: number;
  hmmState: 'CALM_BULL' | 'SIDEWAYS_CHOP' | 'CRISIS_BEAR';
  hmmProbabilitiesPct: {
    calmBull: number;
    sidewaysChop: number;
    crisisBear: number;
  };
  realizedVolAnnPct: number;
  targetVolAnnPct: number;
  volTargetScalar: number; // [0.25..1.25]
  summaryTh: string;
}

export function computeCusumAndHmmVolTarget(
  closes: number[],
  targetVolAnnPct = 14
): CusumHmmVolTargetResult {
  const clean = closes.filter((c) => Number.isFinite(c) && c > 0);
  if (clean.length < 25) {
    return {
      cusumBreakDetected: false,
      cusumDirection: 'NONE',
      cusumScore: 0,
      hmmState: 'SIDEWAYS_CHOP',
      hmmProbabilitiesPct: { calmBull: 33, sidewaysChop: 34, crisisBear: 33 },
      realizedVolAnnPct: targetVolAnnPct,
      targetVolAnnPct,
      volTargetScalar: 1,
      summaryTh: 'ข้อมูลไม่พอคำนวณ CUSUM/HMM (ใช้สัดส่วน 1.0x ชั่วคราว)',
    };
  }

  const rets: number[] = [];
  for (let i = 1; i < clean.length; i++) {
    rets.push((clean[i] - clean[i - 1]) / clean[i - 1]);
  }
  const recent20 = rets.slice(-20);
  const mean20 = recent20.reduce((s, r) => s + r, 0) / recent20.length;
  const var20 = recent20.reduce((s, r) => s + (r - mean20) ** 2, 0) / Math.max(1, recent20.length - 1);
  const dailyStd = Math.max(0.002, Math.sqrt(var20));
  const realizedVolAnnPct = Number((dailyStd * Math.sqrt(252) * 100).toFixed(1));

  // Symmetric CUSUM structural-break filter over trailing 40 bars
  const baseWindow = rets.slice(-Math.min(rets.length, 40));
  const baseMean = baseWindow.reduce((s, r) => s + r, 0) / baseWindow.length;
  const baseStd = Math.max(
    0.003,
    Math.sqrt(baseWindow.reduce((s, r) => s + (r - baseMean) ** 2, 0) / Math.max(1, baseWindow.length - 1))
  );
  let sPos = 0;
  let sNeg = 0;
  for (const r of recent20) {
    const z = (r - baseMean) / baseStd;
    sPos = Math.max(0, sPos + z - 0.5);
    sNeg = Math.min(0, sNeg + z + 0.5);
  }
  const threshold = 3.2;
  const cusumDirection: CusumHmmVolTargetResult['cusumDirection'] =
    sPos >= threshold && sPos >= Math.abs(sNeg)
      ? 'UP_BREAK'
      : Math.abs(sNeg) >= threshold
      ? 'DOWN_BREAK'
      : 'NONE';
  const cusumScore = Number(Math.max(sPos, Math.abs(sNeg)).toFixed(2));
  const cusumBreakDetected = cusumDirection !== 'NONE';

  // 3-State Gaussian HMM Regime Posterior (Calm Bull, Sideways Chop, Crisis Bear)
  const annRet20 = mean20 * 252;
  const gaussScore = (x: number, mu: number, sig: number) =>
    -((x - mu) ** 2) / (2 * sig * sig) - Math.log(sig);

  const lCalm =
    gaussScore(annRet20, 0.16, 0.25) + gaussScore(realizedVolAnnPct / 100, 0.14, 0.10);
  const lSide =
    gaussScore(annRet20, 0.01, 0.18) + gaussScore(realizedVolAnnPct / 100, 0.22, 0.14);
  const lCrisis =
    gaussScore(annRet20, -0.28, 0.35) + gaussScore(realizedVolAnnPct / 100, 0.45, 0.20);

  const mx = Math.max(lCalm, lSide, lCrisis);
  const eC = Math.exp(lCalm - mx);
  const eS = Math.exp(lSide - mx);
  const eB = Math.exp(lCrisis - mx);
  const sumE = eC + eS + eB;
  const pCalm = Math.round((eC / sumE) * 100);
  const pSide = Math.round((eS / sumE) * 100);
  const pCrisis = Math.max(0, 100 - pCalm - pSide);

  const hmmState: CusumHmmVolTargetResult['hmmState'] =
    pCrisis >= pCalm && pCrisis >= pSide
      ? 'CRISIS_BEAR'
      : pCalm >= pSide
      ? 'CALM_BULL'
      : 'SIDEWAYS_CHOP';

  const rawScalar = targetVolAnnPct / Math.max(4, realizedVolAnnPct);
  const regimeHaircut = hmmState === 'CRISIS_BEAR' ? 0.65 : cusumDirection === 'DOWN_BREAK' ? 0.75 : 1;
  const volTargetScalar = Number(Math.max(0.25, Math.min(1.25, rawScalar * regimeHaircut)).toFixed(2));

  return {
    cusumBreakDetected,
    cusumDirection,
    cusumScore,
    hmmState,
    hmmProbabilitiesPct: {
      calmBull: pCalm,
      sidewaysChop: pSide,
      crisisBear: pCrisis,
    },
    realizedVolAnnPct,
    targetVolAnnPct,
    volTargetScalar,
    summaryTh: `HMM: ${hmmState} (${Math.max(pCalm, pSide, pCrisis)}%) · CUSUM ${cusumDirection} (${cusumScore}) · Vol-Target ${volTargetScalar}x`,
  };
}

// ==================== VOLATILITY-SCALED TCA SLIPPAGE & DRIFT AUDIT ====================
export function computeVolatilityScaledSlippageBps(
  baseBps: number,
  realizedVolAnnPct: number,
  orderNotionalUsd: number,
  barDollarVol = 50_000_000
): number {
  const safeBase = Math.max(1, baseBps);
  const volRatio = Math.max(0.5, realizedVolAnnPct / 20);
  const participation = Math.max(0, orderNotionalUsd) / Math.max(10_000, barDollarVol);
  const marketImpactBps = 250 * Math.sqrt(participation);
  return Number(Math.min(150, safeBase * volRatio + marketImpactBps).toFixed(2));
}

export interface BacktestVsPaperDriftReport {
  backtestReturnPct: number;
  paperReturnPct: number;
  returnDriftPct: number;
  backtestMaxDdPct: number;
  paperMaxDdPct: number;
  status: 'ALIGNED' | 'WATCH' | 'DIVERGENT';
  summaryTh: string;
}

export function computeBacktestVsPaperDrift(
  backtestReturnPct: number,
  backtestMaxDdPct: number,
  paperEquityHistory: Array<{ equityUsd: number }>,
  paperInitialEquityUsd = 100_000
): BacktestVsPaperDriftReport {
  const pts = paperEquityHistory.map((p) => p.equityUsd).filter((v) => Number.isFinite(v) && v > 0);
  const startEq = pts[0] || paperInitialEquityUsd;
  const endEq = pts[pts.length - 1] || startEq;
  const paperReturnPct = Number((((endEq - startEq) / Math.max(1, startEq)) * 100).toFixed(2));

  let peak = startEq;
  let paperMaxDdPct = 0;
  for (const eq of pts) {
    if (eq > peak) peak = eq;
    const dd = ((peak - eq) / Math.max(1, peak)) * 100;
    if (dd > paperMaxDdPct) paperMaxDdPct = dd;
  }
  paperMaxDdPct = Number(paperMaxDdPct.toFixed(2));

  const returnDriftPct = Number((paperReturnPct - backtestReturnPct).toFixed(2));
  const absDrift = Math.abs(returnDriftPct);
  const ddGap = paperMaxDdPct - backtestMaxDdPct;
  const status: BacktestVsPaperDriftReport['status'] =
    absDrift >= 8 || ddGap >= 5 ? 'DIVERGENT' : absDrift >= 3.5 || ddGap >= 2.5 ? 'WATCH' : 'ALIGNED';

  const summaryTh =
    status === 'ALIGNED'
      ? `Paper จริงเกาะติดผล Backtest (${paperReturnPct >= 0 ? '+' : ''}${paperReturnPct}% vs ${backtestReturnPct >= 0 ? '+' : ''}${backtestReturnPct}%, Drift ${returnDriftPct}%)`
      : status === 'WATCH'
      ? `เริ่มมีส่วนต่าง Paper vs Backtest (${returnDriftPct}%) — ตรวจสอบ Slippage & Timing`
      : `เตือน Drift สูง (${returnDriftPct}% / DD gap +${ddGap.toFixed(1)}%) — พิจารณาลดขนาดไม้และจูน TCA`;

  return {
    backtestReturnPct: Number(backtestReturnPct.toFixed(2)),
    paperReturnPct,
    returnDriftPct,
    backtestMaxDdPct: Number(backtestMaxDdPct.toFixed(2)),
    paperMaxDdPct,
    status,
    summaryTh,
  };
}


