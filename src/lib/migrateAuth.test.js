import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMigrate } from './migrateAuth.js';

const req = (body) => new Request('https://zen-messenger.vercel.app/api/auth/migrate', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

test('migrate verifies idToken with checkRevoked=true and returns customToken + uid', async () => {
  const calls = [];
  const auth = {
    verifyIdToken: async (tok, checkRevoked) => { calls.push(['verify', tok, checkRevoked]); return { uid: '42' }; },
    createCustomToken: async (uid) => { calls.push(['mint', uid]); return 'custom-42'; },
  };
  const res = await handleMigrate(req({ idToken: 'id-tok-123' }), { auth });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { customToken: 'custom-42', uid: '42' });
  assert.deepEqual(calls, [['verify', 'id-tok-123', true], ['mint', '42']]);
});

test('migrate accepts legacy letter Zen IDs and rejects non-Zen UIDs', async () => {
  const okAuth = {
    verifyIdToken: async () => ({ uid: 'A2B' }),
    createCustomToken: async (uid) => `custom-${uid}`,
  };
  const okRes = await handleMigrate(req({ idToken: 'tok' }), { auth: okAuth });
  assert.equal(okRes.status, 200);
  assert.deepEqual(await okRes.json(), { customToken: 'custom-A2B', uid: 'A2B' });

  const badAuth = {
    verifyIdToken: async () => ({ uid: 'google-oauth-uid-123456' }),
    createCustomToken: async () => { throw new Error('must not mint'); },
  };
  const badRes = await handleMigrate(req({ idToken: 'tok' }), { auth: badAuth });
  assert.equal(badRes.status, 403);
  assert.deepEqual(await badRes.json(), { code: 'sign_in_unverified' });
});

test('migrate returns 400 on malformed JSON or missing idToken', async () => {
  const auth = { verifyIdToken: async () => { throw new Error('should not call'); } };
  assert.equal((await handleMigrate(req('{not json'), { auth })).status, 400);
  assert.equal((await handleMigrate(req({}), { auth })).status, 400);
  assert.equal((await handleMigrate(req({ idToken: '   ' }), { auth })).status, 400);
});

test('migrate maps revoked/expired/invalid tokens to 401 and disabled users to 403', async () => {
  for (const code of ['auth/id-token-revoked', 'auth/id-token-expired', 'auth/invalid-id-token', 'auth/user-not-found']) {
    const auth = {
      verifyIdToken: async () => { throw Object.assign(new Error(code), { code }); },
      createCustomToken: async () => 'x',
    };
    const res = await handleMigrate(req({ idToken: 'tok' }), { auth });
    assert.equal(res.status, 401, code);
    assert.deepEqual(await res.json(), { code: 'sign_in_unverified' });
  }
  const disabledAuth = {
    verifyIdToken: async () => { throw Object.assign(new Error('disabled'), { code: 'auth/user-disabled' }); },
    createCustomToken: async () => 'x',
  };
  const dRes = await handleMigrate(req({ idToken: 'tok' }), { auth: disabledAuth });
  assert.equal(dRes.status, 403);
  assert.deepEqual(await dRes.json(), { code: 'user_disabled' });
});

test('migrate returns 500 on transient/unexpected errors', async () => {
  const auth = {
    verifyIdToken: async () => { throw Object.assign(new Error('network'), { code: 'auth/internal-error' }); },
    createCustomToken: async () => 'x',
  };
  const res = await handleMigrate(req({ idToken: 'tok' }), { auth });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { code: 'migrate_failed' });
});
