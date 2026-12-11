import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const login = readFileSync(new URL('./LoginView.js', import.meta.url), 'utf8');
const auth = readFileSync(new URL('./data/auth.js', import.meta.url), 'utf8');
const session = readFileSync(new URL('./session.js', import.meta.url), 'utf8');

test('R31 last-provider hint on login', () => {
  assert.match(session, /zen-message\.last-provider/);
  assert.match(session, /loadLastProvider/);
  assert.match(login, /last-provider-hint/);
  assert.match(login, /Last signed in with/);
  assert.match(auth, /saveLastProvider/);
});

test('R33 linkProvider posts /api/auth/link', () => {
  assert.match(auth, /export async function linkProvider/);
  assert.match(auth, /\/api\/auth\/link/);
  assert.match(auth, /identity_collision|provider_in_use/);
});
