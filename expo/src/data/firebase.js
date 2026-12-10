import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore } from 'firebase/firestore';
import { authDomain, firebaseConfig } from './config.js';

const APP = 'zen-auth';

export function firebaseApp() {
  const domain = authDomain();
  const existing = getApps().find((app) => app.name === APP);
  const app = existing ?? initializeApp({ ...firebaseConfig, authDomain: domain }, APP);
  return app.options.authDomain === domain ? app : null;
}

/** Default/Node: memory auth. Native overrides via `firebase.native.js`; web via `firebase.web.js`. */
export function firebaseAuth() {
  const app = firebaseApp();
  return app ? getAuth(app) : null;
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
