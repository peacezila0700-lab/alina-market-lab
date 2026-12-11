import type {
  ExperimentCycleRecord,
  ExperimentMemoryState,
  HonestStrategyRow,
  OhlcvBar,
  RawStockFundamental,
} from './experimentEngine';
import type { ManagedPosition, RiskLimits, ScamAuditResult } from './quantCore';

export interface QuoteItem {
  price: number;
  prev?: number;
  chg_pct?: number;
  bar_time?: string;
}

export interface HomeBootstrapData {
  generated_utc?: string;
  bars_updated_utc?: string;
  quotes?: Record<string, QuoteItem>;
  regime?: {
    code?: string;
    label_th?: string;
    adx?: number;
    hurst?: number;
    realized_vol_ann_pct?: number;
    hmm_probabilities?: { trend?: number; sideways?: number; volatile?: number };
  };
  cpcv_pbo?: {
    pbo_pct?: number;
    mean_is_sharpe?: number;
    mean_oos_sharpe?: number;
    is_oos_degradation_pct?: number;
    overfit_risk?: string;
  };
  dsr?: {
    sr?: number;
    sr_benchmark?: number;
    dsr_prob?: number;
  };
  fear_greed?: {
    value?: number;
    classification?: string;
    thai_note?: string;
  };
  macro_state?: {
    vix?: number;
    vix_percentile_all_history?: number;
    gex_regime?: string;
    btc_funding_annualised_pct?: number;
    news_volume_today?: number;
  };
}

export interface BotLeaderboardRaw {
  indicator: string;
  group?: string;
  avg_equity?: number;
  cum_ret_pct?: number;
  today_ret_pct?: number;
  ret_3d_pct?: number;
  ret_7d_pct?: number;
  total_trades?: number;
  win_rate_pct?: number;
  profit_factor?: number;
  max_consec_losses?: number;
  worst_dd_pct?: number;
  total_fees?: number;
  funding_paid?: number;
  n_liquidated?: number;
  best_asset?: string;
  worst_asset?: string;
  worst_equity?: number;
}

export interface BotSquadRaw {
  id?: string;
  name_th?: string;
  desc_th?: string;
  vote?: string;
  best_mode?: string;
  stress_2x_100k?: number;
  stress_pass?: boolean;
  reliability?: string;
  ret_pct?: number;
  max_dd_pct?: number;
}

export interface LiveBotsSummaryData {
  updated_utc?: string;
  generated_utc?: string;
  start_capital?: number;
  modes?: {
    short_h1?: {
      overall_leaderboard?: BotLeaderboardRaw[];
      bot_squads?: {
        squad_capital?: number;
        squads?: BotSquadRaw[];
      };
    };
  };
}

export interface StockDetailRaw extends RawStockFundamental {
  high_52w?: number;
  low_52w?: number;
  sma_200?: number;
  target_price_high?: number;
  lynch_peg_verdict_th?: string;
  dca_1y_sim?: {
    monthly_thb: number;
    total_invested_thb: number;
    final_value_thb: number;
    profit_thb: number;
    dca_ret_pct: number;
    lump_sum_ret_pct: number;
    avg_cost_price: number;
  };
  sec_filings?: Array<{
    symbol: string;
    form: string;
    filing_date: string;
    meaning_th: string;
    sec_url: string;
  }>;
}

export interface BondItemRaw {
  id: string;
  name_th: string;
  yield_pct: number;
  change_bps_1d?: number;
  guarantor_th?: string;
  risk_level_th?: string;
  annual_interest_per_100k_thb?: number;
  monthly_interest_per_100k_thb?: number;
  desc_th?: string;
}

export interface News4TierItem {
  title: string;
  source: string;
  link?: string;
  published?: string;
  tier: number;
  tier_badge_th?: string;
  credibility_score?: number;
  tier_advice_th?: string;
  matched_assets?: string[];
  sentiment?: string;
  sentiment_th?: string;
}

export interface InvestmentHubData {
  updated_utc?: string;
  stock_fundamentals?: StockDetailRaw[];
  bonds_and_yields?: {
    summary_for_mom_th?: string;
    bonds?: BondItemRaw[];
  };
  forex_board?: {
    usdthb_live?: number;
    gold_spot_usd?: number;
  };
  news_4tier?: News4TierItem[];
}

export interface InstitutionalQuantData {
  generated_utc?: string;
  cpcv_pbo?: {
    pbo_pct?: number;
    n_splits?: number;
    mean_is_sharpe?: number;
    mean_oos_sharpe?: number;
    is_oos_degradation_pct?: number;
    overfit_risk?: string;
  };
  dsr?: {
    sr?: number;
    sr_benchmark?: number;
    dsr_prob?: number;
  };
  hrp_portfolio?: {
    weights?: Record<string, number>;
    portfolio_vol_ann_pct?: number;
    shrinkage_intensity?: number;
    method?: string;
  };
  options_iv_surface?: Record<
    string,
    {
      atm_iv_pct?: number;
      skew_25d_rr?: number;
      total_oi?: number;
      source?: string;
    }
  >;
  survivorship_stress?: {
    summary_th?: string;
    scenarios?: Array<{
      name_th?: string;
      name?: string;
      impact_pct?: number;
      max_dd_pct?: number;
      pass?: boolean;
    }>;
  };
}

export interface PaperAuditEntry {
  id: string;
  ts: string;
  eventType: string;
  venue: string;
  symbol: string;
  side?: 'BUY' | 'SELL';
  qty: number;
  priceSnapshot: number;
  riskPassed: boolean;
  summary: string;
}

export interface EnrichedPaperPosition extends ManagedPosition {
  markPrice: number;
  unrealizedUsd: number;
  unrealizedPct: number;
}

export interface PaperStatusResponse {
  zeroKeyMode: boolean;
  equityUsd: number;
  cashUsd: number;
  unrealizedPnlUsd: number;
  dailyRealizedPnlUsd: number;
  limits: RiskLimits;
  autoPilot: {
    enabled: boolean;
    intervalSec: number;
    strategy: 'balanced_momentum' | 'trend_breakout' | 'defensive_mean_revert';
    ticksCompleted: number;
    tradesExecuted: number;
    wins: number;
    losses: number;
    lastTickUtc: string | null;
    lastTickNote: string;
  };
  positions: EnrichedPaperPosition[];
  ordersInLastMinute: number;
  auditTrail: PaperAuditEntry[];
}

export interface TokenSecurityResult {
  ok: boolean;
  found?: boolean;
  chainId?: string;
  address?: string;
  tokenName?: string;
  tokenSymbol?: string;
  isHoneypot?: boolean;
  isOpenSource?: boolean;
  isMintable?: boolean;
  cannotSellAll?: boolean;
  buyTaxPct?: number;
  sellTaxPct?: number;
  holderCount?: number;
  source?: string;
  error?: string;
}

async function fetchJsonSafe<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchHomeBootstrap(): Promise<HomeBootstrapData | null> {
  return fetchJsonSafe<HomeBootstrapData>('/api/v1/home_bootstrap.json');
}

export async function fetchLiveBotsSummary(): Promise<LiveBotsSummaryData | null> {
  return fetchJsonSafe<LiveBotsSummaryData>('/api/v1/live_bots_summary.json');
}

export async function fetchInvestmentHub(): Promise<InvestmentHubData | null> {
  return fetchJsonSafe<InvestmentHubData>('/api/v1/investment_hub.json');
}

export async function fetchInstitutionalQuant(): Promise<InstitutionalQuantData | null> {
  return fetchJsonSafe<InstitutionalQuantData>('/api/v1/institutional_quant.json');
}

export async function fetchLabMemory(): Promise<ExperimentMemoryState | null> {
  const live = await fetchJsonSafe<ExperimentMemoryState>('/api/lab/memory');
  if (live) return live;
  return fetchJsonSafe<ExperimentMemoryState>('/api/v1/experiment_memory.json');
}

export async function runLabExperiment(symbol = 'AUTO'): Promise<{
  ok: boolean;
  cycle?: ExperimentCycleRecord;
  memory?: ExperimentMemoryState;
  error?: string;
}> {
  const res = await fetch('/api/lab/experiment/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol }),
  });
  return (await res.json()) as {
    ok: boolean;
    cycle?: ExperimentCycleRecord;
    memory?: ExperimentMemoryState;
    error?: string;
  };
}

export async function toggleLabAutoLearn(autoLearnEnabled: boolean): Promise<{ ok: boolean; autoLearnEnabled: boolean }> {
  const res = await fetch('/api/lab/experiment/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoLearnEnabled }),
  });
  return (await res.json()) as { ok: boolean; autoLearnEnabled: boolean };
}

export async function fetchPaperStatus(): Promise<PaperStatusResponse | null> {
  return fetchJsonSafe<PaperStatusResponse>('/api/paper/status');
}

export async function togglePaperAutoPilot(payload: {
  enabled?: boolean;
  intervalSec?: number;
  strategy?: 'balanced_momentum' | 'trend_breakout' | 'defensive_mean_revert';
}) {
  const res = await fetch('/api/paper/autopilot/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function triggerPaperAutoTick() {
  const res = await fetch('/api/paper/autopilot/tick', { method: 'POST' });
  return res.json();
}

export async function submitPaperOrder(payload: {
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  venue?: 'local_paper' | 'binance_testnet' | 'okx_demo';
  stopLossPct?: number;
}) {
  const res = await fetch('/api/paper/order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function triggerPaperReconcile() {
  const res = await fetch('/api/paper/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ venue: 'local_paper' }),
  });
  return res.json();
}

export async function triggerPaperKillSwitch(activate: boolean) {
  const res = await fetch('/api/paper/kill-switch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activate }),
  });
  return res.json();
}

export async function resetPaperPortfolio() {
  const res = await fetch('/api/paper/reset', { method: 'POST' });
  return res.json();
}

export async function fetchSymbolBars(symbol: string): Promise<{ ok: boolean; symbol: string; bars: OhlcvBar[] }> {
  const data = await fetchJsonSafe<{ ok: boolean; symbol: string; bars: OhlcvBar[] }>(
    `/api/bars/${encodeURIComponent(symbol)}`
  );
  return data || { ok: false, symbol, bars: [] };
}

export async function verifyScamText(text: string): Promise<(ScamAuditResult & { ok: boolean }) | null> {
  return fetchJsonSafe<ScamAuditResult & { ok: boolean }>('/api/verify/scam', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
}

export async function verifyEvmToken(chainId: string, address: string): Promise<TokenSecurityResult | null> {
  return fetchJsonSafe<TokenSecurityResult>(
    `/api/verify/token?chainId=${encodeURIComponent(chainId)}&address=${encodeURIComponent(address)}`
  );
}

export async function askQuantAssistant(prompt: string, context: string): Promise<{
  text: string;
  mode: string;
  model: string;
} | null> {
  return fetchJsonSafe<{ text: string; mode: string; model: string }>('/api/gemini/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, context }),
  });
}

export function normalizeBotRows(summary: LiveBotsSummaryData | null): HonestStrategyRow[] {
  const list = summary?.modes?.short_h1?.overall_leaderboard || [];
  const startCap = summary?.start_capital || 10000;
  return list.map((b) => {
    const netRet = Number(b.cum_ret_pct ?? 0);
    const fees = Number(b.total_fees ?? 0);
    const avgEq = Number(b.avg_equity ?? startCap * (1 + netRet / 100));
    // Realistic 2x fee stress estimate on 100,000 THB equivalent base
    const feePctOfCap = (fees / Math.max(1, startCap)) * 100;
    const stressRetPct = netRet - feePctOfCap;
    const stressEqThb = Math.round(100000 * (1 + stressRetPct / 100));
    const trades = Number(b.total_trades ?? 0);
    return {
      id: b.indicator,
      name: formatBotName(b.indicator),
      category: b.group || 'Indicator',
      netReturnPct: Number(netRet.toFixed(2)),
      maxDrawdownPct: Number(Math.abs(Number(b.worst_dd_pct ?? 0)).toFixed(2)),
      stress2xPass: stressRetPct > 0 && Number(b.n_liquidated ?? 0) === 0,
      stress2xEquityThb: stressEqThb,
      trades,
      winRatePct: Number(Number(b.win_rate_pct ?? 0).toFixed(1)),
      lowSample: trades < 30,
    };
  });
}

export function formatBotName(raw: string): string {
  return String(raw || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatThaiDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('th-TH', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
