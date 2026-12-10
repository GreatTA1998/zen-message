import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMessagesPost, isSessionToken } from './messagesApi.js';

const tok = 'a'.repeat(48);
const req = (body, auth) => new Request('https://zen-message.com/api/v1/messages', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
  body: JSON.stringify(body),
});

test('session tokens are hex(24) only', () => {
  assert.equal(isSessionToken(tok), true);
  assert.equal(isSessionToken('short'), false);
  assert.equal(isSessionToken('x'.repeat(48)), false);
  assert.equal(isSessionToken(''), false);
});

test('messages host rejects missing or malformed tokens before run()', async () => {
  const res = await handleMessagesPost(req({ contactId: 'AAA', body: 'hi' }), { run: async () => assert.fail('no run') });
  assert.equal(res.status, 401);
  const garbage = await handleMessagesPost(req({ contactId: 'AAA', body: 'hi', token: 'not-a-session' }, 'Bearer nope'), {
    run: async () => assert.fail('garbage must not hit Firestore'),
  });
  assert.equal(garbage.status, 401);
});

test('messages host forwards Bearer token + clientId alias and returns inbox', async () => {
  let saw = null;
  const inbox = { user: { id: 'AAA' }, state: { messages: [{ id: 'local-1' }] } };
  const res = await handleMessagesPost(req({ clientMessageId: 'local-1', contactId: 'BBB', body: 'hi', intent: 'anytime' }, `Bearer ${tok}`), {
    run: async (token, body) => { saw = { token, body }; return inbox; },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), inbox);
  assert.equal(saw.token, tok);
  assert.equal(saw.body.clientId, 'local-1');
  assert.equal(saw.body.contactId, 'BBB');
});

test('messages host maps sign_in_required to 401', async () => {
  const res = await handleMessagesPost(req({ contactId: 'AAA', body: 'x' }, `Bearer ${tok}`), {
    run: async () => { throw Object.assign(new Error('sign_in_required'), { code: 'sign_in_required' }); },
  });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'sign_in_required' });
});

test('messages host has no isolate-wide send mutex (source)', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('./messagesApi.js', import.meta.url), 'utf8'));
  assert.doesNotMatch(src, /chain\.then/);
  assert.match(src, /isSessionToken/);
});
