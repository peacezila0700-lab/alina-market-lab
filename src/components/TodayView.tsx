import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  GitBranch,
  Newspaper,
  Radar,
  RefreshCw,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { computeGold965ThbPerBaht } from '../lib/quantCore';
import type {
  CatalystsData,
  CoreEnginesData,
  DisplayCurrency,
  HomeBootstrapData,
  InstitutionalQuantData,
  InvestmentHubData,
  MarketAttributionData,
  PaperStatusResponse,
  SystemIntegrityReport,
} from '../lib/apiClient';
import {
  formatCurrencyFromUsd,
  formatThaiDateTime,
} from '../lib/apiClient';
import type { OmegaMlState } from '../lib/omegaEngine';
import { evaluateFourStageReadiness } from '../lib/readinessEngine';

interface TodayViewProps {
  bootstrap: HomeBootstrapData | null;
  investHub: InvestmentHubData | null;
  institutional: InstitutionalQuantData | null;
  attribution?: MarketAttributionData | null;
  catalysts?: CatalystsData | null;
  coreEngines?: CoreEnginesData | null;
  omega: OmegaMlState | null;
  paper: PaperStatusResponse | null;
  integrity?: SystemIntegrityReport | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  liveQuotesUpdatedUtc?: string;
  refreshingQuotes?: boolean;
  onRefreshLiveQuotes?: () => void;
  onOpenReadiness?: () => void;
}

type IntelTab = 'news_overhang' | 'conflicts' | 'domino_calendar' | 'dip_smart_money';
type NewsSubStage = 'lingering' | 'breaking' | 'expired';

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function fmtUsd(v?: number | null, digits = 2): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  return `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function FreshnessLabel({ freshness }: { freshness?: 'LIVE' | 'DELAYED' | 'CACHE' }) {
  if (!freshness) return null;
  const cls =
    freshness === 'LIVE'
      ? 'text-emerald-600 dark:text-emerald-400'
      : freshness === 'DELAYED'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-slate-400 dark:text-slate-500';
  const label = freshness === 'LIVE' ? 'LIVE' : freshness === 'DELAYED' ? 'DELAYED' : 'CACHE';
  return <span className={`font-mono text-[10px] font-semibold uppercase ${cls}`}>{label}</span>;
}

export const TodayView: React.FC<TodayViewProps> = ({
  bootstrap,
  investHub,
  institutional,
  attribution,
  catalysts,
  coreEngines = null,
  omega,
  paper,
  integrity,
  currency = 'THB',
  usdThb: propUsdThb,
  liveQuotesUpdatedUtc,
  refreshingQuotes = false,
  onRefreshLiveQuotes,
  onOpenReadiness,
}) => {
  const readiness = useMemo(
    () => evaluateFourStageReadiness(coreEngines, paper, omega),
    [coreEngines, paper, omega]
  );
  const [prosConsOpen, setProsConsOpen] = useState(false);
  const [intelTab, setIntelTab] = useState<IntelTab>('news_overhang');
  const [newsSubStage, setNewsSubStage] = useState<NewsSubStage>('lingering');
  const [showAllNews, setShowAllNews] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [selectedCauseAsset, setSelectedCauseAsset] = useState<string>('BTC');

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
  const sourceLeaderboard = catalysts?.source_accuracy_leaderboard || [];

  const quotes = bootstrap?.quotes || {};
  const btc = quotes.BTC;
  const eth = quotes.ETH;
  const gold = quotes.GOLD;
  const spy = quotes.SPY;
  const setTh = quotes.SET_TH;
  const usdThb = propUsdThb || quotes.USDTHB?.price || 33.86;
  const gold965Thb = useMemo(
    () => (gold?.price ? computeGold965ThbPerBaht(gold.price, usdThb) : 0),
    [gold?.price, usdThb]
  );

  const regimeLabel = bootstrap?.regime?.label_th || 'กำลังประเมินสภาวะตลาด';
  const fng = bootstrap?.fear_greed;
  const vix = bootstrap?.macro_state?.vix;
  const pboPct = bootstrap?.cpcv_pbo?.pbo_pct;
  const macroCalendar = bootstrap?.macro_calendar || [];
  const cotExtremes = bootstrap?.macro_state?.cot_extremes || [];
  const conflicts = investHub?.conflict_resolver || [];
  const btcFunding = bootstrap?.macro_state?.btc_funding_annualised_pct;
  const gexRegime = bootstrap?.macro_state?.gex_regime;
  const btcIv = institutional?.options_iv_surface?.BTC;
  const ethIv = institutional?.options_iv_surface?.ETH;
  const newsReport = omega?.newsReport;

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

  const dailyProsCons = useMemo(() => {
    const pros: string[] = [];
    const cons: string[] = [];

    if (typeof fng?.value === 'number') {
      if (fng.value <= 25) {
        pros.push(
          `อารมณ์ตลาดกลัวจัด (${fng.value}/100) — ตามสถิติ Howard Marks ราคามักเริ่มสะท้อนข่าวร้ายไปมาก เหมาะวางแผนทยอยสะสมของดีแบบแบ่งไม้`
        );
      } else if (fng.value >= 75) {
        cons.push(
          `อารมณ์ตลาดโลภสูง (${fng.value}/100) — เสี่ยงแรงเทขายทำกำไรฉับพลัน ไม่ควรไล่ซื้อไม้ใหญ่`
        );
      } else {
        pros.push(`อารมณ์ตลาดอยู่โซนกลาง (${fng.value}/100) ยังไม่เกิดฟองสบู่เก็งกำไรสุดโต่ง`);
      }
    }

    if (bootstrap?.regime?.code === 'TREND_BULL') {
      pros.push('โครงสร้างราคาหลักเป็นขาขึ้น (Trend Bull) กลยุทธ์ตามเทรนด์และ DCA ทำงานสอดคล้องทิศทางตลาด');
    } else if (bootstrap?.regime?.code === 'TREND_BEAR') {
      cons.push('ตลาดหลักอยู่ฝั่งขาลง (Trend Bear) — การช้อนรับมีดไม้เดียวมีโอกาสติดดอยยาว ควรลดขนาดไม้และกันเงินสด/ทองคำ');
    } else if (bootstrap?.regime?.code === 'VOLATILE_SHOCK') {
      cons.push('ความผันผวนระดับช็อก (Volatile Shock) — สัญญาณ Breakout มักโดนสะบัดหลอก (Whipsaw) กิน Stop-Loss');
    } else {
      cons.push('ตลาดแกว่งออกข้างไม่ชัดทิศ — กลยุทธ์ตามเทรนด์มักโดนค่าธรรมเนียมและสัญญาณหลอกกัดกิน');
    }

    if (typeof vix === 'number' && vix >= 22) {
      cons.push(`ดัชนีความกลัว VIX สูง (${vix.toFixed(1)}) — สเปรดกว้างและราคาแกว่งแรงกว่าปกติ ควรลดขนาดความเสี่ยงต่อไม้`);
    } else if (typeof vix === 'number') {
      pros.push(`ดัชนี VIX อยู่ระดับควบคุมได้ (${vix.toFixed(1)}) สภาพคล่องตลาดยังทำงานปกติ`);
    }

    if (typeof pboPct === 'number' && pboPct >= 50) {
      cons.push(
        `เตือนความจริงเชิงสถิติ: โอกาสสูตรอดีตฟิตหลอก (PBO) อยู่ที่ ${pboPct.toFixed(1)}% ห้ามเชื่อผล Backtest เพียวๆ ที่ยังไม่ผ่านด่าน OOS`
      );
    }

    return { pros: pros.slice(0, 3), cons: cons.slice(0, 3) };
  }, [bootstrap?.regime?.code, fng?.value, vix, pboPct]);

  const marketStoryTh = useMemo(() => {
    const parts: string[] = [];
    if (bootstrap?.regime?.code === 'TREND_BEAR') {
      parts.push('ภาพรวมตลาดยังอยู่ฝั่งขาลงและมีความผันผวนสูง ไม่เหมาะกับการไล่ซื้อเต็มพอร์ต');
    } else if (bootstrap?.regime?.code === 'TREND_BULL') {
      parts.push('ภาพรวมตลาดมีแรงซื้อนำเป็นขาขึ้น แต่ควรแบ่งไม้และตั้งจุดตัดขาดทุนเสมอ');
    } else if (bootstrap?.regime?.code === 'VOLATILE_SHOCK') {
      parts.push('ตลาดเหวี่ยงแรงผิดปกติ แนะนำลดขนาดไม้ลงครึ่งหนึ่งเพื่อป้องกันโดนกวาด');
    } else {
      parts.push('ตลาดกำลังแกว่งตัวออกข้างสลับขึ้นลง กลยุทธ์ตามเทรนด์มักโดนหลอกบ่อย');
    }

    if (fng && typeof fng.value === 'number') {
      if (fng.value <= 20) {
        parts.push(`อารมณ์นักลงทุนอยู่ระดับกลัวสุดขีด (${fng.value}/100) คนเทขายหนักแต่เริ่มใกล้โซนเฝ้าระวังช้อน`);
      } else if (fng.value >= 75) {
        parts.push(`อารมณ์นักลงทุนโลภสูง (${fng.value}/100) ระวังแรงขายทำกำไรฉับพลัน`);
      } else {
        parts.push(`อารมณ์ตลาดอยู่ระดับ ${fng.classification || 'สมดุล'} (${fng.value}/100)`);
      }
    }

    if (typeof pboPct === 'number' && pboPct >= 50) {
      parts.push(`คำเตือนความจริง: สูตรย้อนหลังมีโอกาสฟิตอดีตหลอก ${pboPct.toFixed(1)}%`);
    }
    return parts.join(' ');
  }, [bootstrap?.regime?.code, fng, pboPct]);

  const displayedNews = useMemo(() => {
    if (!newsReport) return [];
    if (newsSubStage === 'lingering') return newsReport.lingeringItems;
    if (newsSubStage === 'breaking') return newsReport.breakingAndActiveItems;
    return newsReport.expiredOrPricedInItems;
  }, [newsReport, newsSubStage]);

  return (
    <div className="space-y-5">
      {/* 1. HERO ABOVE-THE-FOLD: MARKET REGIME HEADLINE + LIVE PRICES WITH FRESHNESS TAGS */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
              <Newspaper className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              สภาวะตลาดวันนี้ · ภาพรวมราคาสดและข่าวที่มีผลจริง
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
              {regimeLabel}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            <span>
              ราคาสด {formatThaiDateTime(liveQuotesUpdatedUtc || bootstrap?.bars_updated_utc || bootstrap?.generated_utc)}
              {typeof vix === 'number' ? ` · VIX ${vix.toFixed(1)}` : ''}
              {typeof fng?.value === 'number' ? ` · F&G ${fng.value}/100` : ''}
            </span>
            {onRefreshLiveQuotes && (
              <button
                type="button"
                disabled={refreshingQuotes}
                onClick={onRefreshLiveQuotes}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3 w-3 ${refreshingQuotes ? 'animate-spin' : ''}`} />
                รีเฟรชราคาสด
              </button>
            )}
          </div>
        </div>

        <p className="mt-2.5 max-w-4xl text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {marketStoryTh}
        </p>

        {/* 5-Asset Key Live Prices Strip (Pure Data Display, No Cross-Room Jumps) */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-lg bg-slate-50/70 p-2.5 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400">
              <span>Bitcoin (BTC)</span>
              <FreshnessLabel freshness={btc?.freshness} />
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100 sm:text-lg">
              {btc?.price ? formatCurrencyFromUsd(btc.price, currency, usdThb, 0) : '—'}
            </div>
            <div
              className={`font-mono text-xs tabular-nums ${
                (btc?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(btc?.chg_pct)} (24 ชม.)
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/70 p-2.5 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400">
              <span>Ethereum (ETH)</span>
              <FreshnessLabel freshness={eth?.freshness} />
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100 sm:text-lg">
              {eth?.price ? formatCurrencyFromUsd(eth.price, currency, usdThb, 0) : '—'}
            </div>
            <div
              className={`font-mono text-xs tabular-nums ${
                (eth?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(eth?.chg_pct)} (24 ชม.)
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/70 p-2.5 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400">
              <span>ทองไทย 96.5%</span>
              <FreshnessLabel freshness={gold?.freshness} />
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100 sm:text-lg">
              {currency === 'THB' && gold965Thb > 0
                ? `฿${gold965Thb.toLocaleString('th-TH')}`
                : fmtUsd(gold?.price, 0)}
            </div>
            <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Spot {fmtUsd(gold?.price, 0)} · {usdThb.toFixed(2)} บ./$
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/70 p-2.5 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400">
              <span>หุ้นสหรัฐฯ (SPY)</span>
              <FreshnessLabel freshness={spy?.freshness} />
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100 sm:text-lg">
              {spy?.price ? formatCurrencyFromUsd(spy.price, currency, usdThb, 2) : '—'}
            </div>
            <div
              className={`font-mono text-xs tabular-nums ${
                (spy?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(spy?.chg_pct)}
            </div>
          </div>

          <div className="col-span-2 rounded-lg bg-slate-50/70 p-2.5 dark:bg-slate-950/50 sm:col-span-1">
            <div className="flex items-center justify-between gap-1 text-xs text-slate-500 dark:text-slate-400">
              <span>ดัชนีหุ้นไทย (SET)</span>
              <FreshnessLabel freshness={setTh?.freshness} />
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100 sm:text-lg">
              {setTh?.price ? setTh.price.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}
            </div>
            <div
              className={`font-mono text-xs tabular-nums ${
                (setTh?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(setTh?.chg_pct)} · พอร์ตจำลอง {paper ? formatCurrencyFromUsd(paper.equityUsd, currency, usdThb, 0) : '—'}
            </div>
          </div>
        </div>

        {/* Collapsible Honest Pros vs Cons Today */}
        <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setProsConsOpen((v) => !v)}
            aria-expanded={prosConsOpen}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
          >
            {prosConsOpen ? (
              <>
                ซ่อนสรุปข้อดี-ข้อเสีย &amp; จุดระวังวันนี้
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                เปิดอ่านสรุปข้อดี-ข้อเสีย &amp; จุดระวังวันนี้ ({dailyProsCons.pros.length + dailyProsCons.cons.length} ข้อ)
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>

          {prosConsOpen && (
            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <TrendingUp className="h-3.5 w-3.5" />
                  ข้อดี &amp; โอกาสที่หนุนตลาดวันนี้
                </div>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {dailyProsCons.pros.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                  <TrendingDown className="h-3.5 w-3.5" />
                  ข้อเสีย &amp; กับดักที่ต้องระวังวันนี้
                </div>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {dailyProsCons.cons.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 1B. COMPACT 4-STAGE READINESS & CORE ENGINES STRIP */}
      <section
        aria-label="สรุป Core Engine A/B และความพร้อม 4 ขั้นตอน"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 dark:border-sky-900/60 dark:bg-sky-950/30"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-600 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
            <ShieldCheck className="h-3.5 w-3.5" />
            Stage {readiness.currentStage}/4
          </span>
          <span className="text-slate-800 dark:text-slate-100">
            <strong>Engine A:</strong>{' '}
            {coreEngines?.engine_a?.stage1_gates?.stage1_passed ? 'Stage 1 ผ่าน 5/5' : 'Stage 1 รอตรวจ'}{' '}
            · <span className="font-mono">{coreEngines?.engine_a?.live_signals?.regime || 'UNKNOWN'}</span>
            {coreEngines?.engine_a?.backtest_2x?.sharpe !== undefined && (
              <> · 2× Sh <span className="font-mono">{coreEngines.engine_a.backtest_2x.sharpe}</span></>
            )}
          </span>
          {coreEngines?.engine_b?.best_opportunity && (
            <span className="text-slate-600 dark:text-slate-300">
              <strong>Carry:</strong>{' '}
              <span className="font-mono">
                {coreEngines.engine_b.best_opportunity.symbol} {coreEngines.engine_b.best_opportunity.gross_ann_yield_pct.toFixed(1)}%/ปี
              </span>{' '}
              ({coreEngines.engine_b.scanner_status})
            </span>
          )}
        </div>
        {onOpenReadiness && (
          <button
            type="button"
            onClick={onOpenReadiness}
            className="inline-flex min-h-[34px] items-center rounded-lg border border-sky-300 bg-white px-3 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300 dark:hover:bg-sky-950"
          >
            ดูบอร์ด 4-Stage &amp; Engine A/B
          </button>
        )}
      </section>

      {/* 2. DATA INTEGRITY WATCHDOG (Live Self-Audit Strip) */}
      {integrity && (
        <section
          aria-label="ตรวจสอบความสมบูรณ์ของข้อมูล"
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2
                className={`h-4 w-4 ${
                  integrity.overallStatus === 'HEALTHY' || (integrity.overallStatus as string) === 'PASS'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Data Integrity Watchdog · ตรวจความถูกต้องข้อมูลสดและเกราะป้องกัน Bias
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              LIVE {integrity.liveQuotesCount}/{integrity.quotesCount} · DELAYED {integrity.delayedQuotesCount} · CACHE {integrity.cacheQuotesCount}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {integrity.checks.map((chk) => (
              <div
                key={chk.id}
                className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{chk.labelTh}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      chk.ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {chk.ok ? 'ผ่าน' : 'เฝ้าระวัง'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {chk.detailTh}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. UNIFIED INTELLIGENCE HUB: News, Conflicts, Domino/Calendar & Dip-or-Wait */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ศูนย์ข่าว · เหตุการณ์ &amp; จังหวะตลาดรวม
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {newsReport?.dailyDiffSummaryTh ||
                'รวมข่าวมีฤทธิ์คงเหลือ ข่าวชนกัน ปฏิทิน 48 ชม. และคะแนนจังหวะช้อนในจุดเดียว'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="ศูนย์ข่าวและเหตุการณ์รวม"
            className="no-scrollbar flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950 md:w-fit"
          >
            {(
              [
                {
                  id: 'news_overhang',
                  label: `ข่าวมีผล (${(newsReport?.lingeringOverhangCount ?? 0) + (newsReport?.breakingCount ?? 0)})`,
                },
                {
                  id: 'conflicts',
                  label: `ข่าวชนกัน (${conflicts.length})`,
                },
                {
                  id: 'domino_calendar',
                  label: `โดมิโน & ปฏิทิน 48 ชม. (${Math.max(newsReport?.upcoming48h.length ?? 0, macroCalendar.length)})`,
                },
                {
                  id: 'dip_smart_money',
                  label: 'ช้อนหรือรอ & รายใหญ่',
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={intelTab === tab.id}
                onClick={() => setIntelTab(tab.id)}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-md px-3 text-xs font-medium transition ${
                  intelTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab 1: News Half-Life & Overhang */}
        {intelTab === 'news_overhang' && (
          <div className="mt-4">
            {newsReport ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'lingering', label: `ข่าวเก่าที่ยังมีผล (${newsReport.lingeringOverhangCount})` },
                        {
                          id: 'breaking',
                          label: `ข่าวสด & กำลังมีผล (${newsReport.breakingCount + newsReport.activeCount})`,
                        },
                        {
                          id: 'expired',
                          label: `ซึมซับ/หมดฤทธิ์ (${newsReport.pricedInCount + newsReport.expiredCount})`,
                        },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setNewsSubStage(st.id)}
                        className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition ${
                          newsSubStage === st.id
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                  {newsReport.liveFeedsCount > 0 && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      เชื่อมฟีดข่าวสด {newsReport.liveFeedsCount} แหล่ง
                    </span>
                  )}
                </div>

                <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                  {(showAllNews ? displayedNews : displayedNews.slice(0, 6)).map((n) => (
                    <article key={n.id} className="py-3 text-xs first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span
                            className={`font-semibold ${
                              n.stage === 'BREAKING'
                                ? 'text-sky-600 dark:text-sky-400'
                                : n.stage === 'LINGERING'
                                ? 'text-amber-700 dark:text-amber-400'
                                : n.stage === 'EXPIRED'
                                ? 'text-slate-500'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {n.stageLabelTh}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-400">{n.categoryLabelTh}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {n.source} (ระดับ {n.tier})
                          </span>
                        </div>

                        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">
                            อายุ {n.ageHours >= 24 ? `${Math.round(n.ageHours / 24)} วัน` : `${Math.round(n.ageHours)} ชม.`}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            ฤทธิ์ {n.remainingImpactPct}%
                          </span>
                        </div>
                      </div>

                      <div className="mt-1 flex items-start justify-between gap-3">
                        <h3 className="text-xs font-semibold leading-relaxed text-slate-900 dark:text-slate-100">
                          {n.title}
                        </h3>
                        {n.link && (
                          <a
                            href={n.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-xs text-sky-600 hover:underline dark:text-sky-400"
                          >
                            ต้นฉบับ
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <div className="mt-1.5 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            n.remainingImpactPct >= 60
                              ? 'bg-amber-500 dark:bg-amber-400'
                              : n.remainingImpactPct >= 30
                              ? 'bg-sky-500 dark:bg-sky-400'
                              : 'bg-slate-400 dark:bg-slate-600'
                          }`}
                          style={{ width: `${Math.max(4, n.remainingImpactPct)}%` }}
                        />
                      </div>

                      <div className="mt-2 grid grid-cols-1 gap-1.5 text-xs text-slate-600 dark:text-slate-400 sm:grid-cols-2">
                        <div>
                          <strong className="text-slate-800 dark:text-slate-200">
                            ผลกระทบ ({n.affectedAssets.join(', ')}):
                          </strong>{' '}
                          {n.causeEffectTh}
                        </div>
                        <div>
                          <strong className="text-slate-800 dark:text-slate-200">จุดจบข่าว:</strong>{' '}
                          {n.invalidationTriggerTh}
                        </div>
                      </div>
                    </article>
                  ))}
                  {displayedNews.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      ไม่มีข่าวในกลุ่มสถานะนี้ — ระบบกำลังซิงก์ฟีดข่าวสดจากแหล่งข่าวตามรอบอัตโนมัติ
                    </div>
                  )}
                </div>

                {displayedNews.length > 6 && (
                  <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setShowAllNews((v) => !v)}
                      className="min-h-[36px] text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                    >
                      {showAllNews ? 'ย่อเหลือ 6 รายการ' : `แสดงทั้งหมด (${displayedNews.length} รายการ)`}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                กำลังประมวลผลข่าวสด...
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Conflict Radar & Source Accuracy Leaderboard */}
        {intelTab === 'conflicts' && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Scale className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>เทียบงบ/ข้อมูลทางการ (Tier 1–2) ปะทะ ข่าวลือโซเชียล (Tier 3–4)</span>
              </div>
            </div>

            {conflicts.length > 0 ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {conflicts.slice(0, 4).map((c, idx) => (
                  <article key={idx} className="py-3 first:pt-0 last:pb-0">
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
                    <div className="mt-2 grid grid-cols-1 gap-3 text-xs leading-relaxed md:grid-cols-2">
                      <p className="text-slate-700 dark:text-slate-300">{c.official_tier12_side_th}</p>
                      <p className="text-slate-600 dark:text-slate-400">{c.rumor_tier34_side_th}</p>
                    </div>
                    <p className="mt-2 text-xs font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      {c.verdict_th}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                ยังไม่พบประเด็นข่าวขัดแย้งรุนแรงในรอบนี้
              </p>
            )}

            {sourceLeaderboard.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowLeaderboard((v) => !v)}
                  aria-expanded={showLeaderboard}
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                >
                  {showLeaderboard
                    ? 'ซ่อนตารางความแม่นยำแหล่งข่าว & คนดัง'
                    : `เปิดดูตารางความแม่นยำแหล่งข่าว (${sourceLeaderboard.length} แหล่ง)`}
                  {showLeaderboard ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>

                {showLeaderboard && (
                  <div className="mt-3 max-w-full overflow-x-auto">
                    {!sourceLeaderboard.some((s) => (s.n_graded_1d ?? 0) > 0) && (
                      <div className="mb-3 rounded-lg bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                        กำลังรอครบ 24 ชั่วโมงแรกหลังบันทึกข่าว เพื่อคำนวณ % ความแม่นยำจริง (ยังไม่แสดงคะแนนเดาสุ่ม)
                      </div>
                    )}
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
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
                            <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {src.source_name}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {src.n_claims ?? 0} ({src.n_graded_1d ?? 0})
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {typeof src.hit_rate_1d_pct === 'number'
                                ? `${src.hit_rate_1d_pct.toFixed(0)}%`
                                : 'รอเก็บครบ'}
                            </td>
                            <td
                              className={`px-2 py-2 text-right font-mono tabular-nums ${
                                typeof src.avg_move_1d_pct !== 'number'
                                  ? 'text-slate-400'
                                  : src.avg_move_1d_pct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {typeof src.avg_move_1d_pct === 'number'
                                ? fmtPct(src.avg_move_1d_pct)
                                : '—'}
                            </td>
                            <td className="pl-2 py-2 text-slate-600 dark:text-slate-300">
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
          </div>
        )}

        {/* Tab 3: Unified Domino Cause-Effect Chains + Single Canonical 48H Calendar + Stablecoin Peg */}
        {intelTab === 'domino_calendar' && (
          <div className="mt-4 space-y-5">
            {newsReport && newsReport.dominoChains.length > 0 && (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {newsReport.dominoChains.map((dom) => (
                  <div
                    key={dom.id}
                    className="rounded-lg bg-slate-50/90 p-3.5 text-xs dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        <GitBranch className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                        {dom.triggerTh}
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                        แรงสะเทือน {dom.strengthPct}%
                      </span>
                    </div>
                    <div className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <div>
                        <strong>ชั้นที่ 1:</strong> {dom.firstOrderTh}
                      </div>
                      <div>
                        <strong>ชั้นที่ 2:</strong> {dom.secondOrderTh}
                      </div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        สินทรัพย์เชื่อมโยง: {dom.affectedAssets.join(', ')}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 border-t border-slate-200 pt-4 dark:border-slate-800 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  ปฏิทินเหตุการณ์เศรษฐกิจแรง 48 ชม. &amp; เกราะพักบอท
                </div>
                <div className="mt-3 divide-y divide-slate-200 text-xs dark:divide-slate-800">
                  {(newsReport?.upcoming48h?.length ? newsReport.upcoming48h : []).map((ev, i) => (
                    <div key={`u48_${i}`} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {ev.country ? `[${ev.country}] ` : ''}
                          {ev.title}
                        </span>
                        <span className="font-mono text-xs text-slate-500">
                          {ev.impact} · {ev.timeUtc}
                          {ev.blackoutMin ? ` · พักบอท ±${ev.blackoutMin}m` : ''}
                        </span>
                      </div>
                      {(ev.previous || ev.forecast) && (
                        <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                          เดิม: {ev.previous || '—'} · คาดการณ์: {ev.forecast || '—'}
                        </div>
                      )}
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {ev.preEventGuidanceTh}
                      </p>
                    </div>
                  ))}
                  {(!newsReport?.upcoming48h || newsReport.upcoming48h.length === 0) &&
                    macroCalendar.map((ev, i) => (
                      <div key={`mc_${i}`} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {ev.country} · {ev.event}
                          </div>
                          <div className="mt-0.5 text-slate-600 dark:text-slate-400">{ev.note}</div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                          <div
                            className={
                              ev.impact === 'HIGH'
                                ? 'font-semibold text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            {ev.impact === 'HIGH' ? 'แรงมาก' : 'ปานกลาง'}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            พักก่อน {ev.blackout_min} นาที
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div className="lg:col-span-4 lg:border-l lg:border-slate-200 lg:pl-5 dark:lg:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  เรดาร์ Stablecoin Peg
                </div>
                <div className="mt-3 divide-y divide-slate-200 text-xs dark:divide-slate-800">
                  {(newsReport?.stablecoinPegs || []).map((st) => (
                    <div key={st.symbol} className="py-2">
                      <div className="flex items-center justify-between font-mono tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {st.symbol}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          ${st.priceUsd.toFixed(4)}
                        </span>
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
                      {st.sourceNote && (
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {st.sourceNote}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Dip-or-Wait Cause/Effect + Smart Money Positioning */}
        {intelTab === 'dip_smart_money' && (
          <div className="mt-4 space-y-5">
            {causeAssets.length > 0 && (
              <>
                <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-3 dark:border-slate-800">
                  {causeAssets.map((sym) => {
                    const aItem = attribution?.by_asset?.[sym];
                    const dItem = catalysts?.dip_or_wait?.[sym];
                    const chg = aItem?.ret_24h_pct ?? dItem?.ret_24h_pct;
                    const active = sym === activeCauseKey;
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setSelectedCauseAsset(sym)}
                        className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md px-3 font-mono text-xs font-medium transition ${
                          active
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                            : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>{sym}</span>
                        {typeof chg === 'number' && (
                          <span
                            className={
                              active
                                ? 'opacity-80'
                                : chg >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {chg >= 0 ? '+' : ''}
                            {chg.toFixed(1)}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-7">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                          {activeCauseKey}
                        </span>
                        {activeAttr?.quadrant_th && (
                          <span className="text-xs font-medium text-sky-700 dark:text-sky-400">
                            · {activeAttr.quadrant_th}
                          </span>
                        )}
                      </div>
                      {typeof activeAttr?.confidence_pct === 'number' && (
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          ความมั่นใจสาเหตุ {activeAttr.confidence_pct}%
                        </span>
                      )}
                    </div>

                    {activeAttr?.what_happened_th && (
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          เกิดอะไรขึ้น (What Happened)
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                          {activeAttr.what_happened_th}
                        </p>
                      </div>
                    )}

                    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        สาเหตุหลัก (Why It Moved)
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                        {activeAttr?.why_th || activeDip?.why_moved_th || 'ยังไม่มีปัจจัยข่าวเฉพาะตัวที่ชัดเจน'}
                      </p>
                    </div>

                    {activeAttr?.bot_impact_th && (
                      <div className="rounded-lg bg-sky-50/60 p-3 dark:bg-sky-950/30">
                        <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                          ผลกระทบต่อระบบ &amp; วิธีรับมือ
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                          {activeAttr.bot_impact_th}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-950/60 lg:col-span-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        ตัวชี้วัด &ldquo;ช้อนหรือรอ&rdquo; (Dip-or-Wait)
                      </span>
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${
                          (activeDip?.dip_score ?? 50) >= 65
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : (activeDip?.dip_score ?? 50) <= 35
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {activeDip?.dip_score !== undefined ? `${activeDip.dip_score}/100` : '—'}
                      </span>
                    </div>

                    {activeDip ? (
                      <div className="mt-2.5 space-y-2 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          คำตัดสิน: {activeDip.label_th || activeDip.action || 'รอดูจังหวะ'}
                        </div>
                        {activeDip.rumor_check_th && (
                          <div className="text-slate-600 dark:text-slate-300">
                            เช็กข่าวลือ: {activeDip.rumor_check_th}
                          </div>
                        )}
                        {activeDip.reasons_th && activeDip.reasons_th.length > 0 && (
                          <ul className="space-y-1 border-t border-slate-200 pt-2 text-slate-700 dark:border-slate-800 dark:text-slate-300">
                            {activeDip.reasons_th.slice(0, 4).map((reason, idx) => (
                              <li key={idx}>• {reason}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        สินทรัพย์นี้ยังไม่พบจังหวะช้อนหรือตัวเร่งผิดปกติในรอบ 24 ชม.
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* Smart Money & Contrarian Positioning */}
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Radar className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  เรดาร์รายใหญ่ &amp; อารมณ์สุดโต่ง (Funding · Options IV · CFTC COT)
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  SEC Form 4: {secForm4Count} ฉบับ
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950/60">
                  <div className="text-slate-500 dark:text-slate-400">BTC Funding Rate (ต่อปี)</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {typeof btcFunding === 'number'
                      ? `${btcFunding >= 0 ? '+' : ''}${btcFunding.toFixed(1)}%`
                      : '—'}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {typeof btcFunding === 'number' && btcFunding > 15
                      ? 'ฝั่ง Long จ่ายแพง เสี่ยงโดนตบ'
                      : typeof btcFunding === 'number' && btcFunding < 0
                      ? 'ฝั่ง Short แน่น เสี่ยง Squeeze'
                      : 'ต้นทุนฟิวเจอร์สสมดุล'}
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950/60">
                  <div className="text-slate-500 dark:text-slate-400">Options IV (BTC / ETH) &amp; GEX</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {btcIv?.atm_iv_pct ? `${btcIv.atm_iv_pct.toFixed(1)}%` : '—'} /{' '}
                    {ethIv?.atm_iv_pct ? `${ethIv.atm_iv_pct.toFixed(1)}%` : '—'}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    GEX: {gexRegime || '—'} · Skew{' '}
                    {btcIv?.skew_25d_rr !== undefined
                      ? `${btcIv.skew_25d_rr > 0 ? '+' : ''}${btcIv.skew_25d_rr}`
                      : '—'}
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950/60">
                  <div className="text-slate-500 dark:text-slate-400">CFTC COT สัญญาณแน่นผิดปกติ</div>
                  {cotExtremes.length > 0 ? (
                    <div className="mt-1 space-y-1 font-mono tabular-nums">
                      {cotExtremes.slice(0, 3).map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {item.instrument}
                          </span>
                          <span
                            className={
                              item.side === 'crowded_short'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {item.side === 'crowded_short' ? 'Short แน่น' : 'Long แน่น'} · P
                            {Math.round(item.noncomm_net_pct_oi_pct156 * 100)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-1 text-slate-500 dark:text-slate-400">
                      ไม่พบสถานะสุดโต่งในสัปดาห์นี้
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
