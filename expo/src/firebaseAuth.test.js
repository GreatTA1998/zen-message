import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./firebaseAuth.js', import.meta.url), 'utf8');
const config = readFileSync(new URL('./data/config.js', import.meta.url), 'utf8');

test('Apple session subject uses the linked Apple user id, not the Firebase uid', () => {
  assert.match(source, /providerId === 'apple\.com'/);
  assert.match(source, /linked\?\.uid/);
  assert.doesNotMatch(source, /linked\?\.uid \|\| user\.uid/);
});

test('session subject prefers Apple when Google is also linked; phone auth removed', () => {
  assert.match(source, /appleSubjectFromUser\(user\) \|\| googleSubjectFromUser\(user\)/);
  assert.doesNotMatch(source, /phoneSubjectFromUser/);
});

test('every platform signs in through the project handler (Google only trusts its redirect URI)', () => {
  assert.match(config, /authDomain: 'project-z-e00fd\.firebaseapp\.com'/);
  assert.doesNotMatch(config, /window\.location/);
});

test('an anonymous Firebase user (media access only) never becomes a Google app account', () => {
  assert.match(source, /user\.isAnonymous\) return null/);
});

test('firebaseAuth delegates to data/firebase (extensionless for .native.js)', () => {
  assert.match(source, /from '\.\/data\/firebase'/);
  assert.doesNotMatch(source, /from '\.\/data\/firebase\.js'/);
  assert.match(source, /return dataAuth\(\)/);
});

test('signedInSubject attaches a Firebase ID token for the host', () => {
  assert.match(source, /export async function signedInSubject/);
  assert.match(source, /idToken: await user\.getIdToken\(\)/);
});
