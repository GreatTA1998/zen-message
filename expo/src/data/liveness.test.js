// Liveness on real lookup/add modules + fake slow Firestore.
// Inbox reads and user actions share the same client; a lookup or add must not wait on them.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const READ_MS = 80, SLACK_MS = 80, tick = (ms) => new Promise((r) => setTimeout(r, ms));
let store, listeners, inFlight = 0, maxInFlight = 0;
const snap = (path) => ({ exists: () => path in store, data: () => store[path], id: path.split('/').pop() });
const notify = (path) => { for (const l of listeners) if (l.path === path) l.cb(snap(path)); };
const delay = async () => {
  inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
  await tick(READ_MS);
  inFlight -= 1;
};

test.before(async () => {
  const real = await import('firebase/firestore');
  await mock.module('firebase/firestore', { namedExports: { ...real,
    doc: (_d, ...p) => ({ path: p.join('/') }),
    collection: (_d, ...p) => ({ path: p.join('/') }),
    getDoc: async (ref) => { await delay(); return snap(ref.path); },
    getDocs: async (ref) => { await delay(); const n = ref.path.split('/').length + 1; return { docs: Object.keys(store).filter((k) => k.startsWith(ref.path + '/') && k.split('/').length === n).map(snap) }; },
    onSnapshot: (ref, cb) => { const l = { path: ref.path, cb }; listeners.push(l); queueMicrotask(() => cb(snap(ref.path))); return () => { listeners = listeners.filter((x) => x !== l); }; },
    writeBatch: () => { const ops = []; return { set: (ref, data) => ops.push([ref.path, data]), commit: async () => { for (const [p, d] of ops) { store[p] = d; notify(p); } } }; },
  } });
  await mock.module('./firebase.js', { namedExports: { firestoreDb: () => ({}), firebaseAuth: () => ({ currentUser: { uid: '07' } }) } });
});

const reset = () => {
  store = { 'zenProfiles/07': { firstName: 'Ada' }, 'zenProfiles/42': { firstName: 'Gus' } };
  listeners = []; inFlight = 0; maxInFlight = 0;
};

test('lookup and add settle while inbox reads are in flight', async () => {
  reset();
  const { lookup, addContact } = await import('./actions.js?liveness');
  const { collection, getDocs } = await import('firebase/firestore');
  const inbox = () => getDocs(collection({}, 'zenUsers', '07', 'contacts'));
  for (let i = 0; i < 3; i += 1) inbox();

  const t0 = Date.now();
  assert.deepEqual(await lookup('42'), { found: true, name: 'Gus' });
  assert.ok(Date.now() - t0 < 3 * READ_MS + SLACK_MS, `lookup waited ${Date.now() - t0} ms`);

  for (let i = 0; i < 3; i += 1) inbox();
  const t1 = Date.now();
  assert.equal(await addContact('42'), '42');
  assert.ok(Date.now() - t1 < 6 * READ_MS + SLACK_MS, `add waited ${Date.now() - t1} ms`);
  assert.ok(maxInFlight > 1, 'Firestore reads were serialized');
});
