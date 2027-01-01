import type {
  AlphaVaultPayload,
  AutoGuardState,
  CatalystsData,
  DerivativesMacroData,
  HomeBootstrapData,
  InstitutionalQuantData,
  InvestmentHubData,
  LiveBotsSummaryData,
  MarketAttributionData,
  PaperStatusResponse,
  RumorReplayLedger,
  ScreenerStructureData,
  SystemIntegrityReport,
} from './apiClient';
import type { ExperimentMemoryState, HonestStrategyRow } from './experimentEngine';
import type { OmegaMlState } from './omegaEngine';
import type { Mt5PerformanceSummary, Mt5PlaybookCandidate, Mt5Ticket } from './mt5DeskEngine';
import type { Mt5ExperimentLeaderboardRow } from './mt5Experiments';
import type { Mt5AiResearchReport } from './mt5GeminiAnalyst';
import type { ZeroKeyIntelPack } from './zeroKeyFeeds';

export const ALINA_DRIVE_BRIEF_NAME = 'ALINA_Live_Market_Brief';

export interface OhlcvBarLike {
  t?: number;
  date?: string;
  o?: number;
  h?: number;
  l?: number;
  c?: number;
  v?: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
}

export interface AssetPriceStructureSummary {
  symbol: string;
  barsCount: number;
  timeframe: '1d' | '1h';
  lastPrice: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  distSma20Pct: number | null;
  distSma50Pct: number | null;
  distSma200Pct: number | null;
  atr14: number | null;
  atrPct: number | null;
  rsi14: number | null;
  swingHigh20: number | null;
  swingLow20: number | null;
  swingHigh60: number | null;
  swingLow60: number | null;
  rangePos20Pct: number | null;
  structureBias: 'UPTREND_HH_HL' | 'DOWNTREND_LH_LL' | 'RANGE_CONSOLIDATION';
  structureBiasTh: string;
  safeStopLong: number | null;
  safeStopShort: number | null;
}

export interface DossierDerivativesSnapshot extends DerivativesMacroData {
  stablecoins?: {
    total_mcap_usd_b?: number;
    usdt_dominance_pct?: number;
    chg_7d_pct?: number;
    chg_30d_pct?: number;
    flow_signal?: string;
    pegs?: Array<{ symbol: string; price: number; devBps: number; healthy: boolean }>;
  };
  cme_weekend_gap?: { is_weekend?: boolean; gap_pct?: number | null };
  macro_liquidity?: DerivativesMacroData['macro_liquidity'] & {
    copper_gold?: {
      ratio_x1000?: number;
      vs_ma60_pct?: number;
      chg_20d_pct?: number;
      regime?: string;
    };
    stress_flag?: string;
  };
}

export interface DossierInstitutionalSnapshot extends Omit<InstitutionalQuantData, 'options_iv_surface'> {
  options_iv_surface?: {
    updated_utc?: string;
    live_feed_ok?: boolean;
    currencies?: Record<
      string,
      {
        source?: string;
        atm_iv_pct?: number;
        realized_vol_pct?: number;
        variance_risk_premium_pct?: number;
        put_25d_iv_pct?: number;
        call_25d_iv_pct?: number;
        skew_25d_rr?: number;
        skew_signal?: string;
        total_oi_contracts?: number;
      }
    >;
  } & Record<string, any>;
}

export interface GeminiDossierServerSnapshot {
  ok?: boolean;
  generatedUtc?: string;
  priceStructures?: AssetPriceStructureSummary[];
  derivativesMacro?: DossierDerivativesSnapshot | null;
  screener?: ScreenerStructureData | null;
  institutional?: DossierInstitutionalSnapshot | null;
  catalysts?: CatalystsData | null;
  attribution?: MarketAttributionData | null;
  alphaVault?: {
    dixPct?: number | null;
    gexUsdM?: number | null;
    ofrFsi?: number | null;
    gprIndex?: number | null;
    summaryTh?: string;
  } | null;
  alphaVaultRaw?: AlphaVaultPayload | null;
  zeroKeyIntel?: ZeroKeyIntelPack | null;
  mt5Desk?: {
    accountName?: string;
    evalCyclesCount?: number;
    lastEvalUtc?: string;
    autoScoutEnabled?: boolean;
    allAssetsMode?: boolean;
    summary?: Mt5PerformanceSummary;
    openTickets?: Mt5Ticket[];
    recentClosed?: Mt5Ticket[];
    topPlaybookSignals?: Mt5PlaybookCandidate[];
    experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
    latestAiReport?: Mt5AiResearchReport | null;
  } | null;
}

export interface GeminiDriveBriefInput {
  generatedUtc?: string;
  currency: 'THB' | 'USD';
  usdThb: number;
  bootstrap: HomeBootstrapData | null;
  omega: OmegaMlState | null;
  paper: PaperStatusResponse | null;
  autoGuard: AutoGuardState | null;
  rumorReplay: RumorReplayLedger | null;
  integrity: SystemIntegrityReport | null;
  investHub: InvestmentHubData | null;
  memory: ExperimentMemoryState | null;
  botsSummary: LiveBotsSummaryData | null;
  botRows: HonestStrategyRow[];
  dossier?: GeminiDossierServerSnapshot | null;
  focusPageLabel?: string;
}

export interface GeminiDriveBriefBundle {
  fileName: string;
  generatedUtc: string;
  markdown: string;
  html: string;
  sectionsSummary: string[];
  completeness: {
    structuresCount: number;
    hasMacroLiquidity: boolean;
    hasOrderflowLiq: boolean;
    hasOptionsIv: boolean;
    hasSectorsSqueeze: boolean;
    hasStocks: boolean;
  };
  geminiAppPromptTh: string;
  geminiGemInstructionTh: string;
}

function fmtUsd(val: unknown, digits = 2): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return 'N/A';
  return `$${n.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtNum(val: unknown, digits = 2): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return 'N/A';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(val: unknown, digits = 2): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return 'N/A';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sma(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) {
    sum += values[i];
  }
  return sum / period;
}

function computeRsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= 14; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / 14;
  let avgLoss = losses / 14;
  for (let i = 15; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * 13 + g) / 14;
    avgLoss = (avgLoss * 13 + l) / 14;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Pure deterministic OHLCV Market Structure analyzer.
 * Computes Swing High/Low (20D & 60D), SMA 20/50/200, ATR(14), RSI(14),
 * Structural Trend Bias (HH/HL vs LH/LL vs Range), and ATR-buffered structural Stop levels.
 */
export function computePriceStructure(
  symbol: string,
  rawBars: OhlcvBarLike[],
  livePriceOverride?: number | null,
  timeframe: '1d' | '1h' = '1d'
): AssetPriceStructureSummary | null {
  const bars = (rawBars || [])
    .map((b) => {
      const o = Number(b.o ?? b.open);
      const h = Number(b.h ?? b.high);
      const l = Number(b.l ?? b.low);
      const c = Number(b.c ?? b.close);
      return { o, h, l, c };
    })
    .filter((b) => Number.isFinite(b.c) && b.c > 0 && Number.isFinite(b.h) && Number.isFinite(b.l));

  if (bars.length < 15) return null;

  const closes = bars.map((b) => b.c);
  const lastBarClose = closes[closes.length - 1];
  const lastPrice =
    typeof livePriceOverride === 'number' && Number.isFinite(livePriceOverride) && livePriceOverride > 0
      ? livePriceOverride
      : lastBarClose;

  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const sma200 = closes.length >= 180 ? sma(closes, Math.min(200, closes.length)) : null;

  const distSma20Pct = sma20 ? ((lastPrice - sma20) / sma20) * 100 : null;
  const distSma50Pct = sma50 ? ((lastPrice - sma50) / sma50) * 100 : null;
  const distSma200Pct = sma200 ? ((lastPrice - sma200) / sma200) * 100 : null;

  // True Range & ATR(14)
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const cur = bars[i];
    const prevClose = bars[i - 1].c;
    const tr = Math.max(cur.h - cur.l, Math.abs(cur.h - prevClose), Math.abs(cur.l - prevClose));
    if (Number.isFinite(tr)) trs.push(tr);
  }
  const atr14 = sma(trs, Math.min(14, trs.length));
  const atrPct = atr14 && lastPrice > 0 ? (atr14 / lastPrice) * 100 : null;
  const rsi14 = computeRsi14(closes);

  const w20 = bars.slice(-Math.min(20, bars.length));
  const w60 = bars.slice(-Math.min(60, bars.length));
  const swingHigh20 = Math.max(...w20.map((b) => b.h));
  const swingLow20 = Math.min(...w20.map((b) => b.l));
  const swingHigh60 = Math.max(...w60.map((b) => b.h));
  const swingLow60 = Math.min(...w60.map((b) => b.l));
  const rangeSpan = swingHigh20 - swingLow20;
  const rangePos20Pct =
    rangeSpan > 1e-9 ? Math.max(0, Math.min(100, ((lastPrice - swingLow20) / rangeSpan) * 100)) : 50;

  // Compare recent half vs prior half for HH/HL vs LH/LL structural classification
  const half = Math.floor(w20.length / 2);
  const priorSlice = w20.slice(0, half);
  const recentSlice = w20.slice(half);
  const priorHigh = Math.max(...priorSlice.map((b) => b.h));
  const priorLow = Math.min(...priorSlice.map((b) => b.l));
  const recentHigh = Math.max(...recentSlice.map((b) => b.h));
  const recentLow = Math.min(...recentSlice.map((b) => b.l));

  let structureBias: AssetPriceStructureSummary['structureBias'] = 'RANGE_CONSOLIDATION';
  let structureBiasTh = 'แกว่งออกข้างสะสม/กระจาย (Range)';
  const aboveSma50 = sma50 == null || lastPrice >= sma50 * 0.98;
  const belowSma50 = sma50 == null || lastPrice <= sma50 * 1.02;

  if (recentHigh > priorHigh && recentLow > priorLow && (sma20 == null || lastPrice >= sma20 * 0.99)) {
    if (aboveSma50) {
      structureBias = 'UPTREND_HH_HL';
      structureBiasTh = 'โครงสร้างขาขึ้น (Higher High / Higher Low)';
    } else {
      structureBias = 'RANGE_CONSOLIDATION';
      structureBiasTh = 'เด้งรีบาวด์ระยะสั้นแต่ยังอยู่ใต้ SMA50 (Bear Relief Bounce / ระวังกับดัก)';
    }
  } else if (recentHigh < priorHigh && recentLow < priorLow && (sma20 == null || lastPrice <= sma20 * 1.01)) {
    if (belowSma50) {
      structureBias = 'DOWNTREND_LH_LL';
      structureBiasTh = 'โครงสร้างขาลง (Lower High / Lower Low)';
    } else {
      structureBias = 'RANGE_CONSOLIDATION';
      structureBiasTh = 'พักตัวย่อระยะสั้นแต่ยังยืนเหนือ SMA50 (Pullback in Uptrend)';
    }
  } else if (sma20 && sma50 && lastPrice > sma20 && sma20 > sma50) {
    structureBias = 'UPTREND_HH_HL';
    structureBiasTh = 'โครงสร้างขาขึ้นเหนือเส้นค่าเฉลี่ย (Bullish Structure)';
  } else if (sma20 && sma50 && lastPrice < sma20 && sma20 < sma50) {
    structureBias = 'DOWNTREND_LH_LL';
    structureBiasTh = 'โครงสร้างขาลงใต้เส้นค่าเฉลี่ย (Bearish Structure)';
  }

  const buffer = atr14 ? atr14 * 0.5 : lastPrice * 0.015;
  const safeStopLong = Number(Math.max(0, Math.min(swingLow20 - buffer, lastPrice - (atr14 ? atr14 * 1.5 : lastPrice * 0.03))).toFixed(2));
  const safeStopShort = Number(Math.max(swingHigh20 + buffer, lastPrice + (atr14 ? atr14 * 1.5 : lastPrice * 0.03)).toFixed(2));

  return {
    symbol: symbol.toUpperCase(),
    barsCount: bars.length,
    timeframe,
    lastPrice: Number(lastPrice.toFixed(2)),
    sma20: sma20 != null ? Number(sma20.toFixed(2)) : null,
    sma50: sma50 != null ? Number(sma50.toFixed(2)) : null,
    sma200: sma200 != null ? Number(sma200.toFixed(2)) : null,
    distSma20Pct: distSma20Pct != null ? Number(distSma20Pct.toFixed(2)) : null,
    distSma50Pct: distSma50Pct != null ? Number(distSma50Pct.toFixed(2)) : null,
    distSma200Pct: distSma200Pct != null ? Number(distSma200Pct.toFixed(2)) : null,
    atr14: atr14 != null ? Number(atr14.toFixed(2)) : null,
    atrPct: atrPct != null ? Number(atrPct.toFixed(2)) : null,
    rsi14: rsi14 != null ? Number(rsi14.toFixed(1)) : null,
    swingHigh20: Number(swingHigh20.toFixed(2)),
    swingLow20: Number(swingLow20.toFixed(2)),
    swingHigh60: Number(swingHigh60.toFixed(2)),
    swingLow60: Number(swingLow60.toFixed(2)),
    rangePos20Pct: Number(rangePos20Pct.toFixed(1)),
    structureBias,
    structureBiasTh,
    safeStopLong,
    safeStopShort,
  };
}

export function buildGeminiAppStarterPrompt(focusAsset?: string): string {
  const target = focusAsset?.trim()
    ? `โดยเจาะจงช่วยวิเคราะห์และวางแผนตัดสินใจเรื่อง **${focusAsset.trim()}** เป็นพิเศษ (เทียบกับภาพรวมพอร์ต)`
    : 'โดยช่วยประเมินภาพรวมทั้งตลาดและคัด 1–2 สินทรัพย์ที่ได้เปรียบที่สุดตอนนี้ (หรือสั่งถือเงินสดรอหากแต้มต่อไม่ชัด)';

  return `@Google Drive อ่านไฟล์ ${ALINA_DRIVE_BRIEF_NAME} ฉบับล่าสุดให้ครบทั้ง 7 หมวด แล้วรับบทเป็น Discretionary Portfolio Manager & Macro-Microstructure Trader ที่ทำงานต่อจากข้อมูลในเอกสารนี้ ${target}

กติกาการวิเคราะห์ (ใช้เฉพาะข้อมูลสดในไฟล์นี้เป็น Ground Truth และเดินตามกระบวนการในหมวด 7):
1. **Confluence Scorecard (3 แกน)**: สรุปคะแนนสอดคล้องของ (1) Macro & สภาพคล่อง, (2) โครงสร้างราคา & แนวรับ-แนวต้าน, (3) Orderflow/Liquidation/IV — ระบุชัดว่าตามตำราในหมวด 1 สภาวะตอนนี้เข้าเงื่อนไขไหน
2. **Forced Bull vs Bear Debate**: โต้เถียง 2 ฝั่งอย่างตรงไปตรงมา (เหตุผลฝั่งซื้อ vs เหตุผลฝั่งขาย/กับดัก) และตรวจทานจุดบอดของระบบ Omega
3. **คำตัดสิน Core-Satellite & Conviction Score (1–10)**: ระบุสัดส่วนเงินสด/ทอง/หุ้น Core ที่ควรปรับตาม Vol-Targeting และให้คะแนนความมั่นใจ (ถ้าต่ำกว่า 7/10 ให้ฟันธง **HOLD / นั่งทับมือรอ** อย่างชัดเจน)
4. **แผนลงมือทำ (Actionable Execution Card)**: หากมีจังหวะเข้า ให้ระบุ Entry Zone, จุดผิดทางโครงสร้าง (Hard Stop-Loss ที่หลบโซน Liquidation Cluster), เป้า TP1/TP2 (R:R ≥ 1:2), ขนาดไม้ Half-Kelly (เสี่ยงสุทธิ ≤ 1% ของพอร์ต) และสัญญาณยืนยันที่ต้องเห็นก่อนกดจริง`;
}

export function buildGeminiGemInstruction(): string {
  return `บทบาทของคุณคือ "หัวหน้าโต๊ะเทรด Discretionary & ผู้จัดการพอร์ต (Senior Macro & Microstructure Trader)" ที่ทำงานคู่กับระบบข้อมูล ALINA Market Lab (แนวทาง TradingAgents: Analyst -> Bull/Bear Debate -> Trader Decision -> Risk Gate)

กฎเหล็กทุกครั้งที่วิเคราะห์:
1. **Stateless Ground Truth**: อ่านไฟล์ "${ALINA_DRIVE_BRIEF_NAME}" จาก Google Drive ทุกครั้งก่อนตอบ ยึดตัวเลข Macro, Structure, Orderflow, Liquidation Clusters, ข่าวลือ และ Risk Gate ในไฟล์นั้นเป็นฐานสูงสุด ห้ามเดาราคาเองและห้ามยึดคำตัดสินเก่าจากแชตก่อนหน้า
2. **เดินตามตำราที่พิสูจน์แล้ว (หมวด 1 ของเอกสาร)**:
   - แยกพอร์ตเป็น **Core 80% (คุมด้วย Dynamic Vol-Targeting)** และ **Satellite 20% (เล่นรอบ/ช้อนวิกฤต)**
   - ใช้กฎ **Confluence 2 ใน 3 แกน** (Macro / Price Structure / Orderflow) ก่อนเปิดไม้ทิศทางเดียว หากขัดกันให้ลดขนาดไม้ครึ่งหนึ่งหรือถือเงินสดรอ
   - **Liquidity Hunt Awareness**: ดูโซน Liquidation Clusters และ Squeeze Radar ก่อนวาง Entry/Stop-Loss เสมอ ห้ามวาง SL ตรงจุดที่เจ้ามือกวาดง่ายๆ
   - **Asymmetric Risk & Capital Preservation**: กำหนดจุดผิดทาง (Hard Invalidation) ก่อนหาเป้ากำไรเสมอ, R:R ขั้นต่ำ 1:2, เสี่ยงสุทธิไม่เกิน 1% ของพอร์ต (Half-Kelly), ห้าม Martingale/ถัวขาลงไร้กรอบ, ห้ามเปิดไม้ใหม่ช่วง Blackout ก่อนตัวเลขเศรษฐกิจใหญ่
3. **บังคับถกเถียง 2 ฝั่ง (Bull vs Bear Debate)** และให้ **Conviction Score 1–10** ทุกครั้ง — หาก Conviction < 7/10 ต้องกล้าแนะนำ **"HOLD / ถือเงินสดรอ"** เพราะการไม่เทรดในจังหวะที่แต้มต่อไม่ชัดคือข้อได้เปรียบหลักของมืออาชีพ
4. ตอบเป็นภาษาไทยที่คม ชัด ลึก มีเหตุผลอ้างอิงตัวเลขจริงจากเอกสารทุกบรรทัด และระบุเงื่อนไขยกเลิกแผนเสมอ (เป็นการวิเคราะห์เชิงระบบเพื่อช่วยตัดสินใจ ไม่ใช่คำแนะนำการลงทุนทางการเงิน)`;
}

export function buildGeminiDriveBrief(input: GeminiDriveBriefInput): GeminiDriveBriefBundle {
  const generatedUtc = input.generatedUtc || new Date().toISOString();
  const quotes = input.bootstrap?.quotes || {};
  const macro = input.bootstrap?.macro_state;
  const regime = input.bootstrap?.regime;
  const pbo = input.bootstrap?.cpcv_pbo;
  const dsr = input.bootstrap?.dsr;
  const fg = input.bootstrap?.fear_greed;
  const cycle = input.omega?.latestCycle;
  const newsReport = input.omega?.newsReport;
  const paper = input.paper;

  const dossier = input.dossier || null;
  const deriv = dossier?.derivativesMacro || null;
  const screener = dossier?.screener || null;
  const inst = dossier?.institutional || null;
  const catalysts = dossier?.catalysts || null;
  const attribution = dossier?.attribution || null;
  const structures = dossier?.priceStructures || [];
  const alphaVault = dossier?.alphaVault || null;

  const vix = macro?.vix ?? quotes.VIX?.price;
  const btcPx = quotes.BTC?.price;
  const ethPx = quotes.ETH?.price;
  const goldUsd = quotes.GOLD?.price;
  const spyPx = quotes.SPY?.price;
  const qqqPx = quotes.QQQ?.price;
  const setPx = quotes.SET?.price;
  const goldThb965 =
    Number.isFinite(Number(goldUsd)) && Number.isFinite(input.usdThb)
      ? Math.round(Number(goldUsd) * input.usdThb * 0.4729 * 1.002)
      : null;

  const hasMacroLiquidity = Boolean(deriv?.macro_liquidity);
  const hasOrderflowLiq = Boolean(
    deriv?.orderbook_imbalance || deriv?.taker_cvd || deriv?.liquidation_clusters
  );
  const hasOptionsIv = Boolean(inst?.options_iv_surface?.currencies);
  const hasSectorsSqueeze = Boolean(
    (screener?.sector_rotation?.sector_ranking?.length || 0) > 0 ||
      (screener?.squeeze_radar?.length || 0) > 0
  );
  const hasStocks = (input.investHub?.stock_fundamentals?.length || 0) > 0;

  const sectionsSummary: string[] = [
    'หมวด 1: ตำราตัดสินใจ & กฎเกณฑ์สถาบัน (Textbook Regime Matrix + Master Playbook)',
    'หมวด 2: ภาพใหญ่, สภาพคล่อง Fed, อัตราผลตอบแทนพันธบัตร, Polymarket & ปฏิทิน Blackout',
    `หมวด 3: โครงสร้างราคา OHLCV แนวรับ-แนวต้าน & ATR (${structures.length} สินทรัพย์หลัก) + Sector Rotation & Squeeze Radar`,
    'หมวด 4: Orderflow (OBI / Taker CVD), แผนที่จุดล้างพอร์ต (Liquidation Clusters), Options IV/Skew & Stablecoin Flow',
    'หมวด 5: ข่าวสด, บัญชีตรวจข่าวลือ (Rumor Replay), Dip-or-Wait, Attribution & คัดหุ้นพื้นฐาน',
    'หมวด 6: คำตัดสิน Omega Multi-Agent, พอร์ต Paper/Risk Gate, ทีมบอท Money-Flow & บทเรียนที่เคยพัง (Graveyard)',
    'หมวด 7: กระบวนการคิดต่อบังคับแบบ TradingAgents (Confluence -> Bull/Bear Debate -> Conviction -> Action Card)',
  ];

  // Auto-diagnose current textbook playbook match from live numbers
  const vixNum = Number(vix || 0);
  const fgNum = Number(fg?.value ?? 50);
  const liqRegime = deriv?.macro_liquidity?.fed_net_liquidity?.regime || 'UNKNOWN';
  const isBear = /BEAR|ขาลง/i.test(`${regime?.code || ''} ${regime?.label_th || ''}`);
  let activeTextbookDiagnosis = 'สภาวะผสม (Mixed Regime) — คัดเฉพาะสินทรัพย์ที่โครงสร้างราคาและ Orderflow สอดคล้องกัน 2 ใน 3 แกน';
  if (isBear && fgNum <= 15 && vixNum >= 18) {
    activeTextbookDiagnosis =
      'เข้าเกณฑ์ตำรา [ขาลง + กลัวสุดขีด + VIX สูง]: ห้ามใช้ Leverage/ห้ามรับมีดกลางอากาศ -> คงเกราะ Core ด้วย Vol-Targeting (เงินสด/พันธบัตร + ทองคำสูง) และเริ่มแบ่งไม้ Smart Fear-DCA เฉพาะเมื่อเห็นสัญญาณดูดซับแรงขาย (CVD/OBI/Liquidity Sweep) ที่แนวรับโครงสร้าง';
  } else if (isBear) {
    activeTextbookDiagnosis =
      'เข้าเกณฑ์ตำรา [ขาลงมีเทรนด์]: ห้ามสวนเทรนด์เต็มพอร์ต -> เน้นรักษาเงินต้น ถือเงินสด/ทองคำ หรือเล่นฝั่งป้องกันความเสี่ยง (Hedge/Short ตามเทรนด์ใหญ่) จนกว่าโครงสร้างจะทำ Higher Low และยืนเหนือ SMA20/50';
  } else if (!isBear && vixNum > 0 && vixNum < 18 && liqRegime === 'EXPANDING') {
    activeTextbookDiagnosis =
      'เข้าเกณฑ์ตำรา [ขาขึ้น + สภาพคล่องขยายตัว + VIX ต่ำ]: เปิดโหมด Core-Satellite เต็มกำลัง โฟกัสสินทรัพย์/กลุ่ม Sector ผู้นำที่ยืนเหนือ SMA20/50 และดักย่อซื้อตามแนวรับโครงสร้าง';
  }

  const mdLines: string[] = [
    `# ALINA Market Lab — Institutional Discretionary Dossier (v2 Ground Truth)`,
    `- **อัปเดตล่าสุด (UTC)**: ${generatedUtc}`,
    `- **สกุลเงินอ้างอิงผู้ใช้**: ${input.currency} (1 USD ≈ ${input.usdThb.toFixed(2)} THB)`,
    `- **สถานะความครบถ้วนของชุดข้อมูล**: โครงสร้างราคา ${structures.length} สินทรัพย์ · Macro Liquidity ${hasMacroLiquidity ? 'ครบ' : 'พื้นฐาน'} · Orderflow/Liquidation ${hasOrderflowLiq ? 'ครบ' : 'พื้นฐาน'} · Options IV ${hasOptionsIv ? 'สดจาก Deribit' : 'พื้นฐาน'} · Sector/Squeeze ${hasSectorsSqueeze ? 'ครบ' : 'พื้นฐาน'}`,
    ...(input.focusPageLabel ? [`- **หน้าต้นทางที่สั่งซิงก์**: ${input.focusPageLabel}`] : []),
    '',
    `## หมวด 1. ตำราตัดสินใจ & กฎเกณฑ์สถาบัน (Textbook Regime & Setup Matrix)`,
    `- **บทสรุปจากแล็บ ALINA (พิสูจน์แล้วจาก 80 อินดิเคเตอร์, 14 ทฤษฎี, 9 พอร์ตโลก และ 22 รอบ Walk-Forward)**:`,
    `  - EA/อินดิเคเตอร์เดี่ยวที่ออกไม้ถี่แพ้ในระยะยาว (CPCV PBO สูง, 0/80 ตัวรายวันผ่าน DSR 95%, Martingale แตก -100%) -> **เลิกเชื่อสัญญาณอินดิเคเตอร์เดี่ยว** และใช้แนวทาง **Discretionary Human + AI** ที่อิงโครงสร้างพอร์ต + สภาพคล่อง + โครงสร้างราคา + Orderflow`,
    `  - **โครงสร้างเงินหลักที่ชนะขาด (2023–2026)**: **Core-Satellite (80/20)** (3 ปี +52.78%, CAGR 15.2%, MaxDD -13.8%) ผสาน **Dynamic Volatility Targeting** (Sharpe สูงสุด 0.95, MaxDD ต่ำสุด -8.2% โดยลดหุ้นเข้าเงินสด/ทองเมื่อ VIX พุ่งหรือเสียเทรนด์)`,
    `- **ตารางตำราตัดสินใจ (IF-THEN Playbook ตามสภาวะตลาด)**:`,
    `  - **กรณี A (ขาลง + สภาพคล่องหด/Draining + VIX ≥ 18)**: ลดน้ำหนักสินทรัพย์เสี่ยงเข้าเงินสด/พันธบัตร (35–50%) + ทองคำ (15–25%), งด Leverage, ใช้ Dual Momentum / CTA ฝั่งป้องกันความเสี่ยง ห้ามรับมีดกลางอากาศ`,
    `  - **กรณี B (ขาลงแต่ Fear & Greed ≤ 15 — โซนกลัวสุดขีด)**: ห้ามออลอินไม้เดียว ให้เปลี่ยนเป็น **Smart Fear-DCA แบ่ง 3–5 ไม้** เฉพาะสินทรัพย์คุณภาพ/แนวรับโครงสร้างสำคัญ และต้องเห็น **Orderflow ยืนยัน** (เช่น เกิด Liquidity Sweep กวาด Long Liq แล้ว Taker CVD ซื้อกลับ หรือแท่งเทียนดึงกลับยืนเหนือ Swing Low)`,
    `  - **กรณี C (ตลาดไซด์เวย์ + Volatility Squeeze บีบตัวต่ำกว่าเปอร์เซ็นไทล์ 20%)**: ห้ามไล่ราคาตรงกลางกรอบ รอเบรกกรอบพร้อมปริมาณเงิน (Money Flow / CVD) หรือใช้แผน Range / Options Wheel / Collar เก็บกระแสเงินสด`,
    `  - **กรณี D (ขาขึ้น + สภาพคล่องขยายตัว + VIX < 18)**: ถือ Core 80% เต็มน้ำหนักในกลุ่ม Sector ผู้นำ และใช้ Satellite 20% เล่นตามเทรนด์ (Pullback เหนือ SMA20/50 หรือ Breakout ทะลุ Swing High 20D)`,
    `  - **กฎเกราะกันเจ๊ง 5 ข้อ (ห้ามแหก)**: (1) **Confluence ≥ 2 ใน 3 แกน** (Macro / Structure / Orderflow) ถ้าขัดกันให้ลดไซซ์ครึ่งหนึ่งหรือถือเงินสด (2) **Conviction < 7/10 = HOLD/FLAT** นั่งทับมือรอ (3) **วาง Hard Invalidation/SL หลบโซน Liquidation Cluster** และเผื่ออย่างน้อย 1.2–1.5× ATR (4) **R:R ขั้นต่ำ 1:2 และเสี่ยงสุทธิ ≤ 1% ของพอร์ต (Half-Kelly)** (5) **Blackout Rule** งดเปิดไม้ใหม่ช่วง 2–4 ชม. ก่อนประกาศ CPI / NFP / FOMC / Jobless Claims`,
    `- **การจับคู่ตำรา ณ วินาทีนี้ (Auto-Diagnosis)**: ${activeTextbookDiagnosis}`,
    '',
    `## หมวด 2. ภาพใหญ่, สภาพคล่องโลก & ตลาดพยากรณ์ (Macro & Intermarket)`,
    `- **ราคาสดสินทรัพย์หลัก**:`,
    `  - **Bitcoin (BTC)**: ${fmtUsd(btcPx)} (${fmtPct(quotes.BTC?.chg_pct)} 24h) | **Ethereum (ETH)**: ${fmtUsd(ethPx)} (${fmtPct(quotes.ETH?.chg_pct)} 24h)`,
    `  - **Gold Spot**: ${fmtUsd(goldUsd)} (${fmtPct(quotes.GOLD?.chg_pct)})${goldThb965 ? ` · ทองแท่งไทย 96.5% ประมาณ ฿${goldThb965.toLocaleString('en-US')}` : ''}`,
    `  - **S&P 500 (SPY)**: ${fmtUsd(spyPx)} (${fmtPct(quotes.SPY?.chg_pct)}) | **Nasdaq (QQQ)**: ${fmtUsd(qqqPx)} (${fmtPct(quotes.QQQ?.chg_pct)}) | **SET ไทย**: ${fmtNum(setPx)} (${fmtPct(quotes.SET?.chg_pct)})`,
    `- **สภาวะตลาด & สถิติ Overfitting**:`,
    `  - **Regime**: ${regime?.label_th || 'ไม่ระบุ'} (Code: ${regime?.code || 'N/A'} · ADX=${regime?.adx ?? 'N/A'} · Hurst=${regime?.hurst ?? 'N/A'} · Realized Vol=${regime?.realized_vol_ann_pct ?? 'N/A'}%)`,
    `  - **VIX**: ${fmtNum(vix)} · **Fear & Greed**: ${fg?.value ?? 'N/A'}/100 (${fg?.classification || 'N/A'}) · **CPCV PBO**: ${pbo?.pbo_pct ?? 'N/A'}% (${pbo?.overfit_risk || 'N/A'}) · **DSR Prob**: ${typeof dsr?.dsr_prob === 'number' ? (dsr.dsr_prob * 100).toFixed(1) + '%' : 'N/A'}`,
  ];

  if (deriv?.macro_liquidity) {
    const ml = deriv.macro_liquidity;
    mdLines.push(
      `- **สภาพคล่องธนาคารกลาง & สินเชื่อ (Macro Liquidity)**:`,
      `  - **Fed Net Liquidity**: $${fmtNum(ml.fed_net_liquidity?.net_liq_usd_bn, 1)}B (เปลี่ยนแปลง 4 สัปดาห์ ${fmtNum(ml.fed_net_liquidity?.delta_4w_usd_bn, 1)}B · สถานะ **${ml.fed_net_liquidity?.regime || 'N/A'}**)`,
      `  - **Yield Curve**: 10Y-2Y = ${fmtPct(ml.yield_curve_10y2y)} · 10Y-3M = ${fmtPct(ml.yield_curve_10y3m)} · **Real Yield 10Y**: ${fmtPct(ml.real_yield_10y_pct)} · **US M2 YoY**: ${fmtPct(ml.us_m2_yoy_pct)}`,
      `  - **HY Credit OAS (ความตึงเครียดหุ้นกู้เสี่ยงสูง)**: ${fmtNum(ml.hy_credit_oas_pct)}% · **Stress Flag**: ${ml.stress_flag || 'NORMAL'}`
    );
    if (ml.copper_gold) {
      mdLines.push(
        `  - **Copper/Gold Ratio (ชี้วัดเศรษฐกิจจริง vs สินทรัพย์หลบภัย)**: ${fmtNum(ml.copper_gold.ratio_x1000, 3)} (เทียบ MA60 ${fmtPct(ml.copper_gold.vs_ma60_pct)} · 20D ${fmtPct(ml.copper_gold.chg_20d_pct)} · โหมด **${ml.copper_gold.regime || 'N/A'}**)`
      );
    }
  }

  if (alphaVault && (alphaVault.dixPct != null || alphaVault.gexUsdM != null || alphaVault.ofrFsi != null)) {
    mdLines.push(
      `- **Alpha Vault (Dark Pool & Systemic Risk)**: Dark Pool DIX=${alphaVault.dixPct != null ? alphaVault.dixPct.toFixed(1) + '%' : 'N/A'} · Dealer GEX=${alphaVault.gexUsdM != null ? fmtUsd(alphaVault.gexUsdM, 0) + 'M' : 'N/A'} · OFR FSI=${alphaVault.ofrFsi != null ? alphaVault.ofrFsi.toFixed(2) : 'N/A'} · GPR=${alphaVault.gprIndex != null ? alphaVault.gprIndex.toFixed(1) : 'N/A'}`
    );
  }

  if (deriv?.polymarket_odds && deriv.polymarket_odds.length > 0) {
    mdLines.push(`- **ความน่าจะเป็นจากตลาดพยากรณ์ (Polymarket Live Odds)**:`);
    for (const pm of deriv.polymarket_odds.slice(0, 4)) {
      mdLines.push(
        `  - ${pm.question} -> **YES ${pm.yes_pct}%**${pm.vol_24h_usd_k ? ` (วอลุ่ม 24h $${pm.vol_24h_usd_k}K)` : ''}`
      );
    }
  }

  const zki = input.dossier?.zeroKeyIntel;
  if (zki?.fred && (zki.fred.dfii10 || zki.fred.dgs10 || zki.fred.dtwexbgs)) {
    mdLines.push(
      `- **ตัวกรองมหภาค FRED สด (Zero-Key Official Federal Reserve CSV)**: ${zki.fred.summaryTh}`
    );
  }
  if (zki?.fxReference) {
    const fx = zki.fxReference;
    mdLines.push(
      `- **อัตราแลกเปลี่ยนอ้างอิง ECB / Frankfurter (${fx.date || 'ล่าสุด'})**: EURUSD ${fx.EURUSD ?? 'N/A'} · GBPUSD ${fx.GBPUSD ?? 'N/A'} · USDJPY ${fx.USDJPY ?? 'N/A'} · USDTHB ${fx.USDTHB ?? 'N/A'}`
    );
  }
  if (zki?.calendar && (zki.calendar.blackoutActive || zki.calendar.upcomingHighImpact.length > 0)) {
    mdLines.push(
      `- **ปฏิทินข่าวแดง MT5 (High-Impact Economic Calendar)**: ${
        zki.calendar.blackoutActive
          ? `⚠️ **BLACKOUT ACTIVE** — ${zki.calendar.blackoutReasonTh} (ห้ามเปิดไม้ใหม่)`
          : 'ยังไม่ติดช่วง Blackout 45 นาที'
      }`
    );
    for (const ev of zki.calendar.upcomingHighImpact.slice(0, 4)) {
      const hrs = (ev.minutesUntil / 60).toFixed(1);
      mdLines.push(
        `  - [${ev.country} · High] ${ev.title} (อีก ${hrs} ชม.${ev.forecast ? ` · คาด ${ev.forecast}` : ''}${ev.previous ? ` · เดิม ${ev.previous}` : ''})`
      );
    }
  }

  const upcoming = newsReport?.upcoming48h || [];
  if (upcoming.length > 0) {
    mdLines.push(`- **ปฏิทินเศรษฐกิจสำคัญ & กฎ Blackout**:`);
    for (const ev of upcoming.slice(0, 5)) {
      mdLines.push(
        `  - [${ev.impact}] ${ev.title} (${ev.timeUtc || 'รอประกาศ'}) — ${ev.preEventGuidanceTh}`
      );
    }
  }

  // ==================== SECTION 3: MARKET STRUCTURE, KEY LEVELS, SECTORS & SQUEEZE ====================
  mdLines.push('', `## หมวด 3. โครงสร้างราคา, แนวรับ–แนวต้านโครงสร้าง, Sector Rotation & Squeeze Radar`);
  if (structures.length > 0) {
    mdLines.push(`- **แผนที่โครงสร้างราคารายสินทรัพย์ (คำนวณจากแท่งเทียน OHLCV จริง)**:`);
    for (const st of structures) {
      const unitPrefix = st.symbol === 'SET' ? '' : '$';
      const pFmt = (v: number | null) => (v == null ? 'N/A' : `${unitPrefix}${fmtNum(v)}`);
      mdLines.push(
        `  - **${st.symbol}** (${st.timeframe}, ${st.barsCount} แท่ง) | ล่าสุด **${pFmt(st.lastPrice)}** | โครงสร้าง: **${st.structureBiasTh}** | แนวรับ 20D/60D: ${pFmt(st.swingLow20)} / ${pFmt(st.swingLow60)} | แนวต้าน 20D/60D: ${pFmt(st.swingHigh20)} / ${pFmt(st.swingHigh60)} | ระยะห่าง SMA20/50${st.sma200 ? '/200' : ''}: ${fmtPct(st.distSma20Pct)} / ${fmtPct(st.distSma50Pct)}${st.sma200 ? ` / ${fmtPct(st.distSma200Pct)}` : ''} | ATR(14): ${pFmt(st.atr14)} (${st.atrPct ?? 'N/A'}%) | RSI(14): ${st.rsi14 ?? 'N/A'} | จุดตัดขาดทุนโครงสร้างอ้างอิง (SL Long/Short): ${pFmt(st.safeStopLong)} / ${pFmt(st.safeStopShort)}`
      );
    }
  } else {
    mdLines.push(`- ยังไม่มีข้อมูลแท่งเทียนโครงสร้างรายสินทรัพย์ในรอบนี้`);
  }

  if (screener?.sector_rotation?.sector_ranking && screener.sector_rotation.sector_ranking.length > 0) {
    mdLines.push(
      `- **กระแสหมุนเวียนกลุ่มสินทรัพย์ (Sector Rotation 20 วัน)**: ${screener.sector_rotation.sector_ranking
        .slice(0, 7)
        .map((s) => `${s.sector} (${fmtPct(s.avg_ret_20d_pct)})`)
        .join(' > ')}`
    );
  }

  if (screener?.squeeze_radar && screener.squeeze_radar.length > 0) {
    const squeezed = screener.squeeze_radar.filter((x) => x.squeeze || x.vol_percentile_1y <= 25).slice(0, 6);
    if (squeezed.length > 0) {
      mdLines.push(
        `- **เรดาร์บีบตัวรอระเบิด (Volatility Squeeze Radar — ระวังเบรกแรง)**: ${squeezed
          .map(
            (s) =>
              `${s.symbol} [Vol 1Y Pct ${s.vol_percentile_1y}%${s.squeeze ? ' · SQUEEZE ACTIVE' : ''}]`
          )
          .join(' | ')}`
      );
    }
  }

  // ==================== SECTION 4: ORDERFLOW, DERIVATIVES & LIQUIDATION MAP ====================
  mdLines.push('', `## หมวด 4. Orderflow, อนุพันธ์ & แผนที่จุดล่าสภาพคล่อง (Microstructure & Stop-Hunt Map)`);
  if (deriv?.orderbook_imbalance) {
    const obiEntries = Object.entries(deriv.orderbook_imbalance);
    if (obiEntries.length > 0) {
      mdLines.push(`- **ความสมดุลสมุดคำสั่งสด (Orderbook Imbalance — Bid vs Ask Wall)**:`);
      for (const [sym, o] of obiEntries) {
        mdLines.push(
          `  - **${sym}**: OBI ${fmtPct(o.obi_pct)} (**${o.bias}**) · Bid $${o.bid_usd_k}K vs Ask $${o.ask_usd_k}K · Spread ${o.spread_bps} bps`
        );
      }
    }
  }

  if (zki?.paxgGold) {
    const pg = zki.paxgGold;
    mdLines.push(
      `- **ทองคำระหว่างวัน 1H & Orderflow สด (Binance PAXGUSDT + Kraken XAUT Cross-Check)**:`,
      `  - **PAXG 1H**: ล่าสุด $${pg.paxgPrice.toFixed(2)} | โครงสร้าง **${pg.intradayTrendTh}** | กรอบ 24H: $${pg.low24h.toFixed(2)}–$${pg.high24h.toFixed(2)} | กรอบ 72H: $${pg.low72h.toFixed(2)}–$${pg.high72h.toFixed(2)} | ATR(1H): $${pg.atr1hUsd.toFixed(2)}`,
      `  - **Gold Taker Orderflow (200 aggTrades)**: ${pg.flowLabelTh} (Buy $${pg.buyVolUsd.toLocaleString('en-US')} vs Sell $${pg.sellVolUsd.toLocaleString('en-US')} · Net ${pg.netDeltaUsd >= 0 ? '+' : ''}$${pg.netDeltaUsd.toLocaleString('en-US')})`,
      `  - **Basis เทียบ Yahoo GC=F & Kraken XAUT**: Basis = ${pg.basisUsd != null ? `${pg.basisUsd >= 0 ? '+' : ''}$${pg.basisUsd.toFixed(2)} (${pg.basisPct}%)` : 'N/A'}${pg.xautKrakenPrice ? ` · Kraken XAUT = $${pg.xautKrakenPrice.toFixed(2)} (ส่วนต่าง ${pg.xautDiffPct}%)` : ''}${pg.basisWarningTh ? ` — ⚠️ ${pg.basisWarningTh}` : ''}`
    );
  }

  if (deriv?.taker_cvd) {
    const cvdEntries = Object.entries(deriv.taker_cvd);
    if (cvdEntries.length > 0) {
      mdLines.push(`- **แรงเคาะซื้อขายจริง (Taker CVD Aggression)**:`);
      for (const [sym, c] of cvdEntries) {
        mdLines.push(
          `  - **${sym}**: Taker Buy ${c.taker_buy_pct}% (Buy $${c.taker_buy_usd_m}M vs Sell $${c.taker_sell_usd_m}M · Net CVD ${c.net_cvd_usd_m >= 0 ? '+' : ''}$${c.net_cvd_usd_m}M · **${c.pressure}**)`
        );
      }
    }
  }

  if (deriv?.liquidation_clusters) {
    const liqEntries = Object.entries(deriv.liquidation_clusters);
    if (liqEntries.length > 0) {
      mdLines.push(`- **แผนที่จุดล้างพอร์ต (Liquidation Clusters — จุดที่เจ้ามือกวาด Stop-Loss บ่อย)**:`);
      for (const [sym, lq] of liqEntries) {
        const longs = (lq.long_liq_zones || [])
          .map((z) => `${z.leverage} @ ${fmtUsd(z.price)} (${fmtPct(z.dist_pct, 1)} · $${z.est_usd_m}M)`)
          .join(' | ');
        const shorts = (lq.short_liq_zones || [])
          .map((z) => `${z.leverage} @ ${fmtUsd(z.price)} (${fmtPct(z.dist_pct, 1)} · $${z.est_usd_m}M)`)
          .join(' | ');
        mdLines.push(
          `  - **${sym}** (Spot อ้างอิง ${fmtUsd(lq.spot)}):`,
          `    - โซนกวาดฝั่งซื้อ (Long Liq — ห้ามวาง SL ชนตรงนี้): ${longs || 'N/A'}`,
          `    - โซนกวาดฝั่งขาย (Short Liq — เป้าแม่เหล็กเมื่อบีบ Short): ${shorts || 'N/A'}`
        );
      }
    }
  }

  if (inst?.options_iv_surface?.currencies) {
    mdLines.push(`- **ตลาดออปชัน Deribit (Options ATM IV & 25D Skew — ชี้ความกลัวของรายใหญ่)**:`);
    for (const [sym, opt] of Object.entries(inst.options_iv_surface.currencies)) {
      mdLines.push(
        `  - **${sym}**: ATM IV ${opt.atm_iv_pct ?? 'N/A'}% vs Realized Vol ${opt.realized_vol_pct ?? 'N/A'}% · Put/Call 25D Skew = ${opt.skew_25d_rr ?? 'N/A'} (**${opt.skew_signal || 'N/A'}**) · OI ${opt.total_oi_contracts?.toLocaleString('en-US') ?? 'N/A'} สัญญา`
      );
    }
  }

  if (macro?.btc_funding_annualised_pct != null) {
    mdLines.push(
      `- **Funding Rate & Dealer GEX**: BTC Funding รายปี ${fmtPct(macro.btc_funding_annualised_pct)} · Dealer GEX Regime: ${macro.gex_regime || 'N/A'}`
    );
  }

  if (deriv?.stablecoins) {
    const sc = deriv.stablecoins;
    mdLines.push(
      `- **กระแสเงิน Stablecoin (สภาพคล่องคริปโตจริง)**: รวม $${sc.total_mcap_usd_b ?? 'N/A'}B (7D ${fmtPct(sc.chg_7d_pct)} · 30D ${fmtPct(sc.chg_30d_pct)} · สัญญาณ **${sc.flow_signal || 'N/A'}** · USDT Dom ${sc.usdt_dominance_pct ?? 'N/A'}%)`
    );
  }

  // ==================== SECTION 5: NEWS, RUMOR REPLAY, DIP-OR-WAIT & FUNDAMENTAL STOCKS ====================
  mdLines.push('', `## หมวด 5. ข่าวสด, บัญชีตรวจข่าวลือ (Rumor Replay), ช้อนหรือรอ & คัดหุ้นพื้นฐาน`);
  if (newsReport) {
    mdLines.push(
      `- **สรุปสถานะข่าว**: ข่าวสด/กำลังมีผล ${newsReport.breakingAndActiveItems?.length ?? 0} เรื่อง · ข่าวค้างคา ${newsReport.lingeringItems?.length ?? 0} เรื่อง · ข่าวลือ/ถูกปฏิเสธ ${newsReport.rumorAndDebunkCount ?? 0} เรื่อง (แรงกดดันข่าวค้าง ${newsReport.overhangPressureScore}/100)`,
      `- **สรุปความต่างรายวัน**: ${newsReport.dailyDiffSummaryTh || '-'}`
    );
    const topNews = [...(newsReport.breakingAndActiveItems || []), ...(newsReport.lingeringItems || [])].slice(0, 6);
    if (topNews.length > 0) {
      mdLines.push(`- **พาดหัวสำคัญที่ยังมีฤทธิ์ต่อราคา**:`);
      for (const item of topNews) {
        mdLines.push(
          `  - [${item.stageLabelTh || item.stage} · ${item.source}] ${item.title}${item.causeEffectTh ? ` — ผลกระทบ: ${item.causeEffectTh}` : ''}`
        );
      }
    }
  }

  const rumors = input.rumorReplay?.entries || [];
  if (rumors.length > 0) {
    mdLines.push(
      `- **บัญชีตรวจข่าวลือ (Rumor Replay)**: ติดตาม ${rumors.length} เรื่อง · อัตราทุบหลอก/ตลาดนิ่ง **${input.rumorReplay?.stats?.fakeOutOrMutedPct ?? 0}%** · ราคาขยับเฉลี่ย ${fmtPct(input.rumorReplay?.stats?.avgMoveNowPct)}`
    );
    for (const r of rumors.slice(0, 5)) {
      mdLines.push(
        `  - [${r.verdictLabelTh || r.verdict} · ${r.primaryAsset}] ${r.headline} -> ขยับตอนนี้ ${fmtPct(r.moveNowPct)} (${r.outcomeLabelTh})`
      );
    }
  }

  if (catalysts?.dip_or_wait) {
    const dipItems = Object.values(catalysts.dip_or_wait).slice(0, 6);
    if (dipItems.length > 0) {
      mdLines.push(`- **เกณฑ์ช้อนหรือรอรายสินทรัพย์ (Dip-or-Wait Score)**:`);
      for (const d of dipItems) {
        mdLines.push(
          `  - **${d.symbol}** (คะแนนช้อน ${d.dip_score ?? 'N/A'}/100 · ${d.action || 'WAIT'}): ${d.label_th || ''} — ${d.why_moved_th || ''}`
        );
      }
    }
  }

  if (attribution?.by_asset) {
    const keySyms = ['BTC', 'ETH', 'GOLD', 'SPY', 'SET'];
    const attrLines: string[] = [];
    for (const s of keySyms) {
      const a = attribution.by_asset[s];
      if (a && a.why_th) {
        attrLines.push(`  - **${s}** (${a.quadrant_th || a.quadrant || 'N/A'}): ${a.why_th}${a.bot_impact_th ? ` · ${a.bot_impact_th}` : ''}`);
      }
    }
    if (attrLines.length > 0) {
      mdLines.push(`- **สาเหตุการเคลื่อนไหวรายสินทรัพย์ (Market Attribution)**:`, ...attrLines);
    }
  }

  if (zki?.headlines && zki.headlines.length > 0) {
    mdLines.push(`- **พาดหัวสดคู่ MT5 (Yahoo RSS + GDELT DOC 2.0 ไร้คีย์)**:`);
    for (const h of zki.headlines.slice(0, 5)) {
      mdLines.push(`  - [${h.source}] ${h.title}`);
    }
  }

  if (zki?.secFilings && zki.secFilings.length > 0) {
    mdLines.push(
      `- **เอกสารทางการ SEC EDGAR ล่าสุด (หุ้นนำตลาด US500/NAS100)**: ${zki.secFilings
        .slice(0, 5)
        .map((f) => `${f.symbol} ${f.form} (${f.filingDate})`)
        .join(' | ')}`
    );
  }

  const stocks = input.investHub?.stock_fundamentals || [];
  if (stocks.length > 0) {
    const sortedStocks = [...stocks]
      .sort((a, b) => (Number(a.pos_52w_pct ?? 50) - Number(b.pos_52w_pct ?? 50)))
      .slice(0, 8);
    mdLines.push(`- **คัดหุ้นพื้นฐานหลัก (${stocks.length} ตัวในระบบ — ตัวอย่าง 8 ตัวที่อยู่ใกล้โซนส่วนลด 52W)**:`);
    for (const s of sortedStocks) {
      mdLines.push(
        `  - **${s.symbol}** (${s.name}): ราคา ${fmtUsd(s.live_price)} | ตำแหน่ง 52W ${s.pos_52w_pct ?? 'N/A'}% | ห่าง SMA200 ${fmtPct(s.dist_sma200_pct)} | P/E ${s.pe_ratio ?? 'N/A'} · PEG ${s.peg_ratio ?? 'N/A'} | โซนประเมิน: ${s.valuation_zone_th || 'N/A'}`
      );
    }
  }

  // ==================== SECTION 6: OMEGA MULTI-AGENT, PAPER RISK GATE & GRAVEYARD ====================
  mdLines.push('', `## หมวด 6. มุมมองทีมระบบ (Omega), พอร์ต Paper/Risk Gate & บทเรียนที่เคยพัง (Graveyard)`);
  if (cycle) {
    mdLines.push(
      `- **ท่าทีแนะนำของ Omega ML**: ${cycle.recommendedStanceTh} (${cycle.recommendedStance})`,
      `- **บทสรุปเหตุผลหลักของระบบ**: ${cycle.executiveVerdictTh}`,
      `- **เงื่อนไขยกเลิกมุมมอง (Invalidation Rule)**: ${cycle.invalidationRuleTh}`,
      `- **Smart Money Score**: ${cycle.smartMoneyScore}/100 · **Meta-Label Confidence**: ${cycle.metaLabelConfidencePct}% · **Concept Drift**: ${cycle.conceptDriftStatus}`
    );
    for (const ag of (cycle.agents || []).slice(0, 4)) {
      mdLines.push(`  - **${ag.nameTh || ag.agent}** [${ag.stance} · มั่นใจ ${ag.confidencePct}%]: ${ag.rationaleTh}`);
    }
    if (cycle.allocations && cycle.allocations.length > 0) {
      mdLines.push(
        `- **สัดส่วนพอร์ตอ้างอิงจาก Omega**: ${cycle.allocations
          .slice(0, 6)
          .map((a) => `${a.bucketTh} ${a.targetPct}% (${a.instruments})`)
          .join(' | ')}`
      );
    }
  }

  if (paper) {
    mdLines.push(
      `- **พอร์ตจำลอง (Paper OMS)**: Equity ${fmtUsd(paper.equityUsd)} · เงินสด ${fmtUsd(paper.cashUsd)} · Unrealized ${fmtUsd(paper.unrealizedPnlUsd)} · Daily PnL ${fmtUsd(paper.dailyRealizedPnlUsd)} · ไม้เปิดค้าง ${paper.positions?.length ?? 0} รายการ`,
      `- **เพดาน Risk Gate**: สูงสุดต่อไม้ ${fmtUsd(paper.limits.maxOrderUsd, 0)} · ขาดทุนรายวันไม่เกิน ${paper.limits.maxDailyLossPct}% · น้ำหนักต่อสินทรัพย์ไม่เกิน ${paper.limits.maxAssetWeightPct}% · **Kill-Switch**: ${paper.limits.killSwitchActive ? 'เปิดอยู่ (ห้ามเปิดไม้ใหม่)' : 'ปิด (ปกติ)'}`
    );
    for (const pos of (paper.positions || []).slice(0, 6)) {
      const sideLabel = pos.qty >= 0 ? 'LONG' : 'SHORT';
      mdLines.push(
        `  - สถานะค้าง: ${sideLabel} ${pos.symbol} จำนวน ${Math.abs(pos.qty)} @ ${fmtUsd(pos.avgPrice)} (ล่าสุด ${fmtUsd(pos.markPrice)} · ${fmtPct(pos.unrealizedPct)})`
      );
    }
  }

  const activeAlerts = (input.autoGuard?.alerts || []).filter((a) => !a.acknowledged).slice(0, 4);
  if (activeAlerts.length > 0) {
    mdLines.push(`- **แจ้งเตือนเฝ้าระวังอัตโนมัติที่ยังแอคทีฟ (${activeAlerts.length} รายการ)**:`);
    for (const al of activeAlerts) {
      mdLines.push(`  - [${al.severity}] ${al.titleTh}: ${al.detailTh}`);
    }
  }

  if (input.memory) {
    mdLines.push(
      `- **บทเรียนจากห้องทดลอง (Graveyard — ผ่าน ${input.memory.totalCycles} รอบ, ตกเกณฑ์ ${input.memory.failedTweaksCount} สูตร)**:`
    );
    for (const fl of (input.memory.failedTweaksLog || []).slice(0, 3)) {
      mdLines.push(
        `  - [${fl.outcome} · ${fl.symbol}] ${fl.labelTh} (IS ${fmtPct(fl.isReturnPct)} vs OOS ${fmtPct(fl.oosReturnPct)}): ${fl.reasonTh}`
      );
    }
  }

  const mt5 = input.dossier?.mt5Desk;
  const mt5Sum = mt5?.summary;
  if (mt5 && mt5Sum) {
    mdLines.push(
      '',
      `### บันทึกผลการทดสอบจริง MT5 Practice Desk & บทเรียนให้ AI ปรับปรุงแผน (Self-Learning Reflection)`,
      mt5Sum.reflectionForGeminiTh
    );
    const actionableSignals = (mt5.topPlaybookSignals || []).filter((s) => s.action !== 'WAIT').slice(0, 4);
    if (actionableSignals.length > 0) {
      mdLines.push(`- **จังหวะโครงสร้างราคา (ไร้ Indicator) ที่หลังบ้านสแกนพบล่าสุด**:`);
      for (const sig of actionableSignals) {
        mdLines.push(
          `  - **${sig.action} ${sig.symbol}** (${sig.setupTypeTh}) · Entry ${sig.entryPrice} · SL ${sig.stopLoss} · TP ${sig.takeProfit} (R:R 1:${sig.rrRatio.toFixed(2)}) — ${sig.thesisTh}`
        );
      }
    }
    const expRows = mt5.experimentsLeaderboard || [];
    if (expRows.length > 0) {
      mdLines.push(`- **ตารางเปรียบเทียบการทดลอง 6 แกนหลักของการเทรด (All-10-Assets Forward Test)**:`);
      for (const row of expRows) {
        mdLines.push(
          `  - **${row.shortNameTh}** (${row.pillarTh}): เปิด ${row.openCount} · ปิด ${row.closedCount} · ชนะ ${row.winRatePct}% · เฉลี่ย ${row.avgRMultiple >= 0 ? '+' : ''}${row.avgRMultiple}R · Net $${row.netPnlUsd.toFixed(2)} — ${row.verdictTh}`
        );
      }
    }
    if (mt5.latestAiReport) {
      mdLines.push(
        `- **รายงานวิจัยล่าสุดจาก Gemini Autonomous Analyst (${mt5.latestAiReport.modelUsed} · ${mt5.latestAiReport.generatedUtc})**: ${mt5.latestAiReport.headlineTh} — ${mt5.latestAiReport.executiveSummaryTh}`
      );
    }
  }

  if (input.integrity) {
    const passed = (input.integrity.checks || []).filter((c) => c.ok).length;
    mdLines.push(
      `- **คุณภาพฟีดข้อมูลสด**: ${input.integrity.overallStatus} (ผ่าน ${passed}/${input.integrity.checks.length} จุด · Live Quotes ${input.integrity.liveQuotesCount}/${input.integrity.quotesCount})`
    );
  }

  // ==================== SECTION 7: MANDATORY TRADINGAGENTS EXECUTION PROTOCOL ====================
  mdLines.push(
    '',
    `## หมวด 7. กระบวนการคิดต่อบังคับสำหรับแอป Gemini (Mandatory 4-Step Discretionary Protocol)`,
    `- **Step A — Confluence Scorecard (3 แกน)**: ประเมินแยกทีละแกน (1) Macro & Liquidity (2) Price Structure & Key Levels (3) Orderflow/Liquidation/IV แล้วสรุปว่าสอดคล้องกันกี่แกน (ต้อง ≥ 2 ใน 3 ถึงจะเปิดไม้เต็มไซซ์) พร้อมตรวจบทเรียนจาก **MT5 Practice Desk ในหมวด 6** เพื่อไม่ทำผิดซ้ำ`,
    `- **Step B — Forced Bull vs Bear Debate**: เขียนข้อโต้แย้งที่ดีที่สุดของฝั่งกระทิง (Bull Case) และฝั่งหมี/กับดัก (Bear Case) แบบไม่เข้าข้าง พร้อมชี้ว่าจุดไหนที่ระบบ Omega ในหมวด 6 อาจมองข้าม`,
    `- **Step C — Core-Satellite Allocation & Conviction Score (1–10)**: แนะนำสัดส่วนเงินสด/ทอง/หุ้น Core ตามหลัก Dynamic Vol-Targeting และระบุ Conviction Score สำหรับไม้ Satellite (หาก **< 7/10** ให้ฟันธง **"HOLD / ถือเงินสดรอ"** พร้อมระบุราคา/สัญญาณที่จะทำให้คะแนนขึ้นเป็น ≥ 7)`,
    `- **Step D — Actionable MT5 Trade Ticket (เมื่อ Conviction ≥ 7/10 หรือเป็นแผนดักรอ Conditional Limit)**: เขียนใบสั่งให้ก๊อปปี้ไปวางในหน้า MT5 Desk ได้ทันทีในรูปแบบบรรทัดเดียวชัดเจน: \`BUY/SELL <SYMBOL> Entry <ราคา> SL <ราคา> TP <ราคา> Reason: <เหตุผลโครงสร้างราคาสั้นๆ>\` (รองรับ XAUUSD, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY, NAS100, US500, US30, XAGUSD — ต้องมี R:R ≥ 1:2 และเสี่ยงสุทธิ ≤ 1% ของพอร์ต)`
  );

  const markdown = mdLines.join('\n');

  // Semantic HTML for native Google Docs rendering
  const htmlParts: string[] = [
    `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><title>${escapeHtml(ALINA_DRIVE_BRIEF_NAME)}</title></head><body style="font-family:Arial,sans-serif;line-height:1.55;color:#111827;">`,
  ];
  let inList = false;
  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };
  for (const line of mdLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const formatInline = (text: string) =>
      escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    if (trimmed.startsWith('# ')) {
      closeList();
      htmlParts.push(
        `<h1 style="color:#1e1b4b;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">${formatInline(trimmed.slice(2))}</h1>`
      );
    } else if (trimmed.startsWith('## ')) {
      closeList();
      htmlParts.push(`<h2 style="color:#312e81;margin-top:18px;">${formatInline(trimmed.slice(3))}</h2>`);
    } else if (trimmed.startsWith('- ')) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${formatInline(trimmed.slice(2))}</li>`);
    } else {
      closeList();
      htmlParts.push(`<p>${formatInline(trimmed)}</p>`);
    }
  }
  closeList();
  htmlParts.push('</body></html>');

  return {
    fileName: ALINA_DRIVE_BRIEF_NAME,
    generatedUtc,
    markdown,
    html: htmlParts.join('\n'),
    sectionsSummary,
    completeness: {
      structuresCount: structures.length,
      hasMacroLiquidity,
      hasOrderflowLiq,
      hasOptionsIv,
      hasSectorsSqueeze,
      hasStocks,
    },
    geminiAppPromptTh: buildGeminiAppStarterPrompt(),
    geminiGemInstructionTh: buildGeminiGemInstruction(),
  };
}
