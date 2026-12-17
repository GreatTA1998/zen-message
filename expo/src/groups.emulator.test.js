// Group chats against the Firestore emulator with the host's Admin SDK: fan-out, retries and account delete.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { saveGroup } from '../../src/lib/groups.js';
import { routeMessage, unsendMessage } from '../../src/lib/notify.js';
import { createAccounts } from '../../src/lib/accounts.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !FS && 'Firestore emulator not set';
const settings = { mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, onboarded: true };
const ok = async (m) => ({ ok: true, sent: m.length, results: m.map(() => ({ status: 'ok' })) });
const who = (m) => /member(\d+)x/.exec(m.to)[1];

async function store(seed) {
  const app = initializeApp({ projectId: process.env.ZEN_EMULATOR_PROJECT || 'demo-zen' }, 'groups-' + Math.random());
  const db = getFirestore(app);
  for (const [path, data] of Object.entries(seed)) await db.doc(path).set(data);
  return { db, done: () => deleteApp(app) };
}

test('emulator: create, fan out to every member but the speaker, retry and resume without a second push, unsend clears all', { skip }, async () => {
  const run = Date.now() % 100000, U = (n) => String(7000000 + run * 10 + n);
  const [A, B, C, D] = [1, 2, 3, 4].map(U);
  const seed = { ['zenProfiles/' + B]: { firstName: 'Mina', avatar: null } };
  for (const u of [A, B, C, D]) Object.assign(seed, { ['zenUsers/' + u]: settings, ['zenPushTokens/ExponentPushToken[member' + u + 'x]']: { uid: u } });
  Object.assign(seed, { ['zenUsers/' + A + '/contacts/' + B]: { status: 'active' }, ['zenUsers/' + A + '/contacts/' + C]: { status: 'active' }, ['zenUsers/' + B + '/contacts/' + D]: { status: 'active' } });
  const { db, done } = await store(seed);
  const { groupId, members } = await saveGroup({ db, callerUid: A, name: 'Weekend', add: [B, C] });
  assert.match(groupId, /^G\d{4,}$/);
  await assert.rejects(saveGroup({ db, callerUid: A, groupId, add: [D] }), { code: 'not_a_contact' });
  assert.deepEqual((await saveGroup({ db, callerUid: B, groupId, add: [D] })).members, [...members, D]);
  for (const u of [A, B, C, D]) assert.equal((await db.doc('zenUsers/' + u + '/contacts/' + groupId).get()).data().status, 'active');
  await db.doc('zenUsers/' + C + '/contacts/' + groupId).set({ status: 'active', notifyAll: true });

  const msg = (intent, extra = {}) => ({ from: B, to: groupId, members: [A, B, C, D], body: 'dinner?', intent, createdAt: Date.now(), receiveBy: null, routedAt: null, ...extra });
  await db.doc('zenMessages/' + groupId + '-rt').set(msg('realtime'));
  await db.doc('zenMessages/' + groupId + '-half').set(msg('realtime', { routedTo: [A] }));
  await db.doc('zenMessages/' + groupId + '-zen').set(msg('anytime'));
  const sent = [], send = async (m) => { sent.push(...m); return ok(m); };
  await routeMessage({ db, messageId: groupId + '-rt', callerUid: B, send });
  assert.deepEqual(sent.map(who).sort(), [A, C, D].sort(), 'receive ran once per member except the speaker');
  assert.ok(sent.every((m) => m.title === 'Weekend' && m.body === 'Mina: dinner?'));
  assert.equal((await db.doc('zenNotify/' + B).get()).exists, false);
  assert.equal((await routeMessage({ db, messageId: groupId + '-rt', callerUid: B, send })).skipped, true);
  assert.equal(sent.length, 3, 'a retry pushes nothing');
  sent.length = 0;
  await routeMessage({ db, messageId: groupId + '-half', callerUid: B, send });
  assert.deepEqual(sent.map(who).sort(), [C, D].sort(), 'resume skips the member already done');
  assert.ok((await db.doc('zenMessages/' + groupId + '-half').get()).data().routedAt > 0);
  sent.length = 0;
  await routeMessage({ db, messageId: groupId + '-zen', callerUid: B, send });
  assert.deepEqual(sent.map(who), [C], 'zen pushes only the member whose star is on for this group');
  const heldA = (await db.doc('zenNotify/' + A).get()).data().notify.find((i) => i.messageId === groupId + '-zen');
  assert.equal(heldA.contactId, groupId);
  await unsendMessage({ db, messageId: groupId + '-zen', callerUid: B });
  for (const u of [A, D]) assert.equal((await db.doc('zenNotify/' + u).get()).data().notify.some((i) => i.messageId === groupId + '-zen'), false);
  await done();
});

test('emulator: deleting an account leaves its groups and keeps other people\'s group messages', { skip }, async () => {
  const run = Date.now() % 100000, A = String(8000000 + run * 10 + 1), B = String(8000000 + run * 10 + 2), G = 'G9' + String(run).padStart(5, '0');
  const { db, done } = await store({
    ['zenGroups/' + G]: { members: [A, B], createdAt: 1 }, ['zenUsers/' + A]: settings, ['zenProfiles/' + A]: { firstName: 'Ada', avatar: null },
    ['zenMessages/' + G + '-theirs']: { from: B, to: G, members: [A, B], body: 'keep', intent: 'realtime', createdAt: 1, routedAt: 1 },
    ['zenMessages/' + G + '-mine']: { from: A, to: G, members: [A, B], body: 'go', intent: 'realtime', createdAt: 2, routedAt: 2 },
    ['zenMessages/' + G + '-dm']: { from: B, to: A, members: [B, A], body: 'go', intent: 'realtime', createdAt: 3, routedAt: 3 },
  });
  await createAccounts({ db, auth: { deleteUser: async () => {} }, verify: async () => ({}) }).deleteAccount(A);
  assert.equal((await db.doc('zenMessages/' + G + '-theirs').get()).exists, true, 'another member\'s group message stays');
  assert.equal((await db.doc('zenMessages/' + G + '-mine').get()).exists, false);
  assert.equal((await db.doc('zenMessages/' + G + '-dm').get()).exists, false);
  assert.deepEqual((await db.doc('zenGroups/' + G).get()).data().members, [B]);
  await done();
});

test('emulator: adding a member adds them to the group\'s earlier messages, so older app builds show the history too', { skip }, async () => {
  const run = Date.now() % 100000, A = String(8500000 + run * 10 + 1), B = String(8500000 + run * 10 + 2), C = String(8500000 + run * 10 + 3);
  const { db, done } = await store({ ['zenUsers/' + A + '/contacts/' + B]: { status: 'active' }, ['zenUsers/' + A + '/contacts/' + C]: { status: 'active' } });
  const { groupId } = await saveGroup({ db, callerUid: A, name: 'History', add: [B] });
  await db.doc('zenMessages/' + groupId + '-1').set({ from: A, to: groupId, members: [A, B], body: 'before', intent: 'realtime', createdAt: 1, routedAt: 1 });
  await db.doc('zenMessages/dm-' + groupId).set({ from: A, to: B, members: [A, B], body: 'dm', intent: 'realtime', createdAt: 1, routedAt: 1 });
  await saveGroup({ db, callerUid: A, groupId, add: [C] });
  assert.deepEqual((await db.doc('zenMessages/' + groupId + '-1').get()).data().members, [A, B, C]);
  assert.deepEqual((await db.doc('zenMessages/dm-' + groupId).get()).data().members, [A, B], 'DMs untouched');
  await done();
});
