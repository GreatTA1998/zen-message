import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isAuthFailure } from './authFailure.js';
import { createOutbox, isPermanentSendError, parseOutbox, serializeOutbox } from './outbox.js';
import { resolveBootPhase } from './bootPhase.js';

const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const authErr = (code, status) => Object.assign(new Error(code || 'err'), { code, ...(status ? { status } : {}) });
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const item = (id) => ({ id, contactId: 'ADA', contactName: 'Ada', body: `m-${id}`, photo: null, sticker: null, intent: 'anytime', createdAt: 1000, visible: true, releaseAt: null, direction: 'out' });
function memoryMedia() {
  const map = new Map();
  return { put: async (id, m) => map.set(id, m), get: async (id) => map.get(id) || null, remove: async (id) => map.delete(id) };
}

test('isAuthFailure covers session/HTTP/Firebase; not network', () => {
  assert.equal(isAuthFailure(authErr('sign_in_required')), true);
  assert.equal(isAuthFailure(authErr('unauthorized', 401)), true);
  assert.equal(isAuthFailure(authErr('forbidden', 403)), true);
  assert.equal(isAuthFailure(authErr('storage_403', 403)), false);
  assert.equal(isAuthFailure(authErr('auth/user-token-expired')), true);
  assert.equal(isAuthFailure(authErr('firestore_timeout')), false);
  assert.equal(isAuthFailure(authErr('permission-denied')), false);
  assert.equal(isAuthFailure(authErr('request_failed', 503)), false);
  assert.equal(isAuthFailure(null), false);
});

test('auth failure → signedOut; outbox kept for same user only', async () => {
  let uid = '07';
  const signOut = () => { uid = null; };
  assert.equal(isAuthFailure(authErr('sign_in_required')), true);
  signOut();
  assert.equal(resolveBootPhase({ booted: true, uid, inboxReady: false }), 'signedOut');

  let disk = [];
  const box = createOutbox({
    load: async () => disk,
    save: async (rows) => { disk = rows.map((r) => ({ ...r })); },
    media: memoryMedia(),
    send: async () => { const e = authErr('sign_in_required'); throw e; },
  });
  await box.enqueue(item('keep-me'));
  await tick();
  assert.equal(disk[0]?.id, 'keep-me');
  assert.equal(disk[0]?.status, 'queued');
  const raw = serializeOutbox(disk, '07');
  assert.equal(parseOutbox(raw, '07')[0]?.id, 'keep-me');
  assert.deepEqual(parseOutbox(raw, '08'), []);
  assert.equal(isPermanentSendError(authErr('sign_in_required')), false);
  assert.equal(isPermanentSendError(authErr('permission-denied')), true);
  const photoBox = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    send: async () => { throw authErr('storage_403', 403); },
  });
  await photoBox.enqueue(item('photo-403'));
  await tick();
  assert.equal(photoBox.snapshot()[0]?.status, 'failed');
  assert.equal(photoBox.snapshot()[0]?.attempts, 1);
  assert.match(chat, /loadOutbox\(ownerRef\.current\)/);
  assert.match(chat, /saveOutbox\(items, ownerRef\.current\)/);
  assert.match(chat, /sendMessage/);
});

test('App wires Firebase auth hooks; no session-token boot or api queue', () => {
  assert.match(app, /useAuthUser|signOutUser/);
  assert.match(app, /signInWithProvider/);
  assert.doesNotMatch(app, /setAuthSignOut|loadSession|saveSession|deliverInbox/);
  assert.doesNotMatch(app, /from '\.\/src\/api'|from '\.\/src\/signIn'/);
  const logout = app.slice(app.indexOf('const onLogout'), app.indexOf('const onDeleteAccount'));
  assert.match(logout, /signOutUser\(\)/);
  assert.doesNotMatch(logout, /clearOutbox/);
  assert.match(app.slice(app.indexOf('const onDeleteAccount'), app.indexOf('const onAdd')), /clearOutbox/);
});
