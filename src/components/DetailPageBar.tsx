import React from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';

interface DetailPageBarProps {
  backLabel: string;
  title: string;
  subtitle?: string;
  positionLabel?: string;
  onBack: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}

/**
 * Sticky top bar for dedicated drill-down detail pages.
 * Lets the user switch immediately back to the box overview or step Prev/Next like a game
 * without scrolling back to the top of the page.
 */
export const DetailPageBar: React.FC<DetailPageBarProps> = ({
  backLabel,
  title,
  subtitle,
  positionLabel,
  onBack,
  onPrev,
  onNext,
}) => {
  return (
    <div className="sticky top-14 z-30 -mx-1 rounded-xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backLabel}</span>
          </button>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </div>
            {subtitle && (
              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        {(onPrev || onNext || positionLabel) && (
          <div className="flex shrink-0 items-center gap-1.5">
            {positionLabel && (
              <span className="px-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {positionLabel}
              </span>
            )}
            {onPrev && (
              <button
                type="button"
                onClick={onPrev}
                aria-label="รายการก่อนหน้า"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ก่อนหน้า</span>
              </button>
            )}
            {onNext && (
              <button
                type="button"
                onClick={onNext}
                aria-label="รายการถัดไป"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="hidden sm:inline">ถัดไป</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
