import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Bot,
  Briefcase,
  CandlestickChart,
  ChevronRight,
  Compass,
  FlaskConical,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Moon,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { DisplayCurrency } from '../../lib/apiClient';
import {
  getActiveSidebarId,
  getSidebarPagesByZone,
  getSiblingPages,
  getWorkspacePage,
  getWorkspaceZone,
  MOBILE_QUICK_PAGES,
  searchWorkspacePages,
  WORKSPACE_ZONES,
  type WorkspacePageDef,
  type WorkspacePageId,
} from '../../config/pageRegistry';

const PAGE_ICONS: Partial<Record<WorkspacePageId, React.ComponentType<{ className?: string }>>> = {
  overview: LayoutDashboard,
  copilot: MessageSquareText,
  pulse: Bell,
  portfolio: Briefcase,
  market: CandlestickChart,
  lab: FlaskConical,
  lab_paper: Bot,
};

function getPageIcon(id: WorkspacePageId): React.ComponentType<{ className?: string }> {
  return PAGE_ICONS[id] || Compass;
}

interface WorkspaceShellProps {
  activePage: WorkspacePageId;
  onSelectPage: (page: WorkspacePageId) => void;
  onAskCopilot?: (prompt: string, pageLabel?: string) => void;
  unreadAlertsCount: number;
  currency: DisplayCurrency;
  usdThb: number;
  onToggleCurrency: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  toast: { msg: string; tone: 'info' | 'success' | 'error' } | null;
  children: React.ReactNode;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activePage,
  onSelectPage,
  onAskCopilot,
  unreadAlertsCount,
  currency,
  usdThb,
  onToggleCurrency,
  theme,
  onToggleTheme,
  onOpenSettings,
  toast,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  const currentPage = getWorkspacePage(activePage);
  const parentHub = currentPage.parentHubId ? getWorkspacePage(currentPage.parentHubId) : null;
  const currentZone = getWorkspaceZone(currentPage.zoneId);
  const activeSidebarId = getActiveSidebarId(activePage);
  const siblingPages = useMemo(() => getSiblingPages(activePage), [activePage]);

  const filteredPages = useMemo(() => searchWorkspacePages(quickQuery), [quickQuery]);

  // Global keyboard shortcut: Cmd/Ctrl + K for Quick Jump, Esc to close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickJumpOpen((prev) => !prev);
        setQuickQuery('');
      } else if (e.key === 'Escape') {
        setQuickJumpOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (quickJumpOpen) {
      const t = setTimeout(() => quickInputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
  }, [quickJumpOpen]);

  const handleNavigate = (pageId: WorkspacePageId) => {
    onSelectPage(pageId);
    setMobileMenuOpen(false);
    setQuickJumpOpen(false);
    setQuickQuery('');
  };

  const renderSidebarNav = () => (
    <div className="flex h-full flex-col">
      {/* Single clean Brand Zone */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-md"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-indigo-600">
            <Activity className="h-4 w-4" />
          </span>
          <span className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            ALINA Market Lab
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
          aria-label="ปิดเมนู"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Jump Trigger */}
      <div className="px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={() => {
            setQuickJumpOpen(true);
            setQuickQuery('');
          }}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">ค้นหาทั้ง 26 หน้า...</span>
          </span>
          <kbd className="hidden shrink-0 font-mono text-[10px] text-slate-400 sm:inline">⌘K</kbd>
        </button>
      </div>

      {/* 2 Clear Zones: Daily Workspace vs Experiment Lab */}
      <nav aria-label="เมนูหลัก ALINA" className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
        {WORKSPACE_ZONES.map((zone, zoneIdx) => {
          const pages = getSidebarPagesByZone(zone.id);
          return (
            <div
              key={zone.id}
              className={zoneIdx > 0 ? 'border-t border-slate-200 pt-4 dark:border-slate-800' : ''}
            >
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-slate-400 dark:text-slate-500">
                {zone.label}
              </div>
              <div className="space-y-0.5">
                {pages.map((page) => {
                  const Icon = getPageIcon(page.id);
                  const isActive = activeSidebarId === page.id;
                  const showAlertCount = page.id === 'pulse' && unreadAlertsCount > 0;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => handleNavigate(page.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`group flex w-full items-center justify-between rounded-lg px-2.5 py-2.5 text-left text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300'
                          }`}
                        />
                        <span className="truncate">{page.label}</span>
                      </span>
                      {showAlertCount && (
                        <span className="ml-2 shrink-0 font-mono-num text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                          {unreadAlertsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom Workspace Utilities */}
      <div className="shrink-0 border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleCurrency}
            className="inline-flex min-h-[36px] flex-1 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            title={`อัตราแลกเปลี่ยน 1 USD ≈ ${usdThb.toFixed(2)} THB`}
          >
            <span className="font-mono-num">{currency === 'THB' ? '฿ THB' : '$ USD'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label={theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenSettings();
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="ตั้งค่าและสถานะระบบ"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Persistent Sidebar (256px) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        {renderSidebarNav()}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="เมนูนำทาง">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] border-r border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main Viewport shifted right of 256px sidebar on desktop */}
      <div className="flex min-h-screen min-w-0 flex-col lg:pl-64">
        {/* Top Bar: Contextual Breadcrumb + Back Button + Context-Aware AI Action */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
              aria-label="เปิดเมนูทั้งหมด"
            >
              <Menu className="h-4 w-4" />
            </button>

            {parentHub && (
              <button
                type="button"
                onClick={() => handleNavigate(parentHub.id)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                aria-label={`กลับไปหน้า ${parentHub.label}`}
                title={`กลับไปหน้า ${parentHub.label}`}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}

            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              {parentHub ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavigate(parentHub.id)}
                    className="hidden truncate text-slate-500 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 sm:inline whitespace-nowrap"
                  >
                    {parentHub.label}
                  </button>
                  <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-400 sm:inline" />
                </>
              ) : (
                <>
                  <span className="hidden text-slate-400 dark:text-slate-500 sm:inline whitespace-nowrap">
                    {currentZone.label}
                  </span>
                  <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-400 sm:inline" />
                </>
              )}
              <h1 className="truncate text-[15px] font-semibold text-slate-900 dark:text-white">
                {currentPage.label}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickJumpOpen(true);
                setQuickQuery('');
              }}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              aria-label="ค้นหาหน้าเร็ว"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">ค้นหาหน้า</span>
              <span className="hidden font-mono text-[10px] text-slate-400 md:inline">⌘K</span>
            </button>

            {onAskCopilot && activePage !== 'copilot' && (
              <button
                type="button"
                onClick={() =>
                  onAskCopilot(
                    `ช่วยสรุปประเด็นสำคัญและจุดที่ต้องระวังจากหน้า "${currentPage.label}" ให้หน่อย`,
                    currentPage.label
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white transition-colors hover:bg-indigo-700 whitespace-nowrap shrink-0"
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ถาม AI หน้านี้</span>
                <span className="sm:hidden">ถาม AI</span>
              </button>
            )}
          </div>
        </header>

        {/* Flat 1-Click Sibling Strip (ONLY when inside a dedicated Level-2 Tool Page — zero nested sub-tabs) */}
        {currentPage.kind === 'tool' && siblingPages.length > 1 && (
          <div className="border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900/70 sm:px-6">
            <div className="mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto no-scrollbar">
              {parentHub && (
                <button
                  type="button"
                  onClick={() => handleNavigate(parentHub.id)}
                  className="inline-flex shrink-0 items-center rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap"
                >
                  สรุปหมวด
                </button>
              )}
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                /
              </span>
              {siblingPages.map((sib) => {
                const isCurrent = sib.id === activePage;
                return (
                  <button
                    key={sib.id}
                    type="button"
                    onClick={() => handleNavigate(sib.id)}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={`inline-flex shrink-0 items-center rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      isCurrent
                        ? 'bg-slate-900 text-white dark:bg-indigo-600 dark:text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    {sib.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Single-Elevation Main Content Container */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 sm:px-6 lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Quick Nav (compact, <= 10% mobile viewport height) */}
      <nav
        aria-label="แถบนำทางมือถือ"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 lg:hidden"
      >
        <div className="grid grid-cols-5">
          {MOBILE_QUICK_PAGES.map((id) => {
            const def = getWorkspacePage(id);
            const Icon = getPageIcon(id);
            const isActive = activeSidebarId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNavigate(id)}
                className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate max-w-full">{def.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400"
          >
            <Menu className="h-4 w-4" />
            <span>ทั้งหมด</span>
          </button>
        </div>
      </nav>

      {/* Quick Jump Modal (⌘K) across all 6 Hubs + 20 Dedicated Full-Page Tools */}
      {quickJumpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-[10vh] backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="ค้นหาและกระโดดไปยังหน้าต่างๆ"
          onClick={() => setQuickJumpOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                ref={quickInputRef}
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredPages.length > 0) {
                    handleNavigate(filteredPages[0].id);
                  }
                }}
                placeholder="พิมพ์ชื่อหน้า เช่น AI, ข่าวลือ, X-Ray, ภาษี, 80 อินดิเคเตอร์, เช็กโกง..."
                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setQuickJumpOpen(false)}
                className="rounded-md px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-2">
              {filteredPages.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  ไม่พบหน้าที่ตรงกับ "{quickQuery}"
                </div>
              ) : (
                filteredPages.map((page: WorkspacePageDef) => {
                  const parentLabel = page.parentHubId
                    ? getWorkspacePage(page.parentHubId).shortLabel
                    : getWorkspaceZone(page.zoneId).label;
                  const isCurrent = page.id === activePage;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => handleNavigate(page.id)}
                      className={`flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                        isCurrent
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                          : 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <span>{page.label}</span>
                          <span className="text-[11px] font-normal text-slate-400">
                            · {parentLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                          {page.description}
                        </p>
                      </div>
                      <span className="shrink-0 pt-0.5 font-mono text-[10px] text-slate-400">
                        {page.routePath}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 bottom-20 z-50 max-w-sm rounded-lg border px-4 py-3 text-sm font-medium shadow-lg lg:bottom-6 ${
            toast.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
              : toast.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100'
              : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
};
