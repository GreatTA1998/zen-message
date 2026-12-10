import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { api, apiHost, setAuthSignOut } from './api.js';

const apiSrc = readFileSync(new URL('./api.js', import.meta.url), 'utf8');
async function withFetch(reply, work) {
  const prev = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return reply(String(url), init); };
  try { await work(calls); } finally { globalThis.fetch = prev; }
}
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

test('apiHost: https page origin on web, else production', () => {
  const prev = globalThis.location;
  globalThis.location = { origin: 'https://zen-messenger.vercel.app' };
  assert.equal(apiHost(), 'https://zen-messenger.vercel.app');
  globalThis.location = { origin: 'http://localhost:8081' };
  assert.equal(apiHost(), 'https://zen-message.com');
  globalThis.location = prev;
});

test('every call goes to the host with the session as a Bearer token; the app bundle has no Firestore path', async () => {
  await withFetch(() => ok({ ok: true }), async (calls) => {
    await api('/v1/inbox?offset=-480', { token: 'tok' });
    await api('/v1/contacts', { token: 'tok', method: 'POST', body: { code: '07' } });
    await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject: 'apple-x' } });
    assert.deepEqual(calls.map((c) => [c.init.method, c.url, c.init.headers.Authorization ?? null, c.init.body ?? null]), [
      ['GET', 'https://zen-message.com/api/v1/inbox?offset=-480', 'Bearer tok', null],
      ['POST', 'https://zen-message.com/api/v1/contacts', 'Bearer tok', '{"code":"07"}'],
      ['POST', 'https://zen-message.com/api/v1/session', null, '{"provider":"apple","subject":"apple-x"}'],
    ]);
  });
  assert.doesNotMatch(apiSrc, /from '\.\/(cloudApi|deviceApi)/);
});

test('host errors keep their code; only an auth failure signs the app out', async () => {
  const signOuts = [];
  setAuthSignOut(() => signOuts.push(1));
  try {
    await withFetch((url) => ({ ok: false, status: url.includes('person') ? 400 : 401, json: async () => ({ error: url.includes('person') ? 'person_not_found' : 'sign_in_required' }) }), async () => {
      await assert.rejects(api('/v1/person?code=99', { token: 'tok' }), { code: 'person_not_found', status: 400 });
      assert.equal(signOuts.length, 0);
      await assert.rejects(api('/v1/inbox', { token: 'tok' }), { code: 'sign_in_required', status: 401 });
      assert.equal(signOuts.length, 1);
    });
  } finally { setAuthSignOut(null); }
});

test('a poll never waits behind a slow write', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  await withFetch((url) => (url.endsWith('/contacts') ? slow.then(() => ok({ added: true })) : ok({ polled: true })), async (calls) => {
    const add = api('/v1/contacts', { token: 'tok', method: 'POST', body: { code: '07' } });
    const queued = new Promise((_, reject) => setTimeout(() => reject(new Error('poll queued behind the write')), 500));
    assert.deepEqual(await Promise.race([api('/v1/inbox?offset=0', { token: 'tok' }), queued]), { polled: true });
    assert.equal(calls.length, 2);
    release();
    assert.deepEqual(await add, { added: true });
  });
});
