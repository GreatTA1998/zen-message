// Edits and deletes of older messages that loadOlder paged in must show up live. Emulator only:
//   firebase emulators:exec --only auth,firestore --project project-z-e00fd 'cd expo && npm run test:emulator'
// Drives the same thread.js pieces as useThread: the live listener, the getDocs pages, mergeThread and deletedIds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
import { connectFirestoreEmulator, getDocs, onSnapshot } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebase';
import * as T from './thread.js';
const { deletedIds, mergeThread, threadQuery, latestInboundQuery, watchThread } = T;
const liveCount = T.liveCount ?? (() => 10);

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const skip = !(FS && AU) && 'Auth+Firestore emulators not set';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const row = (d) => ({ id: d.id, ...d.data() });
const id = (i) => 'P' + String(i).padStart(2, '0');

test('an edit or delete of an older paged-in message reaches the thread live, for the sender and the recipient', { skip }, async () => {
  if (!getApps().length) initializeApp({ projectId: 'project-z-e00fd' });
  const adm = getAuth(), store = getFirestore();
  for (const uid of ['11', '22']) { try { await adm.createUser({ uid }); } catch { /* exists */ } }
  for (const d of (await store.collection('zenMessages').get()).docs) await d.ref.delete();
  const batch = store.batch();
  for (let i = 1; i <= 24; i++) {
    const from = i % 2 ? '22' : '11';
    batch.set(store.doc('zenMessages/' + id(i)), { from, to: from === '11' ? '22' : '11', members: [from, from === '11' ? '22' : '11'], body: 'm' + i, intent: 'realtime', createdAt: i, receiveBy: null, routedAt: null });
  }
  await batch.commit();
  const auth = firebaseAuth(), db = firestoreDb();
  try { connectAuthEmulator(auth, 'http://' + AU, { disableWarnings: true }); } catch { /* already */ }
  const [h, p] = FS.split(':');
  try { connectFirestoreEmulator(db, h, Number(p)); } catch { /* already */ }

  for (const uid of ['11', '22']) { // 11 sent the even messages, 22 the odd ones
    await signInWithCustomToken(auth, await adm.createCustomToken(uid));
     
    let loaded = [], live = [], count = liveCount(0), stop;
    const listen = () => { stop?.(); stop = onSnapshot(threadQuery(db, uid, uid === '11' ? '22' : '11', undefined, count), (s) => { live = s.docs.map(row); const gone = deletedIds(s.docChanges(), live, count); loaded = mergeThread(loaded.filter((m) => !gone.includes(m.id)), live); }); };
    listen();
    await wait(1500);
    const first = await getDocs(threadQuery(db, uid, uid === '11' ? '22' : '11'));
    loaded = mergeThread(loaded, (await getDocs(threadQuery(db, uid, uid === '11' ? '22' : '11', first.docs[first.docs.length - 1]))).docs.map(row));
    assert.equal(loaded.length, 20);
    if (liveCount(loaded.length) !== count) { count = liveCount(loaded.length); listen(); await wait(1500); }
    
    const show = (i) => loaded.find((m) => m.id === id(i))?.body ?? 'GONE';

    await store.doc('zenMessages/' + id(20)).update({ body: 'edited recent' });
    await store.doc('zenMessages/' + id(6)).update({ body: 'edited old' });
    await store.doc('zenMessages/' + id(8)).delete();
    await wait(2500);
    stop(); await wait(300);
    
    assert.equal(show(20), 'edited recent', uid + ': recent edit');
    assert.equal(show(6), 'edited old', uid + ': edit of an older paged-in message');
    assert.equal(show(8), 'GONE', uid + ': delete of an older paged-in message');
  }
});

test('a group whose only message the unread halo already cached still loads (server answer identical to the cache)', { skip }, async () => {
  const run = Date.now() % 100000, A = String(5000000 + run * 10 + 1), B = String(5000000 + run * 10 + 2), G = 'G7' + run;
  const adm = getAuth(), store = getFirestore();
  for (const uid of [A, B]) { try { await adm.createUser({ uid }); } catch { /* exists */ } }
  await store.doc('zenGroups/' + G).set({ members: [A, B] });
  await store.doc('zenMessages/' + G + '-1').set({ from: B, to: G, members: [A, B], body: 'hi', intent: 'realtime', createdAt: 1, receiveBy: null, routedAt: null });
  await signInWithCustomToken(firebaseAuth(), await adm.createCustomToken(A));
  const db = firestoreDb(), halo = onSnapshot(latestInboundQuery(db, A, G), () => {});
  await wait(1500); // the inbox halo caches the group's newest (only) message before the chat opens
  const cache = {}, key = A + '/' + G, stop = watchThread(db, A, G, key, 10, { current: cache }, () => {});
  await wait(2500);
  stop(); halo();
  assert.deepEqual((cache[key]?.messages ?? []).map((m) => m.body), ['hi'], 'the 1-message group shows its message');
});

test('group history reaches a member added later and a member left out of a stale snapshot; outsiders still see nothing', { skip }, async () => {
  const run = Date.now() % 100000, U = (n) => String(4500000 + run * 10 + n), [A, B, C, X] = [1, 2, 3, 4].map(U), G = 'G5' + run;
  const adm = getAuth(), store = getFirestore();
  for (const uid of [A, B, C, X]) { try { await adm.createUser({ uid }); } catch { /* exists */ } }
  await store.doc('zenGroups/' + G).set({ members: [A, B, C] }); // C was added after m1..m3; m3 also left B out (stale snapshot)
  for (const [i, from, members] of [[1, A, [A, B]], [2, B, [A, B]], [3, A, [A]]]) await store.doc(`zenMessages/${G}-${i}`).set({ from, to: G, members, body: 'm' + i, intent: 'realtime', createdAt: i, receiveBy: null, routedAt: null });
  const db = firestoreDb(), seen = {};
  for (const uid of [C, B, X]) {
    await signInWithCustomToken(firebaseAuth(), await adm.createCustomToken(uid));
    const key = uid + '/' + G, stop = watchThread(db, uid, G, key, 10, { current: seen }, () => {});
    await wait(3000);
    stop();
  }
  const bodies = (uid) => (seen[uid + '/' + G]?.messages ?? []).map((m) => m.body);
  assert.deepEqual(bodies(C), ['m1', 'm2', 'm3'], 'a member added later sees the earlier messages');
  assert.deepEqual(bodies(B), ['m1', 'm2', 'm3'], 'a member left out of a stale snapshot sees that message');
  assert.deepEqual(bodies(X), [], 'someone outside the group sees nothing');
});
