import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Briefcase,
  FlaskConical,
  LineChart,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { ExperimentMemoryState } from './lib/experimentEngine';
import type { OmegaMlState } from './lib/omegaEngine';
import {
  fetchCatalysts,
  fetchCoreEngines,
  fetchDerivativesMacro,
  fetchHomeBootstrap,
  fetchInstitutionalQuant,
  fetchInvestmentHub,
  fetchLabMemory,
  fetchLiveBotsSummary,
  fetchLiveQuotes,
  fetchMarketAttribution,
  fetchOmegaState,
  fetchPaperStatus,
  fetchScreenerStructure,
  fetchSystemIntegrity,
  normalizeBotRows,
  runLabExperiment,
  type CatalystsData,
  type CoreEnginesData,
  type DerivativesMacroData,
  type DisplayCurrency,
  type HomeBootstrapData,
  type InstitutionalQuantData,
  type InvestmentHubData,
  type LiveBotsSummaryData,
  type LiveQuotesResponse,
  type MarketAttributionData,
  type PaperStatusResponse,
  type ScreenerStructureData,
  type SystemIntegrityReport,
} from './lib/apiClient';
import type { AppRoomTab } from './lib/navigationRouting';
import { TodayView } from './components/TodayView';
import { PortfolioCrashView, type PortfolioSubTab } from './components/PortfolioCrashView';
import { AutoLabView, type LabSubTab } from './components/AutoLabView';
import { PaperDeskView } from './components/PaperDeskView';
import { MarketResearchView, type MarketSubTab } from './components/MarketResearchView';
import { SettingsSystemModal } from './components/SettingsSystemModal';

const NAV_ITEMS: Array<{
  id: AppRoomTab;
  label: string;
  shortLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: 'หน้าแรก', shortLabel: 'หน้าแรก', Icon: Activity },
  { id: 'portfolio', label: 'พอร์ต & วิกฤต', shortLabel: 'พอร์ต', Icon: Briefcase },
  { id: 'lab', label: 'ทดลองบอท', shortLabel: 'ทดลอง', Icon: FlaskConical },
  { id: 'paper', label: 'พอร์ตจำลอง', shortLabel: 'จำลอง', Icon: ShieldCheck },
  { id: 'market', label: 'หุ้น & กราฟ', shortLabel: 'หุ้น/กราฟ', Icon: LineChart },
];

class RoomErrorBoundary extends React.Component<
  { roomName: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { roomName: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'เกิดข้อผิดพลาดในการแสดงผลห้องนี้' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-center dark:border-rose-900 dark:bg-rose-950/40">
          <h2 className="text-sm font-semibold text-rose-800 dark:text-rose-200">
            ห้อง {this.props.roomName} ขัดข้องชั่วคราว
          </h2>
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="mt-4 inline-flex min-h-[38px] items-center rounded-lg bg-rose-600 px-4 text-xs font-medium text-white hover:bg-rose-700"
          >
            โหลดห้องนี้ใหม่อีกครั้ง
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppRoomTab>('today');
  const [portfolioSubTab, setPortfolioSubTab] = useState<PortfolioSubTab>('crash_matrix');
  const [labSubTab, setLabSubTab] = useState<LabSubTab>('theories');
  const [paperSubTab, setPaperSubTab] = useState<'desk' | 'readiness' | 'journal'>('desk');
  const [marketSubTab, setMarketSubTab] = useState<MarketSubTab>('chart_flow');
  const [selectedChartSymbol, setSelectedChartSymbol] = useState<string>('BTC');
  const [systemModalOpen, setSystemModalOpen] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  const [currency, setCurrency] = useState<DisplayCurrency>(() => {
    try {
      const saved = localStorage.getItem('alina_currency_v1');
      if (saved === 'USD' || saved === 'THB') return saved;
    } catch {
      // ignore storage errors
    }
    return 'THB';
  });

  const [bootstrap, setBootstrap] = useState<HomeBootstrapData | null>(null);
  const [liveQuotes, setLiveQuotes] = useState<LiveQuotesResponse | null>(null);
  const [systemIntegrity, setSystemIntegrity] = useState<SystemIntegrityReport | null>(null);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [botsSummary, setBotsSummary] = useState<LiveBotsSummaryData | null>(null);
  const [investHub, setInvestHub] = useState<InvestmentHubData | null>(null);
  const [institutional, setInstitutional] = useState<InstitutionalQuantData | null>(null);
  const [attribution, setAttribution] = useState<MarketAttributionData | null>(null);
  const [catalysts, setCatalysts] = useState<CatalystsData | null>(null);
  const [derivativesMacro, setDerivativesMacro] = useState<DerivativesMacroData | null>(null);
  const [screener, setScreener] = useState<ScreenerStructureData | null>(null);
  const [coreEngines, setCoreEngines] = useState<CoreEnginesData | null>(null);
  const [memory, setMemory] = useState<ExperimentMemoryState | null>(null);
  const [paper, setPaper] = useState<PaperStatusResponse | null>(null);
  const [omega, setOmega] = useState<OmegaMlState | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningExperiment, setRunningExperiment] = useState(false);
  const [inspectedBotId, setInspectedBotId] = useState<string>('');
  const [inspectedBotTf, setInspectedBotTf] = useState<'short_h1' | 'long_d1'>('short_h1');
  const [inspectedBotAsset, setInspectedBotAsset] = useState<string>('BTC');

  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'error' } | null>(
    null
  );
  const [cloudUid, setCloudUid] = useState<string | null>(null);
  const lastSyncedAuditIdRef = useRef<string>('');
  const loadedRoomsRef = useRef<Set<string>>(new Set());

  const notify = useCallback((msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    const syncApi = window.ALINA_CLOUD_SYNC;
    if (!syncApi) return;
    setCloudUid(syncApi.getUser()?.uid || null);
    return syncApi.onAuth((u) => {
      setCloudUid(u?.uid || null);
    });
  }, []);

  useEffect(() => {
    if (!cloudUid) return;
    const syncApi = window.ALINA_CLOUD_SYNC;
    if (!syncApi) return;
    const timer = setTimeout(() => {
      void syncApi
        .syncPreferences({
          theme,
          ...(paper?.limits
            ? {
                maxOrderUsd: paper.limits.maxOrderUsd,
                maxDailyLossPct: paper.limits.maxDailyLossPct,
                maxAssetWeightPct: paper.limits.maxAssetWeightPct,
                maxOrdersPerMin: paper.limits.maxOrdersPerMin,
                killSwitchActive: paper.limits.killSwitchActive,
              }
            : {}),
        })
        .catch(() => {
          // ignore background sync errors so offline/local state remains uninterrupted
        });
    }, 450);
    return () => clearTimeout(timer);
  }, [cloudUid, theme, paper?.limits]);

  useEffect(() => {
    if (!cloudUid || !paper?.auditTrail?.length) return;
    const latest = paper.auditTrail[0];
    if (!latest || latest.id === lastSyncedAuditIdRef.current) return;
    const allowedEventTypes = new Set([
      'ORDER_SUBMITTED',
      'ORDER_BLOCKED',
      'ORDER_FILLED',
      'RECONCILIATION',
      'KILL_SWITCH',
    ]);
    if (!allowedEventTypes.has(latest.eventType)) {
      lastSyncedAuditIdRef.current = latest.id;
      return;
    }
    const syncApi = window.ALINA_CLOUD_SYNC;
    if (!syncApi) return;
    lastSyncedAuditIdRef.current = latest.id;
    const venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper' =
      latest.venue === 'binance_testnet' || latest.venue === 'okx_demo' || latest.venue === 'alpaca_paper'
        ? latest.venue
        : 'local_paper';
    void syncApi
      .appendAudit({
        id: latest.id,
        eventType: latest.eventType as
          | 'ORDER_SUBMITTED'
          | 'ORDER_BLOCKED'
          | 'ORDER_FILLED'
          | 'RECONCILIATION'
          | 'KILL_SWITCH',
        venue,
        symbol: latest.symbol || 'PORTFOLIO',
        summary: latest.summary,
        priceSnapshot: Number(latest.priceSnapshot || 0),
        qty: Number(latest.qty || 0),
        riskPassed: Boolean(latest.riskPassed),
      })
      .catch(() => {
        // ignore transient Firestore sync errors
      });
  }, [cloudUid, paper?.auditTrail]);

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

  const toggleCurrency = useCallback(() => {
    setCurrency((prev) => {
      const next: DisplayCurrency = prev === 'THB' ? 'USD' : 'THB';
      try {
        localStorage.setItem('alina_currency_v1', next);
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const refreshLiveQuotesNow = useCallback(
    async (force = false) => {
      setRefreshingQuotes(true);
      try {
        const [lq, integ] = await Promise.all([
          fetchLiveQuotes(force),
          force ? fetchSystemIntegrity() : Promise.resolve(null),
        ]);
        if (lq && lq.ok) {
          setLiveQuotes(lq);
          if (force) {
            notify('อัปเดตราคาสดจากตลาดล่าสุดเรียบร้อยแล้ว', 'success');
          }
        } else if (force) {
          notify('ไม่สามารถดึงราคาสดใหม่ได้ชั่วคราว (คงราคาล่าสุดไว้)', 'error');
        }
        if (integ && integ.ok) setSystemIntegrity(integ);
      } finally {
        setRefreshingQuotes(false);
      }
    },
    [notify]
  );

  const refreshDynamicState = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const [lq, pap, omg, mem] = await Promise.all([
      fetchLiveQuotes(false),
      activeTab === 'paper' || activeTab === 'today' ? fetchPaperStatus() : Promise.resolve(null),
      activeTab === 'today' ? fetchOmegaState() : Promise.resolve(null),
      activeTab === 'lab' ? fetchLabMemory() : Promise.resolve(null),
    ]);
    if (lq && lq.ok) setLiveQuotes(lq);
    if (pap) setPaper(pap);
    if (omg) setOmega(omg);
    if (mem) setMemory(mem);
  }, [activeTab]);

  // Initial lightweight Home boot (avoids firing all 11 heavy endpoints simultaneously)
  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchHomeBootstrap(),
      fetchLiveQuotes(false),
      fetchInvestmentHub(),
      fetchMarketAttribution(),
      fetchCatalysts(),
      fetchOmegaState(),
      fetchPaperStatus(),
      fetchSystemIntegrity(),
      fetchCoreEngines(),
    ]).then(([boot, lq, hub, attr, cat, omg, pap, integ, ce]) => {
      if (!mounted) return;
      if (boot) setBootstrap(boot);
      if (lq && lq.ok) setLiveQuotes(lq);
      if (hub) setInvestHub(hub);
      if (attr) setAttribution(attr);
      if (cat) setCatalysts(cat);
      if (omg) setOmega(omg);
      if (pap) setPaper(pap);
      if (integ && integ.ok) setSystemIntegrity(integ);
      if (ce) setCoreEngines(ce);
      loadedRoomsRef.current.add('today');
      loadedRoomsRef.current.add('portfolio');
      loadedRoomsRef.current.add('paper');
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Lazy-load room-specific heavy endpoints independently so fast datasets render immediately
  useEffect(() => {
    let active = true;
    if (activeTab === 'lab' && !loadedRoomsRef.current.has('lab')) {
      loadedRoomsRef.current.add('lab');
      void fetchLiveBotsSummary().then((bots) => {
        if (active && bots) setBotsSummary(bots);
      });
      void fetchLabMemory().then((mem) => {
        if (active && mem) setMemory(mem);
      });
    } else if (activeTab === 'market' && !loadedRoomsRef.current.has('market')) {
      loadedRoomsRef.current.add('market');
      void fetchScreenerStructure().then((scr) => {
        if (active && scr) setScreener(scr);
      });
      void fetchInstitutionalQuant().then((inst) => {
        if (active && inst) setInstitutional(inst);
      });
      void fetchDerivativesMacro().then((deriv) => {
        if (active && deriv) setDerivativesMacro(deriv);
      });
    } else if (activeTab === 'paper') {
      void fetchPaperStatus().then((pap) => {
        if (active && pap) setPaper(pap);
      });
      void fetchCoreEngines().then((ce) => {
        if (active && ce) setCoreEngines(ce);
      });
    }
    return () => {
      active = false;
    };
  }, [activeTab]);

  useEffect(() => {
    if (!systemModalOpen) return;
    let active = true;
    void Promise.all([
      !institutional ? fetchInstitutionalQuant() : Promise.resolve(null),
      !memory ? fetchLabMemory() : Promise.resolve(null),
      fetchSystemIntegrity(),
    ]).then(([inst, mem, integ]) => {
      if (!active) return;
      if (inst) setInstitutional(inst);
      if (mem) setMemory(mem);
      if (integ && integ.ok) setSystemIntegrity(integ);
    });
    return () => {
      active = false;
    };
  }, [systemModalOpen, institutional, memory]);

  // 30s background polling paused automatically while tab is hidden
  useEffect(() => {
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshDynamicState();
    }, 30_000);

    const onVisChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshDynamicState();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [refreshDynamicState]);

  const effectiveBootstrap = useMemo<HomeBootstrapData | null>(() => {
    if (!bootstrap) return null;
    if (!liveQuotes?.quotes) return bootstrap;
    return {
      ...bootstrap,
      bars_updated_utc: liveQuotes.updatedUtc || bootstrap.bars_updated_utc,
      quotes: {
        ...(bootstrap.quotes || {}),
        ...liveQuotes.quotes,
      },
    };
  }, [bootstrap, liveQuotes]);

  const usdThb = useMemo(() => {
    const rate =
      liveQuotes?.quotes?.USDTHB?.price ||
      effectiveBootstrap?.quotes?.USDTHB?.price ||
      investHub?.forex_board?.usdthb_live ||
      33.86;
    return Number(rate) > 10 ? Number(rate) : 33.86;
  }, [liveQuotes, effectiveBootstrap, investHub]);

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

  const currentRoomLabel = useMemo(
    () => NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'หน้าแรก',
    [activeTab]
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Clean 3-Zone Top Bar: Brand | 5 Dedicated Mode Rooms | Currency + Settings + Theme */}
      <header className="sticky top-0 z-40 h-14 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
          {/* Zone 1: Brand Wordmark (non-duplicate navigation label) */}
          <div className="flex min-h-[36px] shrink-0 items-center gap-2 select-none">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-white dark:bg-sky-500 dark:text-slate-950">
              A
            </span>
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
              ALINA
            </span>
          </div>

          {/* Zone 2: Strictly 5 Single-Line Room Tabs (Desktop) */}
          <nav aria-label="เมนูหลัก" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Currency Toggle + Settings/Watchdog Modal + Theme Toggle */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={toggleCurrency}
              aria-label={`สลับสกุลเงินแสดงผล (ปัจจุบัน ${currency})`}
              title={`สลับสกุลเงินแสดงผล ฿ THB / $ USD (อัตรา 1 USD = ฿${usdThb.toFixed(2)})`}
              className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 px-2.5 font-mono text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="sm:hidden">{currency === 'THB' ? '฿' : '$'}</span>
              <span className="hidden sm:inline">{currency === 'THB' ? '฿ THB' : '$ USD'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSystemModalOpen(true)}
              aria-label="ตั้งค่าและสำรองข้อมูล"
              title="ตั้งค่า & สำรองข้อมูล"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">ตั้งค่า</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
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

      {/* Main Content Container (pb-24 clears fixed mobile bottom nav cleanly) */}
      <main className="mx-auto max-w-6xl px-3 pb-24 pt-5 sm:px-4 md:pb-12">
        {loading ? (
          <div className="space-y-4 py-8">
            <div className="h-32 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="h-48 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
              <div className="h-48 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            </div>
          </div>
        ) : (
          <RoomErrorBoundary key={activeTab} roomName={currentRoomLabel}>
            {activeTab === 'today' && (
              <TodayView
                omega={omega}
                bootstrap={effectiveBootstrap}
                investHub={investHub}
                institutional={institutional}
                attribution={attribution}
                catalysts={catalysts}
                coreEngines={coreEngines}
                paper={paper}
                integrity={systemIntegrity}
                currency={currency}
                usdThb={usdThb}
                liveQuotesUpdatedUtc={liveQuotes?.updatedUtc}
                refreshingQuotes={refreshingQuotes}
                onRefreshLiveQuotes={() => void refreshLiveQuotesNow(true)}
                onOpenReadiness={() => {
                  setPaperSubTab('readiness');
                  setActiveTab('paper');
                }}
              />
            )}

            {activeTab === 'portfolio' && (
              <PortfolioCrashView
                hub={investHub}
                bootstrap={effectiveBootstrap}
                currency={currency}
                usdThb={usdThb}
                initialSubTab={portfolioSubTab}
                onSubTabChange={setPortfolioSubTab}
              />
            )}

            {activeTab === 'lab' && (
              <AutoLabView
                memory={memory}
                botsSummary={botsSummary}
                botRows={botRows}
                bootstrap={effectiveBootstrap}
                currency={currency}
                usdThb={usdThb}
                initialSubTab={labSubTab}
                initialBotId={inspectedBotId}
                initialBotTf={inspectedBotTf}
                initialBotAsset={inspectedBotAsset}
                onSubTabChange={setLabSubTab}
                onSelectBot={(id, tf, asset) => {
                  setInspectedBotId(id);
                  if (tf) setInspectedBotTf(tf);
                  if (asset) setInspectedBotAsset(asset);
                }}
                runningExperiment={runningExperiment}
                onRunExperiment={handleRunExperiment}
                onRefreshAll={refreshDynamicState}
                onNotify={notify}
              />
            )}

            {activeTab === 'paper' && (
              <PaperDeskView
                paper={paper}
                bootstrap={effectiveBootstrap}
                coreEngines={coreEngines}
                omega={omega}
                currency={currency}
                usdThb={usdThb}
                initialInnerTab={paperSubTab}
                onRefreshAll={refreshDynamicState}
                onNotify={notify}
              />
            )}

            {activeTab === 'market' && (
              <MarketResearchView
                hub={investHub}
                bootstrap={effectiveBootstrap}
                institutional={institutional}
                derivativesMacro={derivativesMacro}
                screener={screener}
                currency={currency}
                usdThb={usdThb}
                initialSymbol={selectedChartSymbol}
                initialSubTab={marketSubTab}
                onSubTabChange={setMarketSubTab}
                onSelectSymbol={setSelectedChartSymbol}
              />
            )}
          </RoomErrorBoundary>
        )}
      </main>

      {/* Compact Mobile 5-Tab Bottom Navigation */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95 md:hidden"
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

      <SettingsSystemModal
        open={systemModalOpen}
        onClose={() => setSystemModalOpen(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        currency={currency}
        usdThb={usdThb}
        onToggleCurrency={toggleCurrency}
        institutional={institutional}
        memory={memory}
        integrity={systemIntegrity}
        onNotify={notify}
      />
    </div>
  );
}
