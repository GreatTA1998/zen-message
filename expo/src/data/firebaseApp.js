import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, inMemoryPersistence, initializeAuth } from 'firebase/auth';
import { firebaseConfig } from './config.js';

const APP = 'zen-auth';
const LINK = 'zen-link';
export const firebaseApp = () => getApps().find((app) => app.name === APP) ?? initializeApp(firebaseConfig, APP);
const linkFirebaseApp = () => getApps().find((app) => app.name === LINK) ?? initializeApp(firebaseConfig, LINK);

/** In-memory Auth on `zen-link` so linking never swaps the Zen session. Web passes the popup resolver. */
export function linkAuth(extra) {
  const app = linkFirebaseApp();
  if (!app) return null;
  let auth;
  try { auth = initializeAuth(app, { persistence: inMemoryPersistence, ...extra }); } catch { auth = getAuth(app); }
  if (process.env.EXPO_PUBLIC_FIREBASE_EMULATOR === '1') {
    const host = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    try { connectAuthEmulator(auth, `http://${host}`, { disableWarnings: true }); } catch { /* already */ }
  }
  return auth;
}
