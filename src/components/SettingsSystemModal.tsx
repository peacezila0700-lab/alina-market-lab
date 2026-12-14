import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Compass,
  Cpu,
  Download,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { ExperimentMemoryState } from '../lib/experimentEngine';
import {
  fetchDataHealth,
  fetchGeminiStatus,
  formatThaiDateTime,
  setGeminiModel,
  type DataHealthResponse,
  type DisplayCurrency,
  type GeminiStatusResponse,
  type InstitutionalQuantData,
} from '../lib/apiClient';
import type { MasterTargetTab } from '../lib/masterCatalog500';
import type { SystemModalTab } from '../lib/navigationRouting';
import { MasterBlueprintPanel } from './MasterBlueprintPanel';

interface SettingsSystemModalProps {
  open: boolean;
  initialTab: SystemModalTab;
  onTabChange: (tab: SystemModalTab) => void;
  onClose: () => void;
  onJumpTo: (tab: MasterTargetTab, subTab?: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  currency: DisplayCurrency;
  usdThb: number;
  onToggleCurrency: () => void;
  institutional: InstitutionalQuantData | null;
  memory: ExperimentMemoryState | null;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const SettingsSystemModal: React.FC<SettingsSystemModalProps> = ({
  open,
  initialTab,
  onTabChange,
  onClose,
  onJumpTo,
  theme,
  onToggleTheme,
  currency,
  usdThb,
  onToggleCurrency,
  institutional,
  memory,
  onNotify,
}) => {
  const [expertOpen, setExpertOpen] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatusResponse | null>(null);
  const [dataHealth, setDataHealth] = useState<DataHealthResponse | null>(null);
  const [refreshingHealth, setRefreshingHealth] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [cloudUser, setCloudUser] = useState<{
    uid: string;
    email: string | null;
    displayName: string | null;
  } | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);

  useEffect(() => {
    const syncApi = window.ALINA_CLOUD_SYNC;
    if (!syncApi) return;
    setCloudUser(syncApi.getUser());
    return syncApi.onAuth((u) => {
      setCloudUser(u ? { uid: u.uid, email: u.email, displayName: u.displayName } : null);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all([fetchGeminiStatus(), fetchDataHealth(false)]).then(([st, dh]) => {
      if (!active) return;
      if (st) setGeminiStatus(st);
      if (dh) setDataHealth(dh);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  async function handleRefreshHealth() {
    setRefreshingHealth(true);
    try {
      const dh = await fetchDataHealth(true);
      if (dh) setDataHealth(dh);
      onNotify('อัปเดตสถานะแหล่งข้อมูลสาธารณะล่าสุดแล้ว', 'success');
    } finally {
      setRefreshingHealth(false);
    }
  }

  async function handleModelSelect(nextModel: string) {
    setSavingModel(true);
    try {
      const res = await setGeminiModel(nextModel);
      if (res && res.ok) {
        setGeminiStatus(res);
        onNotify(
          nextModel === 'auto'
            ? 'ตั้งค่าสมอง Gemini เป็นโหมดเลือกโมเดลอัตโนมัติ (Auto-Discover) แล้ว'
            : `เปลี่ยนโมเดล Gemini เป็น ${nextModel} เรียบร้อย`,
          'success'
        );
      } else {
        onNotify(res?.error || 'เปลี่ยนโมเดล Gemini ไม่สำเร็จ', 'error');
      }
    } finally {
      setSavingModel(false);
    }
  }

  if (!open) return null;

  const hrpWeights = Object.entries(institutional?.hrp_portfolio?.weights || {}).sort(
    (a, b) => b[1] - a[1]
  );

  async function handleCloudSignIn() {
    const api = window.ALINA_CLOUD_SYNC;
    if (!api) {
      onNotify(
        'โหมด Cloud Sync ยังไม่พร้อมใช้งานในสภาพแวดล้อมนี้ (ข้อมูลยังบันทึกในเครื่องได้เต็มที่)',
        'info'
      );
      return;
    }
    setSyncingCloud(true);
    try {
      await api.signIn();
      onNotify('เชื่อมต่อบัญชี Google Cloud Sync เรียบร้อยแล้ว', 'success');
    } catch {
      onNotify('ยกเลิกการเข้าสู่ระบบ หรือเบราว์เซอร์บล็อกหน้าต่างป๊อปอัป', 'error');
    } finally {
      setSyncingCloud(false);
    }
  }

  async function handleCloudPush() {
    const api = window.ALINA_CLOUD_SYNC;
    if (!api || !cloudUser) return;
    setSyncingCloud(true);
    try {
      const latest = memory?.cycles?.[0];
      const res = await api.pushRecords([
        {
          id: `exp_summary_${memory?.totalCycles ?? 0}`,
          category: 'journal',
          title: `ALINA Experiment Summary · รอบที่ ${memory?.totalCycles ?? 0}`,
          symbol: latest?.symbol || 'PORTFOLIO',
          status: 'active',
          numericValue: latest?.championOos?.netReturnPct ?? 0,
          notes: latest?.lessonTh || 'บันทึกผลทดลองอัตโนมัติ',
        },
      ]);
      onNotify(`ซิงก์ข้อมูลขึ้น Cloud สำเร็จ (${res.synced} รายการ)`, 'success');
    } catch {
      onNotify('ไม่สามารถซิงก์ขึ้น Cloud ได้ชั่วคราว ข้อมูลในเครื่องยังปลอดภัยครบถ้วน', 'error');
    } finally {
      setSyncingCloud(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="ตั้งค่า สำรองข้อมูล และศูนย์รวมระบบ 500 ข้อ"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-5xl flex-col border-l border-slate-200 bg-slate-50 shadow-2xl dark:border-slate-800 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                ตั้งค่า · สำรองข้อมูล &amp; ศูนย์รวมระบบ 500 ข้อ
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                จัดการธีม สำรองไฟล์ JSON ซิงก์ข้ามเครื่อง และค้นหาเครื่องมือทั้งหมด #001–#500
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="แท็บตั้งค่าและศูนย์ระบบ"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950"
            >
              <button
                type="button"
                role="tab"
                aria-selected={initialTab === 'settings'}
                onClick={() => onTabChange('settings')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-medium transition ${
                  initialTab === 'settings'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                ตั้งค่า &amp; สำรองข้อมูล
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={initialTab === 'catalog_500'}
                onClick={() => onTabChange('catalog_500')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-medium transition ${
                  initialTab === 'catalog_500'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                ศูนย์ระบบ 500 ข้อ
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างตั้งค่า"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {initialTab === 'settings' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* Backup, Currency & Theme */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    บันทึกถาวร · สกุลเงินแสดงผล &amp; ธีมหน้าจอ
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    ประวัติการทดลอง Walk-Forward สุสานสูตรพัง และพอร์ตจำลองถูกบันทึกลงดิสก์อัตโนมัติ ส่งออกเป็น JSON หรือสลับหน่วยเงิน ฿ THB / $ USD ได้ทันที
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <a
                      href="/api/lab/export"
                      download="alina-clean-memory-export.json"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                    >
                      <Download className="h-3.5 w-3.5" />
                      ดาวน์โหลด JSON
                    </a>
                    <button
                      type="button"
                      onClick={onToggleCurrency}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 font-mono text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {currency === 'THB' ? 'สกุลเงิน: ฿ THB → $ USD' : 'สกุลเงิน: $ USD → ฿ THB'}
                      <span className="text-slate-400">(฿{usdThb.toFixed(2)})</span>
                    </button>
                    <button
                      type="button"
                      onClick={onToggleTheme}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {theme === 'dark' ? (
                        <Sun className="h-3.5 w-3.5" />
                      ) : (
                        <Moon className="h-3.5 w-3.5" />
                      )}
                      {theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
                    </button>
                  </div>
                </section>

                {/* Optional Firebase Cloud Sync */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-2">
                    {cloudUser ? (
                      <Cloud className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <CloudOff className="h-4 w-4 text-slate-400" />
                    )}
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      ซิงก์ข้ามเครื่อง (เลือกเปิด-ปิดเองได้)
                    </h3>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    ค่าเริ่มต้นเก็บข้อมูลปลอดภัยในเครื่องและเซิร์ฟเวอร์โดยไม่ต้องล็อกอิน หากต้องการซิงก์ข้ามเครื่องสามารถเชื่อมต่อ Google ได้ที่นี่
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {cloudUser ? (
                      <>
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          เชื่อมต่อแล้ว: {cloudUser.email || cloudUser.displayName}
                        </span>
                        <button
                          type="button"
                          disabled={syncingCloud}
                          onClick={handleCloudPush}
                          className="min-h-[38px] rounded-lg bg-sky-600 px-3.5 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                        >
                          ซิงก์ผลทดลองตอนนี้
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await window.ALINA_CLOUD_SYNC?.signOut();
                            onNotify(
                              'ออกจากระบบ Cloud Sync แล้ว (กลับไปใช้โหมดในเครื่อง)',
                              'info'
                            );
                          }}
                          className="min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                        >
                          ปิดซิงก์
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={syncingCloud}
                        onClick={handleCloudSignIn}
                        className="min-h-[38px] rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {syncingCloud
                          ? 'กำลังเชื่อมต่อ...'
                          : 'เปิด Cloud Sync ด้วยบัญชี Google (ไม่บังคับ)'}
                      </button>
                    )}
                  </div>
                </section>
              </div>

              {/* Flexible Gemini AI Brain & Tool Calling Configuration (Zero Raw Key Input UI) */}
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {geminiStatus?.configured ? (
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                    ) : (
                      <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                    )}
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        สมองหลัก Gemini Co-Brain (รองรับทุกโมเดล + ดึงข้อมูลจริงผ่าน 5 Tools อัตโนมัติ)
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                        {geminiStatus?.configured
                          ? `เชื่อมต่อ API Key จาก Server Secrets เรียบร้อย (กำลังใช้: ${geminiStatus.activeModel || geminiStatus.lastWorkingModel || 'auto'}) — ไม่ล็อกตายตัวกับโมเดลใด เลือกสลับหรือให้ระบบค้นหาโมเดลที่พร้อมใช้งานได้เอง`
                          : 'ปัจจุบันทำงานด้วย Local Quant Officer — หากต้องการเปิด Gemini Co-Brain ให้ใส่คีย์ใน AI Studio Settings > Secrets ชื่อ GEMINI_API_KEY (ระบบไม่เก็บคีย์บนเบราว์เซอร์เพื่อความปลอดภัย)'}
                      </p>
                    </div>
                  </div>
                </div>

                {geminiStatus?.configWarningTh && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{geminiStatus.configWarningTh}</span>
                  </div>
                )}

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                  <label className="block sm:col-span-6">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      เลือกโมเดล Gemini (ไม่ล็อกสเปค)
                    </span>
                    <select
                      aria-label="เลือกโมเดล Gemini"
                      disabled={savingModel}
                      value={geminiStatus?.preferredUserModel || 'auto'}
                      onChange={(e) => void handleModelSelect(e.target.value)}
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="auto">auto (ค้นหาและสลับโมเดลที่พร้อมใช้งานอัตโนมัติ)</option>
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
                  </label>
                  <div className="text-xs text-slate-500 dark:text-slate-400 sm:col-span-6">
                    <div>
                      <strong>เครื่องมือที่ Gemini เรียกใช้เองได้:</strong> ราคาสด 24h · เปรียบเทียบ Adaptive vs Non-Adaptive · อันดับทีมบอท · คลังข้อมูล Alpha Vault · พอร์ตจำลอง
                    </div>
                  </div>
                </div>

                {dataHealth?.geminiState && (
                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800 sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="text-[11px] text-slate-500">สายสำรองอัตโนมัติ (Failover Chain)</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        Gemini ({dataHealth.geminiState.hasKey ? 'ON' : 'OFF'}) → Groq ({dataHealth.geminiState.hasGroqKey ? 'ON' : 'OFF'}) → OpenRouter ({dataHealth.geminiState.hasOpenRouterKey ? 'ON' : 'OFF'}) → Local Quant
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="text-[11px] text-slate-500">Quota Guard / นาที</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        ใช้ไป {dataHealth.geminiState.quota?.usedLastMin ?? 0} / {dataHealth.geminiState.quota?.maxPerMin ?? 8} ครั้ง (เหลือ {dataHealth.geminiState.quota?.remainingMin ?? 8})
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                      <div className="text-[11px] text-slate-500">Quota Guard / วัน</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        ใช้ไป {dataHealth.geminiState.quota?.usedToday ?? 0} / {dataHealth.geminiState.quota?.maxPerDay ?? 360} ครั้ง (เหลือ {dataHealth.geminiState.quota?.remainingDay ?? 360})
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Keyless Live Data Health Telemetry */}
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        สุขภาพฟีดข้อมูลตลาดสาธารณะ ({dataHealth?.okCount ?? 0}/{dataHealth?.totalFeeds ?? 9} แหล่งออนไลน์)
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        ไม่ใช้คีย์: {dataHealth?.keylessOkCount ?? 0}/{dataHealth?.keylessTotal ?? 6} OK · อัปเดต {formatThaiDateTime(dataHealth?.updatedUtc)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingHealth}
                    onClick={() => void handleRefreshHealth()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingHealth ? 'animate-spin' : ''}`} />
                    ตรวจฟีดสดใหม่
                  </button>
                </div>

                {dataHealth?.feeds?.length ? (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {dataHealth.feeds.map((f) => (
                      <div key={f.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-slate-900 dark:text-slate-100">{f.label}</span>
                          <span
                            className={`shrink-0 font-mono text-[11px] font-semibold ${
                              f.status === 'OK'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : f.status === 'FALLBACK'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {f.status}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{f.detailTh}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>

              {/* Collapsible Institutional Quant Diagnostics */}
              <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setExpertOpen((v) => !v)}
                  aria-expanded={expertOpen}
                  className="flex min-h-[56px] w-full items-center justify-between px-5 py-3.5 text-left"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      ลิ้นชักโหมดผู้เชี่ยวชาญ (Institutional Quant Diagnostics)
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      ดูค่าสถิติเชิงลึก CPCV PBO · DSR · สัดส่วนพอร์ต Ledoit-Wolf HRP
                    </div>
                  </div>
                  {expertOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500" />
                  )}
                </button>

                {expertOpen && (
                  <div className="space-y-4 border-t border-slate-200 p-5 text-xs dark:border-slate-800">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          โอกาสฟิตอดีตหลอก (CPCV PBO)
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          {institutional?.cpcv_pbo?.pbo_pct?.toFixed(1) ?? '—'}%
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          ยิ่งเกิน 50% แปลว่าสูตรย้อนหลังเสี่ยงหลอกสูง ต้องวัดด้วยข้อมูลจริง OOS เท่านั้น
                        </p>
                      </div>

                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          โอกาสชนะไม่ใช่ฟลุ๊ค (Deflated Sharpe)
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                          {institutional?.dsr?.dsr_prob !== undefined
                            ? `${(institutional.dsr.dsr_prob * 100).toFixed(1)}%`
                            : '—'}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          ประเมินหลังหักจำนวนสูตรที่ลองสุ่มไปแล้ว (ยิ่งใกล้ 95% ยิ่งมั่นใจ)
                        </p>
                      </div>

                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          ความผันผวนพอร์ต HRP ต่อปี
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                          {institutional?.hrp_portfolio?.portfolio_vol_ann_pct?.toFixed(1) ?? '—'}%
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          จัดน้ำหนักกระจายความเสี่ยงแบบ Ledoit-Wolf Shrinkage
                        </p>
                      </div>
                    </div>

                    {hrpWeights.length > 0 && (
                      <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          น้ำหนักกระจายความเสี่ยงแนะนำ (Ledoit-Wolf HRP)
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {hrpWeights.slice(0, 8).map(([sym, w]) => (
                            <span key={sym}>
                              {sym}: {(w * 100).toFixed(1)}%
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          ) : (
            <MasterBlueprintPanel
              onJumpTo={(tab, sub) => {
                onJumpTo(tab, sub);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
