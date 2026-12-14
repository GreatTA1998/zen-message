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
const { deletedIds, mergeThread, threadQuery } = T;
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
