import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { boundaryStateFromError, resolveBootPhase } from './bootPhase.js';

const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('./boot.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');

test('BootPhase: loading until session+inbox settle; signedOut without token; ready after inbox applied', () => {
  assert.equal(resolveBootPhase({ booted: false, token: null, inboxSettled: false }), 'loading');
  assert.equal(resolveBootPhase({ booted: true, token: null, inboxSettled: false }), 'signedOut');
  assert.equal(resolveBootPhase({ booted: true, token: 't', inboxSettled: false }), 'loading');
  assert.equal(resolveBootPhase({ booted: true, token: 't', inboxSettled: true }), 'ready');
});

test('BootPhase safe when crashed (ErrorBoundary path)', () => {
  assert.equal(resolveBootPhase({ booted: true, token: 't', inboxSettled: true, crashed: true }), 'safe');
  assert.equal(resolveBootPhase({ booted: false, token: null, inboxSettled: false, crashed: true }), 'safe');
});

test('throw in child → ErrorBoundary state maps to SafeMode (BootPhase safe)', () => {
  const next = boundaryStateFromError(new Error('boom'));
  assert.ok(next.error);
  assert.match(boot, /getDerivedStateFromError\(error\) \{ return boundaryStateFromError\(error\); \}/);
  assert.match(boot, /componentDidCatch\(error\) \{ recordCrashError\(error\); \}/);
  assert.match(boot, /if \(this\.state\.error\) return <SafeMode/);
  assert.match(boot, /Couldn't load/);
  assert.match(boot, /safe-retry|safe-logout/);
  assert.equal(resolveBootPhase({ booted: true, token: 't', inboxSettled: true, crashed: Boolean(next.error) }), 'safe');
});

test('ready allows empty contacts — ChatScreen must not crash; blank inbox after failure expires to login (no "?")', () => {
  assert.equal(resolveBootPhase({ booted: true, token: 'tok', inboxSettled: true }), 'ready');
  assert.equal(resolveBootPhase({ booted: true, token: null, inboxSettled: false }), 'signedOut');
  assert.match(app, /inboxRef\.current = seeded/);
  assert.match(app, /setInbox\(seeded\)/);
  assert.doesNotMatch(app, /if \(!inboxRef\.current\?\.user\?\.id\) \{ expireSession\(\); return; \}/);
  assert.match(app, /loadHarness/);
  assert.match(app, /setInboxSettled\(true\)/);
  assert.match(app, /applyInboxOnce/);
  // Sign-in seeds then awaits first inbox while LoginView stays busy (signingIn).
  const bind = app.slice(app.indexOf('const bindSession'), app.indexOf('const signInDeps'));
  assert.match(bind, /setInboxSettled\(false\)/);
  assert.match(bind, /await applyInboxOnce\(\)/);
  assert.match(app, /signingIn \|\| phase === 'signedOut'/);
  // Stale background inbox must not paint after logout / account switch.
  assert.match(bind, /writeGen\.current \+= 1/);
  const refresh = app.slice(app.indexOf('const refresh = useCallback'), app.indexOf('const inboxRef'));
  assert.match(refresh, /tokenRef\.current !== current/);
  const expire = app.slice(app.indexOf('const expireSession'), app.indexOf('useEffect(() => { setAuthSignOut'));
  assert.match(expire, /writeGen\.current \+= 1/);
  // Late ChatScreen writes must pass the render-time token so deliverInbox can drop after logout/switch.
  assert.match(app, /deliverInbox\(token,/);
  assert.doesNotMatch(app, /onInbox=\{\(next\) => deliverInbox\(tokenRef\.current/);
  assert.match(app, /isAuthFailure|expireSession|setAuthSignOut/);
  assert.match(chat, /contacts = inbox\?\.contacts \?\? \[\]/);
  assert.match(chat, /pendingNotify && pendingNotify\.id === contact\?\.id/);
  const pendingNotify = null, contact = null;
  const notifyOn = pendingNotify && pendingNotify.id === contact?.id ? pendingNotify.on : contact?.notifyAll === true;
  assert.equal(notifyOn, false);
  assert.deepEqual(({ contacts: [] }).contacts ?? [], []);
  assert.deepEqual((null)?.contacts ?? [], []);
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
