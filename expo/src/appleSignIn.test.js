import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./appleSignIn.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');

test('Apple errors are specific codes — never the fake apple_capability capability string', () => {
  assert.doesNotMatch(source, /apple_capability/);
  assert.doesNotMatch(app, /apple_capability/);
  assert.doesNotMatch(app, /Apple sign-in needs the Apple capability/);
  assert.match(source, /missing: 'apple_unavailable'/);
  assert.match(source, /error: 'apple_no_credential'/);
  assert.match(source, /error: 'apple_no_identity_token'/);
  assert.match(source, /error: typeof error\?\.code === 'string' \? error\.code : 'apple_sign_in_failed'/);
});
