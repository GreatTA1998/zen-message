import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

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
  assert.doesNotMatch(source, /expo-constants/);
  assert.doesNotMatch(source, /signInWithPopup/);
  assert.doesNotMatch(source, /WebBrowser\.open/);
});

test('iOS never maps SDK/Firebase failures to missing google_unavailable (shipped #109 did)', () => {
  // Proven shipped path: catch → missing:google_unavailable (reason discarded by App MISSING map).
  assert.equal(shipped.includes("missing: 'google_unavailable'"), true);
  assert.match(app, /google_unavailable: 'Google sign-in is not available right now\.'/);
  assert.match(app, /if \(result\?\.error\) return `Could not finish sign-in \(\$\{result\.error\}\)\.`/);
  // Current iOS module: only empty client id uses missing; everything else is error:<code>.
  assert.match(source, /if \(!GOOGLE_IOS_CLIENT_ID\) return \{ provider: 'google', missing: 'google_unavailable' \}/);
  assert.match(source, /error: 'firebase_auth_unavailable'/);
  assert.match(source, /error: 'google_no_id_token'/);
  assert.match(source, /error: 'google_no_subject'/);
  assert.match(source, /error: typeof code === 'string' && code \? code : 'google_sign_in_failed'/);
  assert.doesNotMatch(source, /missing: 'google_unavailable', reason/);
  assert.doesNotMatch(source, /if \(!idToken\) return \{ provider: 'google', missing: 'google_unavailable'/);
  assert.doesNotMatch(source, /if \(!subject\) return \{ provider: 'google', missing: 'google_unavailable'/);
});
