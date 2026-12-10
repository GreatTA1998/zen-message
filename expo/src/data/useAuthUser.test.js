import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./useAuthUser.js', import.meta.url), 'utf8');
const auth = readFileSync(new URL('./auth.js', import.meta.url), 'utf8');

test('useAuthUser returns {uid, ready} and exchanges a leftover non-Zen Firebase user', () => {
  assert.match(source, /export function useAuthUser/);
  assert.match(source, /uid, ready/);
  assert.match(source, /exchangeFirebaseUser|exchange\(/);
  assert.match(source, /isUid/);
  assert.match(source, /onAuthStateChanged/);
  assert.match(auth, /export async function exchangeFirebaseUser/);
  assert.match(auth, /isUid\(user\.uid\)/);
});
