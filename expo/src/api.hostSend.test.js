import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { api, messagesHost } from './api.js';

const apiSrc = readFileSync(new URL('./api.js', import.meta.url), 'utf8');

test('messagesHost prefers https page origin, else zen-message.com', () => {
  const prev = globalThis.location;
  globalThis.location = { origin: 'https://zen-messenger.vercel.app' };
  assert.equal(messagesHost(), 'https://zen-messenger.vercel.app');
  globalThis.location = { origin: 'http://localhost:3000' };
  assert.equal(messagesHost(), 'https://zen-message.com');
  globalThis.location = prev;
  assert.match(apiSrc, /\/api\/v1\/messages/);
  assert.match(apiSrc, /isMessagesPost/);
  assert.match(apiSrc, /hostSend/);
  assert.doesNotMatch(apiSrc, /cloud\(path, options\).*\/v1\/messages/);
});

test('POST /v1/messages goes to the host (no local cloud write on send)', async () => {
  const prevFetch = globalThis.fetch;
  let saw = null;
  globalThis.fetch = async (url, init) => {
    saw = { url: String(url), init };
    return {
      ok: true,
      status: 200,
      async json() { return { user: { id: 'AAA' }, state: { messages: [{ id: 'local-1', body: 'hi' }] } }; },
    };
  };
  try {
    const inbox = await api('/v1/messages', {
      token: 'tok',
      method: 'POST',
      body: { clientId: 'local-1', contactId: 'BBB', body: 'hi', intent: 'anytime' },
    });
    assert.equal(inbox.state.messages[0].body, 'hi');
    assert.match(saw.url, /\/api\/v1\/messages$/);
    assert.equal(saw.init.method, 'POST');
    assert.equal(saw.init.headers.Authorization, 'Bearer tok');
    const sent = JSON.parse(saw.init.body);
    assert.equal(sent.clientId, 'local-1');
  } finally {
    globalThis.fetch = prevFetch;
  }
});
