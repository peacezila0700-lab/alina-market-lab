import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FlaskConical,
  Pause,
  Play,
  Search,
  Skull,
} from 'lucide-react';
import type {
  ExperimentMemoryState,
  HonestSortMode,
  HonestStrategyRow,
} from '../lib/experimentEngine';
import { sortStrategiesHonest } from '../lib/experimentEngine';
import type {
  AdaptiveCompareResponse,
  DisplayCurrency,
  HomeBootstrapData,
  LiveBotsSummaryData,
} from '../lib/apiClient';
import {
  fetchAdaptiveCompare,
  formatCurrencyFromThb,
  formatThaiDateTime,
  normalizeBotRows,
  toggleLabAutoLearn,
} from '../lib/apiClient';
import { QuantPlaygroundPanel } from './QuantPlaygroundPanel';

export type LabSubTab =
  | 'theories'
  | 'scoreboard'
  | 'pro_stress'
  | 'squads_evolution'
  | 'squads'
  | 'evolution'
  | 'memory';

import { BotSquadsPanel } from './BotSquadsPanel';
import { EvolutionLabPanel } from './EvolutionLabPanel';
import { ProStressArenaPanel } from './ProStressArenaPanel';
import { IndicatorDetailDrawer } from './IndicatorDetailDrawer';

interface AutoLabViewProps {
  memory: ExperimentMemoryState | null;
  botsSummary: LiveBotsSummaryData | null;
  botRows: HonestStrategyRow[];
  bootstrap: HomeBootstrapData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  initialSubTab?: LabSubTab;
  initialBotId?: string;
  initialBotTf?: 'short_h1' | 'long_d1';
  initialBotAsset?: string;
  onSubTabChange?: (sub: LabSubTab) => void;
  onSelectBot?: (botId: string, tf?: 'short_h1' | 'long_d1', asset?: string) => void;
  onInspectChart?: (symbol: string) => void;
  runningExperiment: boolean;
  onRunExperiment: (symbol?: string) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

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
  botsSummary,
  botRows,
  bootstrap,
  currency = 'THB',
  usdThb = 33.86,
  initialSubTab,
  initialBotId,
  initialBotTf,
  initialBotAsset,
  onSubTabChange,
  onSelectBot,
  onInspectChart,
  runningExperiment,
  onRunExperiment,
  onRefreshAll,
  onNotify,
}) => {
  type CoreLabTab = 'theories' | 'scoreboard' | 'pro_stress' | 'squads_evolution';
  const mapToCoreTab = (t?: LabSubTab): CoreLabTab => {
    if (t === 'scoreboard' || t === 'pro_stress' || t === 'theories') return t;
    if (t === 'squads' || t === 'evolution' || t === 'memory' || t === 'squads_evolution') {
      return 'squads_evolution';
    }
    return 'theories';
  };
  const [subTab, setSubTab] = useState<CoreLabTab>(mapToCoreTab(initialSubTab));
  const [squadInnerTab, setSquadInnerTab] = useState<'squads' | 'evolution' | 'memory'>(
    initialSubTab === 'evolution' || initialSubTab === 'memory' ? initialSubTab : 'squads'
  );

  React.useEffect(() => {
    if (initialSubTab) {
      setSubTab(mapToCoreTab(initialSubTab));
      if (initialSubTab === 'squads' || initialSubTab === 'evolution' || initialSubTab === 'memory') {
        setSquadInnerTab(initialSubTab);
      }
    }
  }, [initialSubTab]);

  function selectSubTab(next: CoreLabTab) {
    setSubTab(next);
    onSubTabChange?.(next);
  }

  // Subtab 1: Self-Learning Memory controls
  const [expSymbol, setExpSymbol] = useState<string>('AUTO');
  const [cycleFilter, setCycleFilter] = useState<'all' | 'failed' | 'promoted'>('all');
  const [togglingLearn, setTogglingLearn] = useState(false);

  // Subtab 2: Indicator Groups & Balanced 80-Bot Scoreboard (30 Adaptive + 50 Non-Adaptive)
  const [botTf, setBotTf] = useState<'short_h1' | 'long_d1'>(initialBotTf || 'short_h1');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [adaptiveFilter, setAdaptiveFilter] = useState<'all' | 'adaptive' | 'non_adaptive'>('all');
  const [pnlFilter, setPnlFilter] = useState<'all' | 'winners' | 'losers'>('all');
  const [sortMode, setSortMode] = useState<HonestSortMode>('honest_win');
  const [botSearch, setBotSearch] = useState('');
  const [selectedBotId, setSelectedBotId] = useState<string>(initialBotId || '');
  const [selectedBotAsset, setSelectedBotAsset] = useState<string>(initialBotAsset || 'BTC');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(Boolean(initialBotId));

  // Adaptive vs Non-Adaptive Regime Head-to-Head Benchmark State
  const [benchSymbol, setBenchSymbol] = useState<string>('SPY');
  const [benchData, setBenchData] = useState<AdaptiveCompareResponse | null>(null);
  const [loadingBench, setLoadingBench] = useState<boolean>(false);

  React.useEffect(() => {
    if (subTab !== 'scoreboard') return;
    let active = true;
    setLoadingBench(true);
    void fetchAdaptiveCompare(benchSymbol).then((res) => {
      if (!active) return;
      if (res && res.ok) setBenchData(res);
      setLoadingBench(false);
    });
    return () => {
      active = false;
    };
  }, [subTab, benchSymbol]);

  React.useEffect(() => {
    if (initialBotId) {
      setSelectedBotId(initialBotId);
      setDrawerOpen(true);
    }
  }, [initialBotId]);

  React.useEffect(() => {
    if (initialBotTf) setBotTf(initialBotTf);
  }, [initialBotTf]);

  React.useEffect(() => {
    if (initialBotAsset) setSelectedBotAsset(initialBotAsset);
  }, [initialBotAsset]);

  React.useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const activeModeRows = useMemo(
    () => (botsSummary ? normalizeBotRows(botsSummary, botTf) : botRows),
    [botsSummary, botTf, botRows]
  );

  const groupSummaries = useMemo(() => {
    const map = new Map<
      string,
      { name: string; count: number; sumRet: number; worstDd: number; pass2x: number }
    >();
    for (const r of activeModeRows) {
      const g = r.category || 'อื่นๆ';
      const cur = map.get(g) || { name: g, count: 0, sumRet: 0, worstDd: 0, pass2x: 0 };
      cur.count += 1;
      cur.sumRet += r.netReturnPct;
      if (r.maxDrawdownPct > cur.worstDd) cur.worstDd = r.maxDrawdownPct;
      if (r.stress2xPass) cur.pass2x += 1;
      map.set(g, cur);
    }
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        avgRetPct: Number((g.sumRet / Math.max(1, g.count)).toFixed(2)),
      }))
      .sort((a, b) => b.avgRetPct - a.avgRetPct);
  }, [activeModeRows]);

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

  const winLossStats = useMemo(() => {
    const winners = activeModeRows.filter((r) => r.netReturnPct > 0);
    const losers = activeModeRows.filter((r) => r.netReturnPct <= 0);
    const dedupTop = (arr: HonestStrategyRow[]) => {
      const seen = new Set<string>();
      const out: HonestStrategyRow[] = [];
      for (const item of arr) {
        const sig = `${item.netReturnPct}|${item.trades}|${item.maxDrawdownPct}`;
        if (!seen.has(sig)) {
          seen.add(sig);
          out.push(item);
        }
        if (out.length >= 3) break;
      }
      return out;
    };
    const topWinners = dedupTop(sortStrategiesHonest(winners, 'honest_win'));
    const worstLosers = dedupTop(sortStrategiesHonest(losers, 'worst_loss'));
    return {
      winnersCount: winners.length,
      losersCount: losers.length,
      topWinners,
      worstLosers,
    };
  }, [activeModeRows]);

  const adaptiveCounts = useMemo(() => {
    const adaptive = activeModeRows.filter((r) => r.adaptiveType === 'adaptive').length;
    return { adaptive, nonAdaptive: activeModeRows.length - adaptive };
  }, [activeModeRows]);

  const sortedBots = useMemo(() => {
    const q = botSearch.trim().toLowerCase();
    const filtered = activeModeRows.filter((r) => {
      if (selectedGroup !== 'ALL' && r.category !== selectedGroup) return false;
      if (adaptiveFilter === 'adaptive' && r.adaptiveType !== 'adaptive') return false;
      if (adaptiveFilter === 'non_adaptive' && r.adaptiveType === 'adaptive') return false;
      if (pnlFilter === 'winners' && r.netReturnPct <= 0) return false;
      if (pnlFilter === 'losers' && r.netReturnPct > 0) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.adaptiveLabelTh || '').toLowerCase().includes(q)
      );
    });
    return sortStrategiesHonest(filtered, sortMode);
  }, [activeModeRows, selectedGroup, adaptiveFilter, pnlFilter, sortMode, botSearch]);

  const activeInspectedBot = useMemo(() => {
    if (selectedBotId) {
      const found = activeModeRows.find((r) => r.id === selectedBotId);
      if (found) return found;
    }
    return winLossStats.topWinners[0] || sortedBots[0] || activeModeRows[0] || null;
  }, [selectedBotId, activeModeRows, winLossStats.topWinners, sortedBots]);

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
    } catch {
      onNotify('ไม่สามารถสลับสถานะ Auto-Learn ได้ชั่วคราว', 'error');
    } finally {
      setTogglingLearn(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + 4 Focused Single-Line Scrollable Tabs */}
      <div className="space-y-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
            ห้องทดลองบอท · 14 ทฤษฎีเทรด &amp; 80 อินดิเคเตอร์
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            รันครบ 14 ทฤษฎีพร้อมกันอัตโนมัติ · 80 อินดิเคเตอร์ (Adaptive vs คงที่) · วิกฤต 26 ปี Monte Carlo · ทีมบอท 10 กลุ่ม &amp; OOS
          </p>
        </div>

        <div
          role="tablist"
          aria-label="มุมมองห้องทดลองบอท"
          className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          {(
            [
              { id: 'theories', label: '14 ทฤษฎีเทรด (Auto Matrix)' },
              { id: 'scoreboard', label: `80 อินดิเคเตอร์ (Adaptive vs คงที่)` },
              { id: 'pro_stress', label: 'วิกฤต 26 ปี · Monte Carlo · Arena' },
              { id: 'squads_evolution', label: 'กลุ่มบอท 10 ทีม & วิวัฒนาการ OOS' },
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

      {/* ==================== TAB 1: FULL-SPECTRUM 14 THEORIES & BOTS ==================== */}
      {subTab === 'theories' && (
        <QuantPlaygroundPanel
          bootstrap={bootstrap}
          currency={currency}
          usdThb={usdThb}
        />
      )}

      {/* ==================== TAB 4: 10 BOT SQUADS, AI EVOLUTION & OOS MEMORY ==================== */}
      {subTab === 'squads_evolution' && (
        <div className="space-y-4">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs dark:border-slate-800 dark:bg-slate-950">
            {(
              [
                { id: 'squads', label: 'ทีมรวม 10 กลุ่ม' },
                { id: 'evolution', label: 'วิวัฒนาการยีน AI + Bandit' },
                { id: 'memory', label: 'สมุดทดลอง OOS & สุสานสูตรพัง' },
              ] as const
            ).map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => setSquadInnerTab(it.id)}
                className={`min-h-[34px] rounded-md px-3 font-medium transition ${
                  squadInnerTab === it.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {it.label}
              </button>
            ))}
          </div>

          {squadInnerTab === 'squads' && (
            <BotSquadsPanel
              botsSummary={botsSummary}
              currency={currency}
              usdThb={usdThb}
              onInspectBot={(id, tf, asset) => {
                const nextAsset = asset || 'BTC';
                setSelectedBotId(id);
                setBotTf(tf);
                setSelectedBotAsset(nextAsset);
                setDrawerOpen(true);
                selectSubTab('scoreboard');
                onSelectBot?.(id, tf, nextAsset);
              }}
            />
          )}

          {squadInnerTab === 'evolution' && <EvolutionLabPanel onNotify={onNotify} />}
        </div>
      )}

      {/* ==================== SUBTAB 0B: 26Y STRESS, MONTE CARLO, ARENA & CORRELATION ==================== */}
      {subTab === 'pro_stress' && (
        <ProStressArenaPanel
          currency={currency}
          usdThb={usdThb}
          onInspectChart={onInspectChart}
        />
      )}

      {/* ==================== SUBTAB 1: SELF-LEARNING MEMORY & FAILED TWEAKS GRAVEYARD ==================== */}
      {subTab === 'squads_evolution' && squadInnerTab === 'memory' && (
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
                  className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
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
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  {runningExperiment ? 'กำลังทดสอบ OOS...' : 'รันทดลองทันที'}
                </button>

                <button
                  type="button"
                  onClick={handleToggleAutoLearn}
                  disabled={togglingLearn}
                  className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
                    className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition ${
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

      {/* ==================== SUBTAB 2: ADAPTIVE VS NON-ADAPTIVE BENCHMARK & 80-BOT SCOREBOARD ==================== */}
      {subTab === 'scoreboard' && (
        <div className="space-y-5">
          {/* Adaptive (30) vs Non-Adaptive (50) Regime Head-to-Head Benchmark */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เทียบจริง: อินดิเคเตอร์ปรับตัวตามตลาด (Adaptive {adaptiveCounts.adaptive}) ปะทะ พารามิเตอร์คงที่ (Non-Adaptive {adaptiveCounts.nonAdaptive})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  รันทดสอบย้อนหลังหลายปีบนแท่งเทียนจริงทุกตัว (Zero-Lookahead + หักค่าฟี/Slippage) แยกผลตามสภาวะตลาด เทรนด์ / ไซด์เวย์ / ผันผวนสูง
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['SPY', 'QQQ', 'GLD', 'BTC', 'ETH', 'SOL'] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => setBenchSymbol(sym)}
                    className={`min-h-[34px] rounded-md px-2.5 font-mono text-xs font-medium transition ${
                      benchSymbol === sym
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>

            {loadingBench ? (
              <div className="mt-4 h-36 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
            ) : benchData?.benchmark ? (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {(
                    [
                      {
                        key: 'adaptive' as const,
                        title: `กลุ่มปรับตัวตามตลาด · Adaptive (${benchData.benchmark.adaptive.count} สูตร)`,
                        cohort: benchData.benchmark.adaptive,
                        accent: 'text-emerald-700 dark:text-emerald-400',
                      },
                      {
                        key: 'non_adaptive' as const,
                        title: `กลุ่มพารามิเตอร์คงที่ · Non-Adaptive (${benchData.benchmark.nonAdaptive.count} สูตร)`,
                        cohort: benchData.benchmark.nonAdaptive,
                        accent: 'text-sky-700 dark:text-sky-400',
                      },
                    ]
                  ).map((side) => (
                    <div
                      key={side.key}
                      className="rounded-lg bg-slate-50/90 p-4 dark:bg-slate-950/60"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className={`text-xs font-semibold ${side.accent}`}>{side.title}</h3>
                        <button
                          type="button"
                          onClick={() => setAdaptiveFilter(side.key)}
                          className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                        >
                          กรองตารางดูกลุ่มนี้
                        </button>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">เฉลี่ยสุทธิ</div>
                          <div
                            className={`text-sm font-bold ${
                              side.cohort.avgNetRetPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtPct(side.cohort.avgNetRetPct)}
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">ค่าฟีกินเฉลี่ย</div>
                          <div className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                            -{Math.abs(Number(side.cohort.avgFeeBurnPct ?? 0)).toFixed(1)}%
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">Max DD เฉลี่ย</div>
                          <div className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                            -{Math.abs(Number(side.cohort.avgMaxDdPct ?? 0)).toFixed(1)}%
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">Win เฉลี่ย / ไม้</div>
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {Number(side.cohort.avgWinRatePct ?? 0).toFixed(0)}% · {Math.round(Number(side.cohort.avgTrades ?? 0))}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-2.5 font-mono text-[11px] tabular-nums text-slate-600 dark:border-slate-800 dark:text-slate-400">
                        <span>เทรนด์: <strong className="text-slate-900 dark:text-slate-100">{fmtPct(side.cohort.regimeNetPct?.trending)}</strong></span>
                        <span>ไซด์เวย์: <strong className="text-slate-900 dark:text-slate-100">{fmtPct(side.cohort.regimeNetPct?.sideways)}</strong></span>
                        <span>ผันผวนสูง: <strong className="text-slate-900 dark:text-slate-100">{fmtPct(side.cohort.regimeNetPct?.highVol)}</strong></span>
                      </div>

                      {Array.isArray(side.cohort.topIndicators) && side.cohort.topIndicators.length > 0 && (
                        <div className="mt-2.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Top 3 เด่นสุดบน {benchData.resolvedSymbol} (คลิกเจาะลึก):
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {side.cohort.topIndicators.slice(0, 3).map((ld) => (
                              <button
                                key={ld.id}
                                type="button"
                                onClick={() => {
                                  setSelectedBotId(ld.id);
                                  setSelectedBotAsset(benchSymbol === 'GLD' ? 'GOLD' : benchSymbol);
                                  setDrawerOpen(true);
                                }}
                                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 transition hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-500"
                              >
                                <span>{ld.labelTh || ld.nameTh || ld.id}</span>
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    Number(ld.netRetPct ?? 0) >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {fmtPct(ld.netRetPct)}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {benchData.benchmark.regimeWinnersTh && (
                  <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
                    <span>เทรนด์: <strong className="text-slate-900 dark:text-slate-100">{benchData.benchmark.regimeWinnersTh.trending}</strong></span>
                    <span>ไซด์เวย์: <strong className="text-slate-900 dark:text-slate-100">{benchData.benchmark.regimeWinnersTh.sideways}</strong></span>
                    <span>ผันผวนสูง: <strong className="text-slate-900 dark:text-slate-100">{benchData.benchmark.regimeWinnersTh.highVol}</strong></span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:bg-slate-950/70 dark:text-slate-300">
                  <span>
                    <strong className="text-slate-900 dark:text-slate-100">สรุปความจริง ({benchData.resolvedSymbol} · {benchData.benchmark.barsUsed} วัน · B&amp;H {fmtPct(benchData.benchmark.buyHoldPct)}):</strong>{' '}
                    {benchData.benchmark.honestSummaryTh}
                  </span>
                </div>
              </div>
            ) : null}
          </section>

          {/* 5 Indicator Groups Comparison & Filter Surface */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  กลุ่มอินดิเคเตอร์ทั้ง {groupSummaries.length} กลุ่ม ({activeModeRows.length}/{botsSummary?.n_indicators ?? activeModeRows.length} สูตรจริง · อัปเดต {formatThaiDateTime(botsSummary?.updated_utc || botsSummary?.generated_utc)})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  รวม {adaptiveCounts.adaptive} สูตรปรับตัว (Adaptive) + {adaptiveCounts.nonAdaptive} สูตรคงที่ (Non-Adaptive) = {activeModeRows.length} สูตรแยกคณิตศาสตร์คนละตัว — กดเลือกกลุ่มเพื่อกรองตารางด้านล่าง
                </p>
              </div>

              {/* Timeframe Switcher: H1 vs D1 */}
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => {
                    setBotTf('short_h1');
                    setSelectedGroup('ALL');
                  }}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition ${
                    botTf === 'short_h1'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  ระยะสั้น (H1)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBotTf('long_d1');
                    setSelectedGroup('ALL');
                  }}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition ${
                    botTf === 'long_d1'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  ระยะยาว (D1)
                </button>
              </div>
            </div>

            {/* Clickable Group Summary Grid */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <button
                type="button"
                onClick={() => setSelectedGroup('ALL')}
                className={`rounded-lg border p-3 text-left transition ${
                  selectedGroup === 'ALL'
                    ? 'border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/40'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  ทั้งหมดทุกกลุ่ม
                </div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {activeModeRows.length} สูตร
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  รวมทั้ง 5 กลุ่ม
                </div>
              </button>

              {groupSummaries.map((g) => {
                const active = selectedGroup === g.name;
                return (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => setSelectedGroup(active ? 'ALL' : g.name)}
                    className={`rounded-lg border p-3 text-left transition ${
                      active
                        ? 'border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/40'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {g.name}
                    </div>
                    <div
                      className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                        g.avgRetPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      เฉลี่ย {fmtPct(g.avgRetPct)}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {g.count} ตัว · ย่อ -{g.worstDd.toFixed(0)}%
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Balanced Winners vs Losers Side-by-Side Reality Strip */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Top 3 Winners */}
            <div className="rounded-xl border border-emerald-200/80 bg-white p-4 dark:border-emerald-900/50 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  ฝั่งกำไรจริง Top 3 ({winLossStats.winnersCount}/{activeModeRows.length} สูตรที่บวก)
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setPnlFilter('winners');
                    setSortMode('honest_win');
                  }}
                  className="min-h-[32px] text-xs font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
                >
                  ดูฝั่งกำไรทั้งหมด
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {winLossStats.topWinners.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      setSelectedBotId(w.id);
                      if (w.bestAsset) setSelectedBotAsset(w.bestAsset);
                      setDrawerOpen(true);
                    }}
                    className={`rounded-lg p-2.5 text-left transition ${
                      drawerOpen && activeInspectedBot?.id === w.id
                        ? 'bg-emerald-50 ring-1 ring-emerald-500 dark:bg-emerald-950/40 dark:ring-emerald-400'
                        : 'bg-slate-50/90 hover:bg-slate-100 dark:bg-slate-950/60 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {w.name}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {fmtPct(w.netReturnPct)}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      DD -{w.maxDrawdownPct.toFixed(1)}% · Win {w.winRatePct?.toFixed(0) ?? 0}%
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Worst 3 Losers */}
            <div className="rounded-xl border border-rose-200/80 bg-white p-4 dark:border-rose-900/50 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                  ฝั่งขาดทุนหนักสุด Top 3 ({winLossStats.losersCount}/{activeModeRows.length} สูตรที่ติดลบ)
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setPnlFilter('losers');
                    setSortMode('worst_loss');
                  }}
                  className="min-h-[32px] text-xs font-medium text-rose-700 underline-offset-2 hover:underline dark:text-rose-400"
                >
                  ดูฝั่งขาดทุนทั้งหมด
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {winLossStats.worstLosers.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setSelectedBotId(l.id);
                      if (l.bestAsset) setSelectedBotAsset(l.bestAsset);
                      setDrawerOpen(true);
                    }}
                    className={`rounded-lg p-2.5 text-left transition ${
                      drawerOpen && activeInspectedBot?.id === l.id
                        ? 'bg-rose-50 ring-1 ring-rose-500 dark:bg-rose-950/40 dark:ring-rose-400'
                        : 'bg-slate-50/90 hover:bg-slate-100 dark:bg-slate-950/60 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {l.name}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">
                      {fmtPct(l.netReturnPct)}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      DD -{l.maxDrawdownPct.toFixed(1)}% · Win {l.winRatePct?.toFixed(0) ?? 0}%
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 50-Bot Truth Table Immediately Accessible (Slide-Over Drawer Opens on Demand) */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตารางความจริงอินดิเคเตอร์{' '}
                  {selectedGroup === 'ALL'
                    ? `(${sortedBots.length} สูตร · กำไร ${winLossStats.winnersCount} / ขาดทุน ${winLossStats.losersCount})`
                    : `· กลุ่ม ${selectedGroup} (${sortedBots.length} สูตร)`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  คลิกแถวใดก็ได้เพื่อเปิดหน้าต่างสไลด์เจาะลึกกราฟรายวัน 7–360 วัน, สถิติ &gt;360 วัน และประวัติออกไม้จริง
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeInspectedBot && (
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    className="min-h-[38px] whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs font-medium text-sky-700 transition hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300"
                  >
                    เจาะลึก: {activeInspectedBot.name}
                  </button>
                )}
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={botSearch}
                    onChange={(e) => setBotSearch(e.target.value)}
                    placeholder="ค้นหาสูตร เช่น RSI, Supertrend"
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Balanced Filter + Adaptive Filter + 4 Honest Sort Mode Controls */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${activeModeRows.length})` },
                    { id: 'adaptive', label: `Adaptive ปรับตัว (${adaptiveCounts.adaptive})` },
                    { id: 'non_adaptive', label: `คงที่ Non-Adaptive (${adaptiveCounts.nonAdaptive})` },
                  ] as const
                ).map((af) => (
                  <button
                    key={af.id}
                    type="button"
                    onClick={() => setAdaptiveFilter(af.id)}
                    className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      adaptiveFilter === af.id
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {af.label}
                  </button>
                ))}
                {(
                  [
                    { id: 'all', label: 'ทุกผลลัพธ์' },
                    { id: 'winners', label: `ฝั่งกำไร (${winLossStats.winnersCount})` },
                    { id: 'losers', label: `ฝั่งขาดทุน (${winLossStats.losersCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPnlFilter(f.id)}
                    className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      pnlFilter === f.id
                        ? f.id === 'winners'
                          ? 'bg-emerald-600 text-white'
                          : f.id === 'losers'
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'honest_win', label: 'เรียงกำไรสูงสุด' },
                    { id: 'worst_loss', label: 'เรียงขาดทุนหนักสุด' },
                    { id: 'worst_dd', label: 'เรียงย่อลึกสุด' },
                    { id: 'failed_fee', label: 'เรียงแพ้ค่าฟี 2×' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSortMode(m.id)}
                    className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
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
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">ชื่อสูตร · กลุ่ม &amp; ประเภท (คลิกดูกราฟ 7–360D)</th>
                    <th className="px-2 py-2 text-right font-medium">กำไรสุทธิจริง</th>
                    <th className="px-2 py-2 text-right font-medium">ย่อลึกสุด (Max DD)</th>
                    <th className="px-2 py-2 text-right font-medium">จำนวนไม้ / Win%</th>
                    <th className="pl-2 py-2 text-right font-medium">
                      ด่านค่าฟี 2× (ฐาน {formatCurrencyFromThb(100000, currency, usdThb, 0)})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {sortedBots.map((row, idx) => {
                    const isSelected = drawerOpen && activeInspectedBot?.id === row.id;
                    return (
                      <tr
                        key={row.id}
                        onClick={() => {
                          setSelectedBotId(row.id);
                          if (row.bestAsset) setSelectedBotAsset(row.bestAsset);
                          setDrawerOpen(true);
                        }}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? 'bg-sky-50/90 dark:bg-sky-950/40'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 pr-2 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="px-2 py-2.5">
                          <div className="flex flex-wrap items-center gap-x-2 font-medium text-slate-900 dark:text-slate-100">
                            <span>{row.name}</span>
                            <span
                              className={`text-[11px] font-medium ${
                                row.adaptiveType === 'adaptive'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              · {row.adaptiveType === 'adaptive' ? 'Adaptive ปรับตัว' : 'คงที่'}
                            </span>
                            {isSelected && (
                              <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                                · กำลังเปิดดู
                              </span>
                            )}
                            {row.duplicateGroup && (
                              <span className="text-[11px] text-amber-600 dark:text-amber-400">
                                · สัญญาณซ้ำชุดเดียวกับ {row.duplicateGroup}
                              </span>
                            )}
                            {row.decayStatus === 'QUARANTINED' && (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                · พักใช้ (Decay)
                              </span>
                            )}
                            {row.decayStatus === 'WARNING' && (
                              <span className="text-[11px] text-amber-600 dark:text-amber-400">
                                · เริ่มแผ่ว
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {row.category}
                            {row.profitFactor !== undefined ? ` · PF ${row.profitFactor.toFixed(2)}` : ''}
                            {row.dsrProb !== undefined
                              ? ` · DSR ${(Math.max(0, Math.min(1, row.dsrProb > 1 ? row.dsrProb / 100 : row.dsrProb)) * 100).toFixed(0)}%`
                              : ''}
                            {row.metaProbPct !== undefined ? ` · Meta ${row.metaProbPct.toFixed(0)}%` : ''}
                            {row.bestAsset ? ` · เด่น ${row.bestAsset}` : ''}
                            {row.lowSample ? (
                              <span className="text-amber-600 dark:text-amber-400">
                                {' '}
                                · ข้อมูลยังน้อย (&lt;30 ไม้ เสี่ยงฟลุ๊ค)
                              </span>
                            ) : null}
                          </div>
                          {row.diagnosisTh && (
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {row.diagnosisTh}
                            </div>
                          )}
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
                            {formatCurrencyFromThb(row.stress2xEquityThb, currency, usdThb, 0)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {row.stress2xPass ? `ผ่าน (-${row.effectiveFeePct ?? 0}%)` : 'ไม่ผ่าน (ค่าฟีกิน)'}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Slide-Over Detail Drawer for Active Inspected Bot */}
          {drawerOpen && activeInspectedBot && (
            <div
              className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
              onClick={() => setDrawerOpen(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`รายละเอียดอินดิเคเตอร์ ${activeInspectedBot.name}`}
                className="h-full w-full max-w-3xl overflow-y-auto bg-white shadow-2xl dark:bg-slate-900"
                onClick={(e) => e.stopPropagation()}
              >
                <IndicatorDetailDrawer
                  indicatorId={activeInspectedBot.id}
                  indicatorName={activeInspectedBot.name}
                  mode={botTf}
                  defaultAsset={selectedBotAsset}
                  currency={currency}
                  usdThb={usdThb}
                  onInspectChart={onInspectChart}
                  onClose={() => setDrawerOpen(false)}
                />
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
};
