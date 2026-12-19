import React, { useMemo, useState } from 'react';
import { FileSearch, Search } from 'lucide-react';
import type { InvestmentHubData } from '../lib/apiClient';
import { evaluateStockForensics } from '../lib/forensicsEngine';

interface ForensicsThaiPanelProps {
  hub: InvestmentHubData | null;
  /** @deprecated Thai personal-finance calculators live exclusively in Room 1 (PortfolioCrashView). */
  hideThaiCalculators?: boolean;
}

export const ForensicsThaiPanel: React.FC<ForensicsThaiPanelProps> = ({ hub }) => {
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

  return (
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
            ตรวจจับกับดักหุ้นถูก ความเสี่ยงล้มละลาย ความเสี่ยงคุณภาพกำไร และอัตราโตที่ราคาตลาดคาดหวัง — หากข้อมูลงบไม่ครบจะแสดง N/A อย่างตรงไปตรงมา
          </p>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-44">
            <Search className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาหุ้น..."
              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto">
            {(['ALL', 'A', 'B', 'C', 'D'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGradeFilter(g)}
                className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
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
              const altmanUnavailable = row.isIndexOrEtf || row.altmanZScore <= 0;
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
                      {row.piotroskiLabelTh.includes('N/A') ? 'N/A' : `${row.piotroskiFScore}/9`}
                    </td>
                    {altmanUnavailable ? (
                      <>
                        <td className="px-2 py-2.5 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {row.isIndexOrEtf ? 'N/A (ดัชนี/ETF)' : 'N/A (งบไม่ครบ)'}
                        </td>
                        <td className="px-2 py-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {row.isIndexOrEtf ? 'N/A (ดัชนี/ETF)' : 'N/A (งบไม่ครบ)'}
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
  );
};
