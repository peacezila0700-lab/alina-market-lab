import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { fetchGeminiDossierSnapshot, formatThaiDateTime } from '../../lib/apiClient';
import {
  ALINA_DRIVE_BRIEF_NAME,
  buildGeminiAppStarterPrompt,
  buildGeminiDriveBrief,
  type GeminiDossierServerSnapshot,
} from '../../lib/geminiDriveBrief';
import {
  createAlinaBriefDoc,
  DriveAuthExpiredError,
  findExistingAlinaBriefDoc,
  initDriveAuth,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  updateAlinaBriefDoc,
  type DriveBriefFileMeta,
} from '../../lib/googleDriveSync';

export const GeminiDriveBridgePanel: React.FC = () => {
  const ws = useWorkspace();

  // Auth state (strictly gated; no mock Drive files before sign-in)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Live Drive file metadata state
  const [checkingFile, setCheckingFile] = useState(false);
  const [existingDoc, setExistingDoc] = useState<DriveBriefFileMeta | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Mandatory explicit confirmation dialog state before Drive write/overwrite
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Prompt helper & preview state
  const [focusAsset, setFocusAsset] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [showGemGuide, setShowGemGuide] = useState(false);

  // Full 7-Section Server Institutional Dossier Snapshot (OHLCV structure, Orderflow, Liq Clusters, Macro Liq, Options IV)
  const [dossierSnapshot, setDossierSnapshot] = useState<GeminiDossierServerSnapshot | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(true);

  const loadDossierSnapshot = useCallback(async (forceRefresh = false) => {
    setLoadingDossier(true);
    try {
      const snap = await fetchGeminiDossierSnapshot(forceRefresh);
      if (snap?.ok) {
        setDossierSnapshot(snap);
      }
      return snap;
    } finally {
      setLoadingDossier(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingDossier(true);
    void fetchGeminiDossierSnapshot(false)
      .then((snap) => {
        if (active && snap?.ok) {
          setDossierSnapshot(snap);
        }
      })
      .finally(() => {
        if (active) setLoadingDossier(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const briefBundle = useMemo(
    () =>
      buildGeminiDriveBrief({
        currency: ws.currency,
        usdThb: ws.usdThb,
        bootstrap: ws.effectiveBootstrap,
        omega: ws.omega,
        paper: ws.paper,
        autoGuard: ws.autoGuard,
        rumorReplay: ws.rumorReplay,
        integrity: ws.systemIntegrity,
        investHub: ws.investHub,
        memory: ws.memory,
        botsSummary: ws.botsSummary,
        botRows: ws.botRows,
        dossier: dossierSnapshot,
      }),
    [
      ws.currency,
      ws.usdThb,
      ws.effectiveBootstrap,
      ws.omega,
      ws.paper,
      ws.autoGuard,
      ws.rumorReplay,
      ws.systemIntegrity,
      ws.investHub,
      ws.memory,
      ws.botsSummary,
      ws.botRows,
      dossierSnapshot,
    ]
  );

  const starterPrompt = useMemo(() => buildGeminiAppStarterPrompt(focusAsset), [focusAsset]);

  const checkExistingBriefOnDrive = useCallback(async (token: string) => {
    setCheckingFile(true);
    setDriveError(null);
    try {
      const found = await findExistingAlinaBriefDoc(token, ALINA_DRIVE_BRIEF_NAME);
      setExistingDoc(found);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setAccessToken(null);
        setNeedsAuth(true);
        setExistingDoc(null);
        setAuthNotice(err.message);
      } else {
        setDriveError(err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบไฟล์บน Google Drive ได้ชั่วคราว');
      }
    } finally {
      setCheckingFile(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initDriveAuth(
      (signedInUser, token) => {
        setDriveUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void checkExistingBriefOnDrive(token);
      },
      () => {
        setDriveUser(null);
        setAccessToken(null);
        setExistingDoc(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, [checkExistingBriefOnDrive]);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setDriveError(null);
    try {
      const result = await signInWithGoogleDrive();
      setDriveUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      ws.notify('เชื่อมต่อ Google Drive สำเร็จ พร้อมซิงก์ไฟล์สรุปตลาดแล้ว', 'success');
      await checkExistingBriefOnDrive(result.accessToken);
    } catch (err) {
      const msg =
        err instanceof Error && /popup-closed|cancelled/i.test(err.message)
          ? 'หน้าต่างลงชื่อเข้าใช้ถูกปิดก่อนเสร็จสิ้น กรุณาลองกดอีกครั้ง'
          : 'ไม่สามารถเชื่อมต่อ Google Drive ได้ กรุณาอนุญาต Pop-up แล้วลองใหม่อีกครั้ง';
      setAuthNotice(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutGoogleDrive();
      setDriveUser(null);
      setAccessToken(null);
      setExistingDoc(null);
      setNeedsAuth(true);
      setConfirmOpen(false);
      ws.notify('ยกเลิกการเชื่อมต่อ Google Drive แล้ว', 'info');
    } catch {
      ws.notify('ไม่สามารถออกจากระบบได้ชั่วคราว', 'error');
    }
  };

  const handleConfirmSyncToDrive = async () => {
    if (!accessToken || syncing) return;
    setSyncing(true);
    setDriveError(null);
    try {
      // Refresh live 7-section institutional dossier snapshot right at confirm time
      const latestDossier = (await loadDossierSnapshot(true)) || dossierSnapshot;

      const freshBrief = buildGeminiDriveBrief({
        generatedUtc: new Date().toISOString(),
        currency: ws.currency,
        usdThb: ws.usdThb,
        bootstrap: ws.effectiveBootstrap,
        omega: ws.omega,
        paper: ws.paper,
        autoGuard: ws.autoGuard,
        rumorReplay: ws.rumorReplay,
        integrity: ws.systemIntegrity,
        investHub: ws.investHub,
        memory: ws.memory,
        botsSummary: ws.botsSummary,
        botRows: ws.botRows,
        dossier: latestDossier,
      });

      const saved = existingDoc
        ? await updateAlinaBriefDoc(accessToken, existingDoc.id, freshBrief.html)
        : await createAlinaBriefDoc(accessToken, freshBrief.html, ALINA_DRIVE_BRIEF_NAME);

      setExistingDoc(saved);
      setConfirmOpen(false);
      ws.notify(
        existingDoc
          ? `อัปเดตไฟล์ ${ALINA_DRIVE_BRIEF_NAME} บน Google Drive เรียบร้อยแล้ว`
          : `สร้างไฟล์ ${ALINA_DRIVE_BRIEF_NAME} บน Google Drive เรียบร้อยแล้ว`,
        'success'
      );
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setAccessToken(null);
        setNeedsAuth(true);
        setExistingDoc(null);
        setConfirmOpen(false);
        setAuthNotice(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'อัปเดตไฟล์ขึ้น Google Drive ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      ws.notify(`คัดลอก ${label} เรียบร้อยแล้ว`, 'success');
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      ws.notify('เบราว์เซอร์ไม่อนุญาตคัดลอกอัตโนมัติ กรุณากดเปิดดูแล้วคัดลอกเอง', 'error');
    }
  };

  return (
    <section
      aria-label="เชื่อมต่อ Google Drive สำหรับแอป Gemini"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top Bar */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
            <FileText className="h-3.5 w-3.5" />
            <span>Institutional Discretionary Dossier 7 หมวด — ซิงก์ขึ้น Google Drive ให้แอป Gemini อ่านตรง</span>
          </div>
          <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
            ส่งแฟ้มข้อมูลสถาบันและตำราตัดสินใจขึ้น <span className="font-mono text-sm">{ALINA_DRIVE_BRIEF_NAME}</span>
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            รวบรวมตำรา IF-THEN + ผลทดลอง Core-Satellite 80/20, สภาพคล่อง Fed, โครงสร้างราคา OHLCV, จุดกวาด Liquidation, Options IV, ข่าวลือ และกรอบบังคับโต้วาที Bull vs Bear (TradingAgents) ไว้ในไฟล์เดียว
          </p>
        </div>

        {!needsAuth && driveUser && (
          <div className="flex shrink-0 items-center gap-2">
            <span className="max-w-[190px] truncate text-xs text-slate-500 dark:text-slate-400" title={driveUser.email || ''}>
              {driveUser.email || driveUser.displayName || 'เชื่อมต่อแล้ว'}
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>ตัดการเชื่อมต่อ</span>
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="p-5">
        {isCheckingAuth ? (
          <div className="flex items-center gap-2.5 py-3 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>กำลังตรวจสอบสถานะการเชื่อมต่อ Google Drive...</span>
          </div>
        ) : needsAuth ? (
          /* Signed-Out Connect Screen (Official Sign in with Google button, zero fake Drive data) */
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                เชื่อมต่อ Google Drive เพื่อสร้างและอัปเดตไฟล์สรุปให้แอป Gemini
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                ระบบขอสิทธิ์เฉพาะไฟล์ <span className="font-mono">{ALINA_DRIVE_BRIEF_NAME}</span> ที่แอปนี้สร้างขึ้นเท่านั้น (ไม่เข้าถึงไฟล์ส่วนตัวอื่นบน Drive) และจะถามยืนยันทุกครั้งก่อนสร้างหรือเขียนทับเอกสาร
              </p>
              {authNotice && (
                <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{authNotice}</span>
                </div>
              )}
            </div>

            {/* Official Google Sign-In Button Styling */}
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={isLoggingIn}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 shadow-xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {isLoggingIn ? (
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              ) : (
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
              )}
              <span>{isLoggingIn ? 'กำลังเชื่อมต่อ...' : 'Sign in with Google'}</span>
            </button>
          </div>
        ) : (
          /* Signed-In Real Live Google Drive Status & Controls */
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                {checkingFile ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                    <span>กำลังตรวจหาไฟล์ {ALINA_DRIVE_BRIEF_NAME} บน Google Drive...</span>
                  </div>
                ) : existingDoc ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>พร้อมอ่านใน Google Drive: {existingDoc.name}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        อัปเดตล่าสุด:{' '}
                        <strong className="font-medium text-slate-700 dark:text-slate-200">
                          {formatThaiDateTime(existingDoc.modifiedTime)}
                        </strong>
                      </span>
                      {existingDoc.webViewLink && (
                        <a
                          href={existingDoc.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          <span>เปิดดูเอกสารใน Google Docs</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      ยังไม่มีไฟล์ {ALINA_DRIVE_BRIEF_NAME} บน Google Drive
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      กดปุ่มด้านขวาเพื่อสร้างเอกสารสรุปตลาดฉบับแรกให้แอป Gemini อ่านได้ทันที
                    </p>
                  </>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {accessToken && (
                  <button
                    type="button"
                    onClick={() => void checkExistingBriefOnDrive(accessToken)}
                    disabled={checkingFile}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingFile ? 'animate-spin' : ''}`} />
                    <span>เช็กไฟล์</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  disabled={checkingFile || syncing}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <CloudUpload className="h-4 w-4" />
                  <span>{existingDoc ? 'อัปเดตข้อมูลสดขึ้น Drive' : 'สร้างไฟล์สรุปบน Drive'}</span>
                </button>
              </div>
            </div>

            {driveError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{driveError}</span>
              </div>
            )}
          </div>
        )}

        {/* Ready-to-Use Gemini App Starter Prompt + Gem Instruction + Brief Preview */}
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800/80">
          {/* Clean 7-Section Completeness Line */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {loadingDossier ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              <span className="font-medium text-slate-800 dark:text-slate-100">
                {loadingDossier
                  ? 'กำลังรวมข้อมูลสถาบัน 7 หมวด (OHLCV, Orderflow, Liquidation, Options IV)...'
                  : `พร้อมส่งครบ ${briefBundle.sectionsSummary.length} หมวดสถาบัน`}
              </span>
              {!loadingDossier && (
                <span className="text-slate-500 dark:text-slate-400">
                  · โครงสร้างราคา {briefBundle.completeness.structuresCount} สินทรัพย์
                  {briefBundle.completeness.hasMacroLiquidity ? ' · Macro Liquidity' : ''}
                  {briefBundle.completeness.hasOrderflowLiq ? ' · Orderflow & Liq Map' : ''}
                  {briefBundle.completeness.hasOptionsIv ? ' · Deribit IV' : ''}
                  {briefBundle.completeness.hasSectorsSqueeze ? ' · Sectors & Squeeze' : ''}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadDossierSnapshot(true)}
              disabled={loadingDossier}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-400 whitespace-nowrap"
            >
              <RefreshCw className={`h-3 w-3 ${loadingDossier ? 'animate-spin' : ''}`} />
              <span>รีเฟรชข้อมูล 7 หมวด</span>
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
              คำสั่งเปิดแชตใหม่ในแอป Gemini (บังคับอ่าน Dossier 7 หมวด + โต้วาที Bull vs Bear ก่อนตัดสินใจ)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={focusAsset}
                onChange={(e) => setFocusAsset(e.target.value)}
                placeholder="เจาะจงสินทรัพย์ เช่น BTC, GOLD (ไม่ใส่ก็ได้)"
                aria-label="สินทรัพย์ที่ต้องการให้แอป Gemini เน้นวิเคราะห์"
                className="h-8 w-64 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleCopyText('prompt', starterPrompt, 'คำสั่งสำหรับแอป Gemini')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 whitespace-nowrap"
              >
                {copiedKey === 'prompt' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'prompt' ? 'คัดลอกแล้ว' : 'คัดลอกคำสั่งเปิดแชต Gemini'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGemGuide((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" />
              <span>{showGemGuide ? 'ซ่อนสูตรตั้ง Gemini Gem' : 'ดูสูตรตั้ง Gemini Gem (ตั้งครั้งเดียว)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showPreview ? 'ซ่อนตัวอย่างเอกสาร' : 'ดูตัวอย่างข้อมูลที่จะส่งขึ้น Drive'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyText('brief', briefBundle.markdown, 'เนื้อหาสรุปทั้งฉบับ')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {copiedKey === 'brief' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'brief' ? 'คัดลอกเนื้อหาแล้ว' : 'คัดลอกเนื้อหาสรุป (สำรอง)'}</span>
            </button>
          </div>

          {showGemGuide && (
            <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                  สูตรตั้งค่า Gemini Gem (ตั้ง 1 ครั้งในแอป Gemini เพื่อให้ยึดไฟล์ Drive เป็นฐานเสมอ)
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyText('gem', briefBundle.geminiGemInstructionTh, 'สูตรตั้ง Gemini Gem')}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-300 bg-white px-2.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
                >
                  {copiedKey === 'gem' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedKey === 'gem' ? 'คัดลอกแล้ว' : 'คัดลอกสูตร Gem'}</span>
                </button>
              </div>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {briefBundle.geminiGemInstructionTh}
              </pre>
            </div>
          )}

          {showPreview && (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <pre className="whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                {briefBundle.markdown}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* MANDATORY Explicit Confirmation Dialog before Creating/Updating Google Drive Document */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-sync-confirm-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4
                  id="drive-sync-confirm-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  {existingDoc
                    ? `ยืนยันการอัปเดตเนื้อหาในไฟล์ "${ALINA_DRIVE_BRIEF_NAME}"?`
                    : `ยืนยันการสร้างเอกสารใหม่ "${ALINA_DRIVE_BRIEF_NAME}" บน Google Drive?`}
                </h4>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {existingDoc
                    ? `ระบบจะเขียนทับเนื้อหาเดิมของไฟล์ ${existingDoc.name} (อัปเดตครั้งก่อน ${formatThaiDateTime(existingDoc.modifiedTime)}) ด้วยข้อมูลตลาดและเหตุผลชุดล่าสุด`
                    : 'ระบบจะสร้าง Google Doc ใหม่ 1 ไฟล์บน Google Drive ของคุณ เพื่อใช้เป็นฐานข้อมูลสดสำหรับแอป Gemini'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !syncing && setConfirmOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                aria-label="ปิดหน้าต่างยืนยัน"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                หัวข้อข้อมูลที่จะบันทึกลงเอกสาร ({briefBundle.sectionsSummary.length} หมวด)
              </div>
              <ul className="mt-2 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {briefBundle.sectionsSummary.map((sec) => (
                  <li key={sec} className="flex items-start gap-1.5">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                    <span>{sec}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => setConfirmOpen(false)}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleConfirmSyncToDrive()}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {syncing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>กำลังบันทึกขึ้น Google Drive...</span>
                  </>
                ) : (
                  <span>{existingDoc ? 'ยืนยันเขียนทับไฟล์บน Drive' : 'ยืนยันสร้างไฟล์บน Drive'}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
