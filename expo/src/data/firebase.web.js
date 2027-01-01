import {
  GoogleAuthProvider, browserPopupRedirectResolver, connectAuthEmulator, getAuth,
  indexedDBLocalPersistence, initializeAuth, onAuthStateChanged,
  signInAnonymously, signInWithCredential, signInWithCustomToken, signOut,
} from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, deleteField, disableNetwork, doc, documentId,
  enableNetwork, getDoc, getDocs, getFirestore, initializeFirestore, limit, onSnapshot, orderBy,
  query, serverTimestamp, setDoc, startAfter, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { firebaseApp, linkAuth as sideAuth } from './firebaseApp.js';

export {
  firebaseApp,
  GoogleAuthProvider, onAuthStateChanged, signInAnonymously, signInWithCredential, signInWithCustomToken, signOut,
  collection, deleteDoc, deleteField, disableNetwork, doc, documentId, enableNetwork,
  getDoc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, startAfter,
  updateDoc, where, writeBatch,
};
export const linkAuth = () => sideAuth({ popupRedirectResolver: browserPopupRedirectResolver });

const useEmulators = () => process.env.EXPO_PUBLIC_FIREBASE_EMULATOR === '1';

/** Wait for initial auth state hydration (indexedDB persistence on web). */
export const waitForAuthReady = (auth) => (typeof auth?.authStateReady === 'function' ? auth.authStateReady() : Promise.resolve());

export function firebaseAuth() {
  const app = firebaseApp();
  if (!app) return null;
  let auth;
  try {
    auth = initializeAuth(app, { persistence: indexedDBLocalPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  } catch {
    auth = getAuth(app);
  }
  if (useEmulators()) {
    const host = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    try { connectAuthEmulator(auth, `http://${host}`, { disableWarnings: true }); } catch { /* already */ }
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
