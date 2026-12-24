import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { connectFounder } from './feedbackConnect.js';

function fakeDb(initial) {
  const store = { 'zenCodes/55': { uid: 'PPX' }, 'zenProfiles/PPX': { firstName: 'Elton' }, ...initial };
  const writes = [];
  const ref = (path) => ({ path, get: async () => ({ exists: store[path] != null, data: () => store[path] }) });
  return { store, writes, doc: ref, batch: () => { const ops = []; return { set: (r, data, opts) => ops.push([r.path, data, opts]), commit: async () => ops.forEach(([p, data, opts]) => { assert.deepEqual(opts, { merge: true }); store[p] = { ...store[p], ...data }; writes.push(p); }) }; } };
}

test('unconnected tester: both edges become active (Elton resolved through the zenCodes alias)', async () => {
  const db = fakeDb({});
  assert.equal(await connectFounder('922255', db), 'PPX');
  assert.deepEqual(db.store['zenUsers/922255/contacts/PPX'], { status: 'active' });
  assert.deepEqual(db.store['zenUsers/PPX/contacts/922255'], { status: 'active' });
});

test('idempotent: active edges are untouched; pending edges keep notifyAll / readAt', async () => {
  const db = fakeDb({ 'zenUsers/922255/contacts/PPX': { status: 'active', notifyAll: true }, 'zenUsers/PPX/contacts/922255': { status: 'pending-in', notifyAll: true, readAt: 5 } });
  await connectFounder('922255', db);
  assert.deepEqual(db.writes, ['zenUsers/PPX/contacts/922255']);
  assert.deepEqual(db.store['zenUsers/PPX/contacts/922255'], { status: 'active', notifyAll: true, readAt: 5 });
  db.writes.length = 0;
  await connectFounder('922255', db);
  assert.deepEqual(db.writes, []);
});

test('Elton himself, a block, a missing Elton and a bad uid write nothing', async () => {
  const db = fakeDb({ 'zenUsers/922255/contacts/PPX': { status: 'blocked' } });
  assert.equal(await connectFounder('PPX', db), 'PPX');
  await assert.rejects(connectFounder('922255', db), { code: 'blocked', status: 403 });
  await assert.rejects(connectFounder('922255', fakeDb({ 'zenCodes/55': null })), { code: 'feedback_unresolved', status: 404 });
  await assert.rejects(connectFounder('', db), { code: 'sign_in_required', status: 401 });
  assert.deepEqual(db.writes, []);
});

test('route verifies the Firebase ID token like account/delete and Firestore rules stay untouched', () => {
  const route = readFileSync(new URL('../routes/api/feedback/connect/+server.js', import.meta.url), 'utf8');
  assert.match(route, /startsWith\('Bearer '\)/);
  assert.match(route, /adminAuth\(\)\.verifyIdToken\(idToken\)/);
  assert.match(route, /sign_in_required'\s*\}, 401/);
});
