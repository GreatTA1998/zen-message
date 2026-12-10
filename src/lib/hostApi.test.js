import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeviceApi } from '../../expo/src/deviceApi.js';
import { memoryStorage } from '../../expo/src/testing/memoryStorage.js';
import { handleApi } from './hostApi.js';

const request = (path, { method = 'GET', token, body } = {}) => new Request(`https://zen-message.com/api${path}`, {
  method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body),
});
const verify = async (idToken) => { const [provider, subject] = String(idToken).split(':'); return { provider, subject, email: '' }; };
const call = (handler) => async (path, options) => (await handleApi(request(path, options), path, { call: handler, verify })).json();

test('the whole deviceApi works through the host: sign in, add, accept, send, inbox, lookup', async () => {
  const device = createDeviceApi(memoryStorage()), host = call(device);
  const ada = await host('/v1/session', { method: 'POST', body: { provider: 'apple', idToken: 'apple:apple-ada' } });
  const gus = await host('/v1/session', { method: 'POST', body: { provider: 'google', idToken: 'google:google-gus' } });
  await host('/v1/profile', { method: 'POST', token: ada.token, body: { nickname: 'Ada' } });
  await host('/v1/profile', { method: 'POST', token: gus.token, body: { nickname: 'Gus' } });
  assert.deepEqual(await host(`/v1/person?code=${gus.user.id}`, { token: ada.token }), { found: true, name: 'Gus' });
  await host('/v1/contacts', { method: 'POST', token: ada.token, body: { code: gus.user.id } });
  await host('/v1/friend-request/accept', { method: 'POST', token: gus.token, body: { contactId: ada.user.id } });
  await host('/v1/messages', { method: 'POST', token: ada.token, body: { clientId: 'c1', contactId: gus.user.id, body: 'hi', intent: 'realtime' } });
  const inbox = await host('/v1/inbox?offset=-480', { token: gus.token });
  assert.ok(inbox.state.messages.some((m) => m.id === 'c1' && m.body === 'hi'));
});

test('requests without a session token never reach Firestore, except sign-in', async () => {
  const never = async () => assert.fail('must not run');
  for (const token of [undefined, 'short', 'x'.repeat(48)]) {
    const res = await handleApi(request('/v1/inbox', { token }), '/v1/inbox', { call: never });
    assert.equal(res.status, 401);
  }
  const res = await handleApi(request('/v1/session', { method: 'POST', body: { idToken: 'apple:apple-new' } }), '/v1/session', { call: async (path, o) => ({ path, method: o.method, token: o.token ?? null }), verify });
  assert.deepEqual(await res.json(), { path: '/v1/session', method: 'POST', token: null });
});

test('sign-in identity comes only from the verified token; an unverified one never reaches Firestore', async () => {
  const forged = { provider: 'google', subject: 'victim', email: 'victim@example.com', firstName: 'Ada', idToken: 'apple:apple-ada' };
  const res = await handleApi(request('/v1/session', { method: 'POST', body: forged }), '/v1/session', { call: async (_p, o) => o.body, verify });
  assert.deepEqual(await res.json(), { ...forged, provider: 'apple', subject: 'apple-ada', email: '' });
  const reject = async () => { throw Object.assign(new Error('sign_in_unverified'), { code: 'sign_in_unverified', expected: true }); };
  const denied = await handleApi(request('/v1/session', { method: 'POST', body: forged }), '/v1/session', { call: async () => assert.fail('must not run'), verify: reject });
  assert.deepEqual([denied.status, await denied.json()], [400, { error: 'sign_in_unverified' }]);
});

test('only sign_in_required is a 401 (the app signs out on 401/403); expected errors are 400, faults 500', async () => {
  const tok = 'a'.repeat(48), fail = (error) => async () => { throw error; };
  const status = async (error) => (await handleApi(request('/v1/inbox', { token: tok }), '/v1/inbox', { call: fail(error) })).status;
  assert.equal(await status(Object.assign(new Error('x'), { code: 'sign_in_required', expected: true })), 401);
  assert.equal(await status(Object.assign(new Error('x'), { code: 'person_not_found', expected: true })), 400);
  const consoleError = console.error; console.error = () => {};
  try { assert.equal(await status(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED', status: 403 })), 500); }
  finally { console.error = consoleError; }
});

test('person lookups answer from zenUsers when they can; a null or failing fast path falls back to the blob', async () => {
  const tok = 'a'.repeat(48), lookup = (person, call) => handleApi(request('/v1/person?code=07', { token: tok }), '/v1/person?code=07', { person, call }).then((r) => r.json());
  assert.deepEqual(await lookup(async (t, code) => ({ found: true, name: `${t === tok}:${code}` }), async () => assert.fail('blob read')), { found: true, name: 'true:07' });
  const blob = async (path) => ({ blob: path });
  assert.deepEqual(await lookup(async () => null, blob), { blob: '/v1/person?code=07' });
  const warn = console.warn; console.warn = () => {};
  try { assert.deepEqual(await lookup(async () => { throw Object.assign(new Error('x'), { code: 'FAILED_PRECONDITION' }); }, blob), { blob: '/v1/person?code=07' }); }
  finally { console.warn = warn; }
});
