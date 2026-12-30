import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

// Fake Firestore: every read takes 'latency' ms; a batch shows locally at once, reaches the server after serverMs,
// and may be rejected there (which rolls the local copy back).
const latency = 40, tick = (ms) => new Promise((r) => setTimeout(r, ms));
let store, listeners, serverMs, rejectWrite, echoLocally;
const snap = (path) => ({ exists: () => path in store, data: () => store[path], id: path.split('/').pop() });
const notify = (path) => { for (const l of listeners) if (l.path === path) l.cb(snap(path)); };

test.before(async () => {
  const real = await import('firebase/firestore');
  const fsMocks = {
    ...real,
    doc: (_d, ...p) => ({ path: p.join('/') }),
    collection: (_d, ...p) => ({ path: p.join('/') }),
    getDoc: async (ref) => { await tick(latency); return snap(ref.path); },
    getDocs: async (ref) => { await tick(latency); const n = ref.path.split('/').length + 1; return { docs: Object.keys(store).filter((k) => k.startsWith(ref.path + '/') && k.split('/').length === n).map(snap) }; },
    onSnapshot: (ref, cb) => { const l = { path: ref.path, cb }; listeners.push(l); queueMicrotask(() => cb(snap(ref.path))); return () => { listeners = listeners.filter((x) => x !== l); }; },
    writeBatch: () => { const ops = []; return { set: (ref, data) => ops.push([ref.path, data]), commit: async () => {
      if (echoLocally) for (const [p, d] of ops) { store[p] = d; notify(p); }
      await tick(serverMs);
      if (rejectWrite) { if (echoLocally) for (const [p] of ops) { delete store[p]; notify(p); } throw Object.assign(new Error('denied'), { code: 'permission-denied' }); }
      if (!echoLocally) for (const [p, d] of ops) { store[p] = d; notify(p); }
    } }; },
  };
  await mock.module('firebase/firestore', { namedExports: fsMocks });
  await mock.module('./firebase.js', { namedExports: { ...fsMocks, firestoreDb: () => ({}), firebaseAuth: () => ({ currentUser: { uid: '07' } }), signInAnonymously: async () => ({}), waitForAuthReady: async () => {} } });
});

const reset = () => {
  store = { 'zenProfiles/07': { firstName: 'Ada' }, 'zenProfiles/42': { firstName: 'Gus' } };
  for (const id of ['10', '11', '12', '13', '14', '15']) { store['zenUsers/07/contacts/' + id] = { status: 'active' }; store['zenProfiles/' + id] = { firstName: 'P' + id }; }
  listeners = []; serverMs = 600; rejectWrite = false; echoLocally = true;
};

test('addContact returns once the request is on the device, not when the slow server answers', async () => {
  reset();
  const { addContact } = await import('./actions.js?t1');
  const t0 = Date.now();
  assert.equal(await addContact('42'), '42');
  const took = Date.now() - t0;
  assert.equal(store['zenUsers/07/contacts/42'].status, 'pending-out');
  assert.ok(took < serverMs, 'took ' + took + 'ms, server takes ' + serverMs + 'ms');
  // resolve + 3 parallel reads + 6 parallel name reads: well under 11 sequential round trips.
  assert.ok(took < latency * 6, 'reads were sequential: ' + took + 'ms');
  await tick(serverMs + 50);
});

test('a server rejection before the local edge shows is thrown to the add screen', async () => {
  reset(); rejectWrite = true; serverMs = 10; echoLocally = false;
  const { addContact } = await import('./actions.js?t2');
  await assert.rejects(addContact('42'), (e) => e.code === 'permission-denied');
});

test('a server rejection after the add screen moved on calls onLateFailure', async () => {
  reset(); rejectWrite = true;
  const { addContact } = await import('./actions.js?t3');
  let late = 0;
  await addContact('42', { onLateFailure: () => { late++; } });
  assert.equal(late, 0);
  await tick(serverMs + 50);
  assert.equal(late, 1);
  assert.equal(store['zenUsers/07/contacts/42'], undefined);
});

test('already connected or same-name duplicate returns the id without writing', async () => {
  reset(); store['zenUsers/07/contacts/42'] = { status: 'active' };
  const { addContact } = await import('./actions.js?t4');
  assert.equal(await addContact('42'), '42');
  reset(); store['zenProfiles/13'] = { firstName: 'Gus' };
  assert.equal(await addContact('42'), '42');
  assert.equal(store['zenUsers/07/contacts/42'], undefined);
});

test('lookup and add settle while inbox reads are in flight', async () => {
  reset();
  const { lookup, addContact } = await import('./actions.js?live');
  const { collection, getDocs } = await import('firebase/firestore');
  for (let i = 0; i < 3; i += 1) getDocs(collection({}, 'zenUsers', '07', 'contacts'));
  const t0 = Date.now();
  assert.deepEqual(await lookup('42'), { found: true, name: 'Gus' });
  assert.ok(Date.now() - t0 < latency * 3 + 80, 'lookup waited ' + (Date.now() - t0) + 'ms');
  for (let i = 0; i < 3; i += 1) getDocs(collection({}, 'zenUsers', '07', 'contacts'));
  const t1 = Date.now();
  assert.equal(await addContact('42'), '42');
  assert.ok(Date.now() - t1 < latency * 6 + 80, 'add waited ' + (Date.now() - t1) + 'ms');
});
