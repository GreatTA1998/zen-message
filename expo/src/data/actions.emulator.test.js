// Every client write path, as two users, against the repo rules (never production):
//   firebase emulators:exec --only auth,firestore --project project-z-e00fd 'cd expo && npm run test:emulator'
import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './firebase';
import {
  acceptRequest, addContact, blockContact, declineRequest, lookup, openThread, registerPushToken,
  reportContact, saveNickname, sendMessage, setMode, setNotifyAll, setSchedule, syncOffset, unregisterPushToken,
} from './actions.js';
import { MESSAGE, PROFILE, USER, settingsDoc } from './schema.js';
import { firebaseConfig } from './config.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
// Must match the client app's projectId or emulator data/rules live in a different namespace.
const project = firebaseConfig.projectId;
const skip = !(FS && AU) && 'Auth+Firestore emulators not set';
const [fsHost, fsPort] = (FS || '127.0.0.1:8080').split(':');
if (FS) process.env.EXPO_PUBLIC_API_HOST = 'http://127.0.0.1:9';

function admin() {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AU;
  process.env.FIRESTORE_EMULATOR_HOST = FS;
  if (!getApps().length) initializeApp({ projectId: project });
  return { auth: adminAuth(), db: adminFirestore() };
}

function connectClient() {
  const auth = firebaseAuth(), db = firestoreDb();
  try { connectAuthEmulator(auth, `http://${AU}`, { disableWarnings: true }); } catch { /* already */ }
  try { connectFirestoreEmulator(db, fsHost, Number(fsPort)); } catch { /* already */ }
  return { auth, db };
}

async function signIn(uid) {
  const { auth: adm } = admin();
  try { await adm.createUser({ uid }); } catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; }
  const { auth } = connectClient();
  await signInWithCustomToken(auth, await adm.createCustomToken(uid));
  return uid;
}

async function wipeUser(db, auth, uid) {
  const contacts = await db.collection(USER).doc(uid).collection('contacts').get();
  const batch = db.batch();
  for (const d of contacts.docs) batch.delete(d.ref);
  batch.delete(db.doc(`${USER}/${uid}`));
  batch.delete(db.doc(`${PROFILE}/${uid}`));
  await batch.commit();
  const msgs = await db.collection(MESSAGE).where('members', 'array-contains', uid).get();
  const mb = db.batch();
  for (const d of msgs.docs) mb.delete(d.ref);
  if (!msgs.empty) await mb.commit();
  try { await auth.deleteUser(uid); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
}

async function seedPair() {
  const { db, auth } = admin();
  for (const uid of ['07', '42']) await wipeUser(db, auth, uid);
  await db.doc(`${PROFILE}/07`).set({ firstName: 'Ada', avatar: null });
  await db.doc(`${PROFILE}/42`).set({ firstName: 'Gus', avatar: null });
  await db.doc(`${USER}/07`).set(settingsDoc({ onboarded: true }));
  await db.doc(`${USER}/42`).set(settingsDoc({ onboarded: true }));
}

async function seedLetterAlias() {
  const { db, auth } = admin();
  for (const uid of ['07', 'SZB', '80']) await wipeUser(db, auth, uid);
  try { await db.doc('zenCodes/62').delete(); } catch { /* ok */ }
  await db.doc(`${PROFILE}/07`).set({ firstName: 'Ada', avatar: null, friendCode: '07' });
  await db.doc(`${PROFILE}/SZB`).set({ firstName: 'Dennis', avatar: null, friendCode: '62' });
  await db.doc(`${PROFILE}/80`).set({ firstName: 'Dennis', avatar: null });
  await db.doc(`${USER}/07`).set(settingsDoc({ onboarded: true }));
  await db.doc(`${USER}/SZB`).set(settingsDoc({ onboarded: true }));
  await db.doc(`${USER}/80`).set(settingsDoc({ onboarded: true }));
  await db.doc('zenCodes/62').set({ uid: 'SZB' });
}

test('actions: lookup, add/accept/decline, send, settings, block, report, push', { skip }, async () => {
  connectClient();
  await seedPair();
  const adm = admin().db;
  assert.equal((await adm.doc(`${PROFILE}/42`).get()).exists, true);

  await signIn('07');
  assert.deepEqual(await lookup('42'), { found: true, name: 'Gus' });
  assert.deepEqual(await lookup('07'), { found: false, name: '' });
  assert.deepEqual(await lookup('99'), { found: false, name: '' });

  await addContact('42');
  assert.equal((await getDoc(doc(firestoreDb(), USER, '07', 'contacts', '42'))).data().status, 'pending-out');
  // Peer contact edges are not client-readable (rules: uid == owner); assert via admin.
  assert.equal((await adm.doc(`${USER}/42/contacts/07`).get()).data().status, 'pending-in');

  await signIn('42');
  await declineRequest('07');
  assert.equal((await adm.doc(`${USER}/07/contacts/42`).get()).exists, false);

  await signIn('07');
  await addContact('42');
  await signIn('42');
  await acceptRequest('07');
  assert.equal((await getDoc(doc(firestoreDb(), USER, '42', 'contacts', '07'))).data().status, 'active');
  assert.equal((await adm.doc(`${USER}/07/contacts/42`).get()).data().status, 'active');

  await signIn('07');
  await sendMessage({ id: 'local-emu-1', contactId: '42', body: 'hi', intent: 'realtime', createdAt: Date.now() });
  assert.equal((await getDoc(doc(firestoreDb(), MESSAGE, 'local-emu-1'))).data().from, '07');
  await sendMessage({ id: 'local-emu-1', contactId: '42', body: 'hi', intent: 'realtime', createdAt: Date.now() });

  await openThread('42');
  await setNotifyAll('42', true);
  await setMode('relaxed');
  await setSchedule(9, 30);
  await syncOffset(); // must not clobber dayHour/dayMinute (R36 merge-only patch)
  await saveNickname('Ada');
  const settings = (await getDoc(doc(firestoreDb(), USER, '07'))).data();
  assert.equal((await getDoc(doc(firestoreDb(), PROFILE, '07'))).data().firstName, 'Ada');
  assert.equal(settings.mode, 'relaxed');
  assert.equal(settings.dayHour, 9);
  assert.equal(settings.dayMinute, 30);
  await setSchedule(21, 45);
  const again = (await getDoc(doc(firestoreDb(), USER, '07'))).data();
  assert.equal(again.dayHour, 21);
  assert.equal(again.dayMinute, 45);

  await registerPushToken('ExponentPushToken[abcdefgh]');
  await unregisterPushToken('ExponentPushToken[abcdefgh]');
  await reportContact('42', 'local-emu-1');

  await blockContact('42');
  assert.equal((await getDoc(doc(firestoreDb(), USER, '07', 'contacts', '42'))).data().status, 'blocked');
  assert.equal((await adm.doc(`${USER}/42/contacts/07`).get()).exists, false);
  assert.equal((await getDoc(doc(firestoreDb(), MESSAGE, 'local-emu-1'))).exists(), false);

  for (const app of getApps()) await deleteApp(app);
});

test('R27: short numeric friend-code resolves via zenCodes (not zenProfiles/{code})', { skip }, async () => {
  connectClient();
  await seedLetterAlias();
  await signIn('07');
  assert.deepEqual(await lookup('62'), { found: true, name: 'Dennis' });
  assert.deepEqual(await lookup('SZB'), { found: true, name: 'Dennis' });
  await addContact('62');
  const adm = admin().db;
  assert.equal((await adm.doc(`${USER}/07/contacts/SZB`).get()).data().status, 'pending-out');
  assert.equal((await adm.doc(`${USER}/SZB/contacts/07`).get()).data().status, 'pending-in');
  assert.equal((await adm.doc(`${USER}/07/contacts/62`).get()).exists, false);
  for (const app of getApps()) await deleteApp(app);
});

test('R29: addContact is no-op when same firstName already on strip (dual Auth)', { skip }, async () => {
  connectClient();
  await seedLetterAlias();
  const adm = admin().db;
  await adm.doc(`${USER}/07/contacts/80`).set({ status: 'active' });
  await adm.doc(`${USER}/80/contacts/07`).set({ status: 'active' });
  await signIn('07');
  await addContact('62');
  assert.equal((await adm.doc(`${USER}/07/contacts/SZB`).get()).exists, false);
  assert.equal((await adm.doc(`${USER}/07/contacts/80`).get()).data().status, 'active');
  for (const app of getApps()) await deleteApp(app);
});
