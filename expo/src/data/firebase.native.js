import AsyncStorage from '@react-native-async-storage/async-storage';
import { connectAuthEmulator, getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore';

// Re-exported so screens can import `doc` from './data/firebase' on every runtime (iOS 1.0.2 uses the JS SDK).
import { firebaseApp } from './firebaseApp.js';

export { firebaseApp };
export { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
const useEmulators = () => process.env.EXPO_PUBLIC_FIREBASE_EMULATOR === '1';
// Babel `_interopDefault` may leave either the module or its `.default` here.
const storage = AsyncStorage?.default ?? AsyncStorage;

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
