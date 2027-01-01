import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { buildPlainThaiStockBrief } from '../lib/experimentEngine';
import type { ScamAuditResult } from '../lib/quantCore';
import {
  fetchDataHealth,
  formatCurrencyFromThb,
  formatCurrencyFromUsd,
  formatThaiDateTime,
  verifyEvmToken,
  verifyScamText,
  type DataHealthResponse,
  type DerivativesMacroData,
  type DisplayCurrency,
  type HomeBootstrapData,
  type InstitutionalQuantData,
  type InvestmentHubData,
  type ScreenerStructureData,
  type StockDetailRaw,
  type TokenSecurityResult,
} from '../lib/apiClient';
import { AlphaVaultPanel } from './AlphaVaultPanel';
import { ChartToolsView, DerivativesMacroSection } from './ChartToolsView';
import { DetailPageBar } from './DetailPageBar';
import { ForensicsThaiPanel } from './ForensicsThaiPanel';
import { GuruLensesPanel } from './GuruLensesPanel';

export type MarketSubTab = 'chart_flow' | 'stocks_forensics' | 'safety_news' | 'derivatives_vault';

interface MarketResearchViewProps {
  hub: InvestmentHubData | null;
  bootstrap: HomeBootstrapData | null;
  institutional: InstitutionalQuantData | null;
  derivativesMacro: DerivativesMacroData | null;
  screener: ScreenerStructureData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  sectionMode?: 'all' | 'charts' | 'research';
  lockedTab?: MarketSubTab;
  initialSymbol?: string;
  initialSubTab?: MarketSubTab;
  onSubTabChange?: (sub: MarketSubTab) => void;
  onSelectSymbol?: (symbol: string) => void;
}

export const MarketResearchView: React.FC<MarketResearchViewProps> = ({
  hub,
  bootstrap,
  institutional,
  derivativesMacro,
  screener,
  currency = 'THB',
  usdThb = 33.86,
  sectionMode = 'all',
  lockedTab,
  initialSymbol = 'BTC',
  initialSubTab,
  onSubTabChange,
  onSelectSymbol,
}) => {
  const defaultTab: MarketSubTab = lockedTab || (sectionMode === 'research' ? 'stocks_forensics' : 'chart_flow');
  const [subTab, setSubTab] = useState<MarketSubTab>(lockedTab || initialSubTab || defaultTab);
  const [chartSymbol, setChartSymbol] = useState<string>(initialSymbol || 'BTC');
  const [dataHealth, setDataHealth] = useState<DataHealthResponse | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

  useEffect(() => {
    if (lockedTab) {
      setSubTab(lockedTab);
    } else if (initialSubTab) {
      setSubTab(initialSubTab);
    } else if (sectionMode === 'research' && subTab !== 'stocks_forensics' && subTab !== 'safety_news') {
      setSubTab('stocks_forensics');
    } else if (sectionMode === 'charts' && subTab !== 'chart_flow' && subTab !== 'derivatives_vault') {
      setSubTab('chart_flow');
    }
  }, [lockedTab, initialSubTab, sectionMode]);

  useEffect(() => {
    if (initialSymbol) setChartSymbol(initialSymbol);
  }, [initialSymbol]);

  useEffect(() => {
    if (subTab !== 'derivatives_vault' || dataHealth) return;
    let active = true;
    void fetchDataHealth(false).then((res) => {
      if (active && res) setDataHealth(res);
    });
    return () => {
      active = false;
    };
  }, [subTab, dataHealth]);

  function selectSubTab(next: MarketSubTab) {
    setSubTab(next);
    onSubTabChange?.(next);
  }

  function inspectSymbolInChart(sym: string) {
    setChartSymbol(sym);
    onSelectSymbol?.(sym);
    selectSubTab('chart_flow');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Stock screener state
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'TH' | 'US' | 'ETF'>('ALL');
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'สูง' | 'ปานกลาง' | 'ต่ำ'>('ALL');
  const [stockSort, setStockSort] = useState<'worst_1y' | 'best_1y' | 'low_52w'>('worst_1y');
  const [selectedStock, setSelectedStock] = useState<StockDetailRaw | null>(null);

  useEffect(() => {
    if (!selectedStock) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedStock(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedStock]);

  const selectedBrief = useMemo(
    () => (selectedStock ? buildPlainThaiStockBrief(selectedStock) : null),
    [selectedStock]
  );

  function openStockDetail(raw: StockDetailRaw | null) {
    setSelectedStock(raw);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const stockBriefs = useMemo(() => {
    const rawList = hub?.stock_fundamentals || [];
    const mapped = rawList.map((raw) => ({
      raw,
      brief: buildPlainThaiStockBrief(raw),
    }));
    const q = search.trim().toLowerCase();
    const filtered = mapped.filter(({ raw, brief }) => {
      if (categoryFilter !== 'ALL') {
        const symUp = brief.symbol.toUpperCase();
        const isThai =
          symUp.endsWith('.BK') ||
          ['SET_TH', 'PTT', 'SCB', 'AOT', 'ADVANC', 'CPALL', 'KBANK', 'DELTA', 'BDMS', 'THD'].includes(symUp) ||
          /ไทย|SET/i.test(brief.sectorTh);
        const isEtf =
          /ดัชนี|ETF|Index|กองทุน|ทองคำ|พันธบัตร/i.test(brief.sectorTh) ||
          ['SPY', 'QQQ', 'DIA', 'IWM', 'GLD', 'TLT', 'IBIT', 'ETHE', 'SCHD', 'VOO', 'VTI'].includes(symUp);
        if (categoryFilter === 'TH' && !isThai) return false;
        if (categoryFilter === 'ETF' && !isEtf) return false;
        if (categoryFilter === 'US' && (isThai || isEtf)) return false;
      }
      if (riskFilter !== 'ALL' && brief.riskLevel !== riskFilter) return false;
      if (!q) return true;
      return (
        brief.symbol.toLowerCase().includes(q) ||
        brief.name.toLowerCase().includes(q) ||
        brief.sectorTh.toLowerCase().includes(q) ||
        (raw.moat_th || '').toLowerCase().includes(q)
      );
    });
    return filtered.sort((a, b) => {
      if (stockSort === 'worst_1y') return Number(a.raw.ret_1y_pct ?? 999) - Number(b.raw.ret_1y_pct ?? 999);
      if (stockSort === 'best_1y') return Number(b.raw.ret_1y_pct ?? -999) - Number(a.raw.ret_1y_pct ?? -999);
      return Number(a.raw.pos_52w_pct ?? 100) - Number(b.raw.pos_52w_pct ?? 100);
    });
  }, [hub?.stock_fundamentals, search, categoryFilter, riskFilter, stockSort]);

  const selectedStockIdx = useMemo(() => {
    if (!selectedStock) return -1;
    return stockBriefs.findIndex((x) => x.raw.symbol === selectedStock.symbol);
  }, [stockBriefs, selectedStock]);

  function stepStock(delta: number) {
    if (!stockBriefs.length || selectedStockIdx < 0) return;
    const nextIdx = (selectedStockIdx + delta + stockBriefs.length) % stockBriefs.length;
    openStockDetail(stockBriefs[nextIdx].raw);
  }

  // Anti-scam & 4-tier news state
  const [scamInput, setScamInput] = useState('');
  const [scamReport, setScamReport] = useState<ScamAuditResult | null>(null);
  const [scamError, setScamError] = useState<string | null>(null);
  const [checkingScam, setCheckingScam] = useState(false);

  const [tokenChain, setTokenChain] = useState('1');
  const [tokenAddr, setTokenAddr] = useState('');
  const [tokenReport, setTokenReport] = useState<TokenSecurityResult | null>(null);
  const [checkingToken, setCheckingToken] = useState(false);

  const [newsTierFilter, setNewsTierFilter] = useState<number>(0);

  const filteredNews = useMemo(() => {
    const list = hub?.news_4tier || [];
    if (newsTierFilter === 0) return list.slice(0, 20);
    return list.filter((n) => n.tier === newsTierFilter).slice(0, 20);
  }, [hub?.news_4tier, newsTierFilter]);

  async function handleScamCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!scamInput.trim() || checkingScam) return;
    setCheckingScam(true);
    setScamError(null);
    try {
      const res = await verifyScamText(scamInput);
      if (!res?.ok) {
        setScamError(res?.error || 'ไม่สามารถตรวจสอบข้อความได้ในขณะนี้');
        setScamReport(null);
      } else {
        setScamReport(res);
      }
    } catch {
      setScamError('การเชื่อมต่อระบบตรวจสอบมิจฉาชีพขัดข้อง');
    } finally {
      setCheckingScam(false);
    }
  }

  async function handleTokenCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenAddr.trim() || checkingToken) return;
    setCheckingToken(true);
    try {
      const res = await verifyEvmToken(tokenChain, tokenAddr.trim());
      setTokenReport(res);
    } catch {
      setTokenReport({ ok: false, error: 'ไม่สามารถเชื่อมต่อ GoPlusLabs ได้ชั่วคราว' });
    } finally {
      setCheckingToken(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            {sectionMode === 'charts'
              ? 'กราฟราคา กระแสเงิน & อนุพันธ์โลก'
              : sectionMode === 'research'
              ? 'คัดหุ้น เลนส์ 6 เซียน งบการเงิน & เช็กโกง'
              : 'หุ้น งบการเงิน กันโกง & กราฟราคา'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {sectionMode === 'charts'
              ? 'กราฟแท่งเทียนพร้อมสัญญาณเทคนิค กระแสเงินหมุนเวียน อนุพันธ์โลก และคลังข้อมูล Alpha Vault'
              : sectionMode === 'research'
              ? 'คัดหุ้นไทย-สหรัฐฯ ผ่านเลนส์ 6 เซียน ตรวจงบการเงิน และสแกนลิงก์หรือโทเคนหลอกลวง'
              : 'กราฟแท่งเทียนจริง · คัดหุ้นเลนส์ 6 เซียน & Forensics · ตรวจมิจฉาชีพ · อนุพันธ์โลก'}
          </p>
        </div>

        {!lockedTab && (
          <div
            role="tablist"
            aria-label="มุมมองห้องหุ้นและกราฟ"
            className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900 md:w-fit"
          >
            {(
              sectionMode === 'charts'
                ? ([
                    { id: 'chart_flow', label: 'กราฟราคา & กระแสเงินตลาด' },
                    { id: 'derivatives_vault', label: 'อนุพันธ์โลก & Alpha Vault' },
                  ] as const)
                : sectionMode === 'research'
                ? ([
                    { id: 'stocks_forensics', label: `คัดหุ้น เลนส์ 6 เซียน & งบ (${hub?.stock_fundamentals?.length ?? 0})` },
                    { id: 'safety_news', label: 'เช็กโกง Anti-Scam & โทเคน' },
                  ] as const)
                : ([
                    { id: 'chart_flow', label: 'กราฟราคา & กระแสเงินตลาด' },
                    { id: 'stocks_forensics', label: `คัดหุ้น เลนส์ 6 เซียน & งบ (${hub?.stock_fundamentals?.length ?? 0})` },
                    { id: 'safety_news', label: 'เช็กโกง Anti-Scam & ข่าว 4 ระดับ' },
                    { id: 'derivatives_vault', label: 'อนุพันธ์โลก & Alpha Vault' },
                  ] as const)
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={subTab === t.id}
                onClick={() => selectSubTab(t.id)}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  subTab === t.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: Real Chart + Sector Rotation + Squeeze Radar (ChartToolsView mounted ONCE) */}
      {subTab === 'chart_flow' && (
        <ChartToolsView
          embeddedTab="chart_radar"
          derivativesMacro={derivativesMacro}
          screener={screener}
          currency={currency}
          usdThb={usdThb}
          initialSymbol={chartSymbol}
          onSymbolChange={(sym) => {
            setChartSymbol(sym);
            onSelectSymbol?.(sym);
          }}
        />
      )}

      {/* TAB 2: DEDICATED FULL STOCK DETAIL PAGE OR CLEAN STOCK BOXES GRID */}
      {subTab === 'stocks_forensics' && selectedStock && selectedBrief && (
        <div className="space-y-5">
          <DetailPageBar
            backLabel="กลับหน้ารวมหุ้น"
            title={`${selectedStock.symbol} · ${selectedStock.name}`}
            subtitle={`${selectedStock.sector_th} · ความเสี่ยง${selectedBrief.riskLevel}`}
            positionLabel={
              selectedStockIdx >= 0 ? `${selectedStockIdx + 1} / ${stockBriefs.length}` : undefined
            }
            onBack={() => openStockDetail(null)}
            onPrev={selectedStockIdx >= 0 ? () => stepStock(-1) : undefined}
            onNext={selectedStockIdx >= 0 ? () => stepStock(1) : undefined}
          />

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 font-mono text-xs tabular-nums dark:bg-slate-950/70 sm:grid-cols-4">
              <div>
                <div className="font-sans text-[11px] text-slate-500">ราคาล่าสุด</div>
                <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selectedBrief.livePrice
                    ? formatCurrencyFromUsd(selectedBrief.livePrice, currency, usdThb, 2)
                    : '—'}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">ผลตอบแทน 1 เดือน</div>
                <div
                  className={`mt-0.5 text-lg font-bold ${
                    selectedBrief.returns.m1.startsWith('+')
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {selectedBrief.returns.m1}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">ผลตอบแทน 1 ปี</div>
                <div
                  className={`mt-0.5 text-lg font-bold ${
                    selectedBrief.returns.y1.startsWith('+')
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {selectedBrief.returns.y1}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">ระดับความเสี่ยง</div>
                <div
                  className={`mt-0.5 text-lg font-bold ${
                    selectedBrief.riskLevel === 'สูง'
                      ? 'text-rose-600 dark:text-rose-400'
                      : selectedBrief.riskLevel === 'ต่ำ'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  เสี่ยง{selectedBrief.riskLevel}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3 text-xs leading-relaxed">
              <div className="rounded-lg bg-slate-50/90 p-3.5 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">1. เกิดอะไรขึ้นตอนนี้?</div>
                <p className="mt-1 text-slate-700 dark:text-slate-300">{selectedBrief.whatHappenedTh}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-emerald-50/60 p-3.5 dark:bg-emerald-950/25">
                  <div className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                    <TrendingUp className="h-3.5 w-3.5" />
                    2. ฝั่งน่าสนใจ (Bull Case)
                  </div>
                  <ul className="mt-1.5 space-y-1 text-slate-700 dark:text-slate-300">
                    {selectedBrief.bullCaseTh.map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg bg-rose-50/60 p-3.5 dark:bg-rose-950/25">
                  <div className="flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                    <TrendingDown className="h-3.5 w-3.5" />
                    3. ความเสี่ยง &amp; จุดขาดทุน (Bear Case)
                  </div>
                  <ul className="mt-1.5 space-y-1 text-slate-700 dark:text-slate-300">
                    {selectedBrief.bearCaseTh.map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50/90 p-3.5 text-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">4. ถูกหรือแพงภาษาคน: </span>
                {selectedBrief.valuationPlainTh}
              </div>
            </div>

            {selectedStock.dca_1y_sim && (
              <div className="mt-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  จำลองออมจริงย้อนหลัง 1 ปี (เดือนละ{' '}
                  {formatCurrencyFromThb(selectedStock.dca_1y_sim.monthly_thb, currency, usdThb)})
                </div>
                <div className="mt-1 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  เงินต้น {formatCurrencyFromThb(selectedStock.dca_1y_sim.total_invested_thb, currency, usdThb)} → มูลค่า{' '}
                  {formatCurrencyFromThb(selectedStock.dca_1y_sim.final_value_thb, currency, usdThb)} (
                  {selectedStock.dca_1y_sim.dca_ret_pct.toFixed(1)}%)
                </div>
              </div>
            )}

            <div className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              ข้อมูลเพื่อประกอบการวิเคราะห์และเปรียบเทียบความเสี่ยงเท่านั้น ไม่ใช่คำแนะนำการซื้อขายหลักทรัพย์
            </div>
          </section>

          <ChartToolsView
            key={selectedStock.symbol}
            embeddedTab="chart_radar"
            derivativesMacro={derivativesMacro}
            screener={screener}
            currency={currency}
            usdThb={usdThb}
            initialSymbol={selectedStock.symbol}
            onSymbolChange={(sym) => {
              setChartSymbol(sym);
              onSelectSymbol?.(sym);
            }}
          />
        </div>
      )}

      {subTab === 'stocks_forensics' && !selectedStock && (
        <div className="space-y-6">
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ค้นหาหุ้น เช่น NVDA, AAPL, ชิป, ธนาคาร"
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex max-w-full flex-wrap items-center gap-2 text-xs">
                <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: 'ALL', label: 'ทุกหมวด' },
                      { id: 'US', label: 'หุ้นสหรัฐฯ' },
                      { id: 'TH', label: 'หุ้นไทย' },
                      { id: 'ETF', label: 'ETF / ดัชนี' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 font-medium transition ${
                        categoryFilter === cat.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <span className="text-slate-500 dark:text-slate-400">ความเสี่ยง:</span>
                {(['ALL', 'สูง', 'ปานกลาง', 'ต่ำ'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setRiskFilter(lvl)}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 font-medium transition ${
                      riskFilter === lvl
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {lvl === 'ALL' ? 'ทั้งหมด' : lvl}
                  </button>
                ))}
                <select
                  aria-label="เรียงลำดับหุ้น"
                  value={stockSort}
                  onChange={(e) => setStockSort(e.target.value as 'worst_1y' | 'best_1y' | 'low_52w')}
                  className="min-h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="worst_1y">เรียงจาก 1 ปีร่วงหนักสุดก่อน</option>
                  <option value="best_1y">เรียงจาก 1 ปีขึ้นแรงสุดก่อน</option>
                  <option value="low_52w">ใกล้จุดต่ำสุดรอบ 1 ปี (52W)</option>
                </select>
              </div>
            </div>

            {/* Responsive Clean Stock Boxes Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stockBriefs.map(({ raw, brief }) => (
                <button
                  key={brief.symbol}
                  type="button"
                  onClick={() => openStockDetail(raw)}
                  className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-sky-400 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:hover:border-sky-500"
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{brief.sectorTh}</span>
                      <span
                        className={`shrink-0 font-medium ${
                          brief.riskLevel === 'สูง'
                            ? 'text-rose-600 dark:text-rose-400'
                            : brief.riskLevel === 'ต่ำ'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        เสี่ยง{brief.riskLevel}
                      </span>
                    </div>

                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <h3 className="font-mono text-base font-bold text-slate-900 group-hover:text-sky-700 dark:text-slate-100 dark:group-hover:text-sky-400">
                        {brief.symbol}
                      </h3>
                      <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {brief.livePrice ? formatCurrencyFromUsd(brief.livePrice, currency, usdThb, 2) : '—'}
                      </span>
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">{brief.name}</div>
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                      {brief.whatHappenedTh}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
                    <div className="flex gap-2.5 font-mono tabular-nums">
                      <span className={brief.returns.m1.startsWith('+') ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                        1M {brief.returns.m1}
                      </span>
                      <span className={`font-semibold ${brief.returns.y1.startsWith('+') ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        1Y {brief.returns.y1}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-medium text-sky-600 dark:text-sky-400">
                      เจาะลึก 4 ข้อ &amp; กราฟ <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <GuruLensesPanel
            hub={hub}
            bootstrap={bootstrap}
            institutional={institutional}
            currency={currency}
            usdThb={usdThb}
            hidePortfolios
            onInspectChart={inspectSymbolInChart}
          />

          <ForensicsThaiPanel hub={hub} hideThaiCalculators />
        </div>
      )}

      {/* TAB 3: Anti-Scam & GoPlusLabs Honeypot & 4-Tier News */}
      {subTab === 'safety_news' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตรวจข้อความชักชวนลงทุน &amp; ลิงก์ปลอม (Anti-Scam)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                วางข้อความโฆษณาชวนเทรด กลุ่ม VIP หรือ URL ที่สงสัย ระบบจะจับสัญญาณแชร์ลูกโซ่และเว็บเลียนแบบให้ทันที
              </p>

              <form onSubmit={handleScamCheck} className="mt-3 space-y-2.5">
                <textarea
                  rows={3}
                  value={scamInput}
                  onChange={(e) => setScamInput(e.target.value)}
                  placeholder="เช่น การันตีกำไรวันละ 3% แอดไลน์อาจารย์เข้ากลุ่ม VIP โอนเข้าบัญชีส่วนตัวผ่าน b1nance-th.com"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={checkingScam || !scamInput.trim()}
                  className="min-h-[38px] rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
                >
                  {checkingScam ? 'กำลังตรวจสอบ...' : 'ตรวจสอบความเสี่ยงมิจฉาชีพ'}
                </button>
              </form>

              {scamError && (
                <div className="mt-3 rounded-lg bg-rose-50/80 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/35 dark:text-rose-300">
                  {scamError}
                </div>
              )}

              {scamReport && (
                <div className="mt-4 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      ระดับความเสี่ยง: {scamReport.score}/100
                    </span>
                    <span
                      className={`font-semibold ${
                        scamReport.verdict === 'HIGH_RISK'
                          ? 'text-rose-600 dark:text-rose-400'
                          : scamReport.verdict === 'CAUTION'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {scamReport.verdict === 'HIGH_RISK'
                        ? 'อันตรายสูง — ห้ามโอนเงินเด็ดขาด'
                        : scamReport.verdict === 'CAUTION'
                        ? 'ควรระวัง — ตรวจสอบใบอนุญาต ก.ล.ต. ก่อน'
                        : 'ยังไม่พบคำต้องสงสัยชัด (แต่ห้ามประมาท)'}
                    </span>
                  </div>
                  {scamReport.flags.length > 0 && (
                    <ul className="mt-2 space-y-1 text-rose-700 dark:text-rose-400">
                      {scamReport.flags.map((f, i) => (
                        <li key={i}>• {f}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตรวจเหรียญคริปโตปลอม / Honeypot (GoPlusLabs จริง)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ใส่ Contract Address (0x...) เพื่อเช็กว่าเหรียญซื้อแล้วขายไม่ออก (Honeypot) หรือเก็บภาษีโหดหรือไม่
              </p>

              <form onSubmit={handleTokenCheck} className="mt-3 space-y-2.5">
                <div className="flex gap-2">
                  <select
                    aria-label="เครือข่ายบล็อกเชน"
                    value={tokenChain}
                    onChange={(e) => setTokenChain(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="1">Ethereum</option>
                    <option value="56">BNB Chain</option>
                    <option value="137">Polygon</option>
                    <option value="42161">Arbitrum</option>
                    <option value="8453">Base</option>
                  </select>
                  <input
                    type="text"
                    value={tokenAddr}
                    onChange={(e) => setTokenAddr(e.target.value)}
                    placeholder="0x..."
                    className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={checkingToken || !tokenAddr.trim()}
                  className="min-h-[38px] rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {checkingToken ? 'กำลังดึงข้อมูล GoPlus...' : 'ตรวจความปลอดภัย Contract'}
                </button>
              </form>

              {tokenReport && (
                <div className="mt-4 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                  {tokenReport.error ? (
                    <div className="text-rose-600 dark:text-rose-400">{tokenReport.error}</div>
                  ) : !tokenReport.found ? (
                    <div className="text-amber-600 dark:text-amber-400">
                      ไม่พบข้อมูลเหรียญนี้บนเครือข่ายที่เลือก โปรดตรวจสอบเลขที่อยู่และเชนอีกครั้ง
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {tokenReport.tokenName} ({tokenReport.tokenSymbol})
                      </div>
                      <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        Honeypot: {tokenReport.isHoneypot ? 'อันตราย (ขายไม่ได้!)' : 'ไม่พบ'} · Buy/Sell Tax:{' '}
                        {tokenReport.buyTaxPct?.toFixed(1)}% / {tokenReport.sellTaxPct?.toFixed(1)}% · ผู้ถือ{' '}
                        {tokenReport.holderCount?.toLocaleString()} ราย
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ข่าวคัดกรอง 4 ระดับความน่าเชื่อถือ
                </h2>
              </div>
              <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto text-xs">
                {[
                  { t: 0, label: 'ทั้งหมด' },
                  { t: 1, label: 'ระดับ 1: ทางการ SEC' },
                  { t: 2, label: 'ระดับ 2: สำนักข่าวหลัก' },
                  { t: 3, label: 'ระดับ 3: วิเคราะห์ตลาด' },
                  { t: 4, label: 'ระดับ 4: โซเชียล/ความเห็น' },
                ].map((opt) => (
                  <button
                    key={opt.t}
                    type="button"
                    onClick={() => setNewsTierFilter(opt.t)}
                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition ${
                      newsTierFilter === opt.t
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
              {filteredNews.map((n, idx) => (
                <div key={`${n.title}_${idx}`} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      ระดับ {n.tier} · {n.source} · ความน่าเชื่อถือ {n.credibility_score ?? 80}%
                    </span>
                    <span className="font-mono tabular-nums">{n.published || ''}</span>
                  </div>
                  <div className="mt-1 flex items-start justify-between gap-3">
                    <p className="text-xs font-medium leading-relaxed text-slate-900 dark:text-slate-100">{n.title}</p>
                    {n.link && (
                      <a
                        href={n.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-xs text-sky-600 hover:underline dark:text-sky-400"
                      >
                        อ่านต้นฉบับ
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Global Derivatives + Alpha Vault */}
      {subTab === 'derivatives_vault' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    สถานะฟีดสาธารณะสด (Keyless Live Feeds · {dataHealth?.keylessOkCount ?? 0}/{dataHealth?.keylessTotal ?? 6} OK)
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    ดึงจริงจาก Deribit Options, OKX Funding, DeFiLlama Stablecoins, US Treasury CSV, SEC EDGAR และ GDELT · อัปเดต {formatThaiDateTime(dataHealth?.updatedUtc)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loadingHealth}
                onClick={async () => {
                  setLoadingHealth(true);
                  try {
                    const fresh = await fetchDataHealth(true);
                    if (fresh) setDataHealth(fresh);
                  } finally {
                    setLoadingHealth(false);
                  }
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingHealth ? 'animate-spin' : ''}`} />
                รีเฟรชฟีดสด
              </button>
            </div>
            {dataHealth?.feeds?.length ? (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {dataHealth.feeds.filter((f) => f.keyless).map((f) => (
                  <div key={f.id} className="rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-950/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{f.label}</span>
                      <span className={`font-mono text-[11px] font-semibold ${f.status === 'OK' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {f.status} ({f.latencyMs}ms)
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{f.detailTh}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <DerivativesMacroSection derivativesMacro={derivativesMacro} />
          <AlphaVaultPanel />
        </div>
      )}

    </div>
  );
};
