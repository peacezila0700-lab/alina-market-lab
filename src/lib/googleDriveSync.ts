import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from '../firebaseSync';
import { ALINA_DRIVE_BRIEF_NAME } from './geminiDriveBrief';

// Least-privilege scope: access ONLY files created or opened by this app
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

export interface DriveBriefFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

const driveProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  driveProvider.addScope(scope);
}
driveProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory access token cache ONLY (never localStorage or sessionStorage)
let isSigningIn = false;
let cachedDriveAccessToken: string | null = null;

export function initDriveAuth(
  onAuthSuccess?: (user: User, accessToken: string) => void,
  onAuthSignedOut?: () => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedDriveAccessToken) {
      onAuthSuccess?.(user, cachedDriveAccessToken);
    } else if (!isSigningIn) {
      cachedDriveAccessToken = null;
      onAuthSignedOut?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่ได้รับสิทธิ์การเชื่อมต่อ Google Drive กรุณาลองเข้าสู่ระบบอีกครั้ง');
    }
    cachedDriveAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedDriveAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getCachedDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedDriveAccessToken = null;
  await signOut(auth);
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'สิทธิ์เชื่อมต่อ Google Drive หมดอายุ กรุณาลงชื่อเข้าใช้ใหม่อีกครั้ง') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

async function handleDriveResponse(res: Response): Promise<any> {
  if (res.status === 401) {
    cachedDriveAccessToken = null;
    throw new DriveAuthExpiredError();
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || detail;
    } catch {
      /* keep raw text */
    }
    throw new Error(`Google Drive API (${res.status}): ${detail.slice(0, 220)}`);
  }
  return text ? JSON.parse(text) : {};
}

export async function findExistingAlinaBriefDoc(
  accessToken: string,
  fileName = ALINA_DRIVE_BRIEF_NAME
): Promise<DriveBriefFileMeta | null> {
  const safeName = fileName.replace(/'/g, "\\'");
  const q = `name='${safeName}' and mimeType='application/vnd.google-apps.document' and trashed=false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('files(id,name,modifiedTime,webViewLink)')}&orderBy=modifiedTime%20desc&pageSize=5`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await handleDriveResponse(res);
  const files: DriveBriefFileMeta[] = Array.isArray(data?.files) ? data.files : [];
  return files[0] || null;
}

export async function createAlinaBriefDoc(
  accessToken: string,
  htmlContent: string,
  fileName = ALINA_DRIVE_BRIEF_NAME
): Promise<DriveBriefFileMeta> {
  const boundary = `alina_brief_boundary_${Date.now()}`;
  const metadata = {
    name: fileName,
    mimeType: 'application/vnd.google-apps.document',
    description: 'Live market snapshot & reasoning brief synced from ALINA Market Lab for Gemini App analysis.',
  };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlContent,
    `--${boundary}--`,
  ].join('\r\n');

  const url = `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${encodeURIComponent('id,name,modifiedTime,webViewLink')}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });
  return (await handleDriveResponse(res)) as DriveBriefFileMeta;
}

export async function updateAlinaBriefDoc(
  accessToken: string,
  fileId: string,
  htmlContent: string
): Promise<DriveBriefFileMeta> {
  const url = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent('id,name,modifiedTime,webViewLink')}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'text/html; charset=UTF-8',
    },
    body: htmlContent,
  });
  return (await handleDriveResponse(res)) as DriveBriefFileMeta;
}
