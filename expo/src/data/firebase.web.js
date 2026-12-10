import { getApps, initializeApp } from 'firebase/app';
import { getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore } from 'firebase/firestore';
import { authDomain, firebaseConfig } from './config.js';

const APP = 'zen-auth';

export function firebaseApp() {
  const domain = authDomain();
  const existing = getApps().find((app) => app.name === APP);
  const app = existing ?? initializeApp({ ...firebaseConfig, authDomain: domain }, APP);
  return app.options.authDomain === domain ? app : null;
}

export function firebaseAuth() {
  const app = firebaseApp();
  if (!app) return null;
  try {
    return initializeAuth(app, { persistence: indexedDBLocalPersistence });
  } catch {
    return getAuth(app);
  }
}

export function firestoreDb() {
  const app = firebaseApp();
  if (!app) return null;
  try {
    return initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    return getFirestore(app);
  }
}
