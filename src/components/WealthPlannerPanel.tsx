import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Landmark,
  Scale,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  computeRebalancePlan,
  computeRiskOfRuinAndKelly,
  computeThaiTaxAndFirePlan,
  WEALTH_PRESETS,
  type FireYearPoint,
} from '../lib/wealthEngine';

function fmtThb(v: number): string {
  return `฿${Math.round(v).toLocaleString('th-TH')}`;
}

/** SVG chart comparing Nominal, Inflation-Adjusted Real Wealth, and Sequence-of-Returns Bear Shock */
const FireTrajectorySvg: React.FC<{
  points: FireYearPoint[];
  fireTargetRealThb: number;
  fireTargetNominalThb: number;
  scaleMode: 'real' | 'nominal';
}> = ({ points, fireTargetRealThb, fireTargetNominalThb, scaleMode }) => {
  const pts = points.length >= 2 ? points : [
    { year: 1, investedThb: 0, nominalWealthThb: 100000, realWealthThb: 100000, bearShockWealthThb: 80000, annualDividendThb: 0 },
    { year: 2, investedThb: 0, nominalWealthThb: 120000, realWealthThb: 115000, bearShockWealthThb: 90000, annualDividendThb: 0 },
  ];

  const activeTarget = scaleMode === 'real' ? fireTargetRealThb : fireTargetNominalThb;
  const maxY = Math.max(
    100_000,
    activeTarget * 1.05,
    ...pts.map((p) => (scaleMode === 'real' ? p.realWealthThb : p.nominalWealthThb))
  );
  const w = 680;
  const h = 195;
  const padL = 68;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const toX = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const toY = (v: number) => padT + ((maxY - Math.max(0, v)) / maxY) * innerH;

  const nominalPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.nominalWealthThb).toFixed(1)}`)
    .join(' ');
  const realPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.realWealthThb).toFixed(1)}`)
    .join(' ');
  const bearPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.bearShockWealthThb).toFixed(1)}`)
    .join(' ');
  const fireY = toY(activeTarget);

  const fmtAxisM = (v: number) =>
    v >= 1_000_000 ? `฿${(v / 1_000_000).toFixed(1)}M` : `฿${Math.round(v / 1000)}k`;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-48 w-full min-w-[320px] select-none"
        role="img"
        aria-label="กราฟเส้นทางความมั่งคั่ง FIRE เทียบเงินเฟ้อและกรณีวิกฤตตลาดหมี"
      >
        {[maxY, maxY * 0.5, 0].map((v, idx) => {
          const y = toY(v);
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
                {fmtAxisM(v)}
              </text>
            </g>
          );
        })}

        {fireY >= padT && fireY <= padT + innerH && (
          <g>
            <line
              x1={padL}
              y1={fireY}
              x2={w - padR}
              y2={fireY}
              stroke="currentColor"
              strokeDasharray="4 4"
              className="text-amber-500 dark:text-amber-400"
            />
            <text
              x={w - padR}
              y={fireY - 4}
              textAnchor="end"
              className="fill-amber-600 font-mono text-[10px] dark:fill-amber-400"
            >
              {scaleMode === 'real' ? 'เป้า FIRE (อำนาจซื้อวันนี้)' : 'เป้า FIRE (ปรับเงินเฟ้ออนาคต)'} ({fmtAxisM(activeTarget)})
            </text>
          </g>
        )}

        {scaleMode === 'nominal' ? (
          <path
            d={nominalPath}
            fill="none"
            strokeWidth={2.4}
            className="stroke-sky-600 dark:stroke-sky-400"
          />
        ) : (
          <>
            <path
              d={realPath}
              fill="none"
              strokeWidth={2.4}
              className="stroke-emerald-600 dark:stroke-emerald-400"
            />
            <path
              d={bearPath}
              fill="none"
              strokeWidth={1.8}
              className="stroke-rose-500 dark:stroke-rose-400"
            />
          </>
        )}

        <text x={padL} y={h - 6} className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400">
          ปีที่ 1
        </text>
        <text
          x={padL + innerW / 2}
          y={h - 6}
          textAnchor="middle"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          ปีที่ {Math.ceil(pts.length / 2)}
        </text>
        <text
          x={w - padR}
          y={h - 6}
          textAnchor="end"
          className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
        >
          ปีที่ {pts[pts.length - 1]?.year}
        </text>
      </svg>

      <div className="mt-1 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        {scaleMode === 'real' ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-4 rounded-xs bg-emerald-600 dark:bg-emerald-400" />
              อำนาจซื้อจริงหลังหักเงินเฟ้อ (Real Wealth)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-4 rounded-xs bg-rose-500" />
              กรณีเจอวิกฤตตลาดหมี (-30% / -22% · ค่าเงินวันนี้)
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 rounded-xs bg-sky-600 dark:bg-sky-400" />
            มูลค่าตัวเลขหน้าพอร์ต (Nominal · เทียบเป้าปรับเงินเฟ้ออนาคต)
          </span>
        )}
      </div>
    </div>
  );
};

export const WealthPlannerPanel: React.FC = () => {
  // 1. Core-Satellite & Auto-Rebalance State
  const [presetId, setPresetId] = useState<string>(WEALTH_PRESETS[0].id);
  const activePreset = useMemo(
    () => WEALTH_PRESETS.find((p) => p.id === presetId) || WEALTH_PRESETS[0],
    [presetId]
  );
  const [holdingsMap, setHoldingsMap] = useState<Record<string, number>>({
    SPY: 240_000,
    GOLD: 65_000,
    BOND: 50_000,
    QQQ: 95_000,
    BTC: 50_000,
    TLT: 120_000,
    IEF: 60_000,
    COMM: 30_000,
    NVDA: 45_000,
  });
  const [newDepositThb, setNewDepositThb] = useState<number>(20_000);
  const [driftThreshold, setDriftThreshold] = useState<number>(5);

  const rebalancePlan = useMemo(() => {
    const inputs = activePreset.allocations.map((a) => ({
      symbol: a.symbol,
      labelTh: a.labelTh,
      targetPct: a.targetPct,
      currentValueThb: holdingsMap[a.symbol] ?? Math.round(a.targetPct * 5000),
    }));
    return computeRebalancePlan(inputs, newDepositThb, driftThreshold);
  }, [activePreset, holdingsMap, newDepositThb, driftThreshold]);

  // 2. Thai Tax + RMF/ThaiESG + 30-Year Inflation-Adjusted FIRE State
  const [initialCap, setInitialCap] = useState<number>(300_000);
  const [monthlyDca, setMonthlyDca] = useState<number>(15_000);
  const [years, setYears] = useState<number>(20);
  const [nomReturn, setNomReturn] = useState<number>(8);
  const [inflation, setInflation] = useState<number>(2.5);
  const [annualIncome, setAnnualIncome] = useState<number>(900_000);
  const [rmfAmt, setRmfAmt] = useState<number>(100_000);
  const [esgAmt, setEsgAmt] = useState<number>(60_000);
  const [retireExpense, setRetireExpense] = useState<number>(35_000);
  const [swrPct, setSwrPct] = useState<number>(4.0);
  const [fireScaleMode, setFireScaleMode] = useState<'real' | 'nominal'>('real');

  const firePlan = useMemo(
    () =>
      computeThaiTaxAndFirePlan({
        initialCapitalThb: initialCap,
        monthlyDcaThb: monthlyDca,
        years,
        expectedNominalReturnPct: nomReturn,
        inflationPct: inflation,
        annualTaxableIncomeThb: annualIncome,
        rmfContributionThb: rmfAmt,
        thaiEsgContributionThb: esgAmt,
        monthlyRetirementExpenseThb: retireExpense,
        safeWithdrawalRatePct: swrPct,
        dividendYieldPct: 3.0,
      }),
    [initialCap, monthlyDca, years, nomReturn, inflation, annualIncome, rmfAmt, esgAmt, retireExpense, swrPct]
  );

  // 3. Trader Risk-of-Ruin & Kelly Sizer
  const [winRate, setWinRate] = useState<number>(46);
  const [payoffRatio, setPayoffRatio] = useState<number>(1.8);
  const [riskPerTrade, setRiskPerTrade] = useState<number>(1.5);

  const rorReport = useMemo(
    () =>
      computeRiskOfRuinAndKelly({
        winRatePct: winRate,
        avgWinToLossRatio: payoffRatio,
        riskPerTradePct: riskPerTrade,
      }),
    [winRate, payoffRatio, riskPerTrade]
  );

  return (
    <div className="space-y-5">
      {/* ==================== 1. CORE-SATELLITE & AUTO-REBALANCE DRIFT CALCULATOR ==================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-400">
              <Scale className="h-4 w-4" />
              <span>สถาปัตยกรรมพอร์ต Core-Satellite &amp; คำนวณปรับสมดุลอัตโนมัติ (Auto-Rebalance)</span>
            </div>
            <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              แยกพอร์ตลงทุนระยะยาว ({activePreset.corePct}%) ออกจากพอร์ตเทรดซิ่ง ({activePreset.satellitePct}%) และคำนวณยอดซื้อ/ขายจริงเป็นเงินบาท
            </h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {WEALTH_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  const curTotal = activePreset.allocations.reduce(
                    (sum, a) => sum + (holdingsMap[a.symbol] ?? Math.round(a.targetPct * 5000)),
                    0
                  );
                  const totalToSplit = curTotal > 0 ? curTotal : 500_000;
                  setHoldingsMap((prev) => {
                    const next = { ...prev };
                    for (const a of p.allocations) {
                      next[a.symbol] = Math.round((totalToSplit * a.targetPct) / 100);
                    }
                    return next;
                  });
                  setPresetId(p.id);
                }}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  presetId === p.id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {p.nameTh}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950/60">
          <span className="text-slate-700 dark:text-slate-300">{rebalancePlan.summaryTh}</span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">เงินออมใหม่ (บาท):</span>
              <input
                type="number"
                min={0}
                step={5000}
                value={newDepositThb}
                onChange={(e) => {
                  const v = e.target.value === '' ? 0 : Number(e.target.value);
                  if (Number.isFinite(v)) setNewDepositThb(Math.max(0, v));
                }}
                className="min-h-[36px] w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">เกณฑ์เพี้ยน (±%):</span>
              <input
                type="number"
                min={1}
                max={20}
                value={driftThreshold}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) setDriftThreshold(v);
                }}
                onBlur={() => setDriftThreshold((prev) => Math.max(1, Math.min(20, prev || 5)))}
                className="min-h-[36px] w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">สินทรัพย์</th>
                <th className="px-2 py-2 text-right font-medium">มูลค่าถือปัจจุบัน (แก้ไขได้)</th>
                <th className="px-2 py-2 text-right font-medium">สัดส่วนปัจจุบัน / เป้า</th>
                <th className="px-2 py-2 text-right font-medium">ความเพี้ยน (Drift)</th>
                <th className="pl-2 py-2 text-right font-medium">คำสั่ง Rebalance (บาท)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rebalancePlan.rows.map((row) => (
                <tr key={row.symbol}>
                  <td className="py-2.5 pr-3">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {row.symbol}
                    </span>
                    <span className="ml-2 text-slate-600 dark:text-slate-300">{row.labelTh}</span>
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    <input
                      type="number"
                      aria-label={`มูลค่าถือปัจจุบันของ ${row.symbol}`}
                      min={0}
                      step={5000}
                      value={holdingsMap[row.symbol] ?? Math.round(row.targetPct * 5000)}
                      onChange={(e) =>
                        setHoldingsMap((prev) => ({
                          ...prev,
                          [row.symbol]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="min-h-[36px] w-28 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {row.currentPct.toFixed(1)}% / <strong>{row.targetPct.toFixed(1)}%</strong>
                  </td>
                  <td
                    className={`px-2 py-2.5 text-right font-mono tabular-nums ${
                      Math.abs(row.driftPct) >= driftThreshold
                        ? 'font-semibold text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {row.driftPct >= 0 ? '+' : ''}
                    {row.driftPct.toFixed(1)}%
                  </td>
                  <td className="pl-2 py-2.5 text-right font-mono font-semibold tabular-nums">
                    {row.action === 'BUY' ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        ซื้อเพิ่ม +{fmtThb(row.amountThb)}
                      </span>
                    ) : row.action === 'SELL' ? (
                      <span className="text-rose-600 dark:text-rose-400">
                        ขายลด -{fmtThb(row.amountThb)}
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">คงเดิม</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ==================== 2. THAI TAX (RMF/ThaiESG) + INFLATION-ADJUSTED FIRE SIMULATOR ==================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Landmark className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            แผนเกษียณ FIRE ปรับเงินเฟ้อ + ลดหย่อนภาษีไทย (RMF / ThaiESG) &amp; ปันผลทบต้น
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          คำนวณภาษีเงินได้บุคคลธรรมดาไทยแบบขั้นบันไดจริง นำเงินคืนภาษีไปลงทุนทบต้นต่อ และจำลองกรณีเจอวิกฤตตลาดหมี (-30% / -22%)
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-5">
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">เงินตั้งต้น (บาท)</span>
            <input
              type="number"
              step={50000}
              value={initialCap}
              onChange={(e) => setInitialCap(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">ออมต่อเดือน (บาท)</span>
            <input
              type="number"
              step={1000}
              value={monthlyDca}
              onChange={(e) => setMonthlyDca(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">ระยะเวลา (ปี)</span>
            <input
              type="number"
              min={1}
              max={40}
              value={years}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setYears(v);
              }}
              onBlur={() => setYears((prev) => Math.max(1, Math.min(40, prev || 10)))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <div className="flex gap-2">
            <label className="block w-1/2">
              <span className="text-slate-500 dark:text-slate-400">ผลตอบแทน %/ปี</span>
              <input
                type="number"
                aria-label="ผลตอบแทนคาดหวังต่อปี"
                step={0.5}
                value={nomReturn}
                onChange={(e) => setNomReturn(Number(e.target.value) || 0)}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block w-1/2">
              <span className="text-slate-500 dark:text-slate-400">เงินเฟ้อ %/ปี</span>
              <input
                type="number"
                aria-label="อัตราเงินเฟ้อต่อปี"
                step={0.5}
                value={inflation}
                onChange={(e) => setInflation(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">รายได้สุทธิ/ปี (ฐานภาษี)</span>
            <input
              type="number"
              step={50000}
              value={annualIncome}
              onChange={(e) => setAnnualIncome(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">ซื้อ RMF/ปี (บาท)</span>
            <input
              type="number"
              step={10000}
              value={rmfAmt}
              onChange={(e) => setRmfAmt(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">ซื้อ ThaiESG/ปี (บาท)</span>
            <input
              type="number"
              step={10000}
              value={esgAmt}
              onChange={(e) => setEsgAmt(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">ค่าใช้จ่ายหลังเกษียณ/เดือน</span>
            <input
              type="number"
              step={5000}
              value={retireExpense}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setRetireExpense(v);
              }}
              onBlur={() => setRetireExpense((prev) => Math.max(5000, prev || 35000))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="text-slate-500 dark:text-slate-400">อัตราถอนปลอดภัย SWR %</span>
            <input
              type="number"
              step={0.5}
              min={2}
              max={6}
              value={swrPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setSwrPct(v);
              }}
              onBlur={() => setSwrPct((prev) => Math.max(2, Math.min(6, prev || 4)))}
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <div className="rounded-lg bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">ประหยัดภาษีไทย/ปี</div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              +{fmtThb(firePlan.taxSavedAnnualThb)}
            </div>
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              ฐาน {firePlan.marginalRatePct}% · ใช้สิทธิ {fmtThb(firePlan.effectiveDeductibleThb)}
            </div>
          </div>
        </div>

        {/* FIRE KPI Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-y border-slate-200 py-3.5 font-mono text-xs tabular-nums dark:border-slate-800 sm:grid-cols-4">
          <div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              อำนาจซื้อจริงปีที่ {years} (หักเงินเฟ้อ)
            </div>
            <div className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
              {fmtThb(firePlan.finalRealThb)}
            </div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              ตัวเลขหน้าพอร์ต {fmtThb(firePlan.finalNominalThb)}
            </div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              กรณีเจอวิกฤตตลาดหมี (-30% / -22%)
            </div>
            <div className="mt-0.5 text-base font-bold text-rose-600 dark:text-rose-400">
              {fmtThb(firePlan.finalBearShockThb)}
            </div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              อำนาจซื้อจริงหลังวิกฤต
            </div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              รายได้ Passive จริง/เดือน (SWR {swrPct}%)
            </div>
            <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
              {fmtThb(firePlan.monthlyPassiveIncomeRealThb)}/ด.
            </div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              เป้า FIRE {fmtThb(firePlan.fireTargetRealThb)}
            </div>
          </div>
          <div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              สถานะถึงเป้าหมาย FIRE
            </div>
            <div className="mt-0.5 text-base font-bold text-sky-700 dark:text-sky-400">
              {firePlan.fireReachedYear ? `ถึงเป้าในปีที่ ${firePlan.fireReachedYear}` : `ยังไม่ถึงใน ${years} ปี`}
            </div>
            <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
              ปันผลปีท้าย ~{fmtThb(firePlan.yearlyTrajectory[firePlan.yearlyTrajectory.length - 1]?.annualDividendThb ?? 0)}/ปี
            </div>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              สเกลกราฟเส้นทาง FIRE (เทียบเป้าแบบสกุลเงินเดียวกัน):
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setFireScaleMode('real')}
                className={`min-h-[36px] rounded-md px-3 py-1 font-medium transition ${
                  fireScaleMode === 'real'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                อำนาจซื้อจริง (Real)
              </button>
              <button
                type="button"
                onClick={() => setFireScaleMode('nominal')}
                className={`min-h-[36px] rounded-md px-3 py-1 font-medium transition ${
                  fireScaleMode === 'nominal'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ตัวเลขหน้าพอร์ต (Nominal)
              </button>
            </div>
          </div>
          <FireTrajectorySvg
            points={firePlan.yearlyTrajectory}
            fireTargetRealThb={firePlan.fireTargetRealThb}
            fireTargetNominalThb={firePlan.fireTargetRealThb * Math.pow(1 + inflation / 100, years)}
            scaleMode={fireScaleMode}
          />
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {firePlan.fxImpactNoteTh}
          </p>
        </div>
      </section>

      {/* ==================== 3. TRADER RISK-OF-RUIN & HALF-KELLY WORKBENCH ==================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            คำนวณขนาดไม้ Kelly / Half-Kelly &amp; โอกาสหมดตัว (Risk-of-Ruin Engine)
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          สำหรับฝั่ง Satellite ที่เทรดทำรอบ — เช็กก่อนลงเงินว่าสัดส่วนเสี่ยงต่อไม้ของคุณมีโอกาสทำให้พอร์ตหดครึ่งหนึ่งกี่เปอร์เซ็นต์
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="grid grid-cols-3 gap-3 text-xs lg:col-span-5">
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">Win Rate (%)</span>
              <input
                type="number"
                min={5}
                max={95}
                value={winRate}
                onChange={(e) => setWinRate(Math.max(5, Math.min(95, Number(e.target.value) || 40)))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">Avg Win/Loss (R)</span>
              <input
                type="number"
                step={0.1}
                min={0.2}
                max={10}
                value={payoffRatio}
                onChange={(e) => setPayoffRatio(Math.max(0.2, Number(e.target.value) || 1))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">เสี่ยง/ไม้ (%)</span>
              <input
                type="number"
                step={0.25}
                min={0.25}
                max={15}
                value={riskPerTrade}
                onChange={(e) => setRiskPerTrade(Math.max(0.25, Number(e.target.value) || 1))}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4 lg:col-span-7">
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">ค่าคาดหวัง (Expectancy)</div>
              <div
                className={`mt-0.5 text-sm font-bold ${
                  rorReport.expectancyR > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {rorReport.expectancyR >= 0 ? '+' : ''}
                {rorReport.expectancyR.toFixed(2)}R
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Half / Quarter Kelly</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                {rorReport.halfKellyPct}% / {rorReport.quarterKellyPct}%
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">โอกาสพอร์ตหด 50%</div>
              <div
                className={`mt-0.5 text-sm font-bold ${
                  rorReport.riskOfRuin50Pct <= 2
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {rorReport.riskOfRuin50Pct.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">แพ้ติดกัน (P95/100 ไม้)</div>
              <div className="mt-0.5 text-sm font-bold text-amber-600 dark:text-amber-400">
                {rorReport.maxConsecLoss95} ไม้ติด
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
          {rorReport.expectancyR > 0 ? (
            <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          )}
          <span>{rorReport.verdictTh}</span>
        </div>
      </section>
    </div>
  );
};
