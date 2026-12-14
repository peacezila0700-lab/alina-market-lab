import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Command, Search, X } from 'lucide-react';
import {
  MASTER_CATALOG_500,
  type MasterTargetTab,
} from '../lib/masterCatalog500';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onJumpTo: (tab: MasterTargetTab, subTab?: string) => void;
}

const QUICK_SHORTCUTS: Array<{
  labelTh: string;
  descTh: string;
  tab: MasterTargetTab;
  subTab?: string;
}> = [
  { labelTh: 'สภาวะตลาดวันนี้ & ศูนย์บัญชาการ ML', descTh: 'ดูภาพรวมตลาด 3-Agent Debate & ข่าวมีผล', tab: 'today' },
  { labelTh: 'ศูนย์ ML 24/7 & Audit Hash SLA', descTh: 'ดูรอบการทำงานอัตโนมัติและ Audit Hash Chain', tab: 'lab', subTab: 'omega_ml' },
  { labelTh: 'วิวัฒนาการยีน AI + Bandit', descTh: 'Genetic DNA 6 ตระกูล · Purged OOS · Graveyard', tab: 'lab', subTab: 'evolution' },
  { labelTh: 'คลังข้อมูลลับกองทุน (Alpha Vault)', descTh: 'Congress Trades · Dark Pool DIX/GEX · GPR · Deribit Options · On-Chain', tab: 'chart', subTab: 'alpha_vault' },
  { labelTh: 'เจาะงบ Forensics & แผนไทยครบวงจร', descTh: 'Piotroski F-Score · Altman Z · Reverse DCF · เครดิตภาษี · เกษียณ 3 ถัง', tab: 'invest', subTab: 'forensics_th' },
  { labelTh: 'แผนความมั่งคั่ง Core-Satellite & Rebalance', descTh: 'Auto-Rebalance เงินบาท · RMF/ThaiESG · FIRE · Half-Kelly', tab: 'invest', subTab: 'wealth_plan' },
  { labelTh: 'ตั้งค่า & ศูนย์รวมระบบ 500 ข้อ', descTh: 'สำรองข้อมูล JSON · ธีม · และค้นหาเครื่องมือ #001–#500', tab: 'chart', subTab: 'blueprint_200' },
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  onJumpTo,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '');
    if (!q) return [];
    return MASTER_CATALOG_500.filter(
      (item) =>
        String(item.id) === q ||
        item.titleTh.toLowerCase().includes(q) ||
        item.techEn.toLowerCase().includes(q) ||
        item.pillarTh.toLowerCase().includes(q)
    ).slice(0, 14);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-16 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="ค้นหาด่วนทั้ง 500 ระบบ (Command Palette)"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="พิมพ์คำค้นหาข้ามทั้ง 500 ระบบ เช่น ข่าวเก่า, Congress, DIX, F-Score, FIRE, #241..."
            className="min-h-[36px] min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            aria-label="ปิดหน้าต่างค้นหาด่วน"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!query.trim() ? (
            <div className="space-y-1">
              <div className="px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                ทางลัดหลักของผู้บัญชาการ (ALINA OMEGA · 500 ระบบ)
              </div>
              {QUICK_SHORTCUTS.map((sc) => (
                <button
                  key={sc.labelTh}
                  type="button"
                  onClick={() => {
                    onJumpTo(sc.tab, sc.subTab);
                    onClose();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {sc.labelTh}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {sc.descTh}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          ) : matches.length > 0 ? (
            <div className="space-y-1">
              {matches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onJumpTo(item.targetTab, item.targetSubTab);
                    onClose();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-xs text-slate-400">
                        #{String(item.id).padStart(3, '0')}
                      </span>
                      <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                        {item.titleTh}
                      </span>
                    </div>
                    <div className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                      {item.techEn}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                </button>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              ไม่พบรายการที่ตรงกับ &ldquo;{query}&rdquo;
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" /> กด Ctrl+K / Cmd+K ได้จากทุกหน้า
          </span>
          <span>ESC เพื่อปิด</span>
        </div>
      </div>
    </div>
  );
};
