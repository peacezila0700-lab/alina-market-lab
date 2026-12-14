import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ExternalLink,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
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
import { ChartToolsView } from './ChartToolsView';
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
  initialSymbol?: string;
  initialSubTab?: MarketSubTab;
  onSubTabChange?: (sub: MarketSubTab) => void;
}

export const MarketResearchView: React.FC<MarketResearchViewProps> = ({
  hub,
  bootstrap,
  institutional,
  derivativesMacro,
  screener,
  currency = 'THB',
  usdThb = 33.86,
  initialSymbol = 'BTC',
  initialSubTab = 'chart_flow',
  onSubTabChange,
}) => {
  const [subTab, setSubTab] = useState<MarketSubTab>(initialSubTab);
  const [chartSymbol, setChartSymbol] = useState<string>(initialSymbol || 'BTC');
  const [dataHealth, setDataHealth] = useState<DataHealthResponse | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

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
    selectSubTab('chart_flow');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Stock screener state
  const [search, setSearch] = useState('');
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

  const stockBriefs = useMemo(() => {
    const rawList = hub?.stock_fundamentals || [];
    const mapped = rawList.map((raw) => ({
      raw,
      brief: buildPlainThaiStockBrief(raw),
    }));
    const q = search.trim().toLowerCase();
    const filtered = mapped.filter(({ raw, brief }) => {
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
  }, [hub?.stock_fundamentals, search, riskFilter, stockSort]);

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
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
            หุ้น งบการเงิน กันโกง &amp; กราฟราคา (Market Room)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            กราฟแท่งเทียนจริง · คัดหุ้นเลนส์ 6 เซียน &amp; Forensics · ตรวจมิจฉาชีพ &amp; Honeypot · อนุพันธ์โลก &amp; Alpha Vault
          </p>
        </div>

        <div
          role="tablist"
          aria-label="มุมมองห้องหุ้นและกราฟ"
          className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          {(
            [
              { id: 'chart_flow', label: 'กราฟราคา & กระแสเงินตลาด' },
              { id: 'stocks_forensics', label: `คัดหุ้น เลนส์ 6 เซียน & งบ (${hub?.stock_fundamentals?.length ?? 0})` },
              { id: 'safety_news', label: 'เช็กโกง Anti-Scam & ข่าว 4 ระดับ' },
              { id: 'derivatives_vault', label: 'อนุพันธ์โลก & Alpha Vault' },
            ] as const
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
      </div>

      {/* TAB 1: Real Chart + Sector Rotation + Squeeze Radar */}
      {subTab === 'chart_flow' && (
        <ChartToolsView
          embeddedTab="chart_radar"
          derivativesMacro={derivativesMacro}
          screener={screener}
          currency={currency}
          usdThb={usdThb}
          initialSymbol={chartSymbol}
        />
      )}

      {/* TAB 2: Stocks 4-Part Brief + 6 Gurus + Forensics */}
      {subTab === 'stocks_forensics' && (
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

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">ความเสี่ยง:</span>
                {(['ALL', 'สูง', 'ปานกลาง', 'ต่ำ'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setRiskFilter(lvl)}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 font-medium transition ${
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
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="worst_1y">เรียงจาก 1 ปีร่วงหนักสุดก่อน</option>
                  <option value="best_1y">เรียงจาก 1 ปีขึ้นแรงสุดก่อน</option>
                  <option value="low_52w">ใกล้จุดต่ำสุดรอบ 1 ปี (52W)</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="px-4 py-3 font-medium">หุ้น</th>
                      <th className="px-3 py-3 font-medium">กลุ่ม &amp; ความเสี่ยง</th>
                      <th className="px-3 py-3 text-right font-medium">ราคา</th>
                      <th className="px-3 py-3 text-right font-medium">1M / 1Y</th>
                      <th className="px-3 py-3 font-medium">สรุป 1 บรรทัด (เหตุการณ์ &amp; มูลค่า)</th>
                      <th className="px-4 py-3 text-right font-medium">รายละเอียด 4 ข้อ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {stockBriefs.map(({ raw, brief }) => (
                      <tr
                        key={brief.symbol}
                        onClick={() => setSelectedStock(raw)}
                        className="cursor-pointer transition hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">{brief.symbol}</div>
                          <div className="max-w-[140px] truncate text-[11px] text-slate-500 dark:text-slate-400">{brief.name}</div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="text-slate-700 dark:text-slate-300">{brief.sectorTh}</div>
                          <div
                            className={`mt-0.5 text-[11px] font-medium ${
                              brief.riskLevel === 'สูง'
                                ? 'text-rose-600 dark:text-rose-400'
                                : brief.riskLevel === 'ต่ำ'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            เสี่ยง{brief.riskLevel}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {brief.livePrice ? formatCurrencyFromUsd(brief.livePrice, currency, usdThb, 2) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={brief.returns.m1.startsWith('+') ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            1M {brief.returns.m1}
                          </div>
                          <div className={`text-[11px] font-semibold ${brief.returns.y1.startsWith('+') ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            1Y {brief.returns.y1}
                          </div>
                        </td>
                        <td className="max-w-[300px] px-3 py-3 text-slate-600 dark:text-slate-300">
                          <div className="line-clamp-1 font-medium text-slate-800 dark:text-slate-200">{brief.whatHappenedTh}</div>
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">{brief.valuationPlainTh}</div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedStock(raw);
                            }}
                            className="min-h-[36px] rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-sky-700 transition hover:bg-sky-50 dark:bg-slate-800 dark:text-sky-400 dark:hover:bg-slate-700"
                          >
                            เปิดดู 4 ข้อ &amp; กราฟ →
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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

          <ChartToolsView
            embeddedTab="derivatives_macro"
            derivativesMacro={derivativesMacro}
            screener={screener}
            currency={currency}
            usdThb={usdThb}
            initialSymbol={chartSymbol}
          />
          <AlphaVaultPanel />
        </div>
      )}

      {/* Stock Detail Modal */}
      {selectedStock && selectedBrief && (
        <div
          onClick={() => setSelectedStock(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`รายละเอียดหุ้น ${selectedStock.symbol}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selectedStock.symbol} · {selectedStock.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedStock.sector_th} · ความเสี่ยง:{' '}
                  <span
                    className={
                      selectedBrief.riskLevel === 'สูง'
                        ? 'font-medium text-rose-600 dark:text-rose-400'
                        : selectedBrief.riskLevel === 'ต่ำ'
                        ? 'font-medium text-emerald-600 dark:text-emerald-400'
                        : 'font-medium text-amber-600 dark:text-amber-400'
                    }
                  >
                    {selectedBrief.riskLevel}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const sym = selectedStock.symbol;
                    setSelectedStock(null);
                    inspectSymbolInChart(sym);
                  }}
                  className="min-h-[36px] whitespace-nowrap rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-700"
                >
                  เปิดกราฟ {selectedStock.symbol} →
                </button>
                <button
                  type="button"
                  aria-label="ปิดหน้าต่าง"
                  onClick={() => setSelectedStock(null)}
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-xs leading-relaxed dark:border-slate-800">
              <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">1. เกิดอะไรขึ้นตอนนี้?</div>
                <p className="mt-1 text-slate-700 dark:text-slate-300">{selectedBrief.whatHappenedTh}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-emerald-50/60 p-3 dark:bg-emerald-950/25">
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

                <div className="rounded-lg bg-rose-50/60 p-3 dark:bg-rose-950/25">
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

              <div className="rounded-lg bg-slate-50/90 p-3 text-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">4. ถูกหรือแพงภาษาคน: </span>
                {selectedBrief.valuationPlainTh}
              </div>
            </div>

            {selectedStock.dca_1y_sim && (
              <div className="mt-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  จำลองออมจริงย้อนหลัง 1 ปี (เดือนละ {formatCurrencyFromThb(selectedStock.dca_1y_sim.monthly_thb, currency, usdThb)})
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
          </div>
        </div>
      )}
    </div>
  );
};
