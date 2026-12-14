import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Flame,
  Gauge,
  Globe2,
  Radio,
} from 'lucide-react';
import type { OhlcvBar } from '../lib/experimentEngine';
import type {
  DerivativesMacroData,
  DisplayCurrency,
  ScreenerStructureData,
} from '../lib/apiClient';
import { fetchSymbolBars } from '../lib/apiClient';
import type { ChartMarketSubTab } from '../lib/navigationRouting';
import { AlphaVaultPanel } from './AlphaVaultPanel';

export type ChartSubTab = ChartMarketSubTab;

interface ChartToolsViewProps {
  derivativesMacro?: DerivativesMacroData | null;
  screener?: ScreenerStructureData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  initialSymbol?: string;
  initialSubTab?: ChartSubTab;
  embeddedTab?: ChartSubTab;
  onSubTabChange?: (sub: ChartSubTab) => void;
}

const CHART_SYMBOLS = [
  'BTC',
  'ETH',
  'SOL',
  'BNB',
  'XRP',
  'DOGE',
  'GOLD',
  'SILVER',
  'SPY',
  'QQQ',
  'NVDA',
  'AAPL',
  'MSFT',
  'TSLA',
  'SET_TH',
  'EURUSD',
] as const;

function calcEmaSeries(bars: OhlcvBar[], period: number): number[] {
  if (!bars.length) return [];
  const k = 2 / (period + 1);
  const out = [bars[0].c];
  for (let i = 1; i < bars.length; i++) {
    out.push(bars[i].c * k + out[i - 1] * (1 - k));
  }
  return out;
}

function calcKamaSeries(bars: OhlcvBar[], erLen = 10, fast = 2, slow = 30): number[] {
  if (!bars.length) return [];
  const fastSc = 2 / (fast + 1);
  const slowSc = 2 / (slow + 1);
  const out = [bars[0].c];
  for (let i = 1; i < bars.length; i++) {
    if (i < erLen) {
      out.push(bars[i].c);
      continue;
    }
    const change = Math.abs(bars[i].c - bars[i - erLen].c);
    let vol = 0;
    for (let j = i - erLen + 1; j <= i; j++) {
      vol += Math.abs(bars[j].c - bars[j - 1].c);
    }
    const er = vol > 1e-9 ? change / vol : 0;
    const sc = Math.pow(er * (fastSc - slowSc) + slowSc, 2);
    out.push(out[i - 1] + sc * (bars[i].c - out[i - 1]));
  }
  return out;
}

function calcKalmanSeries(bars: OhlcvBar[], q = 0.015, r = 0.25): number[] {
  if (!bars.length) return [];
  let x = bars[0].c;
  let p = 1;
  const out = [x];
  for (let i = 1; i < bars.length; i++) {
    const pPred = p + q;
    const k = pPred / (pPred + r);
    x = x + k * (bars[i].c - x);
    p = (1 - k) * pPred;
    out.push(x);
  }
  return out;
}

function calcBollingerSeries(bars: OhlcvBar[], len = 20, mult = 2): { mid: number[]; upper: number[]; lower: number[] } {
  const mid: number[] = [];
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const start = Math.max(0, i - len + 1);
    const slice = bars.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b.c, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + Math.pow(b.c - mean, 2), 0) / slice.length;
    const std = Math.sqrt(variance);
    mid.push(mean);
    upper.push(mean + mult * std);
    lower.push(mean - mult * std);
  }
  return { mid, upper, lower };
}

function calcRsiSeries(bars: OhlcvBar[], period = 14): number[] {
  if (!bars.length) return [];
  const out = [50];
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < bars.length; i++) {
    const diff = bars[i].c - bars[i - 1].c;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= period) {
      avgGain = (avgGain * (i - 1) + gain) / i;
      avgLoss = (avgLoss * (i - 1) + loss) / i;
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }
    const rs = avgLoss > 1e-9 ? avgGain / avgLoss : 100;
    out.push(100 - 100 / (1 + rs));
  }
  return out;
}

function calcMacdSeries(bars: OhlcvBar[]): { macd: number[]; signal: number[]; hist: number[] } {
  const e12 = calcEmaSeries(bars, 12);
  const e26 = calcEmaSeries(bars, 26);
  const macd = e12.map((v, i) => v - (e26[i] ?? v));
  const signal: number[] = [];
  const k = 2 / (9 + 1);
  for (let i = 0; i < macd.length; i++) {
    signal.push(i === 0 ? macd[0] : macd[i] * k + signal[i - 1] * (1 - k));
  }
  const hist = macd.map((v, i) => v - signal[i]);
  return { macd, signal, hist };
}

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

export const ChartToolsView: React.FC<ChartToolsViewProps> = ({
  derivativesMacro,
  screener,
  initialSymbol,
  initialSubTab,
  embeddedTab,
  onSubTabChange,
}) => {
  const [subTab, setSubTab] = useState<ChartSubTab>(embeddedTab || initialSubTab || 'chart_radar');

  useEffect(() => {
    if (embeddedTab) {
      setSubTab(embeddedTab);
    } else if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [embeddedTab, initialSubTab]);

  function selectSubTab(next: ChartSubTab) {
    setSubTab(next);
    onSubTabChange?.(next);
  }
  const [symbol, setSymbol] = useState<string>(initialSymbol || 'BTC');
  const [tf, setTf] = useState<'15m' | '1h' | '4h' | '1d'>('1h');
  const [barMeta, setBarMeta] = useState<{
    source?: string;
    intradayUnavailable?: boolean;
    effectiveTf?: string;
  }>({});
  const [bars, setBars] = useState<OhlcvBar[]>([]);
  const [loadingBars, setLoadingBars] = useState(false);
  const [showEma, setShowEma] = useState(true);
  const [showKama, setShowKama] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showKalman, setShowKalman] = useState(false);
  const [oscPane, setOscPane] = useState<'none' | 'rsi' | 'macd'>('rsi');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [liqCoin, setLiqCoin] = useState<string>('BTC');
  const [showAllSqueeze, setShowAllSqueeze] = useState(false);

  useEffect(() => {
    if (initialSymbol) {
      setSymbol(initialSymbol);
    }
  }, [initialSymbol]);

  useEffect(() => {
    let cancelled = false;
    setLoadingBars(true);
    setHoverIdx(null);
    fetchSymbolBars(symbol, tf).then((res) => {
      if (cancelled) return;
      setBars(res.bars.slice(-90));
      setBarMeta({
        source: res.source,
        intradayUnavailable: res.intradayUnavailable,
        effectiveTf: res.tf || tf,
      });
      setLoadingBars(false);
    });
    return () => {
      cancelled = true;
    };
  }, [symbol, tf]);

  const ema12 = useMemo(() => calcEmaSeries(bars, 12), [bars]);
  const ema34 = useMemo(() => calcEmaSeries(bars, 34), [bars]);
  const kama = useMemo(() => calcKamaSeries(bars), [bars]);
  const kalman = useMemo(() => calcKalmanSeries(bars), [bars]);
  const bb = useMemo(() => calcBollingerSeries(bars, 20, 2), [bars]);
  const rsi = useMemo(() => calcRsiSeries(bars, 14), [bars]);
  const macd = useMemo(() => calcMacdSeries(bars), [bars]);

  const activeBar =
    hoverIdx !== null && bars[hoverIdx] ? bars[hoverIdx] : bars[bars.length - 1] || null;
  const latestEma12 = ema12[ema12.length - 1] || 0;
  const latestEma34 = ema34[ema34.length - 1] || 0;
  const latestRsi = rsi[rsi.length - 1] ?? 50;
  const plainTrendTh = useMemo(() => {
    if (!bars.length) return 'กำลังโหลดแท่งเทียนจริง...';
    const diffPct = ((latestEma12 - latestEma34) / Math.max(1e-9, latestEma34)) * 100;
    if (diffPct > 0.35) {
      return `แนวโน้มระยะสั้นเอียงขึ้น (EMA 12 อยู่เหนือ EMA 34 อยู่ +${diffPct.toFixed(2)}%)`;
    }
    if (diffPct < -0.35) {
      return `แนวโน้มระยะสั้นเอียงลง (EMA 12 อยู่ต่ำกว่า EMA 34 อยู่ ${diffPct.toFixed(2)}%) ระวังไล่ซื้อสวนเทรนด์`;
    }
    return 'เส้นค่าเฉลี่ยพันกัน (ตลาดแกว่งออกข้าง) สัญญาณตามเทรนด์มีโอกาสโดนหลอกง่าย';
  }, [bars.length, latestEma12, latestEma34]);

  // SVG Candlestick + Volume geometry
  const svgW = 760;
  const svgH = 294;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const volBandH = 34;
  const padB = 24;
  const innerW = svgW - padL - padR;
  const priceH = svgH - padT - padB - volBandH - 8;
  const volTop = padT + priceH + 8;

  const { minP, maxP, maxVol, hasVolume } = useMemo(() => {
    if (!bars.length) return { minP: 0, maxP: 1, maxVol: 1, hasVolume: false };
    let lo = Infinity;
    let hi = -Infinity;
    let vMax = 0;
    for (const b of bars) {
      if (b.l < lo) lo = b.l;
      if (b.h > hi) hi = b.h;
      if (typeof b.v === 'number' && b.v > vMax) vMax = b.v;
    }
    const pad = Math.max((hi - lo) * 0.08, hi * 0.002);
    return { minP: lo - pad, maxP: hi + pad, maxVol: Math.max(1, vMax), hasVolume: vMax > 0 };
  }, [bars]);

  const toX = (i: number) => padL + ((i + 0.5) / Math.max(1, bars.length)) * innerW;
  const toY = (p: number) => padT + ((maxP - p) / Math.max(1e-9, maxP - minP)) * priceH;
  const candleW = Math.max(2, Math.min(8, (innerW / Math.max(1, bars.length)) * 0.65));

  const toPath = (arr: number[]) =>
    arr.map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`).join(' ');

  const ema12Path = useMemo(() => toPath(ema12), [ema12, bars.length, minP, maxP]);
  const ema34Path = useMemo(() => toPath(ema34), [ema34, bars.length, minP, maxP]);
  const kamaPath = useMemo(() => toPath(kama), [kama, bars.length, minP, maxP]);
  const kalmanPath = useMemo(() => toPath(kalman), [kalman, bars.length, minP, maxP]);
  const bbUpperPath = useMemo(() => toPath(bb.upper), [bb.upper, bars.length, minP, maxP]);
  const bbLowerPath = useMemo(() => toPath(bb.lower), [bb.lower, bars.length, minP, maxP]);

  const fmtBarTime = (t?: string | number) => {
    if (t === undefined || t === null) return '';
    if (typeof t === 'number') {
      if (!Number.isFinite(t)) return '';
      const ms = t > 1e12 ? t : t * 1000;
      const iso = new Date(ms).toISOString();
      return barMeta.effectiveTf === '1d' ? iso.slice(0, 10) : iso.slice(0, 16).replace('T', ' ');
    }
    return t.length > 10 ? t.slice(0, 16).replace('T', ' ') : t;
  };

  // Restored Screener & Derivatives derived views
  const sectorRanking = screener?.sector_rotation?.sector_ranking || [];
  const maxAbsSector = Math.max(1, ...sectorRanking.map((s) => Math.abs(s.avg_ret_20d_pct)));
  const squeezeItems = screener?.squeeze_radar || [];
  const smartAlerts = screener?.smart_alerts || [];

  const obiEntries = Object.entries(derivativesMacro?.orderbook_imbalance || {});
  const cvdEntries = Object.entries(derivativesMacro?.taker_cvd || {});
  const liqCoins = Object.keys(derivativesMacro?.liquidation_clusters || {});
  const activeLiqCoin = liqCoins.includes(liqCoin) ? liqCoin : liqCoins[0] || 'BTC';
  const activeLiqData = derivativesMacro?.liquidation_clusters?.[activeLiqCoin] || null;
  const macroLiq = derivativesMacro?.macro_liquidity;
  const polymarkets = derivativesMacro?.polymarket_odds || [];

  return (
    <div className="space-y-5">
      {/* Header + Strictly 3 Clean Single-Line Scrollable Subtabs (hidden when embedded in MarketResearchView) */}
      {!embeddedTab && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
              กราฟราคา · อนุพันธ์โลก &amp; โครงสร้างตลาด
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              แท่งเทียนจริง · Sector Rotation · Orderbook/CVD/Liquidation · Fed Liquidity &amp; Alpha Vault
            </p>
          </div>

          <div
            role="tablist"
            aria-label="มุมมองกราฟและเครื่องมือตลาด"
            className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
          >
            {(
              [
                { id: 'chart_radar', label: 'กราฟราคา & สแกนโครงสร้าง' },
                { id: 'derivatives_macro', label: 'อนุพันธ์ · สภาพคล่องโลก · Polymarket' },
                { id: 'alpha_vault', label: 'คลังข้อมูลลับกองทุน (Alpha Vault)' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={subTab === t.id}
                onClick={() => selectSubTab(t.id)}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-md px-3 text-xs font-medium transition ${
                  subTab === t.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== SUBTAB -1: INSTITUTIONAL ALPHA VAULT (REAL CSV/GZ DATA) ==================== */}
      {subTab === 'alpha_vault' && <AlphaVaultPanel />}

      {/* ==================== SUBTAB 1: REAL OHLCV CHART + SECTOR ROTATION + SQUEEZE RADAR ==================== */}
      {subTab === 'chart_radar' && (
        <div className="space-y-5">
          {/* 1. Interactive Real OHLCV Candlestick Chart */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                {CHART_SYMBOLS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSymbol(s)}
                    className={`min-h-[36px] shrink-0 rounded-md px-2.5 font-mono text-xs font-medium transition ${
                      symbol === s
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                  {(['15m', '1h', '4h', '1d'] as const).map((tOpt) => (
                    <button
                      key={tOpt}
                      type="button"
                      onClick={() => setTf(tOpt)}
                      className={`min-h-[34px] rounded-md px-2.5 font-mono text-xs font-medium transition ${
                        tf === tOpt
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tOpt}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={showEma}
                      onChange={(e) => setShowEma(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    EMA 12/34
                  </label>
                  <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                    <input
                      type="checkbox"
                      checked={showKama}
                      onChange={(e) => setShowKama(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    KAMA (Adaptive)
                  </label>
                  <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-indigo-700 dark:text-indigo-400">
                    <input
                      type="checkbox"
                      checked={showBollinger}
                      onChange={(e) => setShowBollinger(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    BB (20,2σ)
                  </label>
                  <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-fuchsia-700 dark:text-fuchsia-400">
                    <input
                      type="checkbox"
                      checked={showKalman}
                      onChange={(e) => setShowKalman(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-fuchsia-600 focus:ring-fuchsia-500"
                    />
                    Kalman
                  </label>
                  <select
                    aria-label="อินดิเคเตอร์แผงล่าง (Oscillator)"
                    value={oscPane}
                    onChange={(e) => setOscPane(e.target.value as 'none' | 'rsi' | 'macd')}
                    className="min-h-[32px] rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option value="rsi">แผงล่าง: RSI (14)</option>
                    <option value="macd">แผงล่าง: MACD</option>
                    <option value="none">ซ่อนแผงล่าง</option>
                  </select>
                </div>
              </div>
            </div>

            {barMeta.intradayUnavailable && (
              <div className="mt-2 rounded-lg bg-amber-50/80 px-3 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                สินทรัพย์หุ้น/ดัชนีแสดงข้อมูลรายวัน (1d) จาก CSV (ยังไม่มีฟีดรายชั่วโมงสาธารณะ)
              </div>
            )}

            {/* Plain-Thai Trend Read + OHLC Crosshair Strip */}
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-y border-slate-100 py-2 text-xs dark:border-slate-800">
              <span className="text-slate-700 dark:text-slate-300">{plainTrendTh}</span>
              {activeBar && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {fmtBarTime(activeBar.t)} · O {activeBar.o.toFixed(2)} · H {activeBar.h.toFixed(2)} · L {activeBar.l.toFixed(2)} · C{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{activeBar.c.toFixed(2)}</strong>
                  {typeof activeBar.v === 'number' && activeBar.v > 0
                    ? ` · V ${Math.round(activeBar.v).toLocaleString('en-US')}`
                    : ''}
                </span>
              )}
            </div>

            <div className="mt-3 w-full overflow-x-auto">
              {loadingBars ? (
                <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                  กำลังโหลดแท่งเทียนจริงของ {symbol}...
                </div>
              ) : bars.length < 5 ? (
                <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                  ไม่พบข้อมูลแท่งเทียนสำหรับ {symbol}
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="h-72 w-full min-w-[340px] select-none"
                  role="img"
                  aria-label={`กราฟแท่งเทียนราคาจริงของ ${symbol}`}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = padT + frac * priceH;
                    const price = maxP - frac * (maxP - minP);
                    return (
                      <g key={frac}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={svgW - padR}
                          y2={y}
                          stroke="currentColor"
                          className="text-slate-100 dark:text-slate-800"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-slate-400 font-mono text-[10px]"
                        >
                          {price >= 1000 ? price.toFixed(0) : price.toFixed(2)}
                        </text>
                      </g>
                    );
                  })}

                  {bars.map((b, i) => {
                    const x = toX(i);
                    const up = b.c >= b.o;
                    const yTop = toY(Math.max(b.o, b.c));
                    const yBot = toY(Math.min(b.o, b.c));
                    const bodyH = Math.max(1.5, yBot - yTop);
                    const cls = up
                      ? 'fill-emerald-500 stroke-emerald-500 dark:fill-emerald-400 dark:stroke-emerald-400'
                      : 'fill-rose-500 stroke-rose-500 dark:fill-rose-400 dark:stroke-rose-400';
                    const vH = hasVolume && b.v ? Math.max(1, (b.v / maxVol) * volBandH) : 0;
                    const vY = volTop + volBandH - vH;
                    return (
                      <g key={i} onMouseEnter={() => setHoverIdx(i)} className="cursor-crosshair">
                        <line x1={x} y1={toY(b.h)} x2={x} y2={toY(b.l)} strokeWidth={1} className={cls} />
                        <rect
                          x={x - candleW / 2}
                          y={yTop}
                          width={candleW}
                          height={bodyH}
                          rx={0.5}
                          className={cls}
                        />
                        {hasVolume && vH > 0 && (
                          <rect
                            x={x - candleW / 2}
                            y={vY}
                            width={candleW}
                            height={vH}
                            opacity={0.45}
                            className={up ? 'fill-emerald-500 dark:fill-emerald-400' : 'fill-rose-500 dark:fill-rose-400'}
                          />
                        )}
                      </g>
                    );
                  })}

                  {!hasVolume && (
                    <text
                      x={padL + 6}
                      y={volTop + volBandH / 2 + 3}
                      className="fill-slate-400 text-[10px]"
                    >
                      ไม่มีข้อมูล Volume (ดัชนี)
                    </text>
                  )}

                  {showBollinger && (
                    <>
                      <path
                        d={bbUpperPath}
                        fill="none"
                        strokeWidth={1.1}
                        strokeDasharray="3 3"
                        className="stroke-indigo-400/80 dark:stroke-indigo-400/70"
                      />
                      <path
                        d={bbLowerPath}
                        fill="none"
                        strokeWidth={1.1}
                        strokeDasharray="3 3"
                        className="stroke-indigo-400/80 dark:stroke-indigo-400/70"
                      />
                    </>
                  )}

                  {showEma && (
                    <>
                      <path
                        d={ema12Path}
                        fill="none"
                        strokeWidth={1.5}
                        className="stroke-sky-500 dark:stroke-sky-400"
                      />
                      <path
                        d={ema34Path}
                        fill="none"
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        className="stroke-amber-500 dark:stroke-amber-400"
                      />
                    </>
                  )}

                  {showKama && (
                    <path
                      d={kamaPath}
                      fill="none"
                      strokeWidth={1.8}
                      className="stroke-emerald-600 dark:stroke-emerald-400"
                    />
                  )}

                  {showKalman && (
                    <path
                      d={kalmanPath}
                      fill="none"
                      strokeWidth={1.6}
                      strokeDasharray="6 2"
                      className="stroke-fuchsia-500 dark:stroke-fuchsia-400"
                    />
                  )}

                  {hoverIdx !== null && bars[hoverIdx] && (
                    <line
                      x1={toX(hoverIdx)}
                      y1={padT}
                      x2={toX(hoverIdx)}
                      y2={svgH - padB}
                      stroke="currentColor"
                      strokeDasharray="2 2"
                      className="text-slate-400"
                    />
                  )}

                  <text x={padL} y={svgH - 6} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
                    {fmtBarTime(bars[0]?.t)}
                  </text>
                  <text
                    x={padL + innerW / 2}
                    y={svgH - 6}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                  >
                    {fmtBarTime(bars[Math.floor(bars.length / 2)]?.t)}
                  </text>
                  <text
                    x={svgW - padR}
                    y={svgH - 6}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                  >
                    {fmtBarTime(bars[bars.length - 1]?.t)}
                  </text>
                </svg>
              )}

              {/* Oscillator Sub-Pane (RSI 14 or MACD 12/26/9) */}
              {!loadingBars && bars.length >= 5 && oscPane !== 'none' && (
                <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-medium">
                      {oscPane === 'rsi'
                        ? `RSI (14) · ล่าสุด ${latestRsi.toFixed(1)} (${latestRsi >= 70 ? 'Overbought' : latestRsi <= 30 ? 'Oversold' : 'กลาง'})`
                        : `MACD (12, 26, 9) · Hist ${(macd.hist[macd.hist.length - 1] ?? 0).toFixed(3)}`}
                    </span>
                    <span className="font-mono">
                      {oscPane === 'rsi' ? 'เส้นอ้างอิง 70 / 30' : 'MACD (ฟ้า) · Signal (ส้ม)'}
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${svgW} 84`}
                    className="h-20 w-full min-w-[340px] select-none"
                    role="img"
                    aria-label={oscPane === 'rsi' ? `กราฟ RSI 14 ของ ${symbol}` : `กราฟ MACD ของ ${symbol}`}
                  >
                    {oscPane === 'rsi' ? (
                      <>
                        {[70, 50, 30].map((lvl) => {
                          const y = 8 + ((100 - lvl) / 100) * 68;
                          return (
                            <g key={lvl}>
                              <line
                                x1={padL}
                                y1={y}
                                x2={svgW - padR}
                                y2={y}
                                stroke="currentColor"
                                strokeDasharray={lvl === 50 ? '2 2' : '4 3'}
                                className="text-slate-200 dark:text-slate-800"
                              />
                              <text x={padL - 6} y={y + 3} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">
                                {lvl}
                              </text>
                            </g>
                          );
                        })}
                        <path
                          d={rsi
                            .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${(8 + ((100 - v) / 100) * 68).toFixed(1)}`)
                            .join(' ')}
                          fill="none"
                          strokeWidth={1.6}
                          className="stroke-sky-600 dark:stroke-sky-400"
                        />
                      </>
                    ) : (
                      (() => {
                        const maxAbs = Math.max(
                          1e-6,
                          ...macd.macd.map(Math.abs),
                          ...macd.signal.map(Math.abs)
                        );
                        const mapY = (val: number) => 42 - (val / maxAbs) * 32;
                        return (
                          <>
                            <line
                              x1={padL}
                              y1={42}
                              x2={svgW - padR}
                              y2={42}
                              stroke="currentColor"
                              className="text-slate-200 dark:text-slate-800"
                            />
                            {macd.hist.map((hVal, i) => {
                              const y = mapY(hVal);
                              return (
                                <rect
                                  key={i}
                                  x={toX(i) - candleW / 2}
                                  y={Math.min(42, y)}
                                  width={candleW}
                                  height={Math.max(1, Math.abs(y - 42))}
                                  opacity={0.5}
                                  className={hVal >= 0 ? 'fill-emerald-500' : 'fill-rose-500'}
                                />
                              );
                            })}
                            <path
                              d={macd.macd
                                .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${mapY(v).toFixed(1)}`)
                                .join(' ')}
                              fill="none"
                              strokeWidth={1.4}
                              className="stroke-sky-600 dark:stroke-sky-400"
                            />
                            <path
                              d={macd.signal
                                .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${mapY(v).toFixed(1)}`)
                                .join(' ')}
                              fill="none"
                              strokeWidth={1.4}
                              className="stroke-amber-500 dark:stroke-amber-400"
                            />
                          </>
                        );
                      })()
                    )}
                  </svg>
                </div>
              )}
            </div>
          </section>

          {/* 2. Restored Sector Rotation + Volatility Squeeze Radar */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Sector Rotation Bar Chart */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    กระแสเงินหมุนกลุ่ม (Sector Rotation · 20 วัน)
                  </h2>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  เงินไหลเข้ากลุ่มไหน / ออกกลุ่มไหน
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {sectorRanking.map((sec) => {
                  const pct = sec.avg_ret_20d_pct;
                  const widthPct = Math.min(100, (Math.abs(pct) / maxAbsSector) * 100);
                  const pos = pct >= 0;
                  return (
                    <div key={sec.sector} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {sec.sector}{' '}
                          <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            ({sec.n} สินทรัพย์)
                          </span>
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            pos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtPct(pct)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            pos ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-rose-500 dark:bg-rose-400'
                          }`}
                          style={{ width: `${Math.max(4, widthPct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {sectorRanking.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีข้อมูล Sector Rotation ในรอบนี้
                  </p>
                )}
              </div>
            </div>

            {/* Volatility Squeeze Radar & Smart Alerts */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    เรดาร์บีบอัดความผันผวน (Volatility Squeeze Radar)
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {squeezeItems.filter((s) => s.squeeze).length} ตัวกำลังบีบอัด · ทั้งหมด {squeezeItems.length} ตัว
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                สินทรัพย์ที่ความผันผวนระยะสั้น (20D) บีบแคบกว่าค่าเฉลี่ย 60D มักเตรียมระเบิดทิศทางแรง
              </p>

              <div className="mt-3 max-h-60 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-1.5 pr-2 font-medium">สินทรัพย์</th>
                      <th className="px-2 py-1.5 text-right font-medium">Vol 20D / 60D</th>
                      <th className="px-2 py-1.5 text-right font-medium">อัตราส่วน</th>
                      <th className="pl-2 py-1.5 text-right font-medium">สถานะ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(showAllSqueeze ? squeezeItems : squeezeItems.slice(0, 10)).map((sq) => (
                      <tr
                        key={sq.symbol}
                        onClick={() => {
                          setSymbol(sq.symbol);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <td className="py-2 pr-2 font-mono font-semibold text-sky-700 hover:underline dark:text-sky-400">
                          {sq.symbol}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {sq.vol_20d_pct.toFixed(1)}% / {sq.vol_60d_pct.toFixed(1)}%
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {sq.ratio.toFixed(2)}×
                        </td>
                        <td className="pl-2 py-2 text-right font-medium">
                          {sq.squeeze ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              Squeeze (P{Math.round(sq.vol_percentile_1y)})
                            </span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">ปกติ</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {squeezeItems.length > 10 && (
                <button
                  type="button"
                  onClick={() => setShowAllSqueeze((v) => !v)}
                  className="mt-2 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
                >
                  {showAllSqueeze ? 'ย่อเหลือ 10 อันดับแรก' : `แสดงทั้งหมด (${squeezeItems.length} สินทรัพย์)`}
                </button>
              )}

              {smartAlerts.length > 0 && (
                <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    แจ้งเตือนโครงสร้างล่าสุด (Smart Alerts · คลิกเพื่อเปิดกราฟ)
                  </div>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                    {smartAlerts.slice(0, 4).map((al, i) => (
                      <li key={i}>
                        •{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setSymbol(al.asset);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="font-mono font-semibold text-sky-700 hover:underline dark:text-sky-400"
                        >
                          {al.asset}
                        </button>
                        : {al.msg}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ==================== SUBTAB 2: DERIVATIVES, ORDERBOOK, LIQUIDATIONS, FED LIQUIDITY & POLYMARKET ==================== */}
      {subTab === 'derivatives_macro' && (
        <div className="space-y-5">
          {/* Row 1: Orderbook Imbalance + Taker CVD */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Orderbook Imbalance */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  แรงซื้อ-ขายในสมุดคำสั่ง (Orderbook Imbalance · Bid vs Ask)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                เทียบกำแพงตั้งรับซื้อ (Bid) กับกำแพงตั้งขวางขาย (Ask) บนกระดานเทรดจริง
              </p>

              <div className="mt-4 space-y-3">
                {obiEntries.map(([coin, ob]) => {
                  const total = Math.max(1, ob.bid_usd_k + ob.ask_usd_k);
                  const bidPct = (ob.bid_usd_k / total) * 100;
                  return (
                    <div key={coin} className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {coin}{' '}
                          <span className="font-sans text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            · {ob.bias} (Spread {ob.spread_bps.toFixed(1)} bps)
                          </span>
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            ob.obi_pct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          OBI {fmtPct(ob.obi_pct)}
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-rose-500/80 dark:bg-rose-500/70">
                        <div
                          className="h-full bg-emerald-500 dark:bg-emerald-400"
                          style={{ width: `${Math.max(5, Math.min(95, bidPct))}%` }}
                        />
                      </div>
                      <div className="flex justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                        <span>Bid ${ob.bid_usd_k.toFixed(0)}k ({bidPct.toFixed(0)}%)</span>
                        <span>Ask ${ob.ask_usd_k.toFixed(0)}k ({(100 - bidPct).toFixed(0)}%)</span>
                      </div>
                    </div>
                  );
                })}
                {obiEntries.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">ยังไม่มีข้อมูล Orderbook</p>
                )}
              </div>
            </div>

            {/* Taker CVD */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  แรงเคาะซื้อ-ขายจริง (Taker CVD Pressure)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                วัดแรงเคาะขวา (Aggressive Buy) หักลบแรงทุบซ้าย (Aggressive Sell) เพื่อดูว่าเงินจริงเข้าหรือออก
              </p>

              <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                {cvdEntries.map(([coin, cvd]) => {
                  const pos = cvd.net_cvd_usd_m >= 0;
                  return (
                    <div key={coin} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs">
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {coin}{' '}
                          <span className="font-sans text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            · {cvd.pressure}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          ซื้อ ${cvd.taker_buy_usd_m.toFixed(2)}M · ขาย ${cvd.taker_sell_usd_m.toFixed(2)}M (Buy{' '}
                          {cvd.taker_buy_pct.toFixed(1)}%)
                        </div>
                      </div>
                      <div
                        className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                          pos
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pos ? '+' : ''}${cvd.net_cvd_usd_m.toFixed(2)}M
                      </div>
                    </div>
                  );
                })}
                {cvdEntries.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">ยังไม่มีข้อมูล Taker CVD</p>
                )}
              </div>
            </div>
          </section>

          {/* Row 2: Liquidation Magnet Zones (50x / 25x / 10x) */}
          {activeLiqData && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Flame className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      โซนคาดการณ์ล้างพอร์ต Leverage 50×/25×/10× (Estimated · Spot Reference ${activeLiqData.spot.toLocaleString('en-US')})
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    ระดับราคาที่นักเทรด Leverage 50× / 25× / 10× ถูกบังคับปิดโพซิชัน (มักเป็นจุดที่ราคาวิ่งไปกวาด Stop)
                  </p>
                </div>

                <div className="flex gap-1.5">
                  {liqCoins.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setLiqCoin(c)}
                      className={`min-h-[36px] rounded-md px-3 font-mono text-xs font-medium transition ${
                        activeLiqCoin === c
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-rose-200/70 bg-rose-50/40 p-3.5 dark:border-rose-900/40 dark:bg-rose-950/20">
                  <div className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                    โซนล้างพอร์ตฝั่ง Long (ต่ำกว่าราคาปัจจุบัน)
                  </div>
                  <div className="mt-2 divide-y divide-rose-200/60 dark:divide-rose-900/40 text-xs">
                    {(activeLiqData.long_liq_zones || []).map((z, idx) => (
                      <div key={idx} className="flex items-center justify-between py-2 font-mono tabular-nums">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {z.leverage} @ ${z.price.toLocaleString('en-US')}
                        </span>
                        <span className="text-rose-600 dark:text-rose-400">
                          {z.dist_pct.toFixed(1)}% · ประมาณ ${z.est_usd_m.toFixed(0)}M
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/40 p-3.5 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    โซนล้างพอร์ตฝั่ง Short (สูงกว่าราคาปัจจุบัน · เสี่ยง Short Squeeze)
                  </div>
                  <div className="mt-2 divide-y divide-emerald-200/60 dark:divide-emerald-900/40 text-xs">
                    {(activeLiqData.short_liq_zones || []).map((z, idx) => (
                      <div key={idx} className="flex items-center justify-between py-2 font-mono tabular-nums">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {z.leverage} @ ${z.price.toLocaleString('en-US')}
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{z.dist_pct.toFixed(1)}% · ประมาณ ${z.est_usd_m.toFixed(0)}M
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Row 3: Global Macro Liquidity + Polymarket Odds */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Fed Net Liquidity & Macro Credit */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
              <div className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  สภาพคล่องโลก &amp; ความตึงตัวสินเชื่อ (Fed Net Liquidity)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ตัวชี้วัดเงินในระบบธนาคารกลางสหรัฐฯ (งบดุล Fed − TGA − RRP) และส่วนต่างดอกเบี้ยหุ้นกู้เสี่ยงสูง
              </p>

              {macroLiq ? (
                <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Fed Net Liquidity
                    </div>
                    <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                      ${macroLiq.fed_net_liquidity?.net_liq_usd_bn?.toFixed(0) ?? '—'}B
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      4W: {macroLiq.fed_net_liquidity?.delta_4w_usd_bn !== undefined
                        ? `${macroLiq.fed_net_liquidity.delta_4w_usd_bn >= 0 ? '+' : ''}$${macroLiq.fed_net_liquidity.delta_4w_usd_bn.toFixed(1)}B`
                        : '—'}{' '}
                      · {macroLiq.fed_net_liquidity?.regime || '—'}
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      HY Credit OAS (ความเครียดหุ้นกู้)
                    </div>
                    <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                      {macroLiq.hy_credit_oas_pct?.toFixed(2) ?? '—'}%
                    </div>
                    <div className="mt-0.5 font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      {(macroLiq.hy_credit_oas_pct ?? 0) > 4.5
                        ? 'ตึงตัวสูง เสี่ยงวิกฤตสินเชื่อ'
                        : 'อยู่ในโซนปกติ ยังไม่เกิดวิกฤต'}
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Yield Curve (10Y-2Y / 10Y-3M)
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {fmtPct(macroLiq.yield_curve_10y2y)} / {fmtPct(macroLiq.yield_curve_10y3m)}
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      Real Yield 10Y · US M2 YoY
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                      {macroLiq.real_yield_10y_pct?.toFixed(2) ?? '—'}% ·{' '}
                      {fmtPct(macroLiq.us_m2_yoy_pct)}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                  ยังไม่มีข้อมูล Fed Net Liquidity
                </p>
              )}
            </div>

            {/* Polymarket Prediction Odds */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตลาดทำนายเหตุการณ์โลก (Polymarket Odds)
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  ราคาเดิมพันด้วยเงินจริง
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ดูความน่าจะเป็นที่ตลาดเงินจริงให้น้ำหนักต่อเหตุการณ์ดอกเบี้ยและมหภาค
              </p>

              <div className="mt-4 space-y-3">
                {polymarkets.slice(0, 6).map((pm, idx) => (
                  <div key={idx} className="space-y-1 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-slate-800 dark:text-slate-200">{pm.question}</span>
                      <span className="shrink-0 font-mono font-bold tabular-nums text-sky-700 dark:text-sky-400">
                        YES {pm.yes_pct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                        style={{ width: `${Math.max(2, Math.min(100, pm.yes_pct))}%` }}
                      />
                    </div>
                    {typeof pm.vol_24h_usd_k === 'number' && (
                      <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                        วอลุ่ม 24 ชม.: ${pm.vol_24h_usd_k.toLocaleString('en-US')}k
                      </div>
                    )}
                  </div>
                ))}
                {polymarkets.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีรายการ Polymarket ในรอบข้อมูลนี้
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
