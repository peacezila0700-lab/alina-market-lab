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
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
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
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

let currentUser: User | null = null;
let authReady = false;
const authListeners = new Set<(u: User | null) => void>();

onAuthStateChanged(auth, (u) => {
  currentUser = u;
  authReady = true;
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
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        ownerId: user.uid,
        storageMode: 'cloud',
        theme: document.documentElement.classList.contains('light') ? 'light' : 'dark',
        maxOrderUsd: 15000,
        maxDailyLossPct: 3.0,
        maxAssetWeightPct: 25.0,
        maxOrdersPerMin: 12,
        killSwitchActive: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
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
    try {
      await setDoc(doc(db, 'users', user.uid, 'records', safeId), {
        ownerId: user.uid,
        category: r.category,
        title: String(r.title || 'Untitled').slice(0, 240),
        symbol: String(r.symbol || '').slice(0, 32),
        status: r.status || 'active',
        numericValue: Number.isFinite(Number(r.numericValue)) ? Number(r.numericValue) : 0,
        notes: String(r.notes || '').slice(0, 4000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      synced++;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, recPath);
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
  venue: 'local_paper' | 'binance_testnet' | 'okx_demo';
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
  };
}
