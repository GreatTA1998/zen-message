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

test('hosted web origins use the site authDomain so /__/auth stays first-party', () => {
  assert.match(config, /zen-messenger\.vercel\.app/);
  assert.match(config, /project-z-e00fd\.firebaseapp\.com/);
  assert.match(config, /function resolveAuthDomain/);
  assert.match(source, /function restoreAuthSubject/);
});

test('authDomain tolerates window without location (RN/iOS)', () => {
  assert.match(config, /window\.location\?\.hostname/);
  assert.doesNotMatch(config, /window\.location\.hostname/);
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
  assert.match(source, /return await signedInSubject\(auth\.currentUser\)/);
});
