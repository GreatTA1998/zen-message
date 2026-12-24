import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccounts } from './accounts.js';

/** In-memory Firestore covering what deleteAccount touches. */
function fakeDb(seed) {
  const store = new Map(Object.entries(seed));
  const snap = (path) => ({ exists: store.has(path), data: () => store.get(path), ref: docRef(path), id: path.split('/').pop() });
  function docRef(path) {
    return { path, id: path.split('/').pop(), get: async () => snap(path), collection: (name) => collRef(path + '/' + name) };
  }
  function collRef(path) {
    const under = (p) => p.startsWith(path + '/') && !p.slice(path.length + 1).includes('/');
    return {
      doc: (id) => docRef(path + '/' + id),
      listDocuments: async () => [...store.keys()].filter(under).map(docRef),
      where: () => ({ get: async () => ({ docs: [], empty: true, size: 0 }), limit: () => ({ get: async () => ({ docs: [], empty: true, size: 0 }) }) }),
    };
  }
  return {
    store,
    doc: docRef,
    collection: collRef,
    batch: () => {
      const ops = [];
      const b = {
        delete(ref) { ops.push(['delete', ref.path]); return b; },
        set(ref, data) { ops.push(['set', ref.path, data]); return b; },
        async commit() {
          for (const [op, path, data] of ops) { if (op === 'delete') store.delete(path); else store.set(path, data); }
        },
      };
      return b;
    },
  };
}
const auth = { deleteUser: async () => {} };

test('deleteAccount marks each remaining contact edge deleted and keeps the name; blocked and group edges are left alone', async () => {
  const db = fakeDb({
    'zenProfiles/14': { firstName: 'Kai' },
    'zenUsers/14/contacts/21': { status: 'active' },
    'zenUsers/14/contacts/22': { status: 'active' },
    'zenUsers/14/contacts/23': { status: 'pending-out' },
    'zenUsers/14/contacts/G1000': { status: 'active' },
    'zenUsers/21/contacts/14': { status: 'active', notifyAll: true },
    'zenUsers/22/contacts/14': { status: 'blocked' },
    'zenUsers/23/contacts/14': { status: 'pending-in' },
  });
  await createAccounts({ db, auth, verify: async () => ({}) }).deleteAccount('14');
  assert.deepEqual(db.store.get('zenUsers/21/contacts/14'), { status: 'deleted', firstName: 'Kai' });
  assert.deepEqual(db.store.get('zenUsers/23/contacts/14'), { status: 'deleted', firstName: 'Kai' });
  assert.deepEqual(db.store.get('zenUsers/22/contacts/14'), { status: 'blocked' });
  assert.equal(db.store.has('zenUsers/G1000/contacts/14'), false);
  for (const p of ['21', '22', '23', 'G1000']) assert.equal(db.store.has('zenUsers/14/contacts/' + p), false);
  assert.equal(db.store.has('zenProfiles/14'), false);
});

test('deleteAccount omits firstName when the deleted account had none', async () => {
  const db = fakeDb({ 'zenProfiles/14': { firstName: '' }, 'zenUsers/14/contacts/21': { status: 'active' }, 'zenUsers/21/contacts/14': { status: 'active' } });
  await createAccounts({ db, auth, verify: async () => ({}) }).deleteAccount('14');
  assert.deepEqual(db.store.get('zenUsers/21/contacts/14'), { status: 'deleted' });
});

test('deleteAccount marks peers deleted before removing the profile, and a failure while marking leaves the account intact', async () => {
  const seed = {
    'zenProfiles/14': { firstName: 'Kai' },
    'zenUsers/14/contacts/21': { status: 'active' },
    'zenUsers/21/contacts/14': { status: 'active' },
  };
  const db = fakeDb(seed);
  const order = [];
  const origBatch = db.batch;
  db.batch = () => {
    const b = origBatch();
    const commit = b.commit.bind(b);
    b.commit = async () => { await commit(); order.push([...db.store.keys()].filter((k) => k === 'zenProfiles/14' || k === 'zenUsers/21/contacts/14').map((k) => k + ':' + (db.store.get(k)?.status || 'exists')).join(',')); };
    return b;
  };
  await createAccounts({ db, auth, verify: async () => ({}) }).deleteAccount('14');
  const marked = order.findIndex((o) => o.includes('zenUsers/21/contacts/14:deleted'));
  const gone = order.findIndex((o) => !o.includes('zenProfiles/14'));
  assert.ok(marked >= 0 && gone > marked, 'peers are marked deleted before the profile goes: ' + JSON.stringify(order));

  const failing = fakeDb(seed);
  const ob = failing.batch;
  failing.batch = () => { const b = ob(); b.set = () => { throw new Error('write failed'); }; return b; };
  await assert.rejects(createAccounts({ db: failing, auth, verify: async () => ({}) }).deleteAccount('14'));
  assert.equal(failing.store.has('zenProfiles/14'), true, 'profile kept so a retry can still mark peers');
  assert.equal(failing.store.has('zenUsers/14/contacts/21'), true, 'own edges kept so a retry still knows the peers');
});
