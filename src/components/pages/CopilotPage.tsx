import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Send,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  askQuantAssistant,
  fetchGeminiStatus,
  formatCurrencyFromUsd,
  submitPaperOrder,
  type CopilotTradePlanDto,
  type GeminiStatusResponse,
} from '../../lib/apiClient';
import { GeminiDriveBridgePanel } from './GeminiDriveBridgePanel';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
  mode?: string;
  toolsUsed?: string[];
  tradePlans?: CopilotTradePlanDto[];
  citations?: Array<{ title: string; source: string; url: string }>;
  ts: string;
}

const TOOL_LABELS_TH: Record<string, string> = {
  get_live_quotes: 'ราคาสด 31 สินทรัพย์',
  get_news_and_rumors: 'ข่าวสด & บัญชีข่าวลือ',
  get_adaptive_vs_non_adaptive: 'เทียบ 80 อินดิเคเตอร์',
  get_bot_squads: 'อันดับทีมบอท',
  get_alpha_vault: 'Alpha Vault (DIX/GEX)',
  get_paper_portfolio: 'พอร์ตจำลอง & Risk Gate',
  propose_paper_trade_plan: 'คำนวณใบแผนเทรด Half-Kelly',
};

const QUICK_PROMPTS = [
  {
    label: 'สรุปตลาดวันนี้ 3 ข้อ',
    prompt: 'ช่วยสรุปสภาวะตลาดวันนี้ 3 จุดสำคัญที่สุด (BTC, GOLD, SPY, VIX) พร้อมจุดที่ควรระวัง',
  },
  {
    label: 'เช็กข่าวลือ & ปฏิทิน 48 ชม.',
    prompt: 'ตอนนี้มีข่าวลือหรือปฏิทินเศรษฐกิจสำคัญอะไรใน 48 ชม. ที่อาจทำให้ราคาเหวี่ยงแรงบ้าง',
  },
  {
    label: 'ร่างแผนเทรด BTC (SL/TP)',
    prompt: 'ช่วยร่างแผนเทรดจำลอง BTC อ้างอิงราคาสดตอนนี้ พร้อมจุดเข้า Stop-Loss Take-Profit และขนาดไม้ตามเกณฑ์เสี่ยงไม่เกิน 1%',
  },
  {
    label: 'เช็กพอร์ต Paper & บอทเด่น',
    prompt: 'ช่วยตรวจสถานะพอร์ตจำลอง Paper ตอนนี้ และเทียบว่าบอทหรืออินดิเคเตอร์กลุ่มไหนเด่นสุด',
  },
];

export const CopilotPage: React.FC = () => {
  const ws = useWorkspace();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatusResponse | null>(null);
  const [submittingPlanKey, setSubmittingPlanKey] = useState<string | null>(null);
  const [executedPlanKeys, setExecutedPlanKeys] = useState<Record<string, string>>({});
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastPrefillIdRef = useRef<number>(0);

  useEffect(() => {
    void fetchGeminiStatus()
      .then((st) => {
        if (st && st.ok) setGeminiStatus(st);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const buildPageContextString = (extra?: string) => {
    const btc = ws.effectiveBootstrap?.quotes?.BTC?.price;
    const gold = ws.effectiveBootstrap?.quotes?.GOLD?.price;
    const spy = ws.effectiveBootstrap?.quotes?.SPY?.price;
    const vix =
      ws.effectiveBootstrap?.macro_state?.vix ?? ws.effectiveBootstrap?.quotes?.VIX?.price;
    const eq = ws.paper?.equityUsd;
    const unread = ws.unreadAlertsCount;
    const parts = [
      `DisplayCurrency=${ws.currency} (1 USD = ${ws.usdThb.toFixed(2)} THB)`,
      `LivePrices: BTC=$${btc ?? 'N/A'}, GOLD=$${gold ?? 'N/A'}, SPY=$${spy ?? 'N/A'}, VIX=${vix ?? 'N/A'}`,
      `Regime=${ws.effectiveBootstrap?.regime?.label_th || 'N/A'}`,
      `UnreadAutoAlerts=${unread}`,
      `PaperEquity=$${eq ?? 100000}, KillSwitch=${Boolean(ws.paper?.limits?.killSwitchActive)}`,
    ];
    if (extra) parts.push(`UserFocusedContext: ${extra}`);
    return parts.join('\n');
  };

  const handleSend = async (overridePrompt?: string, extraContext?: string) => {
    const text = (overridePrompt ?? input).trim();
    if (!text || sending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      ts: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg].slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!overridePrompt) setInput('');
    setSending(true);

    try {
      const res = await askQuantAssistant(
        text,
        buildPageContextString(extraContext),
        undefined,
        nextHistory.slice(0, -1)
      );
      if (!res) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ AI ได้ชั่วคราว กรุณาลองส่งใหม่อีกครั้ง',
            mode: 'error',
            ts: new Date().toISOString(),
          },
        ]);
        return;
      }
      if (res.configWarningTh) {
        setGeminiStatus((prev) => (prev ? { ...prev, configWarningTh: res.configWarningTh } : prev));
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.text,
          model: res.model,
          mode: res.mode,
          toolsUsed: res.toolsUsed,
          tradePlans: res.tradePlans,
          citations: res.citations,
          ts: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  // Auto-run prefilled context question when user clicks "ถาม AI หน้านี้" from another page
  useEffect(() => {
    if (!ws.copilotPrefill || ws.copilotPrefill.id === lastPrefillIdRef.current) return;
    lastPrefillIdRef.current = ws.copilotPrefill.id;
    const req = ws.copilotPrefill;
    ws.setCopilotPrefill(null);
    void handleSend(req.prompt, `มาจากหน้า: ${req.pageLabel}${req.extraContext ? ` · ${req.extraContext}` : ''}`);
  }, [ws.copilotPrefill]);

  const handleConfirmTradePlan = async (planKey: string, plan: CopilotTradePlanDto) => {
    if (!plan.riskGatePassed || submittingPlanKey) return;
    setSubmittingPlanKey(planKey);
    try {
      const slPct = Number(
        Math.abs(((plan.entryPriceUsd - plan.stopLossUsd) / Math.max(1e-6, plan.entryPriceUsd)) * 100).toFixed(2)
      );
      const res = await submitPaperOrder({
        symbol: plan.symbol,
        side: plan.side,
        qty: plan.suggestedQty,
        price: plan.entryPriceUsd,
        venue: 'local_paper',
        stopLossPct: slPct,
      });
      if (res?.ok) {
        setExecutedPlanKeys((prev) => ({
          ...prev,
          [planKey]: `ส่งคำสั่ง ${plan.side} ${plan.symbol} เข้า Paper OMS เรียบร้อยแล้ว`,
        }));
        ws.notify(`ส่งคำสั่งจำลอง ${plan.side} ${plan.symbol} เรียบร้อย`, 'success');
        await ws.refreshDynamicState();
      } else {
        ws.notify(res?.error || 'คำสั่งไม่ผ่านเกตคุมความเสี่ยง Paper OMS', 'error');
      }
    } catch {
      ws.notify('ไม่สามารถส่งคำสั่งจำลองได้ชั่วคราว', 'error');
    } finally {
      setSubmittingPlanKey(null);
    }
  };

  const configWarning = geminiStatus?.configWarningTh;
  const activeEngineLabel = geminiStatus?.hasKey
    ? `Gemini Interactions API (${geminiStatus.activeModel || geminiStatus.candidates?.[0] || 'gemini-helium'})`
    : 'Local Quant Co-Brain (พร้อมอัปเกรดเป็น Gemini ทันทีเมื่อตั้งค่า GEMINI_API_KEY)';

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <section className="flex flex-col gap-3 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            AI Trading Copilot · Tool Calling + Human-in-the-Loop Risk Gate
          </div>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            ผู้ช่วยวิเคราะห์และวางแผนเทรดหลัก
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            เครื่องยนต์ปัจจุบัน: <span className="font-medium text-slate-700 dark:text-slate-200">{activeEngineLabel}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => ws.navigateTo('lab_paper')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <span>ดูพอร์ตจำลอง (Paper)</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-500 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-rose-400 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ล้างแชต</span>
            </button>
          )}
        </div>
      </section>

      {/* Actionable Config Note if GEMINI_API_KEY is missing or misplaced in GEMINI_MODEL */}
      {configWarning && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-semibold">หมายเหตุการตั้งค่า Gemini API</div>
              <p className="mt-0.5 leading-relaxed">{configWarning}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => ws.setSystemModalOpen(true)}
            className="inline-flex min-h-[34px] shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-medium text-amber-900 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 whitespace-nowrap"
          >
            ตรวจสถานะโมเดล
          </button>
        </div>
      )}

      {/* Google Drive -> Gemini App Stateless Sync Bridge */}
      <GeminiDriveBridgePanel />

      {/* Main Conversation Canvas (Single Elevation, Clean Hairline) */}
      <section className="flex min-h-[460px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-2xl py-8">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                ถามได้ทุกเรื่องจากข้อมูลสดทั้งแอป — หรือให้ช่วยร่างแผนเทรดพร้อมจุด SL/TP
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                ทุกคำตอบดึงข้อมูลจริงจากระบบ (ราคาสด 31 สินทรัพย์, ข่าวลือ, ปฏิทินเศรษฐกิจ, 80 อินดิเคเตอร์, Alpha Vault และพอร์ตจำลอง) และหากขอแผนเทรด ระบบจะตรวจผ่าน Risk Gate ก่อนให้คุณกดยืนยันเอง
              </p>

              <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp.label}
                    type="button"
                    onClick={() => void handleSend(qp.prompt)}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-indigo-500/60"
                  >
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{qp.label}</div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {qp.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
              >
                <div
                  className={
                    msg.role === 'user'
                      ? 'max-w-2xl rounded-xl bg-slate-900 px-4 py-3 text-sm leading-relaxed text-white dark:bg-indigo-600'
                      : 'w-full max-w-3xl space-y-3 border-b border-slate-100 pb-5 last:border-b-0 dark:border-slate-800/80'
                  }
                >
                  {msg.role === 'assistant' && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400 dark:text-slate-500">
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        ALINA AI Copilot
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{msg.model || 'local-quant'}</span>
                      {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                            <Wrench className="h-3 w-3" />
                            {Array.from(new Set(msg.toolsUsed))
                              .map((t) => TOOL_LABELS_TH[t] || t)
                              .join(' / ')}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                    {msg.role === 'user' ? (
                      <span className="text-white">{msg.text}</span>
                    ) : (
                      msg.text
                    )}
                  </div>

                  {/* Interactive Human-in-the-Loop Trade Plan Cards */}
                  {msg.tradePlans && msg.tradePlans.length > 0 && (
                    <div className="space-y-3 pt-1">
                      {msg.tradePlans.map((plan, idx) => {
                        const planKey = `${msg.id}_plan_${idx}`;
                        const executedMsg = executedPlanKeys[planKey];
                        const isSubmitting = submittingPlanKey === planKey;
                        return (
                          <div
                            key={planKey}
                            className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-950/60"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                              <div className="flex items-center gap-2">
                                <ShieldCheck
                                  className={`h-4 w-4 ${
                                    plan.riskGatePassed
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                />
                                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                  ใบแผนเทรดจำลอง: {plan.side} {plan.symbol}
                                </span>
                              </div>
                              <span className="font-mono-num text-xs font-medium text-slate-500 dark:text-slate-400">
                                R:R 1:{plan.riskRewardRatio} · เสี่ยงสุทธิ {plan.riskPctOfEquity}% ของพอร์ต
                              </span>
                            </div>

                            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">ราคาอ้างอิง (Entry)</div>
                                <div className="mt-0.5 font-mono-num text-sm font-semibold text-slate-900 dark:text-white">
                                  ${plan.entryPriceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">ตัดขาดทุน (Stop-Loss)</div>
                                <div className="mt-0.5 font-mono-num text-sm font-semibold text-rose-600 dark:text-rose-400">
                                  ${plan.stopLossUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">เป้าทำกำไร (Take-Profit)</div>
                                <div className="mt-0.5 font-mono-num text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                                  ${plan.takeProfitUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">ขนาดไม้ (Half-Kelly)</div>
                                <div className="mt-0.5 font-mono-num text-sm font-semibold text-slate-900 dark:text-white">
                                  {formatCurrencyFromUsd(plan.suggestedNotionalUsd, ws.currency, ws.usdThb)}
                                </div>
                                <div className="font-mono-num text-[11px] text-slate-400">
                                  {plan.suggestedQty} {plan.symbol}
                                </div>
                              </div>
                            </div>

                            <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                              {plan.rationaleTh}
                            </p>
                            <div
                              className={`mt-2 text-xs font-medium ${
                                plan.riskGatePassed
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {plan.riskGateNoteTh}
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                              {executedMsg ? (
                                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-4 w-4" />
                                  <span>{executedMsg}</span>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!plan.riskGatePassed || isSubmitting}
                                  onClick={() => void handleConfirmTradePlan(planKey, plan)}
                                  className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {isSubmitting ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      <span>กำลังส่งเข้า Paper OMS...</span>
                                    </>
                                  ) : (
                                    <span>ยืนยันส่งเข้าพอร์ตจำลอง (Paper)</span>
                                  )}
                                </button>
                              )}
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                ระบบไม่ส่งคำสั่งเองโดยไม่กดยืนยัน (Human-in-the-Loop)
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="pt-1 text-xs text-slate-500 dark:text-slate-400">
                      แหล่งอ้างอิง:{' '}
                      {msg.citations.map((c, idx) => (
                        <React.Fragment key={c.url}>
                          {idx > 0 && ' · '}
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="underline hover:text-indigo-600 dark:hover:text-indigo-300"
                          >
                            {c.title || c.source}
                          </a>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              <span>กำลังดึงข้อมูลสดจากเครื่องมือและวิเคราะห์คำตอบ...</span>
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Prompt Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="border-t border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="พิมพ์คำถาม เช่น 'วิเคราะห์ BTC กับ GOLD ตอนนี้' หรือ 'ช่วยร่างแผนเทรด NVDA พร้อมจุดตัดขาดทุน'..."
              className="flex-1 resize-none rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>ส่งคำถาม</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
