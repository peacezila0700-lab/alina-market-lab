import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  FileSearch,
  Landmark,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { InvestmentHubData } from '../lib/apiClient';
import {
  computeDebtPayoffComparison,
  computeThaiDividendTaxCredit,
  evaluateStockForensics,
  runRetirement3BucketMonteCarlo,
  type DebtItem,
} from '../lib/forensicsEngine';

interface ForensicsThaiPanelProps {
  hub: InvestmentHubData | null;
  hideThaiCalculators?: boolean;
}

function fmtThb(v: number): string {
  return `฿${Math.round(v).toLocaleString('th-TH')}`;
}

export const ForensicsThaiPanel: React.FC<ForensicsThaiPanelProps> = ({ hub, hideThaiCalculators = false }) => {
  // 1. Automated Forensics Stock Screener
  const [gradeFilter, setGradeFilter] = useState<'ALL' | 'A' | 'B' | 'C' | 'D'>('ALL');
  const [search, setSearch] = useState('');
  const [expandedSym, setExpandedSym] = useState<string>('');

  const forensicRows = useMemo(() => {
    const raw = hub?.stock_fundamentals || [];
    const list = raw.map((s) =>
      evaluateStockForensics({
        symbol: s.symbol,
        name: s.name,
        sectorTh: s.sector_th,
        livePrice: s.live_price,
        peRatio: s.pe_ratio,
        forwardPe: s.forward_pe,
        pegRatio: s.peg_ratio,
        pbRatio: s.pb_ratio,
        roePct: s.roe_pct,
        profitMarginPct: s.profit_margin_pct,
        revenueGrowthPct: s.rev_growth_yoy_pct ?? s.revenue_growth_pct,
        debtToEquity: s.debt_to_equity,
        dividendYieldPct: s.dividend_yield_pct,
        ret1yPct: s.ret_1y_pct,
        pos52wPct: s.pos_52w_pct,
      })
    );
    const q = search.trim().toLowerCase();
    return list
      .filter((r) => {
        if (gradeFilter !== 'ALL' && r.overallGrade !== gradeFilter) return false;
        if (!q) return true;
        return (
          r.symbol.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.sectorTh.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.overallGrade.localeCompare(b.overallGrade) || b.piotroskiFScore - a.piotroskiFScore);
  }, [hub?.stock_fundamentals, gradeFilter, search]);

  // 2. Thai Dividend Tax Credit Calculator
  const [grossDiv, setGrossDiv] = useState(120_000);
  const [corpRate, setCorpRate] = useState<20 | 23 | 25 | 30>(20);
  const [personalTaxRate, setPersonalTaxRate] = useState(15);

  const divTaxResult = useMemo(
    () =>
      computeThaiDividendTaxCredit({
        grossDividendThb: grossDiv,
        corporateTaxRatePct: corpRate,
        marginalPersonalTaxPct: personalTaxRate,
      }),
    [grossDiv, corpRate, personalTaxRate]
  );

  // 3. Debt Avalanche vs Snowball
  const [debts, setDebts] = useState<DebtItem[]>([
    { id: 'cc', name: 'บัตรเครดิต', balanceThb: 90_000, aprPct: 16, minPaymentThb: 3500 },
    { id: 'personal', name: 'สินเชื่อส่วนบุคคล', balanceThb: 140_000, aprPct: 22, minPaymentThb: 5000 },
    { id: 'car', name: 'ผ่อนรถ/บ้านย่อย', balanceThb: 250_000, aprPct: 6.5, minPaymentThb: 6500 },
  ]);
  const [extraDebtPay, setExtraDebtPay] = useState(8000);
  const debtPlan = useMemo(() => computeDebtPayoffComparison(debts, extraDebtPay), [debts, extraDebtPay]);

  // 4. 3-Bucket Retirement Monte Carlo (1,000 Paths)
  const [retCorpus, setRetCorpus] = useState(12_000_000);
  const [retAnnualDraw, setRetAnnualDraw] = useState(420_000);
  const [retYears, setRetYears] = useState(30);
  const [retInf, setRetInf] = useState(2.5);
  const mcRet = useMemo(
    () =>
      runRetirement3BucketMonteCarlo({
        startingCorpusThb: retCorpus,
        annualWithdrawalThb: retAnnualDraw,
        yearsInRetirement: retYears,
        inflationPct: retInf,
        equityReturnPct: 7.5,
        equityVolPct: 16,
      }),
    [retCorpus, retAnnualDraw, retYears, retInf]
  );

  return (
    <div className="space-y-5">
      {/* 1. FINANCIAL FORENSICS SCREENER (F-Score, Z-Score, M-Score, Reverse DCF) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSearch className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สแกนงบการเงินระดับ Forensics อัตโนมัติ (Piotroski F-Score · Altman Z · Beneish M · Reverse DCF)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ระบบตรวจจับกับดักหุ้นถูก ความเสี่ยงล้มละลาย ความเสี่ยงแต่งบัญชี และคำนวณอัตราโตที่ราคาตลาดกำลังคาดหวังอยู่ให้ครบทุกตัว
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาหุ้น..."
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            {(['ALL', 'A', 'B', 'C', 'D'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGradeFilter(g)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  gradeFilter === g
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {g === 'ALL' ? 'ทุกเกรด' : `เกรด ${g}`}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead>
              <tr className="border-y border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">หุ้น &amp; กลุ่ม</th>
                <th className="px-2 py-2 text-center font-medium">เกรด</th>
                <th className="px-2 py-2 text-right font-medium">F-Score</th>
                <th className="px-2 py-2 text-right font-medium">Altman Z</th>
                <th className="px-2 py-2 font-medium">คุณภาพกำไร (Heuristic M)</th>
                <th className="px-2 py-2 text-right font-medium">Reverse DCF (หวังโต/ปี)</th>
                <th className="pl-2 py-2 text-right font-medium">ROIC − WACC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {forensicRows.map((row) => {
                const isOpen = expandedSym === row.symbol;
                return (
                  <React.Fragment key={row.symbol}>
                    <tr
                      onClick={() => setExpandedSym(isOpen ? '' : row.symbol)}
                      className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {row.symbol}{' '}
                          <span className="font-sans font-normal text-slate-600 dark:text-slate-400">
                            · {row.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.valuationVerdictTh}</div>
                      </td>
                      <td className="px-2 py-2.5 text-center font-mono font-bold">
                        <span
                          className={
                            row.overallGrade === 'A'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : row.overallGrade === 'B'
                              ? 'text-sky-600 dark:text-sky-400'
                              : row.overallGrade === 'C'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {row.overallGrade}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {row.piotroskiFScore}/9
                      </td>
                      {row.isIndexOrEtf ? (
                        <>
                          <td className="px-2 py-2.5 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            N/A (ดัชนี/ETF)
                          </td>
                          <td className="px-2 py-2.5 font-medium text-[11px] text-slate-500 dark:text-slate-400">
                            N/A (ดัชนี/ETF)
                          </td>
                        </>
                      ) : (
                        <>
                          <td
                            className={`px-2 py-2.5 text-right font-mono tabular-nums ${
                              row.altmanZone === 'SAFE'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : row.altmanZone === 'GREY'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.altmanZScore.toFixed(2)} ({row.altmanZone})
                          </td>
                          <td
                            className={`px-2 py-2.5 font-medium ${
                              row.beneishMFlag === 'CLEAN'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : row.beneishMFlag === 'WATCH'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.beneishMFlag === 'CLEAN' ? 'ปกติ' : row.beneishMFlag === 'WATCH' ? 'เฝ้าระวัง' : 'ธงแดง'}
                          </td>
                        </>
                      )}
                      <td
                        className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          row.reverseDcfImpliedGrowthPct > 22
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {row.reverseDcfImpliedGrowthPct.toFixed(1)}%
                      </td>
                      <td
                        className={`pl-2 py-2.5 text-right font-mono tabular-nums ${
                          row.roicMinusWaccPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {row.roicMinusWaccPct >= 0 ? '+' : ''}
                        {row.roicMinusWaccPct.toFixed(1)}%
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/80 dark:bg-slate-950/60">
                        <td colSpan={7} className="p-3.5 text-[11px]">
                          <div className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                            {row.isIndexOrEtf
                              ? `หมวด: ดัชนี / ETF กระจายตัว · ${row.dataCompletenessNoteTh}`
                              : `การเติบโต YoY จริง: ${row.revenueGrowthUsedPct}% · ${row.dataCompletenessNoteTh}`}
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                จุดแข็งเชิงคุณภาพ ({row.piotroskiLabelTh})
                              </div>
                              <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                                {row.strengthsTh.map((st, idx) => (
                                  <li key={idx}>• {st}</li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <div className="font-semibold text-rose-700 dark:text-rose-400">
                                ธงแดง &amp; จุดต้องระวัง ({row.beneishLabelTh})
                              </div>
                              <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                                {row.redFlagsTh.map((rf, idx) => (
                                  <li key={idx}>• {rf}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. THAI DIVIDEND TAX CREDIT + DEBT AVALANCHE VS SNOWBALL */}
      {!hideThaiCalculators && (
        <>
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Thai Dividend Tax Credit Optimizer */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              เครดิตภาษีเงินปันผลหุ้นไทย (ยื่นขอคืน vs หัก ณ ที่จ่าย 10%)
            </h3>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">เงินปันผลรับรวม/ปี (บาท)</span>
              <input
                type="number"
                min={0}
                step={10000}
                value={grossDiv}
                onChange={(e) => setGrossDiv(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ฐานภาษีบริษัท (%)</span>
              <select
                value={corpRate}
                onChange={(e) => setCorpRate(Number(e.target.value) as 20 | 23 | 25 | 30)}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              >
                <option value={20}>20% (ทั่วไป)</option>
                <option value={23}>23%</option>
                <option value={25}>25%</option>
                <option value={30}>30%</option>
              </select>
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ฐานภาษีคุณ (%)</span>
              <select
                value={personalTaxRate}
                onChange={(e) => setPersonalTaxRate(Number(e.target.value))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              >
                {[0, 5, 10, 15, 20, 25, 30, 35].map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-200 pt-3 font-mono text-xs tabular-nums dark:border-slate-800">
            <div>
              <div className="font-sans text-[11px] text-slate-500">หัก 10% จบเลย</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                {fmtThb(divTaxResult.netIfFinalTaxThb)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">ยื่นเครดิตภาษี</div>
              <div className="mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {fmtThb(divTaxResult.netIfClaimCreditThb)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">ส่วนต่างสุทธิ</div>
              <div
                className={`mt-0.5 text-sm font-bold ${
                  divTaxResult.advantageThb >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {divTaxResult.advantageThb >= 0 ? '+' : ''}
                {fmtThb(divTaxResult.advantageThb)}
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            {divTaxResult.recommendationTh}
          </p>
        </div>

        {/* Debt Avalanche vs Snowball */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                แผนปลดหนี้ (Avalanche vs Snowball)
              </h3>
            </div>
            <label className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-500">เงินโปะเพิ่ม/เดือน:</span>
              <input
                type="number"
                min={0}
                step={1000}
                value={extraDebtPay}
                onChange={(e) => setExtraDebtPay(Math.max(0, Number(e.target.value) || 0))}
                className="min-h-[36px] w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="mt-3 space-y-2">
            {debts.map((d, idx) => (
              <div key={d.id} className="grid grid-cols-12 items-center gap-2 text-xs">
                <span className="col-span-4 truncate font-medium text-slate-800 dark:text-slate-200">{d.name}</span>
                <input
                  type="number"
                  aria-label={`ยอดหนี้ ${d.name}`}
                  value={d.balanceThb}
                  onChange={(e) => {
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setDebts((prev) => prev.map((x, i) => (i === idx ? { ...x, balanceThb: v } : x)));
                  }}
                  className="col-span-5 min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-right tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
                <span className="col-span-3 text-right font-mono text-[11px] text-rose-600 dark:text-rose-400">
                  {d.aprPct}%/ปี
                </span>
              </div>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2.5 border-t border-slate-200 pt-3 font-mono text-xs tabular-nums dark:border-slate-800">
            <div>
              <div className="font-sans text-[11px] text-slate-500">Avalanche จบใน</div>
              <div className="font-bold text-slate-900 dark:text-slate-100">{debtPlan.avalancheMonths} เดือน</div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">ดอกเบี้ยรวม</div>
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {fmtThb(debtPlan.avalancheInterestThb)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">ประหยัดกว่า Snowball</div>
              <div className="font-bold text-emerald-600 dark:text-emerald-400">
                +{fmtThb(debtPlan.interestSavedByAvalancheThb)}
              </div>
            </div>
          </div>
          <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-300">{debtPlan.summaryTh}</p>
        </div>
      </section>

      {/* 3. 3-BUCKET RETIREMENT MONTE CARLO SURVIVAL (1,000 SIMULATED PATHS) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                แผนเกษียณ 3 ถัง &amp; จำลอง Monte Carlo 1,000 เส้นทาง (โอกาสรอดไม่เงินหมด)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              แบ่งเงินเกษียณเป็น ถังเงินสด 2 ปี + ถังพันธบัตร 5 ปี + ถังหุ้นเติบโต โดยเติมถังเงินสดเฉพาะปีที่ตลาดหุ้นบวกเพื่อกันขายหุ้นตอนตลาดตก
            </p>
          </div>
          <div className="rounded-lg bg-slate-50/90 px-3.5 py-2 text-right font-mono tabular-nums dark:bg-slate-950/60">
            <div className="font-sans text-[11px] text-slate-500">โอกาสรอด 1,000 รอบ</div>
            <div
              className={`text-xl font-bold ${
                mcRet.survivalRatePct >= 90
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : mcRet.survivalRatePct >= 75
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {mcRet.survivalRatePct.toFixed(1)}%
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <label className="block">
            <span className="text-slate-500">เงินก้อนวันเกษียณ (บาท)</span>
            <input
              type="number"
              step={500000}
              value={retCorpus}
              onChange={(e) => setRetCorpus(Math.max(100_000, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">ยอดถอนใช้ปีแรก (บาท/ปี)</span>
            <input
              type="number"
              step={30000}
              value={retAnnualDraw}
              onChange={(e) => setRetAnnualDraw(Math.max(50_000, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">จำนวนปีหลังเกษียณ</span>
            <input
              type="number"
              min={5}
              max={45}
              value={retYears}
              onChange={(e) => setRetYears(Math.min(45, Math.max(5, Number(e.target.value) || 25)))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">เงินเฟ้อเฉลี่ย (%/ปี)</span>
            <input
              type="number"
              step={0.5}
              value={retInf}
              onChange={(e) => setRetInf(Math.min(10, Math.max(0, Number(e.target.value) || 0)))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 font-mono text-xs tabular-nums dark:border-slate-800 sm:grid-cols-5">
          <div>
            <div className="font-sans text-[11px] text-slate-500">ถัง 1: เงินสด (2 ปี)</div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">{fmtThb(mcRet.bucketCashThb)}</div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500">ถัง 2: พันธบัตร (5 ปี)</div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">{fmtThb(mcRet.bucketBondThb)}</div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500">ถัง 3: หุ้นเติบโต</div>
            <div className="mt-0.5 text-sm font-bold text-sky-700 dark:text-sky-400">{fmtThb(mcRet.bucketGrowthThb)}</div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500">เหลือปลายทาง (กรณีกลาง)</div>
            <div className="mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">{fmtThb(mcRet.medianEndingThb)}</div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500">กรณีแย่สุด 10% (P10)</div>
            <div className="mt-0.5 text-sm font-bold text-rose-600 dark:text-rose-400">{fmtThb(mcRet.p10WorstEndingThb)}</div>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>{mcRet.verdictTh}</span>
        </div>
      </section>
        </>
      )}
    </div>
  );
};
