import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  Database,
  History,
  Layers,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  fetchIndicatorHistory,
  formatBotName,
  formatCurrencyFromThb,
  type DisplayCurrency,
  type IndicatorHistoryResponse,
} from '../lib/apiClient';
import type { HonestStrategyRow } from '../lib/experimentEngine';
import { buildIndicatorCausalBrief } from '../lib/detailNarrator';

export type IndicatorWindow = '7' | '30' | '60' | '90' | '180' | '360' | 'over360';

const WINDOW_OPTIONS: Array<{ id: IndicatorWindow; label: string; short: string }> = [
  { id: '7', label: '7 วัน', short: '7D' },
  { id: '30', label: '30 วัน', short: '30D' },
  { id: '60', label: '60 วัน', short: '60D' },
  { id: '90', label: '90 วัน', short: '90D' },
  { id: '180', label: '180 วัน', short: '180D' },
  { id: '360', label: '360 วัน', short: '360D' },
  { id: 'over360', label: '>360 วัน (ข้อมูลอย่างเดียว)', short: '>360D' },
];

const ASSET_OPTIONS = [
  { id: 'BTC', label: 'BTC (Bitcoin)' },
  { id: 'ETH', label: 'ETH (Ethereum)' },
  { id: 'SOL', label: 'SOL (Solana)' },
  { id: 'BNB', label: 'BNB' },
  { id: 'XRP', label: 'XRP' },
  { id: 'DOGE', label: 'DOGE' },
  { id: 'ADA', label: 'ADA' },
  { id: 'AVAX', label: 'AVAX' },
  { id: 'LINK', label: 'LINK' },
  { id: 'GOLD', label: 'GOLD (ทองคำ)' },
  { id: 'SILVER', label: 'SILVER (แร่เงิน)' },
  { id: 'OIL', label: 'OIL (น้ำมันดิบ)' },
  { id: 'SPY', label: 'SPY (S&P 500)' },
  { id: 'QQQ', label: 'QQQ (Nasdaq)' },
  { id: 'DIA', label: 'DIA (Dow Jones)' },
  { id: 'IWM', label: 'IWM (Russell 2000)' },
  { id: 'NVDA', label: 'NVDA (Nvidia)' },
  { id: 'AAPL', label: 'AAPL (Apple)' },
  { id: 'MSFT', label: 'MSFT (Microsoft)' },
  { id: 'TSLA', label: 'TSLA (Tesla)' },
  { id: 'AMD', label: 'AMD' },
  { id: 'AMZN', label: 'AMZN' },
  { id: 'META', label: 'META' },
  { id: 'GOOGL', label: 'GOOGL' },
  { id: 'NFLX', label: 'NFLX' },
  { id: 'JPM', label: 'JPM' },
  { id: 'SET_TH', label: 'SET_TH (หุ้นไทย)' },
  { id: 'PTT', label: 'PTT (ปตท.)' },
  { id: 'SCB', label: 'SCB (เอสซีบี)' },
  { id: 'EURUSD', label: 'EURUSD' },
];

interface IndicatorDetailDrawerProps {
  indicatorId: string;
  indicatorName?: string;
  botRow?: HonestStrategyRow;
  mode: 'short_h1' | 'long_d1';
  defaultAsset?: string;
  currency?: DisplayCurrency;
  usdThb?: number;
  onClose?: () => void;
}

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtMoney(v: number | null | undefined, currency: DisplayCurrency, usdThb: number): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  return formatCurrencyFromThb(v, currency, usdThb, 0);
}

function fmtPrice(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (Math.abs(v) >= 1) return v.toFixed(2);
  return v.toFixed(4);
}

/** Interactive Dual-Line Equity SVG Chart for 7 / 30 / 60 / 90 / 180 / 360 day windows */
const DualEquitySvgChart: React.FC<{
  series: Array<{ label: string; equity: number; smartEquity?: number; dailyPct?: number }>;
  indicatorName: string;
  asset: string;
  windowLabel: string;
  currency: DisplayCurrency;
  usdThb: number;
}> = ({ series, indicatorName, asset, windowLabel, currency, usdThb }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const metrics = useMemo(() => {
    const pts = series.length >= 2 ? series : [
      { label: 'เริ่มต้น', equity: 10000 },
      { label: 'ล่าสุด', equity: 10000 },
    ];
    const allVals: number[] = [10000];
    for (const p of pts) {
      allVals.push(p.equity);
      if (typeof p.smartEquity === 'number' && Number.isFinite(p.smartEquity)) {
        allVals.push(p.smartEquity);
      }
    }
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const pad = Math.max(80, (rawMax - rawMin) * 0.12);
    const minY = rawMin - pad;
    const maxY = rawMax + pad;
    const firstEq = pts[0]?.equity || 10000;
    const lastEq = pts[pts.length - 1]?.equity || 10000;
    const netRetPct = ((lastEq - firstEq) / Math.max(1, firstEq)) * 100;
    const hasSmart = pts.some((p) => typeof p.smartEquity === 'number' && Number.isFinite(p.smartEquity));
    return { pts, minY, maxY, netRetPct, hasSmart };
  }, [series]);

  const w = 720;
  const h = 210;
  const padL = 62;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const rangeY = Math.max(1, metrics.maxY - metrics.minY);

  const toX = (i: number) => padL + (i / Math.max(1, metrics.pts.length - 1)) * innerW;
  const toY = (v: number) => padT + ((metrics.maxY - v) / rangeY) * innerH;

  const mainLine = metrics.pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.equity).toFixed(1)}`)
    .join(' ');
  const mainArea = `${mainLine} L ${toX(metrics.pts.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${padL} ${(padT + innerH).toFixed(1)} Z`;

  const smartLine = metrics.hasSmart
    ? metrics.pts
        .map((p, i) => {
          const val = typeof p.smartEquity === 'number' ? p.smartEquity : p.equity;
          return `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(val).toFixed(1)}`;
        })
        .join(' ')
    : '';

  const baseY = toY(10000);
  const midVal = (metrics.maxY + metrics.minY) / 2;
  const isPositive = metrics.netRetPct >= 0;
  const activePoint = hoverIdx !== null ? metrics.pts[hoverIdx] : metrics.pts[metrics.pts.length - 1];
  const activeX = hoverIdx !== null ? toX(hoverIdx) : toX(metrics.pts.length - 1);
  const activeY = activePoint ? toY(activePoint.equity) : padT;

  function handlePointerMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
    const clamped = Math.max(padL, Math.min(w - padR, relX));
    const ratio = (clamped - padL) / Math.max(1, innerW);
    const idx = Math.round(ratio * (metrics.pts.length - 1));
    setHoverIdx(Math.max(0, Math.min(metrics.pts.length - 1, idx)));
  }

  return (
    <div className="space-y-2">
      {/* Hover readout bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950/70">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
            {activePoint?.label || 'ล่าสุด'}
          </span>
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            พอร์ตปกติ:{' '}
            <strong
              className={
                (activePoint?.equity ?? 10000) >= 10000
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {fmtMoney(activePoint?.equity, currency, usdThb)}
            </strong>
          </span>
          {metrics.hasSmart && typeof activePoint?.smartEquity === 'number' && (
            <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
              Smart Sizing: <strong>{fmtMoney(activePoint.smartEquity, currency, usdThb)}</strong>
            </span>
          )}
          {typeof activePoint?.dailyPct === 'number' && (
            <span
              className={`font-mono tabular-nums ${
                activePoint.dailyPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              รายวัน {fmtPct(activePoint.dailyPct)}
            </span>
          )}
        </div>
        <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
          ผลต่างช่วง {windowLabel}:{' '}
          <span
            className={`font-semibold ${
              isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmtPct(metrics.netRetPct)}
          </span>
        </div>
      </div>

      {/* SVG */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-52 w-full min-w-[340px] cursor-crosshair select-none"
          role="img"
          aria-label={`กราฟผลตอบแทนรายวัน ${indicatorName} บน ${asset} ช่วง ${windowLabel}`}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal grid lines */}
          {[metrics.maxY, midVal, metrics.minY].map((val, idx) => {
            const y = toY(val);
            return (
              <g key={idx}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                >
                  {fmtMoney(val, currency, usdThb)}
                </text>
              </g>
            );
          })}

          {/* Baseline 10,000 THB */}
          {baseY >= padT && baseY <= padT + innerH && (
            <line
              x1={padL}
              y1={baseY}
              x2={w - padR}
              y2={baseY}
              stroke="currentColor"
              strokeDasharray="4 4"
              className="text-slate-400 dark:text-slate-600"
            />
          )}

          {/* Main Area + Line */}
          <path
            d={mainArea}
            className={
              isPositive
                ? 'fill-emerald-500/12 dark:fill-emerald-500/15'
                : 'fill-rose-500/12 dark:fill-rose-500/15'
            }
          />
          <path
            d={mainLine}
            fill="none"
            strokeWidth={2.2}
            className={
              isPositive
                ? 'stroke-emerald-600 dark:stroke-emerald-400'
                : 'stroke-rose-600 dark:stroke-rose-400'
            }
          />

          {/* Smart Sizing Line */}
          {smartLine && (
            <path
              d={smartLine}
              fill="none"
              strokeWidth={1.7}
              strokeDasharray="5 3"
              className="stroke-sky-600 dark:stroke-sky-400"
            />
          )}

          {/* Hover Crosshair & Point */}
          {hoverIdx !== null && (
            <line
              x1={activeX}
              y1={padT}
              x2={activeX}
              y2={padT + innerH}
              stroke="currentColor"
              strokeDasharray="2 2"
              className="text-slate-400 dark:text-slate-500"
            />
          )}
          <circle
            cx={activeX}
            cy={activeY}
            r={4}
            className={
              isPositive
                ? 'fill-emerald-600 stroke-white dark:fill-emerald-400 dark:stroke-slate-900'
                : 'fill-rose-600 stroke-white dark:fill-rose-400 dark:stroke-slate-900'
            }
            strokeWidth={1.5}
          />

          {/* X-axis labels */}
          <text
            x={padL}
            y={h - 6}
            className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
          >
            {metrics.pts[0]?.label || ''}
          </text>
          <text
            x={padL + innerW / 2}
            y={h - 6}
            textAnchor="middle"
            className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
          >
            {metrics.pts[Math.floor(metrics.pts.length / 2)]?.label || ''}
          </text>
          <text
            x={w - padR}
            y={h - 6}
            textAnchor="end"
            className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
          >
            {metrics.pts[metrics.pts.length - 1]?.label || ''}
          </text>
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`inline-block h-2 w-4 rounded-xs ${
              isPositive ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-rose-600 dark:bg-rose-400'
            }`}
          />
          เส้นพอร์ตปกติ (เริ่ม {fmtMoney(10000, currency, usdThb)})
        </span>
        {metrics.hasSmart && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-sky-600 dark:border-sky-400" />
            เส้น Smart Sizing (ปรับน้ำหนักตามความผันผวน)
          </span>
        )}
        <span>ชี้เมาส์บนกราฟเพื่อดูค่ารายวัน</span>
      </div>
    </div>
  );
};

export const IndicatorDetailDrawer: React.FC<IndicatorDetailDrawerProps> = ({
  indicatorId,
  indicatorName,
  botRow,
  mode,
  defaultAsset = 'BTC',
  currency = 'THB',
  usdThb = 33.86,
  onClose,
}) => {
  const normalizeAsset = (sym?: string) =>
    sym && ASSET_OPTIONS.some((a) => a.id === sym) ? sym : 'BTC';
  const [asset, setAsset] = useState<string>(() => normalizeAsset(defaultAsset));
  const [windowKey, setWindowKey] = useState<IndicatorWindow>('30');
  const [data, setData] = useState<IndicatorHistoryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setAsset(normalizeAsset(defaultAsset));
  }, [defaultAsset]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    fetchIndicatorHistory({
      indicator: indicatorId,
      asset,
      mode,
      window: windowKey,
    }).then((res) => {
      if (!active) return;
      if (!res?.ok) {
        setErrorMsg(res?.error || 'ไม่สามารถโหลดข้อมูลย้อนหลังของอินดิเคเตอร์นี้ได้');
        setData(null);
      } else {
        setData(res);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [indicatorId, asset, mode, windowKey]);

  const title = indicatorName || formatBotName(indicatorId);
  const live = data?.liveSummary;
  const activeWindowLabel =
    WINDOW_OPTIONS.find((w) => w.id === windowKey)?.label || `${windowKey} วัน`;
  const effectiveRow = useMemo<HonestStrategyRow | null>(() => {
    if (!botRow && !data?.windowMetrics) return null;
    if (data?.windowMetrics && data.indicatorFound !== false) {
      const wm = data.windowMetrics;
      return {
        id: indicatorId,
        name: title,
        category: live?.group || botRow?.category || 'Indicator',
        adaptiveType: data.adaptiveType || botRow?.adaptiveType || 'non_adaptive',
        adaptiveLabelTh: data.adaptiveLabelTh || botRow?.adaptiveLabelTh,
        bestAsset: asset,
        netReturnPct: wm.netRetPct,
        maxDrawdownPct: wm.maxDdPct,
        trades: wm.trades,
        winRatePct: wm.winRatePct ?? botRow?.winRatePct ?? 0,
        profitFactor: undefined,
        stress2xEquityThb: botRow?.stress2xEquityThb ?? 100_000,
        stress2xPass: wm.netRetPct > 2 && (botRow?.stress2xPass ?? true),
        effectiveFeePct: botRow?.effectiveFeePct,
        decayStatus: botRow?.decayStatus,
        diagnosisTh: undefined,
        lowSample: wm.trades < 20,
      };
    }
    return botRow || null;
  }, [botRow, data, indicatorId, title, live?.group, asset]);
  const causalBrief = useMemo(
    () => (effectiveRow ? buildIndicatorCausalBrief(effectiveRow) : null),
    [effectiveRow]
  );

  const yearlyStats = useMemo(() => {
    const rows = data?.yearlyTable || [];
    if (!rows.length) return null;
    const winYears = rows.filter((r) => r.netRetPct > 0).length;
    const beatBhYears = rows.filter((r) => r.netRetPct > r.buyHoldPct).length;
    const avgNet = rows.reduce((acc, r) => acc + r.netRetPct, 0) / rows.length;
    const worstYearDd = Math.max(...rows.map((r) => r.maxDdPct));
    return { count: rows.length, winYears, beatBhYears, avgNet, worstYearDd };
  }, [data?.yearlyTable]);

  return (
    <section
      aria-label={`รายละเอียดและประวัติรายวันของ ${title}`}
      className={
        onClose
          ? 'bg-white p-5 dark:bg-slate-900 sm:p-6'
          : 'rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900'
      }
    >
      {/* Top Header + Asset Picker + Drawer Close */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-sky-700 dark:text-sky-400">
            <BarChart3 className="h-3.5 w-3.5" />
            <span>เจาะลึกอินดิเคเตอร์รายวัน &amp; ประวัติการออกไม้จริง</span>
            <span className="text-slate-400">·</span>
            <span>{mode === 'short_h1' ? 'โหมดระยะสั้น H1' : 'โหมดระยะยาว D1'}</span>
            {data?.adaptiveLabelTh && (
              <>
                <span className="text-slate-400">·</span>
                <span
                  className={
                    data.adaptiveType === 'adaptive'
                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }
                >
                  {data.adaptiveLabelTh}
                </span>
              </>
            )}
            {live?.group && (
              <>
                <span className="text-slate-400">·</span>
                <span>กลุ่ม {live.group}</span>
              </>
            )}
          </div>
          <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
            {title}{' '}
            <span className="font-mono text-xs font-normal text-slate-500 dark:text-slate-400">
              ({indicatorId})
            </span>
          </h3>
          {live?.lastActionTh && (
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              สถานะล่าสุดบน {asset}: <strong className="text-slate-900 dark:text-slate-100">{live.lastActionTh}</strong>
            </p>
          )}
        </div>

        {/* Asset Selector + Chart Jump + Optional Close Button */}
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
            สินทรัพย์:
          </label>
          <select
            aria-label="เลือกสินทรัพย์เพื่อดูประวัติอินดิเคเตอร์"
            value={asset}
            onChange={(e) => setAsset(e.target.value)}
            className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {ASSET_OPTIONS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างเจาะลึกอินดิเคเตอร์"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Horizon Switcher: 7 / 30 / 60 / 90 / 180 / 360 / >360 (Data Only) */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 py-3 dark:border-slate-800">
        <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="ช่วงเวลาประวัติอินดิเคเตอร์">
          {WINDOW_OPTIONS.map((opt) => {
            const active = windowKey === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWindowKey(opt.id)}
                className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? opt.id === 'over360'
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <Database className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>
            {data?.chartSourceTh || 'กำลังโหลดแหล่งข้อมูล...'}
            {data?.ledgerHistory?.length ? ` · เก็บ Snapshot รายวันแล้ว ${data.ledgerHistory.length} วัน` : ''}
          </span>
        </div>
      </div>

      {causalBrief && effectiveRow && (
        <div className="mt-4 rounded-xl bg-slate-50/90 p-4 text-xs dark:bg-slate-950/60">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="font-semibold text-slate-900 dark:text-slate-100">
              ทำไมสูตรนี้ถึงได้ผลลัพธ์แบบนี้ บน {asset} ({activeWindowLabel})?
            </h4>
            <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
              ออกทั้งหมด {effectiveRow.trades} ไม้ (ชนะ {causalBrief.winTrades} · แพ้ {causalBrief.lossTrades})
            </span>
          </div>

          <p className="mt-1.5 font-medium text-slate-800 dark:text-slate-200">{causalBrief.headlineTh}</p>

          {/* Win vs Loss Proportion Bar */}
          {effectiveRow.trades > 0 && (
            <div className="mt-3 space-y-1">
              <div className="flex justify-between font-mono text-[11px] tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400">
                  ไม้กำไร {causalBrief.winSharePct.toFixed(0)}% ({causalBrief.winTrades} ไม้)
                </span>
                <span className="text-rose-700 dark:text-rose-400">
                  ไม้ขาดทุน {causalBrief.lossSharePct.toFixed(0)}% ({causalBrief.lossTrades} ไม้)
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-rose-500/80 dark:bg-rose-500/70">
                <div
                  className="h-full bg-emerald-500 dark:bg-emerald-400"
                  style={{ width: `${Math.max(4, Math.min(96, causalBrief.winSharePct))}%` }}
                />
              </div>
            </div>
          )}

          <ul className="mt-3 space-y-1.5 leading-relaxed text-slate-700 dark:text-slate-300">
            {causalBrief.reasonsWhyTh.map((r, i) => (
              <li key={i}>• {r}</li>
            ))}
          </ul>

          <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-200 pt-3 dark:border-slate-800 sm:grid-cols-2">
            <div>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">จังหวะที่ได้เปรียบ: </span>
              <span className="text-slate-600 dark:text-slate-300">{causalBrief.strengthRegimeTh}</span>
            </div>
            <div>
              <span className="font-semibold text-rose-700 dark:text-rose-400">จุดที่ต้องระวัง: </span>
              <span className="text-slate-600 dark:text-slate-300">{causalBrief.weaknessOrTrapTh}</span>
            </div>
          </div>
        </div>
      )}

      {data?.proxyNoticeTh && (
        <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
          {data.proxyNoticeTh}
        </div>
      )}

      {data && data.indicatorFound === false && !loading && (
        <div className="mt-2 rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {data.diagnosisTh || `ไม่พบสถิติเฉพาะตัวของ ${indicatorId} บน ${asset} — แสดงเฉพาะกราฟ Proxy ย้อนหลังเท่านั้น`}
        </div>
      )}

      {data?.diagnosisTh && data.indicatorFound !== false && (
        <div className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-950/70 dark:text-slate-300">
          <strong className="text-slate-900 dark:text-slate-100">สรุปสาเหตุผลลัพธ์บน {asset}:</strong>{' '}
          {data.diagnosisTh}
        </div>
      )}

      {/* Adaptive vs Non-Adaptive Mechanism & Multi-Year Gross vs Fee Burn Breakdown */}
      {(data?.mechanismTh || data?.multiYearSummary) && (
        <div className="mt-3 rounded-lg bg-slate-50/90 p-3.5 text-xs dark:bg-slate-950/60">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {data.mechanismTh && (
              <div>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  กลไกสูตร ({data.adaptiveType === 'adaptive' ? 'Adaptive ปรับตัวอัตโนมัติ' : 'Non-Adaptive พารามิเตอร์คงที่'})
                </div>
                <p className="mt-0.5 leading-relaxed text-slate-800 dark:text-slate-200">
                  {data.mechanismTh}
                </p>
              </div>
            )}
            {data.bestRegimeTh && (
              <div>
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  สภาวะตลาดที่ได้เปรียบ
                </div>
                <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-slate-300">
                  {data.bestRegimeTh}
                </p>
              </div>
            )}
            {data.weaknessTh && (
              <div>
                <div className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                  จุดอ่อนที่ต้องระวัง
                </div>
                <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-slate-300">
                  {data.weaknessTh}
                </p>
              </div>
            )}
          </div>

          {data.multiYearSummary && (
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200 pt-2.5 font-mono text-xs tabular-nums dark:border-slate-800 sm:grid-cols-5">
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">กำไรดิบ (ก่อนฟี)</div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  {fmtPct(data.multiYearSummary.grossRetPct)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ค่าฟี+Slip กินไป</div>
                <div className="font-semibold text-amber-700 dark:text-amber-400">
                  -{Math.abs(data.multiYearSummary.feeBurnPct).toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">สุทธิหลายปี (Net)</div>
                <div
                  className={`font-bold ${
                    data.multiYearSummary.netRetPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {fmtPct(data.multiYearSummary.netRetPct)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Buy &amp; Hold ช่วงเดียวกัน</div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  {fmtPct(data.multiYearSummary.buyHoldPct)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Sharpe / ไม้รวม</div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  {data.multiYearSummary.sharpe.toFixed(2)} · {data.multiYearSummary.trades} ไม้
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Window-Specific KPI Strip when window metrics are returned */}
      {data?.windowMetrics && (
        <div className="mt-3 rounded-lg bg-sky-50/80 p-3.5 dark:bg-sky-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-sky-800 dark:text-sky-300">
              สถิติช่วงที่เลือก: {data.windowMetrics.labelTh}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {data.windowMetrics.sourceLabelTh}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">กำไรช่วง {data.windowMetrics.labelTh}</div>
              <div
                className={`font-bold ${
                  data.windowMetrics.netRetPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmtPct(data.windowMetrics.netRetPct)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ย่อลึกสุดในช่วง</div>
              <div className="font-bold text-rose-600 dark:text-rose-400">
                -{Math.abs(data.windowMetrics.maxDdPct).toFixed(2)}%
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">จำนวนไม้ / Win</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {data.windowMetrics.trades} ไม้
                {typeof data.windowMetrics.winRatePct === 'number'
                  ? ` (${data.windowMetrics.winRatePct.toFixed(0)}%)`
                  : ''}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                {typeof data.windowMetrics.buyHoldPct === 'number' ? 'เทียบ Buy & Hold' : 'Smart Sizing ช่วงนี้'}
              </div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {typeof data.windowMetrics.buyHoldPct === 'number'
                  ? fmtPct(data.windowMetrics.buyHoldPct)
                  : fmtPct(data.windowMetrics.smartRetPct)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live KPI Strip — flat surface tint instead of inner border boxes */}
      {live && (
        <div
          className={
            onClose
              ? 'mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3'
              : 'mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6'
          }
        >
          <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">พอร์ตปกติ ({asset})</div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtMoney(live.equity, currency, usdThb)}
            </div>
            <div
              className={`font-mono text-xs font-medium tabular-nums ${
                (live.cumRetPct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              สุทธิ {fmtPct(live.cumRetPct)}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">Smart Sizing</div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {fmtMoney(live.smartEquity, currency, usdThb)}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {fmtPct(live.smartRetPct)} · DD -{Math.abs(Number(live.smartMaxDdPct ?? 0)).toFixed(1)}%
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">ผลระยะสั้น 7D / 30D</div>
            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
              <span
                className={
                  (live.ret7dPct ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                7D {fmtPct(live.ret7dPct)}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
              30D {fmtPct(live.ret30dPct)} · 90D {fmtPct(live.ret90dPct)}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate / ไม้</div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {Number(live.winRatePct ?? 0).toFixed(1)}%
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              ชนะ {live.wins ?? 0} · แพ้ {live.losses ?? 0} (PF {Number(live.profitFactor ?? 0).toFixed(2)})
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">ย่อลึกสุด (Max DD)</div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">
              -{Math.abs(Number(live.maxDdPct ?? 0)).toFixed(2)}%
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              ค่าฟีสะสม {fmtMoney(live.totalFees, currency, usdThb)}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">สัญญาณ &amp; Stop แนะนำ</div>
            <div className="mt-0.5 flex items-center gap-1 whitespace-nowrap font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
              {live.position === 'LONG' ? (
                <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : live.position === 'SHORT' ? (
                <TrendingDown className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <Activity className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
              <span>{live.position || 'FLAT'}</span>
              {typeof live.recAllocPct === 'number' && (
                <span className="text-sky-600 dark:text-sky-400">· {live.recAllocPct}%</span>
              )}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              Stop: {fmtPrice(live.recStopPx)}
            </div>
          </div>
        </div>
      )}

      {/* Main Display Area: Chart for 7-360D OR Data-Only Yearly Table for >360D */}
      <div className="mt-4">
        {loading ? (
          <div className="h-52 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
        ) : errorMsg ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            ไม่สามารถดึงข้อมูลกราฟได้: {errorMsg}
          </div>
        ) : windowKey === 'over360' ? (
          /* >360D DATA-ONLY MODE (EXPLICITLY NO HEAVY CHART) */
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Calendar className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  สถิติย้อนหลังเกิน 360 วัน ({data?.broadProxyUsed || asset} · แสดงเฉพาะตัวเลขรายปี ไม่แสดงกราฟ)
                </h4>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  ประมวลผลจริงแบบ Zero-Lookahead จากแท่งเทียนรายวันย้อนหลังหลายปี เทียบกับซื้อถือเฉยๆ (Buy & Hold)
                </p>
              </div>
              {yearlyStats && (
                <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  ทั้งหมด {yearlyStats.count} ปี · ปีที่ได้กำไร{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {yearlyStats.winYears}/{yearlyStats.count}
                  </strong>{' '}
                  · ชนะ Buy & Hold {yearlyStats.beatBhYears} ปี · ย่อลึกสุด -{yearlyStats.worstYearDd.toFixed(1)}%
                </div>
              )}
            </div>

            <div className="mt-3 max-h-72 overflow-auto">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900">
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-2 py-2 font-medium">ปี ค.ศ.</th>
                    <th className="px-2 py-2 text-right font-medium">กำไรอินดิเคเตอร์</th>
                    <th className="px-2 py-2 text-right font-medium">ซื้อถือเฉยๆ (B&amp;H)</th>
                    <th className="px-2 py-2 text-right font-medium">ส่วนต่าง vs B&amp;H</th>
                    <th className="px-2 py-2 text-right font-medium">ย่อลึกสุด (Max DD)</th>
                    <th className="px-2 py-2 text-right font-medium">จำนวนไม้ / วันทำการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(data?.yearlyTable || []).map((yr) => {
                    const diff = yr.netRetPct - yr.buyHoldPct;
                    return (
                      <tr key={yr.year} className="hover:bg-white/80 dark:hover:bg-slate-900/60">
                        <td className="px-2 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {yr.year}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${
                            yr.netRetPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtPct(yr.netRetPct)}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-mono tabular-nums ${
                            yr.buyHoldPct >= 0
                              ? 'text-slate-700 dark:text-slate-300'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtPct(yr.buyHoldPct)}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-mono tabular-nums ${
                            diff >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {fmtPct(diff)}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                          -{yr.maxDdPct.toFixed(1)}%
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {yr.trades} ไม้ · {yr.tradingDays} วัน
                        </td>
                      </tr>
                    );
                  })}
                  {(!data?.yearlyTable || data.yearlyTable.length === 0) && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        ยังไม่มีไฟล์แท่งเทียนรายวันหลายปีสำหรับสินทรัพย์นี้
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* 7D / 30D / 60D / 90D / 180D / 360D INTERACTIVE CHART */
          <DualEquitySvgChart
            series={data?.chartSeries || []}
            indicatorName={title}
            asset={asset}
            windowLabel={activeWindowLabel}
            currency={currency}
            usdThb={usdThb}
          />
        )}
      </div>

      {/* Bottom 2-Column Detailed Evidence: Daily P&L History + Real Executed Trade Log */}
      <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 dark:border-slate-800 lg:grid-cols-2">
        {/* Left: Daily P&L Ledger */}
        <div className="rounded-lg bg-slate-50/80 p-3.5 dark:bg-slate-950/50">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <History className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              ประวัติผลตอบแทนรายวันล่าสุด ({data?.dailyPnl?.length || 0} วัน)
            </h4>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              บันทึกถาวรบนดิสก์
            </span>
          </div>
          <div className="mt-2.5 max-h-56 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900">
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-2 py-1.5 font-medium">วันที่</th>
                  <th className="px-2 py-1.5 text-right font-medium">พอร์ตสิ้นวัน</th>
                  <th className="px-2 py-1.5 text-right font-medium">เปลี่ยนรายวัน</th>
                  <th className="px-2 py-1.5 text-right font-medium">ไม้</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {(data?.dailyPnl || [])
                  .slice(0, windowKey === 'over360' ? 365 : Math.max(30, Number(windowKey) || 30))
                  .map((d) => (
                    <tr key={d.date}>
                      <td className="px-2 py-1.5 font-mono text-slate-700 dark:text-slate-300">
                        {d.date}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {fmtMoney(d.equity, currency, usdThb)}
                      </td>
                      <td
                        className={`px-2 py-1.5 text-right font-mono font-medium tabular-nums ${
                          d.pnlPct > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : d.pnlPct < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {fmtPct(d.pnlPct)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {d.trades}
                      </td>
                    </tr>
                  ))}
                {(!data?.dailyPnl || data.dailyPnl.length === 0) && (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500 dark:text-slate-400">
                      ยังไม่มีประวัติรายวันสำหรับคู่นี้
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Executed Trade Log */}
        <div className="rounded-lg bg-slate-50/80 p-3.5 dark:bg-slate-950/50">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ประวัติออกไม้จริงล่าสุด ({data?.recentTrades?.length || 0} ไม้ · หัก Slip+Fee)
            </h4>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              ราคาจริง
            </span>
          </div>
          <div className="mt-2.5 max-h-56 overflow-auto">
            <table className="w-full min-w-[380px] text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900">
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-2 py-1.5 font-medium">ไม้ / ฝั่ง</th>
                  <th className="px-2 py-1.5 font-medium">เข้า → ออก</th>
                  <th className="px-2 py-1.5 text-right font-medium">Slip/Fee</th>
                  <th className="px-2 py-1.5 text-right font-medium">สุทธิ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {(data?.recentTrades || [])
                  .slice(0, windowKey === 'over360' ? 50 : Math.max(20, Math.min(60, Number(windowKey) || 20)))
                  .map((tr, i) => {
                    const win = Number(tr.net_thb ?? 0) >= 0;
                    return (
                      <tr key={`${tr.order_no ?? i}_${tr.exit_bar ?? i}`}>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1.5 font-mono">
                            <span className="text-slate-400">#{tr.order_no ?? i + 1}</span>
                            <span
                              className={`font-semibold ${
                                tr.side === 'LONG'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {tr.side || '—'}
                            </span>
                          </div>
                          {tr.signal_cmd && (
                            <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                              {tr.signal_cmd}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                          <div>
                            {fmtPrice(tr.entry_px)} → {fmtPrice(tr.exit_px)}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {tr.exit_bar?.slice(0, 16) || '—'}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {tr.slip_bps ?? 0}bps / {fmtMoney(tr.fee_thb, currency, usdThb)}
                        </td>
                        <td
                          className={`px-2 py-1.5 text-right font-mono font-semibold tabular-nums ${
                            win
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <div>
                            {win ? '+' : ''}
                            {fmtMoney(tr.net_thb, currency, usdThb)}
                          </div>
                          <div className="text-[10px]">{fmtPct(tr.net_pct)}</div>
                        </td>
                      </tr>
                    );
                  })}
                {(!data?.recentTrades || data.recentTrades.length === 0) && (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500 dark:text-slate-400">
                      ยังไม่มีประวัติการปิดไม้สำหรับสินทรัพย์นี้
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
};
