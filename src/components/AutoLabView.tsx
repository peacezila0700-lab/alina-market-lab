import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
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
import { DetailPageBar } from './DetailPageBar';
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
  lockedTab?: 'theories' | 'scoreboard' | 'pro_stress' | 'squads_evolution';
  initialBotId?: string;
  initialBotTf?: 'short_h1' | 'long_d1';
  initialBotAsset?: string;
  onSubTabChange?: (sub: LabSubTab) => void;
  onSelectBot?: (botId: string, tf?: 'short_h1' | 'long_d1', asset?: string) => void;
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
  lockedTab,
  initialBotId,
  initialBotTf,
  initialBotAsset,
  onSubTabChange,
  onSelectBot,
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
  const [subTab, setSubTab] = useState<CoreLabTab>(lockedTab || mapToCoreTab(initialSubTab));
  const [squadInnerTab, setSquadInnerTab] = useState<'squads' | 'evolution' | 'memory'>(
    initialSubTab === 'evolution' || initialSubTab === 'memory' ? initialSubTab : 'squads'
  );

  React.useEffect(() => {
    if (lockedTab) {
      setSubTab(lockedTab);
    } else if (initialSubTab) {
      setSubTab(mapToCoreTab(initialSubTab));
      if (initialSubTab === 'squads' || initialSubTab === 'evolution' || initialSubTab === 'memory') {
        setSquadInnerTab(initialSubTab);
      }
    }
  }, [lockedTab, initialSubTab]);

  function selectSubTab(next: CoreLabTab, keepDetail = false) {
    if (!keepDetail) {
      setDrawerOpen(false);
      onSelectBot?.('');
    }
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
  const [hideQuarantined, setHideQuarantined] = useState<boolean>(false);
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
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        onSelectBot?.('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, onSelectBot]);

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

  const quarantinedCount = useMemo(
    () => activeModeRows.filter((r) => r.decayStatus === 'QUARANTINED').length,
    [activeModeRows]
  );

  const sortedBots = useMemo(() => {
    const q = botSearch.trim().toLowerCase();
    const filtered = activeModeRows.filter((r) => {
      if (selectedGroup !== 'ALL' && r.category !== selectedGroup) return false;
      if (adaptiveFilter === 'adaptive' && r.adaptiveType !== 'adaptive') return false;
      if (adaptiveFilter === 'non_adaptive' && r.adaptiveType === 'adaptive') return false;
      if (pnlFilter === 'winners' && r.netReturnPct <= 0) return false;
      if (pnlFilter === 'losers' && r.netReturnPct > 0) return false;
      if (hideQuarantined && r.decayStatus === 'QUARANTINED') return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.adaptiveLabelTh || '').toLowerCase().includes(q)
      );
    });
    return sortStrategiesHonest(filtered, sortMode);
  }, [activeModeRows, selectedGroup, adaptiveFilter, pnlFilter, hideQuarantined, sortMode, botSearch]);

  const activeInspectedBot = useMemo(() => {
    if (selectedBotId) {
      const found = activeModeRows.find((r) => r.id === selectedBotId);
      if (found) return found;
    }
    return winLossStats.topWinners[0] || sortedBots[0] || activeModeRows[0] || null;
  }, [selectedBotId, activeModeRows, winLossStats.topWinners, sortedBots]);

  const botNavList = useMemo(
    () => (sortedBots.length > 0 ? sortedBots : activeModeRows),
    [sortedBots, activeModeRows]
  );

  const activeBotIdx = useMemo(() => {
    if (!activeInspectedBot) return 0;
    const idx = botNavList.findIndex((b) => b.id === activeInspectedBot.id);
    return idx >= 0 ? idx : 0;
  }, [botNavList, activeInspectedBot]);

  function openBotDetail(id: string, asset?: string) {
    setSelectedBotId(id);
    if (asset) setSelectedBotAsset(asset);
    setDrawerOpen(true);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeBotDetail() {
    setDrawerOpen(false);
    onSelectBot?.('');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function stepBot(delta: number) {
    if (botNavList.length === 0) return;
    const nextIdx = (activeBotIdx + delta + botNavList.length) % botNavList.length;
    const next = botNavList[nextIdx];
    setSelectedBotId(next.id);
    if (next.bestAsset) setSelectedBotAsset(next.bestAsset);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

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
      {!lockedTab && (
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
      )}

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
                selectSubTab('scoreboard', true);
                onSelectBot?.(id, tf, nextAsset);
                if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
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

      {/* ==================== SUBTAB 2: DEDICATED DETAIL PAGE OR 80-BOT BOX OVERVIEW ==================== */}
      {subTab === 'scoreboard' && drawerOpen && activeInspectedBot && (
        <div className="space-y-4">
          <DetailPageBar
            backLabel="กลับหน้ารวม 80 อินดิเคเตอร์"
            title={activeInspectedBot.name}
            subtitle={`${activeInspectedBot.category} · ${
              activeInspectedBot.adaptiveType === 'adaptive' ? 'Adaptive ปรับตัว' : 'คงที่'
            } · ${botTf === 'short_h1' ? 'ระยะสั้น H1' : 'ระยะยาว D1'}`}
            positionLabel={`${activeBotIdx + 1} / ${Math.max(1, botNavList.length)}`}
            onBack={closeBotDetail}
            onPrev={() => stepBot(-1)}
            onNext={() => stepBot(1)}
          />
          <IndicatorDetailDrawer
            indicatorId={activeInspectedBot.id}
            indicatorName={activeInspectedBot.name}
            botRow={activeInspectedBot}
            mode={botTf}
            defaultAsset={selectedBotAsset}
            currency={currency}
            usdThb={usdThb}
          />
        </div>
      )}

      {subTab === 'scoreboard' && (!drawerOpen || !activeInspectedBot) && (
        <div className="space-y-5">
          {/* Adaptive (30) vs Non-Adaptive (50) Regime Head-to-Head Summary Boxes */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เทียบกลุ่มปรับตัว ({adaptiveCounts.adaptive}) ปะทะ พารามิเตอร์คงที่ ({adaptiveCounts.nonAdaptive})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  สรุปผลรวมแยกตามสภาวะตลาดจริง — คลิกกล่องสูตรไหนก็ได้เพื่อเปิดหน้าเจาะลึกเฉพาะตัวนั้น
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
              <div className="mt-4 space-y-3">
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
                          กรองดูเฉพาะกลุ่มนี้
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

                      {Array.isArray(side.cohort.topIndicators) && side.cohort.topIndicators.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                          {side.cohort.topIndicators.slice(0, 3).map((ld) => (
                            <button
                              key={ld.id}
                              type="button"
                              onClick={() => openBotDetail(ld.id, benchSymbol === 'GLD' ? 'GOLD' : benchSymbol)}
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
                      )}
                    </div>
                  ))}
                </div>

                <div className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:bg-slate-950/70 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-slate-100">สรุปความจริง ({benchData.resolvedSymbol} · {benchData.benchmark.barsUsed} วัน · B&amp;H {fmtPct(benchData.benchmark.buyHoldPct)}):</strong>{' '}
                  {benchData.benchmark.honestSummaryTh}
                </div>
              </div>
            ) : null}
          </section>

          {/* 5 Indicator Groups Boxes & Timeframe Switcher */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เลือกดูตาม {groupSummaries.length} กลุ่มหลัก ({activeModeRows.length}/{botsSummary?.n_indicators ?? activeModeRows.length} สูตร · อัปเดต {formatThaiDateTime(botsSummary?.updated_utc || botsSummary?.generated_utc)})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  กดเลือกกลุ่มเพื่อกรองกล่องสูตรด้านล่าง (กำไร {winLossStats.winnersCount} / ขาดทุน {winLossStats.losersCount})
                </p>
              </div>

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

          {/* Search, Filters & Clean Indicator Boxes Grid */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  กล่องสูตรอินดิเคเตอร์{' '}
                  {selectedGroup === 'ALL'
                    ? `(${sortedBots.length} สูตร)`
                    : `· กลุ่ม ${selectedGroup} (${sortedBots.length} สูตร)`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  กดกล่องสูตรใดก็ได้เพื่อเข้าหน้าเจาะลึกเฉพาะตัว (เหตุผลกำไร/ขาดทุน · จำนวนไม้ · กราฟ 7–360D)
                </p>
              </div>
              <div className="relative w-full sm:w-64">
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

            {/* Filter + Sort Strip */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${activeModeRows.length})` },
                    { id: 'adaptive', label: `Adaptive (${adaptiveCounts.adaptive})` },
                    { id: 'non_adaptive', label: `คงที่ (${adaptiveCounts.nonAdaptive})` },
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
                    { id: 'all', label: 'ทุกผล' },
                    { id: 'winners', label: `กำไร (${winLossStats.winnersCount})` },
                    { id: 'losers', label: `ขาดทุน (${winLossStats.losersCount})` },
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
                {quarantinedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setHideQuarantined((v) => !v)}
                    className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      hideQuarantined
                        ? 'bg-amber-600 text-white'
                        : 'border border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/30'
                    }`}
                  >
                    {hideQuarantined
                      ? `ซ่อนสูตรถูกกักกันอยู่ (${quarantinedCount})`
                      : `ซ่อนสูตรถูกกักกัน (${quarantinedCount})`}
                  </button>
                )}
              </div>

              <select
                aria-label="เรียงลำดับอินดิเคเตอร์"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as HonestSortMode)}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="honest_win">เรียงกำไรสูงสุด</option>
                <option value="worst_loss">เรียงขาดทุนหนักสุด</option>
                <option value="worst_dd">เรียงย่อลึกสุด</option>
                <option value="failed_fee">เรียงแพ้ค่าฟี 2×</option>
              </select>
            </div>

            {/* Clean Responsive Grid of Indicator Boxes */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sortedBots.map((row, idx) => {
                const passed2x = row.stress2xPass && row.stress2xEquityThb > 100_000;
                const quarantined = row.decayStatus === 'QUARANTINED';
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => openBotDetail(row.id, row.bestAsset || selectedBotAsset)}
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                      quarantined
                        ? 'border-rose-200/80 bg-rose-50/25 hover:border-rose-400 dark:border-rose-900/40 dark:bg-rose-950/10'
                        : 'border-slate-200 bg-white hover:border-sky-400 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:hover:border-sky-500'
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          #{idx + 1} · {row.category} ·{' '}
                          <span
                            className={
                              row.adaptiveType === 'adaptive'
                                ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                : ''
                            }
                          >
                            {row.adaptiveType === 'adaptive' ? 'Adaptive' : 'คงที่'}
                          </span>
                        </span>
                        {quarantined ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">พักใช้ (Decay)</span>
                        ) : row.lowSample ? (
                          <span className="text-amber-600 dark:text-amber-400">ไม้น้อย &lt;30</span>
                        ) : row.bestAsset ? (
                          <span className="font-mono text-slate-400">เด่น {row.bestAsset}</span>
                        ) : null}
                      </div>

                      <h3 className="mt-1 truncate text-sm font-semibold text-slate-900 group-hover:text-sky-700 dark:text-slate-100 dark:group-hover:text-sky-400">
                        {row.name}
                      </h3>
                      {row.diagnosisTh && (
                        <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {row.diagnosisTh}
                        </p>
                      )}
                    </div>

                    <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                        <div>
                          <div className="font-sans text-[11px] text-slate-500">กำไรสุทธิ</div>
                          <div
                            className={`text-sm font-bold ${
                              row.netReturnPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtPct(row.netReturnPct)}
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
                            {row.trades} · {row.winRatePct?.toFixed(0) ?? 0}%
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-[11px]">
                        <span
                          className={`font-mono tabular-nums ${
                            passed2x
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {passed2x ? 'ผ่านด่านฟี 2×' : 'แพ้ค่าฟี 2×'} ·{' '}
                          {formatCurrencyFromThb(row.stress2xEquityThb, currency, usdThb, 0)}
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

            {sortedBots.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                ไม่พบอินดิเคเตอร์ที่ตรงกับตัวกรองที่เลือก
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
