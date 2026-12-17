// Cold start from the saved page, then the first server answer; and a send while offline. Emulator only:
//   firebase emulators:exec --only auth,firestore --project project-z-e00fd 'cd expo && npm run test:emulator'
// Drives the same pieces as useThread: the live listener, applySnapshot and savedPage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
import { connectFirestoreEmulator, disableNetwork, doc, enableNetwork, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebase';
import { applySnapshot, deletedIds, row, savedPage, threadQuery } from './thread.js';
import { MESSAGE, USER, messageDoc } from './schema.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const skip = !(FS && AU) && 'Auth+Firestore emulators not set';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (i) => 'C' + String(i).padStart(2, '0');
const msg = (i, from = i % 2 ? '22' : '11') => ({ from, to: from === '11' ? '22' : '11', members: ['11', '22'], body: 'm' + i, intent: 'realtime', createdAt: i, receiveBy: null, routedAt: null });

/** One listener session as useThread runs it, starting from `cur`. */
function open(db, cur) {
  const s = { cur, snaps: [] };
  let first = true;
  s.stop = onSnapshot(threadQuery(db, '11', '22'), (snap) => {
    const rows = snap.docs.map(row), cached = snap.metadata.fromCache;
    s.snaps.push(cached ? 'cache' : 'server');
    const next = applySnapshot(s.cur, rows, { cached, fresh: first && !cached, gone: deletedIds(snap.docChanges(), rows), cursor: snap.docs[snap.docs.length - 1] });
    if (!next) return;
    if (!cached) first = false;
    s.cur = next;
  });
  return s;
}
const ids = (s) => s.cur.messages.map((m) => m.id);

test('a saved page renders first, then the server answer drops what was deleted and adds what came while away', { skip }, async () => {
  if (!getApps().length) initializeApp({ projectId: 'project-z-e00fd' });
  const adm = getAuth(), store = getFirestore();
  for (const uid of ['11', '22']) { try { await adm.createUser({ uid }); } catch { /* exists */ } }
  for (const d of (await store.collection(MESSAGE).get()).docs) await d.ref.delete();
  const batch = store.batch();
  for (let i = 1; i <= 12; i++) batch.set(store.doc(MESSAGE + '/' + id(i)), msg(i));
  batch.set(store.doc(USER + '/11/contacts/22'), { status: 'active' });
  batch.set(store.doc(USER + '/22/contacts/11'), { status: 'active' });
  await batch.commit();
  const auth = firebaseAuth(), db = firestoreDb();
  try { connectAuthEmulator(auth, 'http://' + AU, { disableWarnings: true }); } catch { /* already */ }
  const [h, p] = FS.split(':');
  try { connectFirestoreEmulator(db, h, Number(p)); } catch { /* already */ }
  await signInWithCustomToken(auth, await adm.createCustomToken('11'));

  // Last session: the newest page, saved as JSON.
  const before = open(db, undefined);
  await wait(1500); before.stop();
  const saved = JSON.parse(JSON.stringify(savedPage(before.cur.messages)));
  assert.deepEqual(saved.map((m) => m.id), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(id));

  // While away: one deleted, one new.
  await store.doc(MESSAGE + '/' + id(11)).delete();
  await store.doc(MESSAGE + '/' + id(13)).set(msg(13));
  await wait(300);

  const now = open(db, { messages: saved, cursor: null, more: false, paged: false });
  assert.deepEqual(ids(now), saved.map((m) => m.id), 'the saved page is there before any answer');
  await wait(1500);
  assert.ok(now.snaps.includes('server'));
  assert.ok(!ids(now).includes(id(11)), 'deleted while away');
  assert.ok(ids(now).includes(id(13)), 'arrived while away');
  assert.ok(ids(now).includes(id(3)), 'saved rows older than the window stay');
  assert.ok(now.cur.cursor, 'paging cursor from the server answer');
  assert.equal(now.cur.more, true);

  // Offline: the send shows at once from the local write, and lands when back online.
  await disableNetwork(db);
  const sent = setDoc(doc(db, MESSAGE, id(14)), { ...messageDoc({ from: '11', to: '22', members: ['11', '22'], body: 'm14', intent: 'realtime', createdAt: 14 }), sentAt: serverTimestamp() });
  await wait(300);
  assert.equal(ids(now).at(-1), id(14), 'offline send shows');
  assert.equal(now.cur.messages.at(-1).local, true, 'marked unconfirmed, so the outbox shows its status');
  assert.ok(!savedPage(now.cur.messages).some((m) => m.id === id(14)), 'never saved before the server has it');
  await enableNetwork(db);
  await sent;
  await wait(500);
  assert.equal(now.cur.messages.find((m) => m.id === id(14)).local, undefined, 'confirmed once back online');
  now.stop();
  assert.equal((await store.doc(MESSAGE + '/' + id(14)).get()).data().body, 'm14');
});
