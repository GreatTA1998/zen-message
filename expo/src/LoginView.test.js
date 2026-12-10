import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./LoginView.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');

test('login shows Google and Apple only', () => {
  assert.match(source, /signInWithGoogle/);
  assert.match(source, /signInWithApple/);
  assert.match(source, /google-login/);
  assert.match(source, /apple-login/);
  assert.match(source, /press\('google'/);
  assert.doesNotMatch(source, /phone-login/);
  assert.doesNotMatch(source, /phoneSignIn/);
  assert.doesNotMatch(source, /Platform\.OS === 'web' \? <GoogleButton/);
});

test('login busy state disables buttons and shows Signing you in until parent clears', () => {
  assert.match(source, /busy: parentBusy/);
  assert.match(source, /testID="login-busy"/);
  assert.match(source, /Signing you in/);
  assert.match(source, /ActivityIndicator/);
  assert.match(source, /disabled=\{busy\}/);
  assert.match(source, /if \(busy\) return/);
  assert.match(source, /await onSubject\(result\)/);
  assert.match(source, /setPending\(true\)/);
  assert.match(source, /setPending\(false\)/);
  assert.match(app, /signingIn/);
  assert.match(app, /setSigningIn\(true\)/);
  assert.match(app, /busy=\{signingIn\}/);
  assert.match(app, /signingIn \|\| phase === 'signedOut'/);
  // Seed settles immediately; inbox refresh is not awaited on the login path.
  assert.match(app, /setInboxSettled\(true\)/);
  assert.match(app, /applyInboxOnce\(\);/);
  assert.doesNotMatch(app, /setInboxSettled\(false\);\s*await applyInboxOnce/);
});
