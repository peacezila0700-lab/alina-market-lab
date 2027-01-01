import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Brain,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Skull,
  XCircle,
} from 'lucide-react';
import {
  fetchAlertsStatus,
  fetchCron12hStatus,
  formatCurrencyFromUsd,
  formatThaiDateTime,
  resetPaperPortfolio,
  submitPaperOrder,
  testAlertChannels,
  togglePaperAutoPilot,
  triggerCron12h,
  triggerPaperAutoTick,
  triggerPaperKillSwitch,
  triggerPaperReconcile,
  updatePaperLimits,
  type AlertsStatusResponse,
  type CoreEnginesData,
  type Cron12hStatusResponse,
  type DisplayCurrency,
  type HomeBootstrapData,
  type PaperStatusResponse,
} from '../lib/apiClient';
import type { OmegaMlState } from '../lib/omegaEngine';
import { evaluateFourStageReadiness } from '../lib/readinessEngine';
import { DecisionBiasJournalPanel } from './DecisionBiasJournalPanel';
import { ReadinessBoardPanel } from './ReadinessBoardPanel';

interface PaperDeskViewProps {
  paper: PaperStatusResponse | null;
  bootstrap: HomeBootstrapData | null;
  coreEngines?: CoreEnginesData | null;
  omega?: OmegaMlState | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  initialInnerTab?: 'desk' | 'readiness' | 'journal';
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type AutoStrategyType = NonNullable<PaperStatusResponse['autoPilot']>['strategy'];

const STRATEGY_LABELS: Array<{ id: AutoStrategyType; label: string }> = [
  { id: 'core_engine_a_trend_vol', label: 'Core Engine A (Trend + Vol Target + Rotation)' },
  { id: 'balanced_momentum', label: 'Balanced Momentum (สมดุลตามเทรนด์)' },
  { id: 'dual_momentum_gem', label: 'Dual Momentum GEM (หนีลงเงินสดเมื่อตลาดหมี)' },
  { id: 'cta_long_short', label: 'CTA Long/Short (ตามเทรนด์ทั้งขาขึ้นและชอร์ตขาลง)' },
  { id: 'trend_breakout', label: 'Trend Breakout (ไล่เบรกเอาต์)' },
  { id: 'defensive_mean_revert', label: 'Defensive Mean-Revert (ช้อนสวนตอนลงลึก)' },
  { id: 'balanced_momentum_fallback', label: 'Balanced Momentum (Fallback ไม่มีข้อมูล D1)' },
];

export const PaperDeskView: React.FC<PaperDeskViewProps> = ({
  paper,
  bootstrap,
  coreEngines = null,
  omega = null,
  currency = 'THB',
  usdThb = 33.86,
  initialInnerTab = 'desk',
  onRefreshAll,
  onNotify,
}) => {
  const [innerTab, setInnerTab] = useState<'desk' | 'readiness' | 'journal'>(initialInnerTab);
  useEffect(() => {
    setInnerTab(initialInnerTab);
  }, [initialInnerTab]);
  const [orderSym, setOrderSym] = useState('BTC');
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderQty, setOrderQty] = useState('0.05');
  const [orderVenue, setOrderVenue] = useState<'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper'>('local_paper');
  const [orderStopPct, setOrderStopPct] = useState<number>(2.2);
  const readiness = React.useMemo(
    () => evaluateFourStageReadiness(coreEngines, paper, omega),
    [coreEngines, paper, omega]
  );
  const [busyPaper, setBusyPaper] = useState(false);
  const [busy12h, setBusy12h] = useState(false);
  const [busyAlert, setBusyAlert] = useState(false);
  const [cronStatus, setCronStatus] = useState<Cron12hStatusResponse | null>(null);
  const [alertsStatus, setAlertsStatus] = useState<AlertsStatusResponse | null>(null);
  const [killConfirmStep, setKillConfirmStep] = useState(false);
  const [resetConfirmStep, setResetConfirmStep] = useState(false);
  const [editingLimits, setEditingLimits] = useState(false);
  const [limOrderUsdStr, setLimOrderUsdStr] = useState<string>(String(paper?.limits.maxOrderUsd ?? 10000));
  const [limDailyLossStr, setLimDailyLossStr] = useState<string>(String(paper?.limits.maxDailyLossPct ?? 3));
  const [limWeightPctStr, setLimWeightPctStr] = useState<string>(String(paper?.limits.maxAssetWeightPct ?? 35));

  const loadAuxTelemetry = useCallback(async () => {
    const [cRes, aRes] = await Promise.all([fetchCron12hStatus(), fetchAlertsStatus()]);
    if (cRes) setCronStatus(cRes);
    if (aRes) setAlertsStatus(aRes);
  }, []);

  useEffect(() => {
    void loadAuxTelemetry();
  }, [loadAuxTelemetry]);

  React.useEffect(() => {
    if (paper?.limits && !editingLimits) {
      setLimOrderUsdStr(String(paper.limits.maxOrderUsd));
      setLimDailyLossStr(String(paper.limits.maxDailyLossPct));
      setLimWeightPctStr(String(paper.limits.maxAssetWeightPct));
    }
  }, [paper?.limits, editingLimits]);

  async function handlePaperOrder(isOversizedTest = false) {
    const livePx = bootstrap?.quotes?.[orderSym]?.price;
    if (!livePx || !Number.isFinite(livePx) || livePx <= 0) {
      onNotify(`ยังไม่มีราคาตลาดล่าสุดสำหรับ ${orderSym}`, 'error');
      return;
    }
    const qty = isOversizedTest ? Number((50000 / livePx).toFixed(4)) : Number(orderQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      onNotify('กรุณาระบุจำนวนหน่วยที่มากกว่า 0', 'error');
      return;
    }
    setBusyPaper(true);
    try {
      const res = await submitPaperOrder({
        symbol: orderSym,
        side: isOversizedTest ? 'BUY' : orderSide,
        qty,
        price: livePx,
        venue: orderVenue,
        stopLossPct: orderStopPct,
      });
      await onRefreshAll();
      if (res.ok) {
        onNotify(
          `จับคู่คำสั่งจำลอง ${isOversizedTest ? 'BUY' : orderSide} ${qty} ${orderSym} @ $${res.fillPrice} (SL -${orderStopPct}%) เรียบร้อย`,
          'success'
        );
      } else {
        onNotify(
          `Risk Gate บล็อกคำสั่งปลอดภัย: ${(res.reasons || [res.error || 'คำสั่งไม่ผ่านเกณฑ์']).join(' · ')}`,
          isOversizedTest ? 'info' : 'error'
        );
      }
    } catch {
      onNotify('ส่งคำสั่งจำลองไม่สำเร็จ', 'error');
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleAutoTick() {
    setBusyPaper(true);
    try {
      const res = await triggerPaperAutoTick();
      await onRefreshAll();
      onNotify(res.note || 'สแกนพอร์ตจำลองอัตโนมัติเสร็จแล้ว', res.ok === false ? 'error' : 'success');
    } catch {
      onNotify('ไม่สามารถสแกนตลาดพอร์ตจำลองได้ชั่วคราว', 'error');
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleReconcile() {
    setBusyPaper(true);
    try {
      const res = await triggerPaperReconcile();
      await onRefreshAll();
      onNotify(
        res.clean ? 'ตรวจยอดคงเหลือพอร์ตตรงกัน 100% (Reconcile MATCH)' : 'พบส่วนต่างพอร์ต กรุณาตรวจ Audit Trail',
        res.clean ? 'success' : 'error'
      );
    } catch {
      onNotify('ไม่สามารถตรวจยอดคงเหลือพอร์ตได้ชั่วคราว', 'error');
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleKillSwitch(activate: boolean) {
    setBusyPaper(true);
    try {
      await triggerPaperKillSwitch(activate);
      setKillConfirmStep(false);
      await onRefreshAll();
      onNotify(
        activate
          ? 'เปิด Kill-Switch ฉุกเฉิน: ปิดโพซิชันจำลองและล็อกการออกไม้ใหม่ทั้งหมดแล้ว'
          : 'ปลดล็อก Kill-Switch แล้ว พอร์ตจำลองกลับมาทำงานภายใต้เพดานเสี่ยงปกติ',
        activate ? 'error' : 'success'
      );
    } catch {
      onNotify('ไม่สามารถเปลี่ยนสถานะ Kill-Switch ได้ชั่วคราว', 'error');
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleResetPaper() {
    setBusyPaper(true);
    try {
      await resetPaperPortfolio();
      setResetConfirmStep(false);
      await onRefreshAll();
      onNotify('รีเซ็ตพอร์ตจำลองกลับเป็นเงินต้น $100,000.00 แล้ว', 'info');
    } catch {
      onNotify('ไม่สามารถรีเซ็ตพอร์ตจำลองได้ชั่วคราว', 'error');
    } finally {
      setBusyPaper(false);
    }
  }

  async function handleRun12hCycle() {
    if (busy12h) return;
    setBusy12h(true);
    try {
      const res = await triggerCron12h();
      await Promise.all([onRefreshAll(), loadAuxTelemetry()]);
      if (res.ok && res.entry) {
        onNotify(res.entry.summaryTh, 'success');
      } else {
        onNotify(res.error || 'ไม่สามารถรันรอบ 12 ชม. ได้ชั่วคราว', 'error');
      }
    } finally {
      setBusy12h(false);
    }
  }

  async function handleTestAlerts() {
    if (busyAlert) return;
    setBusyAlert(true);
    try {
      const res = await testAlertChannels();
      await loadAuxTelemetry();
      if (res.ok) {
        onNotify('ส่งทดสอบ Alert ไปยัง Telegram / Discord สำเร็จแล้ว', 'success');
      } else {
        onNotify(res.error || 'ยังไม่ได้ตั้งค่า Telegram/Discord Secrets บนเซิร์ฟเวอร์', 'info');
      }
    } finally {
      setBusyAlert(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
            พอร์ตจำลองอัตโนมัติ 24/7 &amp; สมุดจดอคติ Pre-Mortem
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ซ้อมรันกลยุทธ์บอทแบบ Paper Trading ครบทั้ง Momentum, Dual Momentum GEM และ CTA Long/Short ภายใต้ Risk Gate &amp; Kill-Switch จริง
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setInnerTab('desk')}
            className={`min-h-[34px] rounded-md px-3 font-medium transition ${
              innerTab === 'desk'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            พอร์ตจำลอง 24/7 (Auto-Pilot)
          </button>
          <button
            type="button"
            onClick={() => setInnerTab('readiness')}
            className={`min-h-[34px] rounded-md px-3 font-medium transition ${
              innerTab === 'readiness'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            4-Stage Readiness &amp; Core Engines
          </button>
          <button
            type="button"
            onClick={() => setInnerTab('journal')}
            className={`min-h-[34px] rounded-md px-3 font-medium transition ${
              innerTab === 'journal'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            สมุด Pre-Mortem &amp; จับอคติ
          </button>
        </div>
      </div>

      {innerTab === 'journal' ? (
        <DecisionBiasJournalPanel paperAuditTrail={paper?.auditTrail || []} onNotify={onNotify} />
      ) : innerTab === 'readiness' ? (
        <ReadinessBoardPanel
          coreEngines={coreEngines}
          paper={paper}
          omega={omega}
          currency={currency}
          usdThb={usdThb}
          onNotify={onNotify}
        />
      ) : (
        <div className="space-y-5">
          {/* Compact 4-Stage Readiness Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs dark:border-sky-900/70 dark:bg-sky-950/30">
            <div className="text-sky-900 dark:text-sky-200">
              <strong>Stage {readiness.currentStage}/4:</strong> {readiness.overallVerdictTh}
            </div>
            <button
              type="button"
              onClick={() => setInnerTab('readiness')}
              className="inline-flex min-h-[32px] items-center rounded-lg bg-sky-600 px-3 text-[11px] font-semibold text-white hover:bg-sky-700"
            >
              เปิดบอร์ด 4-Stage &amp; Engine A/B
            </button>
          </div>

          {/* 1. Paper Portfolio KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">มูลค่าพอร์ตจำลอง (Equity)</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {paper ? formatCurrencyFromUsd(paper.equityUsd, currency, usdThb, 0) : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                ใช้ซื้อได้ {paper ? formatCurrencyFromUsd(paper.spendableCashUsd ?? paper.cashUsd, currency, usdThb, 0) : '—'}
                {(paper?.lockedShortCollateralUsd ?? 0) > 0 && (
                  <> · ค้ำ Short {formatCurrencyFromUsd(paper!.lockedShortCollateralUsd!, currency, usdThb, 0)}</>
                )}
                {(paper?.accruedBorrowFeesUsd ?? 0) > 0 && (
                  <> · ดอกยืม -{formatCurrencyFromUsd(paper!.accruedBorrowFeesUsd!, currency, usdThb, 2)}</>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">กำไร/ขาดทุนยังไม่ปิด + วันนี้</div>
              <div
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                  (paper?.unrealizedPnlUsd ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {paper
                  ? `${paper.unrealizedPnlUsd >= 0 ? '+' : ''}${formatCurrencyFromUsd(paper.unrealizedPnlUsd, currency, usdThb, 2)}`
                  : '—'}
              </div>
              <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                ปิดแล้ววันนี้ {paper ? formatCurrencyFromUsd(paper.dailyRealizedPnlUsd, currency, usdThb, 2) : '—'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">สถานะ Auto-Pilot</div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {paper?.autoPilot.enabled ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    กำลังทำงานอัตโนมัติ
                  </>
                ) : (
                  <>
                    <Pause className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    พักชั่วคราว
                  </>
                )}
              </div>
              <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                สแกนแล้ว {paper?.autoPilot.ticksCompleted ?? 0} รอบ · ชนะ {paper?.autoPilot.wins ?? 0} / แพ้{' '}
                {paper?.autoPilot.losses ?? 0}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">Kill-Switch &amp; Risk Gate</div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
                {paper?.limits.killSwitchActive ? (
                  <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                    <Skull className="h-4 w-4" /> LOCKED
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" /> ป้องกันปกติ
                  </span>
                )}
              </div>
              <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                Max ${paper?.limits.maxOrderUsd.toLocaleString() ?? '15,000'} · Daily -{paper?.limits.maxDailyLossPct ?? 3}%
              </div>
            </div>
          </div>

          {/* 1B. Paper Portfolio Equity Curve SVG */}
          {paper?.equityHistory && paper.equityHistory.length >= 2 && (() => {
            const pts = paper.equityHistory.slice(-120);
            const vals = pts.map((p) => p.equityUsd);
            const minV = Math.min(...vals, 100_000) * 0.995;
            const maxV = Math.max(...vals, 100_000) * 1.005;
            const span = Math.max(100, maxV - minV);
            const w = 680;
            const h = 135;
            const padL = 70;
            const padR = 14;
            const padT = 14;
            const padB = 22;
            const innerW = w - padL - padR;
            const innerH = h - padT - padB;
            const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
            const toY = (v: number) => padT + ((maxV - v) / span) * innerH;
            const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.equityUsd).toFixed(1)}`).join(' ');
            const baseY = toY(100_000);
            const isUp = vals[vals.length - 1] >= 100_000;
            return (
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    กราฟมูลค่าพอร์ตจำลองตามเวลาจริง (Paper Equity Curve · {pts.length} จุด)
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    Peak {formatCurrencyFromUsd(paper.peakEquityUsd ?? paper.equityUsd, currency, usdThb, 0)}
                  </span>
                </div>
                <div className="mt-2 max-w-full overflow-x-auto">
                  <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full min-w-[320px]" role="img" aria-label="กราฟมูลค่าพอร์ตจำลอง">
                    <line x1={padL} y1={baseY} x2={w - padR} y2={baseY} stroke="currentColor" strokeDasharray="3 3" className="text-slate-300 dark:text-slate-700" />
                    {[maxV, minV].map((v, idx) => (
                      <text key={idx} x={padL - 8} y={toY(v) + 3.5} textAnchor="end" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                        {formatCurrencyFromUsd(v, currency, usdThb, 0)}
                      </text>
                    ))}
                    <path d={pathD} fill="none" strokeWidth={2.2} className={isUp ? 'stroke-emerald-600 dark:stroke-emerald-400' : 'stroke-rose-600 dark:stroke-rose-400'} />
                    <text x={padL} y={h - 5} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                      {formatThaiDateTime(pts[0]?.ts)}
                    </text>
                    <text x={w - padR} y={h - 5} textAnchor="end" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                      {formatThaiDateTime(pts[pts.length - 1]?.ts)}
                    </text>
                  </svg>
                </div>
              </section>
            );
          })()}

          {/* 2. Auto-Pilot Strategy & Risk Controls */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  กลยุทธ์บอทอัตโนมัติ (Paper Auto-Pilot)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {paper?.autoPilot.lastTickNote || 'พร้อมสแกนตลาดสาธารณะและออกคำสั่งตามเพดานเสี่ยง'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="เลือกกลยุทธ์ Auto-Pilot"
                  value={paper?.autoPilot.strategy || 'balanced_momentum'}
                  onChange={async (e) => {
                    const strat = e.target.value as AutoStrategyType;
                    await togglePaperAutoPilot({ strategy: strat });
                    await onRefreshAll();
                    onNotify(`เปลี่ยนกลยุทธ์ Auto-Pilot เป็น ${strat}`, 'success');
                  }}
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {STRATEGY_LABELS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={async () => {
                    await togglePaperAutoPilot({ enabled: !(paper?.autoPilot.enabled ?? true) });
                    await onRefreshAll();
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {paper?.autoPilot.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {paper?.autoPilot.enabled ? 'พักบอท' : 'เปิดบอท'}
                </button>

                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={() => void handleAutoTick()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busyPaper ? 'animate-spin' : ''}`} />
                  รันสแกนรอบนี้ทันที
                </button>
              </div>
            </div>

            {/* Limits & Kill-Switch Bar */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                {!editingLimits ? (
                  <>
                    <span className="text-slate-600 dark:text-slate-300">
                      เพดานไม้: <strong className="font-mono">${paper?.limits.maxOrderUsd.toLocaleString() ?? 15000}</strong> · ขาดทุนวันสูงสุด{' '}
                      <strong className="font-mono">{paper?.limits.maxDailyLossPct ?? 3}%</strong> · สัดส่วนสูงสุด/ตัว{' '}
                      <strong className="font-mono">{paper?.limits.maxAssetWeightPct ?? 25}%</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingLimits(true)}
                      className="text-sky-600 hover:underline dark:text-sky-400"
                    >
                      แก้ไขเพดาน
                    </button>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="number" value={limOrderUsdStr} onChange={(e) => setLimOrderUsdStr(e.target.value)} className="w-24 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950" aria-label="Max Order USD" />
                    <input type="number" step={0.5} value={limDailyLossStr} onChange={(e) => setLimDailyLossStr(e.target.value)} className="w-16 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950" aria-label="Max Daily Loss %" />
                    <input type="number" value={limWeightPctStr} onChange={(e) => setLimWeightPctStr(e.target.value)} className="w-16 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono dark:border-slate-700 dark:bg-slate-950" aria-label="Max Asset Weight %" />
                    <button
                      type="button"
                      onClick={async () => {
                        await updatePaperLimits({
                          maxOrderUsd: Number(limOrderUsdStr) || 10000,
                          maxDailyLossPct: Number(limDailyLossStr) || 3,
                          maxAssetWeightPct: Number(limWeightPctStr) || 25,
                        });
                        setEditingLimits(false);
                        await onRefreshAll();
                        onNotify('บันทึกเพดาน Risk Gate เรียบร้อย', 'success');
                      }}
                      className="rounded-md bg-slate-900 px-2.5 py-1 text-white dark:bg-sky-500 dark:text-slate-950"
                    >
                      บันทึก
                    </button>
                    <button type="button" onClick={() => setEditingLimits(false)} className="text-slate-500">ยกเลิก</button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={() => void handleReconcile()}
                  className="min-h-[34px] rounded-lg border border-slate-200 px-2.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Reconcile ยอด
                </button>
                {resetConfirmStep ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyPaper}
                      onClick={() => void handleResetPaper()}
                      className="min-h-[34px] rounded-lg bg-amber-600 px-3 font-medium text-white hover:bg-amber-700"
                    >
                      ยืนยันรีเซ็ตเป็น $100k
                    </button>
                    <button type="button" onClick={() => setResetConfirmStep(false)} className="text-slate-500">ยกเลิก</button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyPaper}
                    onClick={() => setResetConfirmStep(true)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> รีเซ็ต $100k
                  </button>
                )}
                {paper?.limits.killSwitchActive ? (
                  <button
                    type="button"
                    disabled={busyPaper}
                    onClick={() => void handleKillSwitch(false)}
                    className="min-h-[34px] rounded-lg bg-emerald-600 px-3 font-medium text-white hover:bg-emerald-700"
                  >
                    ปลดล็อก Kill-Switch
                  </button>
                ) : killConfirmStep ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyPaper}
                      onClick={() => void handleKillSwitch(true)}
                      className="min-h-[34px] rounded-lg bg-rose-600 px-3 font-medium text-white hover:bg-rose-700"
                    >
                      ยืนยันปิดทุกไม้ทันที
                    </button>
                    <button type="button" onClick={() => setKillConfirmStep(false)} className="text-slate-500">ยกเลิก</button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setKillConfirmStep(true)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-300 px-2.5 font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" /> Kill-Switch
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 3. Manual Order Ticket & Open Positions */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">ส่งคำสั่งจำลอง (Manual Paper Order)</h2>
              <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">สินทรัพย์</span>
                  <select value={orderSym} onChange={(e) => setOrderSym(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-950">
                    {['BTC', 'ETH', 'SOL', 'GOLD', 'SPY', 'QQQ', 'NVDA'].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ฝั่งคำสั่ง</span>
                  <select value={orderSide} onChange={(e) => setOrderSide(e.target.value as 'BUY' | 'SELL')} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-950">
                    <option value="BUY">BUY (ซื้อ / Long)</option>
                    <option value="SELL">SELL (ขาย / Short)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">จำนวน (Qty)</span>
                  <input type="text" value={orderQty} onChange={(e) => setOrderQty(e.target.value)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">Stop-Loss (%)</span>
                  <input type="number" step={0.5} value={orderStopPct} onChange={(e) => setOrderStopPct(Number(e.target.value) || 2.2)} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
                </label>
              </div>
              <label className="mt-2.5 block text-xs">
                <span className="text-slate-500 dark:text-slate-400">กระดานจำลอง</span>
                <select
                  value={orderVenue}
                  onChange={(e) => setOrderVenue(e.target.value as 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper')}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="local_paper">Local Paper OMS (Zero-Key · คิดค่าฟี + เงินค้ำ Short จริง)</option>
                  <option value="binance_testnet">
                    Binance Spot Testnet ({paper?.venues?.binance_testnet?.configured ? 'พร้อมเชื่อมต่อจริง' : 'ต้องตั้งคีย์บนเซิร์ฟเวอร์'})
                  </option>
                  <option value="okx_demo">
                    OKX Demo Trading ({paper?.venues?.okx_demo?.configured ? 'พร้อมเชื่อมต่อจริง' : 'ต้องตั้งคีย์บนเซิร์ฟเวอร์'})
                  </option>
                  <option value="alpaca_paper">
                    Alpaca Paper US ({paper?.venues?.alpaca_paper?.configured ? 'พร้อมเชื่อมต่อจริง' : 'ต้องตั้งคีย์บนเซิร์ฟเวอร์'})
                  </option>
                </select>
              </label>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={() => void handlePaperOrder(false)}
                  className="min-h-[38px] flex-1 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                >
                  ส่งคำสั่งเข้าพอร์ตจำลอง
                </button>
                <button
                  type="button"
                  disabled={busyPaper}
                  onClick={() => void handlePaperOrder(true)}
                  className="min-h-[38px] rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  ทดสอบบล็อกไม้ $50k
                </button>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                โพซิชันที่ถืออยู่ ({paper?.positions.length ?? 0}) &amp; บันทึก Audit Trail
              </h2>
              {paper?.positions.length ? (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-1.5 pr-2 font-medium">สินทรัพย์</th>
                        <th className="px-2 py-1.5 text-right font-medium">จำนวน</th>
                        <th className="px-2 py-1.5 text-right font-medium">ทุน / ราคาตลาด</th>
                        <th className="pl-2 py-1.5 text-right font-medium">กำไร/ขาดทุน</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {paper.positions.map((pos) => (
                        <tr key={pos.symbol}>
                          <td className="py-2 pr-2 font-mono font-semibold text-slate-900 dark:text-slate-100">{pos.symbol}</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums">{pos.qty}</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums">
                            ${pos.avgPrice.toLocaleString()} / ${pos.markPrice.toLocaleString()}
                          </td>
                          <td className={`pl-2 py-2 text-right font-mono font-semibold tabular-nums ${pos.unrealizedUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {pos.unrealizedUsd >= 0 ? '+' : ''}${pos.unrealizedUsd.toFixed(2)} ({pos.unrealizedPct >= 0 ? '+' : ''}{pos.unrealizedPct.toFixed(1)}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  ยังไม่มีโพซิชันค้าง — กด &ldquo;รันสแกนรอบนี้ทันที&rdquo; หรือส่งคำสั่งด้านซ้าย
                </p>
              )}

              <div className="mt-4 max-h-56 space-y-1.5 overflow-y-auto border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                {(paper?.auditTrail || []).slice(0, 12).map((evt) => (
                  <div key={evt.id} className="flex items-start justify-between gap-2 py-1">
                    <div className="flex items-start gap-1.5">
                      {evt.riskPassed ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                      )}
                      <span className="text-slate-700 dark:text-slate-300">{evt.summary}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">{formatThaiDateTime(evt.ts)}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* 4. Protection Plugins + CUSUM/HMM Vol-Targeting + Backtest vs Paper Drift Audit */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เกราะป้องกัน 4 ชั้น (Protection Plugins)
                </h3>
              </div>
              <div className="mt-3 space-y-2.5 text-xs">
                {(paper?.protections?.plugins || []).map((p) => (
                  <div key={p.plugin} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800/80">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{p.labelTh}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.detailTh}</div>
                    </div>
                    <span className={`shrink-0 font-mono text-[11px] font-semibold ${p.triggered ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {p.triggered ? 'BLOCK' : 'OK'}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  CUSUM Break · 3-State HMM &amp; Vol-Target
                </h3>
              </div>
              {paper?.cusumHmm ? (
                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="font-sans text-[11px] text-slate-500">สภาวะ HMM ล่าสุด</div>
                      <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">{paper.cusumHmm.hmmState}</div>
                      <div className="text-[11px] text-slate-500">
                        Bull {paper.cusumHmm.hmmProbabilitiesPct.calmBull}% · Bear {paper.cusumHmm.hmmProbabilitiesPct.crisisBear}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="font-sans text-[11px] text-slate-500">CUSUM &amp; Vol Scalar</div>
                      <div className="mt-0.5 font-semibold text-sky-600 dark:text-sky-400">
                        {paper.cusumHmm.volTargetScalar}× (Vol {paper.cusumHmm.realizedVolAnnPct}%)
                      </div>
                      <div className="text-[11px] text-slate-500">{paper.cusumHmm.cusumDirection} ({paper.cusumHmm.cusumScore})</div>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{paper.cusumHmm.summaryTh}</p>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">กำลังคำนวณ CUSUM/HMM...</p>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เทียบผล Paper vs Backtest (Drift Audit)
                </h3>
              </div>
              {paper?.driftAudit ? (
                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="font-sans text-[11px] text-slate-500">Paper vs OOS Return</div>
                      <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                        {paper.driftAudit.paperReturnPct}% vs {paper.driftAudit.backtestReturnPct}%
                      </div>
                      <div className="text-[11px] text-slate-500">Drift {paper.driftAudit.returnDriftPct}%</div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="font-sans text-[11px] text-slate-500">สถานะความตรง</div>
                      <div className={`mt-0.5 font-semibold ${paper.driftAudit.status === 'ALIGNED' ? 'text-emerald-600 dark:text-emerald-400' : paper.driftAudit.status === 'WATCH' ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {paper.driftAudit.status}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        DD -{paper.driftAudit.paperMaxDdPct}% / -{paper.driftAudit.backtestMaxDdPct}%
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{paper.driftAudit.summaryTh}</p>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">กำลังประเมิน Drift...</p>
              )}
            </section>
          </div>

          {/* 5. 12-Hour Autonomous Engine, Alert Delivery & FinMem Episodic Memory */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      ระบบอัตโนมัติ 12 ชั่วโมง (12h Cron &amp; Alerts)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      รอบถัดไป: {cronStatus?.nextCron12hUtc ? formatThaiDateTime(cronStatus.nextCron12hUtc) : '—'} · Telegram:{' '}
                      <strong className={alertsStatus?.telegramConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}>
                        {alertsStatus?.telegramConfigured ? 'พร้อม' : 'ยังไม่ตั้ง Key'}
                      </strong>{' '}
                      · Discord:{' '}
                      <strong className={alertsStatus?.discordConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}>
                        {alertsStatus?.discordConfigured ? 'พร้อม' : 'ยังไม่ตั้ง Key'}
                      </strong>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAlert}
                    onClick={() => void handleTestAlerts()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    {busyAlert ? 'กำลังส่ง...' : 'ทดสอบส่ง Alert'}
                  </button>
                  <button
                    type="button"
                    disabled={busy12h}
                    onClick={() => void handleRun12hCycle()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busy12h ? 'animate-spin' : ''}`} />
                    {busy12h ? 'กำลังรันรอบ 12 ชม...' : 'รันรอบ 12 ชม. ทันที'}
                  </button>
                </div>
              </div>

              <div className="mt-3 max-h-48 space-y-2 overflow-y-auto border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                {(cronStatus?.logs || []).length > 0 ? (
                  cronStatus!.logs.slice(0, 6).map((log) => (
                    <div key={log.runId} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-b-0 last:pb-0 dark:border-slate-800/70">
                      <span className="text-slate-700 dark:text-slate-300">{log.summaryTh}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">{formatThaiDateTime(log.ts)}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-500 dark:text-slate-400">
                    ยังไม่มีบันทึกรอบ 12 ชม. — กด &ldquo;รันรอบ 12 ชม. ทันที&rdquo; เพื่อทดสอบครบวงจร
                  </p>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ความจำ FinMem Episodic ({cronStatus?.finmemEpisodesCount ?? paper?.finmemEpisodes?.length ?? 0} เหตุการณ์)
                </h3>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                จับคู่สภาวะตลาดอดีตที่คล้ายตอนนี้มากที่สุด (VIX · Fear &amp; Greed · Drawdown) เพื่อเตือนก่อนออกไม้
              </p>

              <div className="mt-3 space-y-2.5 text-xs">
                {(paper?.similarEpisodes?.length ? paper.similarEpisodes : paper?.finmemEpisodes || []).slice(0, 4).map((ep) => (
                  <div key={ep.id} className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{ep.regimeCode}</span>
                      {'similarityPct' in ep && typeof ep.similarityPct === 'number' && (
                        <span className="text-sky-600 dark:text-sky-400">คล้าย {ep.similarityPct}%</span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-300">{ep.actionTakenTh}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {ep.outcomeSummaryTh} · VIX {ep.vix} · F&amp;G {ep.fearGreed}
                    </div>
                  </div>
                ))}
                {!paper?.similarEpisodes?.length && !paper?.finmemEpisodes?.length && (
                  <p className="text-slate-500 dark:text-slate-400">
                    ความจำจะบันทึกอัตโนมัติหลังจบรอบ 12 ชั่วโมงแรก
                  </p>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
