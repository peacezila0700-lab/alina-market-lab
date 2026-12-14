import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  BotLeaderboardRaw,
  BotSquadModeStats,
  BotSquadRaw,
  DisplayCurrency,
  LiveBotsSummaryData,
  SquadHorizonMetrics,
} from '../lib/apiClient';
import { fetchSquadHorizons, formatBotName, formatCurrencyFromThb } from '../lib/apiClient';

interface BotSquadsPanelProps {
  botsSummary: LiveBotsSummaryData | null;
  currency?: DisplayCurrency;
  usdThb?: number;
  onInspectBot?: (botId: string, tf: 'short_h1' | 'long_d1', asset?: string) => void;
}

type SquadTf = 'short_h1' | 'long_d1';
type TierFilter = 'all' | 'base' | 'elite';
type ModeView = 'best' | 'vote' | 'split';
type SquadSort = 'honest_win' | 'worst_loss' | 'worst_dd' | 'failed_fee';

function fmtSignedPct(v?: number | null): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function fmtMoney(v: number | null | undefined, currency: DisplayCurrency, usdThb: number): string {
  if (v === undefined || v === null || !Number.isFinite(Number(v))) return '—';
  return formatCurrencyFromThb(Number(v), currency, usdThb, 0);
}

function getSquadModeStats(sq: BotSquadRaw, modeView: ModeView): {
  modeKey: 'vote' | 'split';
  labelTh: string;
  stats: BotSquadModeStats;
} {
  if (modeView === 'vote') {
    return { modeKey: 'vote', labelTh: 'โหวตรวม (Vote)', stats: sq.vote || {} };
  }
  if (modeView === 'split') {
    return { modeKey: 'split', labelTh: 'แบ่งเงินแยกถือ (Split)', stats: sq.split || {} };
  }
  const bestIsSplit = sq.best_mode === 'split';
  return {
    modeKey: bestIsSplit ? 'split' : 'vote',
    labelTh: bestIsSplit ? 'แบ่งเงินแยกถือ (ดีสุด)' : 'โหวตรวม (ดีสุด)',
    stats: (bestIsSplit ? sq.split : sq.vote) || sq.vote || sq.split || {},
  };
}

function diagnoseSquadPerformance(
  sq: BotSquadRaw,
  stats: BotSquadModeStats,
  memberRows: BotLeaderboardRaw[],
  bh100k: number | undefined,
  currency: DisplayCurrency,
  usdThb: number
): string {
  const ret = Number(stats.cum_ret_pct ?? 0);
  const trades = Number(stats.trades ?? 0);
  const wr = Number(stats.win_rate_pct ?? 0);
  const stressEq = Number(sq.stress_2x_100k ?? 100000);
  const bestMember = [...memberRows].sort((a, b) => Number(b.cum_ret_pct ?? 0) - Number(a.cum_ret_pct ?? 0))[0];
  const worstMember = [...memberRows].sort((a, b) => Number(a.cum_ret_pct ?? 0) - Number(b.cum_ret_pct ?? 0))[0];
  const memberSpread =
    bestMember && worstMember
      ? `ตัวช่วยหลักคือ ${formatBotName(bestMember.indicator)} (${fmtSignedPct(bestMember.cum_ret_pct)}) ขณะที่ตัวถ่วงหนักสุดคือ ${formatBotName(worstMember.indicator)} (${fmtSignedPct(worstMember.cum_ret_pct)})`
      : '';

  const reasons: string[] = [];
  if (sq.tier === 'elite' && trades >= 85 && wr < 20) {
    reasons.push(
      `สาเหตุหลักที่ขาดทุน (${fmtSignedPct(ret)}) และออกไม้มาก (${trades} ไม้, Win ${wr.toFixed(1)}%): ทีมสายคัดตัวเด่นสลับเข้าตามบอทที่เคยชนะในอดีต ทำให้วิ่งไล่สัญญาณถี่ในตลาดแกว่งออกข้าง โดนค่าฟีและสลิปเพจซ้ำซ้อน`
    );
  } else if (ret < 0 && trades >= 60) {
    reasons.push(
      `ออกไม้ค่อนข้างถี่ (${trades} ไม้, Win ${wr.toFixed(1)}%) ทำให้โดนจังหวะสะบัดหลอก (Whipsaw) และค่าธรรมเนียมกินทุนจนผลตอบแทนติดลบ ${fmtSignedPct(ret)}`
    );
  } else if (ret >= 0 && stressEq >= 100000) {
    reasons.push(
      `ทำกำไรสุทธิเหนือต้นทุนทั้งก่อนและหลังทดสอบค่าฟี 2× (${fmtMoney(stressEq, currency, usdThb)}) เพราะสมาชิกช่วยกรองสัญญาณและคุม Drawdown (-${Math.abs(Number(stats.worst_dd_pct ?? 0)).toFixed(2)}%) ได้ดีกว่าการสุ่มเข้าออก`
    );
  } else if (bh100k && stressEq < 100000 && stressEq > bh100k) {
    reasons.push(
      `แพ้ต้นทุนเมื่อคูณค่าฟี 2× (${fmtMoney(stressEq, currency, usdThb)} < ${fmtMoney(100000, currency, usdThb)}) แม้จะเจ็บน้อยกว่า Buy & Hold (${fmtMoney(bh100k, currency, usdThb)}) — กำไรดิบยังไม่หนาพอคุ้มค่าธรรมเนียมระยะยาว`
    );
  } else {
    reasons.push(
      `ผลตอบแทน ${fmtSignedPct(ret)} จาก ${trades} ไม้ (Win ${wr.toFixed(1)}%) ${sq.regime_note ? `· ${sq.regime_note}` : ''}`
    );
  }

  const voteRet = Number(sq.vote?.cum_ret_pct ?? 0);
  const splitRet = Number(sq.split?.cum_ret_pct ?? 0);
  if (Math.abs(voteRet - splitRet) >= 0.6) {
    reasons.push(
      voteRet > splitRet
        ? `การโหวตรวมเสียงข้างมากช่วยลดไม้หลอกได้ดีกว่าการแยกเงินถือ (${fmtSignedPct(voteRet)} vs ${fmtSignedPct(splitRet)})`
        : `การแบ่งเงินแยกถือกระจายโอกาสทำได้ดีกว่าการรอโหวตพร้อมกัน (${fmtSignedPct(splitRet)} vs ${fmtSignedPct(voteRet)})`
    );
  }

  if (memberSpread) reasons.push(memberSpread);
  return reasons.join(' · ');
}

export const BotSquadsPanel: React.FC<BotSquadsPanelProps> = ({
  botsSummary,
  currency = 'THB',
  usdThb = 33.86,
  onInspectBot,
}) => {
  const [tf, setTf] = useState<SquadTf>('short_h1');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [modeView, setModeView] = useState<ModeView>('best');
  const [sortBy, setSortBy] = useState<SquadSort>('honest_win');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [horizonsMap, setHorizonsMap] = useState<Record<string, SquadHorizonMetrics>>({});

  useEffect(() => {
    let active = true;
    fetchSquadHorizons(tf).then((res) => {
      if (!active || !res?.horizons) return;
      setHorizonsMap(res.horizons);
    });
    return () => {
      active = false;
    };
  }, [tf]);

  const modeBlock = botsSummary?.modes?.[tf];
  const block = modeBlock?.bot_squads;
  const benchmarks = block?.benchmarks;
  const autoReport = block?.auto_report;
  const rawSquads = block?.squads || [];

  const memberMap = useMemo(() => {
    const m = new Map<string, BotLeaderboardRaw>();
    for (const row of modeBlock?.overall_leaderboard || []) {
      m.set(row.indicator.toLowerCase(), row);
    }
    return m;
  }, [modeBlock?.overall_leaderboard]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const sortList = (list: BotSquadRaw[]): BotSquadRaw[] => {
    const copy = [...list];
    return copy.sort((a, b) => {
      const sa = getSquadModeStats(a, modeView).stats;
      const sb = getSquadModeStats(b, modeView).stats;
      const retA = Number(sa.cum_ret_pct ?? 0);
      const retB = Number(sb.cum_ret_pct ?? 0);
      const ddA = Math.abs(Number(sa.worst_dd_pct ?? 0));
      const ddB = Math.abs(Number(sb.worst_dd_pct ?? 0));
      const prof2xA = Number(a.stress_2x_100k ?? 0) >= 100000;
      const prof2xB = Number(b.stress_2x_100k ?? 0) >= 100000;
      if (sortBy === 'worst_loss') return retA - retB;
      if (sortBy === 'worst_dd') return ddB - ddA;
      if (sortBy === 'failed_fee') {
        return (
          Number(prof2xA) - Number(prof2xB) ||
          Number(a.stress_2x_100k ?? 0) - Number(b.stress_2x_100k ?? 0)
        );
      }
      // honest_win: prioritize genuinely profitable >=100k after 2x stress, then return %
      return Number(prof2xB) - Number(prof2xA) || retB - retA;
    });
  };

  const baseSquads = useMemo(
    () => sortList(rawSquads.filter((s) => s.tier !== 'elite')),
    [rawSquads, modeView, sortBy]
  );
  const eliteSquads = useMemo(
    () => sortList(rawSquads.filter((s) => s.tier === 'elite')),
    [rawSquads, modeView, sortBy]
  );

  const tierSummary = useMemo(() => {
    const avg = (arr: BotSquadRaw[]) => {
      if (!arr.length) return 0;
      const sum = arr.reduce(
        (acc, s) => acc + Number(getSquadModeStats(s, modeView).stats.cum_ret_pct ?? 0),
        0
      );
      return Number((sum / arr.length).toFixed(2));
    };
    const netPassCount = (arr: BotSquadRaw[]) =>
      arr.filter((s) => Number(s.stress_2x_100k ?? 0) >= 100000).length;
    return {
      baseAvg: avg(baseSquads),
      basePass: netPassCount(baseSquads),
      eliteAvg: avg(eliteSquads),
      elitePass: netPassCount(eliteSquads),
    };
  }, [baseSquads, eliteSquads, modeView]);

  const renderSquadCard = (sq: BotSquadRaw) => {
    const { modeKey, labelTh, stats } = getSquadModeStats(sq, modeView);
    const voteRet = sq.vote?.cum_ret_pct;
    const splitRet = sq.split?.cum_ret_pct;
    const retPct = Number(stats.cum_ret_pct ?? 0);
    const eq100k = stats.equity_100k ?? sq.best_equity_100k;
    const ddPct = Math.abs(Number(stats.worst_dd_pct ?? 0));
    const isExpanded = Boolean(expandedIds[sq.id]);
    const isElite = sq.tier === 'elite';

    const memberRows = (sq.members || [])
      .map((m) => memberMap.get(m.toLowerCase()))
      .filter((x): x is BotLeaderboardRaw => Boolean(x))
      .sort((a, b) => Number(b.cum_ret_pct ?? 0) - Number(a.cum_ret_pct ?? 0));

    const posEntries = Object.entries(
      (modeKey === 'split' ? sq.split?.pos_by_asset : sq.vote?.pos_by_asset) ||
        sq.vote?.pos_by_asset ||
        {}
    );
    const splitCounts = sq.split?.pos_counts;

    const stress2xVal = Number(sq.stress_2x_100k ?? 0);
    const trueProfit2x = stress2xVal >= 100000;
    const beatBhOnly = !trueProfit2x && Boolean(sq.stress_pass);

    const adaptiveCount = memberRows.filter((m) => m.adaptive_type === 'adaptive').length;
    const fixedCount = Math.max(0, memberRows.length - adaptiveCount);

    const hz = horizonsMap[sq.id];
    const diagnosis = diagnoseSquadPerformance(
      sq,
      stats,
      memberRows,
      benchmarks?.buy_hold_100k,
      currency,
      usdThb
    );

    const sparkPts = hz ? [0, hz.d7, hz.d30, hz.d60Proxy, hz.d90, hz.d180Proxy] : [];
    const sparkMin = sparkPts.length ? Math.min(...sparkPts, 0) : -1;
    const sparkMax = sparkPts.length ? Math.max(...sparkPts, 0) : 1;
    const sparkSpan = Math.max(0.5, sparkMax - sparkMin);
    const sparkPath = sparkPts
      .map((val, idx) => {
        const x = 4 + (idx / Math.max(1, sparkPts.length - 1)) * 76;
        const y = 20 - ((val - sparkMin) / sparkSpan) * 16;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

    return (
      <article
        key={sq.id}
        className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {sq.name_th || sq.id}
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                · {isElite ? 'สายคัดตัวเด่น/สลับอัตโนมัติ' : 'สายปล่อยทิ้งไว้'} · {sq.members?.length ?? 0} ตัว (Adaptive {adaptiveCount} / คงที่ {fixedCount})
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {sq.desc_th}
            </p>
          </div>

          <div className="shrink-0 text-right font-mono tabular-nums">
            <div
              className={`text-base font-bold ${
                retPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtSignedPct(retPct)}
            </div>
            <div className="text-xs text-slate-700 dark:text-slate-300">
              {fmtMoney(eq100k, currency, usdThb)}
            </div>
          </div>
        </div>

        {/* Clean Tabular Metrics Strip */}
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-slate-100 py-2.5 text-xs dark:border-slate-800 sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">โหมดที่แสดง</div>
            <div className="font-medium text-slate-800 dark:text-slate-200">{labelTh}</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">ย่อลึกสุด (Max DD)</div>
            <div className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
              -{ddPct.toFixed(2)}%
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">โหวตรวม vs แบ่งเงิน</div>
            <div className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
              โหวต {fmtSignedPct(voteRet)} · แบ่ง {fmtSignedPct(splitRet)}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              ด่านค่าฟี 2 เท่า (ฐาน {fmtMoney(100000, currency, usdThb)})
            </div>
            <div
              className={`font-mono text-[11px] font-semibold tabular-nums ${
                trueProfit2x
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : beatBhOnly
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtMoney(sq.stress_2x_100k, currency, usdThb)} ·{' '}
              {trueProfit2x
                ? 'กำไรสุทธิ 2×'
                : beatBhOnly
                ? 'ชนะ B&H แต่ขาดทุน'
                : 'ไม่ผ่าน'}
            </div>
          </div>
        </div>

        {/* Multi-Horizon Comparison Strip (7D / 30D / 60D / 90D / 180D) + Mini Sparkline */}
        {hz && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50/80 px-2.5 py-1.5 font-mono text-[11px] tabular-nums dark:bg-slate-950/60">
            <div className="flex items-center gap-2">
              <svg
                viewBox="0 0 84 24"
                className="h-5 w-16 shrink-0"
                aria-hidden="true"
              >
                <path
                  d={sparkPath}
                  fill="none"
                  strokeWidth={1.8}
                  className={
                    hz.d180Proxy >= 0
                      ? 'stroke-emerald-600 dark:stroke-emerald-400'
                      : 'stroke-rose-600 dark:stroke-rose-400'
                  }
                />
              </svg>
              <span className="text-slate-500 dark:text-slate-400">หลายช่วง (*Proxy):</span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              <span>
                7D:{' '}
                <strong className={hz.d7 >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {fmtSignedPct(hz.d7)}
                </strong>
              </span>
              <span>
                30D:{' '}
                <strong className={hz.d30 >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {fmtSignedPct(hz.d30)}
                </strong>
              </span>
              <span>
                60D*: <strong className={hz.d60Proxy >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{fmtSignedPct(hz.d60Proxy)}</strong>
              </span>
              <span>
                90D: <strong className={hz.d90 >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{fmtSignedPct(hz.d90)}</strong>
              </span>
              <span>
                180D*: <strong className={hz.d180Proxy >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{fmtSignedPct(hz.d180Proxy)}</strong>
              </span>
            </div>
          </div>
        )}

        {/* Footer row: Trades/Win% + Expand Members, Root-Cause Analysis & Signals */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            ออก {stats.trades ?? 0} ไม้ · ชนะ {Number(stats.win_rate_pct ?? 0).toFixed(1)}% · วันนี้{' '}
            <span
              className={
                Number(stats.today_ret_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {fmtSignedPct(stats.today_ret_pct)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => toggleExpand(sq.id)}
            aria-expanded={isExpanded}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-sky-600 transition hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/40"
          >
            {isExpanded
              ? 'ซ่อนวิเคราะห์ & สมาชิก'
              : `เจาะลึกสมาชิก ${sq.members?.length ?? 0} ตัว & สาเหตุ`}
            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Expanded Root-Cause Analysis + Per-Member Performance Table + Live Positions */}
        {isExpanded && (
          <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            {/* Root-Cause Explanation (flat tint surface, no inner border cage) */}
            <div className="rounded-lg bg-slate-50/90 p-3 dark:bg-slate-950/70">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                วิเคราะห์สาเหตุกำไร/ขาดทุน & พฤติกรรมการออกไม้ของทีม:
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {diagnosis}
              </p>
            </div>

            {/* Per-Member Performance Breakdown Table */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>ผลงานรายตัวของสมาชิก ({sq.members?.length ?? 0} อินดิเคเตอร์ — เรียงจากตัวทำกำไรดีสุดลงมา):</span>
                {onInspectBot && (
                  <span className="font-normal text-sky-600 dark:text-sky-400">
                    คลิกชื่อบอทเพื่อเปิดกราฟ 7–360 วัน
                  </span>
                )}
              </div>

              {memberRows.length > 0 ? (
                <div className="mt-1.5 overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-1.5 pr-2 font-medium">อินดิเคเตอร์</th>
                        <th className="px-1.5 py-1.5 text-right font-medium">สุทธิ</th>
                        <th className="px-1.5 py-1.5 text-right font-medium">Win / ไม้</th>
                        <th className="px-1.5 py-1.5 text-right font-medium">Max DD</th>
                        <th className="pl-1.5 py-1.5 text-right font-medium">เด่น / แย่สุด</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {memberRows.map((mr) => {
                        const rVal = Number(mr.cum_ret_pct ?? 0);
                        return (
                          <tr key={mr.indicator} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-1.5 pr-2">
                              {onInspectBot ? (
                                <button
                                  type="button"
                                  onClick={() => onInspectBot(mr.indicator, tf, mr.best_asset || 'BTC')}
                                  className="min-h-[32px] text-left font-medium text-sky-700 hover:underline dark:text-sky-400"
                                >
                                  {formatBotName(mr.indicator)}
                                </button>
                              ) : (
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {formatBotName(mr.indicator)}
                                </span>
                              )}
                              <div className="text-[11px] text-slate-400">
                                {mr.adaptive_type === 'adaptive' ? 'Adaptive' : 'คงที่'} · PF {Number(mr.profit_factor ?? 0).toFixed(2)} · ค่าฟี {fmtMoney(mr.total_fees, currency, usdThb)}
                              </div>
                            </td>
                            <td
                              className={`px-1.5 py-1.5 text-right font-mono font-semibold tabular-nums ${
                                rVal >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {fmtSignedPct(rVal)}
                            </td>
                            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {Number(mr.win_rate_pct ?? 0).toFixed(0)}% / {mr.total_trades ?? 0}
                            </td>
                            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                              -{Math.abs(Number(mr.worst_dd_pct ?? 0)).toFixed(1)}%
                            </td>
                            <td className="pl-1.5 py-1.5 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {mr.best_asset || '—'} / {mr.worst_asset || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="mt-1 text-slate-600 dark:text-slate-300">
                  {(sq.members || []).map((m) => formatBotName(m)).join(' · ')}
                </div>
              )}
            </div>

            {modeKey === 'split' && splitCounts && (
              <div className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                สัดส่วนสถานะโหมดแบ่งเงิน (สมาชิก × สินทรัพย์):{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">LONG {splitCounts.L ?? 0}</strong> ·{' '}
                <strong className="text-rose-600 dark:text-rose-400">SHORT {splitCounts.S ?? 0}</strong> ·{' '}
                <span>FLAT {splitCounts.F ?? 0}</span>
              </div>
            )}

            {posEntries.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {modeKey === 'split' ? 'สถานะโหวตอ้างอิงรายสินทรัพย์:' : 'สัญญาณโหวตล่าสุดรายสินทรัพย์:'}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums">
                  {posEntries.map(([sym, dir]) => (
                    <span key={sym} className="text-slate-500 dark:text-slate-400">
                      {sym}:{' '}
                      <strong
                        className={
                          dir === 'LONG'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : dir === 'SHORT'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {dir}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. Honest Head-to-Head Summary: Fixed (6) vs Adaptive Top-Pickers (4) vs Buy & Hold */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              เทียบ 10 ทีมรวมอินดิเคเตอร์เด่น (ฐานเงินต้น {fmtMoney(100000, currency, usdThb)} · {tf === 'short_h1' ? 'รอบสั้น H1' : 'รอบยาว D1'})
            </h2>
            {autoReport?.headline && (
              <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {autoReport.headline}
              </p>
            )}
          </div>

          {/* H1 vs D1 Timeframe Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setTf('short_h1')}
              className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition ${
                tf === 'short_h1'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              ระยะสั้น (H1)
            </button>
            <button
              type="button"
              onClick={() => setTf('long_d1')}
              className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition ${
                tf === 'long_d1'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              ระยะยาว (D1)
            </button>
          </div>
        </div>

        {/* 4-Column Reality Benchmarks Strip */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 dark:border-slate-800 lg:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              สายปล่อยทิ้งไว้ (6 ทีม)
            </div>
            <div
              className={`mt-1 font-mono text-base font-bold tabular-nums ${
                tierSummary.baseAvg >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              เฉลี่ย {fmtSignedPct(tierSummary.baseAvg)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              กำไรสุทธิหลังค่าฟี 2× (≥{fmtMoney(100000, currency, usdThb)}): {tierSummary.basePass}/{baseSquads.length} ทีม
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              สายคัดตัวเด่น/สลับอัตโนมัติ (4 ทีม)
            </div>
            <div
              className={`mt-1 font-mono text-base font-bold tabular-nums ${
                tierSummary.eliteAvg >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              เฉลี่ย {fmtSignedPct(tierSummary.eliteAvg)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              กำไรสุทธิหลังค่าฟี 2× (≥{fmtMoney(100000, currency, usdThb)}): {tierSummary.elitePass}/{eliteSquads.length} ทีม
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              เทียบ: ซื้อถือเฉยๆ (Buy &amp; Hold)
            </div>
            <div
              className={`mt-1 font-mono text-base font-bold tabular-nums ${
                Number(benchmarks?.buy_hold_ret_pct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmtMoney(benchmarks?.buy_hold_100k, currency, usdThb)}
            </div>
            <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {fmtSignedPct(benchmarks?.buy_hold_ret_pct)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              เทียบ: สุ่มเทรดมั่ว (Monkey)
            </div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtMoney(benchmarks?.monkey_random_100k, currency, usdThb)}
            </div>
            <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {fmtSignedPct(benchmarks?.monkey_ret_pct)}
            </div>
          </div>
        </div>

        {autoReport?.caution && (
          <div className="mt-3 flex items-start gap-2 border-t border-slate-100 pt-3 text-xs text-amber-700 dark:border-slate-800 dark:text-amber-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{autoReport.caution}</span>
          </div>
        )}

        {/* Controls: Tier Filter · Vote/Split Mode · Honest Sort */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `ทั้งหมด (${rawSquads.length})` },
                { id: 'base', label: `สายปล่อยทิ้งไว้ (${baseSquads.length})` },
                { id: 'elite', label: `สายคัดตัวเด่น/สลับอัตโนมัติ (${eliteSquads.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTierFilter(t.id)}
                className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 py-1.5 font-medium transition ${
                  tierFilter === t.id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="วิธีรวมสัญญาณ"
              value={modeView}
              onChange={(e) => setModeView(e.target.value as ModeView)}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="best">แสดงโหมดที่ดีสุดของแต่ละทีม</option>
              <option value="vote">บังคับดูแบบ โหวตรวม (Vote)</option>
              <option value="split">บังคับดูแบบ แบ่งเงินแยกถือ (Split)</option>
            </select>

            <select
              aria-label="เรียงลำดับทีม"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SquadSort)}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="honest_win">เรียง: กำไรสุทธิสูงสุด (ผ่าน 2× ก่อน)</option>
              <option value="worst_loss">เรียง: ขาดทุนหนักสุดก่อน (Worst Losers)</option>
              <option value="worst_dd">เรียง: ย่อลึกสุดก่อน (Worst Drawdown)</option>
              <option value="failed_fee">เรียง: แพ้ค่าฟี 2 เท่าก่อน</option>
            </select>
          </div>
        </div>
      </section>

      {/* 2. Zone A: Fixed / Leave-It-Running Squads (6 Base Teams) */}
      {(tierFilter === 'all' || tierFilter === 'base') && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              สายปล่อยทิ้งไว้ / ทีมสายหลัก ({baseSquads.length} ทีม)
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              · คงชุดอินดิเคเตอร์ตามสายชัดเจน ไม่วิ่งไล่เปลี่ยนตัวตามกำไรอดีต
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {baseSquads.map(renderSquadCard)}
          </div>
        </section>
      )}

      {/* 3. Zone B: Elite Top-Pickers & Adaptive Rotation Squads (4 Teams) */}
      {(tierFilter === 'all' || tierFilter === 'elite') && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              สายคัดตัวเด่น / ปรับสลับอัตโนมัติ ({eliteSquads.length} ทีม)
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              · รวมอันดับ 1 ของ 4 สาย · รวม 5 บอทกำไรสูงสุด · สลับ 2 กลุ่มท็อป (+เบรกฉุกเฉิน)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {eliteSquads.map(renderSquadCard)}
          </div>
        </section>
      )}

      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span>
          ข้อมูลทุกทีมคำนวณจากผลเทรดเดินหน้าจริงแบบไม่แอบดูอนาคต (Causal Verified) · *60D* / 180D* คำนวณจาก Daily ETF Proxy ของสมาชิกแต่ละตัวเพื่อเปรียบเทียบระยะกลาง
        </span>
      </div>
    </div>
  );
};
