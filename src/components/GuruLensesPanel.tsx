import React, { useMemo, useState } from 'react';
import {
  Award,
  Briefcase,
  Calculator,
  Filter,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  computeTurtleAtrPosition,
  evaluateSixGuruLenses,
} from '../lib/proLabEngine';
import type {
  DisplayCurrency,
  HomeBootstrapData,
  InstitutionalQuantData,
  InvestmentHubData,
} from '../lib/apiClient';

interface GuruLensesPanelProps {
  hub: InvestmentHubData | null;
  bootstrap: HomeBootstrapData | null;
  institutional: InstitutionalQuantData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  onInspectChart?: (symbol: string) => void;
  hidePortfolios?: boolean;
}

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export const GuruLensesPanel: React.FC<GuruLensesPanelProps> = ({
  hub,
  bootstrap,
  institutional,
  onInspectChart,
  hidePortfolios = false,
}) => {
  const stocks = hub?.stock_fundamentals || [];
  const portfolios = hub?.popular_portfolios || [];

  const { lenses, minerviniBoard } = useMemo(
    () =>
      evaluateSixGuruLenses({
        bootstrap,
        institutional,
        stocks,
      }),
    [bootstrap, institutional, stocks]
  );

  // Interactive Turtle Traders ATR (N) Volatility Position Sizer
  const [capital, setCapital] = useState(100000);
  const [riskPct, setRiskPct] = useState(1.0);
  const [entryPrice, setEntryPrice] = useState(150);
  const [atrVal, setAtrVal] = useState(4.5);
  const [atrMult, setAtrMult] = useState(2.0);

  const turtleSizing = useMemo(
    () =>
      computeTurtleAtrPosition({
        accountCapital: capital,
        riskPerTradePct: riskPct,
        entryPrice,
        atrValue: atrVal,
        stopAtrMultiple: atrMult,
      }),
    [capital, riskPct, entryPrice, atrVal, atrMult]
  );

  const [selectedGuruId, setSelectedGuruId] = useState<string>('');
  const activeGuru = useMemo(() => {
    if (!lenses.length) return null;
    return lenses.find((g) => g.id === selectedGuruId) || lenses[0];
  }, [lenses, selectedGuruId]);

  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>('');
  const activePortfolio = useMemo(() => {
    if (!portfolios.length) return null;
    return portfolios.find((p) => p.id === selectedPortfolioId) || portfolios[0];
  }, [portfolios, selectedPortfolioId]);

  const [showAllMinervini, setShowAllMinervini] = useState(false);

  return (
    <div className="space-y-6">
      {/* 1. #4 Six Legendary Guru & Pro-Trader Frameworks (Compact Selector + Active Deep-Dive) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              เลนส์วิเคราะห์ตลาดจาก 6 สำนักเซียน &amp; เทรดเดอร์ระดับโลก (คลิกเลือกสำนักเพื่อดูรายละเอียด)
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            คำนวณสดจากข้อมูลจริงของวันนี้ ({stocks.length} หุ้น + VIX + Fear &amp; Greed)
          </span>
        </div>

        {/* 6-Guru Compact Selector Grid */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {lenses.map((g) => {
            const isSelected = activeGuru?.id === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGuruId(g.id)}
                className={`min-h-[76px] rounded-xl p-3.5 text-left transition ${
                  isSelected
                    ? 'border border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/30'
                    : 'bg-slate-50/90 hover:bg-slate-100 dark:bg-slate-950/60 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {g.guruName}
                    </div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {g.frameworkTh}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold ${
                      g.signalTone === 'bull'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : g.signalTone === 'bear'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {g.signalTone === 'bull'
                      ? 'เอื้ออำนวย'
                      : g.signalTone === 'bear'
                      ? 'เตือนระวัง'
                      : 'กลาง/คัดตัว'}
                  </span>
                </div>
                <p className="mt-2 line-clamp-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {g.liveVerdictTh}
                </p>
              </button>
            );
          })}
        </div>

        {/* Focused Active Guru Detail Panel */}
        {activeGuru && (
          <article className="mt-5 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {activeGuru.guruName}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {activeGuru.frameworkTh}
                </div>
              </div>
              <span
                className={`shrink-0 text-xs font-semibold ${
                  activeGuru.signalTone === 'bull'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : activeGuru.signalTone === 'bear'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {activeGuru.signalTone === 'bull'
                  ? 'ฝั่งเอื้ออำนวย'
                  : activeGuru.signalTone === 'bear'
                  ? 'ฝั่งเตือนระวัง'
                  : 'กลาง / คัดรายตัว'}
              </span>
            </div>

            <p className="text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-200">
              {activeGuru.liveVerdictTh}
            </p>

            <div className="grid grid-cols-1 gap-3 text-xs leading-relaxed sm:grid-cols-2">
              <div className="rounded-lg bg-slate-50/90 p-3.5 dark:bg-slate-950/60">
                <div className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  <TrendingUp className="h-3.5 w-3.5" />
                  ข้อดีของสำนักนี้
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{activeGuru.prosTh}</p>
              </div>
              <div className="rounded-lg bg-slate-50/90 p-3.5 dark:bg-slate-950/60">
                <div className="flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                  <TrendingDown className="h-3.5 w-3.5" />
                  ข้อเสีย &amp; จุดตายที่ต้องระวัง
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{activeGuru.consTh}</p>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-2.5 font-mono text-[11px] text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
              ตัวเลขจริงอ้างอิง: {activeGuru.metricsLineTh}
            </div>
          </article>
        )}
      </section>

      {/* 2. Mark Minervini SEPA Live Screener + Turtle ATR (N) Position Sizer */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Mark Minervini SEPA 6-Rule Live Screener */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตะแกรงสแกนสด Mark Minervini SEPA ({minerviniBoard.length} หุ้น)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAllMinervini((v) => !v)}
              className="min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-slate-800"
            >
              {showAllMinervini ? 'ย่อเหลือ 8 อันดับแรก' : `ดูครบทั้งหมด (${minerviniBoard.length})`}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            เช็ก 6 กฎเข้มงวด (ยืนเหนือเส้น 200 วัน · ใกล้ไฮ 52W · ฟื้นจากโลว์ +25% · โมเมนตัม 6M บวก · รายได้โต ≥10% · กำไรสุทธิ ≥10%) — ชี้ชัดว่าตัวไหนตกเกณฑ์ Stage 4 ห้ามรับมีด
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[500px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-2 font-medium">หุ้น</th>
                  <th className="px-2 py-2 text-center font-medium">คะแนน SEPA</th>
                  <th className="px-2 py-2 font-medium">สถานะ Stage</th>
                  <th className="px-2 py-2 font-medium">กฎที่ยังไม่ผ่าน (จุดเสี่ยง)</th>
                  {onInspectChart && <th className="pl-2 py-2 text-right font-medium">กราฟ</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(showAllMinervini ? minerviniBoard : minerviniBoard.slice(0, 8)).map((row) => (
                  <tr key={row.symbol}>
                    <td className="py-2.5 pr-2">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {row.symbol}
                      </div>
                      <div className="max-w-[130px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {row.name}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-center font-mono font-semibold tabular-nums">
                      <span
                        className={
                          row.isStage2
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.score <= 2
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {row.score}/6
                      </span>
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <span
                        className={
                          row.isStage2
                            ? 'font-medium text-emerald-700 dark:text-emerald-400'
                            : row.stageLabelTh.includes('Stage 4')
                            ? 'font-medium text-rose-600 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {row.stageLabelTh}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {row.failedRulesTh.length > 0
                        ? row.failedRulesTh.slice(0, 2).join(' · ')
                        : 'ผ่านครบทั้ง 6 กฎสำคัญ'}
                    </td>
                    {onInspectChart && (
                      <td className="pl-2 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectChart(row.symbol)}
                          className="min-h-[32px] rounded-md px-2 py-1 text-[11px] font-medium text-sky-600 transition hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-slate-800"
                        >
                          กราฟ →
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Turtle Traders ATR (N) Volatility Position Sizer */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              เครื่องคิดเลขขนาดไม้สูตร Turtle Traders (ATR / N)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            คำนวณจำนวนหุ้น/เหรียญที่ควรซื้อให้ตรงกับความผันผวนจริง (ATR) และล็อกเพดานกระจุกตัวไม่เกิน 25% ของพอร์ต
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ขนาดพอร์ตทั้งหมด</span>
              <input
                type="number"
                min={1000}
                step={5000}
                value={capital}
                onChange={(e) => setCapital(Math.max(1000, Number(e.target.value) || 0))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ยอมเสียได้/ไม้ (%)</span>
              <input
                type="number"
                min={0.25}
                max={5}
                step={0.25}
                value={riskPct}
                onChange={(e) => setRiskPct(Math.min(5, Math.max(0.25, Number(e.target.value) || 0.25)))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ราคาเข้าซื้อ (Entry)</span>
              <input
                type="number"
                min={0.01}
                step={1}
                value={entryPrice}
                onChange={(e) => setEntryPrice(Math.max(0.01, Number(e.target.value) || 0.01))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ค่าแกว่งเฉลี่ย ATR (N)</span>
              <input
                type="number"
                min={0.01}
                step={0.5}
                value={atrVal}
                onChange={(e) => setAtrVal(Math.max(0.01, Number(e.target.value) || 0.01))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">ระยะ Stop-Loss (เท่าของ ATR):</span>
            <div className="inline-flex gap-1">
              {[1.5, 2, 2.5, 3].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setAtrMult(m)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                    atrMult === m
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {m}×N
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 font-mono tabular-nums dark:border-slate-800">
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                จำนวนหน่วยที่ซื้อได้สูงสุด
              </div>
              <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                {turtleSizing.units.toLocaleString()} หน่วย
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                จุดตัดขาดทุน (Stop-Loss)
              </div>
              <div className="mt-0.5 text-lg font-bold text-rose-600 dark:text-rose-400">
                {turtleSizing.stopLossPrice.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                มูลค่าไม้ / สัดส่วนพอร์ต
              </div>
              <div className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                {turtleSizing.positionValue.toLocaleString()} ({turtleSizing.portfolioWeightPct}%)
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                งบเสี่ยงสูงสุดหากชน SL
              </div>
              <div className="mt-0.5 text-sm font-semibold text-amber-600 dark:text-amber-400">
                -{turtleSizing.riskBudget.toLocaleString()}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 3. #6 Six Classic Model Portfolios (Real 1Y DCA vs Smart DCA vs Lump-Sum + Pros/Cons) */}
      {!hidePortfolios && portfolios.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                6 สูตรพอร์ตต้นแบบระดับโลก (ทดสอบจริง 1 ปี: DCA vs Smart DCA vs เงินก้อนเดียว)
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              กดเลือกพอร์ตเพื่อดูสัดส่วนจริงและข้อดี-ข้อเสียของ DCA
            </span>
          </div>

          {/* 6 Portfolio Selector Grid */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {portfolios.map((p) => {
              const selected = activePortfolio?.id === p.id;
              const dcaRet = p.sim_1y?.dca_ret_pct ?? 0;
              const lumpRet = p.sim_1y?.lump_sum_ret_pct ?? 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPortfolioId(p.id)}
                  className={`min-h-[84px] rounded-xl p-4 text-left transition ${
                    selected
                      ? 'border border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/30'
                      : 'bg-slate-50/90 hover:bg-slate-100 dark:bg-slate-950/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {p.short_name_th || p.name_th}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {p.creator_or_style_th} · เสี่ยง {p.risk_score_1_to_10 ?? '—'}/10
                  </div>
                  <div className="mt-3 flex items-baseline justify-between font-mono text-xs tabular-nums">
                    <span>
                      DCA:{' '}
                      <strong
                        className={
                          dcaRet >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {fmtPct(dcaRet)}
                      </strong>
                    </span>
                    <span>
                      เงินก้อน:{' '}
                      <strong
                        className={
                          lumpRet >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {fmtPct(lumpRet)}
                      </strong>
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    ย่อลึกสุด DCA -{p.sim_1y?.max_dd_dca_pct?.toFixed(1) ?? '—'}% · ก้อนเดียว -
                    {p.sim_1y?.max_dd_lump_pct?.toFixed(1) ?? '—'}%
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Model Portfolio Deep Dive */}
          {activePortfolio && (
            <div className="mt-5 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activePortfolio.name_th}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    ระยะถือแนะนำ: {activePortfolio.horizon_th || '—'} · ปรับพอร์ต:{' '}
                    {activePortfolio.rebalance_rule_th || '—'} · เป้าหมายระยะยาว:{' '}
                    {activePortfolio.expected_cagr_range_th || '—'}
                  </p>
                </div>
              </div>

              {/* 1Y Real Comparison Strip */}
              {activePortfolio.sim_1y && (
                <div className="grid grid-cols-2 gap-4 border-y border-slate-200 py-3 font-mono text-xs tabular-nums dark:border-slate-800 sm:grid-cols-4">
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      DCA รายเดือน (1 ปี)
                    </div>
                    <div
                      className={`mt-0.5 text-sm font-semibold ${
                        activePortfolio.sim_1y.dca_ret_pct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtPct(activePortfolio.sim_1y.dca_ret_pct)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Smart DCA (ช้อนตอนย่อ)
                    </div>
                    <div
                      className={`mt-0.5 text-sm font-semibold ${
                        activePortfolio.sim_1y.smart_dca_ret_pct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtPct(activePortfolio.sim_1y.smart_dca_ret_pct)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      ลงก้อนเดียววันแรก
                    </div>
                    <div
                      className={`mt-0.5 text-sm font-semibold ${
                        activePortfolio.sim_1y.lump_sum_ret_pct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtPct(activePortfolio.sim_1y.lump_sum_ret_pct)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      จุดย่อลึกสุด (DCA vs ก้อนเดียว)
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-rose-600 dark:text-rose-400">
                      -{activePortfolio.sim_1y.max_dd_dca_pct.toFixed(1)}% / -
                      {activePortfolio.sim_1y.max_dd_lump_pct.toFixed(1)}%
                    </div>
                  </div>
                </div>
              )}

              {activePortfolio.sim_1y?.verdict_th && (
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {activePortfolio.sim_1y.lump_sum_ret_pct <= 0 &&
                  activePortfolio.sim_1y.verdict_th.includes('ขาขึ้นต่อเนื่อง')
                    ? `ผลทดสอบจริง 1 ปี: 'ลงเงินก้อนเดียววันแรก (Lump Sum)' อยู่ที่ ${fmtPct(
                        activePortfolio.sim_1y.lump_sum_ret_pct
                      )} ขาดทุนน้อยกว่า 'ทยอยออม DCA รายเดือน' ที่ได้ ${fmtPct(
                        activePortfolio.sim_1y.dca_ret_pct
                      )} (ต่างกัน ${fmtPct(
                        activePortfolio.sim_1y.lump_sum_ret_pct - activePortfolio.sim_1y.dca_ret_pct
                      )}) เนื่องจากราคาปรับลงช่วงท้ายรอบทำให้เงินเติมกลางรอบมีต้นทุนสูงกว่าต้นปี — แต่ DCA ช่วยจำกัดแรงเหวี่ยงระหว่างทางได้มาก (Max DD -${activePortfolio.sim_1y.max_dd_dca_pct.toFixed(
                        1
                      )}% vs เงินก้อน -${activePortfolio.sim_1y.max_dd_lump_pct.toFixed(
                        1
                      )}%) และ Smart DCA อยู่ที่ ${fmtPct(activePortfolio.sim_1y.smart_dca_ret_pct)}`
                    : activePortfolio.sim_1y.verdict_th}
                </p>
              )}

              {/* Allocations Table */}
              {activePortfolio.allocations && activePortfolio.allocations.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-1.5 pr-2 font-medium">สินทรัพย์</th>
                        <th className="px-2 py-1.5 font-medium">บทบาทในพอร์ต</th>
                        <th className="px-2 py-1.5 text-right font-medium">สัดส่วน</th>
                        <th className="px-2 py-1.5 text-right font-medium">ผลตอบแทน 1 ปีจริง</th>
                        {onInspectChart && <th className="pl-2 py-1.5 text-right font-medium">กราฟ</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {activePortfolio.allocations.map((a) => (
                        <tr key={a.symbol}>
                          <td className="py-2 pr-2">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {a.symbol}
                            </span>{' '}
                            <span className="text-slate-600 dark:text-slate-300">{a.name_th}</span>
                          </td>
                          <td className="px-2 py-2 text-slate-500 dark:text-slate-400">
                            {a.role_th || '—'}
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {a.weight_pct}%
                          </td>
                          <td
                            className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${
                              (a.ret_1y_pct ?? 0) >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtPct(a.ret_1y_pct)}
                          </td>
                          {onInspectChart && (
                            <td className="pl-2 py-2 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onInspectChart(a.symbol)}
                                className="min-h-[32px] rounded-md px-2 py-1 text-[11px] font-medium text-sky-600 transition hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-slate-800"
                              >
                                กราฟ →
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Honest DCA Pros & Cons */}
              {activePortfolio.dca_pros_cons && (
                <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs leading-relaxed dark:border-slate-800 md:grid-cols-2">
                  <div>
                    <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                      ข้อดีของแผนออมพอร์ตนี้
                    </div>
                    <ul className="mt-1.5 space-y-1.5 text-slate-600 dark:text-slate-300">
                      {(activePortfolio.dca_pros_cons.pros_th || []).slice(0, 3).map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-rose-700 dark:text-rose-400">
                      ข้อเสีย & จุดที่อาจทำให้ผิดหวัง
                    </div>
                    <ul className="mt-1.5 space-y-1.5 text-slate-600 dark:text-slate-300">
                      {(activePortfolio.dca_pros_cons.cons_th || []).slice(0, 3).map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {activePortfolio.dca_pros_cons?.how_to_fix_dca_cons_th && (
                <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
                  {activePortfolio.dca_pros_cons.how_to_fix_dca_cons_th}
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
