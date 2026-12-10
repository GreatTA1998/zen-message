import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID, assertGoogleIosClientId, googleIosUrlScheme } from './googleOAuth.js';

const source = readFileSync(new URL('./googleOAuth.js', import.meta.url), 'utf8');
const appConfig = readFileSync(new URL('../app.config.js', import.meta.url), 'utf8');

test('iOS Google client id is a committed constant (not env) so OTAs cannot wipe it', () => {
  assert.match(GOOGLE_IOS_CLIENT_ID, /^\d+-[\w]+\.apps\.googleusercontent\.com$/);
  assert.notEqual(GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID);
  assert.equal(
    googleIosUrlScheme(GOOGLE_IOS_CLIENT_ID),
    `com.googleusercontent.apps.${GOOGLE_IOS_CLIENT_ID.replace('.apps.googleusercontent.com', '')}`,
  );
  assert.doesNotMatch(source, /process\.env\.GOOGLE_IOS_CLIENT_ID/);
  assert.equal(assertGoogleIosClientId(), GOOGLE_IOS_CLIENT_ID);
  assert.throws(() => assertGoogleIosClientId(''), /googleIosClientId missing/);
  assert.throws(() => assertGoogleIosClientId('not-a-client-id'), /googleIosClientId missing/);
  assert.match(appConfig, /assertGoogleIosClientId\(GOOGLE_IOS_CLIENT_ID\)/);
});
