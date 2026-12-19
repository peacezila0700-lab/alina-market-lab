import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Cpu,
  Layers,
  ShieldCheck,
  Skull,
  TrendingUp,
} from 'lucide-react';
import {
  fetchGridVsMartingale,
  fetchOptionsIncome,
  fetchPairsSpread,
  fetchStrategyResearchBundle,
  formatCurrencyFromThb,
  type DisplayCurrency,
  type HomeBootstrapData,
  type StrategyResearchBundleResponse,
} from '../lib/apiClient';
import { buildTheoryCausalBrief } from '../lib/detailNarrator';
import type {
  GridVsMartingaleResult,
  OptionsIncomeReport,
  PairsSpreadReport,
} from '../lib/strategyPlaybookEngine';
import { DetailPageBar } from './DetailPageBar';

interface QuantPlaygroundPanelProps {
  bootstrap: HomeBootstrapData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
}

const LINE_COLORS = [
  'stroke-emerald-600 dark:stroke-emerald-400',
  'stroke-sky-600 dark:stroke-sky-400',
  'stroke-rose-600 dark:stroke-rose-400',
  'stroke-amber-600 dark:stroke-amber-400',
];

const DOT_COLORS = [
  'bg-emerald-600 dark:bg-emerald-400',
  'bg-sky-600 dark:bg-sky-400',
  'bg-rose-600 dark:bg-rose-400',
  'bg-amber-600 dark:bg-amber-400',
];

function downsample<T>(arr: T[], maxPts = 90): T[] {
  if (arr.length <= maxPts) return arr;
  const step = (arr.length - 1) / (maxPts - 1);
  const out: T[] = [];
  for (let i = 0; i < maxPts; i++) out.push(arr[Math.round(i * step)]);
  return out;
}

const NormalizedCurvesSvg: React.FC<{
  series: Array<{ id: string; label: string; curve: number[] }>;
  dateStart: string;
  dateEnd: string;
  ariaLabel: string;
}> = ({ series, dateStart, dateEnd, ariaLabel }) => {
  const sampled = series.map((s) => ({
    ...s,
    pts: downsample(s.curve.length >= 2 ? s.curve : [100, 100], 85),
  }));
  const allVals = sampled.flatMap((s) => s.pts);
  const minVal = Math.max(0, Math.min(...allVals) * 0.96);
  const maxVal = Math.max(minVal + 5, ...allVals) * 1.03;

  const w = 720;
  const h = 220;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const toX = (i: number, len: number) => padL + (i / Math.max(1, len - 1)) * innerW;
  const toY = (v: number) => padT + ((maxVal - v) / Math.max(1e-6, maxVal - minVal)) * innerH;

  return (
    <div className="w-full">
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${h}`} className="h-52 w-full min-w-[340px]" role="img" aria-label={ariaLabel}>
          {[maxVal, (maxVal + minVal) / 2, minVal].map((val, idx) => {
            const y = toY(val);
            return (
              <g key={idx}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="currentColor"
                  strokeDasharray="3 3"
                  className="text-slate-200 dark:text-slate-800"
                />
                <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                  {val.toFixed(0)}
                </text>
              </g>
            );
          })}
          {100 >= minVal && 100 <= maxVal && (
            <line
              x1={padL}
              y1={toY(100)}
              x2={w - padR}
              y2={toY(100)}
              stroke="currentColor"
              strokeDasharray="2 2"
              className="text-slate-400 dark:text-slate-600"
            />
          )}
          {sampled.map((s, idx) => {
            const d = s.pts
              .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i, s.pts.length).toFixed(1)} ${toY(v).toFixed(1)}`)
              .join(' ');
            return (
              <path
                key={s.id}
                d={d}
                fill="none"
                strokeWidth={idx === 0 ? 2.5 : 1.7}
                className={LINE_COLORS[idx % LINE_COLORS.length]}
              />
            );
          })}
          <text x={padL} y={h - 6} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
            {dateStart} (ฐาน 100)
          </text>
          <text x={w - padR} y={h - 6} textAnchor="end" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
            {dateEnd}
          </text>
        </svg>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {sampled.map((s, idx) => {
          const last = s.pts[s.pts.length - 1] ?? 100;
          const retPct = last - 100;
          return (
            <div key={s.id} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              <span className={`inline-block h-2 w-2 rounded-full ${DOT_COLORS[idx % DOT_COLORS.length]}`} />
              <span className="font-sans text-slate-700 dark:text-slate-300">{s.label}:</span>
              <span className={retPct >= 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-rose-600 dark:text-rose-400'}>
                {retPct >= 0 ? '+' : ''}
                {retPct.toFixed(1)}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const QuantPlaygroundPanel: React.FC<QuantPlaygroundPanelProps> = ({
  bootstrap,
  currency = 'THB',
  usdThb = 33.86,
}) => {
  const [symbol, setSymbol] = useState('SPY');
  const [years, setYears] = useState(3);
  const [sortBy, setSortBy] = useState<'sharpe' | 'return' | 'low_dd'>('sharpe');
  const [selectedTheoryId, setSelectedTheoryId] = useState<string>('');
  const [bundle, setBundle] = useState<StrategyResearchBundleResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Grid vs Martingale custom params
  const [gridRangePct, setGridRangePct] = useState(24);
  const [gridStepPct, setGridStepPct] = useState(5);
  const [martMult, setMartMult] = useState(2.0);
  const [customGrid, setCustomGrid] = useState<GridVsMartingaleResult | null>(null);
  const [loadingGrid, setLoadingGrid] = useState(false);

  // Pairs spread custom params
  const [pairSymA, setPairSymA] = useState('SPY');
  const [pairSymB, setPairSymB] = useState('QQQ');
  const [pairEntryZ, setPairEntryZ] = useState(2.0);
  const [customPairs, setCustomPairs] = useState<PairsSpreadReport | null>(null);
  const [loadingPairs, setLoadingPairs] = useState(false);

  // Options Income custom params
  const [optOtmPct, setOptOtmPct] = useState(5);
  const [customOpt, setCustomOpt] = useState<OptionsIncomeReport | null>(null);
  const [loadingOpt, setLoadingOpt] = useState(false);

  // Delta-Neutral Funding Carry calculator
  const liveBtcFunding = bootstrap?.macro_state?.btc_funding_annualised_pct ?? 8.8;
  const [carryCapitalThb, setCarryCapitalThb] = useState(500_000);
  const [carryAprPct, setCarryAprPct] = useState<number>(Number(liveBtcFunding.toFixed(1)));
  const [carryCostPct, setCarryCostPct] = useState(1.2);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchStrategyResearchBundle({ symbol, capital: 100_000, years }).then((res) => {
      if (!active) return;
      if (res && res.ok) setBundle(res);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [symbol, years]);

  useEffect(() => {
    if (!customGrid && bundle?.allTheories?.gridVsMartingale) {
      setCustomGrid(bundle.allTheories.gridVsMartingale);
    }
    if (!customPairs && bundle?.allTheories?.pairsReport) {
      setCustomPairs(bundle.allTheories.pairsReport);
    }
    if (!customOpt && bundle?.allTheories?.optionsReport) {
      setCustomOpt(bundle.allTheories.optionsReport);
    }
  }, [bundle, customGrid, customPairs, customOpt]);

  useEffect(() => {
    if (!selectedTheoryId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedTheoryId('');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedTheoryId]);

  const sortedTheories = useMemo(() => {
    const list = [...(bundle?.allTheories?.theories || [])];
    if (sortBy === 'return') return list.sort((a, b) => b.netReturnPct - a.netReturnPct);
    if (sortBy === 'low_dd') return list.sort((a, b) => a.maxDrawdownPct - b.maxDrawdownPct);
    return list.sort((a, b) => b.sharpe - a.sharpe);
  }, [bundle, sortBy]);

  const activeTheoryIndex = useMemo(
    () => sortedTheories.findIndex((t) => t.id === selectedTheoryId),
    [sortedTheories, selectedTheoryId]
  );

  const featuredTheory = useMemo(() => {
    if (activeTheoryIndex < 0) return null;
    return sortedTheories[activeTheoryIndex] || null;
  }, [sortedTheories, activeTheoryIndex]);

  const detailBrief = useMemo(
    () => (featuredTheory ? buildTheoryCausalBrief(featuredTheory) : null),
    [featuredTheory]
  );

  const detailChartSeries = useMemo(() => {
    if (!featuredTheory) return [];
    const out: Array<{ id: string; label: string; curve: number[] }> = [
      {
        id: featuredTheory.id,
        label: featuredTheory.nameTh.split('(')[0].trim(),
        curve: featuredTheory.curve,
      },
    ];
    if (featuredTheory.id !== 'buy_hold') {
      const bh = sortedTheories.find((x) => x.id === 'buy_hold');
      if (bh) {
        out.push({ id: bh.id, label: 'ซื้อถือ Buy & Hold (เทียบมาตรฐาน)', curve: bh.curve });
      }
    }
    return out;
  }, [featuredTheory, sortedTheories]);

  function openTheory(id: string) {
    setSelectedTheoryId(id);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function stepTheory(delta: number) {
    if (sortedTheories.length === 0 || activeTheoryIndex < 0) return;
    const nextIdx = (activeTheoryIndex + delta + sortedTheories.length) % sortedTheories.length;
    setSelectedTheoryId(sortedTheories[nextIdx].id);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function runCustomGrid() {
    setLoadingGrid(true);
    try {
      const res = await fetchGridVsMartingale({
        symbol,
        days: years * 252,
        rangePct: gridRangePct,
        stepDropPct: gridStepPct,
        multiplier: martMult,
      });
      if (res.ok && res.report) setCustomGrid(res.report);
    } finally {
      setLoadingGrid(false);
    }
  }

  async function runCustomPairs() {
    setLoadingPairs(true);
    try {
      const res = await fetchPairsSpread({
        symA: pairSymA,
        symB: pairSymB,
        days: years * 252,
        entryZ: pairEntryZ,
      });
      if (res.ok && res.report) setCustomPairs(res.report);
    } finally {
      setLoadingPairs(false);
    }
  }

  async function runCustomOpt() {
    setLoadingOpt(true);
    try {
      const res = await fetchOptionsIncome({
        symbol,
        days: years * 252,
        otmPct: optOtmPct,
      });
      if (res.ok && res.report) setCustomOpt(res.report);
    } finally {
      setLoadingOpt(false);
    }
  }

  const carryStats = useMemo(() => {
    const netPct = Math.max(-5, carryAprPct - carryCostPct);
    const annualIncomeThb = carryCapitalThb * (netPct / 100);
    const monthlyIncomeThb = annualIncomeThb / 12;
    return { netPct, annualIncomeThb, monthlyIncomeThb };
  }, [carryCapitalThb, carryAprPct, carryCostPct]);

  const activeGrid = customGrid || bundle?.allTheories?.gridVsMartingale || null;
  const activePairs = customPairs || bundle?.allTheories?.pairsReport || null;
  const activeOpt = customOpt || bundle?.allTheories?.optionsReport || null;

  // ==================== DEDICATED THEORY DETAIL PAGE ====================
  if (featuredTheory && detailBrief && bundle) {
    const showGridSim = featuredTheory.id === 'grid_bot' || featuredTheory.id === 'martingale_trap';
    const showPairsSim = featuredTheory.id === 'pairs_stat_arb';
    const showOptionsSim =
      featuredTheory.id === 'covered_call' ||
      featuredTheory.id === 'wheel_options' ||
      featuredTheory.id === 'protective_collar';
    const showCarrySim = featuredTheory.id === 'funding_carry';

    return (
      <div className="space-y-5">
        <DetailPageBar
          backLabel="กลับหน้ารวม 14 ทฤษฎี"
          title={featuredTheory.nameTh}
          subtitle={`${bundle.resolvedSymbol} · ${featuredTheory.familyTh} · ${featuredTheory.horizonTh} · ${years} ปีล่าสุด`}
          positionLabel={`${activeTheoryIndex + 1} / ${sortedTheories.length}`}
          onBack={() => openTheory('')}
          onPrev={() => stepTheory(-1)}
          onNext={() => stepTheory(1)}
        />

        {/* Headline Stats + Profit/Loss Ratio + Plain-Thai WHY Reasoning */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{featuredTheory.mechanismTh}</span>
            <span className="font-mono tabular-nums">
              {bundle.allTheories.dateStart} → {bundle.allTheories.dateEnd}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 font-mono text-xs tabular-nums dark:bg-slate-950/70 sm:grid-cols-5">
            <div>
              <div className="font-sans text-[11px] text-slate-500">กำไรรวมสุทธิ</div>
              <div
                className={`mt-0.5 text-lg font-bold ${
                  featuredTheory.netReturnPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {featuredTheory.netReturnPct >= 0 ? '+' : ''}
                {featuredTheory.netReturnPct.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">เฉลี่ยต่อปี (CAGR)</div>
              <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                {featuredTheory.cagrPct >= 0 ? '+' : ''}
                {featuredTheory.cagrPct.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">ย่อลึกสุด (Max DD)</div>
              <div className="mt-0.5 text-lg font-bold text-rose-600 dark:text-rose-400">
                -{featuredTheory.maxDrawdownPct.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">Sharpe / DSR</div>
              <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                {featuredTheory.sharpe.toFixed(2)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({(featuredTheory.dsrProb * 100).toFixed(0)}%)
                </span>
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500">จำนวนไม้ทั้งหมด</div>
              <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                {featuredTheory.trades} ไม้
              </div>
            </div>
          </div>

          {/* Win vs Loss Proportion Bar */}
          {featuredTheory.trades > 0 && (
            <div className="mt-4 space-y-1.5 text-xs">
              <div className="flex justify-between font-mono tabular-nums">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  ไม้กำไร {detailBrief.winSharePct.toFixed(0)}% ({detailBrief.winTrades} ไม้)
                </span>
                <span className="font-semibold text-rose-700 dark:text-rose-400">
                  ไม้ขาดทุน {detailBrief.lossSharePct.toFixed(0)}% ({detailBrief.lossTrades} ไม้)
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-rose-500/80 dark:bg-rose-500/70">
                <div
                  className="h-full bg-emerald-500 dark:bg-emerald-400"
                  style={{ width: `${Math.max(4, Math.min(96, detailBrief.winSharePct))}%` }}
                />
              </div>
            </div>
          )}

          {/* Causal WHY Reasoning */}
          <div className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ทำไมสูตรนี้ถึงได้ผลลัพธ์แบบนี้? ({detailBrief.headlineTh})
            </h3>
            <ul className="space-y-1.5 leading-relaxed text-slate-700 dark:text-slate-300">
              {detailBrief.reasonsWhyTh.map((reason, idx) => (
                <li key={idx}>• {reason}</li>
              ))}
            </ul>
            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <div className="rounded-lg bg-emerald-50/70 p-3 text-slate-700 dark:bg-emerald-950/25 dark:text-slate-300">
                <div className="font-semibold text-emerald-800 dark:text-emerald-400">
                  ตลาดแบบไหนที่ทฤษฎีนี้ได้เปรียบ
                </div>
                <p className="mt-1 leading-relaxed">{detailBrief.strengthRegimeTh}</p>
              </div>
              <div className="rounded-lg bg-rose-50/70 p-3 text-slate-700 dark:bg-rose-950/25 dark:text-slate-300">
                <div className="font-semibold text-rose-800 dark:text-rose-400">
                  จุดตายและเหตุผลที่อาจขาดทุนหนัก
                </div>
                <p className="mt-1 leading-relaxed">{detailBrief.weaknessOrTrapTh}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Dedicated Equity Curve for THIS theory only */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              กราฟเส้นเติบโตของทุนฐาน 100 ({featuredTheory.nameTh.split('(')[0].trim()} vs Buy &amp; Hold)
            </h3>
            <div className="flex gap-1">
              {(['SPY', 'QQQ', 'BTC', 'ETH', 'GLD'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSymbol(s)}
                  className={`min-h-[30px] rounded-md px-2 font-mono text-[11px] font-semibold transition ${
                    symbol === s
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <NormalizedCurvesSvg
            series={detailChartSeries}
            dateStart={bundle.allTheories.dateStart}
            dateEnd={bundle.allTheories.dateEnd}
            ariaLabel={`กราฟเปรียบเทียบ ${featuredTheory.nameTh} บน ${bundle.resolvedSymbol}`}
          />
        </section>

        {/* Contextual Parameter Simulator (ONLY shown when matching this specific theory) */}
        {showGridSim && activeGrid && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              จำลองปรับพารามิเตอร์ Grid vs Martingale บน {bundle.resolvedSymbol}
            </h3>
            <div className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3.5 text-xs dark:bg-slate-950/60">
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">กรอบ Grid กว้าง (±%)</span>
                <input
                  type="number"
                  min={8}
                  max={60}
                  step={2}
                  value={gridRangePct}
                  onChange={(e) => setGridRangePct(Math.max(8, Math.min(60, Number(e.target.value) || 24)))}
                  className="mt-1 block min-h-[36px] w-24 rounded-md border border-slate-200 bg-white px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ระยะถัว Martingale ลง (%)</span>
                <input
                  type="number"
                  min={2}
                  max={20}
                  step={1}
                  value={gridStepPct}
                  onChange={(e) => setGridStepPct(Math.max(2, Math.min(20, Number(e.target.value) || 5)))}
                  className="mt-1 block min-h-[36px] w-28 rounded-md border border-slate-200 bg-white px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ตัวคูณเบิ้ลไม้ (×)</span>
                <input
                  type="number"
                  min={1.2}
                  max={3.0}
                  step={0.1}
                  value={martMult}
                  onChange={(e) => setMartMult(Math.max(1.2, Math.min(3.0, Number(e.target.value) || 2)))}
                  className="mt-1 block min-h-[36px] w-24 rounded-md border border-slate-200 bg-white px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <button
                type="button"
                disabled={loadingGrid}
                onClick={() => void runCustomGrid()}
                className="min-h-[36px] rounded-lg bg-sky-600 px-3.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {loadingGrid ? 'กำลังจำลอง...' : 'จำลองเทียบ Grid vs Martingale'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-4 text-xs dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-sky-700 dark:text-sky-400">
                  <Layers className="h-4 w-4" />
                  Grid Bot (เก็บส่วนต่างโซนแกว่งตัว)
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div>
                    <div className="font-sans text-[11px] text-slate-500">ผลรวมสุทธิ</div>
                    <div className={`text-base font-bold ${activeGrid.grid.netReturnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {activeGrid.grid.netReturnPct >= 0 ? '+' : ''}
                      {activeGrid.grid.netReturnPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500">ย่อลึกสุด</div>
                    <div className="text-base font-bold text-rose-600 dark:text-rose-400">
                      -{activeGrid.grid.maxDrawdownPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500">รอบเก็บกำไร</div>
                    <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {activeGrid.grid.completedRoundTrips} รอบ
                    </div>
                  </div>
                </div>
                <p className="mt-2.5 text-slate-600 dark:text-slate-300">
                  ถือของค้างปลายทาง {activeGrid.grid.openInventoryPct.toFixed(0)}% · {activeGrid.grid.verdictTh}
                </p>
              </div>

              <div className="rounded-lg border border-rose-200/80 bg-rose-50/40 p-4 text-xs dark:border-rose-900/40 dark:bg-rose-950/15">
                <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400">
                  <Skull className="h-4 w-4" />
                  Martingale Bot (เบิ้ลไม้ถัวขาลง ×{martMult.toFixed(1)})
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div>
                    <div className="font-sans text-[11px] text-slate-500">ผลรวมสุทธิ</div>
                    <div className={`text-base font-bold ${activeGrid.martingale.netReturnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {activeGrid.martingale.netReturnPct >= 0 ? '+' : ''}
                      {activeGrid.martingale.netReturnPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500">ย่อลึกสุด</div>
                    <div className="text-base font-bold text-rose-600 dark:text-rose-400">
                      -{activeGrid.martingale.maxDrawdownPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500">รอบรอด / แตก</div>
                    <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {activeGrid.martingale.winRounds} รอบ · {activeGrid.martingale.blownUp ? 'พอร์ตแตก!' : `ทบสูงสุด ×${activeGrid.martingale.maxMultiplierHit}`}
                    </div>
                  </div>
                </div>
                <p className="mt-2.5 text-slate-700 dark:text-slate-300">{activeGrid.martingale.verdictTh}</p>
              </div>
            </div>
          </section>
        )}

        {showPairsSim && activePairs && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ปรับคู่เทรดและระยะ Z-Score สำหรับ Pairs Stat-Arb
            </h3>
            <div className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3.5 text-xs dark:bg-slate-950/60">
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">สินทรัพย์ A</span>
                <select
                  value={pairSymA}
                  onChange={(e) => setPairSymA(e.target.value)}
                  className="mt-1 block min-h-[36px] rounded-md border border-slate-200 bg-white px-2.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                >
                  {['SPY', 'BTC', 'GLD', 'NVDA'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">สินทรัพย์ B</span>
                <select
                  value={pairSymB}
                  onChange={(e) => setPairSymB(e.target.value)}
                  className="mt-1 block min-h-[36px] rounded-md border border-slate-200 bg-white px-2.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                >
                  {['QQQ', 'ETH', 'SPY', 'TLT'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">เข้าเทรดเมื่อ Z-Score (±σ)</span>
                <input
                  type="number"
                  min={1.0}
                  max={3.5}
                  step={0.1}
                  value={pairEntryZ}
                  onChange={(e) => setPairEntryZ(Math.max(1, Math.min(3.5, Number(e.target.value) || 2)))}
                  className="mt-1 block min-h-[36px] w-24 rounded-md border border-slate-200 bg-white px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <button
                type="button"
                disabled={loadingPairs}
                onClick={() => void runCustomPairs()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                {loadingPairs ? 'กำลังคำนวณ...' : 'ทดสอบคู่สเปรดนี้'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-4 font-mono text-xs tabular-nums dark:border-slate-800 sm:grid-cols-5">
              <div>
                <div className="font-sans text-[11px] text-slate-500">สหสัมพันธ์ (Corr)</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">{activePairs.correlation.toFixed(2)}</div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">กำไรสุทธิ</div>
                <div className={`mt-0.5 text-base font-bold ${activePairs.netReturnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {activePairs.netReturnPct >= 0 ? '+' : ''}
                  {activePairs.netReturnPct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">ย่อลึกสุด</div>
                <div className="mt-0.5 text-base font-bold text-rose-600 dark:text-rose-400">-{activePairs.maxDrawdownPct.toFixed(1)}%</div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">จำนวนไม้ · Win%</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">{activePairs.trades} · {activePairs.winRatePct.toFixed(0)}%</div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">Z-Score ล่าสุด</div>
                <div className="mt-0.5 text-base font-bold text-sky-600 dark:text-sky-400">{activePairs.currentZScore.toFixed(2)}σ</div>
              </div>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-slate-100">สัญญาณปัจจุบัน ({activePairs.pairLabel}):</strong> {activePairs.signalTh}
            </p>
          </section>
        )}

        {showOptionsSim && activeOpt && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ปรับระยะ Strike OTM สำหรับกลยุทธ์ Options บน {bundle.resolvedSymbol}
            </h3>
            <div className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3.5 text-xs dark:bg-slate-950/60">
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ระยะ OTM Strike รายเดือน (%)</span>
                <input
                  type="number"
                  min={2}
                  max={15}
                  step={1}
                  value={optOtmPct}
                  onChange={(e) => setOptOtmPct(Math.max(2, Math.min(15, Number(e.target.value) || 5)))}
                  className="mt-1 block min-h-[36px] w-24 rounded-md border border-slate-200 bg-white px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <button
                type="button"
                disabled={loadingOpt}
                onClick={() => void runCustomOpt()}
                className="min-h-[36px] rounded-lg bg-sky-600 px-3.5 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {loadingOpt ? 'กำลังจำลอง...' : `อัปเดต Options ±${optOtmPct}% OTM`}
              </button>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                Realized Vol: {activeOpt.realizedVolPct.toFixed(1)}%/ปี
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">Covered Call</div>
                <div className="mt-2 font-mono text-lg font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {activeOpt.coveredCall.netReturnPct >= 0 ? '+' : ''}
                  {activeOpt.coveredCall.netReturnPct.toFixed(1)}%
                </div>
                <div className="mt-1 font-mono tabular-nums text-slate-500">
                  DD -{activeOpt.coveredCall.maxDrawdownPct.toFixed(1)}% · พรีเมียม +{activeOpt.coveredCall.premiumYieldPct.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/30 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/15">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                  <TrendingUp className="h-4 w-4" />
                  The Wheel
                </div>
                <div className="mt-2 font-mono text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {activeOpt.wheel.netReturnPct >= 0 ? '+' : ''}
                  {activeOpt.wheel.netReturnPct.toFixed(1)}%
                </div>
                <div className="mt-1 font-mono tabular-nums text-slate-500">
                  DD -{activeOpt.wheel.maxDrawdownPct.toFixed(1)}% · {activeOpt.wheel.cyclesCompleted} รอบ
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  Protective Collar (-{activeOpt.collar.protectionFloorPct}%)
                </div>
                <div className="mt-2 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {activeOpt.collar.netReturnPct >= 0 ? '+' : ''}
                  {activeOpt.collar.netReturnPct.toFixed(1)}%
                </div>
                <div className="mt-1 font-mono tabular-nums text-slate-500">
                  DD จริง -{activeOpt.collar.maxDrawdownPct.toFixed(1)}%
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300">{activeOpt.verdictTh}</p>
          </section>
        )}

        {showCarrySim && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              เครื่องคำนวณ Cash-and-Carry / Funding Rate Arbitrage
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="text-slate-500">เงินทุนตั้งต้น (บาท)</span>
                <input
                  type="number"
                  min={10000}
                  step={50000}
                  value={carryCapitalThb}
                  onChange={(e) => setCarryCapitalThb(Math.max(10000, Number(e.target.value) || 10000))}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500">Funding เฉลี่ย (%/ปี)</span>
                <input
                  type="number"
                  min={-10}
                  max={40}
                  step={0.5}
                  value={carryAprPct}
                  onChange={(e) => setCarryAprPct(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500">ค่าฟี/รีบาลานซ์ (%/ปี)</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.2}
                  value={carryCostPct}
                  onChange={(e) => setCarryCostPct(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-slate-200 pt-3 font-mono tabular-nums dark:border-slate-800">
              <div>
                <div className="font-sans text-[11px] text-slate-500">สุทธิหลังหักต้นทุน</div>
                <div className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {carryStats.netPct.toFixed(1)}%/ปี
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">คาดการณ์/เดือน</div>
                <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {formatCurrencyFromThb(carryStats.monthlyIncomeThb, currency, usdThb)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500">คาดการณ์/ปี</div>
                <div className="text-base font-bold text-sky-600 dark:text-sky-400">
                  {formatCurrencyFromThb(carryStats.annualIncomeThb, currency, usdThb)}
                </div>
              </div>
            </div>
            <div className="rounded-lg bg-amber-50/70 p-3 text-slate-700 dark:bg-amber-950/20 dark:text-slate-300">
              <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" />
                จุดที่ต้องระวัง: หาก Funding 7 วันพลิกต่ำกว่า 0% ต้องปิดคู่ทันที และใช้ Leverage ≤ 2×
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  // ==================== BOX OVERVIEW MODE (NO GIANT CHARTS / BROCHURES) ====================
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                กล่องสรุป 14 ทฤษฎีเทรดและบอทยอดนิยม
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              ดูตัวเลขสรุปสำคัญแบบเร็ว กดเข้ากล่องไหนเพื่อเปิดหน้าเจาะลึก เหตุผลกำไร/ขาดทุน กราฟ และตัวจำลองของสายนั้น
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex flex-wrap gap-1">
              {(['SPY', 'QQQ', 'BTC', 'ETH', 'GLD'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSymbol(s)}
                  className={`min-h-[36px] rounded-md px-2.5 font-mono font-semibold transition ${
                    symbol === s
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <select
              aria-label="ช่วงเวลาย้อนหลัง"
              value={years}
              onChange={(e) => setYears(Number(e.target.value))}
              className="min-h-[36px] rounded-md border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value={1}>1 ปี</option>
              <option value={3}>3 ปี</option>
              <option value={5}>5 ปี</option>
            </select>

            <select
              aria-label="เรียงลำดับทฤษฎี"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'sharpe' | 'return' | 'low_dd')}
              className="min-h-[36px] rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="sharpe">เรียงคุ้มเสี่ยง (Sharpe)</option>
              <option value="return">เรียงกำไรรวมสูงสุด</option>
              <option value="low_dd">เรียงย่อลึกน้อยสุด</option>
            </select>
          </div>
        </div>

        {loading || !bundle ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
            ))}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-slate-100">สรุปภาพรวม ({bundle.resolvedSymbol} · {years} ปี):</strong>{' '}
              {bundle.allTheories.summaryTh}
            </p>

            {/* Clean Summary Boxes Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sortedTheories.map((row, idx) => {
                const isTrap = row.id === 'martingale_trap' || row.maxDrawdownPct >= 95;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => openTheory(row.id)}
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                      isTrap
                        ? 'border-rose-200/90 bg-rose-50/35 hover:border-rose-400 dark:border-rose-900/50 dark:bg-rose-950/15'
                        : 'border-slate-200 bg-white hover:border-sky-400 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:hover:border-sky-500'
                    }`}
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          #{idx + 1} · {row.familyTh} · {row.horizonTh}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            row.statusTh.includes('แตก') || row.statusTh.includes('ขาดทุน')
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {row.statusTh}
                        </span>
                      </div>

                      <h3 className="mt-1 text-sm font-semibold text-slate-900 group-hover:text-sky-700 dark:text-slate-100 dark:group-hover:text-sky-400">
                        {row.nameTh}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                        {row.mechanismTh}
                      </p>
                    </div>

                    <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">กำไรรวม</div>
                          <div
                            className={`text-sm font-bold ${
                              row.netReturnPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.netReturnPct >= 0 ? '+' : ''}
                            {row.netReturnPct.toFixed(1)}%
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">ย่อลึกสุด</div>
                          <div className="text-sm font-bold text-rose-600 dark:text-rose-400">
                            -{row.maxDrawdownPct.toFixed(1)}%
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">ไม้ · Win%</div>
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {row.trades} · {row.winRatePct.toFixed(0)}%
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">
                          Sharpe {row.sharpe.toFixed(2)} · DSR {(row.dsrProb * 100).toFixed(0)}%
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-sky-600 dark:text-sky-400">
                          ดูเจาะลึก <ArrowRight className="h-3 w-3" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

