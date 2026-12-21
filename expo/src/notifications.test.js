// Decision-logic tests for notifications: who / when / which mode, timezone + day-boundary edges.
// Pure functions only — no network, no production data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveDelivery } from './notifications/policy.js';
import { nextDaily } from './notifications/time.js';
import { applyPushOutcome, enqueuePushes, mergeEffects, OUTBOX_RETRY_AFTER_MS } from './notifications/outbox.js';
import { nextDueAt } from './notifications/gate.js';
const createState = () => ({ mode: 'batched', dayHour: 19, dayMinute: 0, contactId: null, messages: [], digest: null });
import { reduce } from './testing/reduce.js';
import { pushMessage, sendExpoPushes, ticketStatus } from './expoPush.js';

const JST = -540; // Date#getTimezoneOffset() in Asia/Tokyo
const PST = 480;
/** Epoch ms for a wall-clock time in a zone given as getTimezoneOffset minutes. */
const wall = (y, mo, d, h, mi, off = JST, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) + off * 60000;
const iso = (ms) => new Date(ms).toISOString();

// ---------------------------------------------------------------- decision table (policy)
const TABLE = [
  // mode,      intent,      notifyAll → path,        push,  loud
  ['batched', 'anytime', false, 'digest', false, false],
  ['batched', 'scheduled', false, 'digest', false, false],
  ['batched', 'realtime', false, 'immediate', true, false],
  ['batched', 'anytime', true, 'immediate', true, true],
  ['batched', 'scheduled', true, 'immediate', true, true],
  ['batched', 'realtime', true, 'immediate', true, true],
  ['relaxed', 'anytime', false, 'immediate', true, false],
  ['relaxed', 'scheduled', false, 'immediate', true, false],
  ['relaxed', 'realtime', false, 'immediate', true, false],
  ['relaxed', 'anytime', true, 'immediate', true, true],
  ['relaxed', 'scheduled', true, 'immediate', true, true],
  ['relaxed', 'realtime', true, 'immediate', true, true],
];
for (const [mode, intent, notifyAll, path, push, loud] of TABLE) {
  test(`policy: mode=${mode} intent=${intent} notifyAll=${notifyAll} → ${path}`, () => {
    const p = effectiveDelivery({ mode, intent, override: notifyAll ? 'all' : 'default' });
    assert.equal(p.path, path);
    assert.equal(p.path === 'immediate', push);
    assert.equal(p.loud, loud);
  });
}

test('every (mode × intent × notifyAll) combination notifies exactly one way: push now XOR digest', () => {
  for (const mode of ['batched', 'relaxed']) for (const intent of ['anytime', 'scheduled', 'realtime', 'urgent', 'timely']) for (const notifyAll of [false, true]) {
    const p = effectiveDelivery({ mode, intent, override: notifyAll ? 'all' : 'default' });
    assert.ok(p.path === 'immediate' || p.path === 'digest', `${mode}/${intent}/${notifyAll}`);
  }
});

// ---------------------------------------------------------------- reducer: one message → effects
const sendTo = (state, { id = 'm', intent = 'anytime', notifyAll = false, now, offsetMinutes = JST, releaseAt } = {}) =>
  reduce(state, { type: 'send', id, contactId: 'GHV', contactName: 'zjf', body: 'hi', intent, now, offsetMinutes, notifyAll, releaseAt });
const elton = (patch = {}) => ({ ...createState(), dayHour: 23, dayMinute: 5, ...patch });

test('Focus zen at 22:59 JST → held, digest armed for 23:05 JST the same day', () => {
  const r = sendTo(elton(), { now: wall(2026, 11, 29, 22, 59) });
  assert.equal(r.state.messages[0].visible, false);
  assert.equal(iso(r.state.digest.at), iso(wall(2026, 11, 29, 23, 5)));
  assert.deepEqual(r.effects.map((e) => e.type), ['schedule-digest']);
});

test('Focus zen at exactly 23:05:00 JST → next day (summary strictly after arrival, never in the past)', () => {
  const r = sendTo(elton(), { now: wall(2026, 11, 29, 23, 5) });
  assert.equal(iso(r.state.digest.at), iso(wall(2026, 11, 30, 23, 5)));
});

test('Focus zen at 23:06 JST → tomorrow 23:05 JST', () => {
  const r = sendTo(elton(), { now: wall(2026, 11, 29, 23, 6) });
  assert.equal(iso(r.state.digest.at), iso(wall(2026, 11, 30, 23, 5)));
});

test('Focus zen at 00:30 JST (still the previous UTC day) → 23:05 JST of the *JST* day', () => {
  const now = wall(2026, 11, 30, 0, 30); // = 2026-11-29T15:30Z
  assert.equal(new Date(now).getUTCDate(), 29);
  const r = sendTo(elton(), { now });
  assert.equal(iso(r.state.digest.at), iso(wall(2026, 11, 30, 23, 5))); // 2026-11-30T14:05Z
  assert.equal(iso(r.state.digest.at), '2026-11-30T14:05:00.000Z');
});

test('23:05 JST is 14:05 UTC: a UTC-zoned computation would be 9 hours off', () => {
  const at = nextDaily(new Date(wall(2026, 11, 29, 12, 0)), 23, 5, JST).getTime();
  assert.equal(iso(at), '2026-11-29T14:05:00.000Z');
  const wrong = nextDaily(new Date(wall(2026, 11, 29, 12, 0)), 23, 5, 0).getTime();
  assert.equal(iso(wrong), '2026-11-29T23:05:00.000Z'); // = 08:05 JST next morning
});

test('month and year boundaries in JST', () => {
  assert.equal(iso(nextDaily(new Date(wall(2026, 11, 30, 23, 30)), 23, 5, JST).getTime()), iso(wall(2026, 12, 1, 23, 5)));
  assert.equal(iso(nextDaily(new Date(wall(2026, 12, 31, 23, 30)), 23, 5, JST).getTime()), iso(wall(2027, 1, 1, 23, 5)));
});

test('Focus urgent → one immediate push; Focus zen with notifyAll → one loud immediate push', () => {
  const u = sendTo(elton(), { intent: 'realtime', now: wall(2026, 11, 29, 10, 0) });
  assert.deepEqual(u.effects.map((e) => e.type), ['present']);
  assert.equal(u.effects[0].plan.quiet, false);
  const o = sendTo(elton(), { intent: 'anytime', notifyAll: true, now: wall(2026, 11, 29, 10, 0) });
  assert.deepEqual(o.effects.map((e) => e.type), ['present']);
  assert.equal(o.state.messages[0].visible, true);
});

test('Focus off: zen and scheduled both push immediately, never create a digest', () => {
  for (const intent of ['anytime', 'scheduled']) {
    const r = sendTo(elton({ mode: 'relaxed' }), { intent, now: wall(2026, 11, 29, 10, 0), releaseAt: wall(2026, 11, 29, 18, 0) });
    assert.deepEqual(r.effects.map((e) => e.type), ['present'], intent);
    assert.equal(r.state.digest, null);
  }
});

test('Focus receive-by → digest at the sender-chosen deadline T, independent of the summary time', () => {
  const r = sendTo(elton(), { intent: 'scheduled', now: wall(2026, 11, 29, 10, 0), releaseAt: wall(2026, 11, 29, 18, 0) });
  assert.equal(iso(r.state.digest.at), iso(wall(2026, 11, 29, 18, 0)));
  assert.equal(r.state.messages[0].visible, true);
  assert.equal(r.state.notify[0].status, 'pending');
});

// ---------------------------------------------------------------- receive-by partitions (P1–P4 + social/override/focus)
test('P1: T before summary → notify at T, not at summary', () => {
  const T = wall(2026, 11, 29, 18, 0); // before 23:05 summary
  const held = sendTo(elton(), { intent: 'scheduled', now: wall(2026, 11, 29, 10, 0), releaseAt: T }).state;
  assert.equal(iso(held.digest.at), iso(T));
  const early = reduce(held, { type: 'release', now: wall(2026, 11, 29, 17, 59) });
  assert.deepEqual(early.effects, []);
  const atT = reduce(held, { type: 'release', now: T });
  assert.deepEqual(atT.effects.map((e) => e.type), ['present']);
  assert.equal(atT.state.notify[0].status, 'notified');
  assert.equal(atT.state.digest.presented, true);
});

test('P2: summary before T → summary mentions message, no ping at T', () => {
  const summary = wall(2026, 11, 29, 23, 5);
  const T = wall(2026, 11, 30, 12, 0); // after summary
  const zen = sendTo(elton(), { id: 'z', intent: 'anytime', now: wall(2026, 11, 29, 10, 0) }).state;
  const both = sendTo(zen, { id: 'rb', intent: 'scheduled', now: wall(2026, 11, 29, 11, 0), releaseAt: T }).state;
  assert.equal(iso(both.digest.at), iso(summary)); // earliest pending is zen
  const wave = reduce(both, { type: 'release', now: summary });
  assert.deepEqual(wave.effects.map((e) => e.type), ['present']);
  assert.ok(wave.effects[0].plan.data.messageIds.includes('rb'));
  assert.equal(wave.state.notify.find((i) => i.messageId === 'rb').status, 'satisfied');
  assert.equal(wave.state.notify.find((i) => i.messageId === 'rb').reason, 'summary');
  assert.equal(wave.state.notify.find((i) => i.messageId === 'z').status, 'notified');
  const later = reduce(wave.state, { type: 'release', now: T });
  assert.deepEqual(later.effects, []);
});

test('P3: open thread before T → notification cancelled', () => {
  const T = wall(2026, 11, 29, 18, 0);
  const held = sendTo(elton(), { intent: 'scheduled', now: wall(2026, 11, 29, 10, 0), releaseAt: T }).state;
  const seen = reduce(held, { type: 'seen', contactId: 'GHV' });
  assert.equal(seen.state.notify[0].status, 'satisfied');
  assert.equal(seen.state.notify[0].reason, 'seen');
  assert.equal(seen.state.digest, null);
  const atT = reduce(seen.state, { type: 'release', now: T });
  assert.deepEqual(atT.effects, []);
});

test('P4: composer copy / alias — receiveBy normalizes to scheduled wire id', () => {
  const r = sendTo(elton(), { intent: 'receiveBy', now: wall(2026, 11, 29, 10, 0), releaseAt: wall(2026, 11, 29, 18, 0) });
  assert.equal(r.state.messages[0].intent, 'scheduled');
  assert.equal(r.state.messages[0].visible, true);
});

test('receive-by + social mode: Focus OFF pushes now, no pending notify', () => {
  const r = sendTo(elton({ mode: 'relaxed' }), { intent: 'scheduled', now: wall(2026, 11, 29, 10, 0), releaseAt: wall(2026, 11, 29, 18, 0) });
  assert.deepEqual(r.effects.map((e) => e.type), ['present']);
  assert.equal(r.state.digest, null);
  assert.ok(!(r.state.notify || []).some((i) => i.status === 'pending'));
});

test('receive-by + notifyAll: loud immediate, no digest', () => {
  const r = sendTo(elton(), { intent: 'scheduled', notifyAll: true, now: wall(2026, 11, 29, 10, 0), releaseAt: wall(2026, 11, 29, 18, 0) });
  assert.deepEqual(r.effects.map((e) => e.type), ['present']);
  assert.equal(r.effects[0].plan.quiet, false);
  assert.equal(r.state.messages[0].visible, true);
  assert.equal(r.state.digest, null);
});

test('receive-by + Focus ON flip to OFF cancels pending', () => {
  const held = sendTo(elton(), { intent: 'scheduled', now: wall(2026, 11, 29, 10, 0), releaseAt: wall(2026, 11, 29, 18, 0) }).state;
  const social = reduce(held, { type: 'set-mode', mode: 'relaxed' });
  assert.equal(social.state.notify[0].status, 'satisfied');
  assert.equal(social.state.notify[0].reason, 'social');
  assert.equal(social.state.digest, null);
  assert.deepEqual(social.effects, [{ type: 'cancel-digest' }]);
});

test('release is a no-op before 23:05 JST and fires exactly once at/after it', () => {
  const held = sendTo(elton(), { now: wall(2026, 11, 29, 22, 59) }).state;
  assert.deepEqual(reduce(held, { type: 'release', now: wall(2026, 11, 29, 23, 4, JST, 59) }).effects, []);
  const fired = reduce(held, { type: 'release', now: wall(2026, 11, 29, 23, 5) });
  assert.deepEqual(fired.effects.map((e) => e.type), ['present']);
  assert.equal(fired.effects[0].plan.data.kind, 'digest');
  assert.equal(fired.state.messages[0].visible, true);
  assert.equal(fired.state.digest.presented, true);
  const again = reduce(fired.state, { type: 'release', now: wall(2026, 11, 29, 23, 6) });
  assert.equal(again.state, fired.state);
  assert.deepEqual(again.effects, []);
});

test('a late scheduler (e.g. 07:00 next morning) still releases once — late, never missed', () => {
  const held = sendTo(elton(), { now: wall(2026, 11, 29, 22, 59) }).state;
  const late = reduce(held, { type: 'release', now: wall(2026, 11, 30, 7, 0) });
  assert.deepEqual(late.effects.map((e) => e.type), ['present']);
});

// ---------------------------------------------------------------- timezone changes
test('rezone: travel JST → PST re-anchors held zen to 23:05 PST', () => {
  const held = sendTo(elton(), { now: wall(2026, 11, 29, 20, 0) }).state; // 11:00Z
  const moved = reduce(held, { type: 'rezone', offsetMinutes: PST });
  assert.equal(iso(moved.state.messages[0].releaseAt), iso(wall(2026, 11, 29, 23, 5, PST))); // created 03:00 PST → 23:05 PST same day = 2026-11-30T07:05Z
  assert.deepEqual(moved.effects.map((e) => e.type), ['schedule-digest']);
});

test('rezone is idempotent and a no-op for the same zone', () => {
  const held = sendTo(elton(), { now: wall(2026, 11, 29, 20, 0) }).state;
  const same = reduce(held, { type: 'rezone', offsetMinutes: JST });
  assert.equal(same.state, held);
  const once = reduce(held, { type: 'rezone', offsetMinutes: PST }).state;
  assert.equal(reduce(once, { type: 'rezone', offsetMinutes: PST }).state, once);
});

test('rezone repairs a summary that was computed while the stored zone was wrongly UTC', () => {
  const wrong = sendTo(elton(), { now: wall(2026, 11, 29, 20, 0), offsetMinutes: 0 }).state;
  assert.equal(iso(wrong.digest.at), iso(wall(2026, 11, 29, 23, 5, 0))); // 08:05 JST next day
  const fixed = reduce(wrong, { type: 'rezone', offsetMinutes: JST }).state;
  assert.equal(iso(fixed.digest.at), iso(wall(2026, 11, 29, 23, 5)));
});

// ---------------------------------------------------------------- effect queue + outbox
test('mergeEffects keeps un-acked work: newest digest instruction wins, presents accumulate', () => {
  const s1 = { type: 'schedule-digest', at: 1, plan: {} };
  const s2 = { type: 'schedule-digest', at: 2, plan: {} };
  const p = (id) => ({ type: 'present', plan: { data: { kind: 'realtime', messageIds: [id] } } });
  assert.deepEqual(mergeEffects([s1, p('a')], [p('b')]), [s1, p('a'), p('b')]);
  assert.deepEqual(mergeEffects([s1, p('a')], [s2]), [p('a'), s2]);
  assert.deepEqual(mergeEffects([p('a')], [p('a')]), [p('a')]);
  assert.deepEqual(mergeEffects([s1], [{ type: 'cancel-digest' }]), [{ type: 'cancel-digest' }]);
});

test('enqueuePushes: only with a token, one entry per message id (idempotent)', () => {
  const plan = { title: 'zjf', body: 'hi', quiet: false, data: { kind: 'realtime', quiet: false, messageIds: ['m1'] } };
  const noToken = { id: 'PPX', pushToken: null };
  assert.deepEqual(enqueuePushes(noToken, [{ type: 'present', plan }], 1).added, []);
  const first = enqueuePushes({ id: 'PPX', pushToken: 'ExponentPushToken[abcdefghij]' }, [{ type: 'present', plan }], 1);
  assert.equal(first.added.length, 1);
  const again = enqueuePushes(first.user, [{ type: 'present', plan }], 2);
  assert.equal(again.added.length, 0);
  assert.equal(again.user.pushOutbox.length, 1);
});

test('applyPushOutcome: ok clears, transient keeps (bounded), unregistered drops token and falls back in-app', () => {
  const plan = (id) => ({ title: 't', body: 'b', quiet: false, data: { kind: 'realtime', quiet: false, messageIds: [id] } });
  const tok = 'ExponentPushToken[abcdefghij]';
  const user = { id: 'PPX', pushToken: tok, pendingEffects: [], pushOutbox: [{ id: 'msg-a', plan: plan('a'), createdAt: 0, attempts: 0 }, { id: 'msg-b', plan: plan('b'), createdAt: 0, attempts: 0 }] };
  const once = applyPushOutcome(user, [{ userId: 'PPX', outboxId: 'msg-a', status: 'ok', to: tok }, { userId: 'PPX', outboxId: 'msg-b', status: 'retry', to: tok }], 5);
  assert.deepEqual(once.pushOutbox.map((x) => [x.id, x.attempts]), [['msg-b', 1]]);
  const dead = applyPushOutcome(once, [{ userId: 'PPX', outboxId: 'msg-b', status: 'unregistered', to: tok }], 6);
  assert.equal(dead.pushToken, null);
  assert.deepEqual(dead.pushOutbox, []);
  assert.equal(dead.pendingEffects[0].type, 'present');
  assert.equal(applyPushOutcome(dead, [{ userId: 'PPX', outboxId: 'gone', status: 'ok' }], 7), dead, 'untouched → same object');
});

test('Expo ticket classification and transport failures never throw', async () => {
  assert.equal(ticketStatus({ status: 'ok', id: 'x' }), 'ok');
  assert.equal(ticketStatus({ status: 'error', details: { error: 'DeviceNotRegistered' } }), 'unregistered');
  assert.equal(ticketStatus({ status: 'error', details: { error: 'MessageRateExceeded' } }), 'retry');
  const msg = pushMessage('ExponentPushToken[abcdefghij]', { title: 't', body: 'b', quiet: false, data: { kind: 'digest', quiet: false, messageIds: ['a'] } });
  assert.equal(msg.collapseId, 'zen-digest');
  const down = await sendExpoPushes([msg], async () => { throw new Error('offline'); }, 'https://x');
  assert.deepEqual(down.results.map((r) => r.status), ['retry']);
  const http500 = await sendExpoPushes([msg], async () => ({ ok: false, status: 500, json: async () => ({}) }), 'https://x');
  assert.deepEqual(http500.results.map((r) => r.status), ['retry']);
  const mixed = await sendExpoPushes([msg, msg], async () => ({ ok: true, status: 200, json: async () => ({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] }) }), 'https://x');
  assert.deepEqual(mixed.results.map((r) => r.status), ['ok', 'unregistered']);
  const hung = await sendExpoPushes([msg], () => new Promise(() => {}), 'https://x', 20);
  assert.equal(hung.results[0].error, 'push_timeout');
});

test('nextDueAt: earliest unpresented digest or outbox retry; null when idle; ignores tokenless outbox', async () => {
  assert.equal(nextDueAt({ users: {} }, 0), null);
  const state = { users: {
    A: { digest: { at: 500, presented: false }, pushToken: 'ExponentPushToken[abcdefghij]', pushOutbox: [] },
    B: { digest: { at: 100, presented: true }, pushToken: 'ExponentPushToken[abcdefghij]', pushOutbox: [{ createdAt: 10, attempts: 0 }] },
    C: { digest: null, pushToken: null, pushOutbox: [{ createdAt: 0 }] },
  } };
  assert.equal(nextDueAt(state, 0), Math.min(500, 10 + OUTBOX_RETRY_AFTER_MS));
  state.users.B.pushOutbox = [];
  assert.equal(nextDueAt(state, 0), 500);
});

test('opening a thread keeps zen in the summary (only receive-by is satisfied by seeing it)', () => {
  const held = sendTo(elton(), { intent: 'anytime', now: wall(2026, 11, 29, 10, 0) }).state;
  const seen = reduce(held, { type: 'seen', contactId: 'GHV' }).state;
  assert.equal(seen.notify[0].status, 'pending');
  assert.equal(iso(seen.digest.at), iso(wall(2026, 11, 29, 23, 5)));
});

test('dailySummary: an empty queue still schedules the next summary, and releasing it rolls to tomorrow', async () => {
  const { holdDigest, release } = await import('./notifications/schedule.js');
  const now = wall(2026, 11, 29, 10, 0), state = { ...elton(), dailySummary: true, offsetMinutes: JST, notify: [], messages: [] };
  assert.equal(holdDigest({ ...state, dailySummary: false }, now).state.digest, null);
  const held = holdDigest(state, now).state;
  assert.deepEqual(held.digest, { at: wall(2026, 11, 29, 23, 5), messageIds: [], presented: false, summary: true });
  const fired = release(held, wall(2026, 11, 29, 23, 5));
  assert.equal(fired.effects[0].plan.body, 'No new messages today');
  assert.equal(fired.state.digest.at, wall(2026, 11, 30, 23, 5));
  assert.equal(release(fired.state, wall(2026, 11, 29, 23, 6)).effects.length, 0);
  assert.equal(holdDigest({ ...state, mode: 'relaxed' }, now).state.digest, null);
});

test('audible pushes carry the bundled zen_chirp.wav on the zen-chirp Android channel; quiet pushes stay silent on zen-quiet', () => {
  const loud = pushMessage('ExponentPushToken[abcdefghij]', { title: 't', body: 'b', quiet: false, data: { kind: 'realtime', quiet: false, messageIds: ['m1'] } });
  assert.equal(loud.sound, 'zen_chirp.wav');
  assert.equal(loud.channelId, 'zen-chirp');
  const digest = pushMessage('ExponentPushToken[abcdefghij]', { title: 't', body: 'b', quiet: false, data: { kind: 'digest', quiet: false, messageIds: ['a'] } });
  assert.equal(digest.sound, 'zen_chirp.wav');
  assert.equal(digest.channelId, 'zen-chirp');
  const quiet = pushMessage('ExponentPushToken[abcdefghij]', { title: 't', body: 'b', quiet: true, data: { kind: 'timely', quiet: true, messageIds: ['q'] } });
  assert.equal(quiet.sound, null);
  assert.equal(quiet.channelId, 'zen-quiet');
});

test('zen_chirp.wav is bundled by the expo-notifications plugin and Android creates the zen-chirp channel with it', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  const plugin = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-notifications');
  assert.deepEqual(plugin[1].sounds, ['./assets/sounds/zen_chirp.wav']);
  assert.ok(existsSync(new URL('../assets/sounds/zen_chirp.wav', import.meta.url)));
  assert.match('zen_chirp', /^[a-z0-9_]+$/, 'Android res/raw names allow only lowercase, digits, underscore');
  const notify = readFileSync(new URL('./notify.js', import.meta.url), 'utf8');
  assert.match(notify, /setNotificationChannelAsync\('zen-chirp', \{[^}]*sound: 'zen_chirp\.wav'/);
});
