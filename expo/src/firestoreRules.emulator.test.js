// Runs only against the Firestore emulator, which enforces the repo's firestore.rules (never production):
//   firebase emulators:exec --only auth,firestore,storage --project demo-zen 'cd expo && npm run test:emulator'
// Requests without `Authorization: Bearer owner` are judged like an installed app using the public API key;
// `Bearer owner` stands in for the host's service account, which bypasses rules.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST, project = process.env.ZEN_EMULATOR_PROJECT || 'demo-zen';
const skip = !FS && 'Firestore emulator not set';
const app = { host: `http://${FS}`, project };
const docs = `http://${FS}/v1/projects/${project}/databases/(default)/documents`;
const name = (path) => `projects/${project}/databases/(default)/documents/${path}`;
const status = (path, { method = 'GET', body, auth } = {}) => fetch(`${docs}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: body && JSON.stringify(body) }).then((r) => r.status);
const commit = (path, fields) => status(':commit', { method: 'POST', body: { writes: [{ update: { name: name(path), fields } }] } });
const user = (id, contacts) => ({ id, provider: 'apple', subject: `s-${id}`, identities: [{ provider: 'apple', subject: `s-${id}` }], firstName: id, onboarded: true, mode: 'batched', dayHour: 19, dayMinute: 0, offsetMinutes: 0, contacts, messages: [], digest: null, pendingEffects: [] });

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

test('everything else is closed to the public key', { skip }, async () => {
  const denied = {
    legacyUsers: await status('/users/legacy'),
    legacyChats: await status('/chats/legacy'),
    newCollection: await status('/zenUsers/AAA', { method: 'PATCH', body: { fields: { json: { stringValue: '{}' } } } }),
    list: await status('/zenExpoState'),
    otherDoc: await status('/zenExpoState/other'),
    deleteLive: await status('/zenExpoState/live', { method: 'DELETE' }),
    extraLiveField: await commit('zenExpoState/live', { json: { stringValue: '{}' }, rev: { stringValue: 'r' }, admin: { booleanValue: true } }),
    nonStringJson: await commit('zenExpoState/live', { json: { integerValue: '1' } }),
    extraGateField: await commit('zenExpoState/live-schedule', { nextDueAt: { nullValue: null }, rev: { stringValue: 'r' }, doc: { stringValue: 'live' }, x: { stringValue: '' } }),
  };
  assert.deepEqual(denied, Object.fromEntries(Object.keys(denied).map((k) => [k, 403])));
  assert.equal(await status('/zenUsers/AAA', { method: 'PATCH', body: { fields: { json: { stringValue: '{}' } } }, auth: 'Bearer owner' }), 200);
});
