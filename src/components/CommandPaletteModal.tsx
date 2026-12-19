import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Command, Search, X } from 'lucide-react';
import {
  MASTER_CATALOG_500,
  type MasterTargetTab,
} from '../lib/masterCatalog500';
import type { AppRoomTab } from '../lib/navigationRouting';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onJumpTo: (tab: MasterTargetTab | AppRoomTab, subTab?: string) => void;
}

interface PaletteActionItem {
  key: string;
  badge?: string;
  labelTh: string;
  descTh: string;
  tab: MasterTargetTab | AppRoomTab;
  subTab?: string;
}

const QUICK_SHORTCUTS: PaletteActionItem[] = [
  {
    key: 'sc_today',
    labelTh: 'หน้าแรก · สภาวะตลาดวันนี้ & ข่าวมีผล',
    descTh: 'ภาพรวมตลาด ความสมบูรณ์ข้อมูล ข่าวคงค้าง ปฏิทิน 48 ชม. และจังหวะช้อน',
    tab: 'today',
  },
  {
    key: 'sc_portfolio_crash',
    labelTh: 'พอร์ต & วิกฤต · จำลองเริ่มวันนี้เจอตลาดร่วง',
    descTh: 'เทียบ Lump-Sum, DCA, ช้อน, Dual Momentum, CTA และ 9 พอร์ตดังระดับโลก',
    tab: 'portfolio',
    subTab: 'crash_matrix',
  },
  {
    key: 'sc_portfolio_tax',
    labelTh: 'แผนภาษีไทย RMF/ThaiESG · เครดิตภาษีปันผล & เกษียณ 3 ถัง',
    descTh: 'เพดาน RMF+PVD 500k แยก ThaiESG 300k · มาตรา 47 ทวิ ข้ามฐาน · มาตรา 41',
    tab: 'portfolio',
    subTab: 'tax_fire',
  },
  {
    key: 'sc_lab_theories',
    labelTh: 'ห้องทดลอง · 14 ทฤษฎีการเงิน & บอท 80 อินดิเคเตอร์',
    descTh: 'Dual Momentum, CTA, Grid/Martingale, Pairs, Options, Evolutionary Lab',
    tab: 'lab',
    subTab: 'theories',
  },
  {
    key: 'sc_paper_desk',
    labelTh: 'พอร์ตจำลอง 24/7 · Auto-Pilot & Risk Gate',
    descTh: 'ซื้อขายจำลอง เงินค้ำ Short จริง Kill-Switch และสมุด Pre-Mortem จับอคติ',
    tab: 'paper',
    subTab: 'desk',
  },
  {
    key: 'sc_market_forensics',
    labelTh: 'หุ้น & กราฟ · กราฟ 30 สินทรัพย์ · เจาะงบ Forensics & กันโกง',
    descTh: 'Piotroski F-Score · Altman Z · Reverse DCF · เช็กมิจฉาชีพ & Alpha Vault',
    tab: 'market',
    subTab: 'stocks_forensics',
  },
  {
    key: 'sc_settings',
    labelTh: 'ตั้งค่า · Watchdog ตรวจสอบระบบ & ศูนย์ระบบ 500 ข้อ',
    descTh: 'สำรองข้อมูล JSON · ธีม · Telegram/Cron 12 ชม. · ค้นหา #001–#500',
    tab: 'chart',
    subTab: 'blueprint_200',
  },
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  onJumpTo,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const visibleItems = useMemo<PaletteActionItem[]>(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '');
    if (!q) return QUICK_SHORTCUTS;
    return MASTER_CATALOG_500.filter(
      (item) =>
        String(item.id) === q ||
        item.titleTh.toLowerCase().includes(q) ||
        item.techEn.toLowerCase().includes(q) ||
        item.pillarTh.toLowerCase().includes(q)
    )
      .slice(0, 14)
      .map((item) => ({
        key: `cat_${item.id}`,
        badge: `#${String(item.id).padStart(3, '0')}`,
        labelTh: item.titleTh,
        descTh: item.techEn,
        tab: item.targetTab,
        subTab: item.targetSubTab,
      }));
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (visibleItems.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % visibleItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
      } else if (e.key === 'Enter') {
        const chosen = visibleItems[activeIndex];
        if (chosen) {
          e.preventDefault();
          onJumpTo(chosen.tab, chosen.subTab);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, onJumpTo, visibleItems, activeIndex]);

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
          {visibleItems.length > 0 ? (
            <div className="space-y-1">
              {!query.trim() && (
                <div className="px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  ทางลัด 5 ห้องหลัก (ใช้ลูกศร ↑↓ และ Enter เพื่อเลือก)
                </div>
              )}
              {visibleItems.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onJumpTo(item.tab, item.subTab);
                      onClose();
                    }}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition ${
                      isActive
                        ? 'bg-sky-50 ring-1 ring-sky-300 dark:bg-sky-950/50 dark:ring-sky-700'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        {item.badge && (
                          <span className="font-mono text-xs text-slate-400">{item.badge}</span>
                        )}
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.labelTh}
                        </span>
                      </div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {item.descTh}
                      </div>
                    </div>
                    <ArrowRight
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              ไม่พบรายการที่ตรงกับ &ldquo;{query}&rdquo;
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" /> Ctrl+K / ↑↓ เลือก / Enter เปิด
          </span>
          <span>ESC เพื่อปิด</span>
        </div>
      </div>
    </div>
  );
};
