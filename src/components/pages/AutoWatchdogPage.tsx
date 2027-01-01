import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Info,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AutoAlertRuleType,
  AutoGuardState,
  SystemIntegrityReport,
} from '../../lib/apiClient';
import { formatThaiDateTime } from '../../lib/apiClient';

interface AutoWatchdogPageProps {
  autoGuard: AutoGuardState | null;
  integrity: SystemIntegrityReport | null;
  scanningGuard: boolean;
  onScanAutoGuard: () => void;
  onAckAutoAlerts: () => void;
  onUpdateAutoGuardRules: (payload: Record<string, unknown>) => Promise<boolean>;
}

export const AutoWatchdogPage: React.FC<AutoWatchdogPageProps> = ({
  autoGuard,
  integrity,
  scanningGuard,
  onScanAutoGuard,
  onAckAutoAlerts,
  onUpdateAutoGuardRules,
}) => {
  const [newRuleType, setNewRuleType] = useState<AutoAlertRuleType>('PRICE_BELOW');
  const [newRuleSymbol, setNewRuleSymbol] = useState('BTC');
  const [newRuleThreshold, setNewRuleThreshold] = useState('45000');
  const [newRuleKeyword, setNewRuleKeyword] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  const unreadAlertsCount = useMemo(
    () => (autoGuard?.alerts || []).filter((a) => !a.acknowledged).length,
    [autoGuard?.alerts]
  );

  const handleAddCustomRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRule) return;
    setSavingRule(true);
    try {
      const payload: Record<string, unknown> = {
        action: 'add',
        type: newRuleType,
        severity:
          newRuleType === 'PRICE_BELOW' || newRuleType === 'VIX_ABOVE' ? 'CRITICAL' : 'WARNING',
      };
      if (newRuleType === 'RUMOR_KEYWORD') {
        payload.keyword = newRuleKeyword.trim();
        payload.labelTh = `จับข่าวลือคำว่า "${newRuleKeyword.trim()}"`;
      } else {
        payload.threshold = Number(newRuleThreshold);
        if (
          newRuleType === 'PRICE_BELOW' ||
          newRuleType === 'PRICE_ABOVE' ||
          newRuleType === 'CHANGE_24H_DROP'
        ) {
          payload.symbol = newRuleSymbol;
        }
      }
      const ok = await onUpdateAutoGuardRules(payload);
      if (ok && newRuleType === 'RUMOR_KEYWORD') setNewRuleKeyword('');
    } finally {
      setSavingRule(false);
    }
  };

  return (
    <div data-testid="auto-watchdog-page" className="space-y-6">
      {/* Page Title & Primary Action */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            เฝ้าระวังอัตโนมัติ (Auto Watchdog)
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            สแกนราคา BTC, ดัชนี VIX, อารมณ์ตลาด และข่าวลือด้านความปลอดภัยทุก 2 นาที พร้อมตรวจความสดของข้อมูลทั้งระบบ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unreadAlertsCount > 0 && (
            <button
              type="button"
              onClick={onAckAutoAlerts}
              className="inline-flex min-h-[40px] items-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              รับทราบทั้งหมด ({unreadAlertsCount})
            </button>
          )}
          <button
            type="button"
            disabled={scanningGuard}
            onClick={onScanAutoGuard}
            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanningGuard ? 'animate-spin' : ''}`} />
            สแกนทันที
          </button>
        </div>
      </div>

      {/* Section 1: Triggered Auto Alerts Feed */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {unreadAlertsCount > 0 ? (
              <BellRing className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            ) : (
              <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            )}
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              สัญญาณแจ้งเตือนล่าสุด
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            <span>{autoGuard?.autoEnabled ? 'สแกนอัตโนมัติเปิดอยู่' : 'พักสแกนชั่วคราว'}</span>
            <span aria-hidden="true">·</span>
            <span>สแกนแล้ว {autoGuard?.totalScans ?? 0} รอบ</span>
            <span aria-hidden="true">·</span>
            <span>ล่าสุด {formatThaiDateTime(autoGuard?.lastScanUtc)}</span>
          </div>
        </div>

        {autoGuard && autoGuard.alerts.length > 0 ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {autoGuard.alerts.slice(0, 10).map((al) => {
              const SeverityIcon =
                al.severity === 'CRITICAL'
                  ? AlertTriangle
                  : al.severity === 'WARNING'
                  ? AlertTriangle
                  : Info;
              const toneCls =
                al.severity === 'CRITICAL'
                  ? 'text-rose-600 dark:text-rose-400'
                  : al.severity === 'WARNING'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-sky-600 dark:text-sky-400';
              const severityLabel =
                al.severity === 'CRITICAL'
                  ? 'วิกฤต'
                  : al.severity === 'WARNING'
                  ? 'เฝ้าระวัง'
                  : 'ข้อมูล';
              return (
                <article
                  key={al.id}
                  className={`py-4 first:pt-4 last:pb-0 ${al.acknowledged ? 'opacity-65' : ''}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <SeverityIcon className={`h-4 w-4 shrink-0 ${toneCls}`} />
                      <span className={`text-xs font-semibold ${toneCls}`}>{severityLabel}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {al.titleTh}
                      </h3>
                    </div>
                    <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {al.metricValue ? `${al.metricValue} · ` : ''}
                      {formatThaiDateTime(al.triggeredUtc)}
                    </div>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {al.detailTh}
                  </p>
                  {al.autoBotPaused && (
                    <p className="mt-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                      ระบบสั่งพักบอทพอร์ตจำลอง (Auto-Pilot) ให้อัตโนมัติแล้วเพื่อป้องกันขาดทุน
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            ตลาดยังอยู่ในกรอบปกติ ไม่มีสัญญาณแจ้งเตือนใหม่ในรอบล่าสุด
          </div>
        )}
      </section>

      {/* Section 2: Auto Rules & Custom Rule Creator */}
      {autoGuard && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              กฎเฝ้าระวังอัตโนมัติ ({autoGuard.rules.length} กฎ)
            </h2>
            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoGuard.autoEnabled}
                  onChange={(e) =>
                    void onUpdateAutoGuardRules({
                      action: 'settings',
                      autoEnabled: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                สแกนอัตโนมัติทุก 2 นาที
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoGuard.autoPauseBotOnCritical}
                  onChange={(e) =>
                    void onUpdateAutoGuardRules({
                      action: 'settings',
                      autoPauseBotOnCritical: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                พักบอทพอร์ตจำลองเมื่อเกิดเตือนวิกฤต
              </label>
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {autoGuard.rules.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{r.labelTh}</div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    ระดับ {r.severity === 'CRITICAL' ? 'วิกฤต' : r.severity === 'WARNING' ? 'เฝ้าระวัง' : 'ข้อมูล'}
                    {' · '}
                    {r.isBuiltInAuto ? 'กฎอัตโนมัติมาตรฐาน' : 'กฎที่ตั้งเอง'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateAutoGuardRules({
                        action: 'toggle',
                        ruleId: r.id,
                        enabled: !r.enabled,
                      })
                    }
                    className={`min-h-[34px] rounded-lg border px-3 text-xs font-medium transition ${
                      r.enabled
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                    }`}
                  >
                    {r.enabled ? 'เปิดอยู่' : 'ปิดอยู่'}
                  </button>
                  {!r.isBuiltInAuto && (
                    <button
                      type="button"
                      aria-label={`ลบกฎ ${r.labelTh}`}
                      onClick={() =>
                        void onUpdateAutoGuardRules({
                          action: 'delete',
                          ruleId: r.id,
                        })
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => void handleAddCustomRule(e)}
            className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-200 pt-4 dark:border-slate-800"
          >
            <select
              aria-label="ประเภทกฎแจ้งเตือนใหม่"
              value={newRuleType}
              onChange={(e) => setNewRuleType(e.target.value as AutoAlertRuleType)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="PRICE_BELOW">ราคาต่ำกว่า ($)</option>
              <option value="PRICE_ABOVE">ราคาสูงกว่า ($)</option>
              <option value="VIX_ABOVE">VIX สูงกว่า</option>
              <option value="RUMOR_KEYWORD">จับคำค้นข่าวลือ</option>
            </select>

            {(newRuleType === 'PRICE_BELOW' || newRuleType === 'PRICE_ABOVE') && (
              <select
                aria-label="สินทรัพย์ที่เฝ้าดู"
                value={newRuleSymbol}
                onChange={(e) => setNewRuleSymbol(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="BTC">BTC</option>
                <option value="ETH">ETH</option>
                <option value="GOLD">GOLD</option>
                <option value="SPY">SPY</option>
                <option value="NVDA">NVDA</option>
              </select>
            )}

            {newRuleType === 'RUMOR_KEYWORD' ? (
              <input
                type="text"
                value={newRuleKeyword}
                onChange={(e) => setNewRuleKeyword(e.target.value)}
                placeholder="พิมพ์คำค้นข่าวลือ เช่น tether, binance, quantum"
                aria-label="คำค้นข่าวลือ"
                className="min-h-[40px] min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            ) : (
              <input
                type="number"
                step="any"
                value={newRuleThreshold}
                onChange={(e) => setNewRuleThreshold(e.target.value)}
                aria-label="ค่าเกณฑ์แจ้งเตือน"
                className="min-h-[40px] w-32 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            )}

            <button
              type="submit"
              disabled={savingRule}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-4 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              เพิ่มกฎอัตโนมัติ
            </button>
          </form>
        </section>
      )}

      {/* Section 3: Data Integrity Watchdog (Moved here so Overview stays uncluttered) */}
      {integrity && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={`h-4 w-4 ${
                  integrity.overallStatus === 'HEALTHY'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตรวจสอบความถูกต้องของข้อมูลสด (Data Integrity Watchdog)
              </h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              LIVE {integrity.liveQuotesCount}/{integrity.quotesCount} · DELAYED {integrity.delayedQuotesCount} · CACHE {integrity.cacheQuotesCount}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            {integrity.checks.map((chk) => (
              <div key={chk.id} className="flex items-start gap-3">
                <CheckCircle2
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    chk.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span>{chk.labelTh}</span>
                    <span
                      className={`font-mono text-xs font-semibold ${
                        chk.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {chk.ok ? 'ผ่าน' : 'เฝ้าระวัง'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {chk.detailTh}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
