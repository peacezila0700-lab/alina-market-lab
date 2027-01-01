import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const firestoreDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db: Firestore = firestoreDatabaseId
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;

async function testConnection() {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

let currentUser: User | null = null;
let authReady = false;
const authListeners = new Set<(u: User | null) => void>();

onAuthStateChanged(auth, (u) => {
  currentUser = u;
  authReady = true;
  if (u && typeof window !== 'undefined') {
    void testConnection();
  }
  authListeners.forEach((fn) => {
    try {
      fn(u);
    } catch {
      /* noop */
    }
  });
});

async function ensureUserVaultProfile(user: User) {
  const profilePath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const currentTheme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        ownerId: user.uid,
        storageMode: 'cloud',
        theme: currentTheme,
        maxOrderUsd: 15000,
        maxDailyLossPct: 3.0,
        maxAssetWeightPct: 25.0,
        maxOrdersPerMin: 12,
        killSwitchActive: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (existing?.theme !== currentTheme || existing?.storageMode !== 'cloud') {
        await updateDoc(userRef, {
          storageMode: 'cloud',
          theme: currentTheme,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

async function signInWithGoogle() {
  const cred = await signInWithPopup(auth, googleProvider);
  if (cred.user) {
    await ensureUserVaultProfile(cred.user);
  }
  return cred.user;
}

async function logOut() {
  await signOut(auth);
}

async function pushVaultRecords(records: Array<{
  id: string;
  category: 'journal' | 'watchlist_mos' | 'in_app_alert' | 'pinned_news' | 'discipline_30d' | 'paper_order';
  title: string;
  symbol?: string;
  status?: 'open' | 'active' | 'closed' | 'resolved' | 'cancelled';
  numericValue?: number;
  notes?: string;
}>) {
  const user = auth.currentUser;
  if (!authReady || !user) return { synced: 0 };
  await ensureUserVaultProfile(user);
  let synced = 0;
  for (const r of records.slice(0, 25)) {
    const safeId = String(r.id || `rec_${Date.now()}_${synced}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
    const recPath = `users/${user.uid}/records/${safeId}`;
    const recRef = doc(db, 'users', user.uid, 'records', safeId);
    const title = String(r.title || 'Untitled').slice(0, 240);
    const symbol = String(r.symbol || '').slice(0, 32);
    const numericValue = Number.isFinite(Number(r.numericValue)) ? Number(r.numericValue) : 0;
    const notes = String(r.notes || '').slice(0, 4000);
    try {
      const existing = await getDoc(recRef);
      if (!existing.exists()) {
        await setDoc(recRef, {
          ownerId: user.uid,
          category: r.category,
          title,
          symbol,
          status: r.status || 'active',
          numericValue,
          notes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const curStatus = String(existing.data()?.status || '');
        if (curStatus === 'closed' || curStatus === 'resolved') {
          continue;
        }
        await updateDoc(recRef, {
          title,
          symbol,
          numericValue,
          notes,
          updatedAt: serverTimestamp(),
        });
      }
      synced++;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, recPath);
    }
  }
  return { synced };
}

async function pullVaultRecords() {
  const user = auth.currentUser;
  if (!authReady || !user) return [];
  const colPath = `users/${user.uid}/records`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'records'),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

async function appendCloudAuditEvent(ev: {
  id: string;
  eventType: 'ORDER_SUBMITTED' | 'ORDER_BLOCKED' | 'ORDER_FILLED' | 'RECONCILIATION' | 'KILL_SWITCH';
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo' | 'alpaca_paper';
  symbol: string;
  summary: string;
  priceSnapshot: number;
  qty: number;
  riskPassed: boolean;
}) {
  const user = auth.currentUser;
  if (!authReady || !user) return false;
  await ensureUserVaultProfile(user);
  const safeId = String(ev.id || `evt_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  const evPath = `users/${user.uid}/audit_trail/${safeId}`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'audit_trail', safeId), {
      ownerId: user.uid,
      eventType: ev.eventType,
      venue: ev.venue,
      symbol: String(ev.symbol || 'PORTFOLIO').slice(0, 32),
      summary: String(ev.summary || 'Event').slice(0, 600),
      priceSnapshot: Math.max(0, Number(ev.priceSnapshot) || 0),
      qty: Math.max(0, Number(ev.qty) || 0),
      riskPassed: Boolean(ev.riskPassed),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, evPath);
  }
}

async function syncPreferences(prefs: {
  theme?: 'dark' | 'light';
  maxOrderUsd?: number;
  maxDailyLossPct?: number;
  maxAssetWeightPct?: number;
  maxOrdersPerMin?: number;
  killSwitchActive?: boolean;
}) {
  const user = auth.currentUser;
  if (!authReady || !user) return false;
  await ensureUserVaultProfile(user);
  const profilePath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    if (prefs.theme) {
      await updateDoc(userRef, { storageMode: 'cloud', theme: prefs.theme, updatedAt: serverTimestamp() });
    }
    if (
      typeof prefs.maxOrderUsd === 'number' &&
      typeof prefs.maxDailyLossPct === 'number' &&
      typeof prefs.maxAssetWeightPct === 'number' &&
      typeof prefs.maxOrdersPerMin === 'number'
    ) {
      await updateDoc(userRef, {
        maxOrderUsd: Math.min(10000000, Math.max(10, prefs.maxOrderUsd)),
        maxDailyLossPct: Math.min(50, Math.max(0.5, prefs.maxDailyLossPct)),
        maxAssetWeightPct: Math.min(100, Math.max(1, prefs.maxAssetWeightPct)),
        maxOrdersPerMin: Math.min(60, Math.max(1, prefs.maxOrdersPerMin)),
        updatedAt: serverTimestamp(),
      });
    }
    if (typeof prefs.killSwitchActive === 'boolean') {
      await updateDoc(userRef, { killSwitchActive: prefs.killSwitchActive, updatedAt: serverTimestamp() });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

declare global {
  interface Window {
    ALINA_CLOUD_SYNC?: {
      getUser: () => { uid: string; email: string | null; displayName: string | null } | null;
      isReady: () => boolean;
      onAuth: (fn: (u: User | null) => void) => () => void;
      signIn: () => Promise<User | null>;
      signOut: () => Promise<void>;
      pushRecords: typeof pushVaultRecords;
      pullRecords: typeof pullVaultRecords;
      appendAudit: typeof appendCloudAuditEvent;
      syncPreferences: typeof syncPreferences;
    };
  }
}

if (typeof window !== 'undefined') {
  window.ALINA_CLOUD_SYNC = {
    getUser: () =>
      currentUser
        ? { uid: currentUser.uid, email: currentUser.email, displayName: currentUser.displayName }
        : null,
    isReady: () => authReady,
    onAuth: (fn) => {
      authListeners.add(fn);
      if (authReady) fn(currentUser);
      return () => authListeners.delete(fn);
    },
    signIn: signInWithGoogle,
    signOut: logOut,
    pushRecords: pushVaultRecords,
    pullRecords: pullVaultRecords,
    appendAudit: appendCloudAuditEvent,
    syncPreferences,
  };
}
