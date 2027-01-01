import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { computePortfolioXRay } from '../../lib/autoGuardEngine';
import {
  formatCurrencyFromThb,
  type DisplayCurrency,
  type HomeBootstrapData,
  type PaperStatusResponse,
} from '../../lib/apiClient';

interface PortfolioXRayPageProps {
  bootstrap: HomeBootstrapData | null;
  paper: PaperStatusResponse | null;
  currency: DisplayCurrency;
  usdThb: number;
}

export const PortfolioXRayPage: React.FC<PortfolioXRayPageProps> = ({
  bootstrap,
  paper,
  currency,
  usdThb,
}) => {
  const [xrayAmounts, setXrayAmounts] = useState({
    usEquity: 175_000,
    thaiEquity: 50_000,
    gold: 125_000,
    crypto: 100_000,
    cashBond: 50_000,
  });
  const [sourceLabel, setSourceLabel] = useState('พอร์ตตั้งต้นสมดุลอัตโนมัติ (฿500,000)');
  const userEditedRef = useRef(false);

  const buildPaperBuckets = (p: PaperStatusResponse | null | undefined) => {
    if (!p || !Array.isArray(p.positions) || p.positions.length === 0) return null;
    const cryptoSet = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'AVAX', 'LINK', 'SUI']);
    const goldSet = new Set(['GOLD', 'GLD', 'XAU', 'PAXG', 'SLV']);
    const thaiSet = new Set(['SET_TH', 'PTT', 'AOT', 'KBANK', 'ADVANC', 'CPALL', 'SCB', 'BBL', 'DELTA', 'BDMS']);
    let usEquity = 0;
    let thaiEquity = 0;
    let gold = 0;
    let crypto = 0;
    for (const pos of p.positions) {
      const sym = String(pos.symbol || '').toUpperCase();
      const notionalThb = Math.max(0, Math.abs(Number(pos.qty || 0)) * Number(pos.markPrice || 0) * usdThb);
      if (cryptoSet.has(sym)) crypto += notionalThb;
      else if (goldSet.has(sym)) gold += notionalThb;
      else if (thaiSet.has(sym)) thaiEquity += notionalThb;
      else usEquity += notionalThb;
    }
    const cashBond = Math.max(0, Number(p.cashUsd || 0) * usdThb);
    return {
      usEquity: Math.round(usEquity),
      thaiEquity: Math.round(thaiEquity),
      gold: Math.round(gold),
      crypto: Math.round(crypto),
      cashBond: Math.round(cashBond),
    };
  };

  useEffect(() => {
    if (userEditedRef.current) return;
    const fromPaper = buildPaperBuckets(paper);
    if (fromPaper) {
      setXrayAmounts(fromPaper);
      setSourceLabel(`ซิงก์อัตโนมัติจากพอร์ตจำลอง (${paper?.positions.length || 0} สถานะเปิด)`);
    }
  }, [paper, usdThb]);

  const report = useMemo(
    () =>
      computePortfolioXRay({
        usEquityAmount: xrayAmounts.usEquity,
        thaiEquityAmount: xrayAmounts.thaiEquity,
        goldAmount: xrayAmounts.gold,
        cryptoAmount: xrayAmounts.crypto,
        cashBondAmount: xrayAmounts.cashBond,
        regimeCode: bootstrap?.regime?.code,
        vix: bootstrap?.macro_state?.vix,
      }),
    [xrayAmounts, bootstrap?.regime?.code, bootstrap?.macro_state?.vix]
  );

  const fmtMoney = (v: number) => formatCurrencyFromThb(v, currency, usdThb, 0);

  return (
    <div data-testid="portfolio-xray-panel" className="space-y-6">
      {/* Header + Health Score Anchor */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            X-Ray สุขภาพพอร์ตตัวเอง (Auto)
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {report.regimeAdviceTh}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {sourceLabel} · สภาวะตลาดสด: {bootstrap?.regime?.label_th || 'ประเมินอัตโนมัติ'}
            {typeof bootstrap?.macro_state?.vix === 'number'
              ? ` · VIX ${bootstrap.macro_state.vix.toFixed(1)}`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">คะแนนสุขภาพพอร์ต</div>
            <div
              className={`font-mono text-3xl font-bold tabular-nums ${
                report.gradeTone === 'emerald'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : report.gradeTone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {report.healthScore}
              <span className="text-sm font-normal text-slate-400">/100</span>
            </div>
          </div>
          <div className="border-l border-slate-200 pl-4 dark:border-slate-800">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {report.gradeLabelTh}
            </div>
            <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              มูลค่ารวม {fmtMoney(report.totalAmount)}
            </div>
          </div>
        </div>
      </div>

      {/* Allocation Inputs & Diagnostics */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-4 text-xs dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              const fromPaper = buildPaperBuckets(paper);
              if (fromPaper) {
                userEditedRef.current = false;
                setXrayAmounts(fromPaper);
                setSourceLabel(`ซิงก์สดจากพอร์ตจำลอง (${paper?.positions.length || 0} สถานะ)`);
              } else {
                const cashThb = Math.max(100_000, Math.round((paper?.equityUsd || 10_000) * usdThb));
                userEditedRef.current = false;
                setXrayAmounts({
                  usEquity: Math.round(cashThb * 0.35),
                  thaiEquity: Math.round(cashThb * 0.1),
                  gold: Math.round(cashThb * 0.25),
                  crypto: Math.round(cashThb * 0.2),
                  cashBond: Math.round(cashThb * 0.1),
                });
                setSourceLabel('จัดสัดส่วนตั้งต้นจากทุนพอร์ตจำลอง (พอร์ตจำลองถือเงินสด 100%)');
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 font-medium text-white transition hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            ดึงจากพอร์ตจำลองอัตโนมัติ
          </button>
          <button
            type="button"
            onClick={() => {
              userEditedRef.current = true;
              setXrayAmounts({ usEquity: 175_000, thaiEquity: 50_000, gold: 125_000, crypto: 100_000, cashBond: 50_000 });
              setSourceLabel('ชุดตัวอย่าง: พอร์ตสมดุล ฿500,000');
            }}
            className="min-h-[38px] whitespace-nowrap rounded-lg border border-slate-200 px-3.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            พอร์ตสมดุล 500k
          </button>
          <button
            type="button"
            onClick={() => {
              userEditedRef.current = true;
              setXrayAmounts({ usEquity: 100_000, thaiEquity: 25_000, gold: 25_000, crypto: 325_000, cashBond: 25_000 });
              setSourceLabel('ชุดตัวอย่าง: สายซิ่งคริปโต 65%');
            }}
            className="min-h-[38px] whitespace-nowrap rounded-lg border border-slate-200 px-3.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            สายซิ่งคริปโต 65%
          </button>
          <button
            type="button"
            onClick={() => {
              userEditedRef.current = true;
              setXrayAmounts({ usEquity: 100_000, thaiEquity: 50_000, gold: 150_000, crypto: 25_000, cashBond: 175_000 });
              setSourceLabel('ชุดตัวอย่าง: สายตั้งรับ (ทอง+เงินสด 65%)');
            }}
            className="min-h-[38px] whitespace-nowrap rounded-lg border border-slate-200 px-3.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            สายตั้งรับ (ทอง+เงินสด)
          </button>
        </div>

        {/* 5 Flat Editable Inputs */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {(
            [
              { key: 'usEquity', weightKey: 'us_equity', label: 'หุ้นสหรัฐฯ / โลก', bar: 'bg-sky-500' },
              { key: 'thaiEquity', weightKey: 'thai_equity', label: 'หุ้นไทย (SET)', bar: 'bg-indigo-500' },
              { key: 'gold', weightKey: 'gold', label: 'ทองคำ (96.5%)', bar: 'bg-amber-500' },
              { key: 'crypto', weightKey: 'crypto', label: 'คริปโต (BTC/ETH)', bar: 'bg-rose-500' },
              { key: 'cashBond', weightKey: 'cash_bond', label: 'เงินสด / พันธบัตร', bar: 'bg-emerald-500' },
            ] as const
          ).map((b) => (
            <label key={b.key} className="block">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">{b.label}</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {report.weights[b.weightKey]}%
                </span>
              </div>
              <input
                type="number"
                min={0}
                step={10000}
                value={xrayAmounts[b.key]}
                onChange={(e) => {
                  userEditedRef.current = true;
                  const v = Math.max(0, Number(e.target.value) || 0);
                  setXrayAmounts((prev) => ({ ...prev, [b.key]: v }));
                  setSourceLabel('กำหนดยอดพอร์ตเอง');
                }}
                className="mt-1.5 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {fmtMoney(xrayAmounts[b.key])}
              </div>
            </label>
          ))}
        </div>

        {/* Visual Stacked Weight Bar */}
        <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="bg-sky-500" style={{ width: `${report.weights.us_equity}%` }} title="หุ้นสหรัฐฯ/โลก" />
          <div className="bg-indigo-500" style={{ width: `${report.weights.thai_equity}%` }} title="หุ้นไทย" />
          <div className="bg-amber-500" style={{ width: `${report.weights.gold}%` }} title="ทองคำ" />
          <div className="bg-rose-500" style={{ width: `${report.weights.crypto}%` }} title="คริปโต" />
          <div className="bg-emerald-500" style={{ width: `${report.weights.cash_bond}%` }} title="เงินสด/พันธบัตร" />
        </div>

        {/* Warnings vs Strengths (Clean Hairline Split) */}
        <div className="mt-6 grid grid-cols-1 gap-6 border-t border-slate-200 pt-5 md:grid-cols-2 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4" />
              จุดเปราะบางที่ตรวจพบ ({report.warningsTh.length})
            </div>
            {report.warningsTh.length > 0 ? (
              <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {report.warningsTh.map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                ไม่พบความเสี่ยงกระจุกตัวรุนแรงในสัดส่วนปัจจุบัน
              </p>
            )}
          </div>

          <div className="border-t border-slate-200 pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              จุดแข็งของพอร์ต ({report.strengthsTh.length})
            </div>
            {report.strengthsTh.length > 0 ? (
              <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {report.strengthsTh.map((s, i) => (
                  <li key={i}>• {s}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                แนะนำเพิ่มการกระจายสินทรัพย์หรือกันเงินสด/ทองคำตามแผนปรับสมดุลด้านล่าง
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 4 Historical Crisis Stress Loss Estimators */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            จำลองความเสียหายเป็นเงินจริงหากเกิด 4 วิกฤตประวัติศาสตร์ซ้ำวันนี้
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {report.stressScenarios.map((sc) => (
            <div
              key={sc.id}
              className="border-t border-slate-200 pt-4 dark:border-slate-800"
            >
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">{sc.nameTh}</span>
                <span className="font-mono text-slate-500">{sc.periodLabel}</span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                {sc.portfolioDrawdownPct.toFixed(1)}%
              </div>
              <div className="mt-1.5 space-y-0.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                <div>
                  ติดลบประมาณ:{' '}
                  <strong className="text-rose-700 dark:text-rose-400">
                    {fmtMoney(sc.estimatedLossAmount)}
                  </strong>
                </div>
                <div>
                  เงินคงเหลือ:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {fmtMoney(sc.remainingAmount)}
                  </strong>
                </div>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {sc.survivabilityTh}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Regime-Adaptive Auto Rebalance Plan */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              แผนปรับสมดุลอัตโนมัติ (Auto Rebalance Plan)
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Activity className="h-3.5 w-3.5" />
            ปรับเป้าตามสภาวะตลาดสด
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">หมวดสินทรัพย์</th>
                <th className="px-3 py-2.5 text-right font-medium">ปัจจุบัน</th>
                <th className="px-3 py-2.5 text-right font-medium">เป้าตลาดวันนี้</th>
                <th className="px-3 py-2.5 text-right font-medium">ส่วนต่างเงิน</th>
                <th className="py-2.5 pl-4 font-medium">คำแนะนำอัตโนมัติ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono text-xs tabular-nums dark:divide-slate-800">
              {report.rebalancePlan.map((row) => (
                <tr key={row.bucket} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 pr-4 font-sans text-sm font-medium text-slate-900 dark:text-slate-100">
                    {row.labelTh}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-700 dark:text-slate-300">
                    {row.currentPct.toFixed(1)}%
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-slate-900 dark:text-slate-100">
                    {row.targetPct.toFixed(1)}%
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-semibold ${
                      Math.abs(row.deltaPct) < 3
                        ? 'text-slate-500'
                        : row.deltaAmount > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {row.deltaAmount > 0 ? '+' : ''}
                    {fmtMoney(row.deltaAmount)}
                  </td>
                  <td className="py-3 pl-4 font-sans text-sm text-slate-700 dark:text-slate-300">
                    {row.actionTh}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
