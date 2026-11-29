// End-to-end notification pipeline: real deviceApi + real cloudApi (Firestore REST transactions with
// updateTime preconditions, push outbox, outcome write-back) + the server cron tick. Expo is faked.
//
// Backend: an in-process Firestore REST fake by default. Set FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 to run
// the same scenarios against the real Firestore emulator. Never touches production.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi } from './cloudApi.js';

const JST = -540;
const wall = (y, mo, d, h, mi, s = 0, off = JST) => Date.UTC(y, mo - 1, d, h, mi, s) + off * 60000;
const ELTON_TOKEN = 'ExponentPushToken[eltoneltoneltonelton]';
const FRIEND_TOKEN = 'ExponentPushToken[friendfriendfriend]';
const EMU = process.env.FIRESTORE_EMULATOR_HOST;

// ---------------------------------------------------------------- clock
const realNow = Date.now;
let clock = realNow();
const setClock = (ms) => { clock = ms; };
Date.now = () => clock;
test.after(() => { Date.now = realNow; });

// ---------------------------------------------------------------- production guard
// Any request that escapes the injected fetch (e.g. code that ignores options) fails loudly instead of
// touching the production Firestore project or real Expo push.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const target = String(url);
  if (/firestore\.googleapis\.com|exp\.host|zen-message\.com/.test(target)) throw new Error(`blocked network call in test: ${target}`);
  return realFetch(url, init);
};
test.after(() => { globalThis.fetch = realFetch; });

// ---------------------------------------------------------------- fake Firestore (REST subset)
function fakeFirestore() {
  const docs = new Map(); let version = 0;
  return async (url, init = {}) => {
    await new Promise((r) => setImmediate(r)); // let concurrent transactions interleave
    const u = new URL(url);
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: new Map() });
    if (u.pathname.endsWith(':commit')) {
      const w = JSON.parse(init.body).writes[0];
      const cur = docs.get(w.update.name);
      const pre = w.currentDocument || {};
      if ((pre.exists === false && cur) || (pre.updateTime && (!cur || cur.updateTime !== pre.updateTime))) return reply(400, { error: { status: 'FAILED_PRECONDITION' } });
      version += 1;
      docs.set(w.update.name, { fields: w.update.fields, updateTime: `t${version}` });
      return reply(200, { writeResults: [{}] });
    }
    const name = decodeURIComponent(u.pathname.replace(/^\/v1\//, ''));
    const doc = docs.get(name);
    return doc ? reply(200, { name, ...doc }) : reply(404, { error: { status: 'NOT_FOUND' } });
  };
}

// ---------------------------------------------------------------- world: Firestore + fake Expo
function world(t) {
  const docId = `e2e-${t.name.replace(/[^a-z0-9]/gi, '').slice(0, 40)}-${realNow()}`;
  const firestoreFetch = EMU ? (...a) => realFetch(...a) : fakeFirestore();
  const expo = { sent: [], mode: 'ok' };
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://exp.host/')) {
      const messages = JSON.parse(init.body);
      if (expo.mode === 'down') return { ok: false, status: 503, json: async () => ({}) };
      expo.sent.push(...messages);
      return { ok: true, status: 200, json: async () => ({ data: messages.map((m) => (expo.mode === 'unregistered' ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: `tk-${expo.sent.length}` })) }) };
    }
    return firestoreFetch(url, init);
  };
  const options = { fetch: fetchImpl, pushEndpoint: 'https://exp.host/--/api/v2/push/send', ...(EMU ? { root: `http://${EMU}/v1`, project: 'demo-zen', apiKey: '', authorization: 'Bearer owner' } : {}) };
  const device = () => createCloudApi(docId, options); // each call = an independent phone / server instance
  return { expo, device };
}

/** Elton (JST, Focus, summary 23:05) and friend zjf, friends with each other, both with push tokens. */
async function setup(t, { mode = 'batched' } = {}) {
  const w = world(t);
  const eltonPhone = w.device(), friendPhone = w.device();
  const elton = await eltonPhone('/v1/session', { method: 'POST', body: { provider: 'apple', subject: 'elton-apple-sub' } });
  const friend = await friendPhone('/v1/session', { method: 'POST', body: { provider: 'apple', subject: 'zjf-apple-sub' } });
  const post = (api, token, path, body = {}, offsetMinutes) => api(path, { token, method: 'POST', body: offsetMinutes === undefined ? body : { ...body, offsetMinutes } });
  await post(eltonPhone, elton.token, '/v1/profile', { nickname: 'Elton' }, JST);
  await post(friendPhone, friend.token, '/v1/profile', { nickname: 'zjf' }, -480);
  await post(eltonPhone, elton.token, '/v1/push-token', { token: ELTON_TOKEN });
  await post(friendPhone, friend.token, '/v1/push-token', { token: FRIEND_TOKEN });
  await post(friendPhone, friend.token, '/v1/contacts', { code: elton.user.id }, -480);
  await post(eltonPhone, elton.token, '/v1/friend-request/accept', { contactId: friend.user.id }, JST);
  await post(eltonPhone, elton.token, '/v1/schedule', { dayHour: 23, dayMinute: 5 }, JST);
  if (mode === 'relaxed') await post(eltonPhone, elton.token, '/v1/mode', { mode: 'relaxed' }, JST);
  w.expo.sent.length = 0;
  const send = (body, intent = 'anytime', extra = {}) => post(friendPhone, friend.token, '/v1/messages', { contactId: elton.user.id, body, intent, ...extra }, -480);
  const tick = () => w.device().tick(Date.now());
  const toElton = () => w.expo.sent.filter((m) => m.to === ELTON_TOKEN);
  const eltonInbox = () => eltonPhone(`/v1/inbox?offset=${JST}`, { token: elton.token });
  return { ...w, eltonPhone, elton, friend, post, send, tick, toElton, eltonInbox };
}

test('Focus: zen at 22:59 JST, phone never opened → exactly one summary push at 23:05 JST, none before, none after', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 22, 59));
  await s.send('see you tomorrow');
  assert.equal(s.toElton().length, 0, 'zen must not push immediately in Focus');
  setClock(wall(2026, 11, 29, 23, 4, 59));
  await s.tick();
  assert.equal(s.toElton().length, 0, 'not before 23:05');
  setClock(wall(2026, 11, 29, 23, 5, 0));
  const r = await s.tick();
  assert.equal(r.released.length, 1);
  assert.equal(s.toElton().length, 1);
  assert.equal(s.toElton()[0].data.kind, 'digest');
  assert.equal(s.toElton()[0].body, 'zjf: see you tomorrow');
  assert.equal(s.toElton()[0].collapseId, 'zen-digest');
  for (const m of [6, 7]) { setClock(wall(2026, 11, 29, 23, m)); await s.tick(); }
  assert.equal(s.toElton().length, 1, 'idempotent: no duplicate on later ticks');
  const inbox = await s.eltonInbox();
  assert.equal(inbox.state.messages.find((m) => m.body === 'see you tomorrow').visible, true);
});

test('Focus: concurrent cron ticks at 23:05 JST still produce exactly one push (precondition write)', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 22, 0));
  await s.send('one');
  await s.send('two');
  setClock(wall(2026, 11, 29, 23, 5, 1));
  await Promise.all([s.tick(), s.tick(), s.tick()]);
  assert.equal(s.toElton().length, 1);
  assert.equal(s.toElton()[0].body, '2 messages · zjf');
});

test('Focus: phone opened and armed the local 23:05 notice → server reveals but sends no second push', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 20, 0));
  await s.send('hello');
  const inbox = await s.eltonInbox();
  const arm = inbox.effects.find((e) => e.type === 'schedule-digest');
  assert.equal(arm.at, wall(2026, 11, 29, 23, 5));
  await s.post(s.eltonPhone, s.elton.token, '/v1/effects/ack', { armedDigest: true, armedAt: arm.at, effects: inbox.effects });
  setClock(wall(2026, 11, 29, 23, 5));
  await s.tick();
  assert.equal(s.toElton().length, 0);
  assert.equal((await s.eltonInbox()).state.messages.every((m) => m.visible), true);
});

test('Focus: ack race — phone armed an older digest moment → server does NOT trust it and pushes', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 20, 0));
  await s.send('zen for tonight');
  const inbox = await s.eltonInbox();
  const armed = inbox.effects.find((e) => e.type === 'schedule-digest').at; // 23:05
  // Before the phone acks, a scheduled message for 21:00 makes the digest earlier.
  await s.send('at nine', 'scheduled', { releaseAt: wall(2026, 11, 29, 21, 0) });
  await s.post(s.eltonPhone, s.elton.token, '/v1/effects/ack', { armedDigest: true, armedAt: armed, effects: inbox.effects });
  const after = await s.eltonInbox();
  assert.equal(after.effects.some((e) => e.type === 'schedule-digest' && e.at === wall(2026, 11, 29, 21, 0)), true, 'newer arm instruction survives the ack');
  setClock(wall(2026, 11, 29, 21, 0));
  await s.tick();
  assert.equal(s.toElton().length, 1);
  assert.equal(s.toElton()[0].body, 'zjf: at nine');
});

test('Focus: urgent pushes immediately (sent by the sender phone right after commit)', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  await s.send('call me', 'realtime');
  assert.equal(s.toElton().length, 1);
  assert.equal(s.toElton()[0].data.kind, 'realtime');
  await s.tick();
  assert.equal(s.toElton().length, 1, 'outbox cleared after Expo accepted → scheduler does not resend');
});

test('Focus + "Get all notifications" on the friend → zen pushes immediately', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  await s.post(s.eltonPhone, s.elton.token, '/v1/notify-all', { contactId: s.friend.user.id, on: true }, JST);
  await s.send('zen but notify-all');
  assert.equal(s.toElton().length, 1);
});

test('Focus off ("notified by any message"): zen and scheduled push immediately', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t, { mode: 'relaxed' });
  await s.send('zen now');
  await s.send('scheduled now', 'scheduled', { releaseAt: wall(2026, 11, 29, 18, 0) });
  assert.deepEqual(s.toElton().map((m) => m.body), ['zen now', 'scheduled now']);
});

test('Expo down at send time → push stays in outbox → scheduler retries after 90 s exactly once', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t, { mode: 'relaxed' });
  s.expo.mode = 'down';
  await s.send('are you there?');
  assert.equal(s.toElton().length, 0);
  s.expo.mode = 'ok';
  setClock(wall(2026, 11, 29, 12, 0, 30));
  await s.tick();
  assert.equal(s.toElton().length, 0, 'inside the retry window the original sender owns the send');
  setClock(wall(2026, 11, 29, 12, 2));
  await s.tick();
  assert.equal(s.toElton().length, 1);
  setClock(wall(2026, 11, 29, 12, 5));
  await s.tick();
  assert.equal(s.toElton().length, 1);
});

test('Dead token (DeviceNotRegistered) → token cleared, notification falls back to in-app on next open', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t, { mode: 'relaxed' });
  s.expo.mode = 'unregistered';
  await s.send('ping');
  const inbox = await s.eltonInbox();
  assert.equal(inbox.effects.some((e) => e.type === 'present' && e.plan.body === 'ping'), true);
});

test('Timezone: a GET without ?offset (person lookup) no longer resets Elton to UTC', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  await s.eltonPhone(`/v1/person?code=${s.friend.user.id}`, { token: s.elton.token });
  setClock(wall(2026, 11, 29, 20, 0));
  await s.send('evening');
  const inbox = await s.eltonInbox();
  assert.equal(inbox.state.digest.at, wall(2026, 11, 29, 23, 5));
});

test('Account switch on the same phone: the token follows the signed-in account only', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  const other = s.device();
  const alt = await other('/v1/session', { method: 'POST', body: { provider: 'google', subject: 'elton-google-alt' } });
  await other('/v1/push-token', { token: alt.token, method: 'POST', body: { token: ELTON_TOKEN } });
  await s.send('to the old account', 'realtime');
  assert.equal(s.toElton().length, 0, 'old account no longer owns this phone');
});
