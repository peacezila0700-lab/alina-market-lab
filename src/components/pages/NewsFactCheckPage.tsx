import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  History,
  Radar,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AutoGuardState,
  CatalystsData,
  DisplayCurrency,
  HomeBootstrapData,
  InstitutionalQuantData,
  InvestmentHubData,
  MarketAttributionData,
  NewsVerificationStatus,
  RumorFactCheckResult,
  RumorReplayLedger,
} from '../../lib/apiClient';
import {
  factCheckNewsClaim,
  formatCurrencyFromUsd,
  formatThaiDateTime,
} from '../../lib/apiClient';
import type { OmegaMlState } from '../../lib/omegaEngine';

interface NewsFactCheckPageProps {
  bootstrap: HomeBootstrapData | null;
  investHub: InvestmentHubData | null;
  institutional: InstitutionalQuantData | null;
  attribution: MarketAttributionData | null;
  catalysts: CatalystsData | null;
  omega: OmegaMlState | null;
  rumorReplay: RumorReplayLedger | null;
  currency: DisplayCurrency;
  usdThb: number;
  refreshingNews: boolean;
  onRefreshNews: () => void;
  onAutoGuardSync: (guard?: AutoGuardState, replay?: RumorReplayLedger) => void;
  lockedSection?: 'live' | 'rumor_replay' | 'conflicts_calendar' | 'dip_radar';
}

type FlatNewsSection = 'live' | 'rumor_replay' | 'archive' | 'conflicts_calendar' | 'dip_radar';

const RUMOR_QUICK_PRESETS = [
  'OpenAI เจาะคีย์ Bitcoin ได้แล้วจริงไหม',
  'USDT หลุด Peg จริงไหม',
  'Fed เตรียมขึ้นดอกเบี้ยฉุกเฉินจริงไหม',
] as const;

function verificationToneClasses(status?: NewsVerificationStatus): string {
  switch (status) {
    case 'OFFICIAL_VERIFIED':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'DEBUNKED_DENIED':
      return 'text-sky-700 dark:text-sky-400';
    case 'UNVERIFIED_RUMOR':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export const NewsFactCheckPage: React.FC<NewsFactCheckPageProps> = ({
  bootstrap,
  investHub,
  institutional,
  attribution,
  catalysts,
  omega,
  rumorReplay,
  currency,
  usdThb,
  refreshingNews,
  onRefreshNews,
  onAutoGuardSync,
  lockedSection,
}) => {
  const [section, setSection] = useState<FlatNewsSection>(lockedSection || 'live');
  React.useEffect(() => {
    if (lockedSection) {
      setSection(lockedSection);
      setShowAllNews(false);
    }
  }, [lockedSection]);
  const [showAllNews, setShowAllNews] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [selectedCauseAsset, setSelectedCauseAsset] = useState<string>('BTC');
  const [claimInput, setClaimInput] = useState('');
  const [checkingClaim, setCheckingClaim] = useState(false);
  const [factCheckError, setFactCheckError] = useState<string | null>(null);
  const [factCheckResult, setFactCheckResult] = useState<RumorFactCheckResult | null>(null);

  const newsReport = omega?.newsReport;
  const conflicts = investHub?.conflict_resolver || [];
  const macroCalendar = bootstrap?.macro_calendar || [];
  const cotExtremes = bootstrap?.macro_state?.cot_extremes || [];
  const btcFunding = bootstrap?.macro_state?.btc_funding_annualised_pct;
  const gexRegime = bootstrap?.macro_state?.gex_regime;
  const btcIv = institutional?.options_iv_surface?.BTC;
  const ethIv = institutional?.options_iv_surface?.ETH;
  const sourceLeaderboard = catalysts?.source_accuracy_leaderboard || [];

  const causeAssets = useMemo(() => {
    const keys = new Set<string>();
    for (const k of Object.keys(attribution?.by_asset || {})) keys.add(k);
    for (const k of Object.keys(catalysts?.dip_or_wait || {})) keys.add(k);
    return Array.from(keys);
  }, [attribution?.by_asset, catalysts?.dip_or_wait]);

  const activeCauseKey = causeAssets.includes(selectedCauseAsset)
    ? selectedCauseAsset
    : causeAssets[0] || 'BTC';
  const activeAttr = attribution?.by_asset?.[activeCauseKey] || null;
  const activeDip = catalysts?.dip_or_wait?.[activeCauseKey] || null;

  const secForm4Count = useMemo(() => {
    const stocks = investHub?.stock_fundamentals || [];
    let count = 0;
    for (const s of stocks) {
      for (const f of s.sec_filings || []) {
        if (String(f.form || '').includes('4')) count++;
      }
    }
    return count;
  }, [investHub?.stock_fundamentals]);

  const handleFactCheckSubmit = async (overrideClaim?: string) => {
    const query = (overrideClaim ?? claimInput).trim();
    if (query.length < 4) {
      setFactCheckError('กรุณาพิมพ์หัวข้อข่าวหรือข่าวลืออย่างน้อย 4 ตัวอักษร');
      return;
    }
    if (overrideClaim !== undefined) setClaimInput(overrideClaim);
    setCheckingClaim(true);
    setFactCheckError(null);
    try {
      const res = await factCheckNewsClaim(query);
      if (res.ok && res.result) {
        setFactCheckResult(res.result);
        onAutoGuardSync(res.guard, res.replay);
      } else {
        setFactCheckError(res.error || 'ไม่สามารถตรวจสอบข่าวลือได้ชั่วคราว');
      }
    } catch {
      setFactCheckError('การเชื่อมต่อระบบตรวจข่าวขัดข้องชั่วคราว');
    } finally {
      setCheckingClaim(false);
    }
  };

  const liveNewsList = newsReport?.breakingAndActiveItems || [];
  const rumorNewsList = newsReport?.rumorAndDebunkItems || [];
  const archiveNewsList = useMemo(
    () => [
      ...(newsReport?.lingeringItems || []),
      ...(newsReport?.expiredOrPricedInItems || []),
    ],
    [newsReport?.lingeringItems, newsReport?.expiredOrPricedInItems]
  );

  return (
    <div data-testid="news-factcheck-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            ศูนย์ข่าว &amp; ตรวจข่าวลือ
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {newsReport?.dailyDiffSummaryTh ||
              'คัดแยกข่าวจริงทางการออกจากข่าวปั่น พร้อมบันทึกผลราคาหลังข่าวลืออัตโนมัติ'}
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          {newsReport && newsReport.liveFeedsCount > 0 && (
            <span>ฟีดข่าวสด {newsReport.liveFeedsCount} แหล่ง</span>
          )}
          <button
            type="button"
            disabled={refreshingNews}
            onClick={onRefreshNews}
            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingNews ? 'animate-spin' : ''}`} />
            {refreshingNews ? 'กำลังดึงข่าว...' : 'รีเฟรชข่าวสด'}
          </button>
        </div>
      </div>

      {/* Section 1: Focused Rumor vs Official Fact-Checker */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <ShieldAlert className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            ตรวจข่าวลือ / แยกข่าวจริงทางการ vs ข่าวปั่น
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            เช็กเทียบฟีดข่าวสด + บันทึกผลราคาอัตโนมัติ
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFactCheckSubmit();
          }}
          className="mt-3 flex flex-col gap-2.5 sm:flex-row"
        >
          <input
            type="text"
            value={claimInput}
            onChange={(e) => setClaimInput(e.target.value)}
            placeholder="พิมพ์ข่าวหรือข่าวลือที่อยากเช็ก เช่น OpenAI เจาะคีย์ Bitcoin ได้แล้วจริงไหม"
            aria-label="ข้อความข่าวหรือข่าวลือที่ต้องการตรวจสอบ"
            className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={checkingClaim}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <Search className="h-4 w-4" />
            {checkingClaim ? 'กำลังตรวจสอบ...' : 'ตรวจความจริง'}
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span>ตัวอย่างเร็ว:</span>
          {RUMOR_QUICK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={checkingClaim}
              onClick={() => void handleFactCheckSubmit(preset)}
              className="text-left text-sky-700 underline-offset-2 hover:underline dark:text-sky-400"
            >
              {preset}
            </button>
          ))}
        </div>

        {factCheckError && (
          <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{factCheckError}</p>
        )}

        {factCheckResult && (
          <div
            data-testid="rumor-fact-check-result"
            className="mt-5 border-t border-slate-200 pt-5 text-sm dark:border-slate-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {factCheckResult.verdict === 'OFFICIAL_VERIFIED' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                ) : factCheckResult.verdict === 'DEBUNKED_DENIED' ? (
                  <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                )}
                <span className={`font-semibold ${verificationToneClasses(factCheckResult.verdict)}`}>
                  คำตัดสิน: {factCheckResult.verdictLabelTh}
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  · ความมั่นใจ {factCheckResult.confidencePct}%
                </span>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {factCheckResult.engine === 'gemini_grounded'
                  ? `Gemini + Google Search (${factCheckResult.model})`
                  : 'ระบบตรวจข่าวสดภายในเครื่อง'}
              </span>
            </div>

            <p className="mt-2.5 font-medium leading-relaxed text-slate-900 dark:text-slate-100">
              {factCheckResult.summaryTh}
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  ข้อเท็จจริง vs ข่าวลือ
                </div>
                <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {factCheckResult.truthVsRumorTh}
                </p>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  ผลต่อราคาตลาด &amp; วิธีรับมือ
                </div>
                <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {factCheckResult.marketImpactTh}
                </p>
              </div>
            </div>

            {factCheckResult.verifyNextStepsTh.length > 0 && (
              <div className="mt-4">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  จุดที่ต้องเช็กยืนยันต่อ
                </div>
                <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {factCheckResult.verifyNextStepsTh.map((step, i) => (
                    <li key={i}>• {step}</li>
                  ))}
                </ul>
              </div>
            )}

            {(factCheckResult.webCitations.length > 0 ||
              factCheckResult.matchedHeadlines.length > 0) && (
              <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  พาดหัวและแหล่งอ้างอิงที่เกี่ยวข้อง
                </div>
                <ul className="mt-1.5 space-y-1.5">
                  {[...factCheckResult.webCitations, ...factCheckResult.matchedHeadlines]
                    .slice(0, 5)
                    .map((ref, idx) => (
                      <li
                        key={`${ref.source}_${idx}`}
                        className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            [{ref.source}]
                          </span>{' '}
                          {ref.title}
                        </span>
                        {ref.url && (
                          <a
                            href={ref.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-sky-600 hover:underline dark:text-sky-400"
                          >
                            เปิดอ่าน
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* AI News Digest Summary Line */}
      {newsReport?.aiNewsDigest && (
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              {newsReport.aiNewsDigest.status === 'ACTIVE'
                ? `สรุปคัดกรองข่าวโดย AI (${newsReport.aiNewsDigest.model})`
                : 'สรุปการคัดกรองข่าวอัตโนมัติ'}
              <span className="font-mono font-normal text-slate-500">
                · คัดกรองแล้ว {newsReport.aiNewsDigest.curatedCount} ข่าว
              </span>
            </div>
            <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {newsReport.aiNewsDigest.headlineTh}
            </p>
            {newsReport.aiNewsDigest.rumorAlertTh && (
              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                {newsReport.aiNewsDigest.rumorAlertTh}
              </p>
            )}
          </div>
        </div>
      )}

      {/* When mounted via a dedicated Level-2 route, hide the 5-tab bar completely (only show Live/Archive filter on pulse_news) */}
      {lockedSection === 'live' ? (
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 w-fit dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setSection('live');
              setShowAllNews(false);
            }}
            className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition ${
              section === 'live'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            ข่าวสดกำลังมีผล ({liveNewsList.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('archive');
              setShowAllNews(false);
            }}
            className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition ${
              section === 'archive'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            ข่าวเก่า &amp; หมดฤทธิ์ ({archiveNewsList.length})
          </button>
        </div>
      ) : !lockedSection ? (
        <div
          role="tablist"
          aria-label="หมวดข่าวและการวิเคราะห์"
          className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          {(
            [
              { id: 'live', label: `ข่าวสดกำลังมีผล (${liveNewsList.length})` },
              { id: 'rumor_replay', label: `ข่าวลือ & ย้อนดูราคา (${rumorReplay?.stats.totalTracked ?? 0})` },
              { id: 'archive', label: `ข่าวเก่า & หมดฤทธิ์ (${archiveNewsList.length})` },
              { id: 'conflicts_calendar', label: `ข่าวชนกัน & ปฏิทิน 48 ชม.` },
              { id: 'dip_radar', label: 'ช้อนหรือรอ & เรดาร์รายใหญ่' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              onClick={() => {
                setSection(tab.id);
                setShowAllNews(false);
              }}
              className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition ${
                section === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* VIEW 1: LIVE & ACTIVE NEWS */}
      {(section === 'live' || section === 'archive') && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          {(() => {
            const list = section === 'live' ? liveNewsList : archiveNewsList;
            const visible = showAllNews ? list : list.slice(0, 8);
            return (
              <>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {visible.map((n) => (
                    <article key={n.id} className="py-4 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className={`font-semibold ${verificationToneClasses(n.verificationStatus)}`}>
                            {n.verificationLabelTh || 'รายงานตลาด'}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            {n.stageLabelTh}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {n.source} (ระดับ {n.tier})
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span>
                            อายุ {n.ageHours >= 24 ? `${Math.round(n.ageHours / 24)} วัน` : `${Math.round(n.ageHours)} ชม.`}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            ฤทธิ์ {n.remainingImpactPct}%
                          </span>
                        </div>
                      </div>

                      <div className="mt-1.5 flex items-start justify-between gap-3">
                        <h3 className="text-sm font-semibold leading-relaxed text-slate-900 dark:text-slate-100">
                          {n.title}
                        </h3>
                        <div className="flex shrink-0 items-center gap-3 text-xs">
                          <button
                            type="button"
                            onClick={() => void handleFactCheckSubmit(n.title)}
                            className="font-medium text-slate-600 hover:text-sky-600 hover:underline dark:text-slate-400 dark:hover:text-sky-400"
                          >
                            ตรวจข่าวนี้
                          </button>
                          {n.link && (
                            <a
                              href={n.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-600 hover:underline dark:text-sky-400"
                            >
                              ต้นฉบับ
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      {(n.aiSummaryTh || n.factCheckNoteTh) && (
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                          {n.aiSummaryTh || n.factCheckNoteTh}
                        </p>
                      )}

                      <div className="mt-2 grid grid-cols-1 gap-2 text-xs text-slate-500 dark:text-slate-400 sm:grid-cols-2">
                        <div>
                          <strong className="text-slate-700 dark:text-slate-300">
                            ผลกระทบ ({n.affectedAssets.join(', ')}):
                          </strong>{' '}
                          {n.causeEffectTh}
                        </div>
                        <div>
                          <strong className="text-slate-700 dark:text-slate-300">จุดจบข่าว:</strong>{' '}
                          {n.invalidationTriggerTh}
                        </div>
                      </div>
                    </article>
                  ))}
                  {list.length === 0 && (
                    <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      ไม่มีข่าวในกลุ่มนี้ — กด &ldquo;รีเฟรชข่าวสด&rdquo; ด้านบนเพื่อดึงข่าวล่าสุด
                    </div>
                  )}
                </div>

                {list.length > 8 && (
                  <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setShowAllNews((v) => !v)}
                      className="min-h-[38px] text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      {showAllNews ? 'ย่อเหลือ 8 รายการ' : `แสดงทั้งหมด (${list.length} รายการ)`}
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </section>
      )}

      {/* VIEW 2: AUTO RUMOR IMPACT REPLAY + DETECTED RUMORS */}
      {section === 'rumor_replay' && (
        <div data-testid="rumor-replay-ledger" className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <History className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                สมุดติดตามผลราคาหลังข่าวลืออัตโนมัติ (Auto Rumor Impact Replay)
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                อัปเดตทุก 2 นาที · ติดตามแล้ว {rumorReplay?.stats.totalTracked ?? 0} เรื่อง
              </span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {rumorReplay?.stats.summaryTh ||
                'ระบบบันทึกราคาจริงทันทีที่พบข่าวลือหรือคำปฏิเสธ เพื่อพิสูจน์ว่าตลาดร่วงจริงหรือแค่ทุบหลอก'}
            </p>

            <div className="mt-4 grid grid-cols-3 gap-4 border-y border-slate-200 py-4 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">ข่าวลือ/ถูกปฏิเสธ</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {rumorReplay?.stats.debunkedOrRumorCount ?? 0} เรื่อง
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">ราคาขยับเฉลี่ย</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtPct(rumorReplay?.stats.avgMoveNowPct ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">ตลาดนิ่ง / ทุบหลอก</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {rumorReplay?.stats.fakeOutOrMutedPct ?? 0}%
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(rumorReplay?.entries || []).slice(0, 15).map((item) => (
                <article key={item.id} className="py-4 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className={`font-semibold ${verificationToneClasses(item.verdict)}`}>
                        {item.verdictLabelTh}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {item.primaryAsset}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {item.origin === 'USER_FACT_CHECK' ? 'ตรวจโดยผู้ใช้' : `Auto ฟีดสด (${item.source})`}
                      </span>
                    </div>
                    <span
                      className={`font-semibold ${
                        item.outcomeCode === 'PANIC_DIP_REBOUND' ||
                        item.outcomeCode === 'NO_MAJOR_IMPACT'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.outcomeCode === 'FUD_DUMP_ACTIVE'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-sky-700 dark:text-sky-400'
                      }`}
                    >
                      {item.outcomeLabelTh}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-start justify-between gap-3">
                    <h3 className="text-sm font-semibold leading-relaxed text-slate-900 dark:text-slate-100">
                      {item.headline}
                    </h3>
                    {item.link && (
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-xs text-sky-600 hover:underline dark:text-sky-400"
                      >
                        ต้นฉบับ
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-5">
                    <div>
                      <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ราคาตอนพบข่าว</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatCurrencyFromUsd(item.priceAtDetectUsd, currency, usdThb, 2)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ราคาล่าสุด</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatCurrencyFromUsd(item.latestPriceUsd, currency, usdThb, 2)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ขยับตอนนี้</div>
                      <div
                        className={`font-semibold ${
                          item.moveNowPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmtPct(item.moveNowPct)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">1 ชม. / 24 ชม.</div>
                      <div className="text-slate-700 dark:text-slate-300">
                        {item.move1hPct !== null ? fmtPct(item.move1hPct) : 'รอ 1 ชม.'} /{' '}
                        {item.move24hPct !== null ? fmtPct(item.move24hPct) : 'รอ'}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">บันทึกเมื่อ</div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {formatThaiDateTime(item.detectedUtc)}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
              {(rumorReplay?.entries || []).length === 0 && (
                <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  ระบบจะบันทึกอัตโนมัติทันทีเมื่อพบข่าวลือจากฟีดสด หรือเมื่อคุณกดปุ่ม &ldquo;ตรวจความจริง&rdquo; ด้านบน
                </div>
              )}
            </div>
          </section>

          {rumorNewsList.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                พาดหัวข่าวลือ / คำปฏิเสธล่าสุดในฟีด ({rumorNewsList.length})
              </h2>
              <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                {rumorNewsList.slice(0, 6).map((n) => (
                  <div key={n.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{n.title}</div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {n.source} · {n.verificationLabelTh}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleFactCheckSubmit(n.title)}
                      className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      ตรวจข่าวนี้
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* VIEW 3: CONFLICTS + DOMINO CHAINS + 48H CALENDAR + STABLECOIN PEG */}
      {section === 'conflicts_calendar' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Scale className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              ข่าวชนกัน: ข้อมูลทางการ (Tier 1–2) ปะทะ กระแสโซเชียล (Tier 3–4)
            </div>
            {conflicts.length > 0 ? (
              <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                {conflicts.slice(0, 5).map((c, idx) => (
                  <article key={idx} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {c.topic_th}
                      </h3>
                      {c.winner_tier && (
                        <span className="text-xs font-medium text-sky-700 dark:text-sky-400">
                          {c.winner_tier}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-4 text-sm leading-relaxed md:grid-cols-2">
                      <p className="text-slate-700 dark:text-slate-300">{c.official_tier12_side_th}</p>
                      <p className="text-slate-500 dark:text-slate-400">{c.rumor_tier34_side_th}</p>
                    </div>
                    <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {c.verdict_th}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                ยังไม่พบประเด็นข่าวขัดแย้งรุนแรงในรอบนี้
              </p>
            )}

            {sourceLeaderboard.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowLeaderboard((v) => !v)}
                  aria-expanded={showLeaderboard}
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  {showLeaderboard
                    ? 'ซ่อนตารางความแม่นยำแหล่งข่าว'
                    : `เปิดดูตารางความแม่นยำแหล่งข่าว (${sourceLeaderboard.length} แหล่ง)`}
                  {showLeaderboard ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showLeaderboard && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-3 font-medium">แหล่งข่าว / บุคคล</th>
                          <th className="px-2 py-2 text-right font-medium">บันทึก (ตรวจแล้ว)</th>
                          <th className="px-2 py-2 text-right font-medium">ความแม่น 1D</th>
                          <th className="px-2 py-2 text-right font-medium">ขยับเฉลี่ย 1D</th>
                          <th className="pl-2 py-2 font-medium">คำตัดสิน</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {sourceLeaderboard.slice(0, 8).map((src, idx) => (
                          <tr key={`${src.source_name}_${idx}`}>
                            <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {src.source_name}
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {src.n_claims ?? 0} ({src.n_graded_1d ?? 0})
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {typeof src.hit_rate_1d_pct === 'number'
                                ? `${src.hit_rate_1d_pct.toFixed(0)}%`
                                : 'รอเก็บครบ'}
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {typeof src.avg_move_1d_pct === 'number'
                                ? fmtPct(src.avg_move_1d_pct)
                                : '—'}
                            </td>
                            <td className="pl-2 py-2.5 text-slate-600 dark:text-slate-300">
                              {src.verdict_th || 'กำลังเก็บสถิติ'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Domino + 48H Calendar + Stablecoin Peg */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            {newsReport && newsReport.dominoChains.length > 0 && (
              <div className="mb-6 grid grid-cols-1 gap-4 border-b border-slate-200 pb-6 lg:grid-cols-2 dark:border-slate-800">
                {newsReport.dominoChains.map((dom) => (
                  <div key={dom.id} className="space-y-1.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        <GitBranch className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                        {dom.triggerTh}
                      </span>
                      <span className="font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                        แรงสะเทือน {dom.strengthPct}%
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <strong>ชั้นที่ 1:</strong> {dom.firstOrderTh}
                    </p>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <strong>ชั้นที่ 2:</strong> {dom.secondOrderTh}
                    </p>
                    <div className="font-mono text-xs text-slate-500">
                      สินทรัพย์เชื่อมโยง: {dom.affectedAssets.join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  ปฏิทินเหตุการณ์เศรษฐกิจแรง 48 ชม.
                </div>
                <div className="mt-3 divide-y divide-slate-200 text-sm dark:divide-slate-800">
                  {(newsReport?.upcoming48h?.length ? newsReport.upcoming48h : []).map((ev, i) => (
                    <div key={`u48_${i}`} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {ev.country ? `[${ev.country}] ` : ''}
                          {ev.title}
                        </span>
                        <span className="font-mono text-xs text-slate-500">
                          {ev.impact} · {ev.timeUtc}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {ev.preEventGuidanceTh}
                      </p>
                    </div>
                  ))}
                  {(!newsReport?.upcoming48h || newsReport.upcoming48h.length === 0) &&
                    macroCalendar.map((ev, i) => (
                      <div key={`mc_${i}`} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {ev.country} · {ev.event}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{ev.note}</div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                          <div className={ev.impact === 'HIGH' ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-amber-600'}>
                            {ev.impact === 'HIGH' ? 'แรงมาก' : 'ปานกลาง'}
                          </div>
                          <div className="text-slate-500">พักก่อน {ev.blackout_min} นาที</div>
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div className="lg:col-span-4 lg:border-l lg:border-slate-200 lg:pl-6 dark:lg:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  เรดาร์ Stablecoin Peg
                </div>
                <div className="mt-3 divide-y divide-slate-200 text-sm dark:divide-slate-800">
                  {(newsReport?.stablecoinPegs || []).map((st) => (
                    <div key={st.symbol} className="py-2.5">
                      <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{st.symbol}</span>
                        <span className="text-slate-600 dark:text-slate-300">${st.priceUsd.toFixed(4)}</span>
                        <span
                          className={
                            st.status === 'DEPEG_ALERT'
                              ? 'font-semibold text-rose-600 dark:text-rose-400'
                              : st.status === 'WATCH'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {st.status === 'PEGGED' ? 'ปกติ' : `เพี้ยน ${st.deviationBps} bps`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* VIEW 4: DIP-OR-WAIT & SMART MONEY RADAR */}
      {section === 'dip_radar' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          {causeAssets.length > 0 && (
            <>
              <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-4 dark:border-slate-800">
                {causeAssets.map((sym) => {
                  const chg = attribution?.by_asset?.[sym]?.ret_24h_pct ?? catalysts?.dip_or_wait?.[sym]?.ret_24h_pct;
                  const active = sym === activeCauseKey;
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setSelectedCauseAsset(sym)}
                      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 font-mono text-xs font-medium transition ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{sym}</span>
                      {typeof chg === 'number' && (
                        <span className={active ? 'opacity-80' : chg >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {chg >= 0 ? '+' : ''}{chg.toFixed(1)}%
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                      {activeCauseKey}
                      {activeAttr?.quadrant_th ? (
                        <span className="ml-2 font-sans text-sm font-medium text-sky-700 dark:text-sky-400">
                          · {activeAttr.quadrant_th}
                        </span>
                      ) : null}
                    </h2>
                    {typeof activeAttr?.confidence_pct === 'number' && (
                      <span className="font-mono text-xs tabular-nums text-slate-500">
                        ความมั่นใจสาเหตุ {activeAttr.confidence_pct}%
                      </span>
                    )}
                  </div>

                  {activeAttr?.what_happened_th && (
                    <div>
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">เกิดอะไรขึ้น</div>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                        {activeAttr.what_happened_th}
                      </p>
                    </div>
                  )}

                  <div>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">สาเหตุหลัก</div>
                    <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {activeAttr?.why_th || activeDip?.why_moved_th || 'ยังไม่มีปัจจัยข่าวเฉพาะตัวที่ชัดเจน'}
                    </p>
                  </div>

                  {activeAttr?.bot_impact_th && (
                    <div>
                      <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">วิธีรับมือ</div>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                        {activeAttr.bot_impact_th}
                      </p>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-200 pt-5 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0 dark:border-slate-800">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      ตัวชี้วัด &ldquo;ช้อนหรือรอ&rdquo;
                    </span>
                    <span className="font-mono text-lg font-bold tabular-nums text-sky-600 dark:text-sky-400">
                      {activeDip?.dip_score !== undefined ? `${activeDip.dip_score}/100` : '—'}
                    </span>
                  </div>
                  {activeDip ? (
                    <div className="mt-3 space-y-2.5 text-sm">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {activeDip.label_th || activeDip.action || 'รอดูจังหวะ'}
                      </div>
                      {activeDip.rumor_check_th && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{activeDip.rumor_check_th}</p>
                      )}
                      {activeDip.reasons_th && activeDip.reasons_th.length > 0 && (
                        <ul className="space-y-1.5 border-t border-slate-200 pt-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                          {activeDip.reasons_th.slice(0, 4).map((r, i) => (
                            <li key={i}>• {r}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">ยังไม่มีจังหวะช้อนผิดปกติในรอบ 24 ชม.</p>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Smart Money Positioning */}
          <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Radar className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                เรดาร์รายใหญ่ (Funding · Options IV · CFTC COT)
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                SEC Form 4: {secForm4Count} ฉบับ
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-3">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">BTC Funding Rate (ต่อปี)</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {typeof btcFunding === 'number'
                    ? `${btcFunding >= 0 ? '+' : ''}${btcFunding.toFixed(1)}%`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Options IV (BTC / ETH) &amp; GEX</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {btcIv?.atm_iv_pct ? `${btcIv.atm_iv_pct.toFixed(1)}%` : '—'} /{' '}
                  {ethIv?.atm_iv_pct ? `${ethIv.atm_iv_pct.toFixed(1)}%` : '—'}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">GEX: {gexRegime || '—'}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">CFTC COT สัญญาณแน่นผิดปกติ</div>
                {cotExtremes.length > 0 ? (
                  <div className="mt-1 space-y-1 font-mono text-xs tabular-nums">
                    {cotExtremes.slice(0, 3).map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{item.instrument}</span>
                        <span className={item.side === 'crowded_short' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {item.side === 'crowded_short' ? 'Short แน่น' : 'Long แน่น'} · P{Math.round(item.noncomm_net_pct_oi_pct156 * 100)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-1 text-xs text-slate-500">ไม่พบสถานะสุดโต่งในสัปดาห์นี้</div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
