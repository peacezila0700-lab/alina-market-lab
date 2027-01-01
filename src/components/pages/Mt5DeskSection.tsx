import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ClipboardPaste,
  CloudUpload,
  Copy,
  Download,
  FlaskConical,
  Layers,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Unlock,
  XCircle,
} from 'lucide-react';
import {
  applyMt5TuningProposalNow,
  closeMt5PracticeTicket,
  createMt5PracticeTicket,
  evaluateMt5DeskNow,
  fetchMt5DeskState,
  fetchMt5ResearchHub,
  formatThaiDateTime,
  getMt5ExportUrl,
  openAllMt5AssetsNow,
  probeMt5GeminiKeyNow,
  rejectMt5TuningProposalNow,
  rollbackMt5TuningHistoryNow,
  runMt5GeminiReportNow,
  scanMt5TuningDiagnosticsNow,
  updateMt5DeskSettings,
  updateMt5ResearchSettings,
  updateMt5TuningSettingsNow,
  type Mt5DeskStateResponse,
  type Mt5ResearchStatusSummary,
} from '../../lib/apiClient';
import {
  computeMt5LotSizing,
  formatMt5CopyTicket,
  formatMt5Price,
  MT5_INSTRUMENTS,
  MT5_MGMT_LABEL_TH,
  MT5_REGIME_LABEL_TH,
  MT5_SESSION_LABEL_TH,
  MT5_SYMBOL_LIST,
  parseGeminiTicketText,
  type Mt5PlaybookCandidate,
  type Mt5Side,
  type Mt5Symbol,
  type Mt5TicketSource,
} from '../../lib/mt5DeskEngine';
import {
  MT5_HORIZON_LABEL_TH,
  type Mt5AiResearchReport,
  type Mt5ReportHorizon,
} from '../../lib/mt5GeminiAnalyst';
import type { WorkspacePageId } from '../../config/pageRegistry';

interface Mt5DeskSectionProps {
  onNavigate: (page: WorkspacePageId) => void;
}

type BuilderMode = 'CALCULATOR' | 'GEMINI_PASTE';
type RightTab = 'OPEN' | 'EXPERIMENTS' | 'AI_REPORTS' | 'HISTORY';

function fmtSignedUsd(v: number): string {
  if (!Number.isFinite(v)) return '$0.00';
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtSignedPct(v: number): string {
  if (!Number.isFinite(v)) return '0.00%';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function buildEquitySparklinePoints(
  history: Array<{ equityUsd: number }>,
  width = 260,
  height = 52,
): string {
  if (!history || history.length < 2) return '';
  const vals = history.map((h) => h.equityUsd);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(1, max - min);
  return vals
    .map((v, i) => {
      const x = (i / Math.max(1, vals.length - 1)) * (width - 8) + 4;
      const y = height - 6 - ((v - min) / span) * (height - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export const Mt5DeskSection: React.FC<Mt5DeskSectionProps> = ({ onNavigate }) => {
  const [desk, setDesk] = useState<Mt5DeskStateResponse | null>(null);
  const [researchReports, setResearchReports] = useState<Mt5AiResearchReport[]>([]);
  const [researchRollups, setResearchRollups] = useState<Mt5AiResearchReport[]>([]);
  const [reportFilter, setReportFilter] = useState<'ALL' | 'ROLLUPS' | 'CYCLES'>('ALL');
  const [researchStatus, setResearchStatus] = useState<Mt5ResearchStatusSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [openingAll, setOpeningAll] = useState<boolean>(false);
  const [runningAiReport, setRunningAiReport] = useState<boolean>(false);
  const [runningHorizon, setRunningHorizon] = useState<Mt5ReportHorizon | null>(null);
  const [probingKey, setProbingKey] = useState<boolean>(false);
  const [scanningTuning, setScanningTuning] = useState<boolean>(false);
  const [tuningActionId, setTuningActionId] = useState<string | null>(null);
  const [backingUpCloud, setBackingUpCloud] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Builder state
  const [builderMode, setBuilderMode] = useState<BuilderMode>('CALCULATOR');
  const [rightTab, setRightTab] = useState<RightTab>('OPEN');
  const [symbol, setSymbol] = useState<Mt5Symbol>('XAUUSD');
  const [side, setSide] = useState<Mt5Side>('BUY');
  const [entryStr, setEntryStr] = useState<string>('');
  const [slStr, setSlStr] = useState<string>('');
  const [tpStr, setTpStr] = useState<string>('');
  const [riskPctStr, setRiskPctStr] = useState<string>('1');
  const [thesisTh, setThesisTh] = useState<string>('');
  const [ticketSource, setTicketSource] = useState<Mt5TicketSource>('MANUAL');
  const [setupTypeTh, setSetupTypeTh] = useState<string>('วางแผนโครงสร้างราคา (Discretionary)');
  const [copiedTicket, setCopiedTicket] = useState<boolean>(false);
  const [geminiRaw, setGeminiRaw] = useState<string>('');
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [resetBalStr, setResetBalStr] = useState<string>('10000');

  const applyCandidateToBuilder = useCallback((cand: Mt5PlaybookCandidate, source: Mt5TicketSource = 'PLAYBOOK_SCOUT') => {
    const spec = MT5_INSTRUMENTS[cand.symbol];
    const nextSide: Mt5Side = cand.action === 'SELL' ? 'SELL' : 'BUY';
    setSymbol(cand.symbol);
    setSide(nextSide);
    setEntryStr(cand.entryPrice.toFixed(spec.decimals));
    setSlStr(cand.stopLoss.toFixed(spec.decimals));
    setTpStr(cand.takeProfit.toFixed(spec.decimals));
    setThesisTh(cand.thesisTh);
    setSetupTypeTh(cand.setupTypeTh);
    setTicketSource(source);
    setBuilderMode('CALCULATOR');
  }, []);

  const populateDefaultLevelsForSymbol = useCallback(
    (sym: Mt5Symbol, data: Mt5DeskStateResponse | null) => {
      const cand = data?.state.playbookSignals.find((c) => c.symbol === sym);
      if (cand && cand.entryPrice > 0) {
        applyCandidateToBuilder(cand, cand.action === 'WAIT' ? 'MANUAL' : 'PLAYBOOK_SCOUT');
        return;
      }
      const watch = data?.watchlist.find((w) => w.symbol === sym);
      const px = watch?.price || 0;
      if (px > 0) {
        const spec = MT5_INSTRUMENTS[sym];
        const step = spec.category === 'CRYPTO' ? px * 0.02 : spec.category === 'FOREX' ? px * 0.004 : px * 0.01;
        setSymbol(sym);
        setSide('BUY');
        setEntryStr(px.toFixed(spec.decimals));
        setSlStr((px - step).toFixed(spec.decimals));
        setTpStr((px + step * 2.2).toFixed(spec.decimals));
        setThesisTh(`วางแผนตามโครงสร้างราคา ${sym} (R:R > 1:2)`);
        setSetupTypeTh('วางแผนโครงสร้างราคา (Discretionary)');
        setTicketSource('MANUAL');
      }
    },
    [applyCandidateToBuilder],
  );

  const loadDesk = useCallback(
    async (force = false, initBuilder = false) => {
      const [data, research] = await Promise.all([
        fetchMt5DeskState(force),
        fetchMt5ResearchHub(),
      ]);
      if (data && data.ok) {
        setDesk(data);
        if (initBuilder) {
          setRiskPctStr(String(data.state.defaultRiskPct || 1));
          const preferred =
            data.state.playbookSignals.find((c) => c.action === 'BUY' || c.action === 'SELL') ||
            data.state.playbookSignals[0];
          if (preferred) {
            applyCandidateToBuilder(preferred, preferred.action === 'WAIT' ? 'MANUAL' : 'PLAYBOOK_SCOUT');
          } else {
            populateDefaultLevelsForSymbol('XAUUSD', data);
          }
        }
      }
      if (research && research.ok) {
        setResearchReports(research.reports || []);
        setResearchRollups(research.rollups || []);
        setResearchStatus(research.status || null);
      } else if (data?.researchSummary) {
        setResearchStatus(data.researchSummary);
      }
      setLoading(false);
    },
    [applyCandidateToBuilder, populateDefaultLevelsForSymbol],
  );

  useEffect(() => {
    void loadDesk(false, true);
    const id = window.setInterval(() => {
      void loadDesk(false, false);
    }, 45_000);
    return () => window.clearInterval(id);
  }, [loadDesk]);

  const livePriceMap = useMemo(() => {
    const map: Partial<Record<Mt5Symbol, number>> = {};
    for (const w of desk?.watchlist || []) {
      if (w.price > 0) map[w.symbol] = w.price;
    }
    return map;
  }, [desk?.watchlist]);

  const balanceUsd = desk?.state.balanceUsd ?? 10000;

  const sizing = useMemo(
    () =>
      computeMt5LotSizing({
        symbol,
        side,
        entryPrice: Number(entryStr),
        stopLoss: Number(slStr),
        takeProfit: Number(tpStr),
        balanceUsd,
        riskPct: Number(riskPctStr) || 1,
      }),
    [symbol, side, entryStr, slStr, tpStr, balanceUsd, riskPctStr],
  );

  const handleSelectSymbol = (sym: Mt5Symbol) => {
    populateDefaultLevelsForSymbol(sym, desk);
    setBannerMsg(null);
  };

  const handleUseLivePrice = () => {
    const livePx = livePriceMap[symbol];
    if (!livePx) return;
    const spec = MT5_INSTRUMENTS[symbol];
    setEntryStr(livePx.toFixed(spec.decimals));
  };

  const handleSideToggle = (nextSide: Mt5Side) => {
    setSide(nextSide);
    const entry = Number(entryStr);
    const sl = Number(slStr);
    const tp = Number(tpStr);
    if (entry > 0 && sl > 0 && tp > 0) {
      const spec = MT5_INSTRUMENTS[symbol];
      const slDist = Math.abs(entry - sl);
      const tpDist = Math.abs(tp - entry);
      if (nextSide === 'BUY' && sl >= entry) {
        setSlStr((entry - slDist).toFixed(spec.decimals));
        setTpStr((entry + Math.max(tpDist, slDist * 2.1)).toFixed(spec.decimals));
      } else if (nextSide === 'SELL' && sl <= entry) {
        setSlStr((entry + slDist).toFixed(spec.decimals));
        setTpStr((entry - Math.max(tpDist, slDist * 2.1)).toFixed(spec.decimals));
      }
    }
  };

  const handleParseGemini = () => {
    const parsed = parseGeminiTicketText(geminiRaw, livePriceMap);
    if (!parsed.ok || !parsed.symbol || !parsed.side || !parsed.entryPrice || !parsed.stopLoss || !parsed.takeProfit) {
      setBannerMsg({ kind: 'err', text: parsed.errorTh || 'อ่านแผนจากข้อความไม่สำเร็จ' });
      return;
    }
    const spec = MT5_INSTRUMENTS[parsed.symbol];
    setSymbol(parsed.symbol);
    setSide(parsed.side);
    setEntryStr(parsed.entryPrice.toFixed(spec.decimals));
    setSlStr(parsed.stopLoss.toFixed(spec.decimals));
    setTpStr(parsed.takeProfit.toFixed(spec.decimals));
    setThesisTh(parsed.thesisTh || 'แผนเทรดจาก Gemini App');
    setSetupTypeTh('แผนจากแอป Gemini (Discretionary)');
    setTicketSource('GEMINI_PASTE');
    setBuilderMode('CALCULATOR');
    setBannerMsg({
      kind: 'ok',
      text: `ดึงแผน ${parsed.side} ${parsed.symbol} จาก Gemini เรียบร้อย — ตรวจขนาด Lot แล้วคัดลอกไปกด MT5 หรือบันทึกเข้าบัญชีซ้อมได้เลย`,
    });
  };

  const handleCopyMt5Ticket = async () => {
    if (!sizing.valid) return;
    const text = formatMt5CopyTicket({
      symbol,
      side,
      entryPrice: Number(entryStr),
      stopLoss: Number(slStr),
      takeProfit: Number(tpStr),
      lots: sizing.lots,
      riskUsd: sizing.actualRiskUsd,
      rrRatio: sizing.rrRatio,
      thesisTh,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTicket(true);
      window.setTimeout(() => setCopiedTicket(false), 2000);
    } catch {
      setBannerMsg({ kind: 'ok', text: text });
    }
  };

  const handleRecordTicket = async () => {
    if (!sizing.valid || submitting) return;
    setSubmitting(true);
    setBannerMsg(null);
    const res = await createMt5PracticeTicket({
      symbol,
      side,
      entryPrice: Number(entryStr),
      stopLoss: Number(slStr),
      takeProfit: Number(tpStr),
      riskPct: Number(riskPctStr) || 1,
      source: ticketSource,
      setupTypeTh,
      thesisTh,
    });
    setSubmitting(false);
    if (!res.ok) {
      setBannerMsg({ kind: 'err', text: res.error || 'บันทึกใบสั่งไม่สำเร็จ' });
      return;
    }
    setBannerMsg({
      kind: 'ok',
      text: `บันทึก ${side} ${symbol} (${sizing.lots.toFixed(2)} Lot) เข้าบัญชีซ้อมแล้ว — หลังบ้านจะตรวจราคาสดและตัด SL/TP ให้อัตโนมัติ`,
    });
    setRightTab('OPEN');
    await loadDesk(false, false);
  };

  const handleEvaluateNow = async () => {
    if (evaluating) return;
    setEvaluating(true);
    setBannerMsg(null);
    const res = await evaluateMt5DeskNow(true);
    setEvaluating(false);
    if (res && res.ok) {
      setDesk(res);
      setBannerMsg({
        kind: 'ok',
        text: res.state.lastScoutNoteTh || 'ตรวจราคาสดคู่ MT5 และประเมินใบสั่งทั้งหมดเรียบร้อย',
      });
    } else {
      setBannerMsg({ kind: 'err', text: 'ดึงราคาสดจากหลังบ้านไม่สำเร็จ ลองใหม่อีกครั้ง' });
    }
  };

  const handleOpenAllAssets = async () => {
    if (openingAll) return;
    setOpeningAll(true);
    setBannerMsg(null);
    const res = await openAllMt5AssetsNow();
    setOpeningAll(false);
    if (res && res.ok) {
      setDesk(res);
      setRightTab('OPEN');
      const openedCount = res.openedTickets?.length ?? (res.openedTicket ? 1 : 0);
      setBannerMsg({
        kind: 'ok',
        text:
          openedCount > 0
            ? `เปิดไม้ทดลองเพิ่ม ${openedCount} คู่ (รวมถือทดสอบ ${res.state.openTickets.length}/10 สินทรัพย์ ครอบคลุม 11 แกนหลักของการเทรด + คุมเพดานสหสัมพันธ์ 3%)`
            : res.state.lastScoutNoteTh || `เปิดครบ ${res.state.openTickets.length}/10 สินทรัพย์อยู่แล้ว — หลังบ้านกำลังเฝ้า SL/TP/BE/Partial-TP/Time-Stop ให้อัตโนมัติ`,
      });
    } else {
      setBannerMsg({ kind: 'err', text: 'สั่งเปิดไม้ครบ 10 คู่ไม่สำเร็จ ลองใหม่อีกครั้ง' });
    }
  };

  const handleRunAiReportNow = async (horizon?: Mt5ReportHorizon) => {
    if (runningAiReport) return;
    setRunningAiReport(true);
    setRunningHorizon(horizon || 'CYCLE_30M');
    setBannerMsg(null);
    const res = await runMt5GeminiReportNow(horizon);
    setRunningAiReport(false);
    setRunningHorizon(null);
    if (res.status) setResearchStatus(res.status);
    if (Array.isArray(res.reports)) setResearchReports(res.reports);
    if (Array.isArray(res.rollups)) setResearchRollups(res.rollups);
    setRightTab('AI_REPORTS');
    if (res.ok && res.report) {
      const hLabel = MT5_HORIZON_LABEL_TH[res.report.horizon || 'CYCLE_30M'];
      setBannerMsg({
        kind: 'ok',
        text: `Gemini (${res.report.modelUsed}) ทำ${hLabel}เรียบร้อย — ${res.report.headlineTh}`,
      });
    } else {
      setBannerMsg({
        kind: 'err',
        text: res.errorTh || 'ไม่สามารถสร้างรายงานวิจัย AI ได้ในขณะนี้',
      });
    }
  };

  const handleProbeGeminiKey = async () => {
    if (probingKey) return;
    setProbingKey(true);
    setBannerMsg(null);
    const res = await probeMt5GeminiKeyNow();
    setProbingKey(false);
    if (res.status) setResearchStatus(res.status);
    setBannerMsg({
      kind: res.ok ? 'ok' : 'err',
      text: res.messageTh || (res.ok ? 'สแกนโมเดลฟรีสำเร็จ' : 'สแกนคีย์ไม่สำเร็จ'),
    });
  };

  const handleToggleAutoAiReport = async () => {
    const nextEnabled = !(researchStatus?.autoReportEnabled ?? true);
    const res = await updateMt5ResearchSettings({ autoReportEnabled: nextEnabled });
    if (res.ok && res.status) {
      setResearchStatus(res.status);
      setBannerMsg({
        kind: 'ok',
        text: nextEnabled
          ? `เปิดระบบให้ Gemini (โมเดลฟรี) ทำรายงานวิจัยอัตโนมัติทุก ${res.status.quota.autoIntervalMinutes} นาทีแล้ว`
          : 'ปิดการทำรายงาน AI อัตโนมัติชั่วคราว (ยังกดสร้างรายงานเองได้ตลอด)',
      });
    }
  };

  const handleToggleAutoScout = async () => {
    const nextEnabled = !(desk?.state.autoScoutEnabled ?? true);
    const res = await updateMt5DeskSettings({ autoScoutEnabled: nextEnabled });
    if (res.ok) {
      setBannerMsg({
        kind: 'ok',
        text: nextEnabled
          ? 'เปิดโหมดหลังบ้านทดสอบแผนอัตโนมัติ (Auto-Scout) แล้ว — เซิร์ฟเวอร์จะคัดจังหวะ R:R ≥ 1:2 และจดผลให้ทุก 2 นาที'
          : 'ปิด Auto-Scout ชั่วคราว (หลังบ้านยังคงตรวจชน SL/TP ให้ไม้ที่เปิดอยู่ต่อไป)',
      });
      await loadDesk(false, false);
    }
  };

  const handleResetDemo = async () => {
    const bal = Math.max(100, Number(resetBalStr) || 10000);
    const risk = Math.min(5, Math.max(0.25, Number(riskPctStr) || 1));
    const res = await updateMt5DeskSettings({
      resetAccount: true,
      initialBalanceUsd: bal,
      defaultRiskPct: risk,
    });
    if (res.ok) {
      setShowSettings(false);
      setBannerMsg({
        kind: 'ok',
        text: `รีเซ็ตบัญชีซ้อม MT5 เป็น $${bal.toLocaleString('en-US')} (เสี่ยงเริ่มต้น ${risk}% ต่อไม้) เรียบร้อย`,
      });
      await loadDesk(false, false);
    }
  };

  const handleCloseTicket = async (ticketId: string) => {
    setClosingId(ticketId);
    const res = await closeMt5PracticeTicket(ticketId);
    setClosingId(null);
    if (res.ok) {
      setBannerMsg({
        kind: 'ok',
        text: `ปิดไม้ ${res.closedTicket?.symbol} เรียบร้อย (${fmtSignedUsd(res.closedTicket?.realizedPnlUsd ?? 0)}) และบันทึกบทเรียนลงประวัติแล้ว`,
      });
      await loadDesk(false, false);
    }
  };

  const handleScanTuningNow = async () => {
    if (scanningTuning) return;
    setScanningTuning(true);
    setBannerMsg(null);
    const res = await scanMt5TuningDiagnosticsNow();
    setScanningTuning(false);
    if (res.ok) {
      if (res.tuningStore || res.experimentsLeaderboard) {
        setDesk((prev) =>
          prev
            ? {
                ...prev,
                tuningStore: res.tuningStore ?? prev.tuningStore,
                experimentsLeaderboard: res.experimentsLeaderboard ?? prev.experimentsLeaderboard,
              }
            : prev,
        );
      }
      const nNew = res.newProposalsCount ?? 0;
      const nAuto = res.autoAppliedCount ?? 0;
      setBannerMsg({
        kind: 'ok',
        text:
          nAuto > 0
            ? `ตรวจพบจุดปรับพารามิเตอร์และปรับแบบค่อยเป็นค่อยไปอัตโนมัติ ${nAuto} แกน (ข้อเสนอใหม่ ${nNew} รายการ)`
            : nNew > 0
              ? `ตรวจพบโอกาสปรับพารามิเตอร์ ${nNew} แกน (เช่น ปิดกำไรเร็วเกิน / SL แคบ) — ดูรายละเอียดและกดอนุมัติด้านล่างได้เลย`
              : 'ตรวจครบทั้ง 11 แกนแล้ว พารามิเตอร์ปัจจุบันสมดุลหรือยังรอตัวอย่างปิดไม้เพิ่ม (หลังบ้านจะจับตาต่ออัตโนมัติ)',
      });
    } else {
      setBannerMsg({ kind: 'err', text: res.error || 'สแกนหาจุดปรับพารามิเตอร์ไม่สำเร็จ' });
    }
  };

  const handleToggleAutoTune = async () => {
    const nextEnabled = !(desk?.tuningStore?.autoTuneEnabled ?? true);
    const res = await updateMt5TuningSettingsNow({ autoTuneEnabled: nextEnabled });
    if (res.ok && res.tuningStore) {
      setDesk((prev) => (prev ? { ...prev, tuningStore: res.tuningStore } : prev));
      setBannerMsg({
        kind: 'ok',
        text: nextEnabled
          ? `เปิดระบบปรับพารามิเตอร์ทีละนิดอัตโนมัติแล้ว (เมื่อแกนมีไม้ปิดครบ ≥ ${res.tuningStore.minClosedForAutoTune} ไม้และพบหลักฐานชัดเจน)`
          : 'ปิด Auto-Tune อัตโนมัติ (ระบบจะยังเสนอจุดปรับให้คุณกดอนุมัติเองทีละข้อ)',
      });
    }
  };

  const handleApplyTuningProposal = async (proposalId: string) => {
    setTuningActionId(proposalId);
    const res = await applyMt5TuningProposalNow(proposalId);
    setTuningActionId(null);
    if (res.ok) {
      setDesk((prev) =>
        prev
          ? {
              ...prev,
              tuningStore: res.tuningStore ?? prev.tuningStore,
              experimentsLeaderboard: res.experimentsLeaderboard ?? prev.experimentsLeaderboard,
            }
          : prev,
      );
      setBannerMsg({
        kind: 'ok',
        text: 'อนุมัติปรับพารามิเตอร์เรียบร้อย — เริ่ม Shadow A/B Canary ทดสอบ 6 ไม้เทียบเวอร์ชันเดิมอัตโนมัติ (หากแพ้จะย้อนกลับให้เอง)',
      });
    } else {
      setBannerMsg({ kind: 'err', text: res.error || 'อนุมัติไม่สำเร็จ' });
    }
  };

  const handleRejectTuningProposal = async (proposalId: string) => {
    setTuningActionId(proposalId);
    const res = await rejectMt5TuningProposalNow(proposalId);
    setTuningActionId(null);
    if (res.ok && res.tuningStore) {
      setDesk((prev) => (prev ? { ...prev, tuningStore: res.tuningStore } : prev));
    }
  };

  const handleRollbackTuning = async (historyId: string) => {
    setTuningActionId(historyId);
    const res = await rollbackMt5TuningHistoryNow(historyId);
    setTuningActionId(null);
    if (res.ok) {
      setDesk((prev) =>
        prev
          ? {
              ...prev,
              tuningStore: res.tuningStore ?? prev.tuningStore,
              experimentsLeaderboard: res.experimentsLeaderboard ?? prev.experimentsLeaderboard,
            }
          : prev,
      );
      setBannerMsg({ kind: 'ok', text: 'ย้อนกลับพารามิเตอร์เป็นเวอร์ชันก่อนหน้าเรียบร้อยแล้ว' });
    } else {
      setBannerMsg({ kind: 'err', text: res.error || 'ย้อนกลับไม่สำเร็จ' });
    }
  };

  const handleToggleWeekendFlatten = async () => {
    const nextVal = !(desk?.state.weekendFlattenEnabled ?? false);
    const res = await updateMt5DeskSettings({ weekendFlattenEnabled: nextVal });
    if (res.ok) {
      setBannerMsg({
        kind: 'ok',
        text: nextVal
          ? 'เปิดระบบปิดไม้อัตโนมัติก่อนตลาดปิดวันศุกร์ (Weekend Flatten) เพื่อป้องกัน Gap ข้ามสัปดาห์แล้ว'
          : 'ปิด Weekend Flatten (อนุญาตให้ถือไม้ข้ามสัปดาห์พร้อมบันทึก Weekend Gap)',
      });
      await loadDesk(false, false);
    }
  };

  const handleUnlockKillSwitch = async () => {
    const res = await updateMt5DeskSettings({ unlockKillSwitch: true });
    if (res.ok) {
      setBannerMsg({
        kind: 'ok',
        text: 'ปลดล็อก Kill-Switch และรีเซ็ตฐานขาดทุนประจำวันเรียบร้อย — ระบบกลับมาเปิดไม้ทดสอบต่อได้ตามปกติ',
      });
      await loadDesk(false, false);
    }
  };

  const handleDownloadExport = (format: 'csv' | 'json') => {
    const url = getMt5ExportUrl(format);
    const link = document.createElement('a');
    link.href = url;
    link.download = format === 'csv' ? 'mt5-closed-tickets.csv' : 'mt5-research-lab.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setBannerMsg({
      kind: 'ok',
      text:
        format === 'csv'
          ? 'กำลังดาวน์โหลดไฟล์ CSV ประวัติไม้ปิดจบ (รองรับภาษาไทยใน Excel + ป้องกัน Formula Injection)'
          : 'กำลังดาวน์โหลดไฟล์ JSON สำรองข้อมูลห้องทดลอง MT5 ทั้งหมด (บัญชี, สถิติ Quant, Tuning, รายงาน AI)',
    });
  };

  const handleBackupToFirestore = async () => {
    if (backingUpCloud || !desk) return;
    const cloudSync = (
      window as unknown as {
        ALINA_CLOUD_SYNC?: {
          getUser: () => { uid: string; email?: string | null } | null;
          signIn: () => Promise<{ uid: string; email?: string | null } | null>;
          pushRecords: (
            records: Array<{
              id: string;
              category: 'journal' | 'paper_order';
              title: string;
              symbol?: string;
              status?: string;
              notes?: string;
            }>,
          ) => Promise<number>;
          appendAudit: (action: string, summary: string) => Promise<boolean>;
        };
      }
    ).ALINA_CLOUD_SYNC;

    if (!cloudSync) {
      setBannerMsg({
        kind: 'err',
        text: 'ยังไม่พบตัวเชื่อมต่อ Firestore Cloud Sync — สามารถใช้ปุ่มส่งออก JSON/CSV สำรองไฟล์ลงเครื่องได้ทันที',
      });
      return;
    }

    setBackingUpCloud(true);
    setBannerMsg(null);
    try {
      let user = cloudSync.getUser();
      if (!user) {
        user = await cloudSync.signIn();
      }
      if (!user) {
        setBannerMsg({
          kind: 'err',
          text: 'กรุณาเข้าสู่ระบบ Google เพื่อสำรองสถิติห้องทดลอง MT5 ขึ้น Firestore ส่วนตัวของคุณ',
        });
        return;
      }

      const dayStamp = new Date().toISOString().slice(0, 10);
      const qm = desk.quantMetrics;
      const summaryNotes = [
        `Equity: $${desk.summary.equityUsd.toFixed(2)} (${fmtSignedPct(desk.summary.netReturnPct)})`,
        `Closed: ${desk.summary.totalClosed} | WR: ${desk.summary.winRatePct.toFixed(1)}% | AvgR: ${desk.summary.avgRMultiple.toFixed(2)}R`,
        `Swap: $${(desk.summary.totalAccruedSwapUsd ?? 0).toFixed(2)} | Slip: -$${(desk.summary.totalEstimatedSlippageUsd ?? 0).toFixed(2)}`,
        qm
          ? `SQN: ${qm.sqn ?? 'N/A'} | DSR: ${qm.deflatedSharpeProbPct != null ? `${qm.deflatedSharpeProbPct}%` : 'N/A'} | Ulcer: ${qm.ulcerIndex}% | RoR20: ${qm.monteCarlo ? `${qm.monteCarlo.riskOf20PctDdPct}%` : 'N/A'}`
          : '',
        `Top Experiments: ${(desk.experimentsLeaderboard || [])
          .slice(0, 5)
          .map((e) => `${e.shortNameTh}(${e.closedCount}ไม้, ${e.avgRMultiple.toFixed(2)}R)`)
          .join('; ')}`,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 3800);

      const records: Array<{
        id: string;
        category: 'journal' | 'paper_order';
        title: string;
        symbol?: string;
        status?: string;
        notes?: string;
      }> = [
        {
          id: `mt5_lab_snapshot_${dayStamp}`,
          category: 'journal',
          title: `MT5 Research Lab Snapshot (${dayStamp}) · Equity $${desk.summary.equityUsd.toFixed(0)}`.slice(0, 220),
          symbol: 'MT5LAB',
          status: desk.killSwitch?.status || 'NORMAL',
          notes: summaryNotes,
        },
        ...desk.state.closedTickets.slice(0, 12).map((t) => ({
          id: `mt5_t_${t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 54)}`,
          category: 'paper_order' as const,
          title: `${t.side} ${t.symbol} ${t.status} (${fmtSignedUsd(t.realizedPnlUsd ?? 0)})`.slice(0, 220),
          symbol: t.symbol,
          status: t.status,
          notes: `${t.experimentNameTh || t.setupTypeTh} | Entry ${t.entryPrice} -> Exit ${t.exitPrice ?? t.currentPrice} | ${(t.rMultiple ?? 0).toFixed(2)}R | Swap $${(t.accruedSwapUsd ?? 0).toFixed(2)} | ${t.lessonTh || ''}`.slice(
            0,
            3800,
          ),
        })),
      ];

      const pushed = await cloudSync.pushRecords(records);
      await cloudSync.appendAudit(
        'mt5_cloud_backup',
        `สำรองข้อมูล MT5 Lab ${pushed} รายการ (Equity $${desk.summary.equityUsd.toFixed(2)}, Closed ${desk.summary.totalClosed})`.slice(
          0,
          580,
        ),
      );
      setBannerMsg({
        kind: 'ok',
        text: `สำรองข้อมูลห้องทดลอง MT5 ขึ้น Firestore Cloud สำเร็จ (${pushed} รายการภายใต้บัญชี ${user.email || 'Google ของคุณ'})`,
      });
    } catch (err) {
      setBannerMsg({
        kind: 'err',
        text: `สำรองขึ้น Firestore ไม่สำเร็จ: ${err instanceof Error ? err.message : 'ลองใหม่อีกครั้ง'}`,
      });
    } finally {
      setBackingUpCloud(false);
    }
  };

  const summary = desk?.summary;
  const openTickets = desk?.state.openTickets || [];
  const closedTickets = desk?.state.closedTickets || [];
  const playbookSignals = desk?.state.playbookSignals || [];
  const watchlist = desk?.watchlist || [];

  const actionableCount = playbookSignals.filter((c) => c.action === 'BUY' || c.action === 'SELL').length;

  return (
    <div data-testid="mt5-desk-section" className="space-y-5">
      {/* 1. Primary Focal Anchor: MT5 AI Trade Desk Header + Live Account KPI Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                หลังบ้านทำงานอัตโนมัติ (ตรวจราคาทุก 2 นาที)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ตรวจแล้ว {desk?.state.evalCyclesCount ?? 0} รอบ
              </span>
              {desk?.state.lastEvalUtc && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    ล่าสุด {formatThaiDateTime(desk.state.lastEvalUtc)}
                  </span>
                </>
              )}
              {desk?.macro.vix != null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">VIX {desk.macro.vix.toFixed(1)}</span>
                </>
              )}
              {desk?.macro.dxyChangePct != null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">DXY {fmtSignedPct(desk.macro.dxyChangePct)}</span>
                </>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
              โต๊ะช่วยเทรด MT5 (AI Trade Desk — ไร้ Indicator)
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              อ่านโครงสร้างราคา + ตัวกรองมหภาค + คำนวณ Lot Size ให้ตรง MT5 พร้อมบัญชีซ้อมหลังบ้านที่ตรวจชน SL/TP และสรุปบทเรียนส่งต่อให้ Gemini ปรับแผนทุกวัน
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={openingAll}
              onClick={() => void handleOpenAllAssets()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
            >
              <Layers className={`h-3.5 w-3.5 ${openingAll ? 'animate-pulse' : ''}`} />
              {openingAll ? 'กำลังเปิดครบ 10 คู่...' : 'เปิดไม้ทดลองครบ 10 คู่'}
            </button>
            <button
              type="button"
              disabled={evaluating}
              onClick={() => void handleEvaluateNow()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${evaluating ? 'animate-spin' : ''}`} />
              อัปเดตราคาสด
            </button>
            <button
              type="button"
              onClick={() => void handleToggleAutoScout()}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                desk?.state.autoScoutEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Play className="h-3.5 w-3.5" />
              Auto 10 คู่: {desk?.state.autoScoutEnabled ? 'เปิด' : 'ปิด'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('copilot')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white transition hover:bg-indigo-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              ซิงก์ Drive
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Account KPI Strip (Flat hairline separation) */}
        <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-4">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>พอร์ตซ้อม MT5 (Equity)</span>
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                ตั้งค่าทุน
              </button>
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              ${(summary?.equityUsd ?? 10000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div
              className={`mt-0.5 font-mono text-xs tabular-nums ${
                (summary?.netReturnPct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtSignedPct(summary?.netReturnPct ?? 0)} · ลอย {fmtSignedUsd(summary?.unrealizedPnlUsd ?? 0)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">อัตราชนะ &amp; เฉลี่ยต่อไม้</div>
            <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {summary && summary.totalClosed > 0 ? `${summary.winRatePct.toFixed(1)}%` : 'รอปิดไม้'}
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              ชนะ {summary?.wins ?? 0} / แพ้ {summary?.losses ?? 0} · Avg{' '}
              {(summary?.avgRMultiple ?? 0) >= 0 ? '+' : ''}
              {(summary?.avgRMultiple ?? 0).toFixed(2)}R
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">ไม้เปิดค้าง (หลังบ้านเฝ้า SL/TP)</div>
            <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {openTickets.length} / {desk?.state.maxConcurrentOpen ?? 10} ไม้
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              เสี่ยงมาตรฐาน {desk?.state.defaultRiskPct ?? 1}% · Max DD {(summary?.maxDrawdownPct ?? 0).toFixed(2)}%
              {((summary?.totalAccruedSwapUsd ?? 0) !== 0 || (summary?.totalEstimatedSlippageUsd ?? 0) > 0) && (
                <>
                  {' '}
                  · Swap {fmtSignedUsd(summary?.totalAccruedSwapUsd ?? 0)}
                </>
              )}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">จังหวะโครงสร้างราคาที่เข้าเกณฑ์</div>
            <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {actionableCount} คู่ (R:R ≥ 1:2)
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400" title={desk?.state.lastScoutNoteTh}>
              {desk?.state.lastScoutNoteTh || 'กำลังสแกนคู่ MT5 ยอดนิยม'}
            </div>
          </div>
        </div>

        {/* Prop-Firm Daily DD & Max DD Kill-Switch + Export / Cloud Backup Toolbar */}
        <div
          data-testid="mt5-risk-export-bar"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="mt5-kill-switch-badge"
              className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold ${
                desk?.killSwitch?.status === 'HARD_LOCKED'
                  ? 'text-rose-600 dark:text-rose-400'
                  : desk?.killSwitch?.status === 'SOFT_THROTTLE'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {desk?.killSwitch?.canOpenNewTrades === false ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              Kill-Switch:{' '}
              {desk?.killSwitch?.status === 'HARD_LOCKED'
                ? 'ล็อกขาดทุน (Hard Lock)'
                : desk?.killSwitch?.status === 'SOFT_THROTTLE'
                  ? 'ลดไซซ์ 0.5x'
                  : 'ปกติ'}
            </span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              · DD วันนี้ {(desk?.killSwitch?.dailyDrawdownPct ?? summary?.dailyDrawdownPct ?? 0).toFixed(2)}% (ล็อกที่{' '}
              {desk?.state.dailyLossHardLimitPct ?? 4}%) · Slippage -$
              {(summary?.totalEstimatedSlippageUsd ?? 0).toFixed(2)}
            </span>
            {desk?.killSwitch && !desk.killSwitch.canOpenNewTrades && (
              <button
                type="button"
                onClick={() => void handleUnlockKillSwitch()}
                className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <Unlock className="h-3 w-3" />
                ปลดล็อก
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleDownloadExport('csv')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3 w-3" />
              CSV (Excel)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadExport('json')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3 w-3" />
              JSON เต็ม
            </button>
            <button
              type="button"
              disabled={backingUpCloud}
              onClick={() => void handleBackupToFirestore()}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <CloudUpload className="h-3 w-3" />
              {backingUpCloud ? 'กำลังสำรอง...' : 'สำรองขึ้น Firestore'}
            </button>
          </div>
        </div>

        {/* Optional Demo Account Settings Drawer */}
        {showSettings && (
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-700 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ทุนเริ่มต้นบัญชีซ้อม (USD)
                </label>
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={resetBalStr}
                  onChange={(e) => setResetBalStr(e.target.value)}
                  className="mt-1 w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {[1000, 5000, 10000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setResetBalStr(String(preset))}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    ${preset.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleResetDemo()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                รีเซ็ตบัญชีซ้อม
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleWeekendFlatten()}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                desk?.state.weekendFlattenEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              ปิดไม้อัตโนมัติก่อนตลาดปิดศุกร์ (Weekend Flatten): {desk?.state.weekendFlattenEnabled ? 'เปิด' : 'ปิด'}
            </button>
          </div>
        )}

        {bannerMsg && (
          <div
            className={`mt-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
              bannerMsg.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            {bannerMsg.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            )}
            <span>{bannerMsg.text}</span>
          </div>
        )}

        {/* 2. Popular MT5 10-Pair Live Price Strip */}
        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="mb-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              ราคาสดคู่ฮิต MT5 (คลิกเลือกคู่เพื่อคำนวณ Lot และดูแผนทันที)
            </span>
            <span className="hidden sm:inline">คลิกที่คู่ใดก็ได้เพื่อดึงแนวรับ-แนวต้านเข้าเครื่องคำนวณ</span>
          </div>
          {loading && watchlist.length === 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {MT5_SYMBOL_LIST.map((sym) => (
                <div
                  key={sym}
                  className="h-16 animate-pulse rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {watchlist.map((w) => {
                const sig = playbookSignals.find((c) => c.symbol === w.symbol);
                const selected = symbol === w.symbol;
                return (
                  <button
                    key={w.symbol}
                    type="button"
                    onClick={() => handleSelectSymbol(w.symbol)}
                    className={`rounded-lg border px-3 py-2.5 text-left transition ${
                      selected
                        ? 'border-indigo-500 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {w.symbol}
                      </span>
                      {sig && sig.action !== 'WAIT' ? (
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            sig.action === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {sig.action}
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-slate-400">
                          {w.freshness === 'LIVE' ? 'LIVE' : 'WAIT'}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {w.price > 0 ? formatMt5Price(w.symbol, w.price) : '—'}
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                        w.change24hPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtSignedPct(w.change24hPct)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 3. Main 2-Column Clean Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: MT5 Ticket Builder & Exact Lot Size Calculator */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3.5 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                สร้างใบสั่ง MT5 &amp; คำนวณ Lot อัตโนมัติ
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                คุมความเสี่ยงคงที่ตามขนาดพอร์ตจริง หัก Spread ล่วงหน้าก่อนกดจริงบน MT5
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setBuilderMode('CALCULATOR')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  builderMode === 'CALCULATOR'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                คำนวณใบสั่ง
              </button>
              <button
                type="button"
                onClick={() => setBuilderMode('GEMINI_PASTE')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  builderMode === 'GEMINI_PASTE'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ClipboardPaste className="h-3 w-3" />
                วางจาก Gemini
              </button>
            </div>
          </div>

          {builderMode === 'GEMINI_PASTE' ? (
            <div className="mt-4 space-y-3">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                ก๊อปปี้ใบสั่งจากแอป Gemini มาวางตรงนี้ได้เลย (เช่น{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                  BUY XAUUSD Entry 3620 SL 3590 TP 3685 Reason: ย่อรับแนวรับ 20 วัน
                </code>
                ) ระบบจะดึงราคาและคำนวณ Lot Size ให้ทันที
              </p>
              <textarea
                rows={5}
                value={geminiRaw}
                onChange={(e) => setGeminiRaw(e.target.value)}
                placeholder="วางข้อความแผนเทรดจาก Gemini ที่นี่..."
                className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleParseGemini}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  ดึงราคาใส่ใบสั่ง MT5
                </button>
                <button
                  type="button"
                  onClick={() => setBuilderMode('CALCULATOR')}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  กลับหน้าคำนวณ
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Row 1: Symbol + BUY/SELL */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    คู่เทรด MT5
                  </label>
                  <select
                    value={symbol}
                    onChange={(e) => handleSelectSymbol(e.target.value as Mt5Symbol)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {MT5_SYMBOL_LIST.map((sym) => (
                      <option key={sym} value={sym}>
                        {sym} — {MT5_INSTRUMENTS[sym].nameTh}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    ทิศทางคำสั่ง
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSideToggle('BUY')}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border font-mono text-xs font-semibold transition ${
                        side === 'BUY'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <TrendingUp className="h-3.5 w-3.5" />
                      BUY
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSideToggle('SELL')}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border font-mono text-xs font-semibold transition ${
                        side === 'SELL'
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <TrendingDown className="h-3.5 w-3.5" />
                      SELL
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 2: Entry / SL / TP / Risk % */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Entry</label>
                    <button
                      type="button"
                      onClick={handleUseLivePrice}
                      className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      ราคาสด
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={entryStr}
                    onChange={(e) => setEntryStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-rose-700 dark:text-rose-400">
                    Stop Loss
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={slStr}
                    onChange={(e) => setSlStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Take Profit
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={tpStr}
                    onChange={(e) => setTpStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    เสี่ยง/ไม้ (%)
                  </label>
                  <input
                    type="number"
                    min="0.25"
                    max="5"
                    step="0.25"
                    value={riskPctStr}
                    onChange={(e) => setRiskPctStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Row 3: Short Thesis */}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  เหตุผลโครงสร้างราคา (จดไว้ให้ AI เรียนรู้หลังปิดไม้)
                </label>
                <input
                  type="text"
                  value={thesisTh}
                  onChange={(e) => setThesisTh(e.target.value)}
                  placeholder="เช่น ย่อรับแนวรับสวิง 20 วัน พร้อม DXY อ่อนค่า"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Sizing Summary Readout */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                {!sizing.valid ? (
                  <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{sizing.errorTh}</span>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">ขนาด Lot ใน MT5</div>
                        <div
                          data-testid="mt5-calculated-lots"
                          className="mt-0.5 font-mono text-xl font-bold text-indigo-700 tabular-nums dark:text-indigo-400"
                        >
                          {sizing.lots.toFixed(2)} Lot
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">เสี่ยงรวม Spread</div>
                        <div className="mt-0.5 font-mono text-base font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          -${sizing.actualRiskUsd.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">เป้ากำไรสุทธิ</div>
                        <div className="mt-0.5 font-mono text-base font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                          +${sizing.expectedRewardUsd.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">R:R สุทธิ</div>
                        <div
                          className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${
                            sizing.rrRatio >= 2
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : sizing.rrRatio >= 1.5
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          1 : {sizing.rrRatio.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {sizing.warningsTh.length > 0 && (
                      <ul className="mt-3 space-y-1 border-t border-slate-200 pt-2.5 text-[11px] text-amber-800 dark:border-slate-800 dark:text-amber-300">
                        {sizing.warningsTh.map((w, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={!sizing.valid}
                  onClick={() => void handleCopyMt5Ticket()}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  {copiedTicket ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      คัดลอกใบสั่งแล้ว
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      คัดลอกใบสั่งไปกด MT5
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={!sizing.valid || submitting}
                  onClick={() => void handleRecordTicket()}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">
                    {submitting ? 'กำลังบันทึก...' : 'บันทึกเข้าบัญชีซ้อม'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Open Tickets / 6 Core Trading Experiments / Gemini AI Research / Closed History */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3.5 dark:border-slate-800">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setRightTab('OPEN')}
                className={`rounded-md px-2.5 py-1.5 font-medium transition ${
                  rightTab === 'OPEN'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ไม้เปิดอยู่ ({openTickets.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('EXPERIMENTS')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium transition ${
                  rightTab === 'EXPERIMENTS'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <FlaskConical className="h-3 w-3" />
                การทดลอง 11 แกน
              </button>
              <button
                type="button"
                onClick={() => setRightTab('AI_REPORTS')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium transition ${
                  rightTab === 'AI_REPORTS'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Bot className="h-3 w-3" />
                รายงานวิจัย AI ({researchReports.length + researchRollups.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab('HISTORY')}
                className={`rounded-md px-2.5 py-1.5 font-medium transition ${
                  rightTab === 'HISTORY'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ประวัติ ({closedTickets.length})
              </button>
            </div>
          </div>

          <div className="mt-4 max-h-[760px] flex-1 space-y-3 overflow-y-auto pr-0.5">
            {rightTab === 'OPEN' && (
              <>
                {openTickets.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center dark:border-slate-800">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      ยังไม่มีไม้เปิดค้างในบัญชีซ้อม
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      กดปุ่ม &ldquo;เปิดไม้ทดลองครบ 10 คู่&rdquo; ด้านบนเพื่อให้หลังบ้านเปิดไม้ทดสอบ 11 แกนหลักครบทุกสินทรัพย์ MT5 อัตโนมัติ
                    </p>
                  </div>
                ) : (
                  openTickets.map((t) => {
                    const totalSpan = Math.abs(t.takeProfit - t.stopLoss);
                    const progressRaw =
                      totalSpan > 0
                        ? t.side === 'BUY'
                          ? ((t.currentPrice - t.stopLoss) / totalSpan) * 100
                          : ((t.stopLoss - t.currentPrice) / totalSpan) * 100
                        : 50;
                    const progressPct = Math.max(0, Math.min(100, progressRaw));

                    return (
                      <div
                        key={t.id}
                        className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-mono text-xs font-bold ${
                                  t.side === 'BUY'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {t.side} {t.symbol}
                              </span>
                              <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                                {t.lots.toFixed(2)} Lot
                              </span>
                              {t.experimentNameTh ? (
                                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                  · {t.experimentNameTh}
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  · {t.source === 'PLAYBOOK_SCOUT' ? 'Auto-Scout หลังบ้าน' : t.source === 'GEMINI_PASTE' ? 'แผนจาก Gemini' : 'กดเอง'}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                              เข้า {formatMt5Price(t.symbol, t.entryPrice)} · ล่าสุด{' '}
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {formatMt5Price(t.symbol, t.currentPrice)}
                              </span>{' '}
                              · เสี่ยง {t.riskPct}% · R:R 1:{t.plannedRr.toFixed(2)}
                            </div>
                          </div>

                          <div className="text-right">
                            <div
                              className={`font-mono text-sm font-bold tabular-nums ${
                                t.unrealizedPnlUsd >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {fmtSignedUsd(t.unrealizedPnlUsd)}
                            </div>
                            <button
                              type="button"
                              disabled={closingId === t.id}
                              onClick={() => void handleCloseTicket(t.id)}
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                            >
                              <XCircle className="h-3 w-3" />
                              {closingId === t.id ? 'กำลังปิด...' : 'ปิดไม้ตอนนี้'}
                            </button>
                          </div>
                        </div>

                        {/* SL -> Current -> TP Bar */}
                        <div className="mt-2.5">
                          <div className="flex justify-between font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                            <span>SL {formatMt5Price(t.symbol, t.stopLoss)}</span>
                            <span>TP {formatMt5Price(t.symbol, t.takeProfit)}</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className={`h-full rounded-full transition-all ${
                                t.unrealizedPnlUsd >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {t.paramVersion ? <span>v{t.paramVersion}</span> : null}
                          {t.entrySession ? <span>· {MT5_SESSION_LABEL_TH[t.entrySession].split(' ')[0]}</span> : null}
                          {t.entryRegime ? <span>· {MT5_REGIME_LABEL_TH[t.entryRegime]}</span> : null}
                          {t.managementPolicy && t.managementPolicy !== 'SET_AND_FORGET' && (
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                              ·{' '}
                              {t.partialTpDone
                                ? `แบ่งปิด 50% (+$${(t.partialRealizedPnlUsd ?? 0).toFixed(2)})`
                                : t.beMovedAt
                                  ? 'กันทุนแล้ว'
                                  : MT5_MGMT_LABEL_TH[t.managementPolicy]}
                            </span>
                          )}
                          {(t.accruedSwapUsd ?? 0) !== 0 && (
                            <span
                              className={
                                (t.accruedSwapUsd ?? 0) >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              · Swap {fmtSignedUsd(t.accruedSwapUsd ?? 0)}
                            </span>
                          )}
                          {(t.maxFavorableR ?? 0) > 0 && (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              · MFE สูงสุด +{(t.maxFavorableR ?? 0).toFixed(2)}R
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {t.thesisTh}
                        </p>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {rightTab === 'EXPERIMENTS' && (
              <div data-testid="mt5-experiments-tab" className="space-y-3">
                {/* 0. Institutional Quant Validation Scorecard + Equity Curve + E-Ratio & MAE */}
                {desk?.quantMetrics && (
                  <div
                    data-testid="mt5-quant-metrics"
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          ตัวชี้วัดเชิงปริมาณระดับกองทุน (SQN · Deflated Sharpe · Monte Carlo · E-Ratio)
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {desk.quantMetrics.overfitNoteTh}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[10px] font-semibold ${
                          desk.quantMetrics.sampleAdequate
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        ตัวอย่าง {desk.quantMetrics.sampleCount} / {desk.quantMetrics.minSampleTarget} ไม้
                      </span>
                    </div>

                    <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                      <div className="rounded border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                        <div className="text-[10px] text-slate-500">Van Tharp SQN</div>
                        <div className="mt-0.5 font-bold text-slate-900 dark:text-slate-100">
                          {desk.quantMetrics.sqn != null ? desk.quantMetrics.sqn.toFixed(2) : '—'}
                        </div>
                        <div className="truncate text-[10px] text-indigo-600 dark:text-indigo-400">
                          {desk.quantMetrics.sqnGradeTh}
                        </div>
                      </div>
                      <div className="rounded border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                        <div className="text-[10px] text-slate-500">Deflated Sharpe (DSR)</div>
                        <div className="mt-0.5 font-bold text-slate-900 dark:text-slate-100">
                          {desk.quantMetrics.deflatedSharpeProbPct != null
                            ? `${desk.quantMetrics.deflatedSharpeProbPct.toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {desk.quantMetrics.trialsCount} trials
                        </div>
                      </div>
                      <div className="rounded border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                        <div className="text-[10px] text-slate-500">Sortino / Ulcer</div>
                        <div className="mt-0.5 font-bold text-slate-900 dark:text-slate-100">
                          {desk.quantMetrics.sortinoRatio != null ? desk.quantMetrics.sortinoRatio.toFixed(2) : '—'} /{' '}
                          {desk.quantMetrics.ulcerIndex.toFixed(2)}%
                        </div>
                        <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          Calmar {desk.quantMetrics.calmarRatio != null ? desk.quantMetrics.calmarRatio.toFixed(2) : '—'}
                        </div>
                      </div>
                      <div className="rounded border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                        <div className="text-[10px] text-slate-500">MC Risk of -20% DD</div>
                        <div
                          className={`mt-0.5 font-bold ${
                            (desk.quantMetrics.monteCarlo?.riskOf20PctDdPct ?? 0) > 10
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {desk.quantMetrics.monteCarlo
                            ? `${desk.quantMetrics.monteCarlo.riskOf20PctDdPct.toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          DD P95:{' '}
                          {desk.quantMetrics.monteCarlo
                            ? `-${desk.quantMetrics.monteCarlo.p95WorstDrawdownPct.toFixed(1)}%`
                            : 'รอตัวอย่าง'}
                        </div>
                      </div>
                    </div>

                    {/* Equity Curve Sparkline + E-Ratio Horizon Bar + MAE Winners vs Losers */}
                    <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-slate-200/80 pt-2.5 sm:grid-cols-2 dark:border-slate-800">
                      <div>
                        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          <span>เส้น Equity Curve พอร์ตซ้อม</span>
                          <span className="font-mono text-slate-400">
                            {(desk.state.equityHistory || []).length} จุดบันทึก
                          </span>
                        </div>
                        {(desk.state.equityHistory || []).length >= 2 ? (
                          <svg
                            viewBox="0 0 260 52"
                            className="mt-1 h-12 w-full rounded bg-white/80 dark:bg-slate-900/70"
                            role="img"
                            aria-label="กราฟเส้น Equity Curve"
                          >
                            <polyline
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              className={
                                (summary?.netReturnPct ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500'
                              }
                              points={buildEquitySparklinePoints(desk.state.equityHistory || [])}
                            />
                          </svg>
                        ) : (
                          <div className="mt-1 rounded border border-dashed border-slate-200 px-2 py-2.5 text-center text-[10px] text-slate-400 dark:border-slate-800">
                            กำลังสะสมจุด Equity Curve รายรอบ
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          Edge Ratio (MFE/MAE) ตามระยะเวลาถือ &amp; MAE ไม้ชนะ/แพ้
                        </div>
                        <div className="grid grid-cols-5 gap-1 font-mono text-[10px] tabular-nums">
                          {desk.quantMetrics.eRatioCurve.map((pt) => (
                            <div
                              key={pt.horizonLabel}
                              className="rounded border border-slate-200/80 bg-white px-1.5 py-1 text-center dark:border-slate-800 dark:bg-slate-900"
                            >
                              <div className="text-slate-400">{pt.horizonLabel}</div>
                              <div
                                className={`font-semibold ${
                                  pt.eRatio != null && pt.eRatio >= 1.2
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {pt.eRatio != null ? pt.eRatio.toFixed(2) : '—'}
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="text-[10px] leading-snug text-slate-600 dark:text-slate-400">
                          {desk.quantMetrics.maeDistribution.insightTh}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 0.5. Shadow A/B Canary Test & CUSUM Regime Drift Monitor */}
                <div
                  data-testid="mt5-shadow-canary-panel"
                  className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                    <span>กัน Overfit: Shadow A/B Canary (6 ไม้เทียบเงา) &amp; CUSUM Regime Drift</span>
                    <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                      Canary กำลังวิ่ง {(desk?.tuningStore?.activeCanaries || []).length} · จบแล้ว{' '}
                      {(desk?.tuningStore?.completedCanaries || []).length}
                    </span>
                  </div>

                  {(desk?.tuningStore?.activeCanaries || []).length > 0 ? (
                    <div className="mt-2 space-y-1.5">
                      {desk!.tuningStore!.activeCanaries!.map((c) => {
                        const candSum = c.pairs.reduce((acc, p) => acc + p.candidateR, 0);
                        const baseSum = c.pairs.reduce((acc, p) => acc + p.shadowBaselineR, 0);
                        return (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-indigo-200/80 bg-indigo-50/40 px-2.5 py-1.5 font-mono text-[10px] dark:border-indigo-900/60 dark:bg-indigo-950/25"
                          >
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {c.experimentNameTh}: v{c.baselineVersion} (เงา) vs v{c.candidateVersion} (จริง)
                            </span>
                            <span className="text-indigo-700 dark:text-indigo-300">
                              {c.pairs.length}/{c.targetPairedTrades} ไม้ · Live {candSum >= 0 ? '+' : ''}
                              {candSum.toFixed(2)}R vs Shadow {baseSum >= 0 ? '+' : ''}
                              {baseSum.toFixed(2)}R
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      ทุกครั้งที่มีการปรับจูนพารามิเตอร์ ระบบจะเปิด Shadow A/B Canary เปรียบเทียบ 6 ไม้จริงกับเงาเวอร์ชันเดิม และย้อนกลับอัตโนมัติทันทีหากเวอร์ชันใหม่แพ้
                    </p>
                  )}

                  {(desk?.tuningStore?.completedCanaries || []).length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {desk!.tuningStore!.completedCanaries!.slice(0, 3).map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-300"
                        >
                          <span className="truncate">{c.verdictTh}</span>
                          <span
                            className={`shrink-0 font-mono font-semibold ${
                              c.status === 'PROMOTED'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {c.status === 'PROMOTED' ? 'ผ่านเกณฑ์' : 'ย้อนกลับอัตโนมัติ'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(() => {
                    const driftAlerts = (desk?.cusumDriftAlerts || []).filter((a) => a.status !== 'STABLE');
                    return (
                      <div className="mt-2 border-t border-slate-100 pt-2 text-[10px] dark:border-slate-800">
                        {driftAlerts.length > 0 ? (
                          <div className="space-y-1">
                            {driftAlerts.map((a) => (
                              <div
                                key={a.experimentId}
                                className={`font-medium ${
                                  a.status === 'DRIFT_CRITICAL'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                ⚠ {a.experimentId}: {a.noteTh}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-emerald-700 dark:text-emerald-400">
                            ✓ CUSUM Regime Drift ปกติทุกแกน (ยังไม่พบอาการกลยุทธ์เสื่อมเฉียบพลัน)
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* 1. Adaptive AI Parameter Tuning & Early-Exit Leak Detector Panel */}
                <div
                  data-testid="mt5-adaptive-tuning-panel"
                  className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/25"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                        ระบบปรับจูนทีละนิดอัตโนมัติ (แยก &ldquo;แนวคิดถูกแต่ปิดกำไรเร็ว/SL แคบ&rdquo; ออกจาก &ldquo;แนวคิดแพ้&rdquo;)
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        หลังปิดไม้ทุกครั้ง ระบบติดตามราคาต่อ 24 ชม. เพื่อวัดกำไรทิ้งบนโต๊ะ (Left on Table) และ SL โดนสะบัด แล้วค่อยๆ ขยับพารามิเตอร์ทีละน้อย (ไม่ปรับกลุ่มควบคุม Baseline)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleAutoTune()}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                          desk?.tuningStore?.autoTuneEnabled ?? true
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        Auto-Tune: {(desk?.tuningStore?.autoTuneEnabled ?? true) ? 'เปิด' : 'ปิด'}
                      </button>
                      <button
                        type="button"
                        disabled={scanningTuning}
                        onClick={() => void handleScanTuningNow()}
                        className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                      >
                        <RefreshCw className={`h-3 w-3 ${scanningTuning ? 'animate-spin' : ''}`} />
                        {scanningTuning ? 'กำลังสแกน...' : 'สแกนหาจุดปิดไม้ไว/SL แคบ'}
                      </button>
                    </div>
                  </div>

                  {/* Pending Proposals Queue */}
                  {(desk?.tuningStore?.pendingProposals || []).length > 0 && (
                    <div className="mt-2.5 space-y-2 border-t border-indigo-200/70 pt-2.5 dark:border-indigo-900/50">
                      <div className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                        ข้อเสนอปรับพารามิเตอร์รออนุมัติ ({desk!.tuningStore!.pendingProposals.length})
                      </div>
                      {desk!.tuningStore!.pendingProposals.map((prop) => (
                        <div
                          key={prop.id}
                          className="rounded-md border border-indigo-200 bg-white p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {prop.experimentNameTh} ·{' '}
                              <span className="font-mono text-indigo-600 dark:text-indigo-400">
                                {prop.deltaSummaryTh}
                              </span>
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {prop.source === 'GEMINI_AI' ? 'Gemini AI' : 'Execution Leak Detector'}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600 dark:text-slate-300">{prop.rationaleTh}</p>
                          <div className="mt-2 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={tuningActionId === prop.id}
                              onClick={() => void handleApplyTuningProposal(prop.id)}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              อนุมัติปรับ (v{prop.proposedParams.version})
                            </button>
                            <button
                              type="button"
                              disabled={tuningActionId === prop.id}
                              onClick={() => void handleRejectTuningProposal(prop.id)}
                              className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            >
                              ข้าม
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Tuning Version History with 1-Click Rollback */}
                  {(desk?.tuningStore?.history || []).length > 0 && (
                    <div className="mt-2.5 space-y-1.5 border-t border-indigo-200/70 pt-2 dark:border-indigo-900/50">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        ประวัติการปรับพารามิเตอร์ล่าสุด (ย้อนกลับได้ทุกขั้น)
                      </div>
                      {desk!.tuningStore!.history.slice(0, 4).map((h) => (
                        <div
                          key={h.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-[10px] dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {h.experimentNameTh} v{h.nextParams.version}
                            </span>{' '}
                            <span className="font-mono text-indigo-600 dark:text-indigo-400">
                              ({h.deltaSummaryTh})
                            </span>
                            {h.rolledBackUtc && (
                              <span className="ml-1.5 font-mono text-amber-600">[ย้อนกลับแล้ว]</span>
                            )}
                          </div>
                          {!h.rolledBackUtc && (
                            <button
                              type="button"
                              disabled={tuningActionId === h.id}
                              onClick={() => void handleRollbackTuning(h.id)}
                              className="shrink-0 font-medium text-rose-600 hover:underline dark:text-rose-400"
                            >
                              ย้อนกลับ
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. Correlation Exposure Guard + Session & Regime Edge Breakdown */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {/* Correlation Guard Meter */}
                  <div
                    data-testid="mt5-correlation-guard"
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      <span>กันความเสี่ยงซ้อนทิศ (Correlation Cap)</span>
                      <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                        เพดาน {(desk?.correlationExposure?.maxClusterRiskPct ?? 3.0).toFixed(1)}%/กลุ่ม
                      </span>
                    </div>
                    <div className="mt-2 space-y-1.5 font-mono text-[10px] tabular-nums">
                      {(desk?.correlationExposure?.clusters || []).map((c) => {
                        const pct = Math.min(100, (c.riskPct / Math.max(0.1, c.maxCapPct)) * 100);
                        return (
                          <div key={c.cluster}>
                            <div className="flex items-center justify-between">
                              <span className="text-slate-600 dark:text-slate-300">
                                {c.cluster} ({c.symbols.length})
                              </span>
                              <span
                                className={
                                  c.exceedsCap
                                    ? 'font-bold text-rose-600 dark:text-rose-400'
                                    : 'text-slate-700 dark:text-slate-200'
                                }
                              >
                                {c.riskPct.toFixed(2)}% / {c.maxCapPct.toFixed(1)}%
                              </span>
                            </div>
                            <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                              <div
                                className={`h-full rounded-full ${c.exceedsCap ? 'bg-rose-500' : 'bg-indigo-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Session & Regime Breakdown */}
                  <div
                    data-testid="mt5-session-regime-breakdown"
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      แยกผลตามช่วงเวลาตลาด (Session) &amp; สภาวะ (Regime)
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5 font-mono text-[10px] tabular-nums">
                      {(desk?.sessionBreakdown || []).map((s) => (
                        <div
                          key={s.key}
                          className="rounded border border-slate-200/80 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="truncate text-slate-500">{s.key}</div>
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            เปิด {s.openCount} · ปิด {s.closedCount} ({s.avgRMultiple >= 0 ? '+' : ''}
                            {s.avgRMultiple}R)
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {(desk?.regimeBreakdown || []).map((r) => (
                        <span key={r.key}>
                          {r.key}: {r.openCount}/{r.closedCount}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 3. All 10 Institutional Trading Experiments Cards */}
                {(desk?.experimentsLeaderboard || []).map((exp) => (
                  <div
                    key={exp.experimentId}
                    className={`rounded-lg border p-3.5 ${
                      exp.isBaseline
                        ? 'border-amber-300/80 bg-amber-50/20 dark:border-amber-800/70 dark:bg-amber-950/15'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {exp.shortNameTh}
                          </span>
                          <span className="font-mono text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                            v{exp.activeParams?.version ?? 1}
                          </span>
                          <span className="text-[11px] text-slate-400">· {exp.pillarTh}</span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                          {exp.hypothesisTh}
                        </p>
                      </div>
                      <div className="text-right">
                        <span
                          className={`block shrink-0 font-mono text-[11px] font-semibold ${
                            exp.isBaseline
                              ? 'text-amber-700 dark:text-amber-400'
                              : exp.verdict === 'PROMISING'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : exp.verdict === 'WEAK'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          {exp.isBaseline
                            ? 'กลุ่มควบคุม (Baseline)'
                            : exp.verdict === 'PROMISING'
                              ? 'ได้เปรียบ'
                              : exp.verdict === 'WEAK'
                                ? 'ต้องปรับจูน'
                                : 'กำลังเก็บสถิติ'}
                        </span>
                        {exp.alphaVsBaselineR != null && (
                          <span
                            className={`font-mono text-[10px] font-semibold ${
                              exp.alphaVsBaselineR >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            Alpha {exp.alphaVsBaselineR >= 0 ? '+' : ''}
                            {exp.alphaVsBaselineR.toFixed(2)}R vs Baseline
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      <span>SL {exp.activeParams?.slAtrMult ?? 1}×ATR</span>
                      <span>· เป้า TP 1:{exp.targetRr.toFixed(2)}</span>
                      {exp.managementPolicy === 'BE_AND_TRAIL' && (
                        <span>
                          · กันทุน +{exp.activeParams?.beTriggerR ?? 1}R / Trail +{exp.activeParams?.trailTriggerR ?? 1.8}R
                        </span>
                      )}
                      {exp.managementPolicy === 'PARTIAL_TP_CHANDELIER' && (
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          · แบ่งปิด 50% ที่ +1.25R + Chandelier 2×ATR Trail
                        </span>
                      )}
                      {exp.managementPolicy === 'TIME_STOP_48H' && (
                        <span>· Time-Stop {exp.activeParams?.timeStopHours ?? 48}h</span>
                      )}
                      {exp.avgLeftOnTableR > 0 && (
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          · กำไรทิ้งบนโต๊ะ +{exp.avgLeftOnTableR.toFixed(2)}R
                        </span>
                      )}
                      {exp.slSweptCount > 0 && (
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          · กวาด SL แล้ววิ่งต่อ {exp.slSweptCount}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 grid grid-cols-4 gap-2 border-t border-slate-100 pt-2 font-mono text-[11px] tabular-nums dark:border-slate-800">
                      <div>
                        <div className="text-[10px] text-slate-400">เปิด / ปิด</div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {exp.openCount} / {exp.closedCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Win Rate</div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {exp.closedCount > 0 ? `${exp.winRatePct.toFixed(0)}%` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Avg R / เป้า</div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {exp.closedCount > 0
                            ? `${exp.avgRMultiple >= 0 ? '+' : ''}${exp.avgRMultiple.toFixed(2)}R`
                            : `1:${exp.targetRr.toFixed(1)}`}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">PnL จริง / ลอย</div>
                        <div
                          className={`font-semibold ${
                            exp.netPnlUsd + exp.unrealizedPnlUsd >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtSignedUsd(exp.closedCount > 0 ? exp.netPnlUsd : exp.unrealizedPnlUsd)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {rightTab === 'AI_REPORTS' && (
              <div data-testid="mt5-ai-reports-tab" className="space-y-3">
                {/* Free-Tier Gemini Autonomous Research Status Card (NO API KEY INPUT) */}
                <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                        <Bot className="h-3.5 w-3.5" />
                        นักวิจัย Gemini อัตโนมัติ (เรียงจากรุ่นแรงสุดเสมอ · สลับชั่วคราวเฉพาะตอนติดพัก)
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        รุ่นแรงสุดที่จะยิงรอบถัดไป: {researchStatus?.primaryNextModel || 'gemini-helium'} · ไม่ค้างรุ่นสำรอง (หายพักแล้วดีดกลับรุ่นแรงสุดทันที)
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        โควต้าวันนี้ {researchStatus?.quota.callsToday ?? 0}/{researchStatus?.quota.dailyCap ?? 36} รอบ · อัตโนมัติทุก{' '}
                        {researchStatus?.quota.autoIntervalMinutes ?? 30} นาที + สรุปเจาะลึก 7 วัน / 1 เดือน / 2 เดือนอัตโนมัติ
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={probingKey}
                        onClick={() => void handleProbeGeminiKey()}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <RefreshCw className={`h-3 w-3 ${probingKey ? 'animate-spin' : ''}`} />
                        {probingKey ? 'กำลังสแกน...' : 'สแกนรุ่นฟรีของคีย์'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleAutoAiReport()}
                        className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition ${
                          researchStatus?.autoReportEnabled ?? true
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        รันออโต้: {(researchStatus?.autoReportEnabled ?? true) ? 'เปิด' : 'ปิด'}
                      </button>
                      <button
                        type="button"
                        disabled={runningAiReport}
                        onClick={() => void handleRunAiReportNow('CYCLE_30M')}
                        className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                      >
                        <Sparkles className={`h-3 w-3 ${runningAiReport && runningHorizon === 'CYCLE_30M' ? 'animate-spin' : ''}`} />
                        {runningAiReport && runningHorizon === 'CYCLE_30M' ? 'กำลังวิเคราะห์...' : 'สรุปรอบสดตอนนี้'}
                      </button>
                    </div>
                  </div>

                  {/* Periodic Multi-Horizon Zero-Drift Rollup Audits (7D / 30D / 60D) */}
                  <div
                    data-testid="mt5-periodic-rollups"
                    className="mt-3 grid grid-cols-1 gap-2 border-t border-indigo-200/70 pt-2.5 sm:grid-cols-3 dark:border-indigo-900/50"
                  >
                    {(researchStatus?.rollupSchedules || [
                      { horizon: 'WEEKLY_7D' as const, labelTh: 'สรุปรายสัปดาห์ (7 วัน)', windowDays: 7, lastRunUtc: null, nextDueUtc: '', isDueNow: false, archivedCount: 0 },
                      { horizon: 'MONTHLY_30D' as const, labelTh: 'สรุปราย 1 เดือน (30 วัน)', windowDays: 30, lastRunUtc: null, nextDueUtc: '', isDueNow: false, archivedCount: 0 },
                      { horizon: 'BIMONTHLY_60D' as const, labelTh: 'สรุปราย 2 เดือน (60 วัน)', windowDays: 60, lastRunUtc: null, nextDueUtc: '', isDueNow: false, archivedCount: 0 },
                    ]).map((sched) => (
                      <div
                        key={sched.horizon}
                        className="flex flex-col justify-between gap-1.5 rounded-md border border-indigo-200/80 bg-white/90 p-2.5 dark:border-slate-800 dark:bg-slate-950/70"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                              {sched.windowDays === 7 ? 'รายสัปดาห์ (7 วัน)' : sched.windowDays === 30 ? 'ราย 1 เดือน (30 วัน)' : 'ราย 2 เดือน (60 วัน)'}
                            </span>
                            <span className="font-mono text-[10px] text-indigo-600 tabular-nums dark:text-indigo-400">
                              เก็บแล้ว {sched.archivedCount} ฉบับ
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {sched.lastRunUtc ? `ล่าสุด: ${formatThaiDateTime(sched.lastRunUtc)}` : 'คำนวณตรงจากฐานข้อมูลดิบ (ไม่คลาดเคลื่อน)'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={runningAiReport}
                          onClick={() => void handleRunAiReportNow(sched.horizon)}
                          className="w-full rounded border border-indigo-300 bg-indigo-50/70 px-2 py-1 text-[11px] font-medium text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
                        >
                          {runningAiReport && runningHorizon === sched.horizon
                            ? 'กำลังสรุปเจาะลึก...'
                            : `สรุปเจาะลึก ${sched.windowDays} วันตอนนี้`}
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Verified Free-Tier Strongest-First Ladder */}
                  <div
                    data-testid="mt5-free-model-pool"
                    className="mt-3 grid grid-cols-1 gap-1.5 border-t border-indigo-200/70 pt-2.5 sm:grid-cols-2 dark:border-indigo-900/50"
                  >
                    {(researchStatus?.modelPoolStatus || []).map((item, idx) => (
                      <div
                        key={item.model}
                        className="flex items-center justify-between gap-2 rounded border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="min-w-0 truncate">
                          <span className="mr-1.5 font-mono text-[10px] text-slate-400">#{item.rank || idx + 1}</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                            {item.model}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[10px] font-medium ${
                            item.state === 'PRIMARY_NEXT'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : item.state === 'READY'
                              ? 'text-slate-500 dark:text-slate-400'
                              : item.state === 'COOLDOWN_429'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {item.state === 'PRIMARY_NEXT'
                            ? 'ยิงก่อน (แรงสุด)'
                            : item.state === 'READY'
                            ? 'สำรองชั่วคราว'
                            : item.state === 'COOLDOWN_429'
                            ? `พัก 429 (${item.cooldownRemainingMin}น.)`
                            : `ข้าม ${item.cooldownRemainingMin}น.`}
                        </span>
                      </div>
                    ))}
                  </div>

                  {!researchStatus?.keyConfigured && (
                    <div className="mt-3 rounded-md border border-amber-300/80 bg-amber-50/90 p-2.5 text-xs leading-relaxed text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                      <strong>ยังไม่ได้ใส่คีย์ฟรี GEMINI_API_KEY:</strong> นำ API Key ฟรีจาก Google AI Studio ไปเพิ่มที่{' '}
                      <span className="font-mono font-semibold">Settings &gt; Secrets</span> ชื่อ{' '}
                      <span className="font-mono font-semibold">GEMINI_API_KEY</span> — ไม่ต้องใส่ในหน้าเว็บ หลังเพิ่มแล้วกด &ldquo;สแกนรุ่นฟรีของคีย์&rdquo; ระบบจะยิงจากรุ่นแรงสุดลงไปและเก็บสรุปรายสัปดาห์/ราย 1 เดือน/ราย 2 เดือนให้อัตโนมัติ
                    </div>
                  )}

                  {researchStatus?.quota.lastErrorTh && researchStatus.keyConfigured && (
                    <div className="mt-2.5 rounded-md border border-rose-200 bg-rose-50/80 p-2 text-[11px] text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
                      สถานะล่าสุด: {researchStatus.quota.lastErrorTh}
                    </div>
                  )}
                </div>

                {/* Archive Filter Bar */}
                {(researchReports.length > 0 || researchRollups.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setReportFilter('ALL')}
                      className={`rounded-md border px-2.5 py-1 font-medium transition ${
                        reportFilter === 'ALL'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                          : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
                      }`}
                    >
                      ทั้งหมด ({researchRollups.length + researchReports.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportFilter('ROLLUPS')}
                      className={`rounded-md border px-2.5 py-1 font-medium transition ${
                        reportFilter === 'ROLLUPS'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                          : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
                      }`}
                    >
                      แฟ้มสรุป 7 วัน / 1 เดือน / 2 เดือน ({researchRollups.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportFilter('CYCLES')}
                      className={`rounded-md border px-2.5 py-1 font-medium transition ${
                        reportFilter === 'CYCLES'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                          : 'border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-400'
                      }`}
                    >
                      สรุปรอบสด 30 นาที ({researchReports.length})
                    </button>
                  </div>
                )}

                {(() => {
                  const visibleReports =
                    reportFilter === 'ROLLUPS'
                      ? researchRollups
                      : reportFilter === 'CYCLES'
                      ? researchReports
                      : [...researchRollups, ...researchReports].sort(
                          (a, b) => Date.parse(b.generatedUtc) - Date.parse(a.generatedUtc),
                        );
                  if (visibleReports.length === 0) {
                    return (
                      <div className="rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        ยังไม่มีรายงานวิจัยจาก Gemini ในแฟ้ม — เมื่อใส่ <span className="font-mono">GEMINI_API_KEY</span> ใน Settings &gt; Secrets ระบบจะเก็บทั้งสรุปรอบสดทุก 30 นาที และแฟ้มสรุปเจาะลึก Ground-Truth รายสัปดาห์ (7 วัน), ราย 1 เดือน (30 วัน) และราย 2 เดือน (60 วัน) แยกถาวรไม่ให้ทับกันและไม่ให้ค่าคลาดเคลื่อน
                      </div>
                    );
                  }
                  return visibleReports.map((rep) => {
                    const isRollup = rep.horizon && rep.horizon !== 'CYCLE_30M';
                    const audit = rep.groundTruthAudit;
                    return (
                      <article
                        key={rep.id}
                        className={`rounded-lg border p-3.5 ${
                          isRollup
                            ? 'border-indigo-300/80 bg-indigo-50/20 dark:border-indigo-800/80 dark:bg-indigo-950/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                            {MT5_HORIZON_LABEL_TH[rep.horizon || 'CYCLE_30M']} · {rep.modelUsed} ·{' '}
                            {rep.trigger === 'AUTO_DAEMON' ? 'อัตโนมัติ' : 'กดสั่งเอง'}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {formatThaiDateTime(rep.generatedUtc)} · Equity ${rep.ledgerSnapshot.equityUsd.toFixed(0)}
                          </span>
                        </div>
                        <h3 className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {rep.headlineTh}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {rep.executiveSummaryTh}
                        </p>

                        {audit && (
                          <div className="mt-2 grid grid-cols-2 gap-1.5 rounded border border-slate-200/80 bg-slate-50/80 p-2 font-mono text-[10px] tabular-nums sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/70">
                            <div>
                              <span className="text-slate-400">Ground-Truth ({audit.windowDays}D): </span>
                              <strong className="text-slate-800 dark:text-slate-100">{audit.closedCount} ไม้</strong>
                            </div>
                            <div>
                              <span className="text-slate-400">WR / Avg R: </span>
                              <strong className="text-slate-800 dark:text-slate-100">
                                {audit.winRatePct}% / {audit.avgRMultiple}R
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-400">Net PnL: </span>
                              <strong className={audit.netPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {fmtSignedUsd(audit.netPnlUsd)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-slate-400">PF / SLไว: </span>
                              <strong className="text-slate-800 dark:text-slate-100">
                                {audit.profitFactor ?? 'N/A'} / {audit.fastSlCount}
                              </strong>
                            </div>
                          </div>
                        )}

                        {rep.detailedAuditTh && (
                          <div className="mt-2 whitespace-pre-line rounded border border-slate-200/70 bg-white/70 p-2.5 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
                            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                              รายละเอียดตรวจทานค่าจริง (Zero-Drift Audit)
                            </div>
                            {rep.detailedAuditTh}
                          </div>
                        )}

                        {(rep.continuityVsPriorTh || rep.regimeShiftNotesTh) && (
                          <div className="mt-2 grid grid-cols-1 gap-2 border-t border-slate-100 pt-2 text-[11px] sm:grid-cols-2 dark:border-slate-800">
                            {rep.continuityVsPriorTh && (
                              <div className="text-slate-700 dark:text-slate-300">
                                <strong>เทียบกับรอบก่อนหน้า:</strong> {rep.continuityVsPriorTh}
                              </div>
                            )}
                            {rep.regimeShiftNotesTh && (
                              <div className="text-slate-700 dark:text-slate-300">
                                <strong>สภาวะตลาด/Regime:</strong> {rep.regimeShiftNotesTh}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="mt-2 grid grid-cols-1 gap-2 border-t border-slate-100 pt-2 text-[11px] sm:grid-cols-2 dark:border-slate-800">
                          <div className="text-emerald-700 dark:text-emerald-400">
                            <strong>แกนที่เด่น:</strong> {rep.bestExperimentTh}
                          </div>
                          <div className="text-rose-700 dark:text-rose-400">
                            <strong>จุดอ่อน/ต้องระวัง:</strong> {rep.worstExperimentTh}
                          </div>
                        </div>
                        {rep.parameterTweaksTh.length > 0 && (
                          <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                            {rep.parameterTweaksTh.slice(0, 4).map((tw, i) => (
                              <li key={i}>• ปรับจูนต่อ: {tw}</li>
                            ))}
                          </ul>
                        )}
                        {rep.topWatchlistCalls.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
                            {rep.topWatchlistCalls.slice(0, 3).map((c, i) => (
                              <div
                                key={i}
                                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                              >
                                <strong className="font-mono text-slate-900 dark:text-slate-100">
                                  {c.action} {c.symbol}
                                </strong>
                                <span className="ml-1 text-slate-600 dark:text-slate-300">— {c.thesisTh}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  });
                })()}
              </div>
            )}

            {rightTab === 'HISTORY' && (
              <div className="space-y-3">
                {/* Self-Learning Reflection Box fed directly to Gemini Drive Dossier */}
                <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/50 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                    <BookOpen className="h-3.5 w-3.5" />
                    บทเรียนที่หลังบ้านสรุปส่งเข้าแฟ้ม Gemini อัตโนมัติ
                  </div>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {(summary?.topLessonsTh || []).slice(0, 4).map((lesson, idx) => (
                      <li key={idx} className="flex gap-1.5">
                        <span className="text-indigo-500">•</span>
                        <span>{lesson}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {closedTickets.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีไม้ที่ปิดจบ — เมื่อราคาสดชน SL หรือ TP หลังบ้านจะตัดบัญชีและบันทึกบทเรียนที่นี่ทันที
                  </p>
                ) : (
                  closedTickets.slice(0, 12).map((t) => (
                    <div
                      key={t.id}
                      className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {t.side} {t.symbol}
                          </span>
                          <span
                            className={`font-semibold ${
                              t.status === 'HIT_TP'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : t.status === 'HIT_SL'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {t.status}
                          </span>
                          <span className="text-slate-400">
                            {t.closedAt ? formatThaiDateTime(t.closedAt) : ''}
                          </span>
                        </div>
                        <div
                          className={`font-mono text-xs font-bold tabular-nums ${
                            (t.realizedPnlUsd ?? 0) >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtSignedUsd(t.realizedPnlUsd ?? 0)} ({(t.rMultiple ?? 0) >= 0 ? '+' : ''}
                          {(t.rMultiple ?? 0).toFixed(2)}R)
                        </div>
                      </div>
                      {((t.leftOnTableR ?? 0) >= 0.35 ||
                        t.slSweptThenRan ||
                        t.entrySession ||
                        (t.accruedSwapUsd ?? 0) !== 0 ||
                        t.partialTpDone) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {t.entrySession && <span>{t.entrySession}</span>}
                          {t.entryRegime && <span>· {t.entryRegime}</span>}
                          {t.partialTpDone && (
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                              · แบ่งปิด 50% (+${(t.partialRealizedPnlUsd ?? 0).toFixed(2)})
                            </span>
                          )}
                          {(t.accruedSwapUsd ?? 0) !== 0 && (
                            <span>· Swap {fmtSignedUsd(t.accruedSwapUsd ?? 0)}</span>
                          )}
                          {(t.leftOnTableR ?? 0) >= 0.35 && (
                            <span className="font-semibold text-amber-600 dark:text-amber-400">
                              · หลังปิดวิ่งต่อถึง +{(t.postCloseMaxR ?? 0).toFixed(2)}R (ทิ้งบนโต๊ะ +{(t.leftOnTableR ?? 0).toFixed(2)}R)
                            </span>
                          )}
                          {t.slSweptThenRan && (
                            <span className="font-semibold text-rose-600 dark:text-rose-400">
                              · โดนกวาด SL แล้ววิ่งถูกทาง!
                            </span>
                          )}
                        </div>
                      )}
                      {t.lessonTh && (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {t.lessonTh}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 4. Verified Zero-Key Live Intelligence Strip (FRED · PAXG 1H/Orderflow/Basis · Red-Folder Calendar · ECB FX / RSS / SEC EDGAR) */}
      {desk?.zeroKeyIntel && (
        <section
          data-testid="mt5-zero-key-intel"
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ฟีดข้อมูลสดไร้คีย์ (FRED · ทอง 1H/Orderflow · ปฏิทินข่าวแดง · ECB FX &amp; EDGAR)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                ดึงตรงจากแหล่งทางการฟรีโดยไม่ใช้ API Key — เชื่อมเข้าตัวกรอง MT5 และแฟ้ม Google Drive ให้ Gemini อ่านอัตโนมัติ
              </p>
            </div>
            <div className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
              เชื่อมต่อแล้ว {desk.zeroKeyIntel.sourcesOk.length} แหล่ง ({desk.zeroKeyIntel.sourcesOk.join(' · ') || 'กำลังโหลด'})
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {/* Col 1: FRED Macro Regime Gate */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>มหภาค FRED (ตัวคุมทอง/USD)</span>
                <span
                  className={`font-mono text-[11px] ${
                    desk.zeroKeyIntel.fred.goldMacroBias === 'TAILWIND'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : desk.zeroKeyIntel.fred.goldMacroBias === 'HEADWIND'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {desk.zeroKeyIntel.fred.goldMacroBias === 'TAILWIND'
                    ? 'หนุนทอง'
                    : desk.zeroKeyIntel.fred.goldMacroBias === 'HEADWIND'
                      ? 'กดดันทอง'
                      : 'สมดุล'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">DFII10 (Real 10Y)</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {desk.zeroKeyIntel.fred.dfii10 ? `${desk.zeroKeyIntel.fred.dfii10.latestValue.toFixed(2)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">DGS10 (US 10Y)</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {desk.zeroKeyIntel.fred.dgs10 ? `${desk.zeroKeyIntel.fred.dgs10.latestValue.toFixed(2)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">2s10s Curve</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {desk.zeroKeyIntel.fred.yieldCurve2s10s != null
                      ? `${desk.zeroKeyIntel.fred.yieldCurve2s10s >= 0 ? '+' : ''}${desk.zeroKeyIntel.fred.yieldCurve2s10s.toFixed(2)}%`
                      : desk.zeroKeyIntel.fred.dtwexbgs
                        ? desk.zeroKeyIntel.fred.dtwexbgs.latestValue.toFixed(2)
                        : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">HY Credit OAS</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {desk.zeroKeyIntel.fred.hySpread
                      ? `${desk.zeroKeyIntel.fred.hySpread.latestValue.toFixed(2)}%`
                      : desk.zeroKeyIntel.fred.cpiaucns?.yoyPct != null
                        ? `${desk.zeroKeyIntel.fred.cpiaucns.yoyPct.toFixed(2)}%`
                        : '—'}
                  </div>
                </div>
              </div>
              {desk.zeroKeyIntel.fred.creditStressLabelTh && (
                <div className="pt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {desk.zeroKeyIntel.fred.creditStressLabelTh}
                </div>
              )}
            </div>

            {/* Col 2: PAXG 1H Gold Structure, Orderflow & Basis vs GC=F */}
            <div className="space-y-1.5 border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>ทอง 1H &amp; Orderflow (PAXG)</span>
                {desk.zeroKeyIntel.paxgGold && (
                  <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                    ATR1H ${desk.zeroKeyIntel.paxgGold.atr1hUsd.toFixed(1)}
                  </span>
                )}
              </div>
              {desk.zeroKeyIntel.paxgGold ? (
                <div className="space-y-1 text-xs">
                  <div className="font-medium text-slate-700 dark:text-slate-200">
                    {desk.zeroKeyIntel.paxgGold.intradayTrendTh}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                    {desk.zeroKeyIntel.paxgGold.flowLabelTh} · 24H ${desk.zeroKeyIntel.paxgGold.low24h.toFixed(0)}–${desk.zeroKeyIntel.paxgGold.high24h.toFixed(0)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    Basis vs GC=F:{' '}
                    <span
                      className={
                        Math.abs(desk.zeroKeyIntel.paxgGold.basisPct ?? 0) >= 0.65
                          ? 'font-semibold text-amber-600 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      {desk.zeroKeyIntel.paxgGold.basisUsd != null
                        ? `${desk.zeroKeyIntel.paxgGold.basisUsd >= 0 ? '+' : ''}$${desk.zeroKeyIntel.paxgGold.basisUsd.toFixed(2)} (${desk.zeroKeyIntel.paxgGold.basisPct}%)`
                        : '—'}
                    </span>
                    {desk.zeroKeyIntel.paxgGold.xautKrakenPrice
                      ? ` · XAUT $${desk.zeroKeyIntel.paxgGold.xautKrakenPrice.toFixed(1)}`
                      : ''}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">กำลังดึงแท่ง 1H PAXGUSDT และ aggTrades...</p>
              )}
            </div>

            {/* Col 3: Red-Folder Economic Calendar Blackout */}
            <div className="space-y-1.5 border-t border-slate-200 pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>ปฏิทินข่าวแดง (Blackout)</span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    desk.zeroKeyIntel.calendar.blackoutActive
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {desk.zeroKeyIntel.calendar.blackoutActive ? 'ล็อกห้ามเข้า!' : 'ปลอดภัย'}
                </span>
              </div>
              {desk.zeroKeyIntel.calendar.blackoutActive ? (
                <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                  {desk.zeroKeyIntel.calendar.blackoutReasonTh}
                </p>
              ) : desk.zeroKeyIntel.calendar.upcomingHighImpact.length > 0 ? (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {desk.zeroKeyIntel.calendar.upcomingHighImpact.slice(0, 3).map((ev, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <strong className="font-mono text-slate-800 dark:text-slate-200">[{ev.country}]</strong> {ev.title}
                      </span>
                      <span className="shrink-0 font-mono text-slate-400 tabular-nums">
                        {(ev.minutesUntil / 60).toFixed(1)} ชม.
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ไม่มีข่าวแดงระดับ High ของ USD/EUR/GBP/JPY ใน 72 ชม. ข้างหน้า
                </p>
              )}
            </div>

            {/* Col 4: Frankfurter ECB FX Reference + Latest RSS / SEC EDGAR */}
            <div className="space-y-1.5 border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>ECB FX · RSS · SEC EDGAR</span>
                {desk.zeroKeyIntel.fxReference?.USDTHB && (
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    ฿{desk.zeroKeyIntel.fxReference.USDTHB.toFixed(2)}/$
                  </span>
                )}
              </div>
              {desk.zeroKeyIntel.headlines.length > 0 ? (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {desk.zeroKeyIntel.headlines.slice(0, 2).map((h, i) => (
                    <li key={i} className="truncate" title={h.title}>
                      <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">[{h.source}]</span>{' '}
                      {h.title}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">รอหัวข้อข่าว RSS/GDELT</p>
              )}
              {desk.zeroKeyIntel.secFilings.length > 0 && (
                <div className="pt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  SEC:{' '}
                  {desk.zeroKeyIntel.secFilings
                    .slice(0, 3)
                    .map((f) => `${f.symbol} ${f.form}`)
                    .join(' · ')}
                </div>
              )}
            </div>
          </div>

          {/* Institutional Positioning Row: Crypto Futures Derivatives & CFTC COT Weekly */}
          {(desk.zeroKeyIntel.cryptoDerivatives || desk.zeroKeyIntel.cftcCot) && (
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-3.5 md:grid-cols-2 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <span>อนุพันธ์คริปโตไร้คีย์ (Funding · OI · Long/Short)</span>
                  <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                    {desk.zeroKeyIntel.cryptoDerivatives?.items[0]?.source || 'Futures'}
                  </span>
                </div>
                {desk.zeroKeyIntel.cryptoDerivatives && desk.zeroKeyIntel.cryptoDerivatives.items.length > 0 ? (
                  <div className="space-y-0.5 font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {desk.zeroKeyIntel.cryptoDerivatives.items.map((item) => (
                        <span key={item.symbol}>
                          {item.symbol.replace('USDT', '')} Fund{' '}
                          {item.fundingRatePct >= 0 ? '+' : ''}
                          {item.fundingRatePct.toFixed(4)}%
                          {item.longShortRatio != null ? ` (L/S ${item.longShortRatio.toFixed(2)})` : ''}
                        </span>
                      ))}
                    </div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                      {desk.zeroKeyIntel.cryptoDerivatives.summaryTh}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">รอฟีด Funding Rate / Open Interest...</p>
                )}
              </div>

              <div className="space-y-1 border-t border-slate-200 pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <span>CFTC COT รายสัปดาห์ (สถานะกองทุนรายใหญ่)</span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {desk.zeroKeyIntel.cftcCot?.reportDate || 'Weekly'}
                  </span>
                </div>
                {desk.zeroKeyIntel.cftcCot && desk.zeroKeyIntel.cftcCot.markets.length > 0 ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                    {desk.zeroKeyIntel.cftcCot.markets.map((m) => (
                      <span
                        key={m.marketKey}
                        className={
                          m.bias === 'NET_LONG'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : m.bias === 'NET_SHORT'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {m.marketKey}: {m.netPctOfOi >= 0 ? '+' : ''}
                        {m.netPctOfOi.toFixed(1)}% OI
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">กำลังซิงก์รายงาน CFTC COT ฟรีประจำสัปดาห์...</p>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
