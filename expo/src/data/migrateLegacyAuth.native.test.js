import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

let runLegacyAuthMigration, LEGACY_AUTH_KEY;

test.before(async () => {
  await mock.module('@react-native-async-storage/async-storage', {
    namedExports: { default: { getItem: async () => null, removeItem: async () => {} } },
  });
  await mock.module('./firebase.js', {
    namedExports: { firebaseAuth: () => null, signInWithCustomToken: async () => ({}) },
  });
  ({ runLegacyAuthMigration, LEGACY_AUTH_KEY } = await import('./migrateLegacyAuth.native.js'));
});

const memStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  const removed = [];
  let reads = 0;
  return {
    map,
    removed,
    get reads() { return reads; },
    getItem: async (k) => { reads += 1; return map.has(k) ? map.get(k) : null; },
    removeItem: async (k) => { removed.push(k); map.delete(k); },
  };
};

const legacyRaw = (uid = '42', refreshToken = 'rt-123') => JSON.stringify({
  uid,
  stsTokenManager: { refreshToken },
});

const okFetch = (idToken = 'id-tok-1') => async (url, init) => {
  assert.match(String(url), /^https:\/\/securetoken\.googleapis\.com\/v1\/token\?key=/);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.match(init.body, /grant_type=refresh_token&refresh_token=/);
  return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
};

test('already signed-in user is a no-op (no storage read, no network calls)', async () => {
  const storage = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
  let fetched = false;
  const res = await runLegacyAuthMigration({
    auth: { currentUser: { uid: '42' } },
    storage,
    fetchImpl: async () => { fetched = true; throw new Error('must not fetch'); },
  });
  assert.deepEqual(res, { status: 'already_signed_in' });
  assert.equal(storage.reads, 0);
  assert.equal(fetched, false);
  assert.equal(storage.map.has(LEGACY_AUTH_KEY), true);
});

test('missing or invalid legacy key is a no-op with no network calls', async () => {
  const missing = memStorage();
  const res1 = await runLegacyAuthMigration({
    auth: { currentUser: null },
    storage: missing,
    fetchImpl: async () => { throw new Error('must not fetch'); },
  });
  assert.deepEqual(res1, { status: 'no_legacy_session' });

  for (const raw of ['{bad json', JSON.stringify({ uid: 'not-a-zen-id', stsTokenManager: { refreshToken: 'rt' } }), JSON.stringify({ uid: '42', stsTokenManager: {} })]) {
    const storage = memStorage({ [LEGACY_AUTH_KEY]: raw });
    const res = await runLegacyAuthMigration({
      auth: { currentUser: null },
      storage,
      fetchImpl: async () => { throw new Error('must not fetch'); },
    });
    assert.deepEqual(res, { status: 'invalid_legacy_session' });
    assert.equal(storage.removed.length, 0);
  }
});

test('successful migration exchanges refresh token, calls /api/auth/migrate, signs in natively, and deletes key', async () => {
  const storage = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw('42', 'rt-abc') });
  const calls = [];
  const res = await runLegacyAuthMigration({
    auth: { currentUser: null },
    storage,
    fetchImpl: okFetch('id-tok-xyz'),
    hostPostImpl: async (path, body) => {
      calls.push(['host', path, body]);
      return { customToken: 'ct-42', uid: '42' };
    },
    signInWithCustomTokenImpl: async (_auth, ct) => {
      calls.push(['signIn', ct]);
      assert.equal(storage.map.has(LEGACY_AUTH_KEY), true, 'key must remain until signIn succeeds');
    },
  });
  assert.deepEqual(res, { status: 'migrated', uid: '42' });
  assert.deepEqual(calls, [['host', '/api/auth/migrate', { idToken: 'id-tok-xyz' }], ['signIn', 'ct-42']]);
  assert.equal(storage.map.has(LEGACY_AUTH_KEY), false);
  assert.deepEqual(storage.removed, [LEGACY_AUTH_KEY]);
});

test('permanent Google rejection or backend 401/403 removes legacy key', async () => {
  for (const code of ['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_DISABLED', 'USER_NOT_FOUND']) {
    const storage = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
    const res = await runLegacyAuthMigration({
      auth: { currentUser: null },
      storage,
      fetchImpl: async () => new Response(JSON.stringify({ error: { code: 400, message: code } }), { status: 400 }),
    });
    assert.deepEqual(res, { status: 'revoked', code });
    assert.equal(storage.map.has(LEGACY_AUTH_KEY), false, code);
  }

  for (const status of [401, 403]) {
    const storage = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
    const res = await runLegacyAuthMigration({
      auth: { currentUser: null },
      storage,
      fetchImpl: okFetch(),
      hostPostImpl: async () => { throw Object.assign(new Error('rejected'), { code: 'sign_in_unverified', status }); },
    });
    assert.deepEqual(res, { status: 'revoked', code: 'sign_in_unverified' });
    assert.equal(storage.map.has(LEGACY_AUTH_KEY), false, String(status));
  }
});

test('transient network, 5xx, and sign-in errors preserve legacy key for retry', async () => {
  // Network offline during Google token exchange
  const s1 = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
  const r1 = await runLegacyAuthMigration({
    auth: { currentUser: null },
    storage: s1,
    fetchImpl: async () => { throw new TypeError('Network request failed'); },
  });
  assert.equal(r1.status, 'deferred');
  assert.equal(s1.map.has(LEGACY_AUTH_KEY), true);

  // 503 during Google token exchange
  const s2 = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
  const r2 = await runLegacyAuthMigration({
    auth: { currentUser: null },
    storage: s2,
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'BACKEND_ERROR' } }), { status: 503 }),
  });
  assert.equal(r2.status, 'deferred');
  assert.equal(s2.map.has(LEGACY_AUTH_KEY), true);

  // 500 or host_unreachable from /api/auth/migrate
  const s3 = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
  const r3 = await runLegacyAuthMigration({
    auth: { currentUser: null },
    storage: s3,
    fetchImpl: okFetch(),
    hostPostImpl: async () => { throw Object.assign(new Error('host_unreachable'), { code: 'host_unreachable' }); },
  });
  assert.equal(r3.status, 'deferred');
  assert.equal(s3.map.has(LEGACY_AUTH_KEY), true);

  // Native signInWithCustomToken error
  const s4 = memStorage({ [LEGACY_AUTH_KEY]: legacyRaw() });
  const r4 = await runLegacyAuthMigration({
    auth: { currentUser: null },
    storage: s4,
    fetchImpl: okFetch(),
    hostPostImpl: async () => ({ customToken: 'ct-42' }),
    signInWithCustomTokenImpl: async () => { throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }); },
  });
  assert.equal(r4.status, 'deferred');
  assert.equal(s4.map.has(LEGACY_AUTH_KEY), true);
});
