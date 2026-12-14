import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  BrainCircuit,
  CheckCircle2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  analyzePersonalTradingBiases,
  type DecisionJournalEntry,
} from '../lib/proLabEngine';
import {
  createDecisionEntry,
  fetchDecisionJournal,
  formatThaiDateTime,
  updateDecisionEntry,
  type PaperAuditEntry,
} from '../lib/apiClient';

interface DecisionBiasJournalPanelProps {
  paperAuditTrail: PaperAuditEntry[];
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const EMOTION_LABELS: Record<DecisionJournalEntry['emotionalState'], string> = {
  CALM: 'สงบ มีแผนชัด',
  FOMO: 'กลัวตกรถ (FOMO)',
  FEAR: 'ตื่นกลัว (FEAR)',
  REVENGE: 'อยากเอาคืน (REVENGE)',
};

const STATUS_LABELS: Record<DecisionJournalEntry['status'], { text: string; tone: string }> = {
  OPEN: { text: 'กำลังถือ/รอดูผล', tone: 'text-sky-600 dark:text-sky-400' },
  FOLLOWED_PLAN: { text: 'ทำตามแผน (วินัยดี)', tone: 'text-emerald-600 dark:text-emerald-400' },
  BROKE_PLAN: { text: 'ผิดแผน/เลื่อนคัต', tone: 'text-rose-600 dark:text-rose-400' },
  LUCKY_WIN: { text: 'กำไรเพราะฟลุ๊ค', tone: 'text-amber-600 dark:text-amber-400' },
};

export const DecisionBiasJournalPanel: React.FC<DecisionBiasJournalPanelProps> = ({
  paperAuditTrail,
  onNotify,
}) => {
  const [decisions, setDecisions] = useState<DecisionJournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Pre-Mortem Form State
  const [symbol, setSymbol] = useState('BTC');
  const [action, setAction] = useState<'BUY' | 'SELL' | 'WATCH'>('BUY');
  const [thesisTh, setThesisTh] = useState('');
  const [preMortemTh, setPreMortemTh] = useState('');
  const [killCriteriaTh, setKillCriteriaTh] = useState('');
  const [confidence, setConfidence] = useState(6);
  const [emotionalState, setEmotionalState] =
    useState<DecisionJournalEntry['emotionalState']>('CALM');

  useEffect(() => {
    let active = true;
    fetchDecisionJournal().then((list) => {
      if (!active) return;
      setDecisions(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const biasReport = useMemo(
    () =>
      analyzePersonalTradingBiases({
        decisions,
        paperAuditTrail,
      }),
    [decisions, paperAuditTrail]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!symbol.trim() || !thesisTh.trim() || !preMortemTh.trim() || !killCriteriaTh.trim()) {
      onNotify('กรุณากรอกให้ครบทั้ง 3 ช่อง (เหตุผล · Pre-Mortem · จุดยอมแพ้) ก่อนบันทึก', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await createDecisionEntry({
        symbol: symbol.trim().toUpperCase(),
        action,
        thesisTh: thesisTh.trim(),
        preMortemTh: preMortemTh.trim(),
        killCriteriaTh: killCriteriaTh.trim(),
        confidence,
        emotionalState,
      });
      if (res.ok && res.decisions) {
        setDecisions(res.decisions);
        setThesisTh('');
        setPreMortemTh('');
        setKillCriteriaTh('');
        onNotify(`บันทึกแผน Pre-Mortem สำหรับ ${symbol.toUpperCase()} ลงดิสก์เรียบร้อย`, 'success');
      } else {
        onNotify(res.error || 'บันทึกไม่สำเร็จ', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGrade(
    id: string,
    status: 'FOLLOWED_PLAN' | 'BROKE_PLAN' | 'LUCKY_WIN'
  ) {
    const res = await updateDecisionEntry(id, { status });
    if (res.ok && res.decisions) {
      setDecisions(res.decisions);
      onNotify(`อัปเดตผลทบทวนแผนเป็น "${STATUS_LABELS[status].text}" แล้ว`, 'info');
    }
  }

  return (
    <div className="space-y-5">
      {/* #12 Personal Trading Bias Report (Auto-diagnosed from Journal + Paper Audit Trail) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <BrainCircuit className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                รายงานจับอคติการเทรดส่วนตัว (Personal Trading Bias Report)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              วิเคราะห์อัตโนมัติจากสมุด Pre-Mortem และประวัติพอร์ตจำลอง เพื่อเตือน FOMO, การผิดแผน และกับดัก "กำไรเพราะฟลุ๊ค (Resulting)"
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 font-mono tabular-nums">
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                คะแนนวินัย
              </div>
              <div
                className={`text-lg font-bold ${
                  biasReport.disciplineScorePct >= 75
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : biasReport.disciplineScorePct >= 50
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {biasReport.disciplineScorePct}/100
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                สัดส่วน FOMO/เอาคืน
              </div>
              <div
                className={`text-lg font-bold ${
                  biasReport.fomoRatePct >= 30
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {biasReport.fomoRatePct}%
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                แผนที่จดไว้
              </div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {biasReport.totalDecisions}
              </div>
            </div>
          </div>
        </div>

        <ul className="mt-3 space-y-1.5 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:text-slate-300">
          {biasReport.findingsTh.map((f, i) => (
            <li key={i}>• {f}</li>
          ))}
        </ul>
        <p className="mt-2.5 text-xs font-medium text-sky-700 dark:text-sky-400">
          {biasReport.actionableRuleTh}
        </p>
      </section>

      {/* #5 Kahneman Pre-Mortem & Annie Duke Decision Journal */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
        >
          <div className="flex items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              สมุดจด Pre-Mortem ก่อนกดซื้อ (สูตร Daniel Kahneman)
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            บังคับเขียน "เหตุที่อาจทำให้ขาดทุน" และ "จุดยอมแพ้" ก่อนตัดสินใจจริง เพื่อหยุดอคติเข้าข้างตัวเอง
          </p>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">สินทรัพย์</span>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="BTC, NVDA, GOLD"
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono uppercase dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">ฝั่งแผน</span>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as 'BUY' | 'SELL' | 'WATCH')}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="BUY">BUY (แผนเข้าซื้อ)</option>
                <option value="SELL">SELL (แผนขาย/ลดพอร์ต)</option>
                <option value="WATCH">WATCH (เฝ้ารอจังหวะ)</option>
              </select>
            </label>
          </div>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              1. เหตุผลที่อยากทำรายการนี้ (Thesis)
            </span>
            <textarea
              rows={2}
              value={thesisTh}
              onChange={(e) => setThesisTh(e.target.value)}
              placeholder="เช่น ราคาย่อใกล้แนวรับ 200 วัน และงบไตรมาสล่าสุดกำไรโตจริง"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-rose-700 dark:text-rose-400">
              2. Pre-Mortem: สมมติผ่านไป 3 เดือนแล้วขาดทุนหนัก จะพังเพราะอะไร?
            </span>
            <textarea
              rows={2}
              value={preMortemTh}
              onChange={(e) => setPreMortemTh(e.target.value)}
              placeholder="เช่น เงินเฟ้อดีดกลับ เฟดไม่ลดดอกเบี้ย หรือไล่ซื้อช่วง VIX พุ่ง"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <label className="block text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              3. จุดยอมแพ้ห้ามต่อรอง (Kill Criteria)
            </span>
            <input
              type="text"
              value={killCriteriaTh}
              onChange={(e) => setKillCriteriaTh(e.target.value)}
              placeholder="เช่น หลุด $60,000 หรือขาดทุนเกิน -5% คัตทันที"
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">อารมณ์ตอนจดแผน</span>
              <select
                value={emotionalState}
                onChange={(e) =>
                  setEmotionalState(e.target.value as DecisionJournalEntry['emotionalState'])
                }
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="CALM">สงบ มีแผนชัด (CALM)</option>
                <option value="FOMO">กลัวตกรถ (FOMO)</option>
                <option value="FEAR">ตื่นกลัว (FEAR)</option>
                <option value="REVENGE">อยากเอาคืน (REVENGE)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400">
                ความมั่นใจ ({confidence}/10)
              </span>
              <input
                type="range"
                min={1}
                max={10}
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value))}
                className="mt-3 w-full accent-sky-600"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[38px] w-full rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-50"
          >
            {submitting ? 'กำลังบันทึก...' : 'บันทึกแผน Pre-Mortem ลงดิสก์'}
          </button>
        </form>

        {/* Recorded Decisions List + Annie Duke Quality Grading */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              บันทึกการตัดสินใจ & ตรวจเกรดคุณภาพ (Annie Duke Framework · {decisions.length})
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              แยก "ทำตามแผน" ออกจาก "กำไรเพราะฟลุ๊ค"
            </span>
          </div>

          <div className="mt-4 max-h-[430px] divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                กำลังโหลดสมุดตัดสินใจ...
              </div>
            ) : decisions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                ยังไม่มีบันทึกแผน Pre-Mortem — ลองจดแผนด้านซ้ายก่อนเปิดไม้ถัดไป ข้อมูลจะเก็บลงดิสก์ถาวรและใช้วิเคราะห์อคติให้ทันที
              </div>
            ) : (
              decisions.map((d) => {
                const st = STATUS_LABELS[d.status];
                return (
                  <article key={d.id} className="py-3.5 first:pt-0 last:pb-0 text-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {d.action} {d.symbol}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={
                            d.emotionalState === 'FOMO' || d.emotionalState === 'REVENGE'
                              ? 'font-medium text-rose-600 dark:text-rose-400'
                              : 'text-slate-600 dark:text-slate-400'
                          }
                        >
                          {EMOTION_LABELS[d.emotionalState]}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                          มั่นใจ {d.confidence}/10
                        </span>
                      </div>
                      <span className={`font-semibold ${st.tone}`}>
                        {st.text} · {formatThaiDateTime(d.ts)}
                      </span>
                    </div>

                    <div className="mt-2 space-y-1 text-slate-700 dark:text-slate-300">
                      <p>
                        <strong className="text-slate-900 dark:text-slate-100">เหตุผล:</strong>{' '}
                        {d.thesisTh}
                      </p>
                      <p>
                        <strong className="text-rose-700 dark:text-rose-400">Pre-Mortem:</strong>{' '}
                        {d.preMortemTh}
                      </p>
                      <p>
                        <strong className="text-slate-900 dark:text-slate-100">จุดยอมแพ้:</strong>{' '}
                        {d.killCriteriaTh}
                      </p>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        ให้เกรดการตัดสินใจ:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleGrade(d.id, 'FOLLOWED_PLAN')}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-300 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        ทำตามแผน
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGrade(d.id, 'BROKE_PLAN')}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        ผิดแผน
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGrade(d.id, 'LUCKY_WIN')}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-950/40"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        กำไรเพราะฟลุ๊ค
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
