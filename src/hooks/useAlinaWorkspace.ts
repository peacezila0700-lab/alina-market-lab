import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExperimentMemoryState } from '../lib/experimentEngine';
import type { OmegaMlState } from '../lib/omegaEngine';
import {
  acknowledgeAutoAlerts,
  fetchAutoGuardState,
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
  refreshLiveNewsNow,
  runLabExperiment,
  scanAutoGuardNow,
  updateAutoGuardRules,
  type AutoGuardState,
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
  type RumorReplayLedger,
  type ScreenerStructureData,
  type SystemIntegrityReport,
} from '../lib/apiClient';
import {
  buildHashRoute,
  getWorkspacePage,
  parseHashRoute,
  resolvePageId,
  type WorkspacePageId,
} from '../config/pageRegistry';

export interface CopilotPrefillRequest {
  id: number;
  prompt: string;
  pageLabel: string;
  extraContext?: string;
}

export function useAlinaWorkspace() {
  const initialRoute = useMemo(() => {
    if (typeof window === 'undefined') return { pageId: 'overview' as WorkspacePageId };
    return parseHashRoute(window.location.hash);
  }, []);

  const [activePage, setActivePage] = useState<WorkspacePageId>(initialRoute.pageId);
  const [routeDetailParam, setRouteDetailParam] = useState<string>(initialRoute.detailParam || '');
  const [copilotPrefill, setCopilotPrefill] = useState<CopilotPrefillRequest | null>(null);
  const [systemModalOpen, setSystemModalOpen] = useState(false);

  const [selectedChartSymbol, setSelectedChartSymbol] = useState<string>('BTC');
  const [inspectedBotId, setInspectedBotId] = useState<string>('');
  const [inspectedBotTf, setInspectedBotTf] = useState<'short_h1' | 'long_d1'>('short_h1');
  const [inspectedBotAsset, setInspectedBotAsset] = useState<string>('BTC');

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
  const [refreshingNews, setRefreshingNews] = useState(false);
  const [botsSummary, setBotsSummary] = useState<LiveBotsSummaryData | null>(null);
  const [investHub, setInvestHub] = useState<InvestmentHubData | null>(null);
  const [institutional, setInstitutional] = useState<InstitutionalQuantData | null>(null);
  const [attribution, setAttribution] = useState<MarketAttributionData | null>(null);
  const [catalysts, setCatalysts] = useState<CatalystsData | null>(null);
  const [coreEngines, setCoreEngines] = useState<CoreEnginesData | null>(null);
  const [derivativesMacro, setDerivativesMacro] = useState<DerivativesMacroData | null>(null);
  const [screener, setScreener] = useState<ScreenerStructureData | null>(null);
  const [memory, setMemory] = useState<ExperimentMemoryState | null>(null);
  const [paper, setPaper] = useState<PaperStatusResponse | null>(null);
  const [omega, setOmega] = useState<OmegaMlState | null>(null);
  const [autoGuard, setAutoGuard] = useState<AutoGuardState | null>(null);
  const [rumorReplay, setRumorReplay] = useState<RumorReplayLedger | null>(null);
  const [scanningGuard, setScanningGuard] = useState(false);
  const [loading, setLoading] = useState(true);
  const [runningExperiment, setRunningExperiment] = useState(false);

  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'error' } | null>(
    null
  );
  const [cloudUid, setCloudUid] = useState<string | null>(null);
  const lastSyncedAuditIdRef = useRef<string>('');
  const loadedScopesRef = useRef<Set<string>>(new Set());

  const notify = useCallback((msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ msg, tone });
  }, []);

  const navigateTo = useCallback((page: WorkspacePageId | string, detailParam?: string) => {
    const resolved = resolvePageId(page);
    setActivePage(resolved);
    setRouteDetailParam(detailParam || '');
    if (typeof window !== 'undefined') {
      const targetHash = buildHashRoute(resolved, detailParam);
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const askCopilotWithContext = useCallback(
    (prompt: string, pageLabel?: string, extraContext?: string) => {
      const currentDef = getWorkspacePage(activePage);
      setCopilotPrefill({
        id: Date.now(),
        prompt,
        pageLabel: pageLabel || currentDef.label,
        extraContext,
      });
      navigateTo('copilot');
    },
    [activePage, navigateTo]
  );

  // Sync browser Back/Forward hash navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      setActivePage(parsed.pageId);
      setRouteDetailParam(parsed.detailParam || '');
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Cloud sync listeners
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
        .catch(() => {});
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
      latest.venue === 'binance_testnet' ||
      latest.venue === 'okx_demo' ||
      latest.venue === 'alpaca_paper'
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
      .catch(() => {});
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
        // ignore storage errors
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
        // ignore storage errors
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
          if (force) notify('อัปเดตราคาสดจากตลาดล่าสุดเรียบร้อยแล้ว', 'success');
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

  const handleAutoGuardSync = useCallback(
    (guard?: AutoGuardState, replay?: RumorReplayLedger) => {
      if (guard) setAutoGuard(guard);
      if (replay) setRumorReplay(replay);
    },
    []
  );

  const handleScanAutoGuard = useCallback(async () => {
    if (scanningGuard) return;
    setScanningGuard(true);
    try {
      const res = await scanAutoGuardNow();
      if (res.ok) {
        if (res.guard) setAutoGuard(res.guard);
        if (res.replay) setRumorReplay(res.replay);
        const count = res.newlyTriggered?.length ?? 0;
        notify(
          count > 0
            ? `สแกนอัตโนมัติพบการแจ้งเตือนใหม่ ${count} รายการ`
            : 'สแกนราคา VIX และข่าวลือล่าสุดเรียบร้อย (ยังไม่มีสัญญาณวิกฤตใหม่)',
          count > 0 ? 'info' : 'success'
        );
      } else {
        notify(res.error || 'ไม่สามารถสแกนระบบเตือนอัตโนมัติได้ชั่วคราว', 'error');
      }
    } catch {
      notify('การเชื่อมต่อระบบเฝ้าระวังอัตโนมัติขัดข้องชั่วคราว', 'error');
    } finally {
      setScanningGuard(false);
    }
  }, [scanningGuard, notify]);

  const handleAckAutoAlerts = useCallback(async () => {
    try {
      const res = await acknowledgeAutoAlerts();
      if (res.ok && res.guard) {
        setAutoGuard(res.guard);
        notify('ทำเครื่องหมายรับทราบการแจ้งเตือนทั้งหมดแล้ว', 'success');
      }
    } catch {
      notify('ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้ชั่วคราว', 'error');
    }
  }, [notify]);

  const handleUpdateAutoGuardRules = useCallback(
    async (payload: Record<string, unknown>) => {
      try {
        const res = await updateAutoGuardRules(payload);
        if (res.ok) {
          if (res.guard) setAutoGuard(res.guard);
          if (res.replay) setRumorReplay(res.replay);
          if (payload.action === 'add') {
            notify('เพิ่มกฎเฝ้าระวังอัตโนมัติและสแกนทันทีเรียบร้อย', 'success');
          } else if (payload.action === 'delete') {
            notify('ลบกฎแจ้งเตือนที่กำหนดเองเรียบร้อย', 'info');
          }
          return true;
        }
        notify(res.error || 'ไม่สามารถบันทึกกฎแจ้งเตือนได้', 'error');
        return false;
      } catch {
        notify('การเชื่อมต่อเซิร์ฟเวอร์ขัดข้องชั่วคราว', 'error');
        return false;
      }
    },
    [notify]
  );

  const handleRefreshNewsNow = useCallback(async () => {
    if (refreshingNews) return;
    setRefreshingNews(true);
    try {
      const res = await refreshLiveNewsNow();
      if (res.ok && res.state) {
        setOmega(res.state);
        const ag = await fetchAutoGuardState();
        if (ag?.ok) {
          if (ag.guard) setAutoGuard(ag.guard);
          if (ag.replay) setRumorReplay(ag.replay);
        }
        notify(
          `อัปเดตข่าวสด ${res.state.newsReport.totalTracked} เรื่อง (จาก ${res.state.newsReport.liveFeedsCount} แหล่งสด)`,
          'success'
        );
      } else {
        notify(res.error || 'ไม่สามารถดึงข่าวสดใหม่ได้ชั่วคราว', 'error');
      }
    } catch {
      notify('การเชื่อมต่อฟีดข่าวขัดข้องชั่วคราว', 'error');
    } finally {
      setRefreshingNews(false);
    }
  }, [refreshingNews, notify]);

  const activeDataScope = useMemo(
    () => getWorkspacePage(activePage).dataScope,
    [activePage]
  );

  const refreshDynamicState = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const isPulsePage =
      activePage === 'overview' ||
      activePage === 'copilot' ||
      activePage === 'pulse' ||
      activePage.startsWith('pulse_');
    const needsPaper =
      activePage === 'overview' ||
      activePage === 'copilot' ||
      activePage === 'portfolio' ||
      activePage === 'portfolio_xray' ||
      activePage === 'lab' ||
      activePage === 'lab_paper' ||
      activePage === 'lab_journal';
    const [lq, pap, omg, mem, ag] = await Promise.all([
      fetchLiveQuotes(false),
      needsPaper ? fetchPaperStatus() : Promise.resolve(null),
      isPulsePage ? fetchOmegaState() : Promise.resolve(null),
      activeDataScope === 'lab' ? fetchLabMemory() : Promise.resolve(null),
      isPulsePage ? fetchAutoGuardState() : Promise.resolve(null),
    ]);
    if (lq && lq.ok) setLiveQuotes(lq);
    if (pap) setPaper(pap);
    if (omg) setOmega(omg);
    if (mem) setMemory(mem);
    if (ag?.ok) {
      if (ag.guard) setAutoGuard(ag.guard);
      if (ag.replay) setRumorReplay(ag.replay);
    }
  }, [activePage, activeDataScope]);

  // Initial core boot
  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchHomeBootstrap(),
      fetchLiveQuotes(false),
      fetchInvestmentHub(),
      fetchMarketAttribution(),
      fetchCatalysts(),
      fetchCoreEngines(),
      fetchOmegaState(),
      fetchPaperStatus(),
      fetchSystemIntegrity(),
      fetchAutoGuardState(),
    ]).then(([boot, lq, hub, attr, cat, coreEng, omg, pap, integ, ag]) => {
      if (!mounted) return;
      if (boot) setBootstrap(boot);
      if (lq && lq.ok) setLiveQuotes(lq);
      if (hub) setInvestHub(hub);
      if (attr) setAttribution(attr);
      if (cat) setCatalysts(cat);
      if (coreEng) setCoreEngines(coreEng);
      if (omg) setOmega(omg);
      if (pap) setPaper(pap);
      if (integ && integ.ok) setSystemIntegrity(integ);
      if (ag?.ok) {
        if (ag.guard) setAutoGuard(ag.guard);
        if (ag.replay) setRumorReplay(ag.replay);
      }
      loadedScopesRef.current.add('core');
      loadedScopesRef.current.add('paper');
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Lazy-load heavy scopes only when user enters those pages
  useEffect(() => {
    let active = true;
    if (activeDataScope === 'lab' && !loadedScopesRef.current.has('lab')) {
      loadedScopesRef.current.add('lab');
      void fetchLiveBotsSummary().then((bots) => {
        if (active && bots) setBotsSummary(bots);
      });
      void fetchLabMemory().then((mem) => {
        if (active && mem) setMemory(mem);
      });
    } else if (activeDataScope === 'market' && !loadedScopesRef.current.has('market')) {
      loadedScopesRef.current.add('market');
      void fetchScreenerStructure().then((scr) => {
        if (active && scr) setScreener(scr);
      });
      void fetchInstitutionalQuant().then((inst) => {
        if (active && inst) setInstitutional(inst);
      });
      void fetchDerivativesMacro().then((deriv) => {
        if (active && deriv) setDerivativesMacro(deriv);
      });
    } else if (activeDataScope === 'paper') {
      void fetchPaperStatus().then((pap) => {
        if (active && pap) setPaper(pap);
      });
    }
    return () => {
      active = false;
    };
  }, [activeDataScope]);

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

  // 30s background polling paused while tab is hidden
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

  const unreadAlertsCount = useMemo(
    () => (autoGuard?.alerts || []).filter((a) => !a.acknowledged).length,
    [autoGuard?.alerts]
  );

  return {
    activePage,
    routeDetailParam,
    navigateTo,
    copilotPrefill,
    setCopilotPrefill,
    askCopilotWithContext,
    systemModalOpen,
    setSystemModalOpen,
    selectedChartSymbol,
    setSelectedChartSymbol,
    inspectedBotId,
    setInspectedBotId,
    inspectedBotTf,
    setInspectedBotTf,
    inspectedBotAsset,
    setInspectedBotAsset,
    theme,
    toggleTheme,
    currency,
    toggleCurrency,
    usdThb,
    effectiveBootstrap,
    liveQuotes,
    systemIntegrity,
    refreshingQuotes,
    refreshLiveQuotesNow,
    refreshingNews,
    handleRefreshNewsNow,
    botsSummary,
    botRows,
    investHub,
    institutional,
    attribution,
    catalysts,
    coreEngines,
    derivativesMacro,
    screener,
    memory,
    paper,
    omega,
    autoGuard,
    rumorReplay,
    unreadAlertsCount,
    scanningGuard,
    handleScanAutoGuard,
    handleAckAutoAlerts,
    handleUpdateAutoGuardRules,
    handleAutoGuardSync,
    loading,
    runningExperiment,
    handleRunExperiment,
    refreshDynamicState,
    toast,
    notify,
  };
}
