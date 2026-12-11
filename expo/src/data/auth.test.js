import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./auth.js', import.meta.url), 'utf8');

test('auth.js exports the P6 interface: signInWithProvider, signOutUser, deleteAccount', () => {
  assert.match(source, /export async function signInWithProvider/);
  assert.match(source, /export async function signOutUser/);
  assert.match(source, /export async function deleteAccount/);
  assert.match(source, /export async function exchangeFirebaseUser/);
  assert.match(source, /\/api\/auth\/token/);
  assert.match(source, /\/api\/account\/delete/);
  assert.match(source, /signInWithCustomToken/);
  assert.match(source, /result\?\.cancelled/);
  assert.match(source, /result\?\.idToken/);
  assert.match(source, /not_migrated/);
  assert.match(source, /sign_in_unverified/);
  assert.match(source, /host_timeout|host_unreachable/);
  assert.match(source, /AUTH_TOKEN_TIMEOUT_MS/);
  assert.match(source, /auth_unavailable|custom_token_missing|provider_no_token|unknown/);
  assert.match(source, /sign_in\.token_mint/);
  assert.match(source, /sign_in\.custom_token/);
});

test('exchangeFirebaseUser skips Zen IDs and anonymous users', () => {
  assert.match(source, /user\.isAnonymous \|\| isUid\(user\.uid\)/);
});
