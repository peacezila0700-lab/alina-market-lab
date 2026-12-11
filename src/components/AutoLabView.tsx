import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Skull,
  XCircle,
} from 'lucide-react';
import type {
  ExperimentMemoryState,
  HonestSortMode,
  HonestStrategyRow,
} from '../lib/experimentEngine';
import { sortStrategiesHonest } from '../lib/experimentEngine';
import type {
  BotSquadRaw,
  HomeBootstrapData,
  PaperStatusResponse,
} from '../lib/apiClient';
import {
  formatThaiDateTime,
  resetPaperPortfolio,
  submitPaperOrder,
  toggleLabAutoLearn,
  togglePaperAutoPilot,
  triggerPaperAutoTick,
  triggerPaperKillSwitch,
  triggerPaperReconcile,
} from '../lib/apiClient';

interface AutoLabViewProps {
  memory: ExperimentMemoryState | null;
  botRows: HonestStrategyRow[];
  squads: BotSquadRaw[];
  paper: PaperStatusResponse | null;
  bootstrap: HomeBootstrapData | null;
  runningExperiment: boolean;
  onRunExperiment: (symbol?: string) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type LabSubTab = 'memory' | 'scoreboard' | 'paper';

function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function outcomeLabelShort(outcome: string): { text: string; tone: string } {
  switch (outcome) {
    case 'PROMOTED':
      return { text: 'ผ่านอัปเกรด', tone: 'text-emerald-600 dark:text-emerald-400' };
    case 'FAILED_OVERFIT':
      return { text: 'พัง: ฟิตอดีตหลอก', tone: 'text-rose-600 dark:text-rose-400' };
    case 'FAILED_FEE_BURN':
      return { text: 'พัง: โดนค่าฟีกิน', tone: 'text-rose-600 dark:text-rose-400' };
    case 'FAILED_DRAWDOWN':
      return { text: 'พัง: ย่อลึกเกิน', tone: 'text-rose-600 dark:text-rose-400' };
    case 'INSUFFICIENT_SAMPLE':
      return { text: 'ข้าม: ไม้น้อยไป', tone: 'text-amber-600 dark:text-amber-400' };
    default:
      return { text: 'ย้อนใช้ค่าเดิม', tone: 'text-slate-500 dark:text-slate-400' };
  }
}

/** Clean SVG Underwater Drawdown Chart showing real depth below 0% peak */
const UnderwaterDrawdownSvg: React.FC<{ curve: number[]; symbol: string }> = ({ curve, symbol }) => {
  const pts = curve.length >= 2 ? curve : [0, 0];
  const minVal = Math.min(-2, ...pts);
  const w = 640;
  const h = 148;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 22;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const toY = (v: number) => padT + (Math.abs(Math.min(0, v)) / Math.abs(minVal)) * innerH;

  const linePath = pts
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${toX(pts.length - 1).toFixed(1)} ${padT} L ${padL} ${padT} Z`;
  const midVal = minVal / 2;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-36 w-full min-w-[320px]"
        role="img"
        aria-label={`กราฟจุดย่อลึกสุด Underwater Drawdown ของ ${symbol}`}
      >
        {/* 0% Peak line */}
        <line
          x1={padL}
          y1={padT}
          x2={w - padR}
          y2={padT}
          stroke="currentColor"
          className="text-slate-300 dark:text-slate-700"
          strokeDasharray="3 3"
        />
        <text
          x={padL - 6}
          y={padT + 4}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          0%
        </text>
        {/* Mid line */}
        <line
          x1={padL}
          y1={padT + innerH / 2}
          x2={w - padR}
          y2={padT + innerH / 2}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
        />
        <text
          x={padL - 6}
          y={padT + innerH / 2 + 3}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          {midVal.toFixed(1)}%
        </text>
        {/* Bottom min line */}
        <line
          x1={padL}
          y1={padT + innerH}
          x2={w - padR}
          y2={padT + innerH}
          stroke="currentColor"
          className="text-slate-200 dark:text-slate-800"
        />
        <text
          x={padL - 6}
          y={padT + innerH + 3}
          textAnchor="end"
          className="fill-rose-600 font-mono text-[10px] dark:fill-rose-400"
        >
          {minVal.toFixed(1)}%
        </text>

        <path d={areaPath} className="fill-rose-500/15 dark:fill-rose-500/20" />
        <path
          d={linePath}
          fill="none"
          strokeWidth={2}
          className="stroke-rose-600 dark:stroke-rose-400"
        />

        <text
          x={padL}
          y={h - 5}
          className="fill-slate-500 text-[10px] dark:fill-slate-400"
        >
          เริ่มต้นช่วงทดสอบจริง (OOS · {symbol})
        </text>
        <text
          x={w - padR}
          y={h - 5}
          textAnchor="end"
          className="fill-slate-500 text-[10px] dark:fill-slate-400"
        >
          ล่าสุด
        </text>
      </svg>
    </div>
  );
};

export const AutoLabView: React.FC<AutoLabViewProps> = ({
  memory,
  botRows,
  squads,
  paper,
  bootstrap,
  runningExperiment,
  onRunExperiment,
  onRefreshAll,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<LabSubTab>('memory');

  // Subtab 1: Self-Learning Memory controls
  const [expSymbol, setExpSymbol] = useState<string>('AUTO');
  const [cycleFilter, setCycleFilter] = useState<'all' | 'failed' | 'promoted'>('all');
  const [togglingLearn, setTogglingLearn] = useState(false);

  // Subtab 2: Honest Scoreboard controls (Defaults to Worst Losers first!)
  const [sortMode, setSortMode] = useState<HonestSortMode>('worst_loss');
  const [botSearch, setBotSearch] = useState('');

  // Subtab 3: Unified Paper Desk controls
  const [orderSym, setOrderSym] = useState('BTC');
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderQty, setOrderQty] = useState('0.05');
  const [busyPaper, setBusyPaper] = useState(false);
  const [killConfirmStep, setKillConfirmStep] = useState(false);

  const filteredCycles = useMemo(() => {
    const list = memory?.cycles || [];
    if (cycleFilter === 'promoted') return list.filter((c) => c.promoted);
    if (cycleFilter === 'failed') {
      return list.filter((c) =>
        c.challengers.some(
          (ch) =>
            ch.outcome === 'FAILED_OVERFIT' ||
            ch.outcome === 'FAILED_DRAWDOWN' ||
            ch.outcome === 'FAILED_FEE_BURN'
        )
      );
    }
    return list;
  }, [memory?.cycles, cycleFilter]);

  const sortedBots = useMemo(() => {
    const q = botSearch.trim().toLowerCase();
    const filtered = q
      ? botRows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.id.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q)
        )
      : botRows;
    return sortStrategiesHonest(filtered, sortMode);
  }, [botRows, sortMode, botSearch]);

  const latestCycle = memory?.cycles?.[0] || null;

  async function handleToggleAutoLearn() {
    if (!memory || togglingLearn) return;
    setTogglingLearn(true);
    try {
      const next = !memory.autoLearnEnabled;
      await toggleLabAutoLearn(next);
      await onRefreshAll();
      onNotify(
        next
          ? 'เปิดระบบทดลอง Walk-Forward อัตโนมัติ 24/7 แล้ว'
          : 'พักการทดลองอัตโนมัติชั่วคราว (ยังกดรันเองได้ทุกเมื่อ)',
        'info'
      );
    } finally {
      setTogglingLearn(false);
    }
  }

  async function handlePaperOrder(isOversizedTest = false) {
    setBusyPaper(true);
    try {
      const livePx =
        bootstrap?.quotes?.[orderSym]?.price ||
        (orderSym === 'BTC' ? 65000 : orderSym === 'ETH' ? 2800 : orderSym === 'GOLD' ? 3500 : 150);
      const qty = isOversizedTest ? Number((50000 / Math.max(1, livePx)).toFixed(4)) : Number(orderQty);
      const res = await submitPaperOrder({
        symbol: orderSym,
        side: isOversizedTest ? 'BUY' : orderSide,
        qty,
        price: livePx,
        venue: 'local_paper',
      });
      await onRefreshAll();
      if (res.ok) {
        onNotify(`จับคู่คำสั่งจำลอง ${orderSide} ${qty} ${orderSym} @ $${res.fillPrice} เรียบร้อย`, 'success');
      } else {
        onNotify(
          `Risk Gate บล็อกคำสั่งปลอดภัย: ${(res.reasons || [res.error]).join(' · ')}`,
          isOversizedTest ? 'info' : 'error'
        );
      }
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleAutoTick() {
    setBusyPaper(true);
    try {
      const res = await triggerPaperAutoTick();
      await onRefreshAll();
      onNotify(res.note || 'สแกนพอร์ตจำลองอัตโนมัติเสร็จแล้ว', 'success');
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleReconcile() {
    setBusyPaper(true);
    try {
      const res = await triggerPaperReconcile();
      await onRefreshAll();
      onNotify(
        res.clean
          ? 'ตรวจยอดคงเหลือพอร์ตตรงกัน 100% (Reconcile MATCH)'
          : 'พบส่วนต่างพอร์ต กรุณาตรวจบันทึก Audit ด้านล่าง',
        res.clean ? 'success' : 'error'
      );
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleKillSwitch(activate: boolean) {
    setBusyPaper(true);
    try {
      await triggerPaperKillSwitch(activate);
      setKillConfirmStep(false);
      await onRefreshAll();
      onNotify(
        activate
          ? 'เปิด Kill-Switch ฉุกเฉิน: ปิดโพซิชันจำลองและล็อกการออกไม้ใหม่ทั้งหมดแล้ว'
          : 'ปลดล็อก Kill-Switch แล้ว พอร์ตจำลองกลับมาทำงานภายใต้เพดานเสี่ยงปกติ',
        activate ? 'error' : 'success'
      );
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleResetPaper() {
    setBusyPaper(true);
    try {
      await resetPaperPortfolio();
      await onRefreshAll();
      onNotify('รีเซ็ตพอร์ตจำลองกลับเป็นเงินต้น $100,000.00 แล้ว', 'info');
    } finally {
      setBusyPaper(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Clean 3-Option Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
            ทดลองอัตโนมัติ & ความจริงเชิงสถิติ
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            แยก 3 เครื่องมือชัดเจน: สมุดเรียนรู้จากความผิดพลาด · ตารางความจริง 50 บอท · พอร์ตจำลอง 24/7
          </p>
        </div>

        <div
          role="tablist"
          aria-label="มุมมองห้องทดลอง"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          {(
            [
              { id: 'memory', label: 'สมุดเรียนรู้ & สูตรพัง' },
              { id: 'scoreboard', label: `ตารางความจริง (${botRows.length})` },
              { id: 'paper', label: 'พอร์ตจำลอง 24/7' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={subTab === item.id}
              onClick={() => setSubTab(item.id)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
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

      {/* ==================== SUBTAB 1: SELF-LEARNING MEMORY & FAILED TWEAKS GRAVEYARD ==================== */}
      {subTab === 'memory' && (
        <div className="space-y-5">
          {/* Active Champion & Experiment Runner Bar */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  ตัวควบคุมหลักปัจจุบัน (Active Champion) · ระบบไม่ทับค่าเดิมหากผู้ท้าชิงแพ้ข้อมูลจริง OOS
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {memory?.champion?.labelTh || 'กำลังโหลด...'}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                  <span>รอบทดลองสะสม: {memory?.totalCycles ?? 0}</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    อัปเกรดผ่านด่าน: {memory?.promotedCount ?? 0}
                  </span>
                  <span className="text-rose-600 dark:text-rose-400">
                    ปรับแล้วพัง (กันซ้ำ): {memory?.failedTweaksCount ?? 0}
                  </span>
                  <span>อัปเดต: {formatThaiDateTime(memory?.updatedUtc)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="เลือกสินทรัพย์ทดลอง"
                  value={expSymbol}
                  onChange={(e) => setExpSymbol(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="AUTO">หมุนเวียนอัตโนมัติ (AUTO)</option>
                  <option value="BTC">BTC</option>
                  <option value="ETH">ETH</option>
                  <option value="SOL">SOL</option>
                  <option value="GOLD">GOLD</option>
                  <option value="SPY">SPY</option>
                  <option value="NVDA">NVDA</option>
                </select>

                <button
                  type="button"
                  onClick={() => onRunExperiment(expSymbol)}
                  disabled={runningExperiment}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  {runningExperiment ? 'กำลังทดสอบ OOS...' : 'รันทดลองทันที'}
                </button>

                <button
                  type="button"
                  onClick={handleToggleAutoLearn}
                  disabled={togglingLearn}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {memory?.autoLearnEnabled ? (
                    <>
                      <Pause className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Auto-Learn: เปิดอยู่
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 text-slate-500" />
                      Auto-Learn: พักไว้
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Underwater Drawdown Chart of latest cycle */}
            {latestCycle && (
              <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      กราฟความลึกตอนขาดทุน (Underwater Drawdown · รอบ #{latestCycle.cycleId} {latestCycle.symbol})
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      โชว์ให้เห็นชัดว่าช่วงที่แย่ที่สุด เงินทุนเคยหดลงจากจุดสูงสุดกี่เปอร์เซ็นต์ (ยิ่งลึกยิ่งเจ็บ)
                    </p>
                  </div>
                  <div className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    ย่อลึกสุด{' '}
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      -{latestCycle.championOos.maxDrawdownPct.toFixed(2)}%
                    </span>{' '}
                    · ค่าฟีที่เสีย {latestCycle.championOos.feeBurnPct.toFixed(2)}%
                  </div>
                </div>
                <UnderwaterDrawdownSvg
                  curve={latestCycle.championOos.underwaterCurve}
                  symbol={latestCycle.symbol}
                />
              </div>
            )}
          </section>

          {/* Recorded Cycles History with Filter */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ประวัติการทดลองและบทเรียนภาษาคน (บันทึกลงดิสก์ถาวร)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ทุกรอบแบ่งข้อมูลซ้อม (IS 60%) กับข้อมูลจริงที่ไม่เคยเห็น (OOS 40%) + บทลงโทษค่าธรรมเนียม 2 เท่า
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                {(
                  [
                    { id: 'all', label: 'ทั้งหมด' },
                    { id: 'failed', label: 'เฉพาะรอบที่ปรับพัง' },
                    { id: 'promoted', label: 'เฉพาะที่ผ่านอัปเกรด' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCycleFilter(f.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      cycleFilter === f.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
              {filteredCycles.slice(0, 10).map((c) => (
                <article key={c.cycleId} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium">
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        รอบ #{c.cycleId}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-800 dark:text-slate-200">{c.symbol}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{c.barsCount} แท่งเทียนจริง</span>
                      <span className="text-slate-400">·</span>
                      <span
                        className={
                          c.promoted
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {c.promoted ? 'อัปเกรดตัวควบคุมใหม่' : 'ย้อนกลับใช้ค่าเดิม (ปลอดภัยกว่า)'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {formatThaiDateTime(c.ts)}
                    </span>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {c.lessonTh}
                  </p>

                  {/* Compact Challengers Table */}
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[580px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-1.5 pr-3 font-medium">สูตรที่ทดลองปรับ</th>
                          <th className="px-2 py-1.5 text-right font-medium">ซ้อม (IS)</th>
                          <th className="px-2 py-1.5 text-right font-medium">ข้อมูลจริง (OOS)</th>
                          <th className="px-2 py-1.5 text-right font-medium">ค่าฟี 2×</th>
                          <th className="px-2 py-1.5 text-right font-medium">ย่อลึกสุด</th>
                          <th className="pl-2 py-1.5 font-medium">ผลตัดสิน</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {c.challengers.map((ch) => {
                          const badge = outcomeLabelShort(ch.outcome);
                          return (
                            <tr key={ch.fingerprint}>
                              <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">
                                <div>{ch.params.labelTh}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {ch.reasonTh}
                                </div>
                              </td>
                              <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {fmtPct(ch.isMetrics.netReturnPct)}
                              </td>
                              <td
                                className={`px-2 py-2 text-right font-mono font-medium tabular-nums ${
                                  ch.oosMetrics.netReturnPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {fmtPct(ch.oosMetrics.netReturnPct)}
                              </td>
                              <td
                                className={`px-2 py-2 text-right font-mono tabular-nums ${
                                  ch.oosMetrics.stress2xReturnPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {fmtPct(ch.oosMetrics.stress2xReturnPct)}
                              </td>
                              <td className="px-2 py-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                                -{ch.oosMetrics.maxDrawdownPct.toFixed(1)}%
                              </td>
                              <td className={`pl-2 py-2 font-medium whitespace-nowrap ${badge.tone}`}>
                                {badge.text}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))}
              {filteredCycles.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  ไม่พบรอบการทดลองตามตัวกรองที่เลือก
                </div>
              )}
            </div>
          </section>

          {/* Failed Tweaks Graveyard */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Skull className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สุสานกลยุทธ์ที่ปรับพลาด (Failed Tweaks Graveyard · {memory?.failedTweaksLog?.length ?? 0} รายการ)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ทุกพารามิเตอร์ที่เคยทำให้พอร์ตพัง โดนค่าฟีกิน หรือฟิตอดีตหลอก จะถูกจดจำลายนิ้วมือไว้ที่นี่เพื่อไม่ให้ระบบหลงปรับซ้ำรอยเดิม
            </p>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">รอบ / สินทรัพย์</th>
                    <th className="px-2 py-2 font-medium">สูตรที่พัง & สาเหตุภาษาคน</th>
                    <th className="px-2 py-2 text-right font-medium">ซ้อม (IS)</th>
                    <th className="px-2 py-2 text-right font-medium">ของจริง (OOS)</th>
                    <th className="pl-2 py-2 text-right font-medium">ย่อลึกสุด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(memory?.failedTweaksLog || []).slice(0, 12).map((item, idx) => (
                    <tr key={`${item.fingerprint}_${idx}`}>
                      <td className="py-2.5 pr-3 font-mono whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-400">
                        #{item.cycleId} · {item.symbol}
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{item.labelTh}</div>
                        <div className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">{item.reasonTh}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {fmtPct(item.isReturnPct)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                        {fmtPct(item.oosReturnPct)}
                      </td>
                      <td className="pl-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        -{item.maxDrawdownPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                  {(!memory?.failedTweaksLog || memory.failedTweaksLog.length === 0) && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        ยังไม่มีสูตรที่ถูกตีตราพัง — กด "รันทดลองทันที" เพื่อให้ระบบเริ่มคัดกรองสูตรอ่อนแอ
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ==================== SUBTAB 2: HONEST FAILURE-FIRST 50-BOT SCOREBOARD ==================== */}
      {subTab === 'scoreboard' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตารางความจริง 50 สูตรเทรด (ตั้งต้นเรียงจากขาดทุนหนักสุด)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ดูให้ครบทั้งตัวที่ขาดทุนหนัก ย่อลึก และแพ้ค่าฟี ไม่เลือกโชว์เฉพาะผู้ชนะ
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={botSearch}
                  onChange={(e) => setBotSearch(e.target.value)}
                  placeholder="ค้นหาชื่อสูตร เช่น RSI, Supertrend"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            {/* 4 Honest Sort Mode Controls */}
            <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
              {(
                [
                  { id: 'worst_loss', label: 'ขาดทุนหนักสุด (Worst Losers)' },
                  { id: 'worst_dd', label: 'ย่อลึกสุด (Worst Drawdown)' },
                  { id: 'failed_fee', label: 'แพ้ค่าฟี 2 เท่า (Fee Burn)' },
                  { id: 'honest_win', label: 'ชนะจริงหลังหักค่าฟี' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSortMode(m.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    sortMode === m.id
                      ? m.id === 'honest_win'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-rose-600 text-white'
                      : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">ชื่อสูตร · กลุ่ม</th>
                    <th className="px-2 py-2 text-right font-medium">กำไรสุทธิจริง</th>
                    <th className="px-2 py-2 text-right font-medium">ย่อลึกสุด (Max DD)</th>
                    <th className="px-2 py-2 text-right font-medium">จำนวนไม้ / Win%</th>
                    <th className="pl-2 py-2 text-right font-medium">ด่านค่าฟี 2× (ฐาน ฿100k)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {sortedBots.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="px-2 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{row.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.category}
                          {row.lowSample ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {' '}
                              · ข้อมูลยังน้อย (&lt;30 ไม้ เสี่ยงฟลุ๊ค)
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          row.netReturnPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtPct(row.netReturnPct)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        -{row.maxDrawdownPct.toFixed(1)}%
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {row.trades} ไม้ · {row.winRatePct?.toFixed(0) ?? 0}%
                      </td>
                      <td className="pl-2 py-2.5 text-right font-mono tabular-nums">
                        <div
                          className={
                            row.stress2xPass
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          ฿{row.stress2xEquityThb.toLocaleString('th-TH')}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.stress2xPass ? 'ผ่าน' : 'ไม่ผ่าน (ค่าฟีกิน)'}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 10 Bot Squads Honest Stress Summary */}
          {squads.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สรุป 10 ทีมบอทผสม (Bot Squads) · วัดผลหลังหักค่าฟี 2 เท่า
              </h2>
              <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                {squads.map((sq, idx) => (
                  <div
                    key={sq.id || idx}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {sq.name_th || sq.id}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {sq.desc_th || sq.best_mode || 'ทีมผสมหลายสัญญาณ'}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums text-right">
                      <span
                        className={
                          sq.stress_pass
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : 'font-medium text-rose-600 dark:text-rose-400'
                        }
                      >
                        {sq.stress_pass ? 'ผ่านด่านค่าฟี 2×' : 'ไม่ผ่านค่าฟี 2×'}
                      </span>
                      {typeof sq.stress_2x_100k === 'number' ? (
                        <span className="ml-2 text-slate-600 dark:text-slate-300">
                          ฿{Math.round(sq.stress_2x_100k).toLocaleString('th-TH')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== SUBTAB 3: UNIFIED ZERO-KEY 24/7 AUTO-PAPER DESK ==================== */}
      {subTab === 'paper' && (
        <div className="space-y-5">
          {/* Equity & Auto-Pilot Control Surface */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  พอร์ตจำลองอัตโนมัติ (Zero-Key Autonomous Paper Desk · บันทึกลงดิสก์ทุกคำสั่ง)
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">มูลค่าพอร์ตสุทธิ</div>
                    <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      ${(paper?.equityUsd ?? 100000).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">เงินสดคงเหลือ</div>
                    <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      ${(paper?.cashUsd ?? 100000).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">กำไร/ขาดทุนลอยตัว</div>
                    <div
                      className={`font-mono text-lg font-semibold tabular-nums ${
                        (paper?.unrealizedPnlUsd ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {(paper?.unrealizedPnlUsd ?? 0) >= 0 ? '+' : ''}$
                      {(paper?.unrealizedPnlUsd ?? 0).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">สแกนแล้ว / ปิดไม้</div>
                    <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {paper?.autoPilot.ticksCompleted ?? 0} รอบ · {paper?.autoPilot.tradesExecuted ?? 0} ไม้
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  สถานะล่าสุด: {paper?.autoPilot.lastTickNote || 'พร้อมทำงาน'} · อัปเดต{' '}
                  {formatThaiDateTime(paper?.autoPilot.lastTickUtc)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={handleAutoTick}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  สแกนตลาดตอนนี้
                </button>
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={async () => {
                    if (!paper) return;
                    setBusyPaper(true);
                    await togglePaperAutoPilot({ enabled: !paper.autoPilot.enabled });
                    await onRefreshAll();
                    setBusyPaper(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {paper?.autoPilot.enabled ? (
                    <>
                      <Pause className="h-3.5 w-3.5 text-emerald-600" />
                      Auto-Pilot: เปิดอยู่
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 text-slate-500" />
                      Auto-Pilot: หยุดชั่วคราว
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={handleReconcile}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  ตรวจยอดตรง
                </button>
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={handleResetPaper}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  รีเซ็ต $100k
                </button>
              </div>
            </div>

            {/* Strategy Selector + Manual Order + 2-Step Kill Switch */}
            <div className="mt-5 grid grid-cols-1 gap-5 border-t border-slate-200 pt-4 dark:border-slate-800 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-7">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  ส่งคำสั่งจำลองด้วยตนเอง (ผ่าน Pre-Trade Risk Gate ทุกไม้)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="สินทรัพย์"
                    value={orderSym}
                    onChange={(e) => setOrderSym(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="BTC">BTC</option>
                    <option value="ETH">ETH</option>
                    <option value="SOL">SOL</option>
                    <option value="GOLD">GOLD</option>
                    <option value="SPY">SPY</option>
                    <option value="NVDA">NVDA</option>
                  </select>
                  <select
                    aria-label="ฝั่งซื้อขาย"
                    value={orderSide}
                    onChange={(e) => setOrderSide(e.target.value as 'BUY' | 'SELL')}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="BUY">BUY (ซื้อ)</option>
                    <option value="SELL">SELL (ขาย)</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.001"
                    value={orderQty}
                    onChange={(e) => setOrderQty(e.target.value)}
                    className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={busyPaper || paper?.limits.killSwitchActive}
                    onClick={() => handlePaperOrder(false)}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
                  >
                    ส่งคำสั่ง
                  </button>
                  <button
                    type="button"
                    disabled={busyPaper}
                    onClick={() => handlePaperOrder(true)}
                    className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-950/40"
                  >
                    ทดสอบ Risk Gate (สั่งเกินเพดาน)
                  </button>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  เพดานป้องกันปัจจุบัน: สูงสุด ${paper?.limits.maxOrderUsd.toLocaleString()}/ไม้ · ขาดทุนรายวันไม่เกิน{' '}
                  {paper?.limits.maxDailyLossPct}% · กระจุกตัวไม่เกิน {paper?.limits.maxAssetWeightPct}%/สินทรัพย์
                </div>
              </div>

              {/* 2-Step Global Kill Switch */}
              <div className="space-y-2 lg:col-span-5 lg:border-l lg:border-slate-200 lg:pl-5 dark:lg:border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  เบรกฉุกเฉิน 2 ขั้นตอน (Global Kill-Switch)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ปิดทุกโพซิชันจำลองและล็อกการออกไม้ใหม่ทันทีหากตลาดเกิดเหตุไม่คาดฝัน
                </p>
                {paper?.limits.killSwitchActive ? (
                  <button
                    type="button"
                    disabled={busyPaper}
                    onClick={() => handleKillSwitch(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    ปลดล็อก Kill-Switch (กลับมาทำงาน)
                  </button>
                ) : killConfirmStep ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyPaper}
                      onClick={() => handleKillSwitch(true)}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      ยืนยันปิดทุกไม้ทันที
                    </button>
                    <button
                      type="button"
                      onClick={() => setKillConfirmStep(false)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"
                    >
                      ยกเลิก
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setKillConfirmStep(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    เปิดเบรกฉุกเฉิน (Kill-Switch)
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Open Positions + Audit Trail */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                โพซิชันที่ถืออยู่ ({paper?.positions.length ?? 0})
              </h2>
              <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                {(paper?.positions || []).map((p) => (
                  <div key={p.symbol} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.symbol} · {p.qty} หน่วย
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        ทุน ${p.avgPrice.toFixed(2)} · SL ${p.stopLossPrice?.toFixed(2) ?? '—'} · TP $
                        {p.takeProfitPrice?.toFixed(2) ?? '—'}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div
                        className={`font-semibold ${
                          p.unrealizedUsd >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {p.unrealizedUsd >= 0 ? '+' : ''}${p.unrealizedUsd.toFixed(2)} (
                        {fmtPct(p.unrealizedPct)})
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        ราคาล่าสุด ${p.markPrice.toFixed(2)}
                      </div>
                    </div>
                  </div>
                ))}
                {(!paper?.positions || paper.positions.length === 0) && (
                  <div className="py-5 text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีโพซิชันเปิดค้าง (Auto-Pilot จะเปิดไม้เมื่อพบสัญญาณผ่านเพดานเสี่ยง)
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สมุดบันทึกคำสั่งและเหตุการณ์ (Append-Only Audit Log)
              </h2>
              <div className="mt-3 max-h-64 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
                {(paper?.auditTrail || []).slice(0, 15).map((ev) => (
                  <div key={ev.id} className="flex items-start gap-2 py-2 text-xs">
                    {ev.riskPassed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-800 dark:text-slate-200">{ev.summary}</div>
                      <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {ev.eventType} · {formatThaiDateTime(ev.ts)}
                      </div>
                    </div>
                  </div>
                ))}
                {(!paper?.auditTrail || paper.auditTrail.length === 0) && (
                  <div className="py-5 text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีเหตุการณ์บันทึก
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
