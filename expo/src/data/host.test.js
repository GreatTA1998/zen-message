import assert from 'node:assert/strict';
import test from 'node:test';
import { apiHost, hostPost } from './host.js';

test('apiHost prefers EXPO_PUBLIC_API_HOST, then https origin, else production', () => {
  assert.equal(apiHost({ EXPO_PUBLIC_API_HOST: 'https://preview.example/' }), 'https://preview.example');
  assert.equal(apiHost({}, 'https://zen-messenger.vercel.app/app'), 'https://zen-messenger.vercel.app');
  assert.equal(apiHost({}, 'http://localhost:8081/'), 'http://localhost:8081');
  assert.equal(apiHost({}, 'file:///tmp/x'), 'https://zen-message.com');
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
  const fail = async () => ({ ok: false, status: 503, json: async () => ({ code: 'not_migrated' }) });
  await assert.rejects(hostPost('/api/x', {}, 't', { fetchImpl: fail, host: 'https://h' }), (e) => e.code === 'not_migrated' && e.status === 503);
});
