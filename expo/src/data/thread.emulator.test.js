// R38: latest 10, cursor page, live arrival. Emulator only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
import { connectFirestoreEmulator, getDocs, onSnapshot } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebase';
import { firebaseConfig } from './config.js';
import { MESSAGE } from './schema.js';
import { mergeThread, threadQuery } from './thread.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const skip = !(FS && AU) && 'Auth+Firestore emulators not set';
const [fsHost, fsPort] = (FS || '127.0.0.1:8080').split(':');

function admin() {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AU;
  process.env.FIRESTORE_EMULATOR_HOST = FS;
  if (!getApps().length) initializeApp({ projectId: firebaseConfig.projectId });
  return { auth: adminAuth(), db: adminFirestore() };
}

test('R38: open chat loads the latest 10, scroll page has no dupes, live write arrives', { skip }, async () => {
  const { auth: adm, db: store } = admin();
  for (const uid of ['11', '22', '33']) {
    try { await adm.createUser({ uid }); } catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; }
  }
  const batch = store.batch();
  for (let i = 1; i <= 26; i++) {
    const from = i % 2 ? '22' : '11';
    batch.set(store.doc(`${MESSAGE}/r38-${String(i).padStart(2, '0')}`), {
      from, to: from === '11' ? '22' : '11', members: [from, from === '11' ? '22' : '11'],
      body: `m${i}`, intent: 'realtime', createdAt: i, receiveBy: null, routedAt: null,
    });
  }
  batch.set(store.doc(`${MESSAGE}/r38-other`), {
    from: '11', to: '33', members: ['11', '33'], body: 'other chat', intent: 'realtime', createdAt: 100, receiveBy: null, routedAt: null,
  });
  await batch.commit();

  const auth = firebaseAuth(), db = firestoreDb();
  try { connectAuthEmulator(auth, `http://${AU}`, { disableWarnings: true }); } catch { /* already */ }
  try { connectFirestoreEmulator(db, fsHost, Number(fsPort)); } catch { /* already */ }
  await signInWithCustomToken(auth, await adm.createCustomToken('11'));

  const first = await getDocs(threadQuery(db, '11', '22'));
  assert.equal(first.docs.length, 10);
  assert.deepEqual(first.docs.map((d) => d.data().createdAt), [26, 25, 24, 23, 22, 21, 20, 19, 18, 17]);
  assert.equal(first.docs.some((d) => d.id === 'r38-other'), false);

  const second = await getDocs(threadQuery(db, '11', '22', first.docs[first.docs.length - 1]));
  assert.equal(second.docs.length, 10);
  assert.deepEqual(second.docs.map((d) => d.data().createdAt), [16, 15, 14, 13, 12, 11, 10, 9, 8, 7]);
  const ids = [...first.docs, ...second.docs].map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);

  const merged = mergeThread(first.docs.map((d) => ({ id: d.id, ...d.data() })), second.docs.map((d) => ({ id: d.id, ...d.data() })));
  assert.equal(merged.length, 20);
  assert.equal(merged[0].createdAt, 7);
  assert.equal(merged[merged.length - 1].createdAt, 26);

  const live = await new Promise((resolve, reject) => {
    const stop = onSnapshot(threadQuery(db, '11', '22'), (snap) => {
      if (snap.docs.some((d) => d.id === 'r38-live')) { stop(); resolve(snap.docs.map((d) => d.id)); }
    }, reject);
    store.doc(`${MESSAGE}/r38-live`).set({
      from: '22', to: '11', members: ['22', '11'], body: 'live', intent: 'realtime', createdAt: 27, receiveBy: null, routedAt: null,
    }).catch(reject);
  });
  assert.equal(live[0], 'r38-live');
  assert.equal(live.includes('r38-17'), false);
  const kept = mergeThread(merged, [{ id: 'r38-live', createdAt: 27, body: 'live' }]);
  assert.equal(kept.some((m) => m.id === 'r38-07'), true);
  assert.equal(kept[kept.length - 1].id, 'r38-live');

  for (const app of getApps()) await deleteApp(app);
});
