#!/usr/bin/env node
/**
 * Dedicated emulator/simulator test accounts for Zen Message ("Zen Test A" and "Zen Test B", friends
 * with each other and nobody else). Run on Elton's Mac, which has Google application-default
 * credentials for project-z-e00fd.
 *
 *   node scripts/zen-test-accounts.mjs setup            create/refresh the two accounts, friendship, sample messages
 *   node scripts/zen-test-accounts.mjs harness [a|b]    print the AsyncStorage harness JSON for that account
 *   node scripts/zen-test-accounts.mjs verify           sign in as A with the client API and probe Firestore rules
 *   node scripts/zen-test-accounts.mjs status           print uids/emails (never passwords)
 *
 * Credentials live only in ~/.zen-test-accounts.json (chmod 600), never in the repo or app bundle.
 * Passwords are never printed except inside the harness JSON, which the smoke script pipes straight
 * into the debug app's private storage.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  PROFILE, USER, MESSAGE, edgePath, profileDoc, settingsDoc, edgeDoc, messageDoc,
} from '../src/data/schema.js';

const PROJECT = 'project-z-e00fd';
const FILE = process.env.ZEN_TEST_ACCOUNTS || join(homedir(), '.zen-test-accounts.json');
const ADC = join(homedir(), '.config/firebase/eltonlin1998_gmail_com_application_default_credentials.json');
// 10-digit ids: account creation only mints 2..8-digit codes (accountCodes.js maxWidth 8), so these never collide.
const ACCOUNTS = {
  a: { uid: '9900000001', email: 'zen-test-a@zen-message-test.invalid', firstName: 'Zen Test A' },
  b: { uid: '9900000002', email: 'zen-test-b@zen-message-test.invalid', firstName: 'Zen Test B' },
};

function admin() {
  if (!getApps().length) {
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIREBASE_SERVICE_ACCOUNT && existsSync(ADC)) {
      process.env.GOOGLE_APPLICATION_CREDENTIALS = ADC;
    }
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      return import('../../src/lib/admin.js').then(async ({ adminAuth, adminDb }) => ({ auth: adminAuth(), db: adminDb() }));
    }
    initializeApp({ credential: applicationDefault(), projectId: PROJECT });
  }
  return Promise.resolve({ auth: getAuth(), db: getFirestore() });
}

const readCreds = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null);
function writeCreds(data) {
  writeFileSync(FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
  chmodSync(FILE, 0o600);
}

async function setup() {
  const { auth, db } = await admin();
  const creds = readCreds() || { project: PROJECT, accounts: {} };
  for (const [key, spec] of Object.entries(ACCOUNTS)) {
    const password = creds.accounts[key]?.password || randomBytes(18).toString('base64url');
    let user = null;
    try { user = await auth.getUser(spec.uid); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; }
    if (user && user.email && user.email !== spec.email) throw new Error(`uid ${spec.uid} belongs to another account; refusing`);
    if (!user) {
      const byEmail = await auth.getUserByEmail(spec.email).catch(() => null);
      if (byEmail && byEmail.uid !== spec.uid) throw new Error(`${spec.email} exists with uid ${byEmail.uid}; refusing`);
      await auth.createUser({ uid: spec.uid, email: spec.email, password, displayName: spec.firstName, emailVerified: true });
    } else {
      await auth.updateUser(spec.uid, { email: spec.email, password, displayName: spec.firstName, disabled: false });
    }
    creds.accounts[key] = { ...spec, password };
    await db.doc(`${PROFILE}/${spec.uid}`).set(profileDoc({ firstName: spec.firstName }), { merge: true });
    await db.doc(`${USER}/${spec.uid}`).set(settingsDoc({ mode: 'relaxed', onboarded: true, offsetMinutes: 0 }), { merge: true });
  }
  const { a, b } = ACCOUNTS;
  const batch = db.batch();
  batch.set(db.doc(edgePath(a.uid, b.uid)), edgeDoc({ status: 'active', notifyAll: false, readAt: null }));
  batch.set(db.doc(edgePath(b.uid, a.uid)), edgeDoc({ status: 'active', notifyAll: false, readAt: null }));
  await batch.commit();
  // A few messages so the chat is not empty. Fixed ids keep setup idempotent.
  const samples = [
    ['zen-test-msg-1', b.uid, a.uid, 'Hi Zen Test A, this is the emulator test chat.'],
    ['zen-test-msg-2', a.uid, b.uid, 'Got it. Messages here stay between the two test accounts.'],
    ['zen-test-msg-3', b.uid, a.uid, 'Open the keyboard and check the send button.'],
  ];
  const base = Date.now() - 5 * 60_000;
  for (const [i, [id, from, to, body]] of samples.entries()) {
    const ref = db.doc(`${MESSAGE}/${id}`);
    if ((await ref.get()).exists) continue;
    await ref.set(messageDoc({ from, to, body, intent: 'anytime', createdAt: base + i * 60_000 }));
  }
  writeCreds(creds);
  console.log(JSON.stringify({ ok: true, file: FILE, a: a.uid, b: b.uid }));
}

function harness(which = 'a') {
  const creds = readCreds();
  if (!creds?.accounts?.a || !creds?.accounts?.b) throw new Error(`${FILE} missing; run setup first`);
  const me = which === 'b' ? 'b' : 'a';
  const peer = me === 'a' ? 'b' : 'a';
  const mine = creds.accounts[me];
  const other = creds.accounts[peer];
  return {
    id: mine.uid,
    firstName: mine.firstName,
    friendId: other.uid,
    friendName: other.firstName,
    email: mine.email,
    password: mine.password,
  };
}

async function apiKey() {
  if (process.env.ZEN_FIREBASE_API_KEY) return process.env.ZEN_FIREBASE_API_KEY;
  const cfg = JSON.parse(readFileSync(new URL('../google-services.json', import.meta.url), 'utf8'));
  return cfg.client[0].api_key[0].current_key;
}

async function verify() {
  const { db } = await admin();
  const creds = readCreds();
  const a = creds.accounts.a;
  const b = creds.accounts.b;
  const key = await apiKey();
  const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: a.email, password: a.password, returnSecureToken: true }),
  }).then((r) => r.json());
  if (!signIn.idToken) throw new Error(`password sign-in failed: ${signIn.error?.message}`);
  const token = signIn.idToken;
  const uid = signIn.localId;
  const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
  const results = { signedInUid: uid };
  const get = async (path) => (await fetch(`${base}/${path}`, { headers: { Authorization: `Bearer ${token}` } })).status;
  const runQuery = async (structuredQuery) => {
    const r = await fetch(`${base}:runQuery`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
    });
    const j = await r.json();
    if (r.status !== 200) return { status: r.status, error: j.error?.status || j[0]?.error?.status };
    return { status: 200, docs: j.filter((x) => x.document).length };
  };
  // Find one real user (admin read) to probe against.
  const profiles = await db.collection(PROFILE).limit(50).get();
  const real = profiles.docs.map((d) => d.id).find((id) => id !== a.uid && id !== b.uid && /^\d{2,}$/.test(id));
  results.realUserProbed = real ? 'yes' : 'none found';
  results.ownSettings = await get(`${USER}/${uid}`);
  results.ownContacts = await runQuery({ from: [{ collectionId: 'contacts' }], limit: 10, where: undefined });
  results.ownContacts = await (async () => {
    const r = await fetch(`${base}/${USER}/${uid}/contacts`, { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json();
    return { status: r.status, contacts: (j.documents || []).map((d) => d.name.split('/').pop()) };
  })();
  results.testChatMessages = await runQuery({
    from: [{ collectionId: MESSAGE }],
    where: { fieldFilter: { field: { fieldPath: 'members' }, op: 'ARRAY_CONTAINS', value: { stringValue: uid } } },
    limit: 20,
  });
  if (real) {
    results.realUserSettings = await get(`${USER}/${real}`);
    const r = await fetch(`${base}/${USER}/${real}/contacts`, { headers: { Authorization: `Bearer ${token}` } });
    results.realUserContacts = r.status;
    results.realUserMessages = await runQuery({
      from: [{ collectionId: MESSAGE }],
      where: { fieldFilter: { field: { fieldPath: 'members' }, op: 'ARRAY_CONTAINS', value: { stringValue: real } } },
      limit: 5,
    });
    results.realUserReads = await get(`zenReads/${real}`);
    const [x, y] = [real, b.uid].sort();
    results.willReplySoonWithTestBOnly = await get(`zenWillReplySoon/${x}_${y}`);
  }
  results.allMessagesUnfiltered = await runQuery({ from: [{ collectionId: MESSAGE }], limit: 5 });
  results.deviceStatus = await runQuery({ from: [{ collectionId: 'deviceStatus' }], limit: 1 });
  results.identities = await runQuery({ from: [{ collectionId: 'zenIdentities' }], limit: 1 });
  // Which chats do the test accounts have? Every contact edge on both sides.
  const edges = {};
  for (const id of [a.uid, b.uid]) {
    const snap = await db.collection(`${USER}/${id}/contacts`).get();
    edges[id] = snap.docs.map((d) => `${d.id}:${d.data().status}`);
    const reverse = await db.collectionGroup('contacts').where('__name__', '>=', '').get().catch(() => null);
    void reverse;
  }
  // Anyone else who has an edge pointing at a test account.
  for (const id of [a.uid, b.uid]) {
    const inbound = await db.collectionGroup('contacts').get();
    edges[`${id}-inbound-from`] = inbound.docs.filter((d) => d.id === id).map((d) => `${d.ref.parent.parent.id}:${d.data().status}`);
  }
  results.edges = edges;
  console.log(JSON.stringify(results, null, 2));
}

async function status() {
  const creds = readCreds();
  if (!creds) { console.log(JSON.stringify({ file: FILE, exists: false })); return; }
  const out = { file: FILE, accounts: {} };
  for (const [k, v] of Object.entries(creds.accounts)) out.accounts[k] = { uid: v.uid, email: v.email, firstName: v.firstName };
  console.log(JSON.stringify(out, null, 2));
}

const [cmd = 'status', arg] = process.argv.slice(2);
const run = { setup, verify, status, harness: async () => process.stdout.write(JSON.stringify(harness(arg))) }[cmd];
if (!run) { console.error('usage: zen-test-accounts.mjs setup|harness [a|b]|verify|status'); process.exit(2); }
run().catch((e) => { console.error(e?.code || '', e?.message || e); process.exit(1); });
