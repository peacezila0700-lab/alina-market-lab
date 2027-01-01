import React, { useMemo } from 'react';
import {
  ArrowRight,
  Bell,
  Newspaper,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AutoGuardState,
  CoreEnginesData,
  DisplayCurrency,
  HomeBootstrapData,
  PaperStatusResponse,
  RumorReplayLedger,
  SystemIntegrityReport,
} from '../../lib/apiClient';
import { formatCurrencyFromUsd, formatThaiDateTime } from '../../lib/apiClient';
import type { OmegaMlState } from '../../lib/omegaEngine';
import type { WorkspacePageId } from '../../config/pageRegistry';
import { Mt5DeskSection } from './Mt5DeskSection';

interface OverviewPageProps {
  bootstrap: HomeBootstrapData | null;
  coreEngines?: CoreEnginesData | null;
  omega: OmegaMlState | null;
  paper: PaperStatusResponse | null;
  autoGuard: AutoGuardState | null;
  rumorReplay: RumorReplayLedger | null;
  integrity: SystemIntegrityReport | null;
  currency: DisplayCurrency;
  usdThb: number;
  liveQuotesUpdatedUtc?: string;
  refreshingQuotes: boolean;
  onRefreshLiveQuotes: () => void;
  onNavigate: (page: WorkspacePageId) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  bootstrap,
  omega,
  paper,
  autoGuard,
  rumorReplay,
  integrity,
  currency,
  usdThb,
  liveQuotesUpdatedUtc,
  refreshingQuotes,
  onRefreshLiveQuotes,
  onNavigate,
}) => {
  const regimeLabel = bootstrap?.regime?.label_th || 'กำลังประเมินสภาวะตลาด';
  const fng = bootstrap?.fear_greed;
  const vix = bootstrap?.macro_state?.vix;
  const newsReport = omega?.newsReport;
  const unreadAlerts = (autoGuard?.alerts || []).filter((a) => !a.acknowledged);
  const latestAlert = autoGuard?.alerts?.[0] || null;

  const dailyProsCons = useMemo(() => {
    const pros: string[] = [];
    const cons: string[] = [];

    if (typeof fng?.value === 'number') {
      if (fng.value <= 25) {
        pros.push(
          `อารมณ์ตลาดกลัวจัด (${fng.value}/100) — ราคามักสะท้อนข่าวร้ายไปมากแล้ว เหมาะดักดูโซนกลับตัวที่แนวรับโครงสร้าง`
        );
      } else if (fng.value >= 75) {
        cons.push(`อารมณ์ตลาดโลภสูง (${fng.value}/100) — เสี่ยงแรงเทขายทำกำไรฉับพลัน ไม่ควรไล่ซื้อไม้ใหญ่`);
      } else {
        pros.push(`อารมณ์ตลาดอยู่โซนกลาง (${fng.value}/100) ยังไม่เกิดฟองสบู่เก็งกำไรสุดโต่ง`);
      }
    }

    if (bootstrap?.regime?.code === 'TREND_BULL') {
      pros.push('โครงสร้างตลาดหลักเป็นขาขึ้น — ย่อรับตามเทรนด์มีอัตราต่อรองดีกว่าสวนลง');
    } else if (bootstrap?.regime?.code === 'TREND_BEAR') {
      cons.push('ตลาดหลักอยู่ฝั่งขาลง — ห้ามช้อนสวนแบบไม่ตั้ง SL ควรรอเด้งขายตามโครงสร้างหรือถือเงินสด');
    } else if (bootstrap?.regime?.code === 'VOLATILE_SHOCK') {
      cons.push('ความผันผวนระดับช็อก — ลดขนาด Lot ลงครึ่งหนึ่งเพื่อกันโดนสะบัดกิน SL');
    } else {
      cons.push('ตลาดแกว่งออกข้างไม่ชัดทิศ — เน้นเทรดเฉพาะขอบกรอบแนวรับ-แนวต้านที่ R:R ≥ 1:2');
    }

    if (typeof vix === 'number' && vix >= 22) {
      cons.push(`VIX สูง (${vix.toFixed(1)}) — ราคาแกว่งแรงกว่าปกติ ควรเผื่อระยะ SL พ้นสวิงให้ชัด`);
    } else if (typeof vix === 'number') {
      pros.push(`VIX อยู่ระดับปกติ (${vix.toFixed(1)}) สภาพคล่องตลาดยังทำงานราบรื่น`);
    }

    return { pros: pros.slice(0, 3), cons: cons.slice(0, 3) };
  }, [bootstrap?.regime?.code, fng?.value, vix]);

  return (
    <div data-testid="overview-page" className="space-y-6">
      {/* 1. Primary Focal Workspace: Indicator-Free MT5 AI Trade Desk */}
      <Mt5DeskSection onNavigate={onNavigate} />

      {/* 2. Macro Regime Context & Pros/Cons Filter */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>บริบทมหภาคประกอบการตัดสินใจ</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                อัปเดต {formatThaiDateTime(liveQuotesUpdatedUtc || bootstrap?.bars_updated_utc)}
              </span>
              {typeof fng?.value === 'number' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Fear &amp; Greed {fng.value}/100</span>
                </>
              )}
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
              สภาวะตลาดรวม: {regimeLabel}
            </h2>
          </div>

          <button
            type="button"
            disabled={refreshingQuotes}
            onClick={onRefreshLiveQuotes}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingQuotes ? 'animate-spin' : ''}`} />
            รีเฟรชข้อมูลมหภาค
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              <TrendingUp className="h-4 w-4" />
              จุดหนุนและข้อได้เปรียบวันนี้
            </div>
            <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {dailyProsCons.pros.map((item, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
              <TrendingDown className="h-4 w-4" />
              กับดักและความเสี่ยงที่ต้องระวัง
            </div>
            <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {dailyProsCons.cons.map((item, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-rose-600 dark:text-rose-400">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 3. Three Supporting Intelligence Tools — News/Rumors, Auto-Guard, Portfolio X-Ray */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                เฝ้าระวังอัตโนมัติ
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {unreadAlerts.length > 0 ? `เตือนใหม่ ${unreadAlerts.length}` : 'ปกติ'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {latestAlert
                ? `${latestAlert.titleTh} — ${latestAlert.detailTh}`
                : `สแกนราคา VIX และข่าวลือแล้ว ${autoGuard?.totalScans ?? 0} รอบ ข้อมูลสด ${integrity?.liveQuotesCount ?? 0}/${integrity?.quotesCount ?? 0} ตัว`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pulse_alerts')}
            className="mt-3.5 inline-flex min-h-[34px] items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            เปิดหน้าเฝ้าระวัง
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Newspaper className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                ตรวจข่าวลือ &amp; ข่าวแรง
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                ติดตาม {rumorReplay?.stats.totalTracked ?? 0} เรื่อง
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {newsReport?.aiNewsDigest?.rumorAlertTh ||
                newsReport?.dailyDiffSummaryTh ||
                'แยกข่าวทางการออกจากข่าวปั่น พร้อมบันทึกผลราคาหลังข่าวลืออัตโนมัติ'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pulse_rumors')}
            className="mt-3.5 inline-flex min-h-[34px] items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            เปิดหน้าตรวจข่าวลือ
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <ShieldAlert className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                X-Ray พอร์ตลงทุนระยะยาว
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                Paper {paper ? formatCurrencyFromUsd(paper.equityUsd, currency, usdThb, 0) : '—'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              ตรวจสุขภาพพอร์ต 0–100 จำลองความเสียหายใน 4 วิกฤต และดูแนวทางจัดสรรเงิน Core-Satellite
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('portfolio_xray')}
            className="mt-3.5 inline-flex min-h-[34px] items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            เปิดหน้า X-Ray พอร์ต
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
};

