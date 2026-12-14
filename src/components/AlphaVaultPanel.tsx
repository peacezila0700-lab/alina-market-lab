import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Coins,
  Flame,
  Globe2,
  Landmark,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { fetchAlphaVault, type AlphaVaultPayload } from '../lib/apiClient';

/** Compact SVG chart for Dark Pool DIX (45-day trend) */
const DixTrendSvg: React.FC<{ series: AlphaVaultPayload['dixGex']['series'] }> = ({ series }) => {
  const pts = series.length >= 2 ? series : [{ date: '', price: 0, dixPct: 42, gexUsdM: 0 }, { date: '', price: 0, dixPct: 43, gexUsdM: 0 }];
  const vals = pts.map((p) => p.dixPct);
  const minV = Math.min(35, ...vals);
  const maxV = Math.max(50, ...vals);
  const w = 520;
  const h = 132;
  const padL = 38;
  const padR = 12;
  const padT = 14;
  const padB = 20;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const toY = (v: number) => padT + ((maxV - v) / Math.max(1e-6, maxV - minV)) * innerH;
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.dixPct).toFixed(1)}`).join(' ');
  const y45 = toY(45);

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full min-w-[280px]" role="img" aria-label="กราฟ Dark Pool DIX ย้อนหลัง">
        <line x1={padL} y1={y45} x2={w - padR} y2={y45} stroke="currentColor" strokeDasharray="3 3" className="text-emerald-500/60" />
        <text x={padL - 5} y={y45 + 3} textAnchor="end" className="fill-emerald-500 font-mono text-[9px]">45%</text>
        <text x={padL - 5} y={padT + 4} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{maxV.toFixed(0)}%</text>
        <text x={padL - 5} y={padT + innerH} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{minV.toFixed(0)}%</text>
        <path d={line} fill="none" strokeWidth={2} className="stroke-sky-600 dark:stroke-sky-400" />
        <text x={padL} y={h - 4} className="fill-slate-500 font-mono text-[9px]">{pts[0]?.date}</text>
        <text x={w - padR} y={h - 4} textAnchor="end" className="fill-slate-500 font-mono text-[9px]">{pts[pts.length - 1]?.date}</text>
      </svg>
    </div>
  );
};

/** Compact SVG chart for Deribit BTC Options IV Term Structure */
const IvTermSvg: React.FC<{ points: AlphaVaultPayload['deribitOptions']['termStructure'] }> = ({ points }) => {
  const pts = points.length >= 2 ? points : [{ expiryDt: '—', dte: 7, atmIvPct: 50 }, { expiryDt: '—', dte: 90, atmIvPct: 55 }];
  const vals = pts.map((p) => p.atmIvPct);
  const minV = Math.max(0, Math.min(...vals) - 4);
  const maxV = Math.max(...vals) + 4;
  const w = 520;
  const h = 132;
  const padL = 38;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const toY = (v: number) => padT + ((maxV - v) / Math.max(1e-6, maxV - minV)) * innerH;
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.atmIvPct).toFixed(1)}`).join(' ');

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full min-w-[280px]" role="img" aria-label="เส้นโค้ง IV Term Structure ของ Deribit BTC">
        <text x={padL - 5} y={padT + 4} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{maxV.toFixed(0)}%</text>
        <text x={padL - 5} y={padT + innerH} textAnchor="end" className="fill-slate-400 font-mono text-[9px]">{minV.toFixed(0)}%</text>
        <path d={line} fill="none" strokeWidth={2} className="stroke-amber-500 dark:stroke-amber-400" />
        {pts.map((p, i) => (
          <g key={p.expiryDt + i}>
            <circle cx={toX(i)} cy={toY(p.atmIvPct)} r={3} className="fill-amber-500 dark:fill-amber-400" />
            {(i === 0 || i === Math.floor(pts.length / 2) || i === pts.length - 1) && (
              <text x={toX(i)} y={h - 5} textAnchor="middle" className="fill-slate-500 font-mono text-[9px]">
                {p.dte}D
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};

export const AlphaVaultPanel: React.FC = () => {
  const [vault, setVault] = useState<AlphaVaultPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [congSearch, setCongSearch] = useState('');

  useEffect(() => {
    let mounted = true;
    const timer = setTimeout(() => {
      fetchAlphaVault(congSearch).then((v) => {
        if (!mounted) return;
        if (v) setVault(v);
        setLoading(false);
      });
    }, congSearch ? 220 : 0);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [congSearch]);

  const filteredCongress = useMemo(() => {
    if (!vault) return [];
    const q = congSearch.trim().toLowerCase();
    if (!q) return vault.congress.recentTrades;
    return vault.congress.recentTrades.filter(
      (r) =>
        r.ticker.toLowerCase().includes(q) ||
        r.member.toLowerCase().includes(q) ||
        r.asset.toLowerCase().includes(q)
    );
  }, [vault, congSearch]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        กำลังโหลดคลังข้อมูลสถาบันจริง (Congress PTR · Dark Pool DIX/GEX · GPR · OFR-FSI · Deribit Options · COT · On-Chain)...
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-rose-600 dark:border-slate-800 dark:bg-slate-900 dark:text-rose-400">
        ไม่สามารถโหลดคลังข้อมูลสถาบันได้ชั่วคราว
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 1. Composite Smart-Money Summary Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-400">
              <Landmark className="h-4 w-4 shrink-0" />
              <span>คลังข้อมูลลับระดับกองทุน (Institutional Datasets · ตรวจสอบความสด SLA)</span>
            </div>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
              {vault.summaryTh}
            </p>
          </div>
          <div className="shrink-0 rounded-lg bg-slate-50/90 px-4 py-2.5 text-right font-mono tabular-nums dark:bg-slate-950/60">
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Smart Money Score</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {vault.smartMoneyScore}
              <span className="text-xs font-normal text-slate-500">/100</span>
            </div>
          </div>
        </div>

        {vault.datasetFreshness?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 font-mono text-[11px] tabular-nums dark:border-slate-800">
            {vault.datasetFreshness.map((f) => (
              <span
                key={f.source}
                className={`rounded-md px-2 py-0.5 ${
                  f.slaStatus === 'FRESH'
                    ? 'bg-emerald-50/80 text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-400'
                    : f.slaStatus === 'AGING'
                    ? 'bg-amber-50/80 text-amber-700 dark:bg-amber-950/35 dark:text-amber-400'
                    : 'bg-rose-50/80 text-rose-700 dark:bg-rose-950/35 dark:text-rose-400'
                }`}
              >
                {f.labelTh} · {f.slaStatus} ({Math.round(f.ageHours)}h)
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 2. Dark Pool DIX/GEX + Deribit Options Max Pain & IV Term Structure */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Dark Pool (DIX) &amp; Dealer Gamma (GEX)
              </h3>
            </div>
            <span className="font-mono text-[11px] text-slate-500">{vault.dixGex.latestDate}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{vault.dixGex.gammaRegimeTh}</p>

          <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Dark Pool DIX</div>
              <div className="mt-0.5 text-base font-bold text-sky-700 dark:text-sky-400">
                {vault.dixGex.dixPct !== null ? `${vault.dixGex.dixPct.toFixed(2)}%` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Dealer GEX</div>
              <div
                className={`mt-0.5 text-base font-bold ${
                  (vault.dixGex.gexUsdM ?? 0) < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {vault.dixGex.gexUsdM !== null ? `$${vault.dixGex.gexUsdM.toFixed(0)}M` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">S&amp;P 500 CSV</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {vault.dixGex.spxPrice?.toLocaleString('en-US') ?? '—'}
              </div>
              {typeof vault.dixGex.spyRefPrice === 'number' && (
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  SPY Ref ${vault.dixGex.spyRefPrice.toFixed(2)}
                </div>
              )}
            </div>
          </div>

          <div className="mt-3">
            <DixTrendSvg series={vault.dixGex.series} />
          </div>
          {vault.dixGex.sourceNoteTh && (
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">{vault.dixGex.sourceNoteTh}</p>
          )}
        </div>

        {/* Deribit Options Max Pain & IV Curve */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Deribit BTC Options ({vault.deribitOptions.scannedContracts} สัญญาจริง)
              </h3>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              Spot ${vault.deribitOptions.underlyingUsd?.toLocaleString('en-US') ?? '—'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {vault.deribitOptions.termShapeTh} · {vault.deribitOptions.skewLabelTh}
          </p>

          <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Max Pain</div>
              <div className="mt-0.5 text-base font-bold text-amber-700 dark:text-amber-400">
                ${vault.deribitOptions.maxPainUsd?.toLocaleString('en-US') ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Put/Call OI</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {vault.deribitOptions.putCallOiRatio?.toFixed(2) ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Put / Call Wall</div>
              <div className="mt-0.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                ${((vault.deribitOptions.topPutWallUsd ?? 0) / 1000).toFixed(0)}k / $
                {((vault.deribitOptions.topCallWallUsd ?? 0) / 1000).toFixed(0)}k
              </div>
            </div>
          </div>

          <div className="mt-3">
            <IvTermSvg points={vault.deribitOptions.termStructure} />
          </div>
          {vault.deribitOptions.spotMismatchNoteTh && (
            <p className="mt-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              ⚠ {vault.deribitOptions.spotMismatchNoteTh}
            </p>
          )}
        </div>
      </section>

      {/* 3. GPR Geopolitical Risk + OFR 5-Axis Financial Stress + On-Chain & EIA */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* GPR & OFR FSI */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ภูมิรัฐศาสตร์โลก (GPR) · นโยบาย (EPU) &amp; ความเครียดระบบเงิน (OFR-FSI)
            </h3>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">GPR โลก ({vault.macroStress.gprDate})</div>
              <div className="mt-0.5 text-base font-bold text-rose-600 dark:text-rose-400">
                {vault.macroStress.gprGlobal ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">EPU นโยบาย ({vault.macroStress.epuDate})</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {vault.macroStress.epuIndex ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">OFR FSI ({vault.macroStress.ofrDate})</div>
              <div
                className={`mt-0.5 text-base font-bold ${
                  (vault.macroStress.ofrFsi ?? 0) > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {vault.macroStress.ofrFsi ?? '—'}
              </div>
            </div>
          </div>

          {vault.macroStress.epuStaleWarningTh && (
            <p className="mt-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              ⚠ {vault.macroStress.epuStaleWarningTh}
            </p>
          )}

          {/* Country GPR Strip */}
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 font-mono text-[11px] tabular-nums dark:border-slate-800">
            {vault.macroStress.gprCountries.map((c) => (
              <span key={c.code} className="rounded-md bg-slate-50 px-2 py-1 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                {c.labelTh}: <strong>{c.score}</strong>
              </span>
            ))}
          </div>

          {/* OFR 5 Sub-Axes */}
          <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              แยก 5 แกนความเครียดระบบการเงิน OFR (ค่าบวก = เริ่มตึงตัว · ค่าลบ = ผ่อนคลาย)
            </div>
            {vault.macroStress.ofrAxes.map((ax) => (
              <div key={ax.axisTh} className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="font-sans text-slate-700 dark:text-slate-300">{ax.axisTh}</span>
                <span
                  className={
                    ax.value > 0
                      ? 'font-semibold text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {ax.value >= 0 ? '+' : ''}
                  {ax.value.toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* On-Chain BTC & DeFiLlama + EIA Crude Oil */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              คริปโต On-Chain (CoinMetrics / DeFiLlama) &amp; น้ำมัน EIA
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {vault.onChainCrypto.mvrvZoneTh}
          </p>
          {vault.onChainCrypto.btcStaleWarningTh && (
            <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              ⚠ {vault.onChainCrypto.btcStaleWarningTh}
            </p>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">BTC MVRV Ratio ({vault.onChainCrypto.btcDate})</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {vault.onChainCrypto.btcMvrv ?? '—'}
              </div>
              <div className="font-sans text-[11px] text-slate-500">
                Active Addr: {vault.onChainCrypto.activeAddresses?.toLocaleString() ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Exchange Netflow (In−Out)</div>
              <div
                className={`mt-0.5 text-base font-bold ${
                  (vault.onChainCrypto.exchangeNetflowUsdM ?? 0) <= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {vault.onChainCrypto.exchangeNetflowUsdM !== null
                  ? `${vault.onChainCrypto.exchangeNetflowUsdM >= 0 ? '+' : ''}$${vault.onChainCrypto.exchangeNetflowUsdM}M`
                  : '—'}
              </div>
              <div className="font-sans text-[11px] text-slate-500">
                {(vault.onChainCrypto.exchangeNetflowUsdM ?? 0) <= 0 ? 'ไหลออกเก็บกระเป๋า (สะสม)' : 'ไหลเข้ากระดาน (เสี่ยงขาย)'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">Stablecoin Dry Powder</div>
              <div className="mt-0.5 text-base font-bold text-sky-700 dark:text-sky-400">
                ${vault.onChainCrypto.stablecoinTotalUsdB ?? '—'}B
              </div>
              <div className="text-[11px] text-slate-500">
                USDT ${vault.onChainCrypto.usdtUsdB}B · USDC ${vault.onChainCrypto.usdcUsdB}B
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500">DeFiLlama TVL ({vault.onChainCrypto.defiDate})</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                ${vault.onChainCrypto.defiTvlUsdB ?? '—'}B
              </div>
              <div className="font-sans text-[11px] text-slate-500">
                Crypto F&amp;G: {vault.onChainCrypto.cryptoFearGreed ?? '—'}/100
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-lg bg-slate-50/90 p-3 text-xs dark:bg-slate-950/60">
            <div className="flex items-center justify-between font-medium text-slate-900 dark:text-slate-100">
              <span>สต็อกน้ำมันดิบสหรัฐฯ (EIA Weekly)</span>
              <span className="font-mono tabular-nums">
                {vault.eiaEnergy.crudeStocksKbbl?.toLocaleString() ?? '—'} kbbl ({vault.eiaEnergy.latestDate})
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{vault.eiaEnergy.verdictTh}</p>
          </div>
        </div>
      </section>

      {/* 4. US Congress Trades + CFTC COT Positioning */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* US Congress PTR Trades */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ประวัติซื้อขายหุ้นของนักการเมืองสหรัฐฯ (US Congress PTR · {vault.congress.totalRows.toLocaleString()} รายการ)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                สัดส่วนฝั่งซื้อล่าสุด {vault.congress.buyRatioPct}% · หุ้นซื้อบ่อย:{' '}
                {vault.congress.topBoughtTickers.map((t) => `${t.ticker}(${t.count})`).join(', ')}
              </p>
            </div>
            <div className="relative w-full sm:w-48">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={congSearch}
                onChange={(e) => setCongSearch(e.target.value)}
                placeholder="ค้นหาหุ้น หรือ ชื่อ ส.ส."
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="mt-3 max-h-72 overflow-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-1.5 pr-2 font-medium">วันที่</th>
                  <th className="px-2 py-1.5 font-medium">นักการเมือง</th>
                  <th className="px-2 py-1.5 font-medium">หุ้น</th>
                  <th className="px-2 py-1.5 font-medium">ฝั่ง</th>
                  <th className="pl-2 py-1.5 text-right font-medium">วงเงินประเมิน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredCongress.slice(0, 15).map((r, i) => (
                  <tr key={`${r.date}_${r.member}_${r.ticker}_${i}`}>
                    <td className="py-2 pr-2 font-mono text-[11px] whitespace-nowrap text-slate-500">{r.date}</td>
                    <td className="px-2 py-2 text-slate-800 dark:text-slate-200">
                      {r.member} <span className="text-[10px] text-slate-500">({r.district})</span>
                    </td>
                    <td className="px-2 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">{r.ticker}</td>
                    <td
                      className={`px-2 py-2 font-semibold ${
                        r.side === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {r.side === 'BUY' ? 'ซื้อ' : 'ขาย'}
                    </td>
                    <td className="pl-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      ${r.amountLow.toLocaleString()}–${r.amountHigh.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* CFTC COT Positioning */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                CFTC COT รายสัปดาห์ ({vault.cotPositioning.totalInstruments ?? vault.cotPositioning.rows.length} สัญญา)
              </h3>
            </div>
            <span className="font-mono text-[11px] text-slate-500">{vault.cotPositioning.latestDate}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            เทียบตำแหน่งสุทธิกองทุนเก็งกำไร (Non-Comm) กับเจ้าใหญ่ตัวจริง (Commercials)
          </p>

          <div className="mt-3 max-h-72 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-1.5 pr-2 font-medium">สัญญา</th>
                  <th className="px-2 py-1.5 text-right font-medium">กองทุน (Net)</th>
                  <th className="pl-2 py-1.5 text-right font-medium">เจ้าใหญ่ (Comm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-[11px] tabular-nums dark:divide-slate-800">
                {vault.cotPositioning.rows.map((r) => (
                  <tr key={r.instrument}>
                    <td className="py-2 pr-2 font-sans font-medium text-slate-900 dark:text-slate-100">
                      {r.instrument}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-semibold ${
                        r.noncommNet >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {r.noncommNet >= 0 ? '+' : ''}
                      {r.noncommNet.toLocaleString()}
                    </td>
                    <td
                      className={`pl-2 py-2 text-right ${
                        r.commNet >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {r.commNet >= 0 ? '+' : ''}
                      {r.commNet.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            ข้อมูลชุดนี้ถูกป้อนเข้าศูนย์ ML อัตโนมัติเพื่อคำนวณคะแนน Smart Money ทุกครั้ง
          </div>
        </div>
      </section>
    </div>
  );
};
