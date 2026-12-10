import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./googleSignIn.web.js', import.meta.url), 'utf8');
const popup = readFileSync(new URL('./popupFirebaseSignIn.js', import.meta.url), 'utf8');
const shared = readFileSync(new URL('./firebaseAuth.js', import.meta.url), 'utf8');
const config = readFileSync(new URL('./data/config.js', import.meta.url), 'utf8');

test('web Google sign-in uses a popup on the hosted auth handler', () => {
  assert.match(popup, /signInWithPopup/);
  assert.match(popup, /firebaseAuth/);
  assert.match(popup, /sessionSubjectFromUser/);
  assert.doesNotMatch(source, /select_account/);
  assert.doesNotMatch(source, /signInWithRedirect/);
  assert.doesNotMatch(source, /window\.open/);
  assert.match(config, /resolveAuthDomain/);
  assert.match(config, /zen-messenger\.vercel\.app/);
  assert.match(config, /project-z-e00fd\.firebaseapp\.com/);
  assert.match(config, /__\/auth\/handler/);
  assert.match(shared, /restoreAuthSubject/);
});
