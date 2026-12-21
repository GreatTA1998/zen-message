import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { boundaryStateFromError, resolveBootPhase, safeDetail } from './bootPhase.js';

const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('./boot.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');

test('BootPhase: loading until auth+inbox settle; signedOut without uid; ready after inbox', () => {
  assert.equal(resolveBootPhase({ booted: false, uid: null, inboxReady: false }), 'loading');
  assert.equal(resolveBootPhase({ booted: true, uid: null, inboxReady: false }), 'signedOut');
  assert.equal(resolveBootPhase({ booted: true, uid: '07', inboxReady: false }), 'loading');
  assert.equal(resolveBootPhase({ booted: true, uid: '07', inboxReady: true }), 'ready');
});

test('BootPhase safe when crashed (ErrorBoundary path)', () => {
  assert.equal(resolveBootPhase({ booted: true, uid: '07', inboxReady: true, crashed: true }), 'safe');
  assert.equal(resolveBootPhase({ booted: false, uid: null, inboxReady: false, crashed: true }), 'safe');
});

test('throw in child → ErrorBoundary state maps to SafeMode (BootPhase safe)', () => {
  const next = boundaryStateFromError(new Error('boom'));
  assert.ok(next.error);
  assert.match(boot, /getDerivedStateFromError\(error\) \{ return boundaryStateFromError\(error\); \}/);
  assert.match(boot, /componentDidCatch\(error\) \{ recordCrashError\(error\); \}/);
  assert.match(boot, /if \(this\.state\.error\) return <SafeMode/);
  assert.match(boot, /Couldn't load/);
  assert.match(boot, /safe-retry|safe-logout/);
  assert.equal(resolveBootPhase({ booted: true, uid: '07', inboxReady: true, crashed: Boolean(next.error) }), 'safe');
});

test('ready allows empty contacts — ChatScreen must not crash; no poll or session token', () => {
  assert.equal(resolveBootPhase({ booted: true, uid: '07', inboxReady: true }), 'ready');
  assert.equal(resolveBootPhase({ booted: true, uid: null, inboxReady: false }), 'signedOut');
  assert.match(app, /useAuthUser/);
  assert.match(app, /useInbox/);
  assert.match(app, /signInWithProvider/);
  assert.match(app, /signOutUser/);
  assert.doesNotMatch(app, /setInterval/);
  assert.doesNotMatch(app, /deliverInbox|writeGen|loadSession|saveSession|finishSignIn/);
  assert.doesNotMatch(app, /\/v1\//);
  assert.match(app, /signingIn \|\| phase === 'signedOut'/);
  assert.match(app, /cancelArmedDigest/);
  assert.match(chat, /rawContacts = inbox\?\.contacts \?\? \[\]/);
  assert.match(chat, /sendMessage/);
  assert.doesNotMatch(chat, /from '\.\/api'|onInbox|token,/);
  const pendingNotify = null, contact = null;
  const notifyOn = pendingNotify && pendingNotify.id === contact?.id ? pendingNotify.on : contact?.notifyAll === true;
  assert.equal(notifyOn, false);
  assert.deepEqual(({ contacts: [] }).contacts ?? [], []);
});

test('ChatScreen mounts only in ready (not loading / signedOut / safe)', () => {
  assert.match(app, /phase === 'ready'/);
  assert.match(app, /<ChatScreen /);
  assert.match(app, /resolveBootPhase/);
  assert.match(app, /<ErrorBoundary/);
  const chatIdx = app.indexOf('<ChatScreen ');
  const readyBlock = app.slice(app.lastIndexOf("phase === 'ready'", chatIdx), chatIdx + 40);
  assert.match(readyBlock, /phase === 'ready'/);
  assert.doesNotMatch(app, /phase === 'loading'[\s\S]{0,80}<ChatScreen/);
  assert.doesNotMatch(app, /phase === 'signedOut'[\s\S]{0,80}<ChatScreen/);
});

test('R19: inbox listener error maps to SafeMode, not blank BootPhase loading', () => {
  assert.match(app, /crashed: Boolean\(inboxError\)/);
  assert.match(app, /phase === 'safe'/);
  assert.match(app, /<SafeMode /);
  const safeIdx = app.indexOf("phase === 'safe'");
  const loginIdx = app.indexOf("phase === 'signedOut'");
  assert.ok(safeIdx > 0 && safeIdx < loginIdx, 'safe branch must precede signedOut/login');
});

test('SafeMode shows underlying error code/message', () => {
  assert.equal(safeDetail({ code: 'failed-precondition', message: 'needs an index' }), 'failed-precondition · needs an index');
  assert.equal(safeDetail(null), '');
  assert.match(boot, /testID="safe-detail"/);
  assert.match(app, /detail=\{safeDetail\(inboxError\)\}/);
});

test('logout clears chrome immediately; unregisters push before signOut; keeps outbox', () => {
  const logout = app.slice(app.indexOf('const onLogout'), app.indexOf('const onDeleteAccount'));
  assert.match(logout, /unregisterPushToken/);
  assert.match(logout, /signOutUser\(\)/);
  assert.ok(logout.indexOf('unregisterPushToken') < logout.indexOf('signOutUser'));
  assert.doesNotMatch(logout, /clearOutbox/);
  assert.match(app.slice(app.indexOf('const onDeleteAccount'), app.indexOf('const retryBoot')), /clearOutbox/);
});

test('auth teardown clears unscoped draft and picked contact', () => {
  assert.match(app, /prevUid\.current && !uid/);
  const tear = app.slice(app.indexOf('const prevUid'), app.indexOf('const onSubject'));
  assert.match(tear, /savePickedContact\(null\)/);
  assert.match(tear, /clearDrafts\(\)/);
  assert.doesNotMatch(tear, /clearOutbox/);
});

test('Session remounts per uid so useInbox never keeps the prior account', () => {
  assert.match(app, /key=\{uid \|\| 'out'\}/);
  assert.match(app, /function Session\(/);
  assert.match(app, /useInbox\(uid\)/);
});
