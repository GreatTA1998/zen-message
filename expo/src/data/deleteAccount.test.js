import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

let deleteAccount, DELETE_TIMEOUT_MS, linkProvider;
let signOuts = [];
test.before(async () => {
  await mock.module('react-native', { namedExports: { NativeModules: {}, Platform: { OS: 'web' } } });
  await mock.module('firebase/auth', { namedExports: { GoogleAuthProvider: class {}, signInAnonymously: async () => ({}), signInWithCredential: async () => ({}), signInWithCustomToken: async () => ({}), signOut: async (auth) => { signOuts.push(auth); }, onAuthStateChanged: () => () => {}, connectAuthEmulator: () => {}, getAuth: () => ({}), initializeAuth: () => ({}), getReactNativePersistence: () => ({}), inMemoryPersistence: {} } });
  await mock.module('firebase/app', { namedExports: { initializeApp: () => ({}), getApps: () => [], getApp: () => ({}) } });
  await mock.module('../session.js', { namedExports: { saveLastProvider: async () => {} } });
  ({ deleteAccount, DELETE_TIMEOUT_MS, linkProvider } = await import('./auth.js?deleteAccount'));
});

const signedIn = () => { const out = { signedOut: 0 }; out.auth = { currentUser: { getIdToken: async () => 'id-token' } }; return out; };
const zenAuth = () => ({ currentUser: { uid: '80', getIdToken: async () => 'zen-token' } });
const needsApple = () => Object.assign(new Error('apple_reauth_required'), { code: 'apple_reauth_required', status: 409 });

test('a Google account deletes in one call with the long delete timeout', async () => {
  const calls = [];
  const message = await deleteAccount({ auth: signedIn().auth, hostPostImpl: async (...a) => { calls.push(a); return { ok: true }; }, reauthApple: async () => { throw new Error('no re-auth'); } });
  assert.equal(message, '');
  assert.deepEqual(calls[0].slice(0, 2), ['/api/account/delete', {}]);
  assert.equal(calls[0][3].timeoutMs, DELETE_TIMEOUT_MS);
});

test('an Apple account re-authenticates with Apple and retries with the authorization code', async () => {
  const calls = [];
  const message = await deleteAccount({
    auth: signedIn().auth,
    hostPostImpl: async (path, body) => { calls.push(body); if (!body.appleCode) throw needsApple(); return { ok: true }; },
    reauthApple: async () => ({ code: 'auth-code' }),
  });
  assert.deepEqual(calls, [{}, { appleCode: 'auth-code' }]);
  assert.doesNotMatch(message, /Nothing was deleted/);
});

test('cancelling or failing the Apple prompt deletes nothing', async () => {
  const hostPostImpl = async () => { throw needsApple(); };
  assert.match(await deleteAccount({ auth: signedIn().auth, hostPostImpl, reauthApple: async () => ({ cancelled: true }) }), /Confirm with Apple.*Nothing was deleted/);
  assert.match(await deleteAccount({ auth: signedIn().auth, hostPostImpl, reauthApple: async () => ({ error: 'ERR_X' }) }), /ERR_X.*Nothing was deleted/);
});

test('web (no code available) retries with appleUnavailable; a wrong Apple ID is explained; re-auth loops at most twice', async () => {
  const bodies = [];
  await deleteAccount({ auth: signedIn().auth, hostPostImpl: async (p, body) => { bodies.push(body); if (!body.appleUnavailable) throw needsApple(); return {}; }, reauthApple: async () => ({ unavailable: true }) });
  assert.deepEqual(bodies, [{}, { appleUnavailable: true }]);
  const mismatch = Object.assign(new Error('m'), { code: 'apple_account_mismatch' });
  assert.match(await deleteAccount({ auth: signedIn().auth, hostPostImpl: async () => { throw mismatch; }, reauthApple: async () => ({}) }), /Use the Apple ID you signed in with/);
  let n = 0;
  const message = await deleteAccount({ auth: signedIn().auth, hostPostImpl: async () => { n += 1; throw needsApple(); }, reauthApple: async () => ({ code: 'c' }) });
  assert.equal(n, 3);
  assert.match(message, /apple_reauth_required/);
});

test('linkProvider uses side Auth, posts with the Zen token, and never signs out the Zen session', async () => {
  signOuts = [];
  const zen = zenAuth(), side = { currentUser: { uid: 'google-raw' } }, calls = [];
  assert.equal(await linkProvider(async (auth) => { assert.equal(auth, side); return { provider: 'google', idToken: 'firebase-id-token' }; }, { auth: zen, sideAuth: side, hostPostImpl: async (...a) => { calls.push(a); return {}; } }), '');
  assert.deepEqual(calls[0].slice(0, 3), ['/api/auth/link', { idToken: 'firebase-id-token' }, 'zen-token']);
  assert.equal(zen.currentUser.uid, '80');
  assert.deepEqual(signOuts, [side]);
  let ran = 0;
  assert.match(await linkProvider(async () => { ran += 1; }, { auth: zenAuth(), sideAuth: null }), /firebase_auth_unavailable/);
  assert.equal(ran, 0);
});
