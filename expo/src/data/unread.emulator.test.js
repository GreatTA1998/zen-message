// Read state and unread counts against the emulators: owner-only rules, the 100-message window, and the push server's count matching the app.
import assert from 'node:assert/strict';
import test from 'node:test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken, signOut } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebase';
import { firebaseConfig } from './config.js';
import { MESSAGE } from './schema.js';
import { latestInboundQuery, UNREAD_WINDOW } from './thread.js';
import { toMessage } from './useInbox.js';
import { READ, unreadCounts } from '../unread.js';
import { unreadTotal } from '../../../src/lib/notify.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const skip = !(FS && AU) && 'Auth+Firestore emulators not set';
const [fsHost, fsPort] = (FS || '127.0.0.1:8080').split(':');
const denied = (p) => p.then(() => assert.fail('allowed'), (e) => assert.equal(e.code, 'permission-denied'));

test('read state: owner-only rules; window of 100; server badge count equals the app count', { skip }, async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AU;
  if (!getApps().length) initializeApp({ projectId: firebaseConfig.projectId });
  const adm = adminAuth(), store = adminFirestore();
  for (const uid of ['71', '72', '73']) { try { await adm.createUser({ uid }); } catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; } }
  const G = 'G7171', batch = store.batch();
  for (let i = 1; i <= 120; i++) {
    batch.set(store.doc(`${MESSAGE}/u71-dm-${i}`), { from: '72', to: '71', members: ['71', '72'], body: 'x', intent: 'realtime', createdAt: i, receiveBy: null });
    batch.set(store.doc(`${MESSAGE}/u71-mine-${i}`), { from: '71', to: '72', members: ['71', '72'], body: 'mine', intent: 'realtime', createdAt: i + 0.5, receiveBy: null });
    const from = i % 10 === 0 && i < 120 ? '71' : i % 2 ? '72' : '73';
    batch.set(store.doc(`${MESSAGE}/u71-g-${i}`), { from, to: G, members: ['71', '72', '73'], body: 'g', intent: 'realtime', createdAt: i, receiveBy: null });
  }
  batch.set(store.doc('zenUsers/71/contacts/72'), { status: 'active' });
  batch.set(store.doc('zenUsers/71/contacts/' + G), { status: 'active' });
  batch.set(store.doc('zenGroups/' + G), { members: ['71', '72', '73'] }); // the host writes the edge and the group together
  batch.delete(store.doc(READ + '/71'));
  await batch.commit();
  const auth = firebaseAuth(), db = firestoreDb();
  try { connectAuthEmulator(auth, `http://${AU}`, { disableWarnings: true }); } catch {}
  try { connectFirestoreEmulator(db, fsHost, Number(fsPort)); } catch {}

  // Rules: only the owner reads or writes their read state, and only { at: map }.
  await signInWithCustomToken(auth, await adm.createCustomToken('72'));
  await denied(setDoc(doc(db, READ, '71'), { at: { 72: 1 } }));
  await denied(getDoc(doc(db, READ, '71')));
  await signInWithCustomToken(auth, await adm.createCustomToken('71'));
  await denied(setDoc(doc(db, READ, '71'), { at: { 72: 1 }, other: 1 }));
  await denied(setDoc(doc(db, READ, '71'), { at: 5 }));
  await setDoc(doc(db, READ, '71'), { at: { 72: 115 } }, { merge: true });
  await setDoc(doc(db, READ, '71'), { at: { [G]: 115 } }, { merge: true });
  assert.deepEqual((await getDoc(doc(db, READ, '71'))).data().at, { 72: 115, [G]: 115 });

  const dm = (await getDocs(latestInboundQuery(db, '71', '72'))).docs.map((d) => toMessage({ id: d.id, ...d.data() }, '71'));
  const g = (await getDocs(latestInboundQuery(db, '71', G))).docs.map((d) => toMessage({ id: d.id, ...d.data() }, '71'));
  assert.equal(UNREAD_WINDOW, 100);
  assert.equal(dm.length, 100);
  assert.ok(dm.every((m) => m.direction === 'in'), 'DM window holds only inbound');
  assert.equal(g.length, 100);
  const contacts = [{ id: '72' }, { id: G }], all = [...dm, ...g];
  for (const at of [{ 72: 115, [G]: 115 }, { 72: 120, [G]: 120 }, { 72: 50, [G]: 50 }]) {
    await store.doc(READ + '/71').set({ at });
    const app = unreadCounts(contacts, null, all, at);
    assert.equal(await unreadTotal(store, '71'), Object.values(app).reduce((a, b) => a + b, 0), JSON.stringify(at));
  }
  assert.deepEqual(unreadCounts(contacts, null, all, { 72: 115, [G]: 115 }), { 72: 5, [G]: 5 });
  await signOut(auth);
  process.exit(0); // admin deletes hang on a shared emulator; seeded u71-* docs are overwritten on rerun
});
