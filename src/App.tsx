import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Briefcase,
  FlaskConical,
  LineChart,
  Moon,
  Sun,
} from 'lucide-react';
import type { ExperimentMemoryState } from './lib/experimentEngine';
import {
  fetchHomeBootstrap,
  fetchInstitutionalQuant,
  fetchInvestmentHub,
  fetchLabMemory,
  fetchLiveBotsSummary,
  fetchPaperStatus,
  normalizeBotRows,
  runLabExperiment,
  type HomeBootstrapData,
  type InstitutionalQuantData,
  type InvestmentHubData,
  type LiveBotsSummaryData,
  type PaperStatusResponse,
} from './lib/apiClient';
import { TodayView } from './components/TodayView';
import { AutoLabView } from './components/AutoLabView';
import { InvestView } from './components/InvestView';
import { ChartToolsView } from './components/ChartToolsView';

type MainTab = 'today' | 'lab' | 'invest' | 'chart';

const NAV_ITEMS: Array<{
  id: MainTab;
  label: string;
  shortLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: 'วันนี้', shortLabel: 'วันนี้', Icon: Activity },
  { id: 'lab', label: 'ทดลองอัตโนมัติ', shortLabel: 'ทดลอง', Icon: FlaskConical },
  { id: 'invest', label: 'ลงทุน & เหตุผล', shortLabel: 'ลงทุน', Icon: Briefcase },
  { id: 'chart', label: 'กราฟ & ตั้งค่า', shortLabel: 'กราฟ', Icon: LineChart },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('today');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  const [bootstrap, setBootstrap] = useState<HomeBootstrapData | null>(null);
  const [botsSummary, setBotsSummary] = useState<LiveBotsSummaryData | null>(null);
  const [investHub, setInvestHub] = useState<InvestmentHubData | null>(null);
  const [institutional, setInstitutional] = useState<InstitutionalQuantData | null>(null);
  const [memory, setMemory] = useState<ExperimentMemoryState | null>(null);
  const [paper, setPaper] = useState<PaperStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningExperiment, setRunningExperiment] = useState(false);

  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'error' } | null>(
    null
  );

  const notify = useCallback((msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('alina_theme_v2', next);
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const refreshDynamicState = useCallback(async () => {
    const [mem, pap] = await Promise.all([fetchLabMemory(), fetchPaperStatus()]);
    if (mem) setMemory(mem);
    if (pap) setPaper(pap);
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchHomeBootstrap(),
      fetchLiveBotsSummary(),
      fetchInvestmentHub(),
      fetchInstitutionalQuant(),
      fetchLabMemory(),
      fetchPaperStatus(),
    ]).then(([boot, bots, hub, inst, mem, pap]) => {
      if (!mounted) return;
      if (boot) setBootstrap(boot);
      if (bots) setBotsSummary(bots);
      if (hub) setInvestHub(hub);
      if (inst) setInstitutional(inst);
      if (mem) setMemory(mem);
      if (pap) setPaper(pap);
      setLoading(false);
    });

    const interval = setInterval(() => {
      void refreshDynamicState();
    }, 30_000);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [refreshDynamicState]);

  const handleRunExperiment = useCallback(
    async (symbol = 'AUTO') => {
      if (runningExperiment) return;
      setRunningExperiment(true);
      try {
        const res = await runLabExperiment(symbol);
        if (res.ok && res.memory) {
          setMemory(res.memory);
          notify(
            res.cycle?.promoted
              ? `รอบ #${res.cycle.cycleId} (${res.cycle.symbol}): อัปเกรดสูตรควบคุมหลักสำเร็จ!`
              : `รอบ #${res.cycle?.cycleId} (${res.cycle?.symbol}): บันทึกบทเรียนเรียบร้อย (คงค่าเดิมที่ปลอดภัยกว่า)`,
            res.cycle?.promoted ? 'success' : 'info'
          );
        } else {
          notify(res.error || 'ไม่สามารถรันการทดลองได้ชั่วคราว', 'error');
        }
      } catch {
        notify('การเชื่อมต่อเซิร์ฟเวอร์ขัดข้องชั่วคราว', 'error');
      } finally {
        setRunningExperiment(false);
      }
    },
    [runningExperiment, notify]
  );

  const botRows = useMemo(() => normalizeBotRows(botsSummary), [botsSummary]);
  const squads = useMemo(
    () => botsSummary?.modes?.short_h1?.bot_squads?.squads || [],
    [botsSummary]
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract: Brand | 4 Single-Line Tabs | 1 Primary CTA + Theme Toggle */}
      <header className="sticky top-0 z-40 h-13 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 px-4">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="flex shrink-0 items-center gap-2 text-left"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-white dark:bg-sky-500 dark:text-slate-950">
              A
            </span>
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
              ALINA
            </span>
          </button>

          {/* Zone 2: Strictly 4 Single-Line Task-Based Tabs (Desktop) */}
          <nav aria-label="เมนูหลัก" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-100 text-slate-950 dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action + Clean Theme Toggle */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunExperiment('AUTO')}
              disabled={runningExperiment}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              {runningExperiment ? 'กำลังรัน...' : 'รันทดลอง'}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Subtle Toast Banner */}
      {toast && (
        <div
          role="status"
          className={`fixed right-4 top-16 z-50 max-w-sm rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
            toast.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
              : toast.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100'
              : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Main Content Container */}
      <main className="mx-auto max-w-6xl px-4 pb-20 pt-5 md:pb-12">
        {loading ? (
          <div className="space-y-4 py-8">
            <div className="h-32 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="h-48 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
              <div className="h-48 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'today' && (
              <TodayView
                bootstrap={bootstrap}
                botRows={botRows}
                memory={memory}
                paper={paper}
                onNavigate={setActiveTab}
                onRunExperiment={() => void handleRunExperiment('AUTO')}
                runningExperiment={runningExperiment}
              />
            )}

            {activeTab === 'lab' && (
              <AutoLabView
                memory={memory}
                botRows={botRows}
                squads={squads}
                paper={paper}
                bootstrap={bootstrap}
                runningExperiment={runningExperiment}
                onRunExperiment={handleRunExperiment}
                onRefreshAll={refreshDynamicState}
                onNotify={notify}
              />
            )}

            {activeTab === 'invest' && (
              <InvestView hub={investHub} bootstrap={bootstrap} />
            )}

            {activeTab === 'chart' && (
              <ChartToolsView
                institutional={institutional}
                memory={memory}
                theme={theme}
                onToggleTheme={toggleTheme}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Compact Mobile Bottom Navigation (h-14 + h-13 header = 108px <= 13% of 844px viewport) */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95 md:hidden"
      >
        {NAV_ITEMS.map(({ id, shortLabel, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                active
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="whitespace-nowrap">{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
