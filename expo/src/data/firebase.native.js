import {
  GoogleAuthProvider, connectAuthEmulator, getAuth, onAuthStateChanged,
  signInAnonymously, signInWithCredential, signInWithCustomToken, signOut,
} from '@react-native-firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc as rnfbDeleteDoc, deleteField,
  disableNetwork as rnfbDisableNetwork, doc, documentId, enableNetwork as rnfbEnableNetwork,
  getDoc as rnfbGetDoc, getDocs as rnfbGetDocs, getFirestore, limit,
  onSnapshot as rnfbOnSnapshot, orderBy, query, serverTimestamp, setDoc as rnfbSetDoc,
  startAfter, updateDoc as rnfbUpdateDoc, where, writeBatch as rnfbWriteBatch,
} from '@react-native-firebase/firestore';

export {
  GoogleAuthProvider, onAuthStateChanged, signInAnonymously, signInWithCredential, signInWithCustomToken, signOut,
  collection, deleteField, doc, documentId, limit, orderBy, query, serverTimestamp, startAfter, where,
};

export { firebaseApp, linkAuth } from './firebaseApp.js';
const useEmulators = () => process.env.EXPO_PUBLIC_FIREBASE_EMULATOR === '1';

/** Strip RNFB's leading `firestore/` prefix so error-code checks match Firebase JS SDK bare codes. */
export function normalizeFirestoreError(error) {
  if (!error || typeof error.code !== 'string' || !error.code.startsWith('firestore/')) return error;
  const code = error.code.slice('firestore/'.length);
  try {
    error.code = code;
    return error;
  } catch {
    const wrapped = new Error(error.message || code);
    wrapped.code = code;
    return wrapped;
  }
}

const wrapAsync = (fn) => (...args) => fn(...args).catch((error) => { throw normalizeFirestoreError(error); });

export const getDoc = wrapAsync(rnfbGetDoc);
export const getDocs = wrapAsync(rnfbGetDocs);
export const setDoc = wrapAsync(rnfbSetDoc);
export const updateDoc = wrapAsync(rnfbUpdateDoc);
export const deleteDoc = wrapAsync(rnfbDeleteDoc);
export const enableNetwork = wrapAsync(rnfbEnableNetwork);
export const disableNetwork = wrapAsync(rnfbDisableNetwork);

export function writeBatch(db) {
  const real = rnfbWriteBatch(db);
  const batch = {
    set: (...args) => { real.set(...args); return batch; },
    update: (...args) => { real.update(...args); return batch; },
    delete: (...args) => { real.delete(...args); return batch; },
    commit: () => real.commit().catch((error) => { throw normalizeFirestoreError(error); }),
  };
  return batch;
}

/** Normalize error codes passed to onSnapshot error callbacks (positional or observer object). */
export function onSnapshot(ref, ...args) {
  const mapped = args.map((arg, idx) => {
    if (arg && typeof arg === 'object' && typeof arg.error === 'function') {
      return { ...arg, error: (error) => arg.error(normalizeFirestoreError(error)) };
    }
    if (typeof arg === 'function') {
      const isErrorCb = (idx === 1 && typeof args[0] === 'function')
        || (idx === 2 && args[0] && typeof args[0] === 'object' && typeof args[1] === 'function');
      if (isErrorCb) return (error) => arg(normalizeFirestoreError(error));
    }
    return arg;
  });
  return rnfbOnSnapshot(ref, ...mapped);
}

/**
 * RNFB auth v23.8.6 does not implement authStateReady(); resolve after the first Keychain-hydrated
 * onAuthStateChanged callback (with a 5s safety cap so mediaAuth can never hang).
 */
export function waitForAuthReady(auth) {
  if (!auth) return Promise.resolve();
  if (typeof auth.authStateReady === 'function') return auth.authStateReady();
  return new Promise((resolve) => {
    let settled = false;
    let unsub = null;
    const timer = setTimeout(() => done(), 5000);
    timer?.unref?.();
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof unsub === 'function') unsub();
      resolve();
    };
    unsub = onAuthStateChanged(auth, done);
    if (settled && typeof unsub === 'function') unsub();
  });
}

let authEmulatorWired = false;
let firestoreEmulatorWired = false;

export function firebaseAuth() {
  const auth = getAuth();
  if (!auth) return null;
  if (useEmulators() && !authEmulatorWired) {
    authEmulatorWired = true;
    const authHost = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    try { connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true }); } catch { /* already */ }
  }
  return auth;
}

export function firestoreDb() {
  const db = getFirestore();
  if (!db) return null;
  if (useEmulators() && !firestoreEmulatorWired) {
    firestoreEmulatorWired = true;
    const fs = process.env.EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    const [fsHost, fsPort] = fs.split(':');
    try { connectFirestoreEmulator(db, fsHost, Number(fsPort || 8080)); } catch { /* already */ }
  }
  return db;
}
