import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { readFileSync } from 'node:fs';

let outcome;
await mock.module('firebase/auth', { namedExports: { signInWithPopup: async (auth) => { outcome.used = auth; if (outcome.throws) throw outcome.throws; return { user: outcome.user }; } } });
await mock.module('./firebaseAuth.js', { namedExports: { firebaseAuth: () => outcome.auth, signedInSubject: async (user) => (user?.ok ? { provider: 'google', subject: 'u', idToken: 't' } : null) } });
const { popupFirebaseSignIn } = await import('./popupFirebaseSignIn.js');
const run = (next) => { outcome = { auth: {}, ...next }; return popupFirebaseSignIn('google', () => ({}), () => {}); };

test('a signed-in popup returns the subject', async () => {
  assert.equal((await run({ user: { ok: true } })).idToken, 't');
});

test('only a missing Firebase app is "unavailable"; every other failure keeps its code', async () => {
  assert.deepEqual(await run({ auth: null }), { provider: 'google', missing: 'google_unavailable' });
  assert.deepEqual(await run({ throws: { code: 'auth/popup-closed-by-user' } }), { provider: 'google', cancelled: true });
  assert.deepEqual(await run({ throws: { code: 'auth/argument-error' } }), { provider: 'google', error: 'auth/argument-error' });
  assert.deepEqual(await run({ user: {} }), { provider: 'google', error: 'google_no_subject' });
});

test('web Auth is created with the popup resolver — initializeAuth omits it and signInWithPopup throws auth/argument-error', () => {
  const web = readFileSync(new URL('./data/firebase.web.js', import.meta.url), 'utf8');
  assert.match(web, /initializeAuth\(app, \{[^}]*popupRedirectResolver: browserPopupRedirectResolver/);
  assert.match(web, /sideAuth\(\{ popupRedirectResolver: browserPopupRedirectResolver \}\)/);
});

test('a provided session Auth is used even when the primary Firebase app is missing', async () => {
  const side = { side: true };
  outcome = { auth: null, user: { ok: true } };
  assert.equal((await popupFirebaseSignIn('google', () => ({}), () => {}, side)).idToken, 't');
  assert.equal(outcome.used, side);
});
