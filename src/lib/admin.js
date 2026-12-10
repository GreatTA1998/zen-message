import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/** Firebase Admin from `FIREBASE_SERVICE_ACCOUNT` JSON. Replaces the REST adapter for new host routes. */
export function adminApp(keyJson = process.env.FIREBASE_SERVICE_ACCOUNT) {
  if (getApps().length) return getApp();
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
