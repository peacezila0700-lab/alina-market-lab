import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Newspaper,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { buildPlainThaiStockBrief } from '../lib/experimentEngine';
import { computeGold965ThbPerBaht } from '../lib/quantCore';
import type {
  DisplayCurrency,
  HomeBootstrapData,
  InstitutionalQuantData,
  InvestmentHubData,
  StockDetailRaw,
  TokenSecurityResult,
} from '../lib/apiClient';
import {
  formatCurrencyFromThb,
  formatCurrencyFromUsd,
  verifyEvmToken,
  verifyScamText,
} from '../lib/apiClient';
import type { ScamAuditResult } from '../lib/quantCore';
import { GuruLensesPanel } from './GuruLensesPanel';
import { WealthPlannerPanel } from './WealthPlannerPanel';
import { ForensicsThaiPanel } from './ForensicsThaiPanel';

export type InvestSubTab =
  | 'gurus'
  | 'wealth_plan'
  | 'forensics_th'
  | 'stocks'
  | 'dca_gold'
  | 'safety_news';

interface InvestViewProps {
  hub: InvestmentHubData | null;
  bootstrap: HomeBootstrapData | null;
  institutional: InstitutionalQuantData | null;
  initialSubTab?: InvestSubTab;
  onSubTabChange?: (sub: InvestSubTab) => void;
  currency?: DisplayCurrency;
  usdThb?: number;
  onInspectChart?: (symbol: string) => void;
}

export const InvestView: React.FC<InvestViewProps> = ({
  hub,
  bootstrap,
  institutional,
  initialSubTab,
  onSubTabChange,
  currency = 'THB',
  usdThb = 33.86,
  onInspectChart,
}) => {
  const [subTab, setSubTab] = useState<InvestSubTab>(initialSubTab || 'gurus');

  React.useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  function selectSubTab(next: InvestSubTab) {
    setSubTab(next);
    onSubTabChange?.(next);
  }

  // Subtab 1: Plain-Thai Narrative Stocks
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'สูง' | 'ปานกลาง' | 'ต่ำ'>('ALL');
  const [stockSort, setStockSort] = useState<'worst_1y' | 'best_1y' | 'low_52w'>('worst_1y');
  const [stockViewMode, setStockViewMode] = useState<'table' | 'cards'>('table');
  const [selectedStock, setSelectedStock] = useState<StockDetailRaw | null>(null);

  React.useEffect(() => {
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

  // Subtab 2: DCA & Thai Gold 96.5%
  const [dcaMonthly, setDcaMonthly] = useState(5000);
  const [dcaYears, setDcaYears] = useState(5);
  const [dcaReturnPct, setDcaReturnPct] = useState(7);
  const liveGoldSpot = bootstrap?.quotes?.GOLD?.price || hub?.forex_board?.gold_spot_usd || 3800;
  const liveUsdThb = bootstrap?.quotes?.USDTHB?.price || hub?.forex_board?.usdthb_live || 33.86;
  const userEditedGoldRef = React.useRef(false);
  const [goldSpotInput, setGoldSpotInput] = useState<number>(Math.round(liveGoldSpot));
  const [usdThbInput, setUsdThbInput] = useState<number>(Number(liveUsdThb.toFixed(2)));

  React.useEffect(() => {
    if (!userEditedGoldRef.current) {
      if (bootstrap?.quotes?.GOLD?.price || hub?.forex_board?.gold_spot_usd) {
        setGoldSpotInput(Math.round(bootstrap?.quotes?.GOLD?.price || hub?.forex_board?.gold_spot_usd || 3800));
      }
      if (bootstrap?.quotes?.USDTHB?.price || hub?.forex_board?.usdthb_live) {
        setUsdThbInput(Number((bootstrap?.quotes?.USDTHB?.price || hub?.forex_board?.usdthb_live || 33.86).toFixed(2)));
      }
    }
  }, [bootstrap?.quotes?.GOLD?.price, bootstrap?.quotes?.USDTHB?.price, hub?.forex_board?.gold_spot_usd, hub?.forex_board?.usdthb_live]);

  // Subtab 3: Anti-Scam & GoPlusLabs & 4-Tier News
  const [scamInput, setScamInput] = useState('');
  const [scamReport, setScamReport] = useState<ScamAuditResult | null>(null);
  const [scamError, setScamError] = useState<string | null>(null);
  const [checkingScam, setCheckingScam] = useState(false);

  const [tokenChain, setTokenChain] = useState('1');
  const [tokenAddr, setTokenAddr] = useState('');
  const [tokenReport, setTokenReport] = useState<TokenSecurityResult | null>(null);
  const [checkingToken, setCheckingToken] = useState(false);

  const [newsTierFilter, setNewsTierFilter] = useState<number>(0); // 0 = all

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
      if (stockSort === 'worst_1y') {
        return Number(a.raw.ret_1y_pct ?? 999) - Number(b.raw.ret_1y_pct ?? 999);
      }
      if (stockSort === 'best_1y') {
        return Number(b.raw.ret_1y_pct ?? -999) - Number(a.raw.ret_1y_pct ?? -999);
      }
      return Number(a.raw.pos_52w_pct ?? 100) - Number(b.raw.pos_52w_pct ?? 100);
    });
  }, [hub?.stock_fundamentals, search, riskFilter, stockSort]);

  const dcaCalc = useMemo(() => {
    const months = Math.max(1, dcaYears * 12);
    const totalInvested = dcaMonthly * months;
    const r = dcaReturnPct / 100 / 12;
    const futureVal =
      r > 0 ? dcaMonthly * ((Math.pow(1 + r, months) - 1) / r) : totalInvested;
    // Honest bear sequence-of-returns stress: severely weaker compounded CAGR (expected - 9% p.a., floored at -12% p.a.)
    const bearAnnPct = Math.max(-12, dcaReturnPct - 9);
    const rBear = bearAnnPct / 100 / 12;
    const worstBearVal =
      Math.abs(rBear) > 1e-6
        ? dcaMonthly * ((Math.pow(1 + rBear, months) - 1) / rBear)
        : totalInvested;
    return {
      totalInvested: Math.round(totalInvested),
      futureVal: Math.round(futureVal),
      gain: Math.round(futureVal - totalInvested),
      worstBearVal: Math.round(worstBearVal),
      bearAnnPct,
    };
  }, [dcaMonthly, dcaYears, dcaReturnPct]);

  const gold965Calc = useMemo(
    () => computeGold965ThbPerBaht(goldSpotInput, usdThbInput),
    [goldSpotInput, usdThbInput]
  );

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
      {/* Header + Single-Line Mobile-Scrollable Segmented Switcher */}
      <div className="space-y-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
            ลงทุน &amp; เหตุผลภาษาคน (ไม่ซ่อนความเสี่ยง)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ทุกสินทรัพย์อธิบายครบ 4 ข้อ: เกิดอะไรขึ้น · ฝั่งน่าสนใจ · ความเสี่ยง/จุดขาดทุน · ถูกหรือแพงจริง
          </p>
        </div>

        <div
          role="tablist"
          aria-label="มุมมองลงทุน"
          className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          {(
            [
              { id: 'gurus', label: 'เลนส์เซียน & พอร์ตดัง' },
              { id: 'wealth_plan', label: 'แผนความมั่งคั่ง' },
              { id: 'forensics_th', label: 'Forensics & ภาษีไทย' },
              { id: 'stocks', label: `หุ้น & เหตุผล (${hub?.stock_fundamentals?.length ?? 0})` },
              { id: 'dca_gold', label: 'DCA · ทอง · พันธบัตร' },
              { id: 'safety_news', label: 'เช็กโกง & ข่าว 4 ระดับ' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={subTab === item.id}
              onClick={() => selectSubTab(item.id)}
              className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                subTab === item.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* ==================== SUBTAB 0: 6 LEGENDARY GURUS & 6 CLASSIC MODEL PORTFOLIOS ==================== */}
      {subTab === 'gurus' && (
        <GuruLensesPanel
          hub={hub}
          bootstrap={bootstrap}
          institutional={institutional}
          currency={currency}
          usdThb={usdThb}
          onInspectChart={onInspectChart}
        />
      )}

      {/* ==================== SUBTAB 0B: LONG-TERM WEALTH, AUTO-REBALANCE, THAI TAX FIRE & KELLY ==================== */}
      {subTab === 'wealth_plan' && <WealthPlannerPanel />}

      {/* ==================== SUBTAB 0C: AUTOMATED FORENSICS (PIOTROSKI/ALTMAN/REVERSE DCF) & THAI TAX/DEBT/RETIREMENT ==================== */}
      {subTab === 'forensics_th' && <ForensicsThaiPanel hub={hub} />}

      {/* ==================== SUBTAB 1: PLAIN-THAI NARRATIVE STOCK SCREENER ==================== */}
      {subTab === 'stocks' && (
        <div className="space-y-4">
          {/* Clean Filter, Sort & View Toggle Bar */}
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

              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/70">
                <button
                  type="button"
                  onClick={() => setStockViewMode('table')}
                  className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    stockViewMode === 'table'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  ตารางสรุป
                </button>
                <button
                  type="button"
                  onClick={() => setStockViewMode('cards')}
                  className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    stockViewMode === 'cards'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  การ์ดทั้งหมด
                </button>
              </div>
            </div>
          </div>

          {stockViewMode === 'table' ? (
            <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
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
                          <div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                            {brief.symbol}
                          </div>
                          <div className="max-w-[140px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {brief.name}
                          </div>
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
                          <div
                            className={
                              brief.returns.m1.startsWith('+')
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : brief.returns.m1.startsWith('-')
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                            }
                          >
                            1M {brief.returns.m1}
                          </div>
                          <div
                            className={`text-[11px] font-semibold ${
                              brief.returns.y1.startsWith('+')
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : brief.returns.y1.startsWith('-')
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                            }`}
                          >
                            1Y {brief.returns.y1}
                          </div>
                        </td>
                        <td className="max-w-[300px] px-3 py-3 text-slate-600 dark:text-slate-300">
                          <div className="line-clamp-1 font-medium text-slate-800 dark:text-slate-200">
                            {brief.whatHappenedTh}
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {brief.valuationPlainTh}
                          </div>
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
            </section>
          ) : (
            /* 4-Part Plain-Thai Narrative Grid */
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {stockBriefs.map(({ raw, brief }) => (
                <article
                  key={brief.symbol}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                >
                  <div>
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <h2 className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                            {brief.symbol}
                          </h2>
                          <span className="truncate text-sm font-medium text-slate-700 dark:text-slate-300">
                            {brief.name}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {brief.sectorTh} · ความเสี่ยง:{' '}
                          <span
                            className={
                              brief.riskLevel === 'สูง'
                                ? 'font-medium text-rose-600 dark:text-rose-400'
                                : brief.riskLevel === 'ต่ำ'
                                ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                : 'font-medium text-amber-600 dark:text-amber-400'
                            }
                          >
                            {brief.riskLevel}
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {brief.livePrice ? formatCurrencyFromUsd(brief.livePrice, currency, usdThb, 2) : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          1Y {brief.returns.y1}
                        </div>
                      </div>
                    </div>

                    {/* Real Returns Strip (never fabricated; shows — if missing) */}
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-y border-slate-100 py-2 font-mono text-xs tabular-nums dark:border-slate-800">
                      {(
                        [
                          ['1 เดือน', brief.returns.m1],
                          ['3 เดือน', brief.returns.m3],
                          ['6 เดือน', brief.returns.m6],
                          ['1 ปี', brief.returns.y1],
                        ] as const
                      ).map(([label, val]) => (
                        <span key={label} className="text-slate-500 dark:text-slate-400">
                          {label}:{' '}
                          <strong
                            className={
                              val.startsWith('+')
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : val.startsWith('-')
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                            }
                          >
                            {val}
                          </strong>
                        </span>
                      ))}
                    </div>

                    {/* 4 Plain-Thai Sections */}
                    <div className="mt-3 space-y-2.5 text-xs leading-relaxed">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          1. เกิดอะไรขึ้นตอนนี้?
                        </div>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-300">{brief.whatHappenedTh}</p>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <div className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                            <TrendingUp className="h-3.5 w-3.5" />
                            2. ฝั่งน่าสนใจ (Bull Case)
                          </div>
                          <ul className="mt-1 space-y-1 text-slate-600 dark:text-slate-300">
                            {brief.bullCaseTh.slice(0, 2).map((b, i) => (
                              <li key={i}>• {b}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <div className="flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                            <TrendingDown className="h-3.5 w-3.5" />
                            3. ความเสี่ยง &amp; จุดขาดทุน (Bear Case)
                          </div>
                          <ul className="mt-1 space-y-1 text-slate-600 dark:text-slate-300">
                            {brief.bearCaseTh.slice(0, 2).map((b, i) => (
                              <li key={i}>• {b}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="pt-1 text-slate-700 dark:text-slate-300">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          4. ถูกหรือแพงภาษาคน:{' '}
                        </span>
                        {brief.valuationPlainTh}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {raw.analyst_consensus_th || 'ดูรายละเอียดงบและเอกสาร ก.ล.ต.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedStock(raw)}
                      className="min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-medium text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-slate-800"
                    >
                      ดูกราฟ 52W · จำลอง DCA · เอกสาร SEC →
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== SUBTAB 2: DCA, THAI GOLD 96.5% & BONDS ==================== */}
      {subTab === 'dca_gold' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* DCA Simulator with Honest Bear Drawdown Case */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                คำนวณออมรายเดือน (DCA) แบบเห็นทั้งกรณีปกติและกรณีตลาดตกหนัก
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ปรับยอดเงินออมต่อเดือนและระยะเวลา เพื่อดูทั้งเงินต้น มูลค่าคาดหวัง และกรณีตลาดหมี ({dcaCalc.bearAnnPct}%/ปี)
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ออมต่อเดือน (บาท)</span>
                  <input
                    type="number"
                    min={500}
                    step={500}
                    value={dcaMonthly}
                    onChange={(e) => setDcaMonthly(Math.max(500, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ระยะเวลา (ปี)</span>
                  <input
                    type="number"
                    min={1}
                    max={35}
                    value={dcaYears}
                    onChange={(e) => setDcaYears(Math.min(35, Math.max(1, Number(e.target.value) || 1)))}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ผลตอบแทนเฉลี่ย/ปี (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={dcaReturnPct}
                    onChange={(e) => setDcaReturnPct(Math.min(20, Math.max(0, Number(e.target.value) || 0)))}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-200 pt-4 font-mono tabular-nums dark:border-slate-800">
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">เงินต้นรวม</div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {formatCurrencyFromThb(dcaCalc.totalInvested, currency, usdThb)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">กรณีปกติคาดหวัง</div>
                  <div className="mt-0.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatCurrencyFromThb(dcaCalc.futureVal, currency, usdThb)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ถ้าเจอตลาดหมี ({dcaCalc.bearAnnPct}%/ปี)</div>
                  <div className="mt-0.5 text-sm font-semibold text-rose-600 dark:text-rose-400">
                    {formatCurrencyFromThb(dcaCalc.worstBearVal, currency, usdThb)}
                  </div>
                </div>
              </div>
            </section>

            {/* Thai Gold 96.5% Formula */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                เครื่องคิดเลขทองไทย 96.5% (สูตรมาตรฐานสมาคมค้าทองคำ)
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                คำนวณจาก Spot XAU/USD × อัตราแลกเปลี่ยน USD/THB × 15.244 ÷ 31.1035 × 0.965
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ราคาทองโลก Spot ($/oz)</span>
                  <input
                    type="number"
                    min={500}
                    max={20000}
                    value={goldSpotInput}
                    onChange={(e) => {
                      userEditedGoldRef.current = true;
                      const val = Number(e.target.value) || 0;
                      setGoldSpotInput(Math.min(20000, Math.max(500, val)));
                    }}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ค่าเงินบาท (USD/THB)</span>
                  <input
                    type="number"
                    step="0.05"
                    min={15}
                    max={80}
                    value={usdThbInput}
                    onChange={(e) => {
                      userEditedGoldRef.current = true;
                      const val = Number(e.target.value) || 0;
                      setUsdThbInput(Math.min(80, Math.max(15, val)));
                    }}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="mt-4 flex items-baseline justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  ราคาประเมินทองคำแท่ง 96.5% ต่อ 1 บาททอง
                </span>
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  ฿{gold965Calc.toLocaleString('th-TH')}
                </span>
              </div>
            </section>
          </div>

          {/* Government Bonds & Safe Yields */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              พันธบัตรรัฐบาล & ที่พักเงินความเสี่ยงต่ำ
            </h2>
            {hub?.bonds_and_yields?.summary_for_mom_th && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {hub.bonds_and_yields.summary_for_mom_th}
              </p>
            )}
            <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
              {(hub?.bonds_and_yields?.bonds || []).map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{b.name_th}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {b.desc_th || b.guarantor_th}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      {b.yield_pct.toFixed(2)}% / ปี
                    </div>
                    {b.annual_interest_per_100k_thb ? (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        ~{formatCurrencyFromThb(b.annual_interest_per_100k_thb, currency, usdThb)} ต่อฐาน {formatCurrencyFromThb(100000, currency, usdThb)}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ==================== SUBTAB 3: UNIFIED ANTI-SCAM & 4-TIER NEWS ==================== */}
      {subTab === 'safety_news' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Anti-Scam Text & Lookalike Domain Checker */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตรวจข้อความชักชวนลงทุน & ลิงก์ปลอม (Anti-Scam)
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

            {/* GoPlusLabs Smart Contract Honeypot Checker */}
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

          {/* 4-Tier Verified News */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ข่าวคัดกรอง 4 ระดับความน่าเชื่อถือ (แยกข่าวทางการออกจากข่าวลือ)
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
                    <p className="text-xs font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      {n.title}
                    </p>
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

      {/* Stock Detail Modal (4-Part Brief, 52W Bar, Wall Street Targets, DCA 1Y Real Sim, SEC Filings) */}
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
                {onInspectChart && (
                  <button
                    type="button"
                    onClick={() => {
                      const sym = selectedStock.symbol;
                      setSelectedStock(null);
                      onInspectChart(sym);
                    }}
                    className="min-h-[36px] whitespace-nowrap rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-700"
                  >
                    เปิดกราฟ {selectedStock.symbol} →
                  </button>
                )}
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

            {/* 4 Plain-Thai Sections */}
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-xs leading-relaxed dark:border-slate-800">
              <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  1. เกิดอะไรขึ้นตอนนี้?
                </div>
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
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  4. ถูกหรือแพงภาษาคน:{' '}
                </span>
                {selectedBrief.valuationPlainTh}
              </div>
            </div>

            {/* 52-Week Price Range */}
            <div className="mt-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
              <div className="flex justify-between font-mono text-slate-600 tabular-nums dark:text-slate-300">
                <span>ต่ำสุด 52W: {selectedStock.low_52w ? formatCurrencyFromUsd(selectedStock.low_52w, currency, usdThb, 2) : '—'}</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  ปัจจุบัน: {selectedStock.live_price ? formatCurrencyFromUsd(selectedStock.live_price, currency, usdThb, 2) : '—'} ({selectedStock.pos_52w_pct ?? 0}%)
                </span>
                <span>สูงสุด 52W: {selectedStock.high_52w ? formatCurrencyFromUsd(selectedStock.high_52w, currency, usdThb, 2) : '—'}</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-sky-600 dark:bg-sky-400"
                  style={{ width: `${Math.min(100, Math.max(2, selectedStock.pos_52w_pct ?? 50))}%` }}
                />
              </div>
            </div>

            {/* Targets & Real 1Y DCA Simulation */}
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  เป้านักวิเคราะห์ (Wall Street)
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  ต่ำสุด (กรณีแย่): {selectedStock.target_price_low ? formatCurrencyFromUsd(selectedStock.target_price_low, currency, usdThb, 2) : '—'}
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  ค่าเฉลี่ย: {selectedStock.target_price_avg ? formatCurrencyFromUsd(selectedStock.target_price_avg, currency, usdThb, 2) : '—'}
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  สูงสุด: {selectedStock.target_price_high ? formatCurrencyFromUsd(selectedStock.target_price_high, currency, usdThb, 2) : '—'}
                </div>
              </div>

              {selectedStock.dca_1y_sim && (
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    จำลองออมจริงย้อนหลัง 1 ปี (เดือนละ {formatCurrencyFromThb(selectedStock.dca_1y_sim.monthly_thb, currency, usdThb)})
                  </div>
                  <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    เงินต้น {formatCurrencyFromThb(selectedStock.dca_1y_sim.total_invested_thb, currency, usdThb)} → มูลค่า{' '}
                    {formatCurrencyFromThb(selectedStock.dca_1y_sim.final_value_thb, currency, usdThb)}
                  </div>
                  <div
                    className={`font-mono font-semibold tabular-nums ${
                      selectedStock.dca_1y_sim.profit_thb >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    กำไร/ขาดทุนจริง: {selectedStock.dca_1y_sim.profit_thb >= 0 ? '+' : ''}
                    {formatCurrencyFromThb(selectedStock.dca_1y_sim.profit_thb, currency, usdThb)} (
                    {selectedStock.dca_1y_sim.dca_ret_pct.toFixed(1)}%)
                  </div>
                </div>
              )}
            </div>

            {/* SEC Filings */}
            {selectedStock.sec_filings && selectedStock.sec_filings.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  เอกสารยื่นทางการ ก.ล.ต. สหรัฐฯ (SEC EDGAR)
                </div>
                <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedStock.sec_filings.slice(0, 5).map((f, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {f.form}
                        </span>{' '}
                        <span className="text-slate-600 dark:text-slate-300">{f.meaning_th}</span>
                        <span className="ml-2 font-mono text-[11px] text-slate-400">{f.filing_date}</span>
                      </div>
                      <a
                        href={f.sec_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-sky-600 hover:underline dark:text-sky-400"
                      >
                        เปิดดู
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ))}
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
