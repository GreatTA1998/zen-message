import { getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore } from 'firebase/firestore';
import { firebaseApp } from './firebaseApp.js';

export { firebaseApp };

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
