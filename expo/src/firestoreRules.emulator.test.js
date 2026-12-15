// Runs only against the Firestore emulator, which enforces the repo's firestore.rules (never production):
//   firebase emulators:exec --only auth,firestore,storage --project demo-zen 'cd expo && npm run test:emulator'
// Requests without `Authorization` are judged like an installed app using the public API key;
// `Bearer owner` stands in for the host's service account, which bypasses rules.
// Authed clients use Auth-emulator ID tokens (uid = Zen ID).
import assert from 'node:assert/strict';
import test from 'node:test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const project = process.env.ZEN_EMULATOR_PROJECT || 'demo-zen';
const skip = !FS && 'Firestore emulator not set';
const skipAuth = !(FS && AU) && 'Auth+Firestore emulators not set';
const app = { host: `http://${FS}`, project };
const docs = `http://${FS}/v1/projects/${project}/databases/(default)/documents`;
const name = (path) => `projects/${project}/databases/(default)/documents/${path}`;
const status = (path, { method = 'GET', body, auth } = {}) => fetch(`${docs}${path}`, {
  method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: body && JSON.stringify(body),
}).then((r) => r.status);
const write = (path, fields, transforms) => ({
  update: { name: name(path), fields },
  ...(transforms?.length ? { updateTransforms: transforms } : {}),
});
const commit = (path, fields, auth, transforms) => status(':commit', { method: 'POST', auth, body: { writes: [write(path, fields, transforms)] } });
const batch = (writes, auth) => status(':commit', {
  method: 'POST', auth,
  body: { writes: writes.map((w) => (w.delete ? { delete: name(w.delete) } : write(w.path, w.fields, w.transforms))) },
});
const serverTime = (...fields) => fields.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' }));
const user = (id, contacts) => ({ id, provider: 'apple', subject: `s-${id}`, identities: [{ provider: 'apple', subject: `s-${id}` }], firstName: id, onboarded: true, mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, contacts, messages: [], digest: null, pendingEffects: [] });

function emuAuth() {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AU;
  if (!getApps().length) initializeApp({ projectId: project });
  return getAuth();
}

/** Mint an ID token whose Firebase uid is the Zen ID (Auth emulator + Admin). */
async function idToken(uid) {
  const auth = emuAuth();
  try { await auth.createUser({ uid }); } catch (e) { if (e.code !== 'auth/uid-already-exists') throw e; }
  const custom = await auth.createCustomToken(uid);
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const body = await r.json();
  if (!body.idToken) throw new Error(`auth_emu_${r.status}`);
  return `Bearer ${body.idToken}`;
}

const s = (v) => ({ stringValue: v });
const n = (v) => ({ integerValue: String(v) });
const b = (v) => ({ booleanValue: v });
const nul = { nullValue: null };
const arr = (values) => ({ arrayValue: { values } });
const settings = { mode: s('batched'), dayHour: n(19), dayMinute: n(0), offsetMinutes: n(0), onboarded: b(true) };
const profile = (name) => ({ firstName: s(name), avatar: nul });
const edge = (statusName, extra = {}) => ({ status: s(statusName), ...extra });

test('installed apps keep working: seed, send, inbox and the cron gate on the shared doc', { skip }, async () => {
  const state = { users: { AAA: user('AAA', [{ id: 'BBB', status: 'active' }]), BBB: user('BBB', [{ id: 'AAA', status: 'active' }]) }, sessions: { tokA: 'AAA', tokB: 'BBB' } };
  await createFirestoreStorage('live', app).transact((store) => store.setItem('zen-message.device', JSON.stringify(state), state));
  const phone = createCloudApi('live', app);
  await phone('/v1/messages', { token: 'tokA', method: 'POST', body: { clientId: 'rules-1', contactId: 'BBB', body: 'hi', intent: 'realtime' } });
  const inbox = await createCloudApi('live', app)('/v1/inbox?offset=0', { token: 'tokB' });
  assert.ok(inbox.state.messages.some((m) => m.id === 'rules-1'));
  await createCloudApi('live', app).gatedTick(Date.now());
  assert.equal(await commit('zenExpoState/live', { json: { stringValue: JSON.stringify(state) } }), 200); // pre-gate builds wrote json only
  assert.equal(await commit('zenExpoState/media-rules-1-s', { data: { stringValue: 'data:image/png;base64,AA==' } }), 200);
  assert.equal(await status('/zenExpoState/media-rules-1-s'), 200);
});

test('blob extras and legacy collections stay closed to the public key', { skip }, async () => {
  const denied = {
    legacyUsers: await status('/users/legacy'),
    legacyChats: await status('/chats/legacy'),
    list: await status('/zenExpoState'),
    otherDoc: await status('/zenExpoState/other'),
    deleteLive: await status('/zenExpoState/live', { method: 'DELETE' }),
    extraLiveField: await commit('zenExpoState/live', { json: { stringValue: '{}' }, rev: { stringValue: 'r' }, admin: { booleanValue: true } }),
    nonStringJson: await commit('zenExpoState/live', { json: { integerValue: '1' } }),
    extraGateField: await commit('zenExpoState/live-schedule', { nextDueAt: { nullValue: null }, rev: { stringValue: 'r' }, doc: { stringValue: 'live' }, x: { stringValue: '' } }),
    unauthProfile: await status('/zenProfiles/07'),
    unauthNotify: await status('/zenNotify/07'),
  };
  assert.deepEqual(denied, Object.fromEntries(Object.keys(denied).map((k) => [k, 403])));
  assert.equal(await status('/zenUsers/AAA', { method: 'PATCH', body: { fields: { mode: s('relaxed') } }, auth: 'Bearer owner' }), 200);
});

test('authed friends can request, accept, send; server-only docs stay closed', { skip: skipAuth }, async () => {
  const a = await idToken('07'), b = await idToken('42');
  assert.equal(await commit('zenProfiles/07', profile('Ada'), 'Bearer owner'), 200);
  assert.equal(await commit('zenProfiles/42', profile('Gus'), 'Bearer owner'), 200);
  assert.equal(await commit('zenUsers/07', settings, 'Bearer owner'), 200);
  assert.equal(await commit('zenUsers/42', settings, 'Bearer owner'), 200);

  assert.equal(await status('/zenProfiles/42', { auth: a }), 200);
  assert.equal(await status('/zenUsers/07', { auth: a }), 200);
  assert.equal(await status('/zenUsers/42', { auth: a }), 403);

  assert.equal(await batch([
    { path: 'zenUsers/07/contacts/42', fields: edge('pending-out') },
    { path: 'zenUsers/42/contacts/07', fields: edge('pending-in') },
  ], a), 200);
  assert.equal(await batch([
    { path: 'zenUsers/42/contacts/07', fields: edge('active') },
    { path: 'zenUsers/07/contacts/42', fields: edge('active') },
  ], b), 200);

  const msg = {
    from: s('07'), to: s('42'), members: arr([s('07'), s('42')]), body: s('hi'), intent: s('realtime'),
    receiveBy: nul, createdAt: n(1), routedAt: nul,
  };
  assert.equal(await commit('zenMessages/local-rules-1', msg, a, serverTime('sentAt')), 200);
  assert.equal(await status('/zenMessages/local-rules-1', { auth: b }), 200);
  assert.equal(await commit('zenMessages/local-rules-2', { ...msg, photo: s('data:image/png;base64,AA==') }, a, serverTime('sentAt')), 403);
  assert.equal(await commit('zenMessages/local-rules-3', { ...msg, parentId: s('local-rules-1') }, a, serverTime('sentAt')), 200);
  assert.equal(await commit('zenMessages/local-rules-4', { ...msg, parentId: n(1) }, a, serverTime('sentAt')), 403);
  const patch = (id, fields, auth) => status(`/zenMessages/${id}?${Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&')}`, { method: 'PATCH', auth, body: { fields } });
  assert.equal(await patch('local-rules-1', { body: s('edited by recipient') }, b), 403, 'recipient cannot edit');
  assert.equal(await patch('local-rules-1', { intent: s('anytime') }, a), 403, 'sender cannot change anything but body');
  assert.equal(await patch('local-rules-1', { body: s('') }, a), 403);
  assert.equal(await patch('local-rules-1', { body: s('edited') }, a), 200, 'sender edits body');
  assert.equal(await status('/zenMessages/local-rules-1', { method: 'DELETE', auth: b }), 403, 'recipient cannot delete');
  assert.equal(await status('/zenMessages/local-rules-1', { method: 'DELETE', auth: a }), 200, 'sender deletes');
  assert.equal(await status('/zenMessages/local-rules-1', { auth: a }), 404);
  assert.equal(await commit('zenNotify/07', { digest: nul }, a), 403);
  assert.equal(await commit('zenIdentities/apple:x', { uid: s('07') }, a), 403);
  assert.equal(await commit('zenMeta/cutover', { at: { timestampValue: new Date().toISOString() } }, a), 403);
  assert.equal(await status('/zenNotify/07', { auth: a }), 403);
});

test('a host-written block shuts the blocked person out: no message, no request, no clean-up of the blocker\'s edge', { skip: skipAuth }, async () => {
  const a = await idToken('61'), b = await idToken('62');
  for (const [id, name] of [['61', 'Blocker'], ['62', 'Blocked']]) { assert.equal(await commit('zenProfiles/' + id, profile(name), 'Bearer owner'), 200); assert.equal(await commit('zenUsers/' + id, settings, 'Bearer owner'), 200); }
  assert.equal(await batch([{ path: 'zenUsers/61/contacts/62', fields: edge('active') }, { path: 'zenUsers/62/contacts/61', fields: edge('active') }], 'Bearer owner'), 200);
  const msg = { from: s('62'), to: s('61'), members: arr([s('62'), s('61')]), body: s('hi'), intent: s('realtime'), receiveBy: nul, createdAt: n(1), routedAt: nul };
  assert.equal(await commit('zenMessages/block-rules-1', msg, b, serverTime('sentAt')), 200, 'sends while friends');
  assert.equal(await commit('zenUsers/61/contacts/62', edge('blocked'), 'Bearer owner'), 200, 'the host marks the block');
  assert.equal(await commit('zenMessages/block-rules-2', msg, b, serverTime('sentAt')), 403, 'blocked sender is refused');
  assert.equal(await batch([{ path: 'zenUsers/62/contacts/61', fields: edge('pending-out') }, { path: 'zenUsers/61/contacts/62', fields: edge('pending-in') }], b), 403, 'blocked person cannot send a new request');
  assert.equal(await status('/zenUsers/61/contacts/62', { method: 'DELETE', auth: b }), 403, 'blocked person cannot delete the blocker\'s edge');
  assert.equal(await commit('zenUsers/61/contacts/62', edge('active'), a), 403, 'the blocker\'s client cannot unblock by itself (the host does)');
  assert.equal(await commit('zenUsers/61/contacts/62', edge('active', { notifyAll: b(true) }), 'Bearer owner'), 200, 'the host unblocks');
  assert.equal(await commit('zenMessages/block-rules-3', msg, b, serverTime('sentAt')), 200, 'delivers again after unblock');
});

const runQuery = (where, auth) => fetch(docs + ':runQuery', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: where.collection }], where: where.filter } }),
}).then(async (r) => ({ status: r.status, body: await r.json() }));
const idsIn = (collection, ids) => ({ collection, filter: { fieldFilter: { field: { fieldPath: '__name__' }, op: 'IN', value: arr(ids.map((id) => ({ referenceValue: name(collection + '/' + id) }))) } } });

test('old builds: peer-card query (documentId in [...]) still works when a G group id is among the contacts', { skip: skipAuth }, async () => {
  const a = await idToken('07');
  assert.equal(await commit('zenProfiles/07', profile('Ada'), 'Bearer owner'), 200);
  assert.equal(await commit('zenProfiles/42', profile('Gus'), 'Bearer owner'), 200);
  assert.equal(await commit('zenProfiles/G1000', profile('Weekend'), 'Bearer owner'), 200);
  const people = await runQuery(idsIn('zenProfiles', ['07', '42']), a);
  assert.equal(people.status, 200);
  const mixed = await runQuery(idsIn('zenProfiles', ['07', '42', 'G1000']), a);
  assert.equal(mixed.status, 200, 'a group id in the list must not deny the whole chunk (friends would lose their names)');
  assert.deepEqual(mixed.body.map((r) => r.document?.fields?.firstName?.stringValue).filter(Boolean).sort(), ['Ada', 'Gus', 'Weekend']);
});


test('group messages: members send and read; strangers, forged lists and client group writes are refused; the member edits its own G edge', { skip: skipAuth }, async () => {
  const a = await idToken('07'), gus = await idToken('42'), x = await idToken('99');
  assert.equal(await commit('zenGroups/G2000', { members: arr([s('07'), s('42'), s('55')]) }, 'Bearer owner'), 200);
  assert.equal(await commit('zenUsers/42/contacts/G2000', edge('active'), 'Bearer owner'), 200);
  const msg = (from, members, extra = {}) => ({ from: s(from), to: s('G2000'), members: arr(members.map(s)), body: s('hi all'), intent: s('realtime'), receiveBy: nul, createdAt: n(1), routedAt: nul, ...extra });
  assert.equal(await commit('zenMessages/g-ok', msg('07', ['07', '42', '55']), a, serverTime('sentAt')), 200, 'member sends');
  assert.equal(await commit('zenMessages/g-stale', msg('07', ['07', '42']), a, serverTime('sentAt')), 200, 'a stale (smaller) list is fine');
  assert.equal(await commit('zenMessages/g-stranger', msg('07', ['07', '42', '99']), a, serverTime('sentAt')), 403, 'a stranger in the list is refused');
  assert.equal(await commit('zenMessages/g-nonmember', msg('99', ['99', '07']), x, serverTime('sentAt')), 403, 'non-member cannot send');
  assert.equal(await commit('zenMessages/g-spoof', msg('42', ['07', '42']), a, serverTime('sentAt')), 403, 'cannot speak as someone else');
  assert.equal(await commit('zenMessages/g-missing', { ...msg('07', ['07', '42']), to: s('G2999') }, a, serverTime('sentAt')), 403, 'no such group');
  assert.equal(await commit('zenMessages/g-routed', msg('07', ['07', '42'], { routedTo: arr([s('42')]) }), a, serverTime('sentAt')), 403, 'routedTo is host-only');
  assert.equal(await status('/zenMessages/g-ok', { auth: gus }), 200, 'member reads');
  assert.equal(await status('/zenMessages/g-ok', { auth: x }), 403, 'stranger cannot read');
  assert.equal(await status('/zenGroups/G2000', { auth: gus }), 200);
  assert.equal(await status('/zenGroups/G2000', { auth: x }), 403);
  assert.equal(await commit('zenGroups/G2000', { members: arr([s('07'), s('42'), s('99')]) }, a), 403, 'clients never write membership');
  assert.equal(await commit('zenUsers/07/contacts/G2000', edge('active'), a), 403, 'clients cannot create a group edge');
  assert.equal(await commit('zenUsers/42/contacts/G2000', edge('active', { notifyAll: b(true) }), gus), 200, 'member turns on its own star for the group');
  const patch = (id, fields, auth) => status('/zenMessages/' + id + '?updateMask.fieldPaths=body', { method: 'PATCH', auth, body: { fields } });
  assert.equal(await patch('g-ok', { body: s('edited') }, a), 200, 'sender edits');
  assert.equal(await patch('g-ok', { body: s('nope') }, gus), 403, 'another member cannot edit');
});


test('members can list their groups (array-contains query)', { skip: skipAuth }, async () => {
  const a = await idToken('07'), x = await idToken('99');
  assert.equal(await commit('zenGroups/G2001', { members: arr([s('07'), s('42')]) }, 'Bearer owner'), 200);
  const mine = (auth, uid) => runQuery({ collection: 'zenGroups', filter: { fieldFilter: { field: { fieldPath: 'members' }, op: 'ARRAY_CONTAINS', value: s(uid) } } }, auth);
  const listed = await mine(a, '07');
  assert.equal(listed.status, 200);
  assert.ok(listed.body.some((r) => r.document?.name.endsWith('/G2001')));
  assert.equal((await mine(x, '07')).status, 403, 'cannot list someone else\'s groups');
});


test('group thread query: members read their group, others cannot', { skip: skipAuth }, async () => {
  const a = await idToken('07'), x = await idToken('99');
  assert.equal(await commit('zenMessages/gq1', { from: s('42'), to: s('G2002'), members: arr([s('07'), s('42')]), body: s('hi'), intent: s('anytime'), createdAt: { integerValue: '5' } }, 'Bearer owner'), 200);
  const q = (auth, uid) => runQuery({ collection: 'zenMessages', filter: { compositeFilter: { op: 'AND', filters: [
    { fieldFilter: { field: { fieldPath: 'members' }, op: 'ARRAY_CONTAINS', value: s(uid) } },
    { fieldFilter: { field: { fieldPath: 'to' }, op: 'EQUAL', value: s('G2002') } },
  ] } }, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 10 }, auth);
  const mine = await q(a, '07');
  assert.equal(mine.status, 200);
  assert.ok(mine.body.some((r) => r.document?.name.endsWith('/gq1')));
  assert.equal((await q(x, '99')).body.filter((r) => r.document).length, 0, 'outsider sees nothing');
});

