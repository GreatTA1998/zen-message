// Firestore emulator only (run like firestoreRules.emulator.test.js). `Bearer owner` stands in for the host's service
// account. `installedApp` commits the way every installed app does (full replace, no `writer` stamp); the rules side of
// that write is covered in firestoreRules.emulator.test.js.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, project = process.env.ZEN_EMULATOR_PROJECT || 'demo-zen';
const skip = !FS && 'Firestore emulator not set';
const installedApp = { host: `http://${FS}`, project, authorization: 'Bearer owner' };
const host = { ...installedApp, zenUsers: { hashToken: (t) => createHash('sha256').update(t).digest('hex') } };
const KEY = 'zen-message.device';
const read = (path) => fetch(`http://${FS}/v1/projects/${project}/databases/(default)/documents/${path}`, { headers: { Authorization: 'Bearer owner' } }).then((r) => (r.ok ? r.json() : null));
const nameIn = async (id) => { const doc = await read(`zenUsers/${id}`); return doc && JSON.parse(doc.fields.json.stringValue).firstName; };
const user = (id, firstName, contacts = []) => ({ id, provider: 'apple', subject: `s-${id}`, firstName, onboarded: true, contacts, messages: [], pendingEffects: [] });
const write = (options, docId, mutate) => createFirestoreStorage(docId, options).transact(async (store) => {
  const state = JSON.parse(await store.getItem(KEY)); mutate(state); await store.setItem(KEY, JSON.stringify(state), state);
});

test('host commits keep zenUsers in step, lookup hits read only zenUsers, and installed-app writes are healed by the next host transaction', { skip }, async () => {
  const docId = `lookup-${Date.now()}`;
  const seed = { users: { QXA: user('QXA', 'Ada', [{ id: 'QXB', status: 'active' }]), QXB: user('QXB', 'Gus', [{ id: 'QXA', status: 'active' }]) }, sessions: { tokA: 'QXA' } };
  await createFirestoreStorage(docId, host).transact((store) => store.setItem(KEY, JSON.stringify(seed), seed));
  assert.equal((await read(`zenExpoState/${docId}`)).fields.writer.stringValue, 'host');
  assert.deepEqual([await nameIn('QXA'), await nameIn('QXB')], ['Ada', 'Gus']);
  assert.deepEqual((await read('zenUsers/QXA')).fields.cards.mapValue.fields.QXB.mapValue.fields.firstName, { stringValue: 'Gus' });

  const api = createCloudApi(docId, host);
  assert.deepEqual(await api.person('tokA', 'qxb'), { found: true, name: 'Gus' });
  assert.deepEqual(await api.person('tokA', 'QXA'), { found: false });
  assert.equal(await api.person('tokA', 'QXZ'), null);
  assert.equal(await api.person('nope', 'QXB'), null);

  await write(installedApp, docId, (s) => { s.users.QXC = user('QXC', 'Cy'); s.users.QXB.firstName = 'Gustav'; s.sessions.tokC = 'QXC'; });
  assert.equal((await read(`zenExpoState/${docId}`)).fields.writer, undefined);
  assert.equal(await api.person('tokA', 'QXC'), null);
  assert.deepEqual(await api.person('tokA', 'QXB'), { found: true, name: 'Gus' });
  assert.equal(await api.person('tokC', 'QXA'), null);

  assert.equal((await api.gatedTick(Date.now())).reason, 'heal');
  assert.equal((await read(`zenExpoState/${docId}`)).fields.writer.stringValue, 'host');
  assert.deepEqual(await api.person('tokA', 'QXC'), { found: true, name: 'Cy' });
  assert.deepEqual(await api.person('tokC', 'QXB'), { found: true, name: 'Gustav' });
  assert.equal((await api.gatedTick(Date.now())).skipped, true);

  await write(installedApp, docId, (s) => { delete s.users.QXC; delete s.sessions.tokC; });
  assert.deepEqual(await api.person('tokA', 'QXC'), { found: true, name: 'Cy' });
  assert.deepEqual(await api('/v1/person?code=QXC', { token: 'tokA' }), { found: false });
  assert.equal(await read('zenUsers/QXC'), null);
  assert.equal(await api.person('tokA', 'QXC'), null);
  assert.equal(await api.person('tokC', 'QXA'), null);
});
