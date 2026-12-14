import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Layers,
  Search,
  X,
} from 'lucide-react';
import {
  ALL_PILLARS_25,
  MASTER_CATALOG_500,
  type MasterCapabilityItem,
  type MasterTargetTab,
} from '../lib/masterCatalog500';
import { paginateItems } from '../lib/navigationRouting';

interface MasterBlueprintPanelProps {
  onJumpTo: (tab: MasterTargetTab, subTab?: string) => void;
}

type DomainFilter = 'ALL' | MasterCapabilityItem['domain'];

const PAGE_SIZE = 25;

const DOMAIN_FILTERS: Array<{ id: DomainFilter; labelTh: string }> = [
  { id: 'ALL', labelTh: 'ทั้งหมด (500)' },
  { id: 'EVOLUTION', labelTh: 'ML & วิวัฒนาการ AI' },
  { id: 'TRADING', labelTh: 'เทรด & อนุพันธ์' },
  { id: 'INVESTING', labelTh: 'ลงทุน Forensics & ไทย' },
  { id: 'RISK', labelTh: 'คุมความเสี่ยง & On-Chain' },
  { id: 'MACRO', labelTh: 'ข่าว มหภาค & กองทุน' },
];

const DOMAIN_LABEL_TH: Record<MasterCapabilityItem['domain'], string> = {
  EVOLUTION: 'ML & วิวัฒนาการ AI',
  TRADING: 'เทรด & อนุพันธ์',
  INVESTING: 'ลงทุน & ภาษีไทย',
  RISK: 'คุมความเสี่ยง',
  MACRO: 'ข่าว มหภาค & กองทุน',
};

const TARGET_LABEL_TH: Record<string, string> = {
  'today:': 'วันนี้ · ตลาด & ศูนย์บัญชาการ ML',
  'lab:omega_ml': 'ทดลอง · ML Audit & SLA',
  'lab:squads': 'ทดลอง · ทีมรวม 10 กลุ่ม',
  'lab:evolution': 'ทดลอง · วิวัฒนาการยีน AI',
  'lab:pro_stress': 'ทดลอง · วิกฤต 26 ปี & Arena',
  'lab:scoreboard': 'ทดลอง · อินดิเคเตอร์ (50)',
  'lab:memory': 'ทดลอง · สมุดทดลอง OOS',
  'lab:paper': 'ทดลอง · พอร์ตจำลอง & บันทึกอคติ',
  'invest:gurus': 'ลงทุน · เลนส์เซียน & พอร์ตดัง',
  'invest:wealth_plan': 'ลงทุน · แผนความมั่งคั่ง',
  'invest:forensics_th': 'ลงทุน · Forensics & ภาษีไทย',
  'invest:stocks': 'ลงทุน · หุ้น & เหตุผล',
  'invest:dca_gold': 'ลงทุน · DCA · ทอง · พันธบัตร',
  'invest:safety_news': 'ลงทุน · เช็กโกง & ข่าว 4 ระดับ',
  'chart:alpha_vault': 'กราฟ · คลังข้อมูลลับ (Alpha Vault)',
  'chart:chart_radar': 'กราฟ · แท่งเทียน & เรดาร์ตลาด',
  'chart:derivatives_macro': 'กราฟ · อนุพันธ์ & สภาพคล่องโลก',
  'chart:blueprint_200': 'ตั้งค่า · ศูนย์รวมระบบ 500 ข้อ',
  'chart:backup_settings': 'ตั้งค่า · สำรองข้อมูล & Diagnostics',
};

function getTargetLabel(tab: MasterTargetTab, subTab?: string): string {
  const key = `${tab}:${subTab || ''}`;
  return TARGET_LABEL_TH[key] || tab;
}

export const MasterBlueprintPanel: React.FC<MasterBlueprintPanelProps> = ({ onJumpTo }) => {
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('ALL');
  const [selectedPillar, setSelectedPillar] = useState<number | null>(null);
  const [pillarsExpanded, setPillarsExpanded] = useState(false);
  const [page, setPage] = useState(1);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^#/, '');
    return MASTER_CATALOG_500.filter((item) => {
      if (domainFilter !== 'ALL' && item.domain !== domainFilter) return false;
      if (selectedPillar !== null && item.pillarId !== selectedPillar) return false;
      if (!q) return true;
      return (
        String(item.id) === q ||
        item.titleTh.toLowerCase().includes(q) ||
        item.techEn.toLowerCase().includes(q) ||
        item.pillarTh.toLowerCase().includes(q) ||
        DOMAIN_LABEL_TH[item.domain].toLowerCase().includes(q)
      );
    });
  }, [search, domainFilter, selectedPillar]);

  useEffect(() => {
    setPage(1);
  }, [search, domainFilter, selectedPillar]);

  const paginated = useMemo(
    () => paginateItems(filteredItems, page, PAGE_SIZE),
    [filteredItems, page]
  );

  const domainCounts = useMemo(() => {
    const counts: Record<DomainFilter, number> = {
      ALL: MASTER_CATALOG_500.length,
      EVOLUTION: 0,
      TRADING: 0,
      INVESTING: 0,
      RISK: 0,
      MACRO: 0,
    };
    for (const item of MASTER_CATALOG_500) {
      counts[item.domain] += 1;
    }
    return counts;
  }, []);

  const hasActiveFilter =
    search.trim().length > 0 || domainFilter !== 'ALL' || selectedPillar !== null;

  return (
    <div className="space-y-4">
      {/* Header & Search Filter Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <Compass className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ALINA OMEGA · ศูนย์รวมความสามารถระบบครบ 500 ข้อ (25 เสาหลัก × 20 ระบบอัตโนมัติ)
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              ทำงานอัตโนมัติทุกข้อ — ค้นหาหรือเลือกหมวดแล้วกด{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">เปิดใช้งานจริง →</span>{' '}
              (หรือกด <span className="font-mono">Ctrl+K</span> จากทุกหน้า)
            </p>
          </div>

          <div className="shrink-0 text-right font-mono tabular-nums">
            <div className="font-sans text-xs text-slate-500 dark:text-slate-400">ผลลัพธ์</div>
            <div className="text-base font-bold text-slate-900 dark:text-slate-100">
              {filteredItems.length} / {MASTER_CATALOG_500.length}
            </div>
          </div>
        </div>

        {/* Search + Domain Filter Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหา เช่น ข่าวเก่า, Congress, DIX, F-Score, FIRE, #241"
              aria-label="ค้นหาความสามารถในระบบ 500 ข้อ"
              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {search && (
              <button
                type="button"
                aria-label="ล้างคำค้นหา"
                onClick={() => setSearch('')}
                className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {DOMAIN_FILTERS.map((d) => {
              const active = domainFilter === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDomainFilter(d.id)}
                  className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {d.id === 'ALL' ? d.labelTh : `${d.labelTh} (${domainCounts[d.id]})`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible 25 Pillars Filter Bar (keeps table immediately visible above the fold) */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setPillarsExpanded((p) => !p)}
            aria-expanded={pillarsExpanded}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Layers className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>
              {selectedPillar !== null
                ? `กำลังกรอง: เสาหลัก #${selectedPillar}`
                : 'กรองตาม 25 เสาหลักของระบบ'}
            </span>
            {pillarsExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setDomainFilter('ALL');
                setSelectedPillar(null);
              }}
              className="min-h-[36px] rounded-md px-2.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              รีเซ็ตตัวกรองทั้งหมด
            </button>
          )}
        </div>

        {pillarsExpanded && (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ALL_PILLARS_25.map((pillar) => {
              const active = selectedPillar === pillar.id;
              return (
                <button
                  key={pillar.id}
                  type="button"
                  onClick={() => setSelectedPillar(active ? null : pillar.id)}
                  className={`flex min-h-[54px] flex-col justify-between rounded-lg border p-2.5 text-left transition ${
                    active
                      ? 'border-sky-500 bg-sky-50/70 dark:border-sky-400 dark:bg-sky-950/40'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    <span>เสาหลัก #{pillar.id}</span>
                    <span>20 ข้อ</span>
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {pillar.titleTh.replace(/^เสาหลัก \d+:\s*/, '')}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Paginated 500-Item Deep-Link Table (25 per page) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              รายการความสามารถ (แสดงข้อ {filteredItems.length === 0 ? 0 : paginated.startIndex + 1}–
              {paginated.endIndex} จากทั้งหมด {filteredItems.length} ข้อ)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ทุกข้อเชื่อมตรงไปยังโมดูลที่ทำงานอัตโนมัติจริงโดยไม่ต้องใช้ API Key
            </p>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
            <button
              type="button"
              disabled={paginated.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              ก่อนหน้า
            </button>
            <span className="px-1.5 text-slate-600 dark:text-slate-300">
              หน้า {paginated.page} / {paginated.totalPages}
            </span>
            <button
              type="button"
              disabled={paginated.page >= paginated.totalPages}
              onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              ถัดไป
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-y border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="w-16 py-2.5 pr-3 font-medium">ข้อ</th>
                <th className="px-2 py-2.5 font-medium">ความสามารถภาษาไทย &amp; ชื่อเทคนิค</th>
                <th className="w-36 px-2 py-2.5 font-medium">หมวด</th>
                <th className="w-48 px-2 py-2.5 font-medium">ตำแหน่งในระบบ</th>
                <th className="w-36 pl-2 py-2.5 text-right font-medium">เปิดใช้งาน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {paginated.items.map((item) => (
                <tr
                  key={item.id}
                  className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <td className="py-2.5 pr-3 font-mono font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    #{String(item.id).padStart(3, '0')}
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {item.titleTh}
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {item.techEn} · เสาหลัก #{item.pillarId}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                    {DOMAIN_LABEL_TH[item.domain]}
                  </td>
                  <td className="px-2 py-2.5 text-slate-600 dark:text-slate-400">
                    {getTargetLabel(item.targetTab, item.targetSubTab)}
                  </td>
                  <td className="pl-2 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onJumpTo(item.targetTab, item.targetSubTab)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 px-3 text-xs font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-50 dark:border-slate-700 dark:text-sky-400 dark:hover:border-sky-800 dark:hover:bg-sky-950/40"
                    >
                      เปิดใช้งานจริง
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredItems.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    ไม่พบรายการที่ตรงกับคำค้นหา — ลองล้างตัวกรองหรือค้นหาด้วยคำสั้นลง
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Pagination Footer */}
        {paginated.totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 font-mono text-xs tabular-nums dark:border-slate-800">
            <span className="font-sans text-slate-500 dark:text-slate-400">
              หน้าละ {PAGE_SIZE} รายการ
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={paginated.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                ก่อนหน้า
              </button>
              <span className="px-1.5 text-slate-600 dark:text-slate-300">
                หน้า {paginated.page} / {paginated.totalPages}
              </span>
              <button
                type="button"
                disabled={paginated.page >= paginated.totalPages}
                onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                ถัดไป
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
