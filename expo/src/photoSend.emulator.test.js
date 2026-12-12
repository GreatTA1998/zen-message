// Photo send against Auth+Firestore+Storage emulators. Never production.
//   firebase emulators:start --only auth,firestore,storage --project project-z-e00fd
import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc } from 'firebase/firestore';
import { firebaseAuth, firestoreDb } from './data/firebase.js';
import { sendMessage } from './data/actions.js';
import { MESSAGE, PROFILE, USER, settingsDoc } from './data/schema.js';
import { firebaseConfig } from './data/config.js';
import { storageHost } from './mediaStorage.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const ST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
const skip = !(FS && AU && ST) && 'Auth+Firestore+Storage emulators not set';
const project = firebaseConfig.projectId;

function admin() {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AU;
  process.env.FIRESTORE_EMULATOR_HOST = FS;
  if (!getApps().length) initializeApp({ projectId: project });
  return { auth: adminAuth(), db: adminFirestore() };
}

test('R42 emulator photo send lands in emulator Storage, never production', { skip }, async () => {
  process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = '1';
  process.env.EXPO_PUBLIC_FIREBASE_STORAGE_EMULATOR_HOST = ST;
  assert.equal(storageHost().includes('firebasestorage.googleapis.com'), false);
  assert.match(storageHost(), new RegExp(ST.replace('.', '\\.')));

  const { auth: adm, db } = admin();
  for (const uid of ['15', '26']) {
    try { await adm.createUser({ uid }); } catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; }
    await db.doc(`${PROFILE}/${uid}`).set({ firstName: uid, avatar: null });
    await db.doc(`${USER}/${uid}`).set(settingsDoc({ onboarded: true }));
  }
  await db.doc(`${USER}/15/contacts/26`).set({ status: 'active' });
  await db.doc(`${USER}/26/contacts/15`).set({ status: 'active' });

  const auth = firebaseAuth();
  const [fsHost, fsPort] = FS.split(':');
  try { connectAuthEmulator(auth, `http://${AU}`, { disableWarnings: true }); } catch { /* already */ }
  try { connectFirestoreEmulator(firestoreDb(), fsHost, Number(fsPort)); } catch { /* already */ }
  await signInWithCustomToken(auth, await adm.createCustomToken('15'));

  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=', 'base64');
  const photo = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  const id = `local-photo-${Date.now()}`;
  await sendMessage({ id, contactId: '26', body: 'photo', photo, intent: 'realtime', createdAt: Date.now() });
  const saved = (await getDoc(doc(firestoreDb(), MESSAGE, id))).data();
  assert.equal(saved.from, '15');
  assert.match(saved.photo, /^zen-media:media\/15\//);
  const path = saved.photo.slice('zen-media:'.length);
  const obj = await fetch(`http://${ST}/v0/b/${project}.appspot.com/o/${encodeURIComponent(path)}?alt=media`, {
    headers: { Authorization: `Firebase ${await auth.currentUser.getIdToken()}` },
  });
  assert.equal(obj.status, 200);
  assert.equal(Buffer.from(await obj.arrayBuffer()).equals(jpeg), true);
  await deleteApp(getApps()[0]).catch(() => {});
});
