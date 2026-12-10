import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/** Firebase Admin from `FIREBASE_SERVICE_ACCOUNT` JSON. Emulator hosts alone are enough for local seed/tests. */
export function adminApp(keyJson = process.env.FIREBASE_SERVICE_ACCOUNT) {
  if (getApps().length) return getApp();
  const emu = process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!keyJson && emu) {
    const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'project-z-e00fd';
    return initializeApp({ projectId });
  }
  if (!keyJson) {
    const err = new Error('FIREBASE_SERVICE_ACCOUNT missing');
    err.code = 'admin_unconfigured';
    throw err;
  }
  const key = typeof keyJson === 'string' ? JSON.parse(keyJson) : keyJson;
  return initializeApp({ credential: cert(key), projectId: key.project_id });
}

export function adminAuth(keyJson) { return getAuth(adminApp(keyJson)); }
export function adminDb(keyJson) { return getFirestore(adminApp(keyJson)); }
