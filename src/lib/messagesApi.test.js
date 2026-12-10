import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMessagesPost } from './messagesApi.js';

const req = (body, auth) => new Request('https://zen-message.com/api/v1/messages', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
  body: JSON.stringify(body),
});

test('messages host requires a session token', async () => {
  const res = await handleMessagesPost(req({ contactId: 'AAA', body: 'hi' }), { run: async () => assert.fail('no run') });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'sign_in_required' });
});

test('messages host forwards Bearer token + clientId alias and returns inbox', async () => {
  let saw = null;
  const inbox = { user: { id: 'AAA' }, state: { messages: [{ id: 'local-1' }] } };
  const res = await handleMessagesPost(req({ clientMessageId: 'local-1', contactId: 'BBB', body: 'hi', intent: 'anytime' }, 'Bearer tok'), {
    run: async (token, body) => { saw = { token, body }; return inbox; },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), inbox);
  assert.equal(saw.token, 'tok');
  assert.equal(saw.body.clientId, 'local-1');
  assert.equal(saw.body.contactId, 'BBB');
});

test('messages host maps sign_in_required to 401', async () => {
  const res = await handleMessagesPost(req({ contactId: 'AAA', body: 'x' }, 'Bearer dead'), {
    run: async () => { throw Object.assign(new Error('sign_in_required'), { code: 'sign_in_required' }); },
  });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'sign_in_required' });
});

test('messages host serializes overlapping sends', async () => {
  const order = [];
  let gate;
  const hold = new Promise((resolve) => { gate = resolve; });
  const first = handleMessagesPost(req({ clientId: 'a', contactId: 'B', body: '1' }, 'Bearer t'), {
    run: async () => { order.push('start-a'); await hold; order.push('end-a'); return { ok: 'a' }; },
  });
  await Promise.resolve();
  const second = handleMessagesPost(req({ clientId: 'b', contactId: 'B', body: '2' }, 'Bearer t'), {
    run: async () => { order.push('start-b'); order.push('end-b'); return { ok: 'b' }; },
  });
  gate();
  assert.deepEqual(await (await first).json(), { ok: 'a' });
  assert.deepEqual(await (await second).json(), { ok: 'b' });
  assert.deepEqual(order, ['start-a', 'end-a', 'start-b', 'end-b']);
});
