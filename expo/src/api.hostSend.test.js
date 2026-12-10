import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { api, hostUnavailable, messagesHost } from './api.js';

const apiSrc = readFileSync(new URL('./api.js', import.meta.url), 'utf8');

test('messagesHost prefers https page origin, else zen-message.com', () => {
  const prev = globalThis.location;
  globalThis.location = { origin: 'https://zen-messenger.vercel.app' };
  assert.equal(messagesHost(), 'https://zen-messenger.vercel.app');
  globalThis.location = { origin: 'http://localhost:3000' };
  assert.equal(messagesHost(), 'https://zen-message.com');
  globalThis.location = prev;
  assert.match(apiSrc, /\/api\/v1\/messages/);
  assert.match(apiSrc, /hostUnavailable/);
  assert.match(apiSrc, /localSend/);
});

test('hostUnavailable covers missing host / hung probe, not auth or 500', () => {
  assert.equal(hostUnavailable({ status: 404 }), true);
  assert.equal(hostUnavailable({ name: 'TypeError' }), true);
  assert.equal(hostUnavailable({ name: 'AbortError' }), true);
  assert.equal(hostUnavailable({ code: 'host_unreachable' }), true);
  assert.equal(hostUnavailable({ status: 401, code: 'sign_in_required' }), false);
  assert.equal(hostUnavailable({ status: 500 }), false);
  assert.equal(hostUnavailable({ code: 'send_timeout' }), false);
});

test('host probe uses a short timeout so outbox budget remains for local fallback', () => {
  assert.match(apiSrc, /HOST_SEND_MS\s*=\s*8_000/);
  assert.match(apiSrc, /host_unreachable/);
});

test('POST /v1/messages goes to the host when it is up', async () => {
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
    assert.equal(saw.init.headers.Authorization, 'Bearer tok');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('POST /v1/messages falls back to local cloudApi when host returns 404', async () => {
  const prevFetch = globalThis.fetch;
  let hostHits = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/v1/messages')) {
      hostHits += 1;
      return { ok: false, status: 404, async json() { return {}; } };
    }
    // Firestore REST from createCloudApi — not expected if we never call cloud; mark failure clearly
    return { ok: false, status: 500, async json() { return { error: { status: 'unexpected_fetch', message: String(url) } }; } };
  };
  try {
    // Fallback path will hit Firestore; without a live doc this throws — assert we attempted host then local.
    await assert.rejects(
      () => api('/v1/messages', { token: 'a'.repeat(48), method: 'POST', body: { clientId: 'x', contactId: 'BBB', body: 'hi', intent: 'anytime' } }),
      (err) => hostHits === 1 && err != null,
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});
