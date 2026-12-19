import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Dice5,
  Grid2x2,
  ShieldAlert,
  Swords,
} from 'lucide-react';
import type {
  CorrelationReport,
  HeadToHeadArenaReport,
  ProStressReport,
} from '../lib/proLabEngine';
import type { DisplayCurrency } from '../lib/apiClient';
import {
  fetchCorrelationMatrix,
  fetchHeadToHeadArena,
  fetchProStress,
  formatCurrencyFromThb,
} from '../lib/apiClient';

const ASSET_OPTIONS = [
  { id: 'SPY', label: 'SPY (S&P 500 · 26 ปี)' },
  { id: 'QQQ', label: 'QQQ (Nasdaq 100 · 26 ปี)' },
  { id: 'GLD', label: 'GLD (ทองคำโลก · 22 ปี)' },
  { id: 'TLT', label: 'TLT (พันธบัตรสหรัฐฯ 20Y)' },
  { id: 'MSTR', label: 'MSTR (Proxy BTC · 26 ปี)' },
  { id: 'THD', label: 'THD (หุ้นไทย ETF · 18 ปี)' },
  { id: 'ETHE', label: 'ETHE (Ethereum · 7 ปี)' },
  { id: 'IBIT', label: 'IBIT (Bitcoin ETF · 2024–26)' },
] as const;

const STRATEGY_OPTIONS = [
  { id: 'champion', label: 'ตัวควบคุมหลัก (EMA 12/34 · สมดุล)' },
  { id: 'turtle', label: 'Turtle Trend (EMA 20/55 · ตามเทรนด์ใหญ่)' },
  { id: 'defensive_mr', label: 'สายช้อนแนวรับ (RSI Mean-Revert · SL แคบ)' },
] as const;

const ARENA_COLORS = ['#0284c7', '#10b981', '#f59e0b', '#e11d48'];

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

/** Synchronized 4-Contender SVG Equity Chart for Head-to-Head Arena */
const ArenaMultiLineSvg: React.FC<{ report: HeadToHeadArenaReport }> = ({ report }) => {
  const contenders = report.contenders;
  if (!contenders.length) return null;

  const allVals = contenders.flatMap((c) => c.curve);
  const minVal = Math.min(80, ...allVals);
  const maxVal = Math.max(120, ...allVals);
  const span = Math.max(10, maxVal - minVal);

  const w = 680;
  const h = 210;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const toY = (v: number) => padT + ((maxVal - v) / span) * innerH;
  const baselineY = toY(100);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-52 w-full min-w-[360px]"
        role="img"
        aria-label={`กราฟเปรียบเทียบผลตอบแทน 4 วิธีของ ${report.symbol}`}
      >
        {/* Horizontal Gridlines */}
        {[maxVal, (maxVal + minVal) / 2, minVal].map((v, i) => {
          const y = toY(v);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                {v.toFixed(0)}
              </text>
            </g>
          );
        })}

        {/* 100 Start Reference */}
        {baselineY >= padT && baselineY <= h - padB && (
          <line
            x1={padL}
            y1={baselineY}
            x2={w - padR}
            y2={baselineY}
            stroke="currentColor"
            strokeDasharray="4 3"
            className="text-slate-400 dark:text-slate-600"
          />
        )}

        {/* 4 Contender Curves */}
        {contenders.map((c, ci) => {
          const pts = c.curve.length >= 2 ? c.curve : [100, 100];
          const path = pts
            .map((v, i) => {
              const x = padL + (i / Math.max(1, pts.length - 1)) * innerW;
              return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${toY(v).toFixed(1)}`;
            })
            .join(' ');
          return (
            <path
              key={c.id}
              d={path}
              fill="none"
              stroke={ARENA_COLORS[ci % ARENA_COLORS.length]}
              strokeWidth={ci < 2 ? 2.2 : 1.9}
              strokeOpacity={0.92}
            />
          );
        })}

        <text
          x={padL}
          y={h - 6}
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {report.dateStart} (ฐานดัชนี = 100)
        </text>
        <text
          x={w - padR}
          y={h - 6}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {report.dateEnd}
        </text>
      </svg>
    </div>
  );
};

interface ProStressArenaPanelProps {
  currency?: DisplayCurrency;
  usdThb?: number;
}

export const ProStressArenaPanel: React.FC<ProStressArenaPanelProps> = ({
  currency = 'THB',
  usdThb = 33.86,
}) => {
  // #1 + #2 + #9 Controls
  const [symbol, setSymbol] = useState('SPY');
  const [strategy, setStrategy] = useState('champion');
  const [slippageBps, setSlippageBps] = useState(5);
  const [fundingAnnualPct, setFundingAnnualPct] = useState(0);
  const [fxTaxDragPct, setFxTaxDragPct] = useState(0.4);
  const [stressReport, setStressReport] = useState<ProStressReport | null>(null);
  const [loadingStress, setLoadingStress] = useState(true);
  const [stressError, setStressError] = useState<string | null>(null);

  // #11 Arena Controls
  const [arenaYears, setArenaYears] = useState(5);
  const [arenaMonthlyThb, setArenaMonthlyThb] = useState(5000);
  const [arenaReport, setArenaReport] = useState<HeadToHeadArenaReport | null>(null);
  const [loadingArena, setLoadingArena] = useState(true);
  const [arenaError, setArenaError] = useState<string | null>(null);

  // #8 Correlation Matrix Controls
  const [corrDays, setCorrDays] = useState(252);
  const [corrReport, setCorrReport] = useState<CorrelationReport | null>(null);
  const [loadingCorr, setLoadingCorr] = useState(true);
  const [corrError, setCorrError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingStress(true);
    setStressError(null);
    fetchProStress({
      symbol,
      strategy,
      slippageBps,
      fundingAnnualPct,
      fxTaxDragPct,
    }).then((res) => {
      if (!active) return;
      if (res?.ok && res.report) {
        setStressReport(res.report);
      } else {
        setStressReport(null);
        setStressError(res?.error || 'ไม่สามารถโหลดผลทดสอบวิกฤตย้อนหลังได้');
      }
      setLoadingStress(false);
    });
    return () => {
      active = false;
    };
  }, [symbol, strategy, slippageBps, fundingAnnualPct, fxTaxDragPct]);

  useEffect(() => {
    let active = true;
    setLoadingArena(true);
    setArenaError(null);
    fetchHeadToHeadArena({
      symbol,
      years: arenaYears,
      monthlyThb: arenaMonthlyThb,
      slippageBps,
      fundingAnnualPct,
      fxTaxDragPct,
    }).then((res) => {
      if (!active) return;
      if (res?.ok && res.report) {
        setArenaReport(res.report);
      } else {
        setArenaReport(null);
        setArenaError(res?.error || 'ไม่สามารถโหลดสังเวียนประชันผลตอบแทนได้');
      }
      setLoadingArena(false);
    });
    return () => {
      active = false;
    };
  }, [symbol, arenaYears, arenaMonthlyThb, slippageBps, fundingAnnualPct, fxTaxDragPct]);

  useEffect(() => {
    let active = true;
    setLoadingCorr(true);
    setCorrError(null);
    fetchCorrelationMatrix('SPY,QQQ,GLD,TLT,IBIT,ETHE,MSTR,THD', corrDays).then((res) => {
      if (!active) return;
      if (res?.ok && res.report) {
        setCorrReport(res.report);
      } else {
        setCorrReport(null);
        setCorrError(res?.error || 'ไม่สามารถคำนวณตารางสหสัมพันธ์ได้');
      }
      setLoadingCorr(false);
    });
    return () => {
      active = false;
    };
  }, [corrDays]);

  return (
    <div className="space-y-6">
      {/* ==================== #1 + #9 MULTI-YEAR STRESS TEST & REALISTIC FRICTION ==================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ทดสอบข้ามวิกฤตย้อนหลังสูงสุด 26 ปี & แบบจำลองต้นทุนจริง (Multi-Regime + Friction Stress)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              รันบนแท่งเทียนรายวันจริงจากดิสก์ ครอบคลุมวิกฤตแฮมเบอร์เกอร์ 2008, โควิด 2020, ตลาดหมีเงินเฟ้อ 2022 และยุค AI 2024–2026
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="เลือกสินทรัพย์ย้อนหลัง"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {ASSET_OPTIONS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
            <select
              aria-label="เลือกสูตรกลยุทธ์ทดสอบ"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {STRATEGY_OPTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* #9 Realistic Friction Toggles */}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-slate-200 py-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">สลิปเพจ (Slippage):</span>
            <button
              type="button"
              onClick={() => setSlippageBps(5)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition ${
                slippageBps === 5
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              ปกติ (5 bps)
            </button>
            <button
              type="button"
              onClick={() => setSlippageBps(15)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition ${
                slippageBps === 15
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              วิกฤต 3× (15 bps)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">ดอกเบี้ย Funding คริปโต:</span>
            <button
              type="button"
              onClick={() => setFundingAnnualPct(0)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition ${
                fundingAnnualPct === 0
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              Spot (0%)
            </button>
            <button
              type="button"
              onClick={() => setFundingAnnualPct(10)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition ${
                fundingAnnualPct === 10
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              Perp (+10%/ปี)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">ค่าแลกเงิน/ภาษี:</span>
            <button
              type="button"
              onClick={() => setFxTaxDragPct(0.4)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition ${
                fxTaxDragPct === 0.4
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              0.4%
            </button>
            <button
              type="button"
              onClick={() => setFxTaxDragPct(2.0)}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-2.5 py-1.5 font-medium transition ${
                fxTaxDragPct === 2.0
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              2.0% (โหด)
            </button>
          </div>
        </div>

        {loadingStress ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            กำลังคำนวณแท่งเทียนจริงย้อนหลังและจำลอง Monte Carlo 1,000 เส้นทาง...
          </div>
        ) : stressError || !stressReport ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            {stressError || 'ไม่มีข้อมูลแท่งเทียนย้อนหลังสำหรับสินทรัพย์ที่เลือก'}
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            {/* Full-Period Metrics Strip */}
            <div className="grid grid-cols-2 gap-4 font-mono tabular-nums sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  ช่วงข้อมูลจริง ({stressReport.totalBars.toLocaleString()} วัน)
                </div>
                <div className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {stressReport.dateStart} → {stressReport.dateEnd}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  กำไรสุทธิจริง (หลังหักทุกต้นทุน)
                </div>
                <div
                  className={`mt-0.5 text-base font-bold ${
                    stressReport.fullPeriod.netReturnPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {fmtPct(stressReport.fullPeriod.netReturnPct)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  กำไรก่อนหักต้นทุน / ค่าเสียดทาน
                </div>
                <div className="mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {fmtPct(stressReport.fullPeriod.grossReturnPct)} · โดนหัก{' '}
                  <span className="text-rose-600 dark:text-rose-400">
                    -{stressReport.fullPeriod.frictionDragPct.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  เทียบซื้อถือเฉยๆ (Buy & Hold)
                </div>
                <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                  {fmtPct(stressReport.fullPeriod.buyHoldReturnPct)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  ย่อลึกสุด Backtest (Max DD)
                </div>
                <div className="mt-0.5 text-base font-bold text-rose-600 dark:text-rose-400">
                  -{stressReport.fullPeriod.maxDrawdownPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  จำนวนไม้ / Win Rate
                </div>
                <div className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {stressReport.fullPeriod.trades} ไม้ · {stressReport.fullPeriod.winRatePct.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* 4 Historical Crisis Windows */}
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                ผลทดสอบเจาะจง 4 ช่วงวิกฤตประวัติศาสตร์ (รอดหรือพังตอนตลาดถล่ม?)
              </h3>
              <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {stressReport.regimes.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg bg-slate-50/90 p-3.5 text-xs dark:bg-slate-950/60"
                  >
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {r.labelTh}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {r.period} ({r.barsCount} วัน)
                    </div>
                    <div className="mt-2.5 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400">สูตรนี้:</span>
                      <strong
                        className={
                          r.netReturnPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {fmtPct(r.netReturnPct)}
                      </strong>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400">ถือเฉยๆ:</span>
                      <span className="text-slate-700 dark:text-slate-300">
                        {fmtPct(r.buyHoldReturnPct)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400">ย่อลึกสุด:</span>
                      <span className="text-rose-600 dark:text-rose-400">
                        -{r.maxDrawdownPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
                      {r.verdictTh}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* ==================== #2 MONTE CARLO 1,000-PATH & PERMUTATION P-VALUE ==================== */}
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Dice5 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    จำลองสุ่มลำดับ Monte Carlo {stressReport.monteCarlo.iterations.toLocaleString()} เส้นทาง + ทดสอบความฟลุ๊ค (Permutation p-value)
                  </h3>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  สุ่มจากไม้เทรดจริง {stressReport.monteCarlo.sampleTrades} ไม้
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-4 font-mono tabular-nums sm:grid-cols-3 lg:grid-cols-5">
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    ค่ากลาง (Median)
                  </div>
                  <div
                    className={`mt-0.5 text-base font-bold ${
                      stressReport.monteCarlo.medianReturnPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtPct(stressReport.monteCarlo.medianReturnPct)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    กรณีโชคร้ายสุด (5th %ile)
                  </div>
                  <div className="mt-0.5 text-base font-bold text-rose-600 dark:text-rose-400">
                    {fmtPct(stressReport.monteCarlo.p05WorstReturnPct)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    ย่อลึกสุดระดับ 95% (MC 95% DD)
                  </div>
                  <div className="mt-0.5 text-base font-bold text-rose-600 dark:text-rose-400">
                    -{stressReport.monteCarlo.mc95WorstDdPct.toFixed(1)}%
                  </div>
                  <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                    เทียบ Backtest -{stressReport.monteCarlo.backtestMaxDdPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    โอกาสขาดทุน (Prob of Loss)
                  </div>
                  <div className="mt-0.5 text-base font-bold text-amber-600 dark:text-amber-400">
                    {stressReport.monteCarlo.probOfLossPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    ค่าความฟลุ๊ค (p-value)
                  </div>
                  <div
                    className={`mt-0.5 text-base font-bold ${
                      stressReport.monteCarlo.permutationPValue <= 0.05
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    p = {stressReport.monteCarlo.permutationPValue.toFixed(3)}
                  </div>
                  <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                    เกณฑ์สถาบัน ≤ 0.05
                  </div>
                </div>
              </div>

              <p className="mt-3 text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-200">
                สรุปสถิติ: {stressReport.monteCarlo.skillVerdictTh}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* ==================== #11 HEAD-TO-HEAD ARENA ==================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Swords className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สังเวียนประชันตัวต่อตัว (Head-to-Head Arena: DCA vs ซื้อถือเฉยๆ vs บอทเทรด) · {symbol}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              เทียบให้เห็นจะๆ บนราคาจริงช่วงเวลาเดียวกัน ว่าการเทรดด้วยบอทชนะหรือแพ้การออม DCA / ซื้อถือเฉยๆ หลังหักค่าธรรมเนียม
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
              {[1, 3, 5, 10].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setArenaYears(yr)}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 font-mono font-medium transition ${
                    arenaYears === yr
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {yr} ปี
                </button>
              ))}
            </div>
            <select
              aria-label="งบออมต่อเดือน"
              value={arenaMonthlyThb}
              onChange={(e) => setArenaMonthlyThb(Number(e.target.value))}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value={3000}>{formatCurrencyFromThb(3000, currency, usdThb)}/เดือน</option>
              <option value={5000}>{formatCurrencyFromThb(5000, currency, usdThb)}/เดือน</option>
              <option value={10000}>{formatCurrencyFromThb(10000, currency, usdThb)}/เดือน</option>
              <option value={25000}>{formatCurrencyFromThb(25000, currency, usdThb)}/เดือน</option>
            </select>
          </div>
        </div>

        {loadingArena ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            กำลังคำนวณสังเวียนประชัน 4 แนวทาง...
          </div>
        ) : arenaError || !arenaReport ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            {arenaError || 'ไม่สามารถคำนวณผลประชันย้อนหลังสำหรับตัวเลือกนี้ได้'}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <ArenaMultiLineSvg report={arenaReport} />

            {/* Legend & Results Table */}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-2 font-medium">ผู้เข้าแข่งขัน</th>
                    <th className="px-2 py-2 text-right font-medium">เงินลงทุนรวม</th>
                    <th className="px-2 py-2 text-right font-medium">มูลค่าปลายทาง</th>
                    <th className="px-2 py-2 text-right font-medium">ผลตอบแทนสุทธิ</th>
                    <th className="px-2 py-2 text-right font-medium">XIRR ต่อปี</th>
                    <th className="pl-2 py-2 text-right font-medium">ย่อลึกสุด (Max DD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {arenaReport.contenders.map((c, idx) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: ARENA_COLORS[idx % ARENA_COLORS.length] }}
                          />
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {c.labelTh}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatCurrencyFromThb(c.investedThb, currency, usdThb)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatCurrencyFromThb(c.finalValueThb, currency, usdThb)}
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          c.netReturnPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtPct(c.netReturnPct)}
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          (c.annualizedXirrPct ?? 0) >= 0
                            ? 'text-sky-700 dark:text-sky-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {typeof c.annualizedXirrPct === 'number' ? `${fmtPct(c.annualizedXirrPct)}/ปี` : '—'}
                      </td>
                      <td className="pl-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        -{c.maxDrawdownPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-slate-100">บทเรียนตรงไปตรงมา: </strong>
              {arenaReport.honestLessonTh}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              หมายเหตุฐานทุน: Buy &amp; Hold / บอทลงเงินก้อน 100% ตั้งแต่วันแรกหลัง Warmup และหักต้นทุนสลิปเพจ/Funding/FX ตามค่าด้านบน ขณะที่ DCA ทยอยเติมเงินรายเดือน — คอลัมน์ XIRR ต่อปีถ่วงน้ำหนักเวลาเงินเข้าจริงเพื่อเทียบ DCA กับเงินก้อนอย่างยุติธรรม
            </p>
          </div>
        )}
      </section>

      {/* ==================== #8 PORTFOLIO CORRELATION MATRIX & CONCENTRATION TRAP RADAR ==================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Grid2x2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตารางความสัมพันธ์สินทรัพย์ & เรดาร์กับดักกระจายความเสี่ยงปลอม (Correlation Matrix)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ค่าใกล้ +1.00 แปลว่าขึ้นลงพร้อมกัน (ถือคู่กันไม่ได้ช่วยกระจายเสี่ยงจริง) · ค่าใกล้ 0 หรือติดลบ แปลว่าช่วยกันกระแทกพอร์ตได้ดีจริง
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
            {[
              { d: 90, label: '90 วัน' },
              { d: 252, label: '1 ปี' },
              { d: 504, label: '2 ปี' },
            ].map((opt) => (
              <button
                key={opt.d}
                type="button"
                onClick={() => setCorrDays(opt.d)}
                className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition ${
                  corrDays === opt.d
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loadingCorr ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            กำลังคำนวณค่าสหสัมพันธ์รายวันจริง...
          </div>
        ) : corrError || !corrReport ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            {corrError || 'ไม่สามารถคำนวณตารางสหสัมพันธ์ได้ในขณะนี้'}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-center font-mono text-xs tabular-nums">
                <thead>
                  <tr>
                    <th className="p-2 text-left font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      สินทรัพย์ ({corrReport.daysUsed} วันร่วม)
                    </th>
                    {corrReport.symbols.map((s) => (
                      <th key={s} className="p-2 font-semibold text-slate-700 dark:text-slate-300">
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {corrReport.symbols.map((rowSym, i) => (
                    <tr key={rowSym} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="p-2 text-left font-semibold text-slate-900 dark:text-slate-100">
                        {rowSym}
                      </td>
                      {corrReport.matrix[i]?.map((val, j) => {
                        const isDiag = i === j;
                        const cellCls = isDiag
                          ? 'bg-slate-100 text-slate-400 dark:bg-slate-800/70 dark:text-slate-500'
                          : val >= 0.72
                          ? 'bg-rose-100 font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : val >= 0.45
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
                          : val <= 0.1
                          ? 'bg-emerald-100 font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'text-slate-600 dark:text-slate-400';
                        return (
                          <td key={j} className={`p-2 ${cellCls}`}>
                            {val.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs dark:border-slate-800 md:grid-cols-2">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  กับดักกระจุกตัวปลอม (r ≥ 0.72 · ลงพร้อมกันหนัก)
                </div>
                <ul className="mt-2 space-y-1.5 text-slate-600 dark:text-slate-300">
                  {corrReport.traps.slice(0, 4).map((t, i) => (
                    <li key={i}>
                      <strong className="font-mono text-slate-900 dark:text-slate-100">{t.pair}</strong>:{' '}
                      {t.warningTh}
                    </li>
                  ))}
                  {corrReport.traps.length === 0 && (
                    <li>ไม่พบคู่สินทรัพย์ที่ซ้อนทับเกิน 0.72 ในช่วงเวลานี้</li>
                  )}
                </ul>
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  คู่กันกระแทกพอร์ตของจริง (r ≤ 0.10 · กระจายเสี่ยงได้จริง)
                </div>
                <ul className="mt-2 space-y-1.5 text-slate-600 dark:text-slate-300">
                  {corrReport.hedges.slice(0, 4).map((h, i) => (
                    <li key={i}>
                      <strong className="font-mono text-slate-900 dark:text-slate-100">{h.pair}</strong>:{' '}
                      {h.noteTh}
                    </li>
                  ))}
                  {corrReport.hedges.length === 0 && (
                    <li>ช่วงนี้สินทรัพย์ส่วนใหญ่เคลื่อนไหวคล้อยตามกัน ควรเผื่อเงินสด/พันธบัตรระยะสั้น</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
