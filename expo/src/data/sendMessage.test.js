import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

let store, reads, writes, posts, uploads, drawings, uid;
let writeGate, writeError, post, token;
const error = (code) => Object.assign(new Error(code), { code });
const tick = () => new Promise((r) => setImmediate(r));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

await mock.module('firebase/firestore', { namedExports: {
  ...(await import('firebase/firestore')),
  doc: (_d, ...p) => ({ path: p.join('/') }),
  serverTimestamp: () => 'server-time',
  getDoc: async ({ path }) => {
    reads.push(path);
    return { exists: () => path in store, data: () => store[path] };
  },
  setDoc: async ({ path }, data) => {
    if (!path.startsWith('zenMessages/')) { store[path] = data; return; }
    writes.push(path);
    if (writeGate) await writeGate.promise;
    if (writeError) throw writeError;
    // Firestore rules reject overwriting a sent message with a new send.
    if (path in store) throw error('permission-denied');
    if (data.to.startsWith('G') && !data.members.every((m) => store['zenGroups/' + data.to]?.members.includes(m))) throw error('permission-denied');
    store[path] = data;
  },
} });
await mock.module('./firebase.js', { namedExports: {
  firestoreDb: () => ({}),
  firebaseAuth: () => ({ currentUser: { uid, getIdToken: () => token ? token() : Promise.resolve('token') } }),
} });
await mock.module('./host.js', { namedExports: {
  hostPost: (path, body, auth) => { posts.push({ path, body, auth }); return post ? post() : Promise.resolve({}); },
} });
const realMedia = await import('../mediaStorage.js');
await mock.module('../mediaStorage.js', { namedExports: {
  ...realMedia,
  createStorageMedia: () => ({ put: async (id) => { uploads.push(id); return 'zen-media:media/07/' + id + '.png'; } }),
} });
await mock.module('./ownDrawingsStore.js', { namedExports: {
  rememberOwnDrawing: async (me, ref) => { drawings.push({ me, ref }); },
} });

const { sendMessage } = await import('./actions.js');
const { rememberInboxGroups } = await import('./inboxGroups.js');
const { createOutbox } = await import('../outbox.js');

let clearGroups;
test.beforeEach(() => {
  uid = '07';
  store = { 'zenGroups/G1000': { members: ['07', '42', '55'] } };
  reads = []; writes = []; posts = []; uploads = []; drawings = [];
  writeGate = null; writeError = null; post = null; token = null;
  clearGroups = rememberInboxGroups(null, null);
});

const msg = (extra = {}) => ({ id: 'm1', contactId: '42', body: 'hello', intent: 'realtime', createdAt: 1000, attempts: 0, ...extra });
const drawing = 'data:image/png;base64,AAAA';

test('a first send waits only for the server write, and notification runs in the background', async () => {
  writeGate = deferred();
  const pendingToken = deferred();
  token = () => pendingToken.promise;
  const pendingPost = deferred();
  post = () => pendingPost.promise;
  let resolved = false;
  const sending = sendMessage(msg()).then(() => { resolved = true; });
  await tick();
  assert.equal(resolved, false, 'Sending… remains until the server acknowledges');
  assert.equal(posts.length, 0);
  writeGate.resolve();
  await sending;
  assert.equal(resolved, true);
  assert.deepEqual(reads, []);
  assert.deepEqual(writes, ['zenMessages/m1']);
  assert.equal(store['zenMessages/m1'].sentAt, 'server-time');
  pendingToken.resolve('token');
  await tick();
  assert.deepEqual(posts, [{ path: '/api/notify/route', body: { messageId: 'm1' }, auth: 'token' }]);
  pendingPost.resolve({});
});

test('notification and token failures do not fail a stored message', async () => {
  post = () => Promise.reject(error('host_unreachable'));
  await sendMessage(msg());
  token = () => { throw error('unauthenticated'); };
  await sendMessage(msg({ id: 'm2' }));
  await tick();
  assert.ok(store['zenMessages/m1']);
  assert.ok(store['zenMessages/m2']);
});

test('retries and restored drawings return the existing message without uploading or overwriting it', async () => {
  const sticker = 'zen-media:media/07/m1-s.png';
  const original = { from: '07', to: '42', body: 'edited', sticker, createdAt: 1000, routedAt: 2000 };
  store['zenMessages/m1'] = original;
  await sendMessage(msg({ attempts: 1, sticker: drawing }));
  await sendMessage(msg({ restored: true, sticker: drawing }));
  assert.deepEqual(reads, ['zenMessages/m1', 'zenMessages/m1']);
  assert.deepEqual(writes, []);
  assert.deepEqual(uploads, []);
  assert.equal(store['zenMessages/m1'], original);
  assert.deepEqual(drawings, [{ me: '07', ref: sticker }, { me: '07', ref: sticker }]);
});

test('a duplicate write is successful when the original is stored, preserving its drawing', async () => {
  const sticker = 'zen-media:media/07/m1-s.png';
  await sendMessage(msg({ sticker: drawing }));
  const original = store['zenMessages/m1'];
  reads = []; drawings = [];
  // The app may have closed before recording the attempt, so attempts can still be zero.
  await sendMessage(msg({ body: 'different', sticker: drawing }));
  assert.deepEqual(reads, ['zenMessages/m1']);
  assert.equal(store['zenMessages/m1'], original);
  assert.deepEqual(drawings, [{ me: '07', ref: sticker }]);
  await tick();
  assert.equal(posts.length, 1);
});

test('real write denials and other write errors still fail', async () => {
  writeError = error('permission-denied');
  await assert.rejects(sendMessage(msg()), (e) => e.code === 'permission-denied');
  assert.deepEqual(reads, ['zenMessages/m1']);
  reads = [];
  writeError = error('unavailable');
  await assert.rejects(sendMessage(msg()), (e) => e.code === 'unavailable');
  assert.deepEqual(reads, []);
  await tick();
  assert.equal(posts.length, 0);
  writeError = null;
  await sendMessage(msg({ attempts: 1 }));
  assert.deepEqual(reads, ['zenMessages/m1']);
  assert.ok(store['zenMessages/m1']);
});

test('a group send uses this account’s cached members and otherwise reads the group', async () => {
  clearGroups = rememberInboxGroups('07', { G1000: ['07', '42', '55'] });
  await sendMessage(msg({ contactId: 'G1000' }));
  assert.deepEqual(reads, []);
  assert.deepEqual(store['zenMessages/m1'].members, ['07', '42', '55']);

  clearGroups();
  await sendMessage(msg({ id: 'm2', contactId: 'G1000' }));
  rememberInboxGroups('42', { G1000: ['42', '55'] });
  await sendMessage(msg({ id: 'm3', contactId: 'G1000' }));
  assert.deepEqual(reads, ['zenGroups/G1000', 'zenGroups/G1000']);
  assert.deepEqual(store['zenMessages/m3'].members, ['07', '42', '55']);
});

test('a cached group roster with a departed member is refreshed once', async () => {
  rememberInboxGroups('07', { G1000: ['07', '42', '55'] });
  store['zenGroups/G1000'] = { members: ['07', '42'] };
  await sendMessage(msg({ contactId: 'G1000' }));
  assert.deepEqual(reads, ['zenMessages/m1', 'zenGroups/G1000']);
  assert.deepEqual(store['zenMessages/m1'].members, ['07', '42']);
});

test('outbox clears Sending… only after storage, and marks restored items as retries', async () => {
  const media = { put: async () => {}, get: async () => ({}), remove: async () => {} };
  writeGate = deferred();
  post = () => new Promise(() => {});
  const outbox = createOutbox({ load: async () => [], save: async () => {}, send: sendMessage, media, setTimer: () => null, clearTimer: () => {} });
  await outbox.enqueue(msg());
  await tick();
  assert.equal(outbox.snapshot()[0].status, 'sending');
  writeGate.resolve();
  for (let i = 0; i < 10; i++) await tick();
  assert.deepEqual(outbox.snapshot(), []);

  const seen = [];
  const restored = createOutbox({ load: async () => [msg({ status: 'sending' })], save: async () => {}, send: async (item) => { seen.push(item); await sendMessage(item); }, media, setTimer: () => null, clearTimer: () => {} });
  await restored.hydrate();
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(seen[0]?.restored, true);
  assert.deepEqual(restored.snapshot(), []);
});
