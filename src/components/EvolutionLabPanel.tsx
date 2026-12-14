import React, { useEffect, useState } from 'react';
import {
  Dna,
  GitBranch,
  Play,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Sparkles,
} from 'lucide-react';
import type { EvolutionLabState, GenerationSummary } from '../lib/evolutionEngine';
import {
  fetchEvolutionLabState,
  formatThaiDateTime,
  runEvolutionLab,
} from '../lib/apiClient';

interface EvolutionLabPanelProps {
  onNotify?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const EVO_SYMBOLS = [
  { id: 'BTC', label: 'BTC (Bitcoin สด 1d)' },
  { id: 'ETH', label: 'ETH (Ethereum สด 1d)' },
  { id: 'SOL', label: 'SOL (Solana สด 1d)' },
  { id: 'BNB', label: 'BNB (BNB สด 1d)' },
  { id: 'SPY', label: 'SPY (S&P 500)' },
  { id: 'QQQ', label: 'QQQ (Nasdaq 100)' },
  { id: 'GLD', label: 'GLD (ทองคำ)' },
  { id: 'IBIT', label: 'IBIT (Bitcoin ETF)' },
  { id: 'MSTR', label: 'MSTR (BTC Proxy)' },
  { id: 'TLT', label: 'TLT (พันธบัตรสหรัฐฯ)' },
  { id: 'THD', label: 'THD (หุ้นไทย ETF)' },
  { id: 'ETHE', label: 'ETHE (Ethereum ETF)' },
];

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

/** SVG chart comparing Train (IS) vs Holdout OOS across genetic generations */
const GenerationFitnessSvg: React.FC<{ curve: GenerationSummary[]; buyHoldOosPct: number }> = ({
  curve,
  buyHoldOosPct,
}) => {
  const pts = curve.length >= 2 ? curve : [
    { generation: 1, bestTrainPct: 0, bestOosPct: 0, avgOosPct: 0, survivorsCount: 0, prunedCount: 0, championLabelTh: '' },
    { generation: 2, bestTrainPct: 0, bestOosPct: 0, avgOosPct: 0, survivorsCount: 0, prunedCount: 0, championLabelTh: '' },
  ];

  const vals = [buyHoldOosPct, 0, ...pts.flatMap((p) => [p.bestTrainPct, p.bestOosPct])];
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const pad = Math.max(4, (rawMax - rawMin) * 0.14);
  const minY = rawMin - pad;
  const maxY = rawMax + pad;

  const w = 680;
  const h = 186;
  const padL = 52;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const rangeY = Math.max(1, maxY - minY);

  const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const toY = (v: number) => padT + ((maxY - v) / rangeY) * innerH;

  const trainPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.bestTrainPct).toFixed(1)}`)
    .join(' ');
  const oosPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.bestOosPct).toFixed(1)}`)
    .join(' ');
  const bhY = toY(buyHoldOosPct);
  const zeroY = toY(0);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-44 w-full min-w-[320px] select-none"
        role="img"
        aria-label="กราฟวิวัฒนาการกลยุทธ์เทียบช่วงซ้อม Train กับข้อมูลจริง Holdout OOS"
      >
        {[maxY, (maxY + minY) / 2, minY].map((val, idx) => {
          const y = toY(val);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
              >
                {val >= 0 ? '+' : ''}
                {val.toFixed(0)}%
              </text>
            </g>
          );
        })}

        {zeroY >= padT && zeroY <= padT + innerH && (
          <line
            x1={padL}
            y1={zeroY}
            x2={w - padR}
            y2={zeroY}
            stroke="currentColor"
            className="text-slate-300 dark:text-slate-700"
          />
        )}

        {/* Buy & Hold OOS Reference */}
        {bhY >= padT && bhY <= padT + innerH && (
          <g>
            <line
              x1={padL}
              y1={bhY}
              x2={w - padR}
              y2={bhY}
              stroke="currentColor"
              strokeDasharray="4 4"
              className="text-sky-500/80 dark:text-sky-400/80"
            />
            <text
              x={w - padR}
              y={bhY - 4}
              textAnchor="end"
              className="fill-sky-600 font-mono text-[10px] dark:fill-sky-400"
            >
              Buy &amp; Hold OOS ({fmtPct(buyHoldOosPct)})
            </text>
          </g>
        )}

        <path
          d={trainPath}
          fill="none"
          strokeWidth={1.8}
          strokeDasharray="5 3"
          className="stroke-amber-500 dark:stroke-amber-400"
        />
        <path
          d={oosPath}
          fill="none"
          strokeWidth={2.4}
          className="stroke-emerald-600 dark:stroke-emerald-400"
        />

        {pts.map((p, i) => (
          <g key={p.generation}>
            <circle
              cx={toX(i)}
              cy={toY(p.bestOosPct)}
              r={3.5}
              className="fill-emerald-600 stroke-white dark:fill-emerald-400 dark:stroke-slate-900"
              strokeWidth={1.5}
            />
            <text
              x={toX(i)}
              y={h - 6}
              textAnchor="middle"
              className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
            >
              Gen {p.generation}
            </text>
          </g>
        ))}
      </svg>

      <div className="mt-1 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-4 rounded-xs bg-emerald-600 dark:bg-emerald-400" />
          เส้นแชมป์ข้อมูลจริง (Holdout OOS · ไม่เคยเห็นมาก่อน)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-500" />
          เส้นช่วงซ้อม (Train IS · เฝ้าระวังฟิตหลอก)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-sky-500" />
          เส้นเทียบซื้อถือเฉยๆ (Buy &amp; Hold)
        </span>
      </div>
    </div>
  );
};

export const EvolutionLabPanel: React.FC<EvolutionLabPanelProps> = ({ onNotify }) => {
  const [state, setState] = useState<EvolutionLabState | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const [symbol, setSymbol] = useState('SPY');
  const [generations, setGenerations] = useState(5);
  const [populationSize, setPopulationSize] = useState(16);
  const [feeMultiplier, setFeeMultiplier] = useState(1);

  useEffect(() => {
    let active = true;
    fetchEvolutionLabState().then((res) => {
      if (!active) return;
      setState(res);
      if (res?.latestRun?.symbol && EVO_SYMBOLS.some((s) => s.id === res.latestRun!.symbol)) {
        setSymbol(res.latestRun.symbol);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleRunEvolution() {
    if (running) return;
    setRunning(true);
    try {
      const res = await runEvolutionLab({
        symbol,
        generations,
        populationSize,
        feeMultiplier,
      });
      if (res.ok && res.state) {
        setState(res.state);
        onNotify?.(
          `วิวัฒนาการยีน ${generations} รุ่นบน ${symbol} เสร็จแล้ว — บันทึกลงดิสก์ถาวร`,
          'success'
        );
      } else {
        onNotify?.(res.error || 'ไม่สามารถรันวิวัฒนาการได้ชั่วคราว', 'error');
      }
    } catch {
      onNotify?.('การเชื่อมต่อเซิร์ฟเวอร์ขัดข้อง', 'error');
    } finally {
      setRunning(false);
    }
  }

  const run = state?.latestRun || null;

  return (
    <div className="space-y-5">
      {/* Control Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-400">
              <Dna className="h-4 w-4" />
              <span>โรงงานวิวัฒนาการกลยุทธ์อัตโนมัติ (Self-Evolving Genetic Factory + Thompson Bandit)</span>
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
              ผสมพันธุ์-กลายพันธุ์สูตรจากยีน 6 ตระกูล · แบ่งข้อมูล 3 ชั้นกันรั่ว (Purged Embargo) · คัดสูตรฟิตหลอกลงบัญชีดำอัตโนมัติ
            </h2>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              <span>รันสะสม: {state?.totalRuns ?? 0} รอบ</span>
              <span>ประเมินยีนแล้ว: {state?.totalGenomesEvaluated ?? 0} สูตร</span>
              <span className="text-rose-600 dark:text-rose-400">
                บัญชีดำกันซ้ำ: {state?.blacklistedFingerprints?.length ?? 0} DNA
              </span>
              <span>อัปเดต: {formatThaiDateTime(state?.updatedUtc)}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2 text-xs">
            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">สินทรัพย์</span>
              <select
                aria-label="เลือกสินทรัพย์วิวัฒนาการยีน"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="mt-1 block min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {EVO_SYMBOLS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">จำนวนรุ่น</span>
              <select
                aria-label="จำนวนรุ่นวิวัฒนาการ"
                value={generations}
                onChange={(e) => setGenerations(Number(e.target.value))}
                className="mt-1 block min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={3}>3 รุ่น (เร็ว)</option>
                <option value={5}>5 รุ่น (สมดุล)</option>
                <option value={8}>8 รุ่น (ลึก)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">ประชากร/รุ่น</span>
              <select
                aria-label="ขนาดประชากรต่อรุ่น"
                value={populationSize}
                onChange={(e) => setPopulationSize(Number(e.target.value))}
                className="mt-1 block min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={12}>12 ยีน</option>
                <option value={16}>16 ยีน</option>
                <option value={24}>24 ยีน</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-500 dark:text-slate-400">ค่าฟีจำลอง</span>
              <select
                aria-label="ตัวคูณค่าธรรมเนียมจำลอง"
                value={feeMultiplier}
                onChange={(e) => setFeeMultiplier(Number(e.target.value))}
                className="mt-1 block min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={1}>1× ปกติ</option>
                <option value={2}>2× เข้มงวด</option>
              </select>
            </label>

            <button
              type="button"
              onClick={handleRunEvolution}
              disabled={running}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? 'กำลังผสมพันธุ์ยีน...' : 'รันวิวัฒนาการยีน (Evolve)'}
            </button>
          </div>
        </div>

        {/* Summary Banner */}
        {run && (
          <div className="mt-4 rounded-lg bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-800 dark:bg-slate-950/70 dark:text-slate-200">
            <strong className="text-slate-900 dark:text-slate-100">สรุปผลรอบล่าสุด ({run.symbol} · {run.barsUsed} แท่งวัน):</strong>{' '}
            {run.summaryTh}
          </div>
        )}
      </section>

      {loading ? (
        <div className="h-52 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
      ) : run ? (
        <>
          {/* Row 1: Generation Fitness Curve + Thompson Sampling Multi-Armed Bandit */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <GitBranch className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  เส้นพัฒนาการรายรุ่น (Train 50% · Embargo 10 วัน · Val 25% · OOS 25%)
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {run.generationsCompleted} รุ่น
                </span>
              </div>
              <div className="mt-3">
                <GenerationFitnessSvg
                  curve={run.generationCurve}
                  buyHoldOosPct={run.buyHoldOosPct}
                />
              </div>
            </div>

            {/* Thompson Sampling Multi-Armed Bandit Allocator */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  จัดน้ำหนักทุนอัตโนมัติ (Thompson Sampling Bandit)
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                แบ่งน้ำหนักเงินทุนเข้าสายพันธุ์ที่รอดด่าน OOS โดยอิงความน่าจะเป็นเชิงเบย์และค่า Calmar (รวม 100%)
              </p>

              <div className="mt-4 space-y-3">
                {(() => {
                  const passingCount = run.hallOfFame.filter((g) => g.passed).length;
                  const activeBandits = passingCount > 0 ? run.banditWeights : [];
                  if (activeBandits.length === 0) {
                    return (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                        <strong>ระงับการจัดสรรทุนอัตโนมัติ (0%)</strong> — ยังไม่พบสูตรที่ผ่านเกณฑ์ Purged OOS และค่าฟี 2× ครบทุกด่าน จึงยังไม่จัดสรรน้ำหนักเงินทุนให้บอทอัตโนมัติ
                      </div>
                    );
                  }
                  return activeBandits.map((b) => (
                    <div key={b.genomeId} className="space-y-1 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {b.labelTh}
                        </span>
                        <span className="shrink-0 font-mono font-bold tabular-nums text-sky-700 dark:text-sky-400">
                          {b.weightPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                          style={{ width: `${Math.max(3, b.weightPct)}%` }}
                        />
                      </div>
                      <div className="flex justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                        <span>OOS {fmtPct(b.oosReturnPct)} · DD -{b.oosMaxDdPct.toFixed(1)}%</span>
                        <span>Posterior Win {b.posteriorWinProb.toFixed(0)}%</span>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </div>
          </section>

          {/* Row 2: Hall of Fame Surviving Genomes (or Near-Miss Candidates when 0 passed) */}
          {(() => {
            const passingHall = run.hallOfFame.filter((g) => g.passed);
            const hasSurvivors = passingHall.length > 0;
            const displayedRows = hasSurvivors
              ? passingHall
              : run.nearMissCandidates?.length
              ? run.nearMissCandidates
              : run.hallOfFame.filter((g) => !g.passed);
            return (
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {hasSurvivors ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    )}
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {hasSurvivors
                        ? `หอเกียรติยศยีนเด่น (Hall of Fame Genomes · ผ่านด่าน Purged OOS ${run.hallOfFame.length} สูตร)`
                        : 'ยังไม่มีสูตรผ่านด่าน Purged OOS (0 สูตร · ระบบระงับการเปิดใช้งานบอท)'}
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    Buy &amp; Hold OOS: {fmtPct(run.buyHoldOosPct)}
                  </span>
                </div>

                {!hasSurvivors && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                    <strong>ระงับการจัดสรรทุนบอท 0%:</strong> ไม่มีสายพันธุ์ใดผ่านเกณฑ์กำไรสุทธิ OOS และค่าฟี 2× ในรอบนี้ ตารางด้านล่างแสดงเฉพาะ{' '}
                    <strong>ผู้ท้าชิงที่ใกล้ผ่านสุด (ยังไม่เปิดใช้งานจริง · รอผ่านด่านครบทุกข้อ)</strong>
                  </div>
                )}

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">
                          {hasSurvivors ? 'สูตรยีน (รุ่น / แหล่งกำเนิด)' : 'ผู้ท้าชิงที่ใกล้ผ่านสุด (ยังไม่เปิดใช้งานจริง)'}
                        </th>
                        <th className="px-2 py-2 text-right font-medium">ซ้อม (Train)</th>
                        <th className="px-2 py-2 text-right font-medium">ตรวจกลาง (Val)</th>
                        <th className="px-2 py-2 text-right font-medium">ของจริง (OOS)</th>
                        <th className="px-2 py-2 text-right font-medium">ด่านค่าฟี 2×</th>
                        <th className="px-2 py-2 text-right font-medium">ย่อลึก OOS</th>
                        <th className="pl-2 py-2 font-medium">ผลตัดสิน</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {displayedRows.map((ev) => (
                        <tr key={ev.genome.fingerprint}>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {ev.genome.labelTh}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              Gen {ev.genome.generationBorn} · {ev.genome.origin} · {ev.oos.trades} ไม้ (Win {ev.oos.winRatePct}%) · ช่องว่างฟิต {fmtPct(ev.overfitGapPct)}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {fmtPct(ev.train.netReturnPct)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {fmtPct(ev.val.netReturnPct)}
                          </td>
                          <td
                            className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                              ev.oos.netReturnPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtPct(ev.oos.netReturnPct)}
                          </td>
                          <td
                            className={`px-2 py-2.5 text-right font-mono tabular-nums ${
                              ev.oos.stress2xReturnPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtPct(ev.oos.stress2xReturnPct)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            -{ev.oos.maxDrawdownPct.toFixed(1)}%
                          </td>
                          <td
                            className={`pl-2 py-2.5 font-medium ${
                              ev.passed
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {ev.verdictTh}
                          </td>
                        </tr>
                      ))}
                      {displayedRows.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-5 text-center text-slate-500 dark:text-slate-400">
                            ยังไม่มีข้อมูลสูตรในรอบนี้ — กดปุ่ม &ldquo;รันวิวัฒนาการยีน (Evolve)&rdquo; ด้านบนเพื่อทดสอบ
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })()}

          {/* Row 3: Pruned / Blacklisted Overfit Genomes Graveyard */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Skull className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สุสานยีนที่ถูกคัดทิ้ง &amp; ติดบัญชีดำ ({run.graveyardPruned.length} สูตรในรอบนี้)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              แสดงด้านพังจริงของยีนที่แพ้ OOS ฟิตอดีตหลอก หรือย่อลึกเกินเกณฑ์ — ระบบจดจำลายนิ้วมือไว้เพื่อไม่สุ่มซ้ำในอนาคต
            </p>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">สูตรยีนที่ถูกคัดออก</th>
                    <th className="px-2 py-2 text-right font-medium">ซ้อม (Train)</th>
                    <th className="px-2 py-2 text-right font-medium">ของจริง (OOS)</th>
                    <th className="px-2 py-2 text-right font-medium">ย่อลึกสุด</th>
                    <th className="pl-2 py-2 font-medium">สาเหตุที่ติดบัญชีดำ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {run.graveyardPruned.slice(0, 8).map((g) => (
                    <tr key={g.fingerprint}>
                      <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                        {g.labelTh}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {fmtPct(g.trainPct)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                        {fmtPct(g.oosPct)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        -{g.maxDdPct.toFixed(1)}%
                      </td>
                      <td className="pl-2 py-2 text-rose-600 dark:text-rose-400">
                        <span className="inline-flex items-center gap-1">
                          <ShieldAlert className="h-3 w-3 shrink-0" />
                          {g.reasonTh}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {run.graveyardPruned.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-500 dark:text-slate-400">
                        ยังไม่มีสูตรที่ถูกคัดทิ้งในรอบนี้
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
};
