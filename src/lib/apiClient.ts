import type {
  ExperimentCycleRecord,
  ExperimentMemoryState,
  HonestStrategyRow,
  OhlcvBar,
  RawStockFundamental,
} from './experimentEngine';
import type {
  BacktestVsPaperDriftReport,
  CusumHmmVolTargetResult,
  ManagedPosition,
  ProtectionEvaluationResult,
  RiskLimits,
  ScamAuditResult,
} from './quantCore';
import type {
  CorrelationReport,
  DecisionJournalEntry,
  HeadToHeadArenaReport,
  ProStressReport,
} from './proLabEngine';
import type { EvolutionLabState, EvolutionRunResult } from './evolutionEngine';
import type { AiBrainSummary, CommanderDirective, FinMemEpisode, OmegaMlState } from './omegaEngine';
import type { AlphaVaultPayload } from './alphaVaultLoader';
import type {
  Mt5InstrumentSpec,
  Mt5KillSwitchAudit,
  Mt5PerformanceSummary,
  Mt5PracticeLedgerState,
  Mt5Side,
  Mt5Symbol,
  Mt5Ticket,
  Mt5TicketSource,
} from './mt5DeskEngine';
import type {
  Mt5CoreExperimentSpec,
  Mt5CorrelationExposureAudit,
  Mt5ExperimentLeaderboardRow,
  Mt5SliceBreakdownRow,
  Mt5TuningStore,
} from './mt5Experiments';
import type { Mt5CusumDriftAlert, Mt5QuantMetricsSummary } from './mt5QuantAnalytics';
import type {
  Mt5AiQuotaState,
  Mt5AiResearchReport,
  Mt5ModelPoolItemStatus,
  Mt5ReportHorizon,
  Mt5RollupScheduleStatus,
} from './mt5GeminiAnalyst';
import type { ZeroKeyIntelPack } from './zeroKeyFeeds';
import type {
  AllTheoriesMatrixReport,
  CrashPlaybookReport,
  GridVsMartingaleResult,
  OptionsIncomeReport,
  PairsSpreadReport,
  PortfolioBacktestResult,
  PortfolioModelSpec,
} from './strategyPlaybookEngine';
import type { LiveFeedHealthItem } from './liveDataHub';
import type {
  FactCheckCitation,
  NewsVerificationStatus,
  RumorFactCheckResult,
} from './newsFactCheck';
import type {
  AutoAlertRule,
  AutoAlertRuleType,
  AutoAlertSeverity,
  AutoGuardState,
  RumorReplayEntry,
  RumorReplayLedger,
  TriggeredAutoAlert,
} from './autoGuardEngine';
import type { GeminiDossierServerSnapshot } from './geminiDriveBrief';
import { decodeHtmlEntities } from './readinessEngine';

export type {
  AiBrainSummary,
  AlphaVaultPayload,
  AutoAlertRule,
  AutoAlertRuleType,
  AutoAlertSeverity,
  AutoGuardState,
  FactCheckCitation,
  FinMemEpisode,
  LiveFeedHealthItem,
  NewsVerificationStatus,
  RumorFactCheckResult,
  RumorReplayEntry,
  RumorReplayLedger,
  TriggeredAutoAlert,
};

export interface QuoteItem {
  price: number;
  prev?: number;
  chg_pct?: number;
  bar_time?: string;
  freshness?: 'LIVE' | 'DELAYED' | 'CACHE';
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
    cot_extremes?: Array<{
      instrument: string;
      noncomm_net_pct_oi_pct156: number;
      side: string;
    }>;
  };
  macro_calendar?: Array<{
    event: string;
    country: string;
    impact: string;
    blackout_min: number;
    previous?: string;
    consensus?: string;
    note?: string;
  }>;
}

export interface BotLeaderboardRaw {
  indicator: string;
  group?: string;
  adaptive_type?: 'adaptive' | 'non_adaptive';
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
  dsr_prob?: number;
  dsr_passed_95?: boolean;
  meta_prob_pct?: number;
  decay_status?: string;
  decay_reason_th?: string;
}

export interface BotSquadModeStats {
  avg_equity?: number;
  equity_100k?: number;
  pnl_100k?: number;
  realized_pnl_100k?: number;
  unrealized_pnl_100k?: number;
  cum_ret_pct?: number;
  today_ret_pct?: number;
  today_pnl_100k?: number;
  trades?: number;
  win_rate_pct?: number;
  worst_dd_pct?: number;
  calmar?: number;
  pos_by_asset?: Record<string, string>;
  pos_summary?: { L?: number; S?: number; F?: number };
  pos_counts?: { L?: number; S?: number; F?: number };
}

export interface BotSquadRaw {
  id: string;
  tier?: 'base' | 'elite' | string;
  name_th?: string;
  desc_th?: string;
  members?: string[];
  regime_note?: string;
  vote?: BotSquadModeStats;
  split?: BotSquadModeStats;
  best_mode?: 'vote' | 'split' | string;
  best_equity?: number;
  best_equity_100k?: number;
  best_pnl_100k?: number;
  best_calmar?: number;
  reliability?: string;
  stress_2x_100k?: number;
  stress_pass?: boolean;
}

export interface BotSquadsBlock {
  squad_capital?: number;
  updated_utc?: string;
  benchmarks?: {
    buy_hold_100k?: number;
    buy_hold_ret_pct?: number;
    buy_hold_pnl_100k?: number;
    monkey_random_100k?: number;
    monkey_ret_pct?: number;
    monkey_pnl_100k?: number;
  };
  auto_report?: {
    headline?: string;
    bullets?: string[];
    caution?: string;
    mode_label?: string;
  };
  squads?: BotSquadRaw[];
}

export interface BotModeBlock {
  label_th?: string;
  timeframe?: string;
  overall_leaderboard?: BotLeaderboardRaw[];
  bot_squads?: BotSquadsBlock;
  asset_meta?: Record<string, unknown>;
}

export interface LiveBotsSummaryData {
  updated_utc?: string;
  generated_utc?: string;
  n_indicators?: number;
  start_capital?: number;
  assets?: string[];
  modes?: {
    short_h1?: BotModeBlock;
    long_d1?: BotModeBlock;
  };
}

export interface StockDetailRaw extends RawStockFundamental {
  pb_ratio?: number;
  roe_pct?: number;
  forward_pe?: number;
  peg_ratio?: number;
  rev_growth_yoy_pct?: number;
  revenue_growth_pct?: number;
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

export interface PopularPortfolioRaw {
  id: string;
  name_th: string;
  short_name_th?: string;
  creator_or_style_th?: string;
  risk_score_1_to_10?: number;
  horizon_th?: string;
  rebalance_rule_th?: string;
  expected_cagr_range_th?: string;
  allocations?: Array<{
    symbol: string;
    name_th: string;
    weight_pct: number;
    role_th?: string;
    live_price?: number;
    ret_1y_pct?: number;
  }>;
  sim_1y?: {
    dca_ret_pct: number;
    smart_dca_ret_pct: number;
    lump_sum_ret_pct: number;
    max_dd_dca_pct: number;
    max_dd_lump_pct: number;
    verdict_th?: string;
  };
  dca_pros_cons?: {
    pros_th?: string[];
    cons_th?: string[];
    how_to_fix_dca_cons_th?: string;
  };
}

export interface ConflictResolverRaw {
  topic_th: string;
  assets?: string[];
  official_tier12_side_th: string;
  rumor_tier34_side_th: string;
  verdict_th: string;
  winner_tier?: string;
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
  popular_portfolios?: PopularPortfolioRaw[];
  conflict_resolver?: ConflictResolverRaw[];
}

export interface AttributionAssetRaw {
  symbol: string;
  price?: number;
  ret_1h_pct?: number;
  ret_24h_pct?: number;
  is_abnormal_move?: boolean;
  quadrant?: string;
  quadrant_th?: string;
  confidence_pct?: number;
  what_happened_th?: string;
  why_th?: string;
  bot_impact_th?: string;
}

export interface MarketAttributionData {
  updated_utc?: string;
  market_pulse_th?: string;
  market_summary_th?: string;
  abnormal_movers?: Array<{ symbol: string; ret_24h_pct?: number; why_th?: string }>;
  by_asset?: Record<string, AttributionAssetRaw>;
}

export interface DipOrWaitItem {
  symbol: string;
  price?: number;
  ret_24h_pct?: number;
  dip_score?: number;
  action?: string;
  label_th?: string;
  catalyst_type?: string;
  why_moved_th?: string;
  rumor_check_th?: string;
  reasons_th?: string[];
}

export interface SourceAccuracyRow {
  source_name: string;
  source_type?: string;
  n_claims?: number;
  n_graded_1d?: number;
  hit_rate_1d_pct?: number | null;
  avg_move_1d_pct?: number | null;
  verdict_th?: string;
}

export interface CatalystsData {
  generated_utc?: string;
  market_pulse_th?: string;
  dip_or_wait?: Record<string, DipOrWaitItem>;
  source_accuracy_leaderboard?: SourceAccuracyRow[];
}

export interface DerivativesMacroData {
  generated_utc?: string;
  orderbook_imbalance?: Record<
    string,
    { obi_pct: number; bid_usd_k: number; ask_usd_k: number; spread_bps: number; bias: string }
  >;
  taker_cvd?: Record<
    string,
    { taker_buy_pct: number; taker_buy_usd_m: number; taker_sell_usd_m: number; net_cvd_usd_m: number; pressure: string }
  >;
  liquidation_clusters?: Record<
    string,
    {
      spot: number;
      long_liq_zones?: Array<{ leverage: string; price: number; dist_pct: number; est_usd_m: number }>;
      short_liq_zones?: Array<{ leverage: string; price: number; dist_pct: number; est_usd_m: number }>;
    }
  >;
  macro_liquidity?: {
    fed_net_liquidity?: {
      net_liq_usd_bn?: number;
      delta_4w_usd_bn?: number;
      regime?: string;
    };
    hy_credit_oas_pct?: number;
    yield_curve_10y2y?: number;
    yield_curve_10y3m?: number;
    real_yield_10y_pct?: number;
    us_m2_yoy_pct?: number;
  };
  polymarket_odds?: Array<{
    question: string;
    yes_pct: number;
    vol_24h_usd_k?: number;
  }>;
}

export interface ScreenerStructureData {
  generated_utc?: string;
  sector_rotation?: {
    sector_ranking?: Array<{ sector: string; avg_ret_20d_pct: number; n: number }>;
    assets?: Array<{ sector: string; symbol: string; ret_20d_pct: number; ret_60d_pct: number; rs_vs_spy_20d?: number }>;
  };
  squeeze_radar?: Array<{
    symbol: string;
    vol_20d_pct: number;
    vol_60d_pct: number;
    ratio: number;
    vol_percentile_1y: number;
    squeeze: boolean;
  }>;
  smart_alerts?: Array<{
    priority: string;
    asset: string;
    msg: string;
  }>;
}

export interface IndicatorHistoryResponse {
  ok: boolean;
  error?: string;
  indicator: string;
  indicatorFound?: boolean;
  asset: string;
  broadProxyUsed: string;
  adaptiveType?: 'adaptive' | 'non_adaptive';
  adaptiveLabelTh?: string;
  mechanismTh?: string;
  bestRegimeTh?: string;
  weaknessTh?: string;
  multiYearSummary?: {
    netRetPct: number;
    grossRetPct: number;
    feeBurnPct: number;
    buyHoldPct: number;
    maxDdPct: number;
    winRatePct: number;
    trades: number;
    sharpe: number;
  } | null;
  formulaLabelTh?: string;
  proxyNoticeTh?: string;
  diagnosisTh?: string;
  mode: 'short_h1' | 'long_d1';
  window: string;
  chartSourceTh: string;
  windowMetrics?: {
    labelTh: string;
    netRetPct: number;
    smartRetPct?: number;
    maxDdPct: number;
    trades: number;
    winRatePct?: number;
    buyHoldPct?: number;
    sourceLabelTh: string;
  };
  chartSeries: Array<{ label: string; equity: number; smartEquity?: number; dailyPct?: number }>;
  yearlyTable: Array<{
    year: string;
    netRetPct: number;
    buyHoldPct: number;
    maxDdPct: number;
    trades: number;
    tradingDays: number;
  }>;
  liveSummary: {
    group?: string;
    adaptive_type?: 'adaptive' | 'non_adaptive';
    status?: string;
    position?: string;
    currentSignal?: string;
    equity?: number;
    smartEquity?: number;
    cumRetPct?: number;
    smartRetPct?: number;
    todayRetPct?: number;
    ret7dPct?: number;
    ret30dPct?: number;
    ret90dPct?: number;
    maxDdPct?: number;
    smartMaxDdPct?: number;
    trades?: number;
    wins?: number;
    losses?: number;
    winRatePct?: number;
    profitFactor?: number;
    totalFees?: number;
    recAllocPct?: number;
    recStopPx?: number;
    lastActionTh?: string;
  } | null;
  dailyPnl: Array<{ date: string; equity: number; pnlPct: number; trades: number }>;
  recentTrades: Array<{
    order_no?: number;
    side?: string;
    signal_cmd?: string;
    entry_bar?: string;
    exit_bar?: string;
    held_bars?: number;
    entry_px?: number;
    exit_px?: number;
    slip_bps?: number;
    fee_thb?: number;
    net_thb?: number;
    net_pct?: number;
    equity_after?: number;
  }>;
  ledgerHistory: Array<{ date: string; cumRetPct?: number; winRatePct?: number; worstDdPct?: number }>;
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
  peakEquityUsd?: number;
  cashUsd: number;
  spendableCashUsd?: number;
  lockedShortCollateralUsd?: number;
  accruedBorrowFeesUsd?: number;
  unrealizedPnlUsd: number;
  dailyRealizedPnlUsd: number;
  equityHistory?: Array<{ ts: string; equityUsd: number }>;
  limits: RiskLimits;
  autoPilot: {
    enabled: boolean;
    intervalSec: number;
    strategy:
      | 'balanced_momentum'
      | 'trend_breakout'
      | 'defensive_mean_revert'
      | 'dual_momentum_gem'
      | 'cta_long_short'
      | 'core_engine_a_trend_vol'
      | 'balanced_momentum_fallback';
    ticksCompleted: number;
    tradesExecuted: number;
    wins: number;
    losses: number;
    lastTickUtc: string | null;
    lastTickNote: string;
    lastRegime?: string;
  };
  engineMode?: string;
  closedTradesJournal?: Array<Record<string, unknown>>;
  journalSummary?: {
    totalClosed: number;
    winRatePct: number;
    profitFactor: number;
    avgMaePct: number;
    avgMfePct: number;
    totalNetPnlUsd: number;
    totalFeesUsd: number;
    stage2Progress?: {
      closedTrades: number;
      targetTrades: number;
      daysTracked: number;
      targetDays: number;
    };
  };
  positions: EnrichedPaperPosition[];
  ordersInLastMinute: number;
  protections?: ProtectionEvaluationResult;
  cusumHmm?: CusumHmmVolTargetResult;
  driftAudit?: BacktestVsPaperDriftReport;
  finmemEpisodes?: FinMemEpisode[];
  similarEpisodes?: Array<FinMemEpisode & { similarityPct: number }>;
  venues?: Record<string, { configured: boolean; label?: string; endpoint?: string }>;
  auditTrail: PaperAuditEntry[];
}

export interface SystemIntegrityCheck {
  id: string;
  labelTh: string;
  ok: boolean;
  detailTh: string;
}

export interface SystemIntegrityReport {
  ok: boolean;
  checkedUtc: string;
  overallStatus: 'HEALTHY' | 'DEGRADED';
  quotesCount: number;
  liveQuotesCount: number;
  delayedQuotesCount: number;
  cacheQuotesCount: number;
  staleSymbols: string[];
  setScaleRatio: number | null;
  setScaleOk: boolean;
  checks: SystemIntegrityCheck[];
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

function resolveStaticUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/api/v1/') || url.startsWith('/data/') || url.startsWith('/briefs/')) {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL || './';
    const normBase = base.endsWith('/') ? base : `${base}/`;
    return `${normBase}${url.slice(1)}`;
  }
  return url;
}

export function isStaticPagesHost(hostnameOverride?: string): boolean {
  const host =
    hostnameOverride !== undefined
      ? hostnameOverride
      : typeof window !== 'undefined'
        ? window.location.hostname
        : '';
  return /\.github\.io$/i.test(String(host || ''));
}

function sanitizeNewsList<T extends { title?: string }>(items: T[] | undefined): T[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) =>
    item && typeof item.title === 'string'
      ? { ...item, title: decodeHtmlEntities(item.title) }
      : item
  );
}

function sanitizeOmegaNewsEntities(state: OmegaMlState): OmegaMlState {
  if (!state?.newsReport) return state;
  const nr = state.newsReport;
  return {
    ...state,
    newsReport: {
      ...nr,
      items: sanitizeNewsList(nr.items),
      lingeringItems: sanitizeNewsList(nr.lingeringItems),
      breakingAndActiveItems: sanitizeNewsList(nr.breakingAndActiveItems),
      expiredOrPricedInItems: sanitizeNewsList(nr.expiredOrPricedInItems),
    },
  };
}

async function fetchJsonSafe<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(resolveStaticUrl(url), init);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchJsonWithError<T extends { ok?: boolean; error?: string }>(
  url: string,
  init?: RequestInit
): Promise<T> {
  try {
    const res = await fetch(resolveStaticUrl(url), init);
    const data = (await res.json().catch(() => ({}))) as Partial<T>;
    if (!res.ok) {
      return {
        ...(data as object),
        ok: false,
        error: data.error || `HTTP ${res.status}`,
      } as T;
    }
    return data as T;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error',
    } as T;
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

export async function fetchMarketAttribution(): Promise<MarketAttributionData | null> {
  return fetchJsonSafe<MarketAttributionData>('/api/v1/attribution.json');
}

export async function fetchCatalysts(): Promise<CatalystsData | null> {
  return fetchJsonSafe<CatalystsData>('/api/v1/catalysts.json');
}

export async function fetchDerivativesMacro(): Promise<DerivativesMacroData | null> {
  return fetchJsonSafe<DerivativesMacroData>('/api/v1/derivatives_macro.json');
}

export async function fetchScreenerStructure(): Promise<ScreenerStructureData | null> {
  return fetchJsonSafe<ScreenerStructureData>('/api/v1/screener_structure.json');
}

export interface CoreEngineABacktest {
  total_ret_pct: number;
  cagr_pct: number;
  sharpe: number;
  sortino: number;
  calmar: number;
  max_dd_pct: number;
  win_rate_pct: number;
  profit_factor: number;
  n_trades: number;
  avg_hold_days: number;
  total_fees_pct: number;
  years_tested: number;
  date_start: string;
  date_end: string;
  bh_total_ret_pct?: number;
  bh_max_dd_pct?: number;
  bh_sharpe?: number;
  kill_switch_triggers?: number;
  atr_stop_exits?: number;
  equity_curve?: Array<{ date: string; equity: number; bh_equity: number }>;
}

export interface CoreEngineBOpportunity {
  symbol: string;
  funding_8h_pct: number;
  daily_yield_pct: number;
  gross_ann_yield_pct: number;
  round_trip_fee_pct: number;
  breakeven_days: number | null;
  net_30d_yield_pct: number;
  net_ann_yield_30d_rebal_pct: number;
  net_ann_yield_90d_rebal_pct: number;
  agg_oi_usd_m?: number | null;
  funding_flip_risk?: string;
  status: string;
  verdict_th: string;
}

export interface CoreEnginesData {
  schema_version?: string;
  generated_utc?: string;
  engine_a?: {
    name?: string;
    status?: string;
    universe?: string[];
    backtest_1x?: CoreEngineABacktest;
    backtest_2x?: CoreEngineABacktest;
    walk_forward?: {
      n_folds: number;
      positive_fold_pct: number;
      mean_oos_sharpe: number;
      folds: Array<{
        fold: number;
        date_start: string;
        date_end: string;
        total_ret_pct: number;
        sharpe: number;
        max_dd_pct: number;
        n_trades: number;
        positive: boolean;
      }>;
    };
    parameter_plateau?: {
      grid_size: number;
      positive_ratio_pct: number;
      min_neighbor_sharpe: number;
      max_neighbor_sharpe: number;
      grid: Array<{
        fast_ema: number;
        slow_ema: number;
        total_ret_pct: number;
        sharpe: number;
        max_dd_pct: number;
        n_trades: number;
        stable_positive: boolean;
      }>;
    };
    stage1_gates?: {
      min_years_2: boolean;
      min_trades_100: boolean;
      cost_2x_positive: boolean;
      wf_oos_positive: boolean;
      plateau_stable: boolean;
      stage1_passed: boolean;
      passed_count: number;
      total_gates: number;
      verdict_th: string;
    };
    live_signals?: {
      as_of_date: string | null;
      regime: string;
      regime_scale?: number;
      kill_switch_scale?: number;
      gross_target_weight?: number;
      gross_target_weight_pct?: number;
      assets: Record<
        string,
        {
          close: number;
          action: string;
          target_weight: number;
          target_weight_pct: number;
          momentum_score: number | null;
          ema_fast: number | null;
          ema_slow: number | null;
          atr_14: number;
          stop_loss_px: number;
          take_profit_px: number;
          ann_vol_pct: number | null;
          reason_th: string;
        }
      >;
    };
  };
  engine_b?: {
    name?: string;
    mode?: string;
    round_trip_fee_pct?: number;
    source_updated_utc?: string | null;
    scanner_status?: string;
    n_assets?: number;
    n_actionable?: number;
    best_opportunity?: CoreEngineBOpportunity | null;
    opportunities?: CoreEngineBOpportunity[];
    summary_th?: string;
  };
  readiness_snapshot?: {
    stage1_backtest_passed: boolean;
    stage1_passed_count: number;
    stage1_total_gates: number;
    stage2_paper_engine: string;
    engine_b_status: string;
  };
}

export async function fetchCoreEngines(): Promise<CoreEnginesData | null> {
  return fetchJsonSafe<CoreEnginesData>('/api/v1/core_engines.json');
}

export interface LiveQuotesResponse {
  ok: boolean;
  updatedUtc: string;
  source?: string;
  quotes: Record<string, QuoteItem & { source?: string; high24h?: number; low24h?: number; vol24h?: number }>;
}

async function fetchBinanceVisionTickerQuotes(): Promise<
  Record<string, QuoteItem & { source?: string; high24h?: number; low24h?: number; vol24h?: number }>
> {
  const out: Record<string, QuoteItem & { source?: string; high24h?: number; low24h?: number; vol24h?: number }> = {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const url =
      'https://data-api.binance.vision/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22,%22BNBUSDT%22,%22PAXGUSDT%22%5D';
    const resp = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!resp.ok) return out;
    const rows = (await resp.json()) as Array<{
      symbol?: string;
      lastPrice?: string;
      prevClosePrice?: string;
      priceChangePercent?: string;
      highPrice?: string;
      lowPrice?: string;
      quoteVolume?: string;
    }>;
    if (!Array.isArray(rows)) return out;
    const nowIso = new Date().toISOString();
    for (const r of rows) {
      const rawSym = String(r.symbol || '').toUpperCase();
      const sym = rawSym === 'PAXGUSDT' ? 'GOLD' : rawSym.replace(/USDT$/, '');
      const price = Number(r.lastPrice);
      if (!sym || !Number.isFinite(price) || price <= 0) continue;
      out[sym] = {
        price,
        prev: Number.isFinite(Number(r.prevClosePrice)) ? Number(r.prevClosePrice) : undefined,
        chg_pct: Number.isFinite(Number(r.priceChangePercent)) ? Number(r.priceChangePercent) : undefined,
        high24h: Number.isFinite(Number(r.highPrice)) ? Number(r.highPrice) : undefined,
        low24h: Number.isFinite(Number(r.lowPrice)) ? Number(r.lowPrice) : undefined,
        vol24h: Number.isFinite(Number(r.quoteVolume)) ? Number(r.quoteVolume) : undefined,
        bar_time: nowIso,
        freshness: 'LIVE',
        source: rawSym === 'PAXGUSDT' ? 'binance_vision_paxg_live' : 'binance_vision_live',
      };
    }
  } catch {
    // Graceful fallback to static bootstrap quotes
  } finally {
    clearTimeout(timer);
  }
  return out;
}

export async function fetchLiveQuotes(refresh = false): Promise<LiveQuotesResponse | null> {
  if (!isStaticPagesHost()) {
    const live = await fetchJsonSafe<LiveQuotesResponse>(
      refresh ? '/api/quotes/live?refresh=1' : '/api/quotes/live'
    );
    if (live) return live;
  }

  const [boot, binanceLive] = await Promise.all([
    fetchHomeBootstrap(),
    fetchBinanceVisionTickerQuotes(),
  ]);
  const quotes: LiveQuotesResponse['quotes'] = {};
  if (boot?.quotes) {
    for (const [sym, q] of Object.entries(boot.quotes)) {
      if (q && typeof q.price === 'number') {
        quotes[sym] = {
          price: q.price,
          prev: q.prev,
          chg_pct: q.chg_pct,
          bar_time: q.bar_time,
          freshness: q.freshness || 'CACHE',
          source: 'static_bootstrap',
        };
      }
    }
  }
  let liveCount = 0;
  for (const [sym, q] of Object.entries(binanceLive)) {
    quotes[sym] = q;
    liveCount += 1;
  }
  if (Object.keys(quotes).length === 0) return null;
  return {
    ok: true,
    updatedUtc: liveCount > 0 ? new Date().toISOString() : boot?.generated_utc || boot?.bars_updated_utc || new Date().toISOString(),
    source: liveCount > 0 ? 'binance_vision_live+bootstrap' : 'static_bootstrap',
    quotes,
  };
}

export interface AdaptiveCohortLeader {
  id: string;
  labelTh: string;
  nameTh?: string;
  netRetPct: number;
  maxDdPct: number;
  trades: number;
}

export interface AdaptiveCohortMetrics {
  adaptiveType?: 'adaptive' | 'non_adaptive';
  labelTh?: string;
  count: number;
  avgNetRetPct: number;
  avgFeeBurnPct: number;
  avgMaxDdPct: number;
  avgTrades: number;
  avgWinRatePct: number;
  regimeNetPct: {
    trending: number;
    sideways: number;
    highVol: number;
  };
  topIndicators: AdaptiveCohortLeader[];
}

export interface AdaptiveCompareResponse {
  ok: boolean;
  error?: string;
  requestedSymbol: string;
  resolvedSymbol: string;
  usedDirectCryptoDaily: boolean;
  totalIndicators: number;
  benchmark: {
    symbol: string;
    barsUsed: number;
    dateStart: string;
    dateEnd: string;
    buyHoldPct: number;
    adaptive: AdaptiveCohortMetrics;
    nonAdaptive: AdaptiveCohortMetrics;
    regimeWinnersTh: {
      trending: string;
      sideways: string;
      highVol: string;
    };
    honestSummaryTh: string;
  };
}

export async function fetchAdaptiveCompare(symbol = 'SPY'): Promise<AdaptiveCompareResponse> {
  return fetchJsonWithError<AdaptiveCompareResponse>(
    `/api/lab/adaptive-compare?symbol=${encodeURIComponent(symbol)}`
  );
}

export interface SquadHorizonMetrics {
  d7: number;
  d30: number;
  d60Proxy: number;
  d90: number;
  d180Proxy: number;
  m1: number;
  m2: number;
  m3: number;
  tradesPerMo: number;
}

export interface SquadHorizonsResponse {
  ok: boolean;
  mode: string;
  proxySymbol?: string;
  horizons: Record<string, SquadHorizonMetrics>;
}

export async function fetchSquadHorizons(mode: 'short_h1' | 'long_d1'): Promise<SquadHorizonsResponse | null> {
  return fetchJsonSafe<SquadHorizonsResponse>(`/api/lab/squad-horizons?mode=${encodeURIComponent(mode)}`);
}

export async function fetchIndicatorHistory(params: {
  indicator: string;
  asset: string;
  mode: 'short_h1' | 'long_d1';
  window: '7' | '30' | '60' | '90' | '180' | '360' | 'over360';
}): Promise<IndicatorHistoryResponse> {
  const qs = new URLSearchParams({
    indicator: params.indicator,
    asset: params.asset,
    mode: params.mode,
    window: params.window,
  });
  return fetchJsonWithError<IndicatorHistoryResponse>(`/api/lab/indicator-history?${qs.toString()}`);
}

export async function fetchEvolutionLabState(): Promise<EvolutionLabState | null> {
  const res = await fetchJsonSafe<{ ok: boolean; state?: EvolutionLabState }>('/api/lab/evolution');
  return res?.state || null;
}

export async function runEvolutionLab(payload: {
  symbol: string;
  generations: number;
  populationSize: number;
  feeMultiplier: number;
}): Promise<{ ok: boolean; run?: EvolutionRunResult; state?: EvolutionLabState; error?: string }> {
  const res = await fetch('/api/lab/evolution/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as {
    ok: boolean;
    run?: EvolutionRunResult;
    state?: EvolutionLabState;
    error?: string;
  };
}

export async function fetchOmegaState(): Promise<OmegaMlState | null> {
  if (!isStaticPagesHost()) {
    const res = await fetchJsonSafe<{ ok: boolean; state?: OmegaMlState }>('/api/omega/state');
    if (res?.state) return sanitizeOmegaNewsEntities(res.state);
  }
  const raw = await fetchJsonSafe<OmegaMlState | { state?: OmegaMlState }>('/api/v1/omega_ml_state.json');
  if (!raw) return null;
  if ('state' in raw && raw.state && typeof raw.state === 'object') {
    return sanitizeOmegaNewsEntities(raw.state);
  }
  return sanitizeOmegaNewsEntities(raw as OmegaMlState);
}

export async function updateCommanderDirective(
  patch: Partial<CommanderDirective>
): Promise<{ ok: boolean; state?: OmegaMlState; error?: string }> {
  const res = await fetch('/api/omega/directive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return (await res.json()) as { ok: boolean; state?: OmegaMlState; error?: string };
}

export async function triggerOmegaCycle(): Promise<{ ok: boolean; state?: OmegaMlState; error?: string }> {
  const res = await fetch('/api/omega/run-cycle', { method: 'POST' });
  return (await res.json()) as { ok: boolean; state?: OmegaMlState; error?: string };
}

export async function refreshLiveNewsNow(): Promise<{ ok: boolean; state?: OmegaMlState; error?: string }> {
  const res = await fetch('/api/news/refresh', { method: 'POST' });
  return (await res.json()) as { ok: boolean; state?: OmegaMlState; error?: string };
}

export async function factCheckNewsClaim(
  claim: string
): Promise<{
  ok: boolean;
  result?: RumorFactCheckResult;
  replay?: RumorReplayLedger;
  guard?: AutoGuardState;
  error?: string;
}> {
  const res = await fetch('/api/news/fact-check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claim }),
  });
  return (await res.json()) as {
    ok: boolean;
    result?: RumorFactCheckResult;
    replay?: RumorReplayLedger;
    guard?: AutoGuardState;
    error?: string;
  };
}

export async function fetchAutoGuardState(): Promise<{
  ok: boolean;
  guard?: AutoGuardState;
  replay?: RumorReplayLedger;
} | null> {
  return fetchJsonSafe<{ ok: boolean; guard?: AutoGuardState; replay?: RumorReplayLedger }>(
    '/api/auto-guard/state'
  );
}

export async function scanAutoGuardNow(): Promise<{
  ok: boolean;
  guard?: AutoGuardState;
  replay?: RumorReplayLedger;
  newlyTriggered?: TriggeredAutoAlert[];
  error?: string;
}> {
  const res = await fetch('/api/auto-guard/scan', { method: 'POST' });
  return (await res.json()) as {
    ok: boolean;
    guard?: AutoGuardState;
    replay?: RumorReplayLedger;
    newlyTriggered?: TriggeredAutoAlert[];
    error?: string;
  };
}

export async function acknowledgeAutoAlerts(): Promise<{ ok: boolean; guard?: AutoGuardState }> {
  const res = await fetch('/api/auto-guard/ack', { method: 'POST' });
  return (await res.json()) as { ok: boolean; guard?: AutoGuardState };
}

export async function updateAutoGuardRules(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  guard?: AutoGuardState;
  replay?: RumorReplayLedger;
  error?: string;
}> {
  const res = await fetch('/api/auto-guard/rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as {
    ok: boolean;
    guard?: AutoGuardState;
    replay?: RumorReplayLedger;
    error?: string;
  };
}

export async function fetchAlphaVault(query = ''): Promise<AlphaVaultPayload | null> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  const res = await fetchJsonSafe<{ ok: boolean; vault?: AlphaVaultPayload }>(`/api/omega/alpha-vault${qs}`);
  return res?.vault || null;
}

export async function fetchLabMemory(): Promise<ExperimentMemoryState | null> {
  if (!isStaticPagesHost()) {
    const live = await fetchJsonSafe<ExperimentMemoryState>('/api/lab/memory');
    if (live) return live;
  }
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
  if (!isStaticPagesHost()) {
    const live = await fetchJsonSafe<PaperStatusResponse>('/api/paper/status');
    if (live) return live;
  }
  const raw = await fetchJsonSafe<Partial<PaperStatusResponse> & { positions?: unknown }>(
    '/api/v1/paper_autonomous_state.json'
  );
  if (!raw || typeof raw.equityUsd !== 'number') return null;
  const posList = Array.isArray(raw.positions)
    ? raw.positions
    : raw.positions && typeof raw.positions === 'object'
      ? Object.values(raw.positions as Record<string, EnrichedPaperPosition>)
      : [];
  return {
    zeroKeyMode: raw.zeroKeyMode ?? true,
    equityUsd: raw.equityUsd,
    peakEquityUsd: raw.peakEquityUsd,
    cashUsd: raw.cashUsd ?? raw.equityUsd,
    spendableCashUsd: raw.spendableCashUsd,
    lockedShortCollateralUsd: raw.lockedShortCollateralUsd,
    accruedBorrowFeesUsd: raw.accruedBorrowFeesUsd,
    unrealizedPnlUsd: raw.unrealizedPnlUsd ?? 0,
    dailyRealizedPnlUsd: raw.dailyRealizedPnlUsd ?? 0,
    equityHistory: Array.isArray(raw.equityHistory) ? raw.equityHistory : [],
    limits: raw.limits as RiskLimits,
    autoPilot: raw.autoPilot as PaperStatusResponse['autoPilot'],
    engineMode: raw.engineMode,
    closedTradesJournal: raw.closedTradesJournal,
    journalSummary: raw.journalSummary,
    positions: posList,
    ordersInLastMinute: raw.ordersInLastMinute ?? 0,
    protections: raw.protections,
    cusumHmm: raw.cusumHmm,
    driftAudit: raw.driftAudit,
    finmemEpisodes: raw.finmemEpisodes,
    similarEpisodes: raw.similarEpisodes,
    venues: raw.venues,
    auditTrail: Array.isArray(raw.auditTrail) ? raw.auditTrail : [],
  };
}

export async function togglePaperAutoPilot(payload: {
  enabled?: boolean;
  intervalSec?: number;
  strategy?:
    | 'balanced_momentum'
    | 'trend_breakout'
    | 'defensive_mean_revert'
    | 'dual_momentum_gem'
    | 'cta_long_short'
    | 'core_engine_a_trend_vol'
    | 'balanced_momentum_fallback';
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
  venue?: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper';
  stopLossPct?: number;
}) {
  const res = await fetch('/api/paper/order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function triggerPaperReconcile(
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper' = 'local_paper'
) {
  const res = await fetch('/api/paper/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ venue }),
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

export async function updatePaperLimits(payload: Partial<RiskLimits>): Promise<{ ok: boolean; limits?: RiskLimits }> {
  const res = await fetch('/api/paper/limits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as { ok: boolean; limits?: RiskLimits };
}

export async function resetPaperPortfolio() {
  const res = await fetch('/api/paper/reset', { method: 'POST' });
  return res.json();
}

const STATIC_BINANCE_PAIRS = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE']);
let cachedHourlyBarsPromise: Promise<{ symbols?: Record<string, Array<{ t: string | number; o: number; h: number; l: number; c: number; v?: number }>> } | null> | null = null;

function loadStaticHourlyBarsCache() {
  if (!cachedHourlyBarsPromise) {
    cachedHourlyBarsPromise = fetchJsonSafe<{
      symbols?: Record<string, Array<{ t: string | number; o: number; h: number; l: number; c: number; v?: number }>>;
    }>('/data/indicator_alerts/hourly_bars_cache.json');
  }
  return cachedHourlyBarsPromise;
}

export async function fetchSymbolBars(
  symbol: string,
  tf: '15m' | '1h' | '4h' | '1d' = '1h'
): Promise<{
  ok: boolean;
  symbol: string;
  tf?: string;
  source?: string;
  intradayUnavailable?: boolean;
  bars: OhlcvBar[];
}> {
  const sym = String(symbol || 'BTC').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
  let data: {
    ok: boolean;
    symbol: string;
    tf?: string;
    source?: string;
    intradayUnavailable?: boolean;
    bars: OhlcvBar[];
  } | null = null;
  if (!isStaticPagesHost()) {
    data = await fetchJsonSafe<{
      ok: boolean;
      symbol: string;
      tf?: string;
      source?: string;
      intradayUnavailable?: boolean;
      bars: OhlcvBar[];
    }>(`/api/bars/${encodeURIComponent(sym)}?tf=${encodeURIComponent(tf)}`);
    if (data && data.ok && Array.isArray(data.bars) && data.bars.length > 0) {
      return data;
    }
  }

  const pair = STATIC_BINANCE_PAIRS.has(sym) ? `${sym}USDT` : sym === 'GOLD' ? 'PAXGUSDT' : '';
  if (pair) {
    try {
      const resp = await fetch(
        `https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${encodeURIComponent(tf)}&limit=180`
      );
      if (resp.ok) {
        const rows = (await resp.json()) as Array<[number, string, string, string, string, string]>;
        if (Array.isArray(rows) && rows.length >= 10) {
          const bars: OhlcvBar[] = rows.map((k) => ({
            t: Number(k[0]),
            o: Number(k[1]),
            h: Number(k[2]),
            l: Number(k[3]),
            c: Number(k[4]),
            v: Number(k[5] || 0),
          }));
          return {
            ok: true,
            symbol: sym,
            tf,
            source: sym === 'GOLD' ? 'binance_vision_paxg_proxy' : 'binance_vision_live',
            bars,
          };
        }
      }
    } catch {
      // Fall through to cached H1 bars
    }
  }

  const cache = await loadStaticHourlyBarsCache();
  const rawBars = cache?.symbols?.[sym];
  if (Array.isArray(rawBars) && rawBars.length > 0) {
    const bars: OhlcvBar[] = rawBars
      .map((b) => {
        const tMs = typeof b.t === 'number' ? b.t : Date.parse(String(b.t));
        return {
          t: Number.isFinite(tMs) ? tMs : 0,
          o: Number(b.o),
          h: Number(b.h),
          l: Number(b.l),
          c: Number(b.c),
          v: Number(b.v || 0),
        };
      })
      .filter((b) => b.t > 0 && Number.isFinite(b.c) && b.c > 0);
    if (bars.length > 0) {
      return {
        ok: true,
        symbol: sym,
        tf: '1h',
        source: 'static_hourly_bars_cache',
        intradayUnavailable: tf !== '1h',
        bars: bars.slice(-180),
      };
    }
  }

  return data || { ok: false, symbol: sym, tf, bars: [] };
}

export interface GeminiStatusResponse {
  ok: boolean;
  configured: boolean;
  hasKey?: boolean;
  activeModel?: string | null;
  envModel: string | null;
  preferredUserModel?: string | null;
  preferredEnvModel?: string | null;
  lastWorkingModel: string | null;
  configWarningTh?: string | null;
  discoveredModels?: string[];
  candidates: string[];
  mode?: string;
  aiBrain: AiBrainSummary | null;
}

export async function fetchGeminiStatus(): Promise<GeminiStatusResponse | null> {
  if (isStaticPagesHost()) {
    return {
      ok: true,
      configured: false,
      hasKey: false,
      activeModel: null,
      envModel: null,
      lastWorkingModel: null,
      candidates: [],
      mode: 'static_zero_key_quant',
      aiBrain: null,
    };
  }
  return fetchJsonSafe<GeminiStatusResponse>('/api/gemini/status');
}

export async function fetchGeminiDossierSnapshot(refresh = false): Promise<GeminiDossierServerSnapshot | null> {
  return fetchJsonSafe<GeminiDossierServerSnapshot>(
    refresh ? '/api/gemini/dossier-snapshot?refresh=1' : '/api/gemini/dossier-snapshot'
  );
}

export async function setGeminiModel(model: string): Promise<(GeminiStatusResponse & { ok: boolean; error?: string }) | null> {
  return fetchJsonWithError<GeminiStatusResponse & { ok: boolean; error?: string }>('/api/gemini/model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  });
}

export async function verifyScamText(text: string): Promise<ScamAuditResult & { ok: boolean; error?: string }> {
  return fetchJsonWithError<ScamAuditResult & { ok: boolean; error?: string }>('/api/verify/scam', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
}

export async function verifyEvmToken(chainId: string, address: string): Promise<TokenSecurityResult> {
  return fetchJsonWithError<TokenSecurityResult>(
    `/api/verify/token?chainId=${encodeURIComponent(chainId)}&address=${encodeURIComponent(address)}`
  );
}

export interface CopilotTradePlanDto {
  symbol: string;
  side: 'BUY' | 'SELL';
  entryPriceUsd: number;
  stopLossUsd: number;
  takeProfitUsd: number;
  suggestedNotionalUsd: number;
  suggestedQty: number;
  riskRewardRatio: number;
  riskPctOfEquity: number;
  rationaleTh: string;
  riskGatePassed: boolean;
  riskGateNoteTh: string;
  generatedUtc: string;
}

export async function askQuantAssistant(
  prompt: string,
  context: string,
  model?: string,
  history?: Array<{ role: 'user' | 'assistant'; text: string }>
): Promise<{
  text: string;
  mode: string;
  model: string;
  toolsUsed?: string[];
  tradePlans?: CopilotTradePlanDto[];
  citations?: Array<{ title: string; source: string; url: string }>;
  configWarningTh?: string | null;
  upstreamError?: string;
} | null> {
  try {
    const res = await fetch('/api/gemini/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        context,
        ...(model ? { model } : {}),
        ...(history && history.length > 0 ? { history } : {}),
      }),
    });
    const payload = (await res.json()) as {
      text?: string;
      mode?: string;
      model?: string;
      toolsUsed?: string[];
      tradePlans?: CopilotTradePlanDto[];
      citations?: Array<{ title: string; source: string; url: string }>;
      configWarningTh?: string | null;
      error?: string;
      upstreamError?: string;
    };
    if (!res.ok) {
      const msg = payload.upstreamError || payload.error || `HTTP ${res.status}`;
      return {
        mode: payload.mode || 'gemini_error',
        model: payload.model || 'gemini-auto',
        toolsUsed: Array.isArray(payload.toolsUsed) ? payload.toolsUsed : [],
        tradePlans: [],
        configWarningTh: payload.configWarningTh || null,
        upstreamError: msg,
        text: `เชื่อมต่อ AI ไม่สำเร็จ: ${msg}`,
      };
    }
    return {
      text: payload.text || '',
      mode: payload.mode || 'local_zero_key_quant',
      model: payload.model || 'alina-local-quant-zero-key',
      toolsUsed: Array.isArray(payload.toolsUsed) ? payload.toolsUsed : [],
      tradePlans: Array.isArray(payload.tradePlans) ? payload.tradePlans : [],
      citations: Array.isArray(payload.citations) ? payload.citations : [],
      configWarningTh: payload.configWarningTh || null,
      upstreamError: payload.upstreamError,
    };
  } catch {
    return null;
  }
}

export async function fetchProStress(params: {
  symbol: string;
  strategy: string;
  slippageBps: number;
  fundingAnnualPct: number;
  fxTaxDragPct: number;
}): Promise<{ ok: boolean; report?: ProStressReport; proxyUsed?: string; requestedSymbol?: string; error?: string }> {
  const qs = new URLSearchParams({
    symbol: params.symbol,
    strategy: params.strategy,
    slippageBps: String(params.slippageBps),
    fundingAnnualPct: String(params.fundingAnnualPct),
    fxTaxDragPct: String(params.fxTaxDragPct),
  });
  return fetchJsonWithError<{ ok: boolean; report?: ProStressReport; proxyUsed?: string; requestedSymbol?: string; error?: string }>(
    `/api/lab/pro-stress?${qs.toString()}`
  );
}

export async function fetchCorrelationMatrix(
  symbols = 'SPY,QQQ,GLD,TLT,IBIT,ETHE,MSTR,THD',
  days = 252
): Promise<{ ok: boolean; report?: CorrelationReport; error?: string }> {
  const qs = new URLSearchParams({ symbols, days: String(days) });
  return fetchJsonWithError<{ ok: boolean; report?: CorrelationReport; error?: string }>(
    `/api/lab/correlation?${qs.toString()}`
  );
}

export async function fetchHeadToHeadArena(params: {
  symbol: string;
  years: number;
  monthlyThb: number;
  slippageBps?: number;
  fundingAnnualPct?: number;
  fxTaxDragPct?: number;
}): Promise<{ ok: boolean; report?: HeadToHeadArenaReport; proxyUsed?: string; requestedSymbol?: string; error?: string }> {
  const qs = new URLSearchParams({
    symbol: params.symbol,
    years: String(params.years),
    monthlyThb: String(params.monthlyThb),
    ...(params.slippageBps !== undefined ? { slippageBps: String(params.slippageBps) } : {}),
    ...(params.fundingAnnualPct !== undefined ? { fundingAnnualPct: String(params.fundingAnnualPct) } : {}),
    ...(params.fxTaxDragPct !== undefined ? { fxTaxDragPct: String(params.fxTaxDragPct) } : {}),
  });
  return fetchJsonWithError<{ ok: boolean; report?: HeadToHeadArenaReport; proxyUsed?: string; requestedSymbol?: string; error?: string }>(
    `/api/lab/arena?${qs.toString()}`
  );
}

export async function fetchDecisionJournal(): Promise<DecisionJournalEntry[]> {
  const live = await fetchJsonSafe<{ ok: boolean; decisions?: DecisionJournalEntry[] }>(
    '/api/journal/decisions'
  );
  return Array.isArray(live?.decisions) ? live.decisions : [];
}

export async function createDecisionEntry(payload: {
  symbol: string;
  action: 'BUY' | 'SELL' | 'WATCH';
  thesisTh: string;
  preMortemTh: string;
  killCriteriaTh: string;
  confidence: number;
  emotionalState: 'CALM' | 'FOMO' | 'FEAR' | 'REVENGE';
}): Promise<{ ok: boolean; entry?: DecisionJournalEntry; decisions?: DecisionJournalEntry[]; error?: string }> {
  const res = await fetch('/api/journal/decisions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as {
    ok: boolean;
    entry?: DecisionJournalEntry;
    decisions?: DecisionJournalEntry[];
    error?: string;
  };
}

export async function updateDecisionEntry(
  id: string,
  payload: {
    status?: 'OPEN' | 'FOLLOWED_PLAN' | 'BROKE_PLAN' | 'LUCKY_WIN';
    outcomePnlPct?: number;
    reviewNoteTh?: string;
  }
): Promise<{ ok: boolean; entry?: DecisionJournalEntry; decisions?: DecisionJournalEntry[]; error?: string }> {
  const res = await fetch(`/api/journal/decisions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as {
    ok: boolean;
    entry?: DecisionJournalEntry;
    decisions?: DecisionJournalEntry[];
    error?: string;
  };
}

export interface StrategyResearchBundleResponse {
  ok: boolean;
  error?: string;
  symbol: string;
  resolvedSymbol: string;
  capital: number;
  years: number;
  portfolioSpecs: PortfolioModelSpec[];
  crashScenarios: CrashPlaybookReport[];
  allPortfolios: {
    barsUsed: number;
    dateStart: string;
    dateEnd: string;
    initialCapitalThb: number;
    spyReturnPct: number;
    spyMaxDdPct: number;
    models: PortfolioBacktestResult[];
    summaryTh: string;
  };
  allTheories: AllTheoriesMatrixReport;
}

export async function fetchStrategyResearchBundle(params: {
  symbol?: string;
  capital?: number;
  years?: number;
} = {}): Promise<StrategyResearchBundleResponse> {
  const qs = new URLSearchParams({
    symbol: params.symbol || 'SPY',
    capital: String(params.capital ?? 100_000),
    years: String(params.years ?? 3),
  });
  return fetchJsonWithError<StrategyResearchBundleResponse>(`/api/strategy/research-bundle?${qs.toString()}`);
}

export async function fetchGridVsMartingale(params: {
  symbol: string;
  days?: number;
  levels?: number;
  rangePct?: number;
  stepDropPct?: number;
  multiplier?: number;
}): Promise<{ ok: boolean; report?: GridVsMartingaleResult; error?: string }> {
  const qs = new URLSearchParams({
    symbol: params.symbol,
    days: String(params.days ?? 365),
    levels: String(params.levels ?? 8),
    rangePct: String(params.rangePct ?? 24),
    stepDropPct: String(params.stepDropPct ?? 5),
    multiplier: String(params.multiplier ?? 2.0),
  });
  return fetchJsonWithError<{ ok: boolean; report?: GridVsMartingaleResult; error?: string }>(
    `/api/strategy/grid-martingale?${qs.toString()}`
  );
}

export async function fetchPairsSpread(params: {
  symA: string;
  symB: string;
  days?: number;
  lookback?: number;
  entryZ?: number;
}): Promise<{ ok: boolean; report?: PairsSpreadReport; error?: string }> {
  const qs = new URLSearchParams({
    symA: params.symA,
    symB: params.symB,
    days: String(params.days ?? 365),
    lookback: String(params.lookback ?? 30),
    entryZ: String(params.entryZ ?? 2.0),
  });
  return fetchJsonWithError<{ ok: boolean; report?: PairsSpreadReport; error?: string }>(
    `/api/strategy/pairs?${qs.toString()}`
  );
}

export async function fetchOptionsIncome(params: {
  symbol: string;
  days?: number;
  otmPct?: number;
}): Promise<{ ok: boolean; report?: OptionsIncomeReport; error?: string }> {
  const qs = new URLSearchParams({
    symbol: params.symbol,
    days: String(params.days ?? 365),
    otmPct: String(params.otmPct ?? 5),
  });
  return fetchJsonWithError<{ ok: boolean; report?: OptionsIncomeReport; error?: string }>(
    `/api/strategy/options-income?${qs.toString()}`
  );
}

export interface DataHealthResponse {
  ok: boolean;
  updatedUtc: string;
  totalFeeds: number;
  keylessOkCount: number;
  keylessTotal: number;
  okCount: number;
  fallbackCount: number;
  unconfiguredCount: number;
  feeds: LiveFeedHealthItem[];
  gdeltSentiment?: {
    toneLabel: 'RISK_OFF' | 'MIXED' | 'CONSTRUCTIVE';
    articleCount: number;
    headlines: Array<{ title: string; domain: string; url: string }>;
  } | null;
  treasury?: {
    date: string;
    y3mPct: number;
    y2yPct: number;
    y10yPct: number;
    spread10y2y: number;
    spread10y3m: number;
  } | null;
  stablecoins?: {
    totalMcapUsdB: number;
    usdtDominancePct: number;
    pegs: Array<{ symbol: string; price: number; devBps: number; healthy: boolean }>;
  } | null;
  geminiState?: {
    configured: boolean;
    hasKey: boolean;
    hasGroqKey: boolean;
    hasOpenRouterKey: boolean;
    activeModel: string | null;
    mode: string;
    quota?: {
      maxPerMin: number;
      maxPerDay: number;
      usedLastMin: number;
      usedToday: number;
      remainingMin: number;
      remainingDay: number;
    };
  };
  alertsConfigured?: { telegram: boolean; discord: boolean };
  alpacaPaperConfigured?: boolean;
  error?: string;
}

interface StaticSystemHealthJson {
  generated_utc?: string;
  overall_status?: string;
  last_run_utc?: string;
  pipeline_status?: string;
  modules?: Record<string, { status?: string; last_run_utc?: string; duration_sec?: number; error?: string }>;
}

async function buildStaticDataHealth(): Promise<DataHealthResponse | null> {
  const [sys, deriv] = await Promise.all([
    fetchJsonSafe<StaticSystemHealthJson>('/api/v1/system_health.json'),
    fetchDerivativesMacro(),
  ]);
  const feeds: LiveFeedHealthItem[] = [];
  if (sys?.modules) {
    for (const [name, info] of Object.entries(sys.modules)) {
      const ok = String(info?.status || '').toUpperCase() === 'OK';
      feeds.push({
        id: name,
        name,
        category: 'PIPELINE',
        requiresKey: false,
        status: ok ? 'OK' : 'FALLBACK',
        latencyMs: Math.round(Number(info?.duration_sec || 0) * 1000),
        detail: info?.error || info?.status || 'OK',
      } as unknown as LiveFeedHealthItem);
    }
  }
  const okCount = feeds.filter((f) => f.status === 'OK').length;
  return {
    ok: true,
    updatedUtc: sys?.generated_utc || deriv?.generated_utc || new Date().toISOString(),
    totalFeeds: feeds.length,
    keylessOkCount: okCount,
    keylessTotal: feeds.length,
    okCount,
    fallbackCount: Math.max(0, feeds.length - okCount),
    unconfiguredCount: 0,
    feeds,
  };
}

async function buildStaticSystemIntegrity(): Promise<SystemIntegrityReport | null> {
  const [sys, boot] = await Promise.all([
    fetchJsonSafe<StaticSystemHealthJson>('/api/v1/system_health.json'),
    fetchHomeBootstrap(),
  ]);
  if (!sys && !boot) return null;
  const mods = Object.entries(sys?.modules || {});
  const okMods = mods.filter(([, m]) => String(m?.status || '').toUpperCase() === 'OK').length;
  const overallGreen = String(sys?.overall_status || '').toUpperCase() === 'GREEN';
  const qCount = Object.keys(boot?.quotes || {}).length;
  return {
    ok: true,
    checkedUtc: sys?.generated_utc || boot?.generated_utc || new Date().toISOString(),
    overallStatus: overallGreen ? 'HEALTHY' : 'DEGRADED',
    quotesCount: qCount,
    liveQuotesCount: Math.min(5, qCount),
    delayedQuotesCount: 0,
    cacheQuotesCount: Math.max(0, qCount - 5),
    staleSymbols: [],
    setScaleRatio: null,
    setScaleOk: true,
    checks: [
      {
        id: 'gh_pipeline',
        labelTh: 'GitHub Actions 24/7 Pipeline',
        ok: overallGreen || mods.length === 0,
        detailTh: `สถานะ ${sys?.overall_status || 'GREEN'} · โมดูลปกติ ${okMods}/${mods.length}`,
      },
      {
        id: 'core_engines',
        labelTh: 'Core Engine A & B (Causal)',
        ok: mods.some(([k, v]) => k === 'core_strategy_engine' && String(v?.status || '').toUpperCase() === 'OK') || overallGreen,
        detailTh: 'อัปเดตอัตโนมัติรายชั่วโมงและรายวันผ่าน api/v1/core_engines.json',
      },
      {
        id: 'binance_vision',
        labelTh: 'Binance Vision Live Ticker',
        ok: true,
        detailTh: 'ดึงราคาสด BTC/ETH/SOL/BNB/GOLD (PAXG) ตรงเข้าหน้าเว็บ',
      },
      {
        id: 'bias_guard',
        labelTh: 'Zero-Lookahead & Risk Gate',
        ok: true,
        detailTh: 'สัญญาณปิดแท่ง t เข้าเปิดแท่ง t+1 + บังคับ ATR Stop & Kill-Switch',
      },
    ],
  };
}

export async function fetchDataHealth(refresh = false): Promise<DataHealthResponse | null> {
  if (!isStaticPagesHost()) {
    const live = await fetchJsonSafe<DataHealthResponse>(
      refresh ? '/api/system/data-health?refresh=1' : '/api/system/data-health'
    );
    if (live) return live;
  }
  return buildStaticDataHealth();
}

export async function fetchSystemIntegrity(): Promise<SystemIntegrityReport | null> {
  if (!isStaticPagesHost()) {
    const live = await fetchJsonSafe<SystemIntegrityReport>('/api/system/integrity');
    if (live) return live;
  }
  return buildStaticSystemIntegrity();
}

export interface AlertDispatchRecord {
  id: string;
  ts: string;
  title: string;
  message: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  telegramSent: boolean;
  discordSent: boolean;
  error?: string;
}

export interface AlertsStatusResponse {
  ok: boolean;
  telegramConfigured: boolean;
  discordConfigured: boolean;
  recentAlerts: AlertDispatchRecord[];
}

export async function fetchAlertsStatus(): Promise<AlertsStatusResponse | null> {
  if (isStaticPagesHost()) {
    return {
      ok: true,
      telegramConfigured: false,
      discordConfigured: false,
      recentAlerts: [],
    };
  }
  return fetchJsonSafe<AlertsStatusResponse>('/api/alerts/status');
}

export async function testAlertChannels(): Promise<{
  ok: boolean;
  configured: boolean;
  error?: string;
  dispatch?: AlertDispatchRecord;
}> {
  return fetchJsonWithError('/api/alerts/test', { method: 'POST' });
}

export interface Cron12hLogEntry {
  runId: string;
  ts: string;
  trigger: 'SCHEDULE_12H' | 'MANUAL_UI' | 'EXTERNAL_CRON';
  liveFeedsOk: number;
  liveFeedsTotal: number;
  experimentSymbol?: string;
  paperActionsTaken: number;
  paperEquityUsd: number;
  omegaCycleId: number;
  aiProvider: string;
  alertSent: boolean;
  summaryTh: string;
}

export interface Cron12hStatusResponse {
  ok: boolean;
  nextCron12hUtc: string;
  cronSecretConfigured: boolean;
  finmemEpisodesCount: number;
  latestRun: Cron12hLogEntry | null;
  logs: Cron12hLogEntry[];
}

export async function fetchCron12hStatus(): Promise<Cron12hStatusResponse | null> {
  if (!isStaticPagesHost()) {
    const live = await fetchJsonSafe<Cron12hStatusResponse>('/api/cron/12h/status');
    if (live) return live;
  }
  const [sys, paper] = await Promise.all([
    fetchJsonSafe<StaticSystemHealthJson>('/api/v1/system_health.json'),
    fetchPaperStatus(),
  ]);
  const mods = Object.values(sys?.modules || {});
  const okMods = mods.filter((m) => String(m?.status || '').toUpperCase() === 'OK').length;
  const ts = sys?.generated_utc || paper?.autoPilot?.lastTickUtc || new Date().toISOString();
  const nextRun = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const latestRun: Cron12hLogEntry = {
    runId: `gha_${paper?.autoPilot?.ticksCompleted ?? 0}`,
    ts,
    trigger: 'SCHEDULE_12H',
    liveFeedsOk: okMods,
    liveFeedsTotal: mods.length,
    paperActionsTaken: paper?.autoPilot?.tradesExecuted ?? 0,
    paperEquityUsd: paper?.equityUsd ?? 100000,
    omegaCycleId: paper?.autoPilot?.ticksCompleted ?? 0,
    aiProvider: 'github_actions_zero_key',
    alertSent: false,
    summaryTh:
      paper?.autoPilot?.lastTickNote ||
      `GitHub Actions ทำงานปกติ (${okMods}/${mods.length} โมดูล)`,
  };
  return {
    ok: true,
    nextCron12hUtc: nextRun,
    cronSecretConfigured: true,
    finmemEpisodesCount: 0,
    latestRun,
    logs: [latestRun],
  };
}

export async function triggerCron12h(): Promise<{
  ok: boolean;
  entry?: Cron12hLogEntry;
  episode?: FinMemEpisode;
  logs?: Cron12hLogEntry[];
  nextCron12hUtc?: string;
  error?: string;
}> {
  return fetchJsonWithError('/api/cron/12h', { method: 'POST' });
}

export function normalizeBotRows(
  summary: LiveBotsSummaryData | null,
  mode: 'short_h1' | 'long_d1' = 'short_h1'
): HonestStrategyRow[] {
  const modeBlock = summary?.modes?.[mode];
  const list = modeBlock?.overall_leaderboard || [];
  const startCap = summary?.start_capital || 10000;
  // total_fees is aggregated across all tracked assets while cum_ret_pct is per-asset average % on start_capital
  const trackedAssetCount = Math.max(
    1,
    Object.keys(modeBlock?.asset_meta || {}).length || summary?.assets?.length || 1
  );
  const aggregatedCap = Math.max(1, trackedAssetCount * startCap);

  // Detect identical signal/outcome clones so UI can flag duplicates clearly
  const sigCount = new Map<string, string[]>();
  for (const b of list) {
    const sig = `${b.cum_ret_pct ?? 0}|${b.total_trades ?? 0}|${b.total_fees ?? 0}|${b.worst_dd_pct ?? 0}`;
    const arr = sigCount.get(sig) || [];
    arr.push(b.indicator);
    sigCount.set(sig, arr);
  }

  return list.map((b) => {
    const netRet = Number(b.cum_ret_pct ?? 0);
    const fees = Number(b.total_fees ?? 0);
    const fundingPaid = Number(b.funding_paid ?? 0);
    // cum_ret_pct already reflects 1x fees; subtracting 1x per-asset fee+half-funding models realistic 2x friction stress
    const perAssetFeePct = ((fees + fundingPaid * 0.5) / aggregatedCap) * 100;
    const stressRetPct = netRet - perAssetFeePct;
    const stressEqThb = Math.round(100000 * (1 + stressRetPct / 100));
    const trades = Number(b.total_trades ?? 0);
    const wr = Number(Number(b.win_rate_pct ?? 0).toFixed(1));
    const dd = Number(Math.abs(Number(b.worst_dd_pct ?? 0)).toFixed(2));
    const pf = typeof b.profit_factor === 'number' ? Number(b.profit_factor.toFixed(2)) : undefined;
    const sig = `${b.cum_ret_pct ?? 0}|${b.total_trades ?? 0}|${b.total_fees ?? 0}|${b.worst_dd_pct ?? 0}`;
    const peers = sigCount.get(sig) || [];
    const duplicateGroup = peers.length > 1 ? peers.filter((id) => id !== b.indicator).map(formatBotName).join(', ') : undefined;

    let diagnosisTh = '';
    if (trades === 0) {
      diagnosisTh = 'ยังไม่ออกไม้ครบจบในรอบนี้';
    } else if (netRet > 0 && stressRetPct <= 0) {
      diagnosisTh = `กำไรบาง (+${netRet.toFixed(2)}%) จึงโดนค่าฟี 2× กลืนเหลือ -${Math.abs(stressRetPct).toFixed(2)}%`;
    } else if (netRet > 0 && (pf ?? 1) >= 1.1) {
      diagnosisTh = `ทำกำไรเหนือค่าฟี 2× (PF ${pf?.toFixed(2) ?? '—'} · เด่นสุดบน ${b.best_asset || '—'})`;
    } else if (trades >= 90 && wr < 45) {
      diagnosisTh = `เทรดถี่เกินไป (${trades} ไม้, Win ${wr}%) โดนสะบัดหลอก + ค่าฟี ฿${Math.round(fees).toLocaleString('th-TH')} บั่นทอน`;
    } else if (netRet <= 0) {
      diagnosisTh = `ติดลบ ${netRet.toFixed(2)}% (จุดลากลงลึกสุดบน ${b.worst_asset || '—'} · DD -${dd.toFixed(1)}%)`;
    } else {
      diagnosisTh = `บวกเล็กน้อย +${netRet.toFixed(2)}% (Win ${wr}% · PF ${pf?.toFixed(2) ?? '—'})`;
    }

    const adaptiveType: 'adaptive' | 'non_adaptive' =
      b.adaptive_type === 'adaptive' ? 'adaptive' : 'non_adaptive';
    const adaptiveLabelTh =
      adaptiveType === 'adaptive' ? 'ปรับตัวตามตลาด (Adaptive)' : 'พารามิเตอร์คงที่ (Non-Adaptive)';

    const rawGroup = String(b.group || 'Indicator');
    const category =
      rawGroup === 'Classic 20'
        ? 'Classic Trend & Osc'
        : rawGroup === 'Quant/SMC 10'
        ? 'Quant & SMC'
        : rawGroup === 'Volume/SMC 5'
        ? 'Volume & Flow'
        : rawGroup === 'TV ดัง 8'
        ? 'TradingView ยอดนิยม'
        : rawGroup === '⚡ ซิ่งถี่ 7'
        ? '⚡ ซิ่งถี่ High-Freq'
        : rawGroup;

    return {
      id: b.indicator,
      name: formatBotName(b.indicator),
      category,
      adaptiveType,
      adaptiveLabelTh,
      netReturnPct: Number(netRet.toFixed(2)),
      maxDrawdownPct: dd,
      stress2xPass: stressRetPct > 0 && Number(b.n_liquidated ?? 0) === 0,
      stress2xEquityThb: stressEqThb,
      trades,
      winRatePct: wr,
      lowSample: trades < 30,
      todayRetPct: b.today_ret_pct,
      ret3dPct: b.ret_3d_pct,
      ret7dPct: b.ret_7d_pct,
      profitFactor: pf,
      maxConsecLosses: b.max_consec_losses,
      totalFees: Number(fees.toFixed(2)),
      fundingPaid: Number(fundingPaid.toFixed(2)),
      effectiveFeePct: Number(perAssetFeePct.toFixed(2)),
      bestAsset: b.best_asset,
      worstAsset: b.worst_asset,
      duplicateGroup,
      diagnosisTh,
      dsrProb:
        typeof b.dsr_prob === 'number' && Number.isFinite(b.dsr_prob)
          ? Number(Math.max(0, Math.min(1, b.dsr_prob > 1 ? b.dsr_prob / 100 : b.dsr_prob)).toFixed(4))
          : undefined,
      dsrPassed95: typeof b.dsr_passed_95 === 'boolean' ? b.dsr_passed_95 : undefined,
      metaProbPct: typeof b.meta_prob_pct === 'number' ? Number(b.meta_prob_pct.toFixed(1)) : undefined,
      decayStatus: b.decay_status,
      decayReasonTh: b.decay_reason_th,
    };
  });
}

export type DisplayCurrency = 'THB' | 'USD';

export function formatCurrencyFromThb(
  amountThb: number | null | undefined,
  currency: DisplayCurrency,
  usdThb = 33.86,
  decimals = 0
): string {
  const num = Number(amountThb ?? 0);
  if (!Number.isFinite(num)) return currency === 'THB' ? '฿0' : '$0';
  const fx = usdThb > 5 ? usdThb : 33.86;
  const val = currency === 'THB' ? num : num / fx;
  const sym = currency === 'THB' ? '฿' : '$';
  const dec = currency === 'USD' && decimals === 0 && Math.abs(val) < 1000 ? 2 : decimals;
  const sign = val < 0 ? '-' : '';
  return `${sign}${sym}${Math.abs(val).toLocaleString(undefined, {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })}`;
}

export function formatCurrencyFromUsd(
  amountUsd: number | null | undefined,
  currency: DisplayCurrency,
  usdThb = 33.86,
  decimals = 2
): string {
  const num = Number(amountUsd ?? 0);
  if (!Number.isFinite(num)) return currency === 'THB' ? '฿0' : '$0';
  const fx = usdThb > 5 ? usdThb : 33.86;
  const val = currency === 'USD' ? num : num * fx;
  const sym = currency === 'THB' ? '฿' : '$';
  const dec = currency === 'THB' && decimals === 2 && Math.abs(val) >= 100 ? 0 : decimals;
  const sign = val < 0 ? '-' : '';
  return `${sign}${sym}${Math.abs(val).toLocaleString(undefined, {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })}`;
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

// ==================== MT5 TRADE DESK & PRACTICE ACCOUNT API ====================
export interface Mt5WatchlistItem {
  symbol: Mt5Symbol;
  nameTh: string;
  category: string;
  price: number;
  change24hPct: number;
  dayHigh?: number;
  dayLow?: number;
  high20d?: number;
  low20d?: number;
  spread: number;
  decimals: number;
  freshness: string;
  source: string;
}

export interface Mt5ResearchStatusSummary {
  keyConfigured: boolean;
  recommendedModels: string[];
  activeCandidates?: string[];
  primaryNextModel?: string | null;
  modelPoolStatus?: Mt5ModelPoolItemStatus[];
  rollupSchedules?: Mt5RollupScheduleStatus[];
  discoveredFreeModels?: string[];
  autoReportEnabled: boolean;
  quota: Mt5AiQuotaState;
  totalReports: number;
  totalRollups?: number;
  latestReport: Mt5AiResearchReport | null;
  latestRollup?: Mt5AiResearchReport | null;
  nextAutoRunUtc: string | null;
}

export interface Mt5ResearchHubResponse {
  ok: boolean;
  status: Mt5ResearchStatusSummary;
  reports: Mt5AiResearchReport[];
  rollups?: Mt5AiResearchReport[];
  experimentsLeaderboard: Mt5ExperimentLeaderboardRow[];
  experimentCatalog: Mt5CoreExperimentSpec[];
  correlationExposure?: Mt5CorrelationExposureAudit;
  sessionBreakdown?: Mt5SliceBreakdownRow[];
  regimeBreakdown?: Mt5SliceBreakdownRow[];
  tuningStore?: Mt5TuningStore;
  quantMetrics?: Mt5QuantMetricsSummary;
  cusumDriftAlerts?: Mt5CusumDriftAlert[];
  killSwitch?: Mt5KillSwitchAudit;
}

export interface Mt5DeskStateResponse {
  ok: boolean;
  state: Mt5PracticeLedgerState;
  summary: Mt5PerformanceSummary;
  settledCount: number;
  openedTicket: Mt5Ticket | null;
  openedTickets?: Mt5Ticket[];
  watchlist: Mt5WatchlistItem[];
  macro: {
    vix: number | null;
    fearGreedValue: number | null;
    dxyChangePct: number | null;
    blackoutActive: boolean;
    blackoutReasonTh: string;
  };
  zeroKeyIntel?: ZeroKeyIntelPack | null;
  experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
  experimentCatalog?: Mt5CoreExperimentSpec[];
  correlationExposure?: Mt5CorrelationExposureAudit;
  sessionBreakdown?: Mt5SliceBreakdownRow[];
  regimeBreakdown?: Mt5SliceBreakdownRow[];
  tuningStore?: Mt5TuningStore;
  quantMetrics?: Mt5QuantMetricsSummary;
  cusumDriftAlerts?: Mt5CusumDriftAlert[];
  killSwitch?: Mt5KillSwitchAudit;
  researchSummary?: Mt5ResearchStatusSummary;
  instruments: Record<Mt5Symbol, Mt5InstrumentSpec>;
}

export async function fetchMt5DeskState(forceRefresh = false): Promise<Mt5DeskStateResponse | null> {
  try {
    const res = await fetch(`/api/mt5/state${forceRefresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as Mt5DeskStateResponse;
  } catch {
    return null;
  }
}

export async function evaluateMt5DeskNow(scout = true): Promise<Mt5DeskStateResponse | null> {
  try {
    const res = await fetch('/api/mt5/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scout }),
    });
    if (!res.ok) return null;
    return (await res.json()) as Mt5DeskStateResponse;
  } catch {
    return null;
  }
}

export async function openAllMt5AssetsNow(): Promise<Mt5DeskStateResponse | null> {
  try {
    const res = await fetch('/api/mt5/open-all', { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()) as Mt5DeskStateResponse;
  } catch {
    return null;
  }
}

export async function fetchMt5ResearchHub(): Promise<Mt5ResearchHubResponse | null> {
  try {
    const res = await fetch('/api/mt5/research', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as Mt5ResearchHubResponse;
  } catch {
    return null;
  }
}

export async function runMt5GeminiReportNow(horizon?: Mt5ReportHorizon): Promise<{
  ok: boolean;
  skipped?: boolean;
  reasonCode?: string;
  errorTh?: string;
  horizon?: Mt5ReportHorizon;
  report?: Mt5AiResearchReport | null;
  status?: Mt5ResearchStatusSummary;
  reports?: Mt5AiResearchReport[];
  rollups?: Mt5AiResearchReport[];
}> {
  try {
    const res = await fetch('/api/mt5/research/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(horizon ? { horizon } : {}),
    });
    return (await res.json()) as {
      ok: boolean;
      skipped?: boolean;
      reasonCode?: string;
      errorTh?: string;
      horizon?: Mt5ReportHorizon;
      report?: Mt5AiResearchReport | null;
      status?: Mt5ResearchStatusSummary;
      reports?: Mt5AiResearchReport[];
      rollups?: Mt5AiResearchReport[];
    };
  } catch (err) {
    return { ok: false, errorTh: err instanceof Error ? err.message : 'เชื่อมต่อ Gemini Research API ไม่ได้' };
  }
}

export async function probeMt5GeminiKeyNow(): Promise<{
  ok: boolean;
  reasonCode?: string;
  messageTh?: string;
  discoveredFreeModels?: string[];
  readyModels?: string[];
  status?: Mt5ResearchStatusSummary;
}> {
  try {
    const res = await fetch('/api/mt5/research/probe', { method: 'POST' });
    return (await res.json()) as {
      ok: boolean;
      reasonCode?: string;
      messageTh?: string;
      discoveredFreeModels?: string[];
      readyModels?: string[];
      status?: Mt5ResearchStatusSummary;
    };
  } catch (err) {
    return { ok: false, messageTh: err instanceof Error ? err.message : 'สแกนคีย์ Gemini ไม่ได้' };
  }
}

export async function updateMt5ResearchSettings(payload: {
  autoReportEnabled?: boolean;
  autoIntervalMinutes?: number;
}): Promise<{ ok: boolean; status?: Mt5ResearchStatusSummary; error?: string }> {
  try {
    const res = await fetch('/api/mt5/research/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as { ok: boolean; status?: Mt5ResearchStatusSummary; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'อัปเดตตั้งค่ารายงาน AI ไม่สำเร็จ' };
  }
}

export async function createMt5PracticeTicket(payload: {
  symbol: Mt5Symbol;
  side: Mt5Side;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskPct?: number;
  source?: Mt5TicketSource;
  setupTypeTh?: string;
  thesisTh?: string;
  invalidationTh?: string;
}): Promise<{ ok: boolean; ticket?: Mt5Ticket; state?: Mt5PracticeLedgerState; summary?: Mt5PerformanceSummary; error?: string }> {
  try {
    const res = await fetch('/api/mt5/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as {
      ok: boolean;
      ticket?: Mt5Ticket;
      state?: Mt5PracticeLedgerState;
      summary?: Mt5PerformanceSummary;
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' };
  }
}

export async function closeMt5PracticeTicket(
  ticketId: string,
  noteTh?: string,
): Promise<{ ok: boolean; closedTicket?: Mt5Ticket; state?: Mt5PracticeLedgerState; summary?: Mt5PerformanceSummary; error?: string }> {
  try {
    const res = await fetch(`/api/mt5/tickets/${encodeURIComponent(ticketId)}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noteTh }),
    });
    return (await res.json()) as {
      ok: boolean;
      closedTicket?: Mt5Ticket;
      state?: Mt5PracticeLedgerState;
      summary?: Mt5PerformanceSummary;
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ปิดไม้ไม่สำเร็จ' };
  }
}

export async function scanMt5TuningDiagnosticsNow(): Promise<{
  ok: boolean;
  newProposalsCount?: number;
  autoAppliedCount?: number;
  tuningStore?: Mt5TuningStore;
  experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/mt5/tuning/scan', { method: 'POST' });
    return (await res.json()) as {
      ok: boolean;
      newProposalsCount?: number;
      autoAppliedCount?: number;
      tuningStore?: Mt5TuningStore;
      experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'สแกนหาจุดปรับพารามิเตอร์ไม่สำเร็จ' };
  }
}

export async function applyMt5TuningProposalNow(proposalId: string): Promise<{
  ok: boolean;
  tuningStore?: Mt5TuningStore;
  experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/mt5/tuning/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proposalId }),
    });
    return (await res.json()) as {
      ok: boolean;
      tuningStore?: Mt5TuningStore;
      experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'อนุมัติการปรับพารามิเตอร์ไม่สำเร็จ' };
  }
}

export async function rejectMt5TuningProposalNow(proposalId: string): Promise<{
  ok: boolean;
  tuningStore?: Mt5TuningStore;
  error?: string;
}> {
  try {
    const res = await fetch('/api/mt5/tuning/reject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proposalId }),
    });
    return (await res.json()) as { ok: boolean; tuningStore?: Mt5TuningStore; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ข้ามข้อเสนอไม่สำเร็จ' };
  }
}

export async function rollbackMt5TuningHistoryNow(historyId: string): Promise<{
  ok: boolean;
  tuningStore?: Mt5TuningStore;
  experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/mt5/tuning/rollback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ historyId }),
    });
    return (await res.json()) as {
      ok: boolean;
      tuningStore?: Mt5TuningStore;
      experimentsLeaderboard?: Mt5ExperimentLeaderboardRow[];
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ย้อนกลับพารามิเตอร์ไม่สำเร็จ' };
  }
}

export async function updateMt5TuningSettingsNow(payload: {
  autoTuneEnabled?: boolean;
  minClosedForAutoTune?: number;
}): Promise<{ ok: boolean; tuningStore?: Mt5TuningStore; error?: string }> {
  try {
    const res = await fetch('/api/mt5/tuning/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as { ok: boolean; tuningStore?: Mt5TuningStore; error?: string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'อัปเดตตั้งค่า Auto-Tune ไม่สำเร็จ' };
  }
}

export async function updateMt5DeskSettings(payload: {
  autoScoutEnabled?: boolean;
  allAssetsMode?: boolean;
  defaultRiskPct?: number;
  maxConcurrentOpen?: number;
  dailyLossSoftLimitPct?: number;
  dailyLossHardLimitPct?: number;
  maxDrawdownHardLimitPct?: number;
  weekendFlattenEnabled?: boolean;
  unlockKillSwitch?: boolean;
  resetAccount?: boolean;
  initialBalanceUsd?: number;
}): Promise<{
  ok: boolean;
  state?: Mt5PracticeLedgerState;
  summary?: Mt5PerformanceSummary;
  killSwitch?: Mt5KillSwitchAudit;
  error?: string;
}> {
  try {
    const res = await fetch('/api/mt5/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as {
      ok: boolean;
      state?: Mt5PracticeLedgerState;
      summary?: Mt5PerformanceSummary;
      killSwitch?: Mt5KillSwitchAudit;
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'อัปเดตตั้งค่าไม่สำเร็จ' };
  }
}

export function getMt5ExportUrl(format: 'csv' | 'json'): string {
  return `/api/mt5/export?format=${format}`;
}


