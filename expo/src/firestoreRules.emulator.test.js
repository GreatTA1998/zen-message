// Runs only against the Firestore emulator, which enforces the repo's firestore.rules (never production):
//   firebase emulators:exec --only auth,firestore,storage --project demo-zen 'cd expo && npm run test:emulator'
// Requests without `Authorization` are judged like an installed app using the public API key;
// `Bearer owner` stands in for the host's service account, which bypasses rules.
// Authed clients use Auth-emulator ID tokens (uid = Zen ID).
import assert from 'node:assert/strict';
import test from 'node:test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const project = process.env.ZEN_EMULATOR_PROJECT || 'demo-zen';
const skip = !FS && 'Firestore emulator not set';
const skipAuth = !(FS && AU) && 'Auth+Firestore emulators not set';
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

test('legacy collections and server-only docs stay closed to the public key', { skip }, async () => {
  const denied = {
    legacyUsers: await status('/users/legacy'),
    legacyChats: await status('/chats/legacy'),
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
  assert.equal(await commit('zenGroups/G2002', { members: arr([s('07'), s('42')]) }, 'Bearer owner'), 200);
  assert.equal(await commit('zenMessages/gq1', { from: s('42'), to: s('G2002'), members: arr([s('07'), s('42')]), body: s('hi'), intent: s('anytime'), createdAt: { integerValue: '5' } }, 'Bearer owner'), 200);
  const q = (auth, uid) => runQuery({ collection: 'zenMessages', filter: { compositeFilter: { op: 'AND', filters: [
    { fieldFilter: { field: { fieldPath: 'members' }, op: 'ARRAY_CONTAINS', value: s(uid) } },
    { fieldFilter: { field: { fieldPath: 'to' }, op: 'EQUAL', value: s('G2002') } },
  ] } }, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 10 }, auth);
  const mine = await q(a, '07');
  assert.equal(mine.status, 200);
  assert.ok(mine.body.some((r) => r.document?.name.endsWith('/gq1')));
  assert.equal((await q(x, '99')).status, 403, 'outsider cannot list the group');
});


test('group history by group id: current members read messages from before they joined or missing them; outsiders and DM lists by `to` are refused', { skip: skipAuth }, async () => {
  const a = await idToken('07'), c = await idToken('55'), x = await idToken('99');
  assert.equal(await commit('zenGroups/G2003', { members: arr([s('07'), s('42'), s('55')]) }, 'Bearer owner'), 200);
  assert.equal(await commit('zenMessages/gh1', { from: s('07'), to: s('G2003'), members: arr([s('07'), s('42')]), body: s('before 55 joined'), intent: s('anytime'), createdAt: { integerValue: '5' } }, 'Bearer owner'), 200);
  const byGroup = (auth, to) => runQuery({ collection: 'zenMessages', filter: { fieldFilter: { field: { fieldPath: 'to' }, op: 'EQUAL', value: s(to) } }, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 10 }, auth);
  const joined = await byGroup(c, 'G2003');
  assert.equal(joined.status, 200, 'a member added later lists the group by id');
  assert.ok(joined.body.some((r) => r.document?.name.endsWith('/gh1')));
  assert.equal((await byGroup(a, 'G2003')).status, 200);
  assert.equal((await byGroup(x, 'G2003')).status, 403, 'outsider cannot list the group');
  assert.equal((await byGroup(c, '42')).status, 403, 'listing DMs by `to` alone stays refused');
});

const where = (...f) => ({ compositeFilter: { op: 'AND', filters: f.map(([field, op, value]) => ({ fieldFilter: { field: { fieldPath: field }, op, value } })) } });
const listMsgs = (auth, ...f) => runQuery({ collection: 'zenMessages', filter: f.length > 1 ? where(...f) : where(...f).compositeFilter.filters[0] }, auth);

test('leaving a group ends its history (members copied onto messages grant nothing); DM queries still pass', { skip: skipAuth }, async () => {
  const a = await idToken('07'), b = await idToken('42'), c = await idToken('55');
  const all = arr([s('07'), s('42'), s('55')]);
  assert.equal(await commit('zenGroups/G2004', { members: all }, 'Bearer owner'), 200);
  assert.equal(await commit('zenMessages/gl1', { from: s('42'), to: s('G2004'), members: all, body: s('group'), intent: s('anytime'), createdAt: n(5) }, 'Bearer owner'), 200);
  assert.equal(await commit('zenMessages/dm1', { from: s('07'), to: s('42'), members: arr([s('07'), s('42')]), body: s('dm'), intent: s('anytime'), createdAt: n(6) }, 'Bearer owner'), 200);
  const inGroup = (auth, uid) => listMsgs(auth, ['members', 'ARRAY_CONTAINS', s(uid)], ['to', 'EQUAL', s('G2004')]);
  assert.equal((await inGroup(c, '55')).status, 200, 'a member reads before leaving');
  assert.equal(await status('/zenMessages/gl1', { auth: c }), 200);
  assert.equal(await commit('zenGroups/G2004', { members: arr([s('07'), s('42')]) }, 'Bearer owner'), 200); // 55 leaves
  assert.equal(await status('/zenMessages/gl1', { auth: c }), 403, 'leaver cannot get a group message');
  assert.equal((await inGroup(c, '55')).status, 403, 'leaver cannot list by members');
  assert.equal((await listMsgs(c, ['to', 'EQUAL', s('G2004')])).status, 403, 'leaver cannot list by group id');
  assert.equal((await listMsgs(c, ['members', 'ARRAY_CONTAINS', s('55')])).status, 403, 'nor by members alone');
  const stay = await inGroup(a, '07');
  assert.equal(stay.status, 200);
  assert.ok(stay.body.some((r) => r.document?.name.endsWith('/gl1')), 'current members keep reading');
  assert.equal(await status('/zenMessages/gl1', { auth: a }), 200);
  const pair = arr([s('07'), s('42')]);
  const dm = await listMsgs(a, ['members', 'ARRAY_CONTAINS', s('07')], ['from', 'IN', pair], ['to', 'IN', pair]);
  assert.equal(dm.status, 200, 'the DM thread query (from/to in the pair) still passes');
  assert.ok(dm.body.some((r) => r.document?.name.endsWith('/dm1')));
  assert.equal((await listMsgs(b, ['members', 'ARRAY_CONTAINS', s('42')], ['from', 'EQUAL', s('07')], ['to', 'EQUAL', s('42')])).status, 200, 'latest inbound DM query');
  assert.equal(await status('/zenMessages/dm1', { auth: b }), 200);
  assert.equal(await status('/zenMessages/dm1', { auth: c }), 403);
  assert.equal(await status('/zenMessages/nope', { auth: c }), 404, 'a missing message still reads as missing');
});

test('avatar: only your own upload under media/<you>/avatar-*, or the value already there', { skip: skipAuth }, async () => {
  const a = await idToken('07');
  assert.equal(await commit('zenProfiles/07', { firstName: s('Ada'), avatar: s('https://legacy.example/a.png') }, 'Bearer owner'), 200);
  const set = (avatar, firstName = 'Ada') => commit('zenProfiles/07', { firstName: s(firstName), avatar }, a);
  assert.equal(await set(s('https://legacy.example/a.png'), 'Adah'), 200, 'renaming keeps an existing avatar');
  assert.equal(await set(s('zen-media:media/42/c1-p.jpg')), 403, "another person's chat media");
  assert.equal(await set(s('zen-media:media/07/c1-p.jpg')), 403, 'your own chat photo is not an avatar upload');
  assert.equal(await set(s('https://evil.example/x.png')), 403, 'arbitrary URLs');
  assert.equal(await set(s('zen-media:media/07/avatar-1797300000000.jpg')), 200, 'your own avatar upload');
  assert.equal(await set(nul), 200, 'removing it');
});

test('reactions: chat members may set/clear only their own key; saved stickers are owner-only', { skip: skipAuth }, async () => {
  const a = await idToken('07'), b = await idToken('42'), c = await idToken('99');
  assert.equal(await commit('zenUsers/07/contacts/42', edge('active'), 'Bearer owner'), 200);
  assert.equal(await commit('zenUsers/42/contacts/07', edge('active'), 'Bearer owner'), 200);
  const stickerRef = 'zen-media:media/07/draw1-s.png';
  const msg = {
    from: s('07'), to: s('42'), members: arr([s('07'), s('42')]), body: s('hi'), intent: s('anytime'),
    receiveBy: nul, createdAt: n(10), routedAt: nul, sticker: s(stickerRef),
  };
  assert.equal(await commit('zenMessages/local-react-1', msg, a, serverTime('sentAt')), 200);

  const patchReactions = (id, mapFields, auth) => status(`/zenMessages/${id}?updateMask.fieldPaths=reactions`, {
    method: 'PATCH', auth, body: { fields: { reactions: { mapValue: { fields: mapFields } } } },
  });
  // Member sets own emoji reaction
  assert.equal(await patchReactions('local-react-1', { '42': s('❤️') }, b), 200, 'recipient can react with emoji');
  // Other member adds own drawing sticker reaction without touching peer
  assert.equal(await patchReactions('local-react-1', { '42': s('❤️'), '07': s(stickerRef) }, a), 200, 'sender can react with sticker');
  // Stranger cannot react
  assert.equal(await patchReactions('local-react-1', { '42': s('❤️'), '07': s(stickerRef), '99': s('👍') }, c), 403, 'non-member cannot react');
  // Member cannot overwrite another user's reaction
  assert.equal(await patchReactions('local-react-1', { '42': s('😂'), '07': s('👍') }, b), 403, 'cannot modify peer reaction');
  // Invalid zen-media ref rejected
  assert.equal(await patchReactions('local-react-1', { '42': s('zen-media:invalid'), '07': s(stickerRef) }, b), 403, 'invalid mediaRef rejected');
  // Member removes own reaction
  assert.equal(await patchReactions('local-react-1', { '07': s(stickerRef) }, b), 200, 'recipient can remove own reaction');

  // Saved stickers: owner-only under zenUsers/{uid}/stickers/{id}
  const saved = { ref: s(stickerRef), createdAt: n(100) };
  assert.equal(await commit('zenUsers/07/stickers/media_07_draw1-s.png', saved, a), 200, 'owner can save sticker');
  assert.equal(await status('/zenUsers/07/stickers/media_07_draw1-s.png', { auth: a }), 200, 'owner can read saved sticker');
  assert.equal(await status('/zenUsers/07/stickers/media_07_draw1-s.png', { auth: b }), 403, 'other user cannot read saved sticker');
  assert.equal(await commit('zenUsers/07/stickers/media_07_draw1-s.png', saved, b), 403, 'other user cannot write saved sticker');
  assert.equal(await commit('zenUsers/07/stickers/bad', { ref: s('data:image/png;base64,AA=='), createdAt: n(100) }, a), 403, 'non-mediaRef rejected');
  assert.equal(await status('/zenUsers/07/stickers/media_07_draw1-s.png', { method: 'DELETE', auth: a }), 200, 'owner can delete saved sticker');
});

test('will reply soon: chat members read the shared signal; each person sets or clears only their own key with server time', { skip: skipAuth }, async () => {
  const a = await idToken('07'), b = await idToken('42'), c = await idToken('55'), x = await idToken('99');
  for (const [o, p] of [['07', '42'], ['42', '07']]) assert.equal(await commit(`zenUsers/${o}/contacts/${p}`, edge('active'), 'Bearer owner'), 200);
  assert.equal(await commit('zenGroups/G3000', { members: arr([s('07'), s('42'), s('55')]) }, 'Bearer owner'), 200);
  const soon = (path, keys, auth) => status(`/${path}?` + keys.map((k) => 'updateMask.fieldPaths=' + encodeURIComponent('soon.`' + k + '`')).join('&'), {
    method: 'PATCH', auth, body: { fields: { soon: { mapValue: { fields: Object.fromEntries(keys.map((k) => [k, { timestampValue: '2020-01-01T00:00:00Z' }])) } } } },
  });
  const soonNow = (path, key, auth) => status(':commit', { method: 'POST', auth, body: { writes: [{ update: { name: name(path), fields: { soon: { mapValue: { fields: {} } } } }, updateMask: { fieldPaths: ['soon.`' + key + '`'] }, updateTransforms: [{ fieldPath: 'soon.`' + key + '`', setToServerValue: 'REQUEST_TIME' }] }] } });
  const clear = (path, key, auth) => status(':commit', { method: 'POST', auth, body: { writes: [{ update: { name: name(path), fields: {} }, updateMask: { fieldPaths: ['soon.`' + key + '`'] } }] } });
  const dm = 'zenWillReplySoon/07_42';
  assert.equal(await soonNow(dm, '42', b), 200, 'recipient marks the DM');
  assert.equal(await status('/' + dm, { auth: a }), 200, 'the other person reads it');
  assert.equal(await status('/' + dm, { auth: b }), 200, 'the marker reads it');
  assert.equal(await status('/' + dm, { auth: x }), 403, 'a stranger cannot read it');
  assert.equal(await soonNow(dm, '07', b), 403, 'cannot set the other person\'s key');
  assert.equal(await soon(dm, ['42'], b), 403, 'client-chosen time is refused');
  assert.equal(await soonNow(dm, '99', x), 403, 'a stranger cannot write it');
  assert.equal(await soonNow('zenWillReplySoon/42_07', '42', b), 403, 'only the sorted DM id is used');
  assert.equal(await soonNow(dm, '07', a), 200, 'both sides can mark');
  assert.equal(await clear(dm, '42', b), 200, 'marker clears own key');
  assert.equal(await clear(dm, '07', b), 403, 'cannot clear the other person\'s key');
  const g = 'zenWillReplySoon/G3000';
  assert.equal(await soonNow(g, '55', c), 200, 'group member marks');
  assert.equal(await status('/' + g, { auth: a }), 200, 'other group member reads');
  assert.equal(await status('/' + g, { auth: x }), 403, 'non-member cannot read');
  assert.equal(await soonNow(g, '99', x), 403, 'non-member cannot write');
  assert.equal(await soonNow('zenWillReplySoon/G3001', '55', c), 403, 'no such group');
});

test('contact prefs: only the owner reads or writes zenContactPrefs/{uid}, and only known fields', { skip: skipAuth }, async () => {
  const a = await idToken('07'), b = await idToken('42');
  const prefs = { order: arr([s('42'), s('99')]), orderAt: n(1000), archived: { mapValue: { fields: { '99': n(5) } } }, archivedAt: n(1000) };
  assert.equal(await commit('zenContactPrefs/07', prefs, a), 200, 'owner can write');
  assert.equal(await status('/zenContactPrefs/07', { auth: a }), 200, 'owner can read');
  assert.equal(await status('/zenContactPrefs/07', { auth: b }), 403, 'other user cannot read');
  assert.equal(await commit('zenContactPrefs/07', prefs, b), 403, 'other user cannot write');
  assert.equal(await status('/zenContactPrefs/07'), 403, 'signed-out cannot read');
  assert.equal(await commit('zenContactPrefs/07', { ...prefs, extra: s('x') }, a), 403, 'unknown field rejected');
  assert.equal(await commit('zenContactPrefs/07', { order: s('42') }, a), 403, 'order must be a list');
  assert.equal(await status('/zenContactPrefs/07', { method: 'DELETE', auth: a }), 403, 'client delete refused');
});
