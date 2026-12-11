import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Brain,
  FlaskConical,
  Send,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { ExperimentMemoryState, HonestStrategyRow } from '../lib/experimentEngine';
import { sortStrategiesHonest } from '../lib/experimentEngine';
import { computeGold965ThbPerBaht } from '../lib/quantCore';
import type { HomeBootstrapData, PaperStatusResponse } from '../lib/apiClient';
import { askQuantAssistant, formatThaiDateTime } from '../lib/apiClient';

interface TodayViewProps {
  bootstrap: HomeBootstrapData | null;
  botRows: HonestStrategyRow[];
  memory: ExperimentMemoryState | null;
  paper: PaperStatusResponse | null;
  onNavigate: (tab: 'today' | 'lab' | 'invest' | 'chart') => void;
  onRunExperiment: () => void;
  runningExperiment: boolean;
}

function fmtPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function fmtUsd(v?: number | null, digits = 2): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  return `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export const TodayView: React.FC<TodayViewProps> = ({
  bootstrap,
  botRows,
  memory,
  paper,
  onNavigate,
  onRunExperiment,
  runningExperiment,
}) => {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const quotes = bootstrap?.quotes || {};
  const btc = quotes.BTC;
  const eth = quotes.ETH;
  const gold = quotes.GOLD;
  const spy = quotes.SPY;
  const usdThb = quotes.USDTHB?.price || 34.0;
  const gold965Thb = useMemo(
    () => (gold?.price ? computeGold965ThbPerBaht(gold.price, usdThb) : 0),
    [gold?.price, usdThb]
  );

  const top3Winners = useMemo(
    () => sortStrategiesHonest(botRows, 'honest_win').slice(0, 3),
    [botRows]
  );
  const worst3Losers = useMemo(
    () => sortStrategiesHonest(botRows, 'worst_loss').slice(0, 3),
    [botRows]
  );

  const regimeLabel = bootstrap?.regime?.label_th || 'กำลังประเมินสภาวะตลาด';
  const fng = bootstrap?.fear_greed;
  const vix = bootstrap?.macro_state?.vix;
  const pboPct = bootstrap?.cpcv_pbo?.pbo_pct;
  const latestCycle = memory?.cycles?.[0] || null;

  // Plain-Thai 10-second market story
  const marketStoryTh = useMemo(() => {
    const parts: string[] = [];
    if (bootstrap?.regime?.code === 'TREND_BEAR') {
      parts.push('ภาพรวมตลาดยังอยู่ฝั่งขาลงและมีความผันผวนสูง ไม่เหมาะกับการไล่ซื้อเต็มพอร์ต');
    } else if (bootstrap?.regime?.code === 'TREND_BULL') {
      parts.push('ภาพรวมตลาดมีแรงซื้อนำเป็นขาขึ้น แต่ควรแบ่งไม้และตั้งจุดตัดขาดทุนเสมอ');
    } else if (bootstrap?.regime?.code === 'VOLATILE_SHOCK') {
      parts.push('ตลาดเหวี่ยงแรงผิดปกติ ระบบแนะนำลดขนาดไม้ลงครึ่งหนึ่งเพื่อป้องกันโดนกวาด');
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
      parts.push(`คำเตือนความจริง: สูตรย้อนหลังมีโอกาสฟิตอดีตหลอก ${pboPct.toFixed(1)}% ระบบจึงบังคับเช็กด่านข้อมูลจริงก่อนปรับสูตรเสมอ`);
    }
    return parts.join(' ');
  }, [bootstrap?.regime?.code, fng, pboPct]);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    setAsking(true);
    const ctx = [
      `Regime: ${regimeLabel}`,
      `BTC: ${fmtUsd(btc?.price)} (${fmtPct(btc?.chg_pct)})`,
      `ETH: ${fmtUsd(eth?.price)} (${fmtPct(eth?.chg_pct)})`,
      `GOLD: ${fmtUsd(gold?.price)} / ทองไทย 96.5% ~ ${gold965Thb.toLocaleString('th-TH')} บาท`,
      `SPY: ${fmtUsd(spy?.price)} (${fmtPct(spy?.chg_pct)})`,
      `Fear & Greed: ${fng?.value ?? '—'} (${fng?.classification ?? '—'})`,
      `VIX: ${vix ?? '—'}`,
      `CPCV PBO Overfit Risk: ${pboPct ?? '—'}%`,
      latestCycle ? `Latest Walk-Forward Lesson: ${latestCycle.lessonTh}` : '',
      paper ? `Paper Equity: $${paper.equityUsd.toFixed(2)} (Open positions: ${paper.positions.length})` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const res = await askQuantAssistant(q, ctx);
    setAnswer(res?.text || 'ไม่สามารถดึงคำตอบได้ชั่วคราว กรุณาลองใหม่อีกครั้ง');
    setAsking(false);
  }

  return (
    <div className="space-y-6">
      {/* 1. Plain-Thai 10-Second Market Story Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
              สรุปภาพรวมตลาดวันนี้ · อ่านจบใน 10 วินาที
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
              {regimeLabel}
            </h1>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            อัปเดต {formatThaiDateTime(bootstrap?.generated_utc)}
            {typeof vix === 'number' ? ` · ดัชนีความกลัว VIX ${vix.toFixed(1)}` : ''}
            {typeof fng?.value === 'number' ? ` · Fear & Greed ${fng.value}/100` : ''}
          </div>
        </div>
        <p className="mt-3 max-w-4xl text-sm leading-relaxed text-slate-700 dark:text-slate-300 sm:text-[15px]">
          {marketStoryTh}
        </p>

        {/* 4-Column Key Prices Strip inside same clean surface via subtle divider */}
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 dark:border-slate-800 lg:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Bitcoin (BTC)</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {fmtUsd(btc?.price, 0)}
            </div>
            <div
              className={`mt-0.5 font-mono text-xs tabular-nums ${
                (btc?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(btc?.chg_pct)} (24 ชม.)
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Ethereum (ETH)</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {fmtUsd(eth?.price, 0)}
            </div>
            <div
              className={`mt-0.5 font-mono text-xs tabular-nums ${
                (eth?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(eth?.chg_pct)} (24 ชม.)
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              ทองคำโลก · ทองไทย 96.5%
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {gold965Thb > 0 ? `฿${gold965Thb.toLocaleString('th-TH')}` : fmtUsd(gold?.price, 0)}
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Spot {fmtUsd(gold?.price, 0)} · {usdThb.toFixed(2)} บ./$
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">ตลาดหุ้นสหรัฐฯ (SPY)</div>
            <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {fmtUsd(spy?.price, 2)}
            </div>
            <div
              className={`mt-0.5 font-mono text-xs tabular-nums ${
                (spy?.chg_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtPct(spy?.chg_pct)} · พอร์ตจำลอง {paper ? fmtUsd(paper.equityUsd, 0) : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Honest Side-by-Side Reality Check: Top 3 Winners vs Worst 3 Losers */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Top 3 Honest Winners */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ดีสุด 3 อันดับ (หลังหักค่าธรรมเนียมจริง)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              ดูทั้ง {botRows.length} สูตร
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            เรียงจากกำไรสุทธิจริง พร้อมโชว์จุดย่อลึกสุด (Max Drawdown) ไม่ปิดบังความเสี่ยง
          </p>

          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {top3Winners.map((row, idx) => (
              <div key={row.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {idx + 1}. {row.name}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {row.category} · ออก {row.trades} ไม้ · ย่อลึกสุด -{row.maxDrawdownPct.toFixed(1)}%
                    {row.lowSample ? ' · ข้อมูลน้อย เสี่ยงฟลุ๊ค' : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div
                    className={`text-sm font-semibold ${
                      row.netReturnPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtPct(row.netReturnPct)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {row.stress2xPass ? 'ผ่านด่านค่าฟี 2×' : 'แพ้ค่าฟี 2×'}
                  </div>
                </div>
              </div>
            ))}
            {top3Winners.length === 0 && (
              <div className="py-4 text-xs text-slate-500 dark:text-slate-400">กำลังโหลดข้อมูลบอท...</div>
            )}
          </div>
        </div>

        {/* Worst 3 Losers — NEVER HIDE FAILURES */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                แย่สุด 3 อันดับ (ขาดทุนหนักสุด · ห้ามหลงใช้)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
            >
              ดูตารางขาดทุนทั้งหมด
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            โชว์ด้านที่พังจริงควบคู่กันเสมอ เพื่อให้เห็นว่าสูตรไหนโดนค่าฟีกินหรือย่อหนักจนพอร์ตพัง
          </p>

          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {worst3Losers.map((row, idx) => (
              <div key={row.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {idx + 1}. {row.name}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {row.category} · ออก {row.trades} ไม้ · ย่อลึกสุด -{row.maxDrawdownPct.toFixed(1)}%
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                    {fmtPct(row.netReturnPct)}
                  </div>
                  <div className="text-[11px] text-rose-500 dark:text-rose-400">
                    {row.stress2xPass ? 'ยังพอทนค่าฟี' : 'พังเมื่อค่าฟี 2×'}
                  </div>
                </div>
              </div>
            ))}
            {worst3Losers.length === 0 && (
              <div className="py-4 text-xs text-slate-500 dark:text-slate-400">กำลังโหลดข้อมูลความเสี่ยง...</div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Latest Self-Learning Experiment Summary + Quick Zero-Key AI Question */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Closed-Loop Learning Summary */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สมุดเรียนรู้ทดลองอัตโนมัติ (Closed-Loop Walk-Forward)
              </h2>
            </div>
            <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
              ทดลองแล้ว {memory?.totalCycles ?? 0} รอบ · อัปเกรดสำเร็จ {memory?.promotedCount ?? 0} · ปรับพังที่จดจำไว้กันซ้ำ{' '}
              {memory?.failedTweaksCount ?? 0}
            </div>
          </div>

          <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            สูตรควบคุมหลักปัจจุบัน:{' '}
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {memory?.champion?.labelTh || 'กำลังโหลด...'}
            </span>
          </div>

          {latestCycle ? (
            <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {latestCycle.lessonTh}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                ก้าวต่อไปของระบบ: {latestCycle.nextActionTh}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                <span>สินทรัพย์ล่าสุด: {latestCycle.symbol}</span>
                <span>
                  ผลทดสอบจริง OOS:{' '}
                  <strong
                    className={
                      latestCycle.championOos.netReturnPct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {fmtPct(latestCycle.championOos.netReturnPct)}
                  </strong>
                </span>
                <span>ย่อลึกสุด: -{latestCycle.championOos.maxDrawdownPct.toFixed(1)}%</span>
                <span>อัปเดต: {formatThaiDateTime(latestCycle.ts)}</span>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              ระบบพร้อมรันการทดลองอัตโนมัติบนแท่งเทียนจริงโดยไม่ต้องใส่ API Key
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onRunExperiment}
              disabled={runningExperiment}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              {runningExperiment ? 'กำลังรัน Walk-Forward...' : 'รันทดลองรอบใหม่ทันที'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('lab')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              เปิดสมุดทดลอง & สุสานสูตรพัง
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('invest')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              อ่านเหตุผลหุ้นรายตัว (Bull/Bear)
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Zero-Key Plain-Thai Q&A */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ถาม-ตอบสรุปข้อมูล (ทำงานทันที ไม่ต้องใส่คีย์)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ถามเรื่องความเสี่ยง ทองคำ คริปโต หรือสถานะพอร์ตจำลอง ระบบดึงตัวเลขจริงมาตอบเป็นภาษาคน
          </p>

          <form onSubmit={handleAsk} className="mt-3 flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="เช่น วันนี้ตลาดเสี่ยงแค่ไหน หรือ ทองคำตอนนี้เป็นไง?"
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Send className="h-3.5 w-3.5" />
              {asking ? 'รอ...' : 'ถาม'}
            </button>
          </form>

          {answer ? (
            <div className="mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              {answer}
            </div>
          ) : (
            <div className="mt-3 flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                ข้อมูลทั้งหมดในแอปนี้เป็นการวิเคราะห์และจำลองเชิงสถิติเพื่อช่วยลดอคติในการตัดสินใจ ไม่ใช่คำแนะนำการลงทุนและไม่การันตีผลกำไร
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
