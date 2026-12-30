import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

let normalizeFirestoreError, getDoc, updateDoc, writeBatch, onSnapshot, waitForAuthReady, firebaseAuth, firestoreDb;
const calls = { getAuth: 0, getFirestore: 0, onAuthCb: null };

test.before(async () => {
  await mock.module('@react-native-firebase/auth', {
    namedExports: {
      GoogleAuthProvider: class {},
      connectAuthEmulator: () => {},
      getAuth: () => { calls.getAuth += 1; return { currentUser: null }; },
      onAuthStateChanged: (_auth, cb) => {
        calls.onAuthCb = cb;
        queueMicrotask(() => cb({ uid: '42' }));
        return () => {};
      },
      signInAnonymously: async () => ({}),
      signInWithCredential: async () => ({}),
      signInWithCustomToken: async () => ({}),
      signOut: async () => {},
    },
  });
  await mock.module('@react-native-firebase/firestore', {
    namedExports: {
      collection: () => ({}),
      connectFirestoreEmulator: () => {},
      deleteDoc: async () => {},
      deleteField: () => ({}),
      disableNetwork: async () => {},
      doc: () => ({}),
      documentId: () => '__name__',
      enableNetwork: async () => {},
      getDoc: async () => { throw Object.assign(new Error('offline'), { code: 'firestore/unavailable' }); },
      getDocs: async () => ({ docs: [] }),
      getFirestore: () => { calls.getFirestore += 1; return {}; },
      limit: () => ({}),
      onSnapshot: (_ref, ...args) => {
        const last = args[args.length - 1];
        const err = Object.assign(new Error('denied'), { code: 'firestore/permission-denied' });
        if (last && typeof last === 'object' && typeof last.error === 'function') last.error(err);
        else if (typeof last === 'function') last(err);
        return () => {};
      },
      orderBy: () => ({}),
      query: () => ({}),
      serverTimestamp: () => ({}),
      setDoc: async () => {},
      startAfter: () => ({}),
      updateDoc: async () => { throw Object.assign(new Error('missing'), { code: 'firestore/not-found' }); },
      where: () => ({}),
      writeBatch: () => {
        const ops = [];
        return {
          set: (...a) => ops.push(['set', ...a]),
          update: (...a) => ops.push(['update', ...a]),
          delete: (...a) => ops.push(['delete', ...a]),
          commit: async () => { throw Object.assign(new Error('bad'), { code: 'firestore/failed-precondition' }); },
        };
      },
    },
  });
  ({
    normalizeFirestoreError, getDoc, updateDoc, writeBatch, onSnapshot, waitForAuthReady, firebaseAuth, firestoreDb,
  } = await import('./firebase.native.js'));
});

test('firebase.native uses default app (no arguments to getAuth/getFirestore)', () => {
  assert.ok(firebaseAuth());
  assert.ok(firestoreDb());
  assert.equal(calls.getAuth, 1);
  assert.equal(calls.getFirestore, 1);
});

test('normalizeFirestoreError strips firestore/ prefix and preserves other codes', () => {
  assert.equal(normalizeFirestoreError(Object.assign(new Error('x'), { code: 'firestore/permission-denied' })).code, 'permission-denied');
  assert.equal(normalizeFirestoreError(Object.assign(new Error('x'), { code: 'not-found' })).code, 'not-found');
  assert.equal(normalizeFirestoreError(null), null);
});

test('async wrappers and writeBatch.commit normalize firestore/* error codes', async () => {
  await assert.rejects(() => getDoc({}), (e) => e.code === 'unavailable');
  await assert.rejects(() => updateDoc({}, {}), (e) => e.code === 'not-found');
  await assert.rejects(() => writeBatch({}).set({}, {}).commit(), (e) => e.code === 'failed-precondition');
});

test('onSnapshot normalizes errors across positional, options, and observer forms', () => {
  const seen = [];
  onSnapshot({}, () => {}, (e) => seen.push(['pos', e.code]));
  onSnapshot({}, { includeMetadataChanges: true }, () => {}, (e) => seen.push(['opts', e.code]));
  onSnapshot({}, { next: () => {}, error: (e) => seen.push(['obs', e.code]) });
  onSnapshot({}, { includeMetadataChanges: true }, { next: () => {}, error: (e) => seen.push(['opts-obs', e.code]) });
  assert.deepEqual(seen, [
    ['pos', 'permission-denied'],
    ['opts', 'permission-denied'],
    ['obs', 'permission-denied'],
    ['opts-obs', 'permission-denied'],
  ]);
});

test('waitForAuthReady resolves on first onAuthStateChanged callback when authStateReady is absent', async () => {
  await waitForAuthReady({ currentUser: null });
  assert.equal(typeof calls.onAuthCb, 'function');
});
