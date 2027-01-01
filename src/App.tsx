import React from 'react';
import { getWorkspacePage } from './config/pageRegistry';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { OverviewPage } from './components/pages/OverviewPage';
import { CopilotPage } from './components/pages/CopilotPage';
import {
  LabHubPage,
  MarketHubPage,
  PortfolioHubPage,
  PulseHubPage,
} from './components/pages/CategoryHubPages';
import { AutoWatchdogPage } from './components/pages/AutoWatchdogPage';
import { NewsFactCheckPage } from './components/pages/NewsFactCheckPage';
import { PortfolioXRayPage } from './components/pages/PortfolioXRayPage';
import { PortfolioCrashView } from './components/PortfolioCrashView';
import { AutoLabView } from './components/AutoLabView';
import { PaperDeskView } from './components/PaperDeskView';
import { MarketResearchView } from './components/MarketResearchView';
import { SettingsSystemModal } from './components/SettingsSystemModal';

class PageErrorBoundary extends React.Component<
  { pageTitle: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { pageTitle: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'เกิดข้อผิดพลาดในการแสดงผลหน้านี้',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-center dark:border-rose-900 dark:bg-rose-950/40">
          <h2 className="text-sm font-semibold text-rose-800 dark:text-rose-200">
            หน้า {this.props.pageTitle} ขัดข้องชั่วคราว
          </h2>
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="mt-4 inline-flex min-h-[38px] items-center rounded-lg bg-rose-600 px-4 text-xs font-medium text-white hover:bg-rose-700"
          >
            โหลดหน้านี้อีกครั้ง
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function AlinaWorkspaceRouter() {
  const ws = useWorkspace();
  const currentPageDef = getWorkspacePage(ws.activePage);

  const renderActiveRoute = () => {
    switch (ws.activePage) {
      // ==================== LEVEL 1: EXECUTIVE HUBS ====================
      case 'overview':
        return (
          <OverviewPage
            bootstrap={ws.effectiveBootstrap}
            coreEngines={ws.coreEngines}
            omega={ws.omega}
            paper={ws.paper}
            autoGuard={ws.autoGuard}
            rumorReplay={ws.rumorReplay}
            integrity={ws.systemIntegrity}
            currency={ws.currency}
            usdThb={ws.usdThb}
            liveQuotesUpdatedUtc={ws.liveQuotes?.updatedUtc}
            refreshingQuotes={ws.refreshingQuotes}
            onRefreshLiveQuotes={() => void ws.refreshLiveQuotesNow(true)}
            onNavigate={ws.navigateTo}
          />
        );

      case 'copilot':
        return <CopilotPage />;

      case 'pulse':
        return <PulseHubPage />;

      case 'portfolio':
        return <PortfolioHubPage />;

      case 'market':
        return <MarketHubPage />;

      case 'lab':
        return <LabHubPage />;

      // ==================== LEVEL 2: PULSE & WATCHDOG TOOLS ====================
      case 'pulse_alerts':
        return (
          <AutoWatchdogPage
            autoGuard={ws.autoGuard}
            integrity={ws.systemIntegrity}
            scanningGuard={ws.scanningGuard}
            onScanAutoGuard={() => void ws.handleScanAutoGuard()}
            onAckAutoAlerts={() => void ws.handleAckAutoAlerts()}
            onUpdateAutoGuardRules={ws.handleUpdateAutoGuardRules}
          />
        );

      case 'pulse_news':
        return (
          <NewsFactCheckPage
            key="pulse_news"
            lockedSection="live"
            bootstrap={ws.effectiveBootstrap}
            investHub={ws.investHub}
            institutional={ws.institutional}
            attribution={ws.attribution}
            catalysts={ws.catalysts}
            omega={ws.omega}
            rumorReplay={ws.rumorReplay}
            currency={ws.currency}
            usdThb={ws.usdThb}
            refreshingNews={ws.refreshingNews}
            onRefreshNews={() => void ws.handleRefreshNewsNow()}
            onAutoGuardSync={ws.handleAutoGuardSync}
          />
        );

      case 'pulse_rumors':
        return (
          <NewsFactCheckPage
            key="pulse_rumors"
            lockedSection="rumor_replay"
            bootstrap={ws.effectiveBootstrap}
            investHub={ws.investHub}
            institutional={ws.institutional}
            attribution={ws.attribution}
            catalysts={ws.catalysts}
            omega={ws.omega}
            rumorReplay={ws.rumorReplay}
            currency={ws.currency}
            usdThb={ws.usdThb}
            refreshingNews={ws.refreshingNews}
            onRefreshNews={() => void ws.handleRefreshNewsNow()}
            onAutoGuardSync={ws.handleAutoGuardSync}
          />
        );

      case 'pulse_calendar':
        return (
          <NewsFactCheckPage
            key="pulse_calendar"
            lockedSection="conflicts_calendar"
            bootstrap={ws.effectiveBootstrap}
            investHub={ws.investHub}
            institutional={ws.institutional}
            attribution={ws.attribution}
            catalysts={ws.catalysts}
            omega={ws.omega}
            rumorReplay={ws.rumorReplay}
            currency={ws.currency}
            usdThb={ws.usdThb}
            refreshingNews={ws.refreshingNews}
            onRefreshNews={() => void ws.handleRefreshNewsNow()}
            onAutoGuardSync={ws.handleAutoGuardSync}
          />
        );

      case 'pulse_radar':
        return (
          <NewsFactCheckPage
            key="pulse_radar"
            lockedSection="dip_radar"
            bootstrap={ws.effectiveBootstrap}
            investHub={ws.investHub}
            institutional={ws.institutional}
            attribution={ws.attribution}
            catalysts={ws.catalysts}
            omega={ws.omega}
            rumorReplay={ws.rumorReplay}
            currency={ws.currency}
            usdThb={ws.usdThb}
            refreshingNews={ws.refreshingNews}
            onRefreshNews={() => void ws.handleRefreshNewsNow()}
            onAutoGuardSync={ws.handleAutoGuardSync}
          />
        );

      // ==================== LEVEL 2: PORTFOLIO & WEALTH TOOLS ====================
      case 'portfolio_xray':
        return (
          <PortfolioXRayPage
            bootstrap={ws.effectiveBootstrap}
            paper={ws.paper}
            currency={ws.currency}
            usdThb={ws.usdThb}
          />
        );

      case 'portfolio_crash':
        return (
          <PortfolioCrashView
            key="portfolio_crash"
            lockedTab="crash_matrix"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            paper={ws.paper}
            currency={ws.currency}
            usdThb={ws.usdThb}
          />
        );

      case 'portfolio_models':
        return (
          <PortfolioCrashView
            key="portfolio_models"
            lockedTab="portfolios_rebalance"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            paper={ws.paper}
            currency={ws.currency}
            usdThb={ws.usdThb}
          />
        );

      case 'portfolio_money':
        return (
          <PortfolioCrashView
            key="portfolio_money"
            lockedTab="money_mgmt"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            paper={ws.paper}
            currency={ws.currency}
            usdThb={ws.usdThb}
          />
        );

      case 'portfolio_tax':
        return (
          <PortfolioCrashView
            key="portfolio_tax"
            lockedTab="tax_fire"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            paper={ws.paper}
            currency={ws.currency}
            usdThb={ws.usdThb}
          />
        );

      // ==================== LEVEL 2: MARKET & RESEARCH TOOLS ====================
      case 'market_charts':
        return (
          <MarketResearchView
            key="market_charts"
            lockedTab="chart_flow"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            institutional={ws.institutional}
            derivativesMacro={ws.derivativesMacro}
            screener={ws.screener}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialSymbol={ws.routeDetailParam || ws.selectedChartSymbol}
            onSelectSymbol={ws.setSelectedChartSymbol}
          />
        );

      case 'market_stocks':
        return (
          <MarketResearchView
            key="market_stocks"
            lockedTab="stocks_forensics"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            institutional={ws.institutional}
            derivativesMacro={ws.derivativesMacro}
            screener={ws.screener}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialSymbol={ws.routeDetailParam || ws.selectedChartSymbol}
            onSelectSymbol={ws.setSelectedChartSymbol}
          />
        );

      case 'market_derivatives':
        return (
          <MarketResearchView
            key="market_derivatives"
            lockedTab="derivatives_vault"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            institutional={ws.institutional}
            derivativesMacro={ws.derivativesMacro}
            screener={ws.screener}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialSymbol={ws.selectedChartSymbol}
            onSelectSymbol={ws.setSelectedChartSymbol}
          />
        );

      case 'market_scam':
        return (
          <MarketResearchView
            key="market_scam"
            lockedTab="safety_news"
            hub={ws.investHub}
            bootstrap={ws.effectiveBootstrap}
            institutional={ws.institutional}
            derivativesMacro={ws.derivativesMacro}
            screener={ws.screener}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialSymbol={ws.selectedChartSymbol}
            onSelectSymbol={ws.setSelectedChartSymbol}
          />
        );

      // ==================== LEVEL 2: EXPERIMENT LAB & PAPER TOOLS ====================
      case 'lab_paper':
        return (
          <PaperDeskView
            key="lab_paper"
            lockedTab="desk"
            paper={ws.paper}
            bootstrap={ws.effectiveBootstrap}
            coreEngines={ws.coreEngines}
            omega={ws.omega}
            currency={ws.currency}
            usdThb={ws.usdThb}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      case 'lab_readiness':
        return (
          <PaperDeskView
            key="lab_readiness"
            lockedTab="readiness"
            paper={ws.paper}
            bootstrap={ws.effectiveBootstrap}
            coreEngines={ws.coreEngines}
            omega={ws.omega}
            currency={ws.currency}
            usdThb={ws.usdThb}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      case 'lab_journal':
        return (
          <PaperDeskView
            key="lab_journal"
            lockedTab="journal"
            paper={ws.paper}
            bootstrap={ws.effectiveBootstrap}
            coreEngines={ws.coreEngines}
            omega={ws.omega}
            currency={ws.currency}
            usdThb={ws.usdThb}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      case 'lab_indicators':
        return (
          <AutoLabView
            key="lab_indicators"
            lockedTab="scoreboard"
            memory={ws.memory}
            botsSummary={ws.botsSummary}
            botRows={ws.botRows}
            bootstrap={ws.effectiveBootstrap}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialBotId={ws.routeDetailParam || ws.inspectedBotId}
            initialBotTf={ws.inspectedBotTf}
            initialBotAsset={ws.inspectedBotAsset}
            onSelectBot={(id, tf, asset) => {
              ws.setInspectedBotId(id);
              if (tf) ws.setInspectedBotTf(tf);
              if (asset) ws.setInspectedBotAsset(asset);
            }}
            runningExperiment={ws.runningExperiment}
            onRunExperiment={ws.handleRunExperiment}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      case 'lab_theories':
        return (
          <AutoLabView
            key="lab_theories"
            lockedTab="theories"
            memory={ws.memory}
            botsSummary={ws.botsSummary}
            botRows={ws.botRows}
            bootstrap={ws.effectiveBootstrap}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialBotId={ws.inspectedBotId}
            initialBotTf={ws.inspectedBotTf}
            initialBotAsset={ws.inspectedBotAsset}
            onSelectBot={(id, tf, asset) => {
              ws.setInspectedBotId(id);
              if (tf) ws.setInspectedBotTf(tf);
              if (asset) ws.setInspectedBotAsset(asset);
            }}
            runningExperiment={ws.runningExperiment}
            onRunExperiment={ws.handleRunExperiment}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      case 'lab_squads':
        return (
          <AutoLabView
            key="lab_squads"
            lockedTab="squads_evolution"
            memory={ws.memory}
            botsSummary={ws.botsSummary}
            botRows={ws.botRows}
            bootstrap={ws.effectiveBootstrap}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialBotId={ws.inspectedBotId}
            initialBotTf={ws.inspectedBotTf}
            initialBotAsset={ws.inspectedBotAsset}
            onSelectBot={(id, tf, asset) => {
              ws.setInspectedBotId(id);
              if (tf) ws.setInspectedBotTf(tf);
              if (asset) ws.setInspectedBotAsset(asset);
            }}
            runningExperiment={ws.runningExperiment}
            onRunExperiment={ws.handleRunExperiment}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      case 'lab_stress':
        return (
          <AutoLabView
            key="lab_stress"
            lockedTab="pro_stress"
            memory={ws.memory}
            botsSummary={ws.botsSummary}
            botRows={ws.botRows}
            bootstrap={ws.effectiveBootstrap}
            currency={ws.currency}
            usdThb={ws.usdThb}
            initialBotId={ws.inspectedBotId}
            initialBotTf={ws.inspectedBotTf}
            initialBotAsset={ws.inspectedBotAsset}
            onSelectBot={(id, tf, asset) => {
              ws.setInspectedBotId(id);
              if (tf) ws.setInspectedBotTf(tf);
              if (asset) ws.setInspectedBotAsset(asset);
            }}
            runningExperiment={ws.runningExperiment}
            onRunExperiment={ws.handleRunExperiment}
            onRefreshAll={ws.refreshDynamicState}
            onNotify={ws.notify}
          />
        );

      default:
        return (
          <OverviewPage
            bootstrap={ws.effectiveBootstrap}
            coreEngines={ws.coreEngines}
            omega={ws.omega}
            paper={ws.paper}
            autoGuard={ws.autoGuard}
            rumorReplay={ws.rumorReplay}
            integrity={ws.systemIntegrity}
            currency={ws.currency}
            usdThb={ws.usdThb}
            liveQuotesUpdatedUtc={ws.liveQuotes?.updatedUtc}
            refreshingQuotes={ws.refreshingQuotes}
            onRefreshLiveQuotes={() => void ws.refreshLiveQuotesNow(true)}
            onNavigate={ws.navigateTo}
          />
        );
    }
  };

  return (
    <>
      <WorkspaceShell
        activePage={ws.activePage}
        onSelectPage={ws.navigateTo}
        onAskCopilot={ws.askCopilotWithContext}
        unreadAlertsCount={ws.unreadAlertsCount}
        currency={ws.currency}
        usdThb={ws.usdThb}
        onToggleCurrency={ws.toggleCurrency}
        theme={ws.theme}
        onToggleTheme={ws.toggleTheme}
        onOpenSettings={() => ws.setSystemModalOpen(true)}
        toast={ws.toast}
      >
        {ws.loading ? (
          <div className="space-y-5 py-4">
            <div className="h-44 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="h-36 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
              <div className="h-36 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
              <div className="h-36 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            </div>
          </div>
        ) : (
          <PageErrorBoundary key={ws.activePage} pageTitle={currentPageDef.label}>
            {renderActiveRoute()}
          </PageErrorBoundary>
        )}
      </WorkspaceShell>

      <SettingsSystemModal
        open={ws.systemModalOpen}
        onClose={() => ws.setSystemModalOpen(false)}
        theme={ws.theme}
        onToggleTheme={ws.toggleTheme}
        currency={ws.currency}
        usdThb={ws.usdThb}
        onToggleCurrency={ws.toggleCurrency}
        institutional={ws.institutional}
        memory={ws.memory}
        integrity={ws.systemIntegrity}
        onNotify={ws.notify}
      />
    </>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <AlinaWorkspaceRouter />
    </WorkspaceProvider>
  );
}
