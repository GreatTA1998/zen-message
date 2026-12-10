import assert from 'node:assert/strict';
import test from 'node:test';
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID, googleIosUrlScheme } from './googleOAuth.js';

test('iOS Google client id is baked in so OTAs cannot wipe it', () => {
  assert.match(GOOGLE_IOS_CLIENT_ID, /^\d+-[\w]+\.apps\.googleusercontent\.com$/);
  assert.notEqual(GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID);
  assert.equal(
    googleIosUrlScheme(GOOGLE_IOS_CLIENT_ID),
    `com.googleusercontent.apps.${GOOGLE_IOS_CLIENT_ID.replace('.apps.googleusercontent.com', '')}`,
  );
});
