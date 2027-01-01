import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./googleSignIn.android.js', import.meta.url), 'utf8');
const stub = readFileSync(new URL('./googleSignIn.js', import.meta.url), 'utf8');
const login = readFileSync(new URL('./LoginView.js', import.meta.url), 'utf8');
const services = JSON.parse(readFileSync(new URL('../google-services.json', import.meta.url), 'utf8'));

test('Android Google sign-in uses the native Google SDK and Firebase credentials, like iOS', () => {
  assert.match(source, /@react-native-google-signin\/google-signin/);
  assert.match(source, /GoogleSignin\.hasPlayServices\(\{ showPlayServicesUpdateDialog: true \}\)/);
  assert.match(source, /GoogleSignin\.configure\(\{ webClientId: GOOGLE_WEB_CLIENT_ID/);
  assert.match(source, /GoogleSignin\.signIn\(\)/);
  assert.match(source, /GoogleAuthProvider\.credential\(idToken\)/);
  assert.match(source, /signInWithCredential/);
  assert.match(source, /data\?\.idToken \|\| result\?\.idToken/);
  assert.match(source, /result\?\.type === 'cancelled'/);
  assert.doesNotMatch(source, /signInWithPopup/);
  assert.doesNotMatch(source, /WebBrowser\.open/);
  // The default (unknown platform) file stays the unavailable stub.
  assert.match(stub, /missing: 'google_unavailable'/);
});

test('Android never maps SDK/Firebase failures to missing google_unavailable', () => {
  assert.match(source, /if \(!GOOGLE_WEB_CLIENT_ID\) return \{ provider: 'google', missing: 'google_unavailable' \}/);
  assert.match(source, /error: 'firebase_auth_unavailable'/);
  assert.match(source, /error: 'google_no_id_token'/);
  assert.match(source, /error: 'google_no_subject'/);
  assert.match(source, /googleErrorCode\(error\)/);
  assert.match(source, /try \{\s*const auth = session === undefined \? firebaseAuth\(\) : session/);
  assert.equal((source.match(/missing: 'google_unavailable'/g) || []).length, 1);
});

test('google-services.json registers the Android app with the web OAuth client used for ID tokens', () => {
  const android = services.client.find((c) => c.client_info?.android_client_info?.package_name === 'com.greatta1998.zenmessage');
  assert.ok(android, 'android client for com.greatta1998.zenmessage');
  assert.ok(android.oauth_client.some((c) => c.client_type === 3 && c.client_id === '37588438028-du0vj0shhbf7vj0tu393gt6lo12opf3k.apps.googleusercontent.com'));
});

test('Android login shows only Google; Apple stays on iOS and web', () => {
  assert.match(login, /Platform\.OS === 'android' \? \['google'\]/);
});
