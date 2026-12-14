import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Cpu,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  CommanderDirective,
  CommanderFocus,
  CommanderRiskMode,
  OmegaMlState,
} from '../lib/omegaEngine';
import {
  fetchGeminiStatus,
  formatThaiDateTime,
  setGeminiModel,
  triggerOmegaCycle,
  updateCommanderDirective,
  type GeminiStatusResponse,
} from '../lib/apiClient';

interface OmegaCommanderPanelProps {
  omega: OmegaMlState | null;
  mode: 'today' | 'daemon';
  onOmegaChange: (next: OmegaMlState) => void;
  onNotify?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const RISK_MODES: Array<{ id: CommanderRiskMode; labelTh: string }> = [
  { id: 'DEFENSIVE', labelTh: 'ตั้งรับ' },
  { id: 'BALANCED', labelTh: 'สมดุล' },
  { id: 'GROWTH', labelTh: 'เติบโต' },
];

const FOCUS_OPTIONS: Array<{ id: CommanderFocus; labelTh: string }> = [
  { id: 'ALL', labelTh: 'ทุกตลาด (All)' },
  { id: 'CRYPTO', labelTh: 'คริปโต (Crypto)' },
  { id: 'US_EQUITY', labelTh: 'หุ้นสหรัฐฯ (US)' },
  { id: 'GOLD_MACRO', labelTh: 'ทอง & มหภาค' },
  { id: 'THAILAND', labelTh: 'ตลาดไทย & ภาษี' },
];

export const OmegaCommanderPanel: React.FC<OmegaCommanderPanelProps> = ({
  omega,
  mode,
  onOmegaChange,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false);
  const [killConfirmStep, setKillConfirmStep] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatusResponse | null>(null);
  const [switchingModel, setSwitchingModel] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchGeminiStatus().then((st) => {
      if (active && st) setGeminiStatus(st);
    });
    return () => {
      active = false;
    };
  }, [omega?.totalAutonomousCycles]);

  async function handleModelChange(nextModel: string) {
    setSwitchingModel(true);
    try {
      const res = await setGeminiModel(nextModel);
      if (res && res.ok) {
        setGeminiStatus(res);
        onNotify?.(
          nextModel === 'auto'
            ? 'ตั้งค่าสมอง Gemini เป็น Auto-Discover (เลือกโมเดลที่พร้อมใช้งานอัตโนมัติ) แล้ว'
            : `สลับโมเดล Gemini Co-Brain เป็น ${nextModel} แล้ว`,
          'success'
        );
      } else {
        onNotify?.(res?.error || 'สลับโมเดล Gemini ไม่สำเร็จ', 'error');
      }
    } finally {
      setSwitchingModel(false);
    }
  }

  if (!omega || !omega.latestCycle) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        กำลังเชื่อมต่อศูนย์บัญชาการ ML อัตโนมัติ (ALINA OMEGA)...
      </section>
    );
  }

  const { directive, latestCycle } = omega;
  const brain = latestCycle.aiBrain || omega.aiBrain;

  async function applyDirective(patch: Partial<CommanderDirective>, successMsg: string) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await updateCommanderDirective(patch);
      if (res.ok && res.state) {
        onOmegaChange(res.state);
        setKillConfirmStep(false);
        onNotify?.(successMsg, 'success');
      } else {
        onNotify?.(res.error || 'ไม่สามารถอัปเดตคำสั่งผู้บัญชาการได้', 'error');
      }
    } catch {
      onNotify?.('การเชื่อมต่อเซิร์ฟเวอร์ขัดข้องระหว่างอัปเดตคำสั่ง', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunCycleNow() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await triggerOmegaCycle();
      if (res.ok && res.state) {
        onOmegaChange(res.state);
        onNotify?.(
          `ประมวลผลรอบ ML #${res.state.totalAutonomousCycles} พร้อมดึงข่าวสดและอัปเดตสัดส่วนพอร์ตเรียบร้อย`,
          'success'
        );
      } else {
        onNotify?.(res.error || 'รันรอบ ML ไม่สำเร็จ', 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. COMMANDER STEERING BAR + EXECUTIVE ML VERDICT (Single-Elevation Card) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-400">
              <Brain className="h-4 w-4 shrink-0" />
              <span>ศูนย์บัญชาการ ML อัตโนมัติ · กำหนดทิศทางแล้วให้ระบบประมวลผลต่อเนื่อง</span>
            </div>
            <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
              {latestCycle.recommendedStanceTh}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {latestCycle.executiveVerdictTh}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunCycleNow()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'กำลังประมวลผล ML...' : 'สั่ง ML อัปเดต & ดึงข่าวสด'}
            </button>

            {directive.killSwitchActive ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void applyDirective(
                    { killSwitchActive: false },
                    'ปลดล็อก Kill-Switch แล้ว ระบบกลับมาประเมินสัดส่วนตามโหมดผู้บัญชาการ'
                  )
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-medium text-white transition hover:bg-rose-700 disabled:opacity-60"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                ปลดล็อก Kill-Switch
              </button>
            ) : killConfirmStep ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void applyDirective(
                      { killSwitchActive: true },
                      'เปิด Kill-Switch ฉุกเฉิน: ปิดโพซิชัน Paper และล็อกบอท 0% เรียบร้อย'
                    )
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  ยืนยันปิดพอร์ต &amp; ล็อก 0%
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setKillConfirmStep(false)}
                  className="min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  ยกเลิก
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setKillConfirmStep(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-rose-700 transition hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/30 disabled:opacity-60"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Kill-Switch ฉุกเฉิน
              </button>
            )}
          </div>
        </div>

        {/* Gemini Autonomous Primary Co-Brain Synthesis Strip (Background Tinted, Zero Inner Border Sandwich) */}
        {brain?.status === 'ACTIVE' ? (
          <div className="mt-4 rounded-lg bg-sky-50/75 p-3.5 text-xs dark:bg-sky-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-sky-800 dark:text-sky-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Gemini Co-Brain ({brain.model})</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {brain.tacticalBiasTh && (
                  <span className="font-mono text-xs font-medium text-sky-700 dark:text-sky-400">
                    Bias: {brain.tacticalBiasTh}
                  </span>
                )}
                <select
                  aria-label="เลือกโมเดล Gemini Co-Brain"
                  disabled={switchingModel}
                  value={geminiStatus?.preferredUserModel || 'auto'}
                  onChange={(e) => void handleModelChange(e.target.value)}
                  className="min-h-[32px] rounded-md border border-sky-200 bg-white px-2 font-mono text-xs text-slate-800 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="auto">Model: auto</option>
                  {Array.from(
                    new Set([
                      ...(geminiStatus?.discoveredModels || []),
                      ...(geminiStatus?.candidates || []),
                    ])
                  ).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {brain.verdictTh && (
              <p className="mt-1.5 leading-relaxed text-slate-800 dark:text-slate-200">
                {brain.verdictTh}
              </p>
            )}
            {(brain.bullNoteTh || brain.bearNoteTh || brain.riskWarningTh) && (
              <div className="mt-2 grid grid-cols-1 gap-2 border-t border-sky-200/60 pt-2 text-xs dark:border-sky-900/40 md:grid-cols-3">
                {brain.bullNoteTh && (
                  <div className="text-emerald-700 dark:text-emerald-400">
                    <strong>โอกาส:</strong> {brain.bullNoteTh}
                  </div>
                )}
                {brain.bearNoteTh && (
                  <div className="text-rose-700 dark:text-rose-400">
                    <strong>จุดระวัง:</strong> {brain.bearNoteTh}
                  </div>
                )}
                {brain.riskWarningTh && (
                  <div className="text-amber-700 dark:text-amber-400">
                    <strong>กฎกันพัง:</strong> {brain.riskWarningTh}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : brain?.status === 'FALLBACK_ERROR' ? (
          <div className="mt-4 rounded-lg bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Gemini Co-Brain ขัดข้องชั่วคราว — สลับใช้สมอง Quant Officer สำรองอัตโนมัติ</span>
              </div>
              <select
                aria-label="เปลี่ยนโมเดล Gemini สำรอง"
                disabled={switchingModel}
                value={geminiStatus?.preferredUserModel || 'auto'}
                onChange={(e) => void handleModelChange(e.target.value)}
                className="min-h-[32px] rounded-md border border-amber-300 bg-white px-2 font-mono text-xs text-slate-800 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="auto">Model: auto</option>
                {Array.from(
                  new Set([
                    ...(geminiStatus?.discoveredModels || []),
                    ...(geminiStatus?.candidates || []),
                  ])
                ).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            {(geminiStatus?.configWarningTh || brain.lastError) && (
              <div className="mt-1 text-xs">
                รายละเอียด: {geminiStatus?.configWarningTh || brain.lastError}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
            <span className="inline-flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>
                โหมด <strong className="text-slate-800 dark:text-slate-200">Local Quant Officer</strong> พร้อมทำงาน 24/7 — ใส่ <code className="font-mono">GEMINI_API_KEY</code> ใน <strong>Settings &gt; Secrets</strong> เพื่อเปิด Gemini Co-Brain (ไม่ล็อกโมเดล)
              </span>
            </span>
            <select
              aria-label="เลือกโมเดล Gemini ล่วงหน้า"
              disabled={switchingModel}
              value={geminiStatus?.preferredUserModel || 'auto'}
              onChange={(e) => void handleModelChange(e.target.value)}
              className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="auto">Model: auto</option>
              {(geminiStatus?.candidates || []).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Commander Direction Controls */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 text-xs dark:border-slate-800 md:grid-cols-12">
          <div className="md:col-span-4">
            <div className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              1. โหมดความเสี่ยง
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {RISK_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void applyDirective(
                      { riskMode: m.id },
                      `ปรับโหมดผู้บัญชาการเป็น ${m.labelTh} แล้ว`
                    )
                  }
                  className={`min-h-[38px] whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition ${
                    directive.riskMode === m.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.labelTh}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                2. ทิศทางตลาดที่โฟกัส
              </span>
              <select
                aria-label="ทิศทางตลาดที่โฟกัส"
                disabled={busy}
                value={directive.focus}
                onChange={(e) =>
                  void applyDirective(
                    { focus: e.target.value as CommanderFocus },
                    `เปลี่ยนโฟกัสหลักเป็น ${e.target.value} และคำนวณแผน ML ใหม่แล้ว`
                  )
                }
                className="mt-1.5 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {FOCUS_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.labelTh}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-2 md:col-span-4">
            <label className="block min-w-[110px] flex-1">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                3. เพดานย่อสูงสุด (%)
              </span>
              <select
                aria-label="เพดานย่อสูงสุด"
                disabled={busy}
                value={directive.maxDrawdownCapPct}
                onChange={(e) =>
                  void applyDirective(
                    { maxDrawdownCapPct: Number(e.target.value) },
                    `ตั้งเพดานย่อสูงสุดไว้ที่ -${e.target.value}% เรียบร้อย`
                  )
                }
                className="mt-1.5 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {[6, 8, 10, 12, 15, 20, 25].map((cap) => (
                  <option key={cap} value={cap}>
                    -{cap}% Max DD
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyDirective(
                  { autoMlEnabled: !directive.autoMlEnabled },
                  !directive.autoMlEnabled
                    ? 'เปิด Auto-ML 24/7 แล้ว ระบบจะรันวิเคราะห์อัตโนมัติต่อเนื่อง'
                    : 'พักรอบ Auto-ML 24/7 ชั่วคราว (กดรันเองได้ทุกเมื่อ)'
                )
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {directive.autoMlEnabled ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Auto-ML: เปิด
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-slate-500" />
                  Auto-ML: พัก
                </>
              )}
            </button>
          </div>
        </div>

        {/* Dynamic 4-Bucket Auto Allocation (Hairline Strip, Zero Inner Border Boxes) */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-2 lg:grid-cols-4">
          {latestCycle.allocations.map((al) => (
            <div key={al.bucketTh} className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/60">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {al.bucketTh}
                </span>
                <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {al.targetPct}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-sky-600 dark:bg-sky-400"
                  style={{ width: `${Math.max(2, al.targetPct)}%` }}
                />
              </div>
              <div className="mt-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                {al.instruments}
              </div>
              <p className="mt-0.5 text-xs leading-snug text-slate-500 dark:text-slate-400">
                {al.roleTh}
              </p>
            </div>
          ))}
        </div>

        {/* 3-Agent Adversarial Debate (Hairline-Divided 3 Columns instead of Nested Card Sandwich) */}
        <div className="mt-4 grid grid-cols-1 divide-y divide-slate-200 border-t border-slate-200 pt-4 dark:divide-slate-800 dark:border-slate-800 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {latestCycle.agents.map((ag) => (
            <div
              key={ag.agent}
              className="py-3 text-xs first:pt-0 last:pb-0 lg:px-4 lg:py-0 lg:first:pl-0 lg:last:pr-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-semibold ${
                    ag.agent === 'BULL_AGENT'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : ag.agent === 'BEAR_AGENT'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-sky-700 dark:text-sky-400'
                  }`}
                >
                  {ag.nameTh}
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                  {ag.stance} · {ag.confidencePct}%
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{ag.rationaleTh}</p>
              <ul className="mt-2 space-y-1 text-xs leading-snug text-slate-700 dark:text-slate-300">
                {ag.keySignals.slice(0, 3).map((sig, i) => (
                  <li key={i}>• {sig}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-400">
          <span>
            <strong className="text-slate-900 dark:text-slate-200">เงื่อนไขกลับแผนอัตโนมัติ:</strong>{' '}
            {latestCycle.invalidationRuleTh}
          </span>
          <span className="font-mono tabular-nums text-slate-500">
            รอบ ML #{omega.totalAutonomousCycles} · Hash {latestCycle.auditHash}
          </span>
        </div>
      </section>

      {/* DAEMON MODE (TAB 2): AUTONOMOUS ML AUDIT LEDGER + DATA FRESHNESS SLA */}
      {mode === 'daemon' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สุขภาพและอายุข้อมูลจริงของทุกแหล่ง (Data Freshness SLA Monitor)
              </h3>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {omega.freshness.map((f) => (
                <div
                  key={f.source}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950/60"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                      {f.labelTh}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      อัปเดต {formatThaiDateTime(f.updatedUtc)}
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 font-mono text-xs font-semibold ${
                      f.slaStatus === 'FRESH'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : f.slaStatus === 'AGING'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {f.slaStatus === 'FRESH' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    {f.ageHours}h
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สมุดบันทึกการทำงานอัตโนมัติของศูนย์ ML (Autonomous Audit Hash Chain · {omega.cycleHistory.length} รอบล่าสุด)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ทุกรอบประมวลผลถูกบันทึกลงดิสก์ถาวรพร้อมลายเซ็นแฮชต่อเนื่อง เพื่อตรวจสอบย้อนหลังได้โดยไม่แต่งผล
            </p>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">รอบ / เวลา</th>
                    <th className="px-2 py-2 font-medium">คำสั่งผู้บัญชาการ</th>
                    <th className="px-2 py-2 text-right font-medium">Meta-Label</th>
                    <th className="px-2 py-2 text-right font-medium">Smart Money</th>
                    <th className="px-2 py-2 text-right font-medium">Overhang</th>
                    <th className="px-2 py-2 font-medium">การตัดสินใจอัตโนมัติ</th>
                    <th className="pl-2 py-2 text-right font-medium">Audit Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {omega.cycleHistory.slice(0, 12).map((c) => (
                    <tr key={`${c.cycleId}_${c.auditHash}`}>
                      <td className="py-2.5 pr-3 font-mono whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">
                        #{c.cycleId} · {formatThaiDateTime(c.ts)}
                      </td>
                      <td className="px-2 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                        {c.directiveSnapshot.riskMode} / {c.directiveSnapshot.focus} (-{c.directiveSnapshot.maxDrawdownCapPct}%)
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-sky-700 dark:text-sky-400">
                        {c.metaLabelConfidencePct}%
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {c.smartMoneyScore}/100
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {c.overhangPressureScore}/100
                      </td>
                      <td className="px-2 py-2.5 text-slate-800 dark:text-slate-200">
                        <div>{c.recommendedStanceTh}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {c.autoActionsTakenTh[0]}
                        </div>
                      </td>
                      <td className="pl-2 py-2.5 text-right font-mono text-xs text-slate-500">
                        {c.auditHash}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
