import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore';
import { authDomain, firebaseConfig } from './config.js';

const APP = 'zen-auth';
const useEmulators = () => process.env.EXPO_PUBLIC_FIREBASE_EMULATOR === '1';
// Babel `_interopDefault` may leave either the module or its `.default` here.
const storage = AsyncStorage?.default ?? AsyncStorage;

export function firebaseApp() {
  const domain = authDomain();
  const existing = getApps().find((app) => app.name === APP);
  const app = existing ?? initializeApp({ ...firebaseConfig, authDomain: domain }, APP);
  return app.options.authDomain === domain ? app : null;
}

export function firebaseAuth() {
  const app = firebaseApp();
  if (!app) return null;
  let auth;
  try {
    auth = initializeAuth(app, { persistence: getReactNativePersistence(storage) });
  } catch {
    auth = getAuth(app);
  }
  if (useEmulators()) {
    const authHost = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    try { connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true }); } catch { /* already */ }
  }
  return auth;
}

export function firestoreDb() {
  const app = firebaseApp();
  if (!app) return null;
  let db;
  try {
    db = initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    db = getFirestore(app);
  }
  if (useEmulators()) {
    const fs = process.env.EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    const [fsHost, fsPort] = fs.split(':');
    try { connectFirestoreEmulator(db, fsHost, Number(fsPort || 8080)); } catch { /* already */ }
  }
  return db;
}
