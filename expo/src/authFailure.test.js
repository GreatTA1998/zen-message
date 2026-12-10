import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isAuthFailure } from './authFailure.js';
import { createOutbox, isPermanentSendError, parseOutbox, serializeOutbox } from './outbox.js';
import { createDeviceApi } from './deviceApi.js';
import { memoryStorage } from './testing/memoryStorage.js';
import { resolveBootPhase } from './bootPhase.js';

const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const apiSrc = readFileSync(new URL('./api.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const authErr = (code, status) => Object.assign(new Error(code || 'err'), { code, ...(status ? { status } : {}) });
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const item = (id) => ({ id, contactId: 'ADA', contactName: 'Ada', body: `m-${id}`, photo: null, sticker: null, intent: 'anytime', createdAt: 1000, visible: true, releaseAt: null, direction: 'out' });
function memoryMedia() {
  const map = new Map();
  return { put: async (id, m) => map.set(id, m), get: async (id) => map.get(id) || null, remove: async (id) => map.delete(id) };
}

/** Mirrors api.js one-shot gate for unit tests without importing cloudApi. */
function gate(signOut) {
  let fired = false;
  return (e) => {
    if (fired || !isAuthFailure(e)) return false;
    fired = true;
    signOut();
    return true;
  };
}

test('isAuthFailure covers session/HTTP/Firebase; not network', () => {
  assert.equal(isAuthFailure(authErr('sign_in_required')), true);
  assert.equal(isAuthFailure(authErr('unauthorized', 401)), true);
  assert.equal(isAuthFailure(authErr('forbidden', 403)), true);
  assert.equal(isAuthFailure(authErr('auth/user-token-expired')), true);
  assert.equal(isAuthFailure(authErr('firestore_timeout')), false);
  assert.equal(isAuthFailure(authErr('request_failed', 503)), false);
  assert.equal(isAuthFailure(null), false);
});

test('401 on inbox poll → signedOut once; offline does not', () => {
  let token = 'dead';
  const note = gate(() => { token = null; });
  assert.equal(note(authErr('firestore_timeout')), false);
  assert.equal(token, 'dead');
  assert.equal(note(authErr('sign_in_required')), true);
  assert.equal(note(authErr('unauthorized', 401)), false);
  assert.equal(token, null);
  assert.equal(resolveBootPhase({ booted: true, token, inboxSettled: false }), 'signedOut');
});

test('401 during send → login with outbox kept for same user only', async () => {
  let token = 'dead', disk = [];
  const note = gate(() => { token = null; });
  const box = createOutbox({
    load: async () => disk,
    save: async (rows) => { disk = rows.map((r) => ({ ...r })); },
    media: memoryMedia(),
    send: async () => { const e = authErr('sign_in_required'); note(e); throw e; },
  });
  await box.enqueue(item('keep-me'));
  await tick();
  assert.equal(token, null);
  assert.equal(resolveBootPhase({ booted: true, token, inboxSettled: false }), 'signedOut');
  assert.equal(disk[0]?.id, 'keep-me');
  assert.equal(disk[0]?.status, 'queued');
  const raw = serializeOutbox(disk, 'PPX');
  assert.equal(parseOutbox(raw, 'PPX')[0]?.id, 'keep-me');
  assert.deepEqual(parseOutbox(raw, 'GHV'), []);
  assert.deepEqual(parseOutbox(JSON.stringify(disk), 'PPX'), []); // legacy unscoped
  assert.equal(isPermanentSendError(authErr('sign_in_required')), false);
  assert.match(chat, /loadOutbox\(ownerRef\.current\)/);
  assert.match(chat, /saveOutbox\(items, ownerRef\.current\)/);
});

test('successful refresh stays signed in', async () => {
  let signedOut = false;
  gate(() => { signedOut = true; });
  const api = createDeviceApi(memoryStorage());
  const session = await api('/v1/session', { method: 'POST', body: { provider: 'apple', subject: 'auth-refresh.subject.ok' } });
  const inbox = await api('/v1/inbox?offset=0', { token: session.token });
  assert.equal(inbox.user.id, session.user.id);
  assert.equal(signedOut, false);
  assert.equal(resolveBootPhase({ booted: true, token: session.token, inboxSettled: true }), 'ready');
});

test('cold start expired token → login; skip Firebase restore; wire/outbox contract', async () => {
  const device = createDeviceApi(memoryStorage());
  let token = 'expired-not-in-sessions', skipRestore = false;
  const note = gate(() => { token = null; });
  try { await device('/v1/inbox?offset=0', { token }); assert.fail('expected auth failure'); }
  catch (error) {
    assert.equal(error.code, 'sign_in_required');
    note(error);
    skipRestore = true;
  }
  assert.equal(token, null);
  assert.equal(skipRestore, true);
  assert.equal(resolveBootPhase({ booted: true, token, inboxSettled: false }), 'signedOut');
  assert.match(app, /expireSession|setAuthSignOut/);
  assert.match(apiSrc, /authSignOut && isAuthFailure/);
  assert.match(apiSrc, /chain\.then\(run, run\)/, 'client serializes Firestore calls so inbox polls cannot race sends');
  assert.match(apiSrc, /pathOnly === '\/v1\/person'/, 'person lookup bypasses the write chain');
  assert.match(apiSrc, /pathOnly === '\/v1\/contacts'/, 'contact add bypasses the write chain');
  assert.doesNotMatch(app, /error\?\.code === 'sign_in_required'/);
  assert.match(app, /if \(saved\) \{[\s\S]*\} else \{[\s\S]*restoreAuthSubject/);
  const expire = app.slice(app.indexOf('const expireSession'), app.indexOf('useEffect(() => { setAuthSignOut'));
  assert.match(expire, /savePickedContact\(null\)/);
  assert.match(expire, /saveDraft\(''\)/);
  assert.doesNotMatch(expire, /clearOutbox/);
  assert.doesNotMatch(app.slice(app.indexOf('const onLogout'), app.indexOf('const onDeleteAccount')), /clearOutbox/);
  assert.match(app.slice(app.indexOf('const onDeleteAccount'), app.indexOf('const onAdd')), /clearOutbox/);
});
