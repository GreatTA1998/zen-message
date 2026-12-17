// Unread window: the per-chat listener returns the newest 100 messages (not just 1), so counts can exceed 1.
import assert from 'node:assert/strict';
import test from 'node:test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
import { connectFirestoreEmulator, getDocs } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebase';
import { firebaseConfig } from './config.js';
import { MESSAGE } from './schema.js';
import { latestInboundQuery, UNREAD_WINDOW } from './thread.js';
import { toMessage } from './useInbox.js';
import { unreadCounts } from '../delivery.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const skip = !(FS && AU) && 'Auth+Firestore emulators not set';
const [fsHost, fsPort] = (FS || '127.0.0.1:8080').split(':');

test('unread window: DM and group listeners return the newest 100, counts match', { skip }, async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AU;
  if (!getApps().length) initializeApp({ projectId: firebaseConfig.projectId });
  const adm = adminAuth(), store = adminFirestore();
  for (const uid of ['71', '72', '73']) { try { await adm.createUser({ uid }); } catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; } }
  const G = 'G7171';
  const batch = store.batch();
    for (let i = 1; i <= 120; i++) {
    batch.set(store.doc(`${MESSAGE}/u71-dm-${i}`), { from: '72', to: '71', members: ['71', '72'], body: 'x', intent: 'realtime', createdAt: i, receiveBy: null });
    batch.set(store.doc(`${MESSAGE}/u71-mine-${i}`), { from: '71', to: '72', members: ['71', '72'], body: 'mine', intent: 'realtime', createdAt: i + 0.5, receiveBy: null });
    const from = i % 10 === 0 && i < 120 ? '71' : i % 2 ? '72' : '73';
    batch.set(store.doc(`${MESSAGE}/u71-g-${i}`), { from, to: G, members: ['71', '72', '73'], body: 'g', intent: 'realtime', createdAt: i, receiveBy: null });
  }
  await batch.commit();
  const auth = firebaseAuth(), db = firestoreDb();
  try { connectAuthEmulator(auth, `http://${AU}`, { disableWarnings: true }); } catch {}
  try { connectFirestoreEmulator(db, fsHost, Number(fsPort)); } catch {} await signInWithCustomToken(auth, await adm.createCustomToken('71')); const dm = (await getDocs(latestInboundQuery(db, '71', '72'))).docs.map((d) => toMessage({ id: d.id, ...d.data() }, '71'));
  assert.equal(UNREAD_WINDOW, 100);
  assert.equal(dm.length, 100);
  assert.ok(dm.every((m) => m.direction === 'in'), 'DM window holds only inbound');
  assert.equal(Math.min(...dm.map((m) => m.createdAt)), 21);
  const g = (await getDocs(latestInboundQuery(db, '71', G))).docs.map((d) => toMessage({ id: d.id, ...d.data() }, '71'));
  assert.equal(g.length, 100);

  const contacts = [{ id: '72' }, { id: G }], all = [...dm, ...g];
  assert.deepEqual(unreadCounts(contacts, null, all, { 72: 115, [G]: 115 }), { 72: 5, [G]: 5 });
  assert.deepEqual(unreadCounts(contacts, '72', all, { 72: 115, [G]: 115 }), { [G]: 5 });
  assert.deepEqual(unreadCounts(contacts, null, all, { 72: 0, [G]: 0 }), { 72: 100, [G]: 10 });
  assert.deepEqual(unreadCounts(contacts, null, all, { 72: 120, [G]: 120 }), {});
  process.exit(0); // ponytail: admin deletes hang on this shared emulator; seeded u71-* docs are overwritten on rerun
});
