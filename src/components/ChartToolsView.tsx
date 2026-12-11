import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Download,
  ExternalLink,
  Moon,
  Sun,
} from 'lucide-react';
import type { ExperimentMemoryState, OhlcvBar } from '../lib/experimentEngine';
import type { InstitutionalQuantData } from '../lib/apiClient';
import { fetchSymbolBars } from '../lib/apiClient';

interface ChartToolsViewProps {
  institutional: InstitutionalQuantData | null;
  memory: ExperimentMemoryState | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const CHART_SYMBOLS = ['BTC', 'ETH', 'SOL', 'GOLD', 'SPY', 'NVDA', 'AAPL', 'TSLA'] as const;

function calcEmaSeries(bars: OhlcvBar[], period: number): number[] {
  if (!bars.length) return [];
  const k = 2 / (period + 1);
  const out = [bars[0].c];
  for (let i = 1; i < bars.length; i++) {
    out.push(bars[i].c * k + out[i - 1] * (1 - k));
  }
  return out;
}

export const ChartToolsView: React.FC<ChartToolsViewProps> = ({
  institutional,
  memory,
  theme,
  onToggleTheme,
  onNotify,
}) => {
  const [symbol, setSymbol] = useState<string>('BTC');
  const [bars, setBars] = useState<OhlcvBar[]>([]);
  const [loadingBars, setLoadingBars] = useState(false);
  const [showEma, setShowEma] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [expertOpen, setExpertOpen] = useState(false);

  // Optional Firebase Cloud Sync state
  const [cloudUser, setCloudUser] = useState<{
    uid: string;
    email: string | null;
    displayName: string | null;
  } | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);

  useEffect(() => {
    const syncApi = window.ALINA_CLOUD_SYNC;
    if (!syncApi) return;
    setCloudUser(syncApi.getUser());
    return syncApi.onAuth((u) => {
      setCloudUser(u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadingBars(true);
    setHoverIdx(null);
    fetchSymbolBars(symbol).then((res) => {
      if (cancelled) return;
      setBars(res.bars.slice(-90));
      setLoadingBars(false);
    });
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const ema12 = useMemo(() => calcEmaSeries(bars, 12), [bars]);
  const ema34 = useMemo(() => calcEmaSeries(bars, 34), [bars]);

  const activeBar = hoverIdx !== null && bars[hoverIdx] ? bars[hoverIdx] : bars[bars.length - 1] || null;
  const latestEma12 = ema12[ema12.length - 1] || 0;
  const latestEma34 = ema34[ema34.length - 1] || 0;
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

  async function handleCloudSignIn() {
    const api = window.ALINA_CLOUD_SYNC;
    if (!api) {
      onNotify('โหมด Cloud Sync ยังไม่พร้อมใช้งานในสภาพแวดล้อมนี้ (ข้อมูลยังบันทึกในเครื่องได้เต็มที่)', 'info');
      return;
    }
    setSyncingCloud(true);
    try {
      await api.signIn();
      onNotify('เชื่อมต่อบัญชี Google Cloud Sync เรียบร้อยแล้ว', 'success');
    } catch {
      onNotify('ยกเลิกการเข้าสู่ระบบ หรือเบราว์เซอร์บล็อกหน้าต่างป๊อปอัป', 'error');
    } finally {
      setSyncingCloud(false);
    }
  }

  async function handleCloudPush() {
    const api = window.ALINA_CLOUD_SYNC;
    if (!api || !cloudUser) return;
    setSyncingCloud(true);
    try {
      const latest = memory?.cycles?.[0];
      const res = await api.pushRecords([
        {
          id: `exp_summary_${memory?.totalCycles ?? 0}`,
          category: 'journal',
          title: `ALINA Experiment Summary · รอบที่ ${memory?.totalCycles ?? 0}`,
          symbol: latest?.symbol || 'PORTFOLIO',
          status: 'active',
          numericValue: latest?.championOos?.netReturnPct ?? 0,
          notes: latest?.lessonTh || 'บันทึกผลทดลองอัตโนมัติ',
        },
      ]);
      onNotify(`ซิงก์ข้อมูลขึ้น Cloud สำเร็จ (${res.synced} รายการ)`, 'success');
    } catch {
      onNotify('ไม่สามารถซิงก์ขึ้น Cloud ได้ชั่วคราว ข้อมูลในเครื่องยังปลอดภัยครบถ้วน', 'error');
    } finally {
      setSyncingCloud(false);
    }
  }

  // SVG Candlestick geometry
  const svgW = 760;
  const svgH = 260;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;

  const { minP, maxP } = useMemo(() => {
    if (!bars.length) return { minP: 0, maxP: 1 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of bars) {
      if (b.l < lo) lo = b.l;
      if (b.h > hi) hi = b.h;
    }
    const pad = Math.max((hi - lo) * 0.08, hi * 0.002);
    return { minP: lo - pad, maxP: hi + pad };
  }, [bars]);

  const toX = (i: number) => padL + ((i + 0.5) / Math.max(1, bars.length)) * innerW;
  const toY = (p: number) => padT + ((maxP - p) / Math.max(1e-9, maxP - minP)) * innerH;
  const candleW = Math.max(2, Math.min(8, (innerW / Math.max(1, bars.length)) * 0.65));

  const ema12Path = useMemo(
    () =>
      ema12
        .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`)
        .join(' '),
    [ema12, bars.length, minP, maxP]
  );
  const ema34Path = useMemo(
    () =>
      ema34
        .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`)
        .join(' '),
    [ema34, bars.length, minP, maxP]
  );

  const hrpWeights = Object.entries(institutional?.hrp_portfolio?.weights || {}).sort(
    (a, b) => b[1] - a[1]
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
          กราฟราคาจริง · สำรองข้อมูล & ตั้งค่า
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          แท่งเทียนจริงรายชั่วโมงจากระบบ + ส่งออกประวัติการทดลองถาวร + ลิ้นชักโหมดผู้เชี่ยวชาญ (พับเก็บได้)
        </p>
      </div>

      {/* 1. Interactive Real OHLCV Candlestick Chart */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CHART_SYMBOLS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSymbol(s)}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition ${
                  symbol === s
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={showEma}
              onChange={(e) => setShowEma(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            แสดงเส้น EMA 12 / EMA 34
          </label>
        </div>

        {/* Plain-Thai Trend Read + OHLC Crosshair Strip */}
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-y border-slate-100 py-2 text-xs dark:border-slate-800">
          <span className="text-slate-700 dark:text-slate-300">{plainTrendTh}</span>
          {activeBar && (
            <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              O {activeBar.o.toFixed(2)} · H {activeBar.h.toFixed(2)} · L {activeBar.l.toFixed(2)} · C{' '}
              <strong className="text-slate-900 dark:text-slate-100">{activeBar.c.toFixed(2)}</strong>
            </span>
          )}
        </div>

        <div className="mt-3 w-full overflow-x-auto">
          {loadingBars ? (
            <div className="flex h-60 items-center justify-center text-xs text-slate-500">
              กำลังโหลดแท่งเทียนจริงของ {symbol}...
            </div>
          ) : bars.length < 5 ? (
            <div className="flex h-60 items-center justify-center text-xs text-slate-500">
              ไม่พบข้อมูลแท่งเทียนสำหรับ {symbol}
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="h-64 w-full min-w-[340px] select-none"
              role="img"
              aria-label={`กราฟแท่งเทียนราคาจริงของ ${symbol}`}
              onMouseLeave={() => setHoverIdx(null)}
            >
              {/* Horizontal price grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + frac * innerH;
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

              {/* Candles */}
              {bars.map((b, i) => {
                const x = toX(i);
                const up = b.c >= b.o;
                const yTop = toY(Math.max(b.o, b.c));
                const yBot = toY(Math.min(b.o, b.c));
                const bodyH = Math.max(1.5, yBot - yTop);
                const cls = up
                  ? 'fill-emerald-500 stroke-emerald-500 dark:fill-emerald-400 dark:stroke-emerald-400'
                  : 'fill-rose-500 stroke-rose-500 dark:fill-rose-400 dark:stroke-rose-400';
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
                  </g>
                );
              })}

              {/* EMA Overlays */}
              {showEma && (
                <>
                  <path
                    d={ema12Path}
                    fill="none"
                    strokeWidth={1.6}
                    className="stroke-sky-500 dark:stroke-sky-400"
                  />
                  <path
                    d={ema34Path}
                    fill="none"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    className="stroke-amber-500 dark:stroke-amber-400"
                  />
                </>
              )}

              {/* Hover vertical crosshair */}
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
            </svg>
          )}
        </div>
      </section>

      {/* 2. Unified Memory Backup, Optional Cloud Sync & Display Settings */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            บันทึกถาวร & ส่งออกสมุดทดลอง (Backup)
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ประวัติการทดลอง Walk-Forward สุสานสูตรพัง และพอร์ตจำลองถูกบันทึกลงดิสก์อัตโนมัติ คุณสามารถดาวน์โหลดไฟล์ JSON เก็บไว้ตรวจสอบหรือย้ายเครื่องได้ทุกเมื่อ
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a
              href="/api/lab/export"
              download="alina-clean-memory-export.json"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <Download className="h-3.5 w-3.5" />
              ดาวน์โหลดข้อมูลทั้งหมด (JSON)
            </a>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง (Light)' : 'เปลี่ยนเป็นโหมดมืด (Dark)'}
            </button>
          </div>
        </div>

        {/* Optional Firebase Cloud Sync */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            {cloudUser ? (
              <Cloud className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <CloudOff className="h-4 w-4 text-slate-400" />
            )}
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ซิงก์ข้ามเครื่อง (เลือกเปิด-ปิดเองได้)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ค่าเริ่มต้นเก็บข้อมูลปลอดภัยในเครื่องและเซิร์ฟเวอร์โดยไม่ต้องล็อกอิน หากต้องการซิงก์ข้ามเครื่องสามารถเชื่อมต่อ Google ได้ที่นี่
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {cloudUser ? (
              <>
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  เชื่อมต่อแล้ว: {cloudUser.email || cloudUser.displayName}
                </span>
                <button
                  type="button"
                  disabled={syncingCloud}
                  onClick={handleCloudPush}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  ซิงก์ผลทดลองตอนนี้
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await window.ALINA_CLOUD_SYNC?.signOut();
                    onNotify('ออกจากระบบ Cloud Sync แล้ว (กลับไปใช้โหมดในเครื่อง)', 'info');
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  ปิดซิงก์
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={syncingCloud}
                onClick={handleCloudSignIn}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {syncingCloud ? 'กำลังเชื่อมต่อ...' : 'เปิด Cloud Sync ด้วยบัญชี Google (ไม่บังคับ)'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 3. Collapsible Expert Quant Drawer (Progressive Disclosure — zero clutter by default) */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setExpertOpen((v) => !v)}
          aria-expanded={expertOpen}
          className="flex w-full items-center justify-between px-5 py-4 text-left"
        >
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ลิ้นชักโหมดผู้เชี่ยวชาญ (Institutional Quant Diagnostics)
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              ดูค่าสถิติเชิงลึก CPCV PBO · DSR · สัดส่วนพอร์ต Ledoit-Wolf HRP · Options IV (พับเก็บไว้เพื่อไม่ให้หน้าหลักรก)
            </div>
          </div>
          {expertOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </button>

        {expertOpen && (
          <div className="space-y-4 border-t border-slate-200 p-5 text-xs dark:border-slate-800">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <div className="text-slate-500 dark:text-slate-400">
                  โอกาสฟิตอดีตหลอก (CPCV PBO)
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                  {institutional?.cpcv_pbo?.pbo_pct?.toFixed(1) ?? '—'}%
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  ยิ่งเกิน 50% แปลว่าสูตรย้อนหลังเสี่ยงหลอกสูง ต้องวัดด้วยข้อมูลจริง OOS เท่านั้น
                </p>
              </div>

              <div>
                <div className="text-slate-500 dark:text-slate-400">
                  โอกาสชนะไม่ใช่ฟลุ๊ค (Deflated Sharpe)
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {institutional?.dsr?.dsr_prob !== undefined
                    ? `${(institutional.dsr.dsr_prob * 100).toFixed(1)}%`
                    : '—'}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  ประเมินหลังหักจำนวนสูตรที่ลองสุ่มไปแล้ว (ยิ่งใกล้ 95% ยิ่งมั่นใจ)
                </p>
              </div>

              <div>
                <div className="text-slate-500 dark:text-slate-400">
                  ความผันผวนพอร์ต HRP ต่อปี
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {institutional?.hrp_portfolio?.portfolio_vol_ann_pct?.toFixed(1) ?? '—'}%
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  จัดน้ำหนักกระจายความเสี่ยงแบบ Ledoit-Wolf Shrinkage
                </p>
              </div>
            </div>

            {hrpWeights.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  น้ำหนักกระจายความเสี่ยงแนะนำ (Ledoit-Wolf HRP)
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {hrpWeights.slice(0, 8).map(([sym, w]) => (
                    <span key={sym}>
                      {sym}: {(w * 100).toFixed(1)}%
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                เวอร์ชันเดิมถูกเก็บสำรองไว้อย่างปลอดภัย ไม่มีการลบไฟล์เก่า
              </span>
              <a
                href="/legacy_v1.html"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
              >
                เปิดหน้าเก่ารุ่นสำรอง (Legacy v1)
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
