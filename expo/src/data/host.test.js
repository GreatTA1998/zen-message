import assert from 'node:assert/strict';
import test from 'node:test';
import { PROD_API_HOST, apiHost, hostPost } from './host.js';

test('apiHost prefers EXPO_PUBLIC_API_HOST, then https origin, else production', () => {
  assert.equal(apiHost({ EXPO_PUBLIC_API_HOST: 'https://preview.example/' }), 'https://preview.example');
  assert.equal(apiHost({}, 'https://zen-messenger.vercel.app/app'), 'https://zen-messenger.vercel.app');
  assert.equal(apiHost({}, 'http://localhost:8081/'), 'http://localhost:8081');
  assert.equal(apiHost({}, 'file:///tmp/x'), PROD_API_HOST);
});

test('R18: native/default apiHost is a resolvable Vercel host (not broken custom DNS)', () => {
  assert.equal(PROD_API_HOST, 'https://zen-messenger.vercel.app');
  assert.equal(apiHost({}, ''), PROD_API_HOST);
  assert.equal(apiHost({}, undefined), PROD_API_HOST);
  assert.doesNotMatch(PROD_API_HOST, /zen-message\.com/);
});

test('hostPost sends Bearer token and surfaces host error codes', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ customToken: 't' }) };
  };
  assert.deepEqual(await hostPost('/api/auth/token', { idToken: 'x' }, 'id', { fetchImpl, host: 'https://h' }), { customToken: 't' });
  assert.equal(calls[0].url, 'https://h/api/auth/token');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer id');
  const fail = async () => ({ ok: false, status: 503, json: async () => ({ code: 'code_exhausted' }) });
  await assert.rejects(hostPost('/api/x', {}, 't', { fetchImpl: fail, host: 'https://h' }), (e) => e.code === 'code_exhausted' && e.status === 503);
});

test('hostPost maps AbortError/network failure to string codes (not bare notice)', async () => {
  const abort = Object.assign(new Error('Aborted'), { name: 'AbortError' });
  await assert.rejects(hostPost('/api/x', {}, null, { fetchImpl: async () => { throw abort; }, host: 'https://h' }), (e) => e.code === 'host_timeout');
  await assert.rejects(
    hostPost('/api/x', {}, null, { fetchImpl: async () => { throw new TypeError('Network request failed'); }, host: 'https://h' }),
    (e) => e.code === 'host_unreachable',
  );
});

test('R18: production apiHost /api/auth/token is reachable for Apple+Google mint path', async () => {
  if (process.env.ZEN_SKIP_LIVE === '1') return;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8000);
  try {
    const res = await fetch(`${PROD_API_HOST}/api/auth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: 'not.a.jwt' }),
      signal: ac.signal,
    });
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.code, 'sign_in_unverified');
  } finally {
    clearTimeout(timer);
  }
});
