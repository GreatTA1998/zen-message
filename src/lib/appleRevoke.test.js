import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import test from 'node:test';
import { createAppleRevoker, APPLE_CLIENT_IOS } from './appleRevoke.js';
import { createAccounts } from './accounts.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const env = { APPLE_SIWA_PRIVATE_KEY: pem, APPLE_SIWA_KEY_ID: 'KEYID12345', APPLE_TEAM_ID: 'TEAM123456' };
const idToken = (sub) => ['x', Buffer.from(JSON.stringify({ sub })).toString('base64url'), 'y'].join('.');
const reply = (payload, ok = true) => ({ ok, status: ok ? 200 : 400, text: async () => JSON.stringify(payload) });

function recorder(handlers) {
  const calls = [];
  const fetch = async (url, init) => {
    const fields = Object.fromEntries(new URLSearchParams(init.body));
    calls.push({ url, fields });
    return handlers[new URL(url).pathname](fields);
  };
  return { calls, fetch };
}

test('client secret is an ES256 JWT for the team, key and client id that verifies with the public key', () => {
  const apple = createAppleRevoker({ env, now: () => 1_700_000_000_000 });
  const [head, body, sig] = apple.clientSecret(APPLE_CLIENT_IOS).split('.');
  assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url')), { alg: 'ES256', kid: 'KEYID12345', typ: 'JWT' });
  assert.deepEqual(JSON.parse(Buffer.from(body, 'base64url')), { iss: 'TEAM123456', iat: 1_700_000_000, exp: 1_700_000_300, aud: 'https://appleid.apple.com', sub: 'com.greatta1998.zenmessage' });
  assert.ok(verify('SHA256', Buffer.from(head + '.' + body), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('exchange posts the code to /auth/token and revoke posts the refresh token to /auth/revoke', async () => {
  const { calls, fetch } = recorder({ '/auth/token': () => reply({ refresh_token: 'rt-1', id_token: idToken('001.apple') }), '/auth/revoke': () => reply({}) });
  const apple = createAppleRevoker({ env: { ...env, APPLE_SIWA_PRIVATE_KEY: pem.replace(/\n/g, '\\n') }, fetch });
  assert.equal(apple.configured, true);
  const { subject, refreshToken } = await apple.exchange('code-1');
  assert.deepEqual([subject, refreshToken], ['001.apple', 'rt-1']);
  await apple.revoke(refreshToken);
  assert.deepEqual(calls.map((c) => new URL(c.url).pathname), ['/auth/token', '/auth/revoke']);
  assert.deepEqual([calls[0].fields.grant_type, calls[0].fields.code, calls[0].fields.client_id], ['authorization_code', 'code-1', APPLE_CLIENT_IOS]);
  assert.deepEqual([calls[1].fields.token, calls[1].fields.token_type_hint, calls[1].fields.client_id], ['rt-1', 'refresh_token', APPLE_CLIENT_IOS]);
  assert.match(calls[1].fields.client_secret, /^[\w-]+\.[\w-]+\.[\w-]+$/);
});

test('Apple errors become codes: invalid_grant is retryable, anything else is a failure', async () => {
  const grant = createAppleRevoker({ env, fetch: recorder({ '/auth/token': () => reply({ error: 'invalid_grant' }, false) }).fetch });
  await assert.rejects(grant.exchange('old'), { code: 'apple_invalid_grant' });
  const client = createAppleRevoker({ env, fetch: recorder({ '/auth/token': () => reply({ error: 'invalid_client' }, false), '/auth/revoke': () => reply({ error: 'invalid_client' }, false) }).fetch });
  await assert.rejects(client.exchange('c'), { code: 'apple_exchange_failed', apple: 'invalid_client' });
  await assert.rejects(client.revoke('t'), { code: 'apple_revoke_failed' });
  assert.equal(createAppleRevoker({ env: {} }).configured, false);
});

function deletion({ identities = ['apple:001.apple', 'email:a@b.c'], apple }) {
  const deleted = [], authDeleted = [];
  const ref = (path) => ({ path, get: async () => ({ exists: false, data: () => undefined }), collection: () => ({ listDocuments: async () => [] }), update: async () => {} });
  const empty = { docs: [], empty: true, size: 0 };
  const query = { get: async () => empty, limit: () => ({ get: async () => empty }) };
  const db = {
    collection: (name) => ({
      doc: (id) => ref(name + '/' + id),
      where: () => (name === 'zenIdentities' ? { get: async () => ({ docs: identities.map((id) => ({ id, ref: ref('zenIdentities/' + id) })) }) } : query),
    }),
    doc: (path) => ref(path),
    batch: () => ({ delete(r) { deleted.push(r.path); return this; }, commit: async () => {} }),
  };
  const auth = { deleteUser: async (id) => { authDeleted.push(id); } };
  return { deleted, authDeleted, accounts: createAccounts({ db, auth, verify: async () => ({}), apple }) };
}
const fakeApple = (over = {}) => {
  const log = [];
  return { log, configured: true, exchange: async (code) => { log.push(['exchange', code]); return { subject: '001.apple', refreshToken: 'rt' }; }, revoke: async (t) => { log.push(['revoke', t]); }, ...over };
};

test('deleting a Sign in with Apple account without a code asks for re-auth and deletes nothing', async () => {
  const apple = fakeApple();
  const { accounts, deleted, authDeleted } = deletion({ apple });
  await assert.rejects(accounts.deleteAccount('123456'), { code: 'apple_reauth_required', expected: true });
  assert.deepEqual([deleted, authDeleted, apple.log], [[], [], []]);
});

test('a valid code exchanges, revokes the refresh token, then deletes the account', async () => {
  const apple = fakeApple();
  const { accounts, deleted, authDeleted } = deletion({ apple });
  await accounts.deleteAccount('123456', { appleCode: 'code-9' });
  assert.deepEqual(apple.log, [['exchange', 'code-9'], ['revoke', 'rt']]);
  assert.ok(deleted.includes('zenIdentities/apple:001.apple') && deleted.includes('zenProfiles/123456'));
  assert.deepEqual(authDeleted, ['123456']);
});

test('a code from a different Apple ID is refused before anything is revoked or deleted', async () => {
  const apple = fakeApple({ exchange: async () => ({ subject: '999.other', refreshToken: 'rt' }) });
  const { accounts, deleted } = deletion({ apple });
  await assert.rejects(accounts.deleteAccount('123456', { appleCode: 'c' }), { code: 'apple_account_mismatch' });
  assert.deepEqual([apple.log, deleted], [[], []]);
});

test('an expired code asks for a fresh one; Apple/config failures never trap the user', async () => {
  const stale = deletion({ apple: fakeApple({ exchange: async () => { throw Object.assign(new Error('x'), { code: 'apple_invalid_grant' }); } }) });
  await assert.rejects(stale.accounts.deleteAccount('123456', { appleCode: 'c' }), { code: 'apple_reauth_required' });
  assert.deepEqual(stale.deleted, []);
  const down = deletion({ apple: fakeApple({ revoke: async () => { throw Object.assign(new Error('x'), { code: 'apple_revoke_failed' }); } }) });
  await down.accounts.deleteAccount('123456', { appleCode: 'c' });
  assert.deepEqual(down.authDeleted, ['123456']);
  const off = deletion({ apple: fakeApple({ configured: false }) });
  await off.accounts.deleteAccount('123456');
  assert.deepEqual(off.authDeleted, ['123456']);
});

test('web deletes (no code available) and non-Apple accounts delete without Apple', async () => {
  const apple = fakeApple();
  const web = deletion({ apple });
  await web.accounts.deleteAccount('123456', { appleUnavailable: true });
  const google = deletion({ identities: ['google:g1'], apple });
  await google.accounts.deleteAccount('123456');
  assert.deepEqual([apple.log, web.authDeleted, google.authDeleted], [[], ['123456'], ['123456', 'g1']]);
});

test('route: 409 for re-auth and mismatch, passes the code through, still 401 without a token (source)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../routes/api/account/delete/+server.js', import.meta.url), 'utf8');
  assert.match(src, /appleCode: typeof body\?\.appleCode === 'string'/);
  assert.match(src, /appleUnavailable: body\?\.appleUnavailable === true/);
  assert.match(src, /apple_reauth_required' \|\| error\?\.code === 'apple_account_mismatch'\) return json\(\{ code: error\.code \}, 409\)/);
  assert.match(src, /sign_in_required' \}, 401\)/);
});
