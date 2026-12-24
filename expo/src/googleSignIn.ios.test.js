import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { googleErrorCode } from './googleOAuth.js';

const source = readFileSync(new URL('./googleSignIn.ios.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const shipped = `return { provider: 'google', missing: 'google_unavailable', reason: typeof code === 'string' ? code : 'google_sign_in_failed' };`;

test('iPhone Google sign-in uses the native Google SDK and Firebase credentials', () => {
  assert.match(source, /@react-native-google-signin\/google-signin/);
  assert.match(source, /GoogleSignin\.signIn/);
  assert.match(source, /signInWithCredential/);
  assert.match(source, /GOOGLE_WEB_CLIENT_ID/);
  assert.match(source, /GOOGLE_IOS_CLIENT_ID/);
  assert.match(source, /data\?\.idToken \|\| result\?\.idToken/);
  assert.match(source, /ensureConfigured\(\)/);
  assert.match(source, /result\?\.type === 'cancelled'/);
  assert.doesNotMatch(source, /expo-constants/);
  assert.doesNotMatch(source, /signInWithPopup/);
  assert.doesNotMatch(source, /WebBrowser\.open/);
});

test('iOS never maps SDK/Firebase failures to missing google_unavailable (shipped #109 did)', () => {
  assert.equal(shipped.includes("missing: 'google_unavailable'"), true);
  assert.match(app, /google_unavailable: 'Google sign-in is not available right now\.'/);
  assert.match(app, /if \(result\?\.error\) return `Could not finish sign-in \(\$\{result\.error\}\)\.`/);
  assert.match(source, /if \(!GOOGLE_IOS_CLIENT_ID\) return \{ provider: 'google', missing: 'google_unavailable' \}/);
  assert.match(source, /error: 'firebase_auth_unavailable'/);
  assert.match(source, /error: 'google_no_id_token'/);
  assert.match(source, /error: 'google_no_subject'/);
  assert.match(source, /googleErrorCode\(error\)/);
  // firebaseAuth() must be inside try — RN window.location TypeError must not bypass googleErrorCode.
  assert.match(source, /try \{\s*const auth = session === undefined \? firebaseAuth\(\) : session/);
  assert.doesNotMatch(source, /missing: 'google_unavailable', reason/);
  assert.doesNotMatch(source, /if \(!idToken\) return \{ provider: 'google', missing: 'google_unavailable'/);
  assert.doesNotMatch(source, /if \(!subject\) return \{ provider: 'google', missing: 'google_unavailable'/);
});

test('googleErrorCode surfaces numeric SDK codes and Firebase message codes', () => {
  assert.equal(googleErrorCode({ code: 'auth/invalid-credential' }), 'auth/invalid-credential');
  assert.equal(googleErrorCode({ code: -5 }), 'cancelled');
  assert.equal(googleErrorCode({ code: '-5' }), 'cancelled');
  assert.equal(googleErrorCode({ code: 10 }), '10');
  assert.equal(googleErrorCode({ message: 'Error Domain=com.google.GIDSignIn Code=-1 "boom"' }), '-1');
  assert.equal(googleErrorCode({ message: 'Firebase: Error (auth/network-request-failed).' }), 'auth/network-request-failed');
  assert.equal(googleErrorCode({ message: '  sheet failed  ' }), 'sheet failed');
  assert.equal(googleErrorCode({}), 'google_sign_in_failed');
});
