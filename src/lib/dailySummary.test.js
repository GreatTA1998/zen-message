import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { routeMessage, runNotifyCron, settleUid } from './notify.js';
import { memoryDb } from './testing/memoryDb.js';

/**
 * Deterministic daily-summary test: injected clock (every call takes an explicit `now`), seeded in-memory Firestore,
 * and the Expo push call captured instead of sent. Elton's setup: Taipei (UTC+8), summary 09:30, Focus ON.
 */
const TAIPEI = -480, MIN = 60_000, TOKEN = 'ExponentPushToken[abcdefgh]';
const at = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m) + TAIPEI * MIN; // Dec <d> <h>:<m> Taipei
const settings = (patch = {}) => ({ mode: 'batched', dayHour: 9, dayMinute: 30, offsetMinutes: TAIPEI, onboarded: true, ...patch });
const EMPTY = { title: 'Daily summary', body: 'No new messages today' };

function fixture({ messages = {}, user = settings(), token = true, opened = null } = {}) {
  const seed = {
    'zenUsers/PPX': user, 'zenProfiles/GHV': { firstName: 'Wren' },
    'zenUsers/PPX/contacts/GHV': { status: 'active', notifyAll: false, ...(opened ? { readAt: opened } : {}) },
    ...(token ? { ['zenPushTokens/' + TOKEN]: { uid: 'PPX' } } : {}),
  };
  for (const [id, m] of Object.entries(messages)) seed['zenMessages/' + id] = { from: 'GHV', to: 'PPX', members: ['GHV', 'PPX'], intent: 'anytime', receiveBy: null, routedAt: null, ...m };
  const db = memoryDb(seed), pushes = [];
  const send = async (msgs) => { for (const m of msgs) pushes.push(structuredClone(m)); return { ok: true, sent: msgs.length, results: msgs.map(() => ({ status: 'ok' })) }; };
  return { db, pushes, send, tick: (now) => runNotifyCron({ db, now, send }) };
}
/** Run the minute cron from `from` to `to` inclusive; returns [{ at, push }] for every push captured. */
async function runMinutes(f, from, to) {
  const out = [];
  for (let now = from; now <= to; now += MIN) {
    const before = f.pushes.length;
    await f.tick(now);
    for (const push of f.pushes.slice(before)) out.push({ at: now, push });
  }
  return out;
}
/** What simctl push needs: the captured Expo message as an APNs payload (Expo keeps custom data under "body"). */
const apns = (m) => ({ aps: { alert: { title: m.title, body: m.body }, sound: m.sound || undefined }, body: m.data });
const dump = (name, m) => {
  if (!process.env.DAILY_SUMMARY_PAYLOAD_DIR) return;
  mkdirSync(process.env.DAILY_SUMMARY_PAYLOAD_DIR, { recursive: true });
  writeFileSync(process.env.DAILY_SUMMARY_PAYLOAD_DIR + '/' + name + '.json', JSON.stringify(m, null, 2));
  writeFileSync(process.env.DAILY_SUMMARY_PAYLOAD_DIR + '/' + name + '.apns', JSON.stringify(apns(m), null, 2));
};

test('a zen message that was opened still arrives in the 09:30 summary, exactly once, with the exact payload', async () => {
  const f = fixture({ messages: { z1: { body: 'dinner?', createdAt: at(13, 20) } }, opened: at(13, 21) });
  assert.equal((await routeMessage({ db: f.db, messageId: 'z1', callerUid: 'GHV', now: at(13, 20), send: f.send })).routed, true);
  assert.equal(f.db.docs.get('zenNotify/PPX').dueAt, at(14, 9, 30));
  const sent = await runMinutes(f, at(13, 20, 1), at(14, 23, 59)); // thread was opened at 21:00; cron keeps ticking
  assert.deepEqual(sent.map((s) => s.at), [at(14, 9, 30)]);
  assert.deepEqual(sent[0].push, {
    to: TOKEN, title: 'Daily summary', body: '1 new message in 1 chat\nWren: dinner?', sound: 'zen_chirp.wav', priority: 'high', interruptionLevel: 'active', channelId: 'zen-chirp',
    collapseId: 'zen-digest', threadId: 'zen-summary', data: { kind: 'digest', quiet: false, messageIds: ['z1'] },
  });
  dump('summary-with-messages', sent[0].push);
});

test('several opened zen messages are counted together in one summary', async () => {
  const f = fixture({ messages: { a: { body: 'one', createdAt: at(13, 10) }, b: { body: 'two', createdAt: at(13, 11) } }, opened: at(13, 12) });
  for (const id of ['a', 'b']) await routeMessage({ db: f.db, messageId: id, callerUid: 'GHV', now: at(13, 11, 30), send: f.send });
  const sent = await runMinutes(f, at(13, 12), at(14, 10));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].push.body, '2 new messages in 1 chat\nWren: two');
  assert.deepEqual(sent[0].push.data.messageIds.sort(), ['a', 'b']);
});

test('no messages: the summary still goes out ("No new messages today") once per day, never twice', async () => {
  const f = fixture();
  await settleUid({ db: f.db, uid: 'PPX', now: at(13, 12), send: f.send }); // app launch kicks settle; nothing queued
  assert.equal(f.db.docs.get('zenNotify/PPX').dueAt, at(14, 9, 30));
  const sent = await runMinutes(f, at(13, 12, 1), at(16, 9, 30));
  assert.deepEqual(sent.map((s) => s.at), [at(14, 9, 30), at(15, 9, 30), at(16, 9, 30)]);
  for (const { at: when, push } of sent) {
    assert.deepEqual(push, { to: TOKEN, ...EMPTY, sound: 'zen_chirp.wav', priority: 'high', interruptionLevel: 'active', channelId: 'zen-chirp', collapseId: 'zen-digest', threadId: 'zen-summary', data: { kind: 'digest', quiet: false, messageIds: [], at: when } });
  }
  dump('summary-empty', sent[0].push);
  assert.equal((await f.tick(at(16, 9, 30))).settled, 0, 're-running the same minute does nothing');
  assert.equal(f.pushes.length, 3);
});

test('message day then quiet day: one summary per day over 48h, each with the right content', async () => {
  const f = fixture({ messages: { z1: { body: 'hi', createdAt: at(13, 22) } } });
  await routeMessage({ db: f.db, messageId: 'z1', callerUid: 'GHV', now: at(13, 22), send: f.send });
  const sent = await runMinutes(f, at(13, 22, 1), at(15, 23, 59));
  assert.deepEqual(sent.map((s) => [s.at, s.push.body]), [[at(14, 9, 30), '1 new message in 1 chat\nWren: hi'], [at(15, 9, 30), EMPTY.body]]);
});

test('a late cron still sends the missed summary once', async () => {
  const f = fixture();
  await settleUid({ db: f.db, uid: 'PPX', now: at(13, 12), send: f.send });
  const sent = await runMinutes(f, at(14, 9), at(14, 12)); // cron was down 09:30-10:59
  assert.equal(sent.length, 1);
  assert.equal(sent[0].push.data.messageIds.length, 0);
});

test('Focus OFF has no summary, and a user with no registered phone parks nothing in the retry outbox', async () => {
  const off = fixture({ user: settings({ mode: 'relaxed' }) });
  await settleUid({ db: off.db, uid: 'PPX', now: at(13, 12), send: off.send });
  assert.deepEqual(await runMinutes(off, at(13, 12, 1), at(15, 10)), []);
  const none = fixture({ token: false });
  await settleUid({ db: none.db, uid: 'PPX', now: at(13, 12), send: none.send });
  assert.deepEqual(await runMinutes(none, at(13, 12, 1), at(15, 10)), []);
  assert.deepEqual(none.db.docs.get('zenNotify/PPX').pushOutbox, []);
});
