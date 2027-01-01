import React from 'react';
import { ArrowRight, MessageSquareText } from 'lucide-react';
import type { WorkspacePageId } from '../../config/pageRegistry';

export interface HubMetricPoint {
  label: string;
  value: string;
  subtext: string;
  tone?: 'neutral' | 'positive' | 'warning' | 'danger';
  statusLabel?: string;
}

export interface HubToolCard {
  pageId: WorkspacePageId;
  title: string;
  metric: string;
  metricNote?: string;
  description: string;
  ctaLabel?: string;
}

interface HubTemplateProps {
  kicker: string;
  title: string;
  subtitle: string;
  points: readonly [HubMetricPoint, HubMetricPoint, HubMetricPoint];
  tools: readonly HubToolCard[];
  onNavigate: (pageId: WorkspacePageId) => void;
  onAskAi?: () => void;
  askAiLabel?: string;
  footerSlot?: React.ReactNode;
}

function toneTextClass(tone?: HubMetricPoint['tone']): string {
  switch (tone) {
    case 'positive':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'warning':
      return 'text-amber-700 dark:text-amber-400';
    case 'danger':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-900 dark:text-white';
  }
}

export const HubTemplate: React.FC<HubTemplateProps> = ({
  kicker,
  title,
  subtitle,
  points,
  tools,
  onNavigate,
  onAskAi,
  askAiLabel = 'ให้ AI สรุปหมวดนี้',
  footerSlot,
}) => {
  return (
    <div className="space-y-8">
      {/* Compact Header + 1 Primary Optional AI Action */}
      <section className="flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{kicker}</div>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            {title}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {subtitle}
          </p>
        </div>
        {onAskAi && (
          <button
            type="button"
            onClick={onAskAi}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:text-indigo-300 whitespace-nowrap"
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            <span>{askAiLabel}</span>
          </button>
        )}
      </section>

      {/* 3-Point Executive Brief (Scannable in 5 seconds, single flat surface) */}
      <section aria-label="สรุปสั้น 3 จุดสำคัญ">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            สรุปสั้น 3 จุดสำคัญ
          </h3>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-3 md:divide-x md:divide-y-0">
          {points.map((pt, idx) => (
            <div key={idx} className="p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  0{idx + 1}. {pt.label}
                </span>
                {pt.statusLabel && (
                  <span className={`font-medium ${toneTextClass(pt.tone)}`}>{pt.statusLabel}</span>
                )}
              </div>
              <div className={`mt-2 font-mono-num text-xl font-bold tracking-tight ${toneTextClass(pt.tone)}`}>
                {pt.value}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {pt.subtext}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Dedicated Full-Page Tool Directory (Click -> Full Screen, Zero Nested Tabs) */}
      <section aria-label="เลือกเปิดหน้าเครื่องมือเต็มจอ">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            กดเข้าดูรายละเอียดเต็มจอ ({tools.length} หน้า)
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tools.map((tool) => (
            <button
              key={tool.pageId}
              type="button"
              onClick={() => onNavigate(tool.pageId)}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-indigo-300 hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/60 dark:hover:bg-slate-800/60"
            >
              <div>
                <div className="flex items-start justify-between gap-4">
                  <h4 className="text-[15px] font-semibold text-slate-900 transition-colors group-hover:text-indigo-700 dark:text-white dark:group-hover:text-indigo-300">
                    {tool.title}
                  </h4>
                  <span className="shrink-0 font-mono-num text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {tool.metric}
                  </span>
                </div>
                {tool.metricNote && (
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                    {tool.metricNote}
                  </div>
                )}
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {tool.description}
                </p>
              </div>
              <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                <span>{tool.ctaLabel || 'เปิดหน้าเต็มจอ'}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {footerSlot}
    </div>
  );
};
