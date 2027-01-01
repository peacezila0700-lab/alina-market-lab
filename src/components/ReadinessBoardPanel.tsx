import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  TrendingUp,
} from 'lucide-react';
import {
  formatCurrencyFromUsd,
  type CoreEnginesData,
  type DisplayCurrency,
  type PaperStatusResponse,
} from '../lib/apiClient';
import type { OmegaMlState } from '../lib/omegaEngine';
import {
  evaluateFourStageReadiness,
  extractTradeJournal,
  type ReadinessStageCard,
} from '../lib/readinessEngine';

interface ReadinessBoardPanelProps {
  coreEngines: CoreEnginesData | null;
  paper: PaperStatusResponse | null;
  omega: OmegaMlState | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function resolveStrategyAssetUrl(relPath: string): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL || './';
  const norm = base.endsWith('/') ? base : `${base}/`;
  return `${norm}${relPath.replace(/^\/+/, '')}`;
}

function stageBadgeClasses(status: ReadinessStageCard['status']): string {
  if (status === 'PASSED') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
  }
  if (status === 'IN_PROGRESS') {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
  }
  return 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
}

function carryStatusBadge(status: string): string {
  if (status === 'ACTIONABLE_CARRY') {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
  }
  if (status === 'WATCH_LOW_YIELD') {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
  }
  return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300';
}

export const ReadinessBoardPanel: React.FC<ReadinessBoardPanelProps> = ({
  coreEngines,
  paper,
  omega,
  currency = 'THB',
  usdThb = 33.86,
  onNotify,
}) => {
  const report = useMemo(
    () => evaluateFourStageReadiness(coreEngines, paper, omega),
    [coreEngines, paper, omega]
  );
  const journalRows = useMemo(() => extractTradeJournal(paper).slice().reverse().slice(0, 15), [paper]);

  const ea = coreEngines?.engine_a;
  const eb = coreEngines?.engine_b;
  const bt1 = ea?.backtest_1x;
  const bt2 = ea?.backtest_2x;
  const wf = ea?.walk_forward;
  const pl = ea?.parameter_plateau;
  const live = ea?.live_signals;
  const liveAssets = Object.entries(live?.assets || {});

  const stages = [report.stage1, report.stage2, report.stage3, report.stage4];
  const cliPreviewCmd = 'python3 scripts/broker_execution_adapter.py --dry-run-from-engine-a --equity 1000';

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onNotify(`คัดลอก ${label} แล้ว`, 'success');
    } catch {
      onNotify('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคัดลอกจากกล่องข้อความ', 'info');
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Overall Verdict & 4-Stage Stepper */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              บอร์ดความพร้อม 4 ขั้นตอน (4-Stage Live Readiness Board)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{report.overallVerdictTh}</p>
          </div>
          <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
            Stage ปัจจุบัน: {report.currentStage}/4
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {stages.map((st) => (
            <div
              key={st.stage}
              className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{st.titleTh}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{st.subtitleTh}</div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${stageBadgeClasses(st.status)}`}
                >
                  {st.status === 'PASSED' ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : st.status === 'LOCKED' ? (
                    <Lock className="h-3 w-3" />
                  ) : (
                    <Activity className="h-3 w-3" />
                  )}
                  {st.statusLabelTh}
                </span>
              </div>

              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  <span>{st.progressLabelTh}</span>
                  <span>{st.progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      st.status === 'PASSED'
                        ? 'bg-emerald-500'
                        : st.status === 'IN_PROGRESS'
                          ? 'bg-amber-500'
                          : 'bg-slate-400 dark:bg-slate-600'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, st.progressPct))}%` }}
                  />
                </div>
              </div>

              <ul className="mt-3 space-y-1.5 text-[11px]">
                {st.checks.map((c) => (
                  <li key={c.id} className="flex items-start gap-1.5">
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Lock className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                    )}
                    <div className="min-w-0">
                      <div className="text-slate-700 dark:text-slate-200">{c.labelTh}</div>
                      <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{c.detailTh}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Core Engine A (Directional Core) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <TrendingUp className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              Core Engine A — Trend Following + Volatility Targeting + Rotation
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {ea?.stage1_gates?.verdict_th || 'รอข้อมูล core_engines.json จาก GitHub Actions'}
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${
              live?.regime === 'BULL_CALM'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                : live?.regime === 'HIGH_VOL_CRISIS'
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
            }`}
          >
            Regime: {live?.regime || 'UNKNOWN'} · Gross {live?.gross_target_weight_pct ?? 0}%
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Backtest 1× Cost</div>
            <div className="mt-1 font-mono text-base font-semibold text-emerald-600 dark:text-emerald-400">
              {bt1 ? `${bt1.total_ret_pct >= 0 ? '+' : ''}${bt1.total_ret_pct}%` : '—'}
            </div>
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Sh {bt1?.sharpe ?? '—'} · CAGR {bt1?.cagr_pct ?? '—'}% · DD -{bt1?.max_dd_pct ?? '—'}%
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Stress 2× Cost</div>
            <div className="mt-1 font-mono text-base font-semibold text-sky-600 dark:text-sky-400">
              {bt2 ? `${bt2.total_ret_pct >= 0 ? '+' : ''}${bt2.total_ret_pct}%` : '—'}
            </div>
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Sh {bt2?.sharpe ?? '—'} · PF {bt2?.profit_factor ?? '—'} · {bt2?.n_trades ?? 0} ไม้
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">เทียบ Buy &amp; Hold DD</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-slate-100">
              -{bt1?.max_dd_pct ?? '—'}% vs -{bt1?.bh_max_dd_pct ?? '—'}%
            </div>
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              B&amp;H Sh {bt1?.bh_sharpe ?? '—'} · {bt1?.years_tested ?? '—'} ปี
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">WF OOS &amp; Plateau</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-slate-100">
              WF {wf?.positive_fold_pct ?? 0}% · Pl {pl?.positive_ratio_pct ?? 0}%
            </div>
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              OOS Sh {wf?.mean_oos_sharpe ?? '—'} · 9-Grid Sh {pl?.min_neighbor_sharpe ?? '—'}–{pl?.max_neighbor_sharpe ?? '—'}
            </div>
          </div>
        </div>

        {/* Log-Scale SVG Equity Curve: Core Engine A vs Equal-Weight Buy & Hold */}
        {bt1?.equity_curve && bt1.equity_curve.length >= 2 && (() => {
          const curve = bt1.equity_curve;
          const W = 640;
          const H = 170;
          const padL = 44;
          const padR = 12;
          const padT = 14;
          const padB = 26;
          const plotW = W - padL - padR;
          const plotH = H - padT - padB;
          const logsA = curve.map((p) => Math.log(Math.max(1, Number(p.equity) || 1)));
          const logsB = curve.map((p) => Math.log(Math.max(1, Number(p.bh_equity) || 1)));
          const minL = Math.min(...logsA, ...logsB);
          const maxL = Math.max(...logsA, ...logsB);
          const spanL = Math.max(1e-6, maxL - minL);
          const xAt = (i: number) => padL + (i / Math.max(1, curve.length - 1)) * plotW;
          const yAt = (lv: number) => padT + plotH - ((lv - minL) / spanL) * plotH;
          const ptsA = logsA.map((lv, i) => `${xAt(i).toFixed(1)},${yAt(lv).toFixed(1)}`).join(' ');
          const ptsB = logsB.map((lv, i) => `${xAt(i).toFixed(1)},${yAt(lv).toFixed(1)}`).join(' ');
          const areaA = `${padL},${(padT + plotH).toFixed(1)} ${ptsA} ${xAt(curve.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
          const midIdx = Math.floor(curve.length / 2);
          const fmtK = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${Math.round(v / 1000)}k`);
          const minVal = Math.exp(minL);
          const maxVal = Math.exp(maxL);
          return (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Log-Scale Equity Curve (เริ่มต้น 100k · {curve.length} จุด)
                </span>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <span className="inline-block h-0.5 w-3 bg-emerald-500" />
                    Engine A (1× +{bt1.total_ret_pct}% · DD -{bt1.max_dd_pct}%)
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <span className="inline-block h-0.5 w-3 border-t border-dashed border-slate-400" />
                    B&amp;H (DD -{bt1.bh_max_dd_pct}%)
                  </span>
                </div>
              </div>
              <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full overflow-visible" role="img" aria-label="Engine A vs Buy and Hold Equity Curve">
                <defs>
                  <linearGradient id="engineAGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="currentColor" strokeOpacity="0.1" strokeDasharray="3 3" />
                <line x1={padL} y1={padT + plotH / 2} x2={W - padR} y2={padT + plotH / 2} stroke="currentColor" strokeOpacity="0.1" strokeDasharray="3 3" />
                <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="currentColor" strokeOpacity="0.18" />
                <text x={padL - 4} y={padT + 4} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{fmtK(maxVal)}</text>
                <text x={padL - 4} y={padT + plotH} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{fmtK(minVal)}</text>
                <polyline points={ptsB} fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4 3" />
                <polygon points={areaA} fill="url(#engineAGrad)" />
                <polyline points={ptsA} fill="none" stroke="#10b981" strokeWidth="2" />
                <text x={padL} y={H - 8} textAnchor="start" className="fill-slate-400 font-mono text-[9px]">{curve[0].date}</text>
                <text x={xAt(midIdx)} y={H - 8} textAnchor="middle" className="fill-slate-400 font-mono text-[9px]">{curve[midIdx].date}</text>
                <text x={W - padR} y={H - 8} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{curve[curve.length - 1].date}</text>
              </svg>
            </div>
          );
        })()}

        {wf?.folds && wf.folds.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {wf.folds.map((f) => (
              <span
                key={f.fold}
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                  f.positive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                }`}
              >
                F{f.fold}: {f.total_ret_pct >= 0 ? '+' : ''}{f.total_ret_pct}% (Sh {f.sharpe})
              </span>
            ))}
          </div>
        )}

        {liveAssets.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">สินทรัพย์</th>
                  <th className="py-2 pr-3 font-medium">สัญญาณ</th>
                  <th className="py-2 pr-3 font-medium">น้ำหนักเป้า</th>
                  <th className="py-2 pr-3 font-medium">ราคาปิด</th>
                  <th className="py-2 pr-3 font-medium">ATR Stop-Loss</th>
                  <th className="py-2 font-medium">Mom Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {liveAssets.map(([sym, info]) => (
                  <tr key={sym}>
                    <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{sym}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          info.action === 'EXIT_FLAT'
                            ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                        }`}
                      >
                        {info.action}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums">{info.target_weight_pct}%</td>
                    <td className="py-2 pr-3 font-mono tabular-nums">{info.close}</td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      {info.stop_loss_px}
                    </td>
                    <td className="py-2 font-mono tabular-nums">
                      {info.momentum_score !== null ? info.momentum_score.toFixed(3) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Core Engine B (Funding Rate Carry Monitor) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Core Engine B — Funding Rate Carry Scanner (Market-Neutral · Monitor Only)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {eb?.summary_th || 'ยังไม่มีข้อมูล Funding Carry'} (หักค่าฟีไป-กลับ {eb?.round_trip_fee_pct ?? 0.24}%)
            </p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {eb?.scanner_status || 'WAIT'}
          </span>
        </div>

        {eb?.opportunities && eb.opportunities.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">สินทรัพย์</th>
                  <th className="py-2 pr-3 font-medium">8h Funding</th>
                  <th className="py-2 pr-3 font-medium">Gross/ปี</th>
                  <th className="py-2 pr-3 font-medium">คืนทุนค่าฟี</th>
                  <th className="py-2 pr-3 font-medium">สุทธิ 30 วัน</th>
                  <th className="py-2 pr-3 font-medium">Flip Risk</th>
                  <th className="py-2 font-medium">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {eb.opportunities.map((row) => (
                  <tr key={row.symbol}>
                    <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{row.symbol}</td>
                    <td className="py-2 pr-3 font-mono tabular-nums">{row.funding_8h_pct.toFixed(5)}%</td>
                    <td className="py-2 pr-3 font-mono tabular-nums">{row.gross_ann_yield_pct.toFixed(2)}%</td>
                    <td className="py-2 pr-3 font-mono tabular-nums">
                      {row.breakeven_days !== null ? `${row.breakeven_days.toFixed(1)} วัน` : '—'}
                    </td>
                    <td
                      className={`py-2 pr-3 font-mono tabular-nums ${
                        row.net_30d_yield_pct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {row.net_30d_yield_pct >= 0 ? '+' : ''}{row.net_30d_yield_pct.toFixed(2)}%
                    </td>
                    <td className="py-2 pr-3 font-mono text-[10px]">{row.funding_flip_risk || '—'}</td>
                    <td className="py-2">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${carryStatusBadge(row.status)}`}>
                        {row.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4. AI Strict Triage & Post-Trade Attribution */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldAlert className="h-4 w-4 text-amber-500" />
              AI Strict Risk Triage
            </h3>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              Advisory Only · ห้ามออกออเดอร์เอง
            </span>
          </div>

          <div
            className={`mt-3 rounded-lg border p-3 text-xs ${
              report.aiTriage.riskLevel === 'EVENT_BLACKOUT_HOLD'
                ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                : report.aiTriage.riskLevel === 'CAUTION_SIZE_HALF'
                  ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
            }`}
          >
            <div className="font-semibold">
              {report.aiTriage.riskLevel} · เพดานขนาดแนะนำ ≤ {report.aiTriage.suggestedMaxExposurePct}%
            </div>
            <p className="mt-1 leading-relaxed">{report.aiTriage.summaryTh}</p>
          </div>

          <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {report.aiTriage.policyTh}
          </p>

          {report.aiTriage.topHeadlines.length > 0 && (
            <div className="mt-3">
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">ข่าวเฝ้าระวังล่าสุด:</div>
              <ul className="mt-1 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                {report.aiTriage.topHeadlines.map((hl, i) => (
                  <li key={i} className="truncate">• {hl}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <AlertTriangle className="h-4 w-4 text-sky-500" />
              Post-Trade Attribution &amp; Drift Monitor
            </h3>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {report.attribution.driftStatus}
            </span>
          </div>

          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{report.attribution.diagnosisTh}</p>

          <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[10px] text-slate-500">WR vs BT</div>
              <div className="mt-0.5 font-semibold">
                {report.attribution.winRatePct}% / {report.attribution.backtestWinRatePct ?? '—'}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[10px] text-slate-500">Slippage</div>
              <div className="mt-0.5 font-semibold">{report.attribution.avgSlippageBps.toFixed(1)} bps</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[10px] text-slate-500">MAE / MFE</div>
              <div className="mt-0.5 font-semibold">
                {report.attribution.avgMaePct}% / +{report.attribution.avgMfePct}%
              </div>
            </div>
          </div>

          {journalRows.length > 0 ? (
            <div className="mt-3 max-h-48 overflow-auto">
              <table className="w-full min-w-[420px] text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-1 pr-2">Sym</th>
                    <th className="py-1 pr-2">Exit</th>
                    <th className="py-1 pr-2">Net</th>
                    <th className="py-1">MAE/MFE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {journalRows.map((tr) => (
                    <tr key={tr.id}>
                      <td className="py-1 pr-2 font-semibold">{tr.symbol}</td>
                      <td className="py-1 pr-2 text-[10px]">{tr.exitReason}</td>
                      <td className={`py-1 pr-2 ${tr.netPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {formatCurrencyFromUsd(tr.netPnlUsd, currency, usdThb, 2)}
                      </td>
                      <td className="py-1 text-[10px]">{tr.maePct}% / +{tr.mfePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
              ยังไม่มีรายการไม้ปิดใน Journal (Engine A พักเงินสดในสภาวะตลาดปัจจุบัน)
            </div>
          )}
        </div>
      </div>

      {/* 5. Phase 4 Broker Execution Adapter & Freqtrade Strategy Export */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Terminal className="h-4 w-4 text-slate-600 dark:text-slate-300" />
              Phase 4 — Unified Broker Adapter &amp; Freqtrade Dry-Run Export
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              เชื่อมโหมด Local Paper → Binance Testnet / OKX Demo / Alpaca Paper → Tiny Live ($10–$50 Guarded)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={resolveStrategyAssetUrl('strategies/AlinaCoreEngineAStrategy.py')}
              download="AlinaCoreEngineAStrategy.py"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              AlinaCoreEngineAStrategy.py
            </a>
            <a
              href={resolveStrategyAssetUrl('strategies/freqtrade_config.dryrun.json')}
              download="freqtrade_config.dryrun.json"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              freqtrade_config.dryrun.json
            </a>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs lg:grid-cols-5">
          {[
            { id: 'local_paper', label: 'Local Paper OMS', ok: true, note: 'Zero-Key พร้อมใช้' },
            { id: 'binance_testnet', label: 'Binance Testnet', ok: Boolean(paper?.venues?.binance_testnet?.configured), note: 'HMAC-SHA256' },
            { id: 'okx_demo', label: 'OKX Demo', ok: Boolean(paper?.venues?.okx_demo?.configured), note: 'x-simulated-trading: 1' },
            { id: 'alpaca_paper', label: 'Alpaca Paper', ok: Boolean(paper?.venues?.alpaca_paper?.configured), note: 'US Stocks/ETF' },
            { id: 'tiny_live', label: 'Tiny Live ≤ $50', ok: false, note: 'ALINA_ENABLE_TINY_LIVE=1' },
          ].map((v) => (
            <div
              key={v.id}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="font-medium text-slate-900 dark:text-slate-100">{v.label}</div>
              <div className={`mt-0.5 text-[10px] font-semibold ${v.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                {v.ok ? 'พร้อมใช้งาน' : 'ยังไม่เปิด/ตั้งคีย์'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">{v.note}</div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-950 px-3 py-2 font-mono text-[11px] text-emerald-300 dark:border-slate-800">
          <span className="truncate">{cliPreviewCmd}</span>
          <button
            type="button"
            onClick={() => void copyText(cliPreviewCmd, 'คำสั่ง Dry-Run Broker Adapter')}
            className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-700"
          >
            <Copy className="h-3 w-3" />
            คัดลอก
          </button>
        </div>

        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          สุขอนามัย API Key ก่อนขึ้นจริง: เปิดเฉพาะ <strong>Read + Spot Trade</strong> · <strong>ห้ามเปิด Withdraw</strong> · ผูก IP Whitelist · ทดสอบบน Testnet/Demo ให้ผ่านก่อนเสมอ
        </p>
      </div>
    </div>
  );
};
