import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Coins,
  Layers,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  fetchStrategyResearchBundle,
  formatCurrencyFromThb,
  formatCurrencyFromUsd,
  type DisplayCurrency,
  type HomeBootstrapData,
  type InvestmentHubData,
  type StrategyResearchBundleResponse,
} from '../lib/apiClient';
import {
  EXPANDED_PORTFOLIO_MODELS,
  type CrashPlaybookReport,
  type PortfolioBacktestResult,
} from '../lib/strategyPlaybookEngine';
import { computeGold965ThbPerBaht } from '../lib/quantCore';
import {
  computeRebalancePlan,
  computeRiskOfRuinAndKelly,
  computeThaiForeignRemittancePlan,
  computeThaiTaxAndFirePlan,
  computeUsEstateVsIrishUcits,
  type FireYearPoint,
} from '../lib/wealthEngine';
import {
  computeDebtPayoffComparison,
  computeThaiDividendTaxCredit,
  runRetirement3BucketMonteCarlo,
  type DebtItem,
} from '../lib/forensicsEngine';

interface PortfolioCrashViewProps {
  hub: InvestmentHubData | null;
  bootstrap: HomeBootstrapData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  initialSubTab?: PortfolioSubTab;
  onSubTabChange?: (sub: PortfolioSubTab) => void;
}

export type PortfolioSubTab = 'crash_matrix' | 'portfolios_rebalance' | 'money_mgmt' | 'tax_fire';

const CURVE_COLORS = [
  'stroke-emerald-600 dark:stroke-emerald-400',
  'stroke-sky-600 dark:stroke-sky-400',
  'stroke-amber-600 dark:stroke-amber-400',
  'stroke-violet-600 dark:stroke-violet-400',
  'stroke-rose-600 dark:stroke-rose-400',
  'stroke-teal-600 dark:stroke-teal-400',
  'stroke-slate-500 dark:stroke-slate-400',
  'stroke-indigo-600 dark:stroke-indigo-400',
];

const DOT_COLORS = [
  'bg-emerald-600 dark:bg-emerald-400',
  'bg-sky-600 dark:bg-sky-400',
  'bg-amber-600 dark:bg-amber-400',
  'bg-violet-600 dark:bg-violet-400',
  'bg-rose-600 dark:bg-rose-400',
  'bg-teal-600 dark:bg-teal-400',
  'bg-slate-500 dark:bg-slate-400',
  'bg-indigo-600 dark:bg-indigo-400',
];

function downsample<T>(arr: T[], maxPoints = 90): T[] {
  if (arr.length <= maxPoints) return arr;
  const step = (arr.length - 1) / (maxPoints - 1);
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(arr[Math.round(i * step)]);
  }
  return out;
}

const MultiEquitySvg: React.FC<{
  series: Array<{ id: string; label: string; curve: number[] }>;
  currency: DisplayCurrency;
  usdThb: number;
  dateStart: string;
  dateEnd: string;
  ariaLabel: string;
}> = ({ series, currency, usdThb, dateStart, dateEnd, ariaLabel }) => {
  const sampled = series.map((s) => ({ ...s, pts: downsample(s.curve.length >= 2 ? s.curve : [100_000, 100_000], 85) }));
  const allVals = sampled.flatMap((s) => s.pts);
  const minVal = Math.min(...allVals) * 0.96;
  const maxVal = Math.max(minVal + 1, ...allVals) * 1.03;

  const w = 720;
  const h = 215;
  const padL = 74;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const toX = (idx: number, len: number) => padL + (idx / Math.max(1, len - 1)) * innerW;
  const toY = (v: number) => padT + ((maxVal - v) / Math.max(1e-6, maxVal - minVal)) * innerH;

  return (
    <div className="w-full">
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${h}`} className="h-52 w-full min-w-[340px]" role="img" aria-label={ariaLabel}>
          {[maxVal, (maxVal + minVal) / 2, minVal].map((val, idx) => {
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
                  {formatCurrencyFromThb(val, currency, usdThb, 0)}
                </text>
              </g>
            );
          })}

          {sampled.map((s, sIdx) => {
            const d = s.pts
              .map((v, i) => `${i === 0 ? 'M' : 'L'} ${toX(i, s.pts.length).toFixed(1)} ${toY(v).toFixed(1)}`)
              .join(' ');
            return (
              <path
                key={s.id}
                d={d}
                fill="none"
                strokeWidth={sIdx === 0 ? 2.6 : 1.7}
                className={CURVE_COLORS[sIdx % CURVE_COLORS.length]}
              />
            );
          })}

          <text x={padL} y={h - 6} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
            {dateStart}
          </text>
          <text
            x={w - padR}
            y={h - 6}
            textAnchor="end"
            className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
          >
            {dateEnd}
          </text>
        </svg>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
        {sampled.map((s, idx) => (
          <span key={s.id} className="inline-flex items-center gap-1.5">
            <span className={`inline-block h-2 w-3 rounded-xs ${DOT_COLORS[idx % DOT_COLORS.length]}`} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
};

const FireTrajectorySvg: React.FC<{
  points: FireYearPoint[];
  fireTargetRealThb: number;
  fireTargetNominalThb: number;
  scaleMode: 'real' | 'nominal';
  currency: DisplayCurrency;
  usdThb: number;
}> = ({ points, fireTargetRealThb, fireTargetNominalThb, scaleMode, currency, usdThb }) => {
  const pts =
    points.length >= 2
      ? points
      : [
          { year: 1, investedThb: 0, nominalWealthThb: 100_000, realWealthThb: 100_000, bearShockWealthThb: 80_000, annualDividendThb: 0 },
          { year: 2, investedThb: 0, nominalWealthThb: 120_000, realWealthThb: 115_000, bearShockWealthThb: 90_000, annualDividendThb: 0 },
        ];
  const activeTarget = scaleMode === 'real' ? fireTargetRealThb : fireTargetNominalThb;
  const maxY = Math.max(
    100_000,
    activeTarget * 1.05,
    ...pts.map((p) => (scaleMode === 'real' ? p.realWealthThb : p.nominalWealthThb))
  );
  const w = 680;
  const h = 185;
  const padL = 74;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const toY = (v: number) => padT + ((maxY - Math.max(0, v)) / maxY) * innerH;

  const nominalPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.nominalWealthThb).toFixed(1)}`).join(' ');
  const realPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.realWealthThb).toFixed(1)}`).join(' ');
  const bearPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.bearShockWealthThb).toFixed(1)}`).join(' ');
  const fireY = toY(activeTarget);

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full min-w-[320px]">
        {[maxY, maxY * 0.5, 0].map((v, idx) => (
          <g key={idx}>
            <line x1={padL} y1={toY(v)} x2={w - padR} y2={toY(v)} stroke="currentColor" className="text-slate-200 dark:text-slate-800" />
            <text x={padL - 8} y={toY(v) + 3.5} textAnchor="end" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
              {formatCurrencyFromThb(v, currency, usdThb, 0)}
            </text>
          </g>
        ))}
        {fireY >= padT && fireY <= padT + innerH && (
          <g>
            <line x1={padL} y1={fireY} x2={w - padR} y2={fireY} stroke="currentColor" strokeDasharray="4 4" className="text-amber-500 dark:text-amber-400" />
            <text x={w - padR} y={fireY - 4} textAnchor="end" className="fill-amber-600 font-mono text-[10px] dark:fill-amber-400">
              เป้า FIRE ({formatCurrencyFromThb(activeTarget, currency, usdThb, 0)})
            </text>
          </g>
        )}
        {scaleMode === 'nominal' ? (
          <path d={nominalPath} fill="none" strokeWidth={2.3} className="stroke-sky-600 dark:stroke-sky-400" />
        ) : (
          <>
            <path d={realPath} fill="none" strokeWidth={2.3} className="stroke-emerald-600 dark:stroke-emerald-400" />
            <path d={bearPath} fill="none" strokeWidth={1.7} className="stroke-rose-500 dark:stroke-rose-400" />
          </>
        )}
        <text x={padL} y={h - 5} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">ปีที่ 1</text>
        <text x={w - padR} y={h - 5} textAnchor="end" className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">ปีที่ {pts[pts.length - 1]?.year}</text>
      </svg>
    </div>
  );
};

export const PortfolioCrashView: React.FC<PortfolioCrashViewProps> = ({
  hub,
  bootstrap,
  currency = 'THB',
  usdThb = 33.86,
  initialSubTab,
  onSubTabChange,
}) => {
  const [subTab, setSubTab] = useState<PortfolioSubTab>(initialSubTab || 'crash_matrix');
  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);
  const selectSub = (next: PortfolioSubTab) => {
    setSubTab(next);
    onSubTabChange?.(next);
  };

  // Batch auto-loaded Research Bundle (5 crash scenarios x 7 strategies + 8 portfolios simultaneously)
  const [simSymbol, setSimSymbol] = useState<'SPY' | 'QQQ' | 'BTC' | 'ETH' | 'GLD'>('SPY');
  const [simCapitalThb, setSimCapitalThb] = useState<number>(100_000);
  const [simYears, setSimYears] = useState<number>(3);
  const [bundle, setBundle] = useState<StrategyResearchBundleResponse | null>(null);
  const [loadingBundle, setLoadingBundle] = useState<boolean>(true);
  const [activeScenarioId, setActiveScenarioId] = useState<string>('bear_2022');

  useEffect(() => {
    let active = true;
    setLoadingBundle(true);
    void fetchStrategyResearchBundle({
      symbol: simSymbol,
      capital: simCapitalThb,
      years: simYears,
    }).then((res) => {
      if (!active) return;
      if (res?.ok) setBundle(res);
      setLoadingBundle(false);
    });
    return () => {
      active = false;
    };
  }, [simSymbol, simCapitalThb, simYears]);

  const activeScenarioReport: CrashPlaybookReport | null = useMemo(() => {
    if (!bundle?.crashScenarios?.length) return null;
    return (
      bundle.crashScenarios.find((s) => s.scenarioId === activeScenarioId) ||
      bundle.crashScenarios[0] ||
      null
    );
  }, [bundle, activeScenarioId]);

  // Interactive Rebalance state (seeded cleanly, zero forced exits when fresh cash arrives)
  const [rebalModelId, setRebalModelId] = useState<string>(EXPANDED_PORTFOLIO_MODELS[0].id);
  const activePortfolioSpec = useMemo(() => {
    const base = EXPANDED_PORTFOLIO_MODELS.find((m) => m.id === rebalModelId) || EXPANDED_PORTFOLIO_MODELS[0];
    if (base.id !== 'hrp_risk_parity') return base;
    const hrpRun = bundle?.allPortfolios?.models?.find((m) => m.modelId === 'hrp_risk_parity');
    if (!hrpRun?.latestWeightsPct) return base;
    return {
      ...base,
      allocations: base.allocations.map((a) => ({
        ...a,
        weightPct: hrpRun.latestWeightsPct?.[a.symbol] ?? a.weightPct,
      })),
    };
  }, [rebalModelId, bundle?.allPortfolios?.models]);
  const [holdingsMap, setHoldingsMap] = useState<Record<string, number>>({
    SPY: 48_000,
    QQQ: 30_000,
    TLT: 18_000,
    CASH: 24_000,
    GLD: 22_000,
    IBIT: 12_000,
  });
  const [newDepositThb, setNewDepositThb] = useState<number>(15_000);
  const [driftThreshold, setDriftThreshold] = useState<number>(5);

  const rebalancePlan = useMemo(() => {
    const inputs = activePortfolioSpec.allocations.map((a) => ({
      symbol: a.symbol,
      labelTh: a.labelTh,
      targetPct: a.weightPct,
      currentValueThb: holdingsMap[a.symbol] ?? Math.round((a.weightPct / 100) * simCapitalThb),
    }));
    return computeRebalancePlan(inputs, newDepositThb, driftThreshold);
  }, [activePortfolioSpec, holdingsMap, newDepositThb, driftThreshold, simCapitalThb]);

  // Unified Money Management state
  const [mmEquityThb, setMmEquityThb] = useState<number>(300_000);
  const [mmRiskPct, setMmRiskPct] = useState<number>(1.5);
  const [mmAtrPct, setMmAtrPct] = useState<number>(3.2); // e.g., daily ATR % of asset price
  const [mmWinRate, setMmWinRate] = useState<number>(48);
  const [mmPayoffRatio, setMmPayoffRatio] = useState<number>(1.8);
  const [mmMonthlyExpenseThb, setMmMonthlyExpenseThb] = useState<number>(25_000);
  const [dcaMonthlyThb, setDcaMonthlyThb] = useState<number>(8_000);
  const [dcaYears, setDcaYears] = useState<number>(5);
  const [dcaExpReturnPct, setDcaExpReturnPct] = useState<number>(8);

  const liveGoldSpot = bootstrap?.quotes?.GOLD?.price || hub?.forex_board?.gold_spot_usd || 2700;
  const liveUsdThb = usdThb || bootstrap?.quotes?.USDTHB?.price || 33.86;
  const gold965PerBaht = useMemo(() => computeGold965ThbPerBaht(liveGoldSpot, liveUsdThb), [liveGoldSpot, liveUsdThb]);

  const mmReport = useMemo(() => {
    const maxRiskAmountThb = mmEquityThb * (mmRiskPct / 100);
    // Stop distance = 2 x ATR (Turtle standard)
    const stopDistancePct = Math.max(1, mmAtrPct * 2);
    const turtlePosSizeThb = Math.min(mmEquityThb, (maxRiskAmountThb / (stopDistancePct / 100)));
    const ror = computeRiskOfRuinAndKelly({
      winRatePct: mmWinRate,
      avgWinToLossRatio: mmPayoffRatio,
      riskPerTradePct: mmRiskPct,
    });
    const emergencyCashThb = mmMonthlyExpenseThb * 6;
    const dipReserveThb = mmEquityThb * 0.25;
    const growthCapitalThb = Math.max(0, mmEquityThb - dipReserveThb);
    const tranches = [
      { label: 'ไม้ 1 (วันนี้เลย)', dropPct: 0, pct: 20 },
      { label: 'ไม้ 2 (ตลาดย่อ -8%)', dropPct: -8, pct: 20 },
      { label: 'ไม้ 3 (ตลาดปรับฐาน -15%)', dropPct: -15, pct: 20 },
      { label: 'ไม้ 4 (กลัวจัด -25%)', dropPct: -25, pct: 20 },
      { label: 'ไม้ 5 (วิกฤตหางอ้วน -35%)', dropPct: -35, pct: 20 },
    ].map((t) => ({ ...t, amountThb: Math.round((simCapitalThb * t.pct) / 100) }));

    const months = dcaYears * 12;
    const totalIn = dcaMonthlyThb * months;
    const mr = dcaExpReturnPct / 100 / 12;
    const baseFuture = mr > 0 ? dcaMonthlyThb * ((Math.pow(1 + mr, months) - 1) / mr) : totalIn;
    const bearRate = Math.max(-10, dcaExpReturnPct - 9) / 100 / 12;
    const bearFuture = Math.abs(bearRate) > 1e-6 ? dcaMonthlyThb * ((Math.pow(1 + bearRate, months) - 1) / bearRate) : totalIn;

    return {
      maxRiskAmountThb: Math.round(maxRiskAmountThb),
      stopDistancePct: Number(stopDistancePct.toFixed(1)),
      turtlePosSizeThb: Math.round(turtlePosSizeThb),
      turtleWeightPct: Number(((turtlePosSizeThb / Math.max(1, mmEquityThb)) * 100).toFixed(1)),
      ror,
      emergencyCashThb,
      dipReserveThb: Math.round(dipReserveThb),
      growthCapitalThb: Math.round(growthCapitalThb),
      tranches,
      dcaTotalIn: totalIn,
      dcaBaseFuture: Math.round(baseFuture),
      dcaBearFuture: Math.round(bearFuture),
    };
  }, [mmEquityThb, mmRiskPct, mmAtrPct, mmWinRate, mmPayoffRatio, mmMonthlyExpenseThb, simCapitalThb, dcaMonthlyThb, dcaYears, dcaExpReturnPct]);

  // Thai Tax & FIRE & Debt State
  const [annualIncome, setAnnualIncome] = useState(900_000);
  const [rmfAmt, setRmfAmt] = useState(100_000);
  const [esgAmt, setEsgAmt] = useState(60_000);
  const [fireYears, setFireYears] = useState(20);
  const [retireExpense, setRetireExpense] = useState(35_000);
  const [fireNomRet, setFireNomRet] = useState(8);
  const [fireInf, setFireInf] = useState(2.5);
  const [fireScaleMode, setFireScaleMode] = useState<'real' | 'nominal'>('real');

  const firePlan = useMemo(
    () =>
      computeThaiTaxAndFirePlan({
        initialCapitalThb: mmEquityThb,
        monthlyDcaThb: dcaMonthlyThb,
        years: fireYears,
        expectedNominalReturnPct: fireNomRet,
        inflationPct: fireInf,
        annualTaxableIncomeThb: annualIncome,
        rmfContributionThb: rmfAmt,
        thaiEsgContributionThb: esgAmt,
        monthlyRetirementExpenseThb: retireExpense,
        safeWithdrawalRatePct: 4.0,
        dividendYieldPct: 3.0,
      }),
    [mmEquityThb, dcaMonthlyThb, fireYears, fireNomRet, fireInf, annualIncome, rmfAmt, esgAmt, retireExpense]
  );

  const [grossDiv, setGrossDiv] = useState(120_000);
  const [corpRate, setCorpRate] = useState<20 | 23 | 25 | 30>(20);
  const divTax = useMemo(
    () =>
      computeThaiDividendTaxCredit({
        grossDividendThb: grossDiv,
        corporateTaxRatePct: corpRate,
        marginalPersonalTaxPct: Math.min(35, Math.max(0, firePlan.marginalRatePct)),
      }),
    [grossDiv, corpRate, firePlan.marginalRatePct]
  );

  const [debts] = useState<DebtItem[]>([
    { id: 'cc', name: 'บัตรเครดิต', balanceThb: 90_000, aprPct: 16, minPaymentThb: 3500 },
    { id: 'personal', name: 'สินเชื่อส่วนบุคคล', balanceThb: 140_000, aprPct: 22, minPaymentThb: 5000 },
    { id: 'car', name: 'ผ่อนรถ/บ้านย่อย', balanceThb: 250_000, aprPct: 6.5, minPaymentThb: 6500 },
  ]);
  const [extraDebtPay, setExtraDebtPay] = useState(8000);
  const debtPlan = useMemo(() => computeDebtPayoffComparison(debts, extraDebtPay), [debts, extraDebtPay]);
  const mcRet = useMemo(
    () =>
      runRetirement3BucketMonteCarlo({
        startingCorpusThb: Math.max(1_000_000, firePlan.fireTargetRealThb),
        annualWithdrawalThb: retireExpense * 12,
        yearsInRetirement: 30,
        inflationPct: fireInf,
        equityReturnPct: fireNomRet,
        equityVolPct: 16,
      }),
    [firePlan.fireTargetRealThb, retireExpense, fireInf, fireNomRet]
  );

  // Thai Global Investor Tax Shield State (Package 5)
  const [globalPortUsd, setGlobalPortUsd] = useState(120_000);
  const [ucitsYears, setUcitsYears] = useState(15);
  const [daysInThailand, setDaysInThailand] = useState(210);
  const [remitPre2024Thb, setRemitPre2024Thb] = useState(300_000);
  const [remitPrincipalThb, setRemitPrincipalThb] = useState(200_000);
  const [remitPostGainThb, setRemitPostGainThb] = useState(450_000);
  const [foreignTaxPaidThb, setForeignTaxPaidThb] = useState(30_000);

  const estateVsUcits = useMemo(
    () =>
      computeUsEstateVsIrishUcits({
        portfolioUsd: globalPortUsd,
        usdThb: liveUsdThb,
        years: ucitsYears,
      }),
    [globalPortUsd, liveUsdThb, ucitsYears]
  );

  const foreignRemitPlan = useMemo(
    () =>
      computeThaiForeignRemittancePlan({
        daysInThailandThisYear: daysInThailand,
        thaiDomesticTaxableIncomeThb: annualIncome,
        remittedPre2024SavingsThb: remitPre2024Thb,
        remittedPost2024PrincipalThb: remitPrincipalThb,
        remittedPost2024GainThb: remitPostGainThb,
        foreignTaxAlreadyPaidThb: foreignTaxPaidThb,
      }),
    [daysInThailand, annualIncome, remitPre2024Thb, remitPrincipalThb, remitPostGainThb, foreignTaxPaidThb]
  );

  const fmtMoney = (v: number) => formatCurrencyFromThb(v, currency, usdThb, 0);

  return (
    <div className="space-y-5">
      {/* Room Header + Unified Parameters + Sub-Tab Strip */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 sm:text-xl">
            พอร์ตลงทุน วันตลาดร่วง &amp; การจัดการเงิน
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            รันทุกทฤษฎีการจัดพอร์ตและกลยุทธ์รับมือวิกฤตพร้อมกันบนแท่งราคาจริง — เห็นทั้งผลตอบแทน ความเจ็บสูงสุด (Max DD) และขนาดไม้ปลอดภัย
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-slate-500 dark:text-slate-400">สินทรัพย์ทดสอบ:</span>
            <select
              value={simSymbol}
              onChange={(e) => setSimSymbol(e.target.value as 'SPY' | 'QQQ' | 'BTC' | 'ETH' | 'GLD')}
              className="bg-transparent font-mono font-semibold text-slate-900 outline-none dark:text-slate-100"
            >
              <option value="SPY">SPY (S&amp;P 500)</option>
              <option value="QQQ">QQQ (Nasdaq)</option>
              <option value="BTC">BTC (Bitcoin)</option>
              <option value="ETH">ETH (Ethereum)</option>
              <option value="GLD">GLD (ทองคำ)</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-slate-500 dark:text-slate-400">ทุนเริ่ม (฿):</span>
            <input
              type="number"
              min={10000}
              step={50000}
              value={simCapitalThb}
              onChange={(e) => setSimCapitalThb(Math.max(10_000, Number(e.target.value) || 100_000))}
              className="w-24 bg-transparent font-mono font-semibold tabular-nums text-slate-900 outline-none dark:text-slate-100"
            />
          </label>
        </div>
      </div>

      {/* 4 Clean Sub-Tabs Inside Portfolio Room */}
      <div
        role="tablist"
        aria-label="หมวดวิจัยพอร์ตและการจัดการเงิน"
        className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
      >
        {(
          [
            { id: 'crash_matrix', label: 'เริ่มวันตลาดร่วง (5 วิกฤต × 7 กลยุทธ์)' },
            { id: 'portfolios_rebalance', label: `เปรียบเทียบ 9 พอร์ตดัง (รวม HRP) & Rebalance` },
            { id: 'money_mgmt', label: 'จัดการเงิน · Kelly · Turtle ATR · ทอง 96.5%' },
            { id: 'tax_fire', label: 'ภาษีไทย & นอก (UCITS/ม.41) · FIRE · ปลดหนี้' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            onClick={() => selectSub(tab.id)}
            className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              subTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ==================== TAB 1: CRASH-DAY MATRIX (ALL 5 SCENARIOS x 7 APPROACHES) ==================== */}
      {subTab === 'crash_matrix' && (
        <div className="space-y-5">
          {/* 1A: All-5 Historical Scenarios Matrix AT ONCE (No manual hunting needed!) */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตารางเปรียบเทียบครบทั้ง 5 เหตุการณ์ตลาด ({simSymbol} + Crypto Crash · รันพร้อมกันทันที)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  เทียบผลลัพธ์ปลายทางทันทีว่าถ้าเริ่มลงทุนวันแรกของวิกฤตแต่ละยุค ด้วยเงิน {fmtMoney(simCapitalThb)} กลยุทธ์ไหนรอดและกลยุทธ์ไหนเจ็บหนักสุด
                </p>
              </div>
              {loadingBundle && (
                <span className="text-xs text-sky-600 dark:text-sky-400">กำลังคำนวณแท่งราคาจริง...</span>
              )}
            </div>

            {bundle?.crashScenarios ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">สถานการณ์วิกฤต (คลิกเพื่อดูกราฟละเอียด)</th>
                      <th className="px-2 py-2 text-right font-medium">ก้อนเดียววันแรก</th>
                      <th className="px-2 py-2 text-right font-medium">DCA ปกติ</th>
                      <th className="px-2 py-2 text-right font-medium">Smart Fear-DCA</th>
                      <th className="px-2 py-2 text-right font-medium">Value Avg (EDCA)</th>
                      <th className="px-2 py-2 text-right font-medium">Dual Momentum</th>
                      <th className="px-2 py-2 text-right font-medium">CTA Long/Short</th>
                      <th className="pl-2 py-2 text-right font-medium">รอเงินสด 6 ด.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {bundle.crashScenarios.map((sc) => {
                      const getS = (id: string) => sc.strategies.find((x) => x.id === id);
                      const cols = [
                        getS('lump_sum'),
                        getS('classic_dca'),
                        getS('smart_fear_dca'),
                        getS('value_averaging_edca'),
                        getS('dual_momentum_gem'),
                        getS('cta_long_short'),
                        getS('cash_delay_6m'),
                      ];
                      const active = sc.scenarioId === activeScenarioReport?.scenarioId;
                      return (
                        <tr
                          key={sc.scenarioId}
                          onClick={() => setActiveScenarioId(sc.scenarioId)}
                          className={`cursor-pointer transition ${
                            active
                              ? 'bg-sky-50/70 dark:bg-sky-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {sc.scenarioLabelTh}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {sc.symbol} · {sc.barsUsed} วันทำการ
                            </div>
                          </td>
                          {cols.map((c, idx) => (
                            <td key={idx} className="px-2 py-2.5 text-right font-mono tabular-nums">
                              {c ? (
                                <div>
                                  <div
                                    className={`font-semibold ${
                                      c.netReturnPct >= 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {c.netReturnPct >= 0 ? '+' : ''}
                                    {c.netReturnPct.toFixed(1)}%
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    DD -{c.maxDrawdownPct.toFixed(0)}%
                                  </div>
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-4 h-36 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
            )}
          </section>

          {/* 1B: Active Scenario SVG + Full 7-Strategy Leaderboard */}
          {activeScenarioReport && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    เจาะลึกช่วง: {activeScenarioReport.scenarioLabelTh}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    {activeScenarioReport.summaryTh}
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {activeScenarioReport.dateStart} → {activeScenarioReport.dateEnd}
                </span>
              </div>

              <div className="mt-4">
                <MultiEquitySvg
                  series={activeScenarioReport.strategies.map((s) => ({
                    id: s.id,
                    label: `${s.shortLabelTh} (${s.netReturnPct >= 0 ? '+' : ''}${s.netReturnPct.toFixed(1)}%)`,
                    curve: s.curve,
                  }))}
                  currency={currency}
                  usdThb={usdThb}
                  dateStart={activeScenarioReport.dateStart}
                  dateEnd={activeScenarioReport.dateEnd}
                  ariaLabel="กราฟเปรียบเทียบ 7 กลยุทธ์ช่วงวิกฤต"
                />
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">กลยุทธ์</th>
                      <th className="px-2 py-2 text-right font-medium">มูลค่าปลายทาง</th>
                      <th className="px-2 py-2 text-right font-medium">กำไรสุทธิ</th>
                      <th className="px-2 py-2 text-right font-medium">ย่อลึกสุด (Max DD)</th>
                      <th className="px-2 py-2 text-right font-medium">ติดดอยนานสุด</th>
                      <th className="px-2 py-2 text-right font-medium">ดอกเบี้ย/ค่าฟี</th>
                      <th className="pl-2 py-2 font-medium">ระดับความเจ็บตัวจริง</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {activeScenarioReport.strategies.map((st) => (
                      <tr key={st.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{st.nameTh}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{st.categoryTh}</div>
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {fmtMoney(st.finalValueThb)}
                        </td>
                        <td
                          className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            st.netReturnPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {st.netReturnPct >= 0 ? '+' : ''}
                          {st.netReturnPct.toFixed(2)}%
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                          -{st.maxDrawdownPct.toFixed(1)}%
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {st.barsUnderwaterMax} วัน
                          {st.recoveryBars !== null ? ` (ฟื้น ${st.recoveryBars}ว.)` : ''}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          +{fmtMoney(st.interestEarnedThb)} / -{fmtMoney(st.feeAndSlipThb)}
                        </td>
                        <td className="pl-2 py-2.5 text-slate-700 dark:text-slate-300">
                          {st.painVerdictTh}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 2: 8 POPULAR PORTFOLIOS BATCH + AUTO-REBALANCE ==================== */}
      {subTab === 'portfolios_rebalance' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ทดสอบพอร์ตยอดนิยม &amp; พอร์ต Quant สถาบันครบทั้ง {bundle?.allPortfolios?.models?.length || 9} สูตรพร้อมกัน
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {bundle?.allPortfolios?.summaryTh || 'คำนวณบนข้อมูลจริง SPY / QQQ / GLD / TLT / IBIT พร้อมกัน (รวม #9 Hierarchical Risk Parity)'}
                </p>
              </div>
              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                <span className="text-slate-500 dark:text-slate-400">ย้อนหลัง:</span>
                <select
                  value={simYears}
                  onChange={(e) => setSimYears(Number(e.target.value) || 3)}
                  className="bg-transparent font-mono font-semibold text-slate-900 outline-none dark:text-slate-100"
                >
                  <option value={1}>1 ปีล่าสุด</option>
                  <option value={3}>3 ปีล่าสุด</option>
                  <option value={5}>5 ปีล่าสุด</option>
                  <option value={10}>10 ปีล่าสุด</option>
                </select>
              </label>
            </div>

            {bundle?.allPortfolios?.models?.length ? (
              <>
                <div className="mt-4">
                  <MultiEquitySvg
                    series={(() => {
                      const all = bundle.allPortfolios.models;
                      const top5 = all.slice(0, 5);
                      const hrp = all.find((x) => x.modelId === 'hrp_risk_parity');
                      const picked =
                        hrp && !top5.some((x) => x.modelId === hrp.modelId)
                          ? [...top5, hrp]
                          : all.slice(0, 6);
                      return picked.map((m) => ({
                        id: m.modelId,
                        label: `${m.nameTh.split('(')[0].trim()} (Sharpe ${m.sharpe.toFixed(2)})`,
                        curve: m.curve,
                      }));
                    })()}
                    currency={currency}
                    usdThb={usdThb}
                    dateStart={bundle.allPortfolios.dateStart}
                    dateEnd={bundle.allPortfolios.dateEnd}
                    ariaLabel="กราฟเปรียบเทียบพอร์ตยอดนิยม 9 สูตรรวม HRP"
                  />
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">สูตรพอร์ต</th>
                        <th className="px-2 py-2 text-right font-medium">มูลค่าปลายทาง</th>
                        <th className="px-2 py-2 text-right font-medium">กำไรรวม</th>
                        <th className="px-2 py-2 text-right font-medium">เฉลี่ย/ปี (CAGR)</th>
                        <th className="px-2 py-2 text-right font-medium">ย่อลึกสุด (DD)</th>
                        <th className="px-2 py-2 text-right font-medium">Sharpe / Calmar</th>
                        <th className="pl-2 py-2 text-right font-medium">ใช้งาน</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {bundle.allPortfolios.models.map((m: PortfolioBacktestResult) => {
                        const spec = EXPANDED_PORTFOLIO_MODELS.find((s) => s.id === m.modelId);
                        const selected = rebalModelId === m.modelId;
                        const weightList = m.latestWeightsPct
                          ? Object.entries(m.latestWeightsPct).sort((a, b) => b[1] - a[1])
                          : [];
                        return (
                          <tr
                            key={m.modelId}
                            className={selected ? 'bg-sky-50/70 dark:bg-sky-950/30' : ''}
                          >
                            <td className="py-2.5 pr-3">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{m.nameTh}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {spec?.subtitleTh || m.categoryTh}
                              </div>
                              {weightList.length > 0 && (
                                <div className="mt-0.5 font-mono text-[11px] text-sky-700 dark:text-sky-400">
                                  น้ำหนักล่าสุด: {weightList.map(([sym, pct]) => `${sym} ${pct}%`).join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {fmtMoney(m.finalValueThb)}
                            </td>
                            <td
                              className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                m.netReturnPct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {m.netReturnPct >= 0 ? '+' : ''}
                              {m.netReturnPct.toFixed(1)}%
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {m.cagrPct >= 0 ? '+' : ''}
                              {m.cagrPct.toFixed(1)}%
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                              -{m.maxDrawdownPct.toFixed(1)}%
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {m.sharpe.toFixed(2)} / {m.calmar.toFixed(2)}
                            </td>
                            <td className="pl-2 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => setRebalModelId(m.modelId)}
                                className="min-h-[32px] whitespace-nowrap rounded-md border border-slate-200 px-2.5 text-xs font-medium text-sky-700 hover:bg-sky-50 dark:border-slate-700 dark:text-sky-400 dark:hover:bg-sky-950/40"
                              >
                                {selected ? 'กำลังคำนวณ' : 'คำนวณ Rebalance'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="mt-4 h-44 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
            )}
          </section>

          {/* Interactive Rebalance Planner */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ตารางปรับสมดุลพอร์ตอัตโนมัติ (Auto-Rebalance): {activePortfolioSpec.nameTh}
                </h2>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {activePortfolioSpec.rebalanceRuleTh}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">เลือกแม่แบบพอร์ต:</span>
                <select
                  value={rebalModelId}
                  onChange={(e) => setRebalModelId(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {EXPANDED_PORTFOLIO_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.nameTh}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">เงินเติมรอบนี้ (฿ · ใช้ซื้อตัวที่ต่ำเป้าก่อนขาย):</span>
                <input
                  type="number"
                  step={5000}
                  value={newDepositThb}
                  onChange={(e) => setNewDepositThb(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">เกณฑ์สัดส่วนเพี้ยน ±(%):</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={driftThreshold}
                  onChange={(e) => setDriftThreshold(Math.max(1, Math.min(20, Number(e.target.value) || 5)))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">สินทรัพย์</th>
                    <th className="px-2 py-2 text-right font-medium">มูลค่าที่มีอยู่ (฿)</th>
                    <th className="px-2 py-2 text-right font-medium">สัดส่วนจริง / เป้า</th>
                    <th className="px-2 py-2 text-right font-medium">เพี้ยน</th>
                    <th className="pl-2 py-2 text-right font-medium">คำสั่งปรับสมดุล</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {rebalancePlan.rows.map((r) => (
                    <tr key={r.symbol}>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{r.symbol}</span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">{r.labelTh}</span>
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <input
                          type="number"
                          step={5000}
                          value={holdingsMap[r.symbol] ?? Math.round((r.targetPct / 100) * simCapitalThb)}
                          onChange={(e) =>
                            setHoldingsMap((prev) => ({
                              ...prev,
                              [r.symbol]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-28 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        {r.currentPct.toFixed(1)}% / {r.targetPct.toFixed(1)}%
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-mono tabular-nums ${
                          Math.abs(r.driftPct) >= driftThreshold
                            ? 'font-semibold text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {r.driftPct >= 0 ? '+' : ''}
                        {r.driftPct.toFixed(1)}%
                      </td>
                      <td className="pl-2 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {r.action === 'BUY' ? (
                          <span className="text-emerald-600 dark:text-emerald-400">ซื้อเพิ่ม +{fmtMoney(r.amountThb)}</span>
                        ) : r.action === 'SELL' ? (
                          <span className="text-rose-600 dark:text-rose-400">ลดสัดส่วน -{fmtMoney(r.amountThb)}</span>
                        ) : (
                          <span className="text-slate-400">คงเดิม</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{rebalancePlan.summaryTh}</p>
          </section>
        </div>
      )}

      {/* ==================== TAB 3: UNIFIED MONEY MANAGEMENT + DIP TRANCHES + GOLD 96.5% ==================== */}
      {subTab === 'money_mgmt' && (
        <div className="space-y-5">
          {/* Shared Inputs Strip */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ศูนย์บริหารเงิน &amp; คุมขนาดไม้ครบทุกสูตร (1–2% Rule · Half-Kelly · Turtle ATR · บันไดช้อน 5 ไม้)
              </h2>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ทุนลงทุนรวม (฿)</span>
                <input
                  type="number"
                  step={50000}
                  value={mmEquityThb}
                  onChange={(e) => setMmEquityThb(Math.max(10_000, Number(e.target.value) || 300_000))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ยอมเสีย/ไม้ (%)</span>
                <input
                  type="number"
                  step={0.25}
                  value={mmRiskPct}
                  onChange={(e) => setMmRiskPct(Math.max(0.25, Math.min(10, Number(e.target.value) || 1.5)))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ATR เหวี่ยง/วัน (%)</span>
                <input
                  type="number"
                  step={0.5}
                  value={mmAtrPct}
                  onChange={(e) => setMmAtrPct(Math.max(0.5, Math.min(20, Number(e.target.value) || 3.2)))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">Win Rate (%)</span>
                <input
                  type="number"
                  value={mmWinRate}
                  onChange={(e) => setMmWinRate(Math.max(5, Math.min(95, Number(e.target.value) || 48)))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">Avg Win/Loss (R)</span>
                <input
                  type="number"
                  step={0.1}
                  value={mmPayoffRatio}
                  onChange={(e) => setMmPayoffRatio(Math.max(0.2, Number(e.target.value) || 1.8))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ค่าใช้จ่าย/เดือน (฿)</span>
                <input
                  type="number"
                  step={5000}
                  value={mmMonthlyExpenseThb}
                  onChange={(e) => setMmMonthlyExpenseThb(Math.max(5000, Number(e.target.value) || 25_000))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>

            {/* 4 Key Position Sizing Outputs */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">1–2% Rule · ขาดทุนสูงสุด/ไม้</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtMoney(mmReport.maxRiskAmountThb)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  โดนคัต {mmRiskPct}% ต่อให้แพ้ 10 ครั้งติดทุนยังเหลือ {(Math.pow(1 - mmRiskPct / 100, 10) * 100).toFixed(0)}%
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Turtle ATR Unit Sizing (SL {mmReport.stopDistancePct}%)</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-sky-600 dark:text-sky-400">
                  {fmtMoney(mmReport.turtlePosSizeThb)} / ไม้
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  คิดเป็น {mmReport.turtleWeightPct}% ของพอร์ต — สินทรัพย์เหวี่ยงแรงต้องลงไม้น้อยลงอัตโนมัติ
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Half-Kelly &amp; โอกาสพัง -50%</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {mmReport.ror.halfKellyPct}% · RoR {mmReport.ror.riskOfRuin50Pct.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Expectancy {mmReport.ror.expectancyR >= 0 ? '+' : ''}{mmReport.ror.expectancyR.toFixed(2)}R · แพ้ติด P95 {mmReport.ror.maxConsecLoss95} ไม้
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">กันชน 3 ถัง · ฉุกเฉิน 6 ด. แยกขาด</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {fmtMoney(mmReport.emergencyCashThb)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  + สำรองรอช้อนวิกฤต 25% ({fmtMoney(mmReport.dipReserveThb)})
                </div>
              </div>
            </div>
          </section>

          {/* 2-Column: Dip Tranche Ladder + DCA / Thai Gold 96.5% & Bonds */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  แผนแบ่ง 5 ไม้รับวิกฤต (จากทุน {fmtMoney(simCapitalThb)})
                </h3>
              </div>
              <div className="mt-3 divide-y divide-slate-200 text-xs dark:divide-slate-800">
                {mmReport.tranches.map((t, idx) => (
                  <div key={idx} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{t.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">สัดส่วน {t.pct}% ของก้อนทุน</div>
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {fmtMoney(t.amountThb)}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  DCA สะสม · ทองคำ 96.5% &amp; พันธบัตรปลอดภัย
                </h3>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2.5 text-xs">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ออม/เดือน (฿)</span>
                  <input
                    type="number"
                    step={1000}
                    value={dcaMonthlyThb}
                    onChange={(e) => setDcaMonthlyThb(Math.max(500, Number(e.target.value) || 5000))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ระยะเวลา (ปี)</span>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={dcaYears}
                    onChange={(e) => setDcaYears(Math.max(1, Math.min(40, Number(e.target.value) || 5)))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">โตคาดการณ์ (%/ปี)</span>
                  <input
                    type="number"
                    step={0.5}
                    value={dcaExpReturnPct}
                    onChange={(e) => setDcaExpReturnPct(Number(e.target.value) || 7)}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">กรณีปกติ (+{dcaExpReturnPct}%/ปี)</div>
                  <div className="mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {fmtMoney(mmReport.dcaBaseFuture)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ทุนสะสม {fmtMoney(mmReport.dcaTotalIn)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">กรณีตลาดหมีหนัก</div>
                  <div className="mt-0.5 text-sm font-bold text-rose-600 dark:text-rose-400">
                    {fmtMoney(mmReport.dcaBearFuture)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Stress Test ลำดับผลตอบแทนแย่</div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                <span className="text-slate-600 dark:text-slate-300">
                  ทองแท่งไทย 96.5% ประมาณการสด (Spot ${Math.round(liveGoldSpot).toLocaleString()} · {liveUsdThb.toFixed(2)} บ./$)
                </span>
                <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  ฿{gold965PerBaht.toLocaleString('th-TH')}/บาท
                </span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: THAI TAX + FIRE + DIVIDEND TAX CREDIT + DEBT ==================== */}
      {subTab === 'tax_fire' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ภาษีเงินได้บุคคลธรรมดา · RMF / ThaiESG · เส้นทางเกษียณ FIRE (หักเงินเฟ้อจริง)
            </h2>

            <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">เงินได้สุทธิ/ปี (฿)</span>
                <input type="number" step={50000} value={annualIncome} onChange={(e) => setAnnualIncome(Math.max(0, Number(e.target.value) || 0))} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">RMF/PVD (฿)</span>
                <input type="number" step={10000} value={rmfAmt} onChange={(e) => setRmfAmt(Math.max(0, Number(e.target.value) || 0))} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ThaiESG (฿)</span>
                <input type="number" step={10000} value={esgAmt} onChange={(e) => setEsgAmt(Math.max(0, Number(e.target.value) || 0))} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ใช้จ่ายเกษียณ/ด. (฿)</span>
                <input type="number" step={5000} value={retireExpense} onChange={(e) => setRetireExpense(Math.max(5000, Number(e.target.value) || 30000))} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">ระยะเวลา (ปี)</span>
                <input type="number" min={5} max={45} value={fireYears} onChange={(e) => setFireYears(Math.max(5, Math.min(45, Number(e.target.value) || 20)))} className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
              </label>
              <label className="block">
                <span className="text-slate-500 dark:text-slate-400">โตคาดหวัง / เงินเฟ้อ %</span>
                <div className="mt-1 flex gap-1">
                  <input type="number" step={0.5} value={fireNomRet} onChange={(e) => setFireNomRet(Number(e.target.value) || 8)} className="min-h-[38px] w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
                  <input type="number" step={0.2} value={fireInf} onChange={(e) => setFireInf(Number(e.target.value) || 2.5)} className="min-h-[38px] w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
                </div>
              </label>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ประหยัดภาษี/ปี</div>
                <div className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {fmtMoney(firePlan.taxSavedAnnualThb)}
                </div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ฐานภาษีสูงสุด {firePlan.marginalRatePct}%</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">เป้า FIRE (อำนาจซื้อวันนี้)</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                  {fmtMoney(firePlan.fireTargetRealThb)}
                </div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                  {firePlan.fireReachedYear ? `ถึงเป้า ~ปีที่ ${firePlan.fireReachedYear}` : 'ต้องเพิ่ม DCA หรือเวลา'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">พอร์ตจริงปีที่ {fireYears}</div>
                <div className="mt-0.5 text-base font-bold text-sky-600 dark:text-sky-400">
                  {fmtMoney(firePlan.finalRealThb)}
                </div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">หักเงินเฟ้อ {fireInf}%/ปี</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">โอกาสรอด 30 ปี (1,000 Paths)</div>
                <div className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {mcRet.survivalRatePct.toFixed(0)}%
                </div>
                <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">SWR 4% หลังเกษียณ</div>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">เส้นทางความมั่งคั่งเทียบกรณีตลาดหมี</span>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-950">
                  <button type="button" onClick={() => setFireScaleMode('real')} className={`rounded-md px-2.5 py-1 ${fireScaleMode === 'real' ? 'bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100' : 'text-slate-500'}`}>Real</button>
                  <button type="button" onClick={() => setFireScaleMode('nominal')} className={`rounded-md px-2.5 py-1 ${fireScaleMode === 'nominal' ? 'bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100' : 'text-slate-500'}`}>Nominal</button>
                </div>
              </div>
              <FireTrajectorySvg
                points={firePlan.yearlyTrajectory}
                fireTargetRealThb={firePlan.fireTargetRealThb}
                fireTargetNominalThb={firePlan.fireTargetRealThb * Math.pow(1 + fireInf / 100, fireYears)}
                scaleMode={fireScaleMode}
                currency={currency}
                usdThb={usdThb}
              />
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">เครดิตภาษีเงินปันผล (ม.47 ทวิ)</h3>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ปันผลรับก่อนหัก ณ ที่จ่าย (฿)</span>
                  <input type="number" step={10000} value={grossDiv} onChange={(e) => setGrossDiv(Math.max(0, Number(e.target.value) || 0))} className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">อัตราภาษีนิติบุคคลบริษัท</span>
                  <select value={corpRate} onChange={(e) => setCorpRate(Number(e.target.value) as 20 | 23 | 25 | 30)} className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-950">
                    <option value={20}>20% (นิติบุคคลทั่วไป)</option>
                    <option value={23}>23%</option>
                    <option value={25}>25%</option>
                    <option value={30}>30%</option>
                  </select>
                </label>
              </div>
              <p className="mt-3 text-xs text-slate-700 dark:text-slate-300">
                เครดิตภาษีที่ได้: <strong className="font-mono">{fmtMoney(divTax.taxCreditThb)}</strong> · ยื่นขอคืน/ประหยัดสุทธิ{' '}
                <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                  {fmtMoney(Math.max(0, divTax.advantageThb))}
                </strong>
                {' '}— {divTax.advantageThb > 0 ? 'แนะนำยื่นรวมเครดิตภาษี (คุ้มกว่าหัก ณ ที่จ่าย 10%)' : 'แนะนำเลือกหัก ณ ที่จ่าย 10% จบ'}
              </p>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">ปลดหนี้ Avalanche vs Snowball</h3>
                <label className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">โปะเพิ่ม/ด.:</span>
                  <input type="number" step={1000} value={extraDebtPay} onChange={(e) => setExtraDebtPay(Math.max(0, Number(e.target.value) || 0))} className="w-24 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950" />
                </label>
              </div>
              <p className="mt-3 text-xs text-slate-700 dark:text-slate-300">
                วิธี Avalanche (ปิดดอกแพงก่อน): หมดหนี้ใน <strong className="font-mono">{debtPlan.avalancheMonths} เดือน</strong> · ดอกเบี้ยรวม{' '}
                <strong className="font-mono">{fmtMoney(debtPlan.avalancheInterestThb)}</strong> · ประหยัดกว่าวิธี Snowball{' '}
                <strong className="font-mono text-emerald-600 dark:text-emerald-400">{fmtMoney(debtPlan.interestSavedByAvalancheThb)}</strong>
              </p>
            </section>
          </div>

          {/* Thai Global Investor Tax Shield: US Estate Tax vs Irish UCITS & Section 41 Remittance Planner */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เกราะภาษีมรดกสหรัฐฯ ($60k) vs กองทุนไอร์แลนด์ (CSPX / VWRA)
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                นักลงทุนไทยถือหุ้น/ETF สหรัฐฯ โดยตรง (SPY/VOO) เกิน $60,000 เสี่ยงภาษีมรดกสูงสุด 40% + หักปันผล 30% เทียบถือ Irish UCITS (15% WHT, ภาษีมรดก $0)
              </p>

              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">มูลค่าพอร์ตนอก ($ USD)</span>
                  <input
                    type="number"
                    step={10000}
                    min={0}
                    value={globalPortUsd}
                    onChange={(e) => setGlobalPortUsd(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ระยะเวลาทบต้น (ปี)</span>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={ucitsYears}
                    onChange={(e) => setUcitsYears(Math.max(1, Math.min(40, Number(e.target.value) || 15)))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500">ความเสี่ยงภาษีมรดก US</div>
                  <div className={`mt-0.5 text-sm font-bold ${estateVsUcits.usEstateTaxUsd > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {formatCurrencyFromUsd(estateVsUcits.usEstateTaxUsd, currency, usdThb, 0)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-400">{estateVsUcits.effectiveEstateRatePct}% ของพอร์ต</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500">ประหยัดภาษีปันผล/ปี</div>
                  <div className="mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrencyFromUsd(estateVsUcits.annualDivWhtSavedUsd, currency, usdThb, 0)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-400">15% vs 30% WHT</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500">ส่วนต่างปลายทาง {ucitsYears} ปี</div>
                  <div className="mt-0.5 text-sm font-bold text-sky-600 dark:text-sky-400">
                    +{formatCurrencyFromUsd(estateVsUcits.netAdvantageUcitsUsd, currency, usdThb, 0)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-400">กำไรสุทธิ UCITS</div>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {estateVsUcits.verdictTh}
              </p>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  วางแผนนำเงินนอกกลับไทย ม.41 (ป.161/162) &amp; เกณฑ์ 180 วัน
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                แยกเงินออมก่อนปี 2567 / เงินต้นเดิม vs กำไรหลังปี 2567 ที่โอนเข้าไทย พร้อมคำนวณหักเครดิตภาษีต่างประเทศ (DTA)
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">วันอยู่ในไทยปีนี้</span>
                  <input
                    type="number"
                    min={0}
                    max={366}
                    value={daysInThailand}
                    onChange={(e) => setDaysInThailand(Math.max(0, Math.min(366, Number(e.target.value) || 0)))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">ออมก่อนปี 2567 (฿)</span>
                  <input
                    type="number"
                    step={50000}
                    min={0}
                    value={remitPre2024Thb}
                    onChange={(e) => setRemitPre2024Thb(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">เงินต้นหลัง 2567 (฿)</span>
                  <input
                    type="number"
                    step={50000}
                    min={0}
                    value={remitPrincipalThb}
                    onChange={(e) => setRemitPrincipalThb(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500 dark:text-slate-400">กำไรที่โอนเข้าไทย (฿)</span>
                  <input
                    type="number"
                    step={50000}
                    min={0}
                    value={remitPostGainThb}
                    onChange={(e) => setRemitPostGainThb(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-slate-500 dark:text-slate-400">เครดิตภาษีที่จ่ายในต่างประเทศแล้ว (฿)</span>
                  <input
                    type="number"
                    step={10000}
                    min={0}
                    value={foreignTaxPaidThb}
                    onChange={(e) => setForeignTaxPaidThb(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500">ส่วนยกเว้น ม.41</div>
                  <div className="mt-0.5 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {fmtMoney(foreignRemitPlan.exemptAmountThb)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-400">
                    {foreignRemitPlan.isThaiTaxResident ? 'Resident ≥180 วัน' : 'Non-Resident <180 วัน'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500">ยอดเข้าเกณฑ์ยื่น ภ.ง.ด.90</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {fmtMoney(foreignRemitPlan.assessableForeignIncomeThb)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-400">หักเครดิต {fmtMoney(foreignRemitPlan.foreignTaxCreditUsedThb)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                  <div className="font-sans text-[11px] text-slate-500">ภาษีไทยเพิ่มสุทธิ</div>
                  <div className={`mt-0.5 text-sm font-bold ${foreignRemitPlan.netPayableTaxThb > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {fmtMoney(foreignRemitPlan.netPayableTaxThb)}
                  </div>
                  <div className="font-sans text-[11px] text-slate-400">อัตราแท้จริง {foreignRemitPlan.effectiveRemitTaxRatePct}%</div>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {foreignRemitPlan.verdictTh}
              </p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
