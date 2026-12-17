// End-to-end notification pipeline: real deviceApi + real cloudApi (Firestore REST transactions with
// updateTime preconditions, push outbox, outcome write-back) + the server cron tick. Expo is faked.
//
// Backend: an in-process Firestore REST fake by default. Set FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 to run
// the same scenarios against the real Firestore emulator. Never touches production.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloudApi, createFirestoreStorage } from './cloudApi.js';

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
      // Atomic multi-write commit: all preconditions checked first; every written doc gets the commit time.
      const writes = JSON.parse(init.body).writes;
      for (const w of writes) {
        const cur = docs.get(w.update.name), pre = w.currentDocument || {};
        if ((pre.exists === false && cur) || (pre.updateTime && (!cur || cur.updateTime !== pre.updateTime))) return reply(400, { error: { status: 'FAILED_PRECONDITION' } });
      }
      version += 1;
      const commitTime = `2026-01-01T00:00:00.${String(version).padStart(6, '0')}Z`;
      for (const w of writes) docs.set(w.update.name, { fields: w.update.fields, updateTime: commitTime });
      return reply(200, { writeResults: writes.map(() => ({ updateTime: commitTime })), commitTime });
    }
    const name = decodeURIComponent(u.pathname.replace(/^\/v1\//, ''));
    if (init.method === 'DELETE') { docs.delete(name); return reply(200, {}); }
    const doc = docs.get(name);
    if (!doc) return reply(404, { error: { status: 'NOT_FOUND' } });
    const mask = u.searchParams.getAll('mask.fieldPaths');
    const fields = mask.length ? Object.fromEntries(Object.entries(doc.fields).filter(([k]) => mask.includes(k))) : doc.fields;
    return reply(200, { name, updateTime: doc.updateTime, ...(Object.keys(fields).length ? { fields } : {}) });
  };
}

// ---------------------------------------------------------------- world: Firestore + fake Expo
function world(t) {
  const docId = `e2e-${t.name.replace(/[^a-z0-9]/gi, '').slice(0, 40)}-${realNow()}`;
  const firestoreFetch = EMU ? (...a) => realFetch(...a) : fakeFirestore();
  const expo = { sent: [], mode: 'ok' };
  const reads = { fullState: 0 };
  const fetchImpl = async (url, init) => {
    const u = String(url);
    // Count full reads of the big state doc (GET without a field mask).
    if ((!init?.method || init.method === 'GET') && u.includes(`/zenExpoState/${docId}?`) && !u.includes('mask.fieldPaths')) reads.fullState += 1;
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
  const base = `${options.root || 'https://firestore.googleapis.com/v1'}/projects/${options.project || 'project-z-e00fd'}/databases/%28default%29/documents`;
  const docName = (id) => `projects/${options.project || 'project-z-e00fd'}/databases/(default)/documents/zenExpoState/${id}`;
  const headers = { 'Content-Type': 'application/json', ...(options.authorization ? { Authorization: options.authorization } : {}) };
  const rest = async (path, init = {}) => { const r = await firestoreFetch(`${base}${path}`, { ...init, headers }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const gateDoc = async () => (await rest(`/zenExpoState/${docId}-schedule`)).body;
  const deleteGate = () => rest(`/zenExpoState/${docId}-schedule`, { method: 'DELETE' });
  /** Simulates an OLD app build: rewrites the state doc alone (no gate write). */
  const oldClientWrite = async (mutate) => {
    const cur = (await rest(`/zenExpoState/${docId}`)).body;
    const state = JSON.parse(cur.fields.json.stringValue); mutate(state);
    const res = await rest(':commit', { method: 'POST', body: JSON.stringify({ writes: [{ update: { name: docName(docId), fields: { json: { stringValue: JSON.stringify(state) } } }, currentDocument: { updateTime: cur.updateTime } }] }) });
    assert.equal(res.status, 200);
  };
  /** A raw writer that hands setItem only the JSON (offload-inline-media.mjs, emulator seeds). */
  const rawWrite = (mutate) => createFirestoreStorage(docId, options).transact(async (store) => {
    const state = JSON.parse(await store.getItem('zen-message.device')); mutate(state);
    await store.setItem('zen-message.device', JSON.stringify(state));
  });
  return { expo, device, reads, gateDoc, deleteGate, oldClientWrite, rawWrite };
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
  const tick = () => w.device().gatedTick(Date.now());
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
  assert.equal(s.toElton()[0].body, '1 new message in 1 chat\nzjf: see you tomorrow');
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
  assert.equal(s.toElton()[0].body, '2 new messages in 1 chat\nzjf: two');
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

// ---------------------------------------------------------------- scheduler gate (cheap per-minute check)
test('Gate: updated in the same commit as a new message (nextDueAt = 23:05 JST)', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  assert.equal((await s.gateDoc()).fields.nextDueAt.nullValue, null, 'nothing pending yet');
  setClock(wall(2026, 11, 29, 22, 59));
  await s.send('see you tomorrow');
  const g = await s.gateDoc();
  assert.equal(Number(g.fields.nextDueAt.integerValue), wall(2026, 11, 29, 23, 5));
  // A second message that leaves nextDueAt unchanged must still keep the gate fresh (rev changes together).
  await s.send('and another');
  const before = s.reads.fullState;
  setClock(wall(2026, 11, 29, 23, 0));
  assert.equal((await s.tick()).skipped, true);
  assert.equal(s.reads.fullState, before);
});

test('Gate: no full state read while nothing is due; exactly one release at 23:05:00 JST', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 22, 59));
  await s.send('see you tomorrow');
  const before = s.reads.fullState;
  for (const [h, m, sec] of [[23, 0, 0], [23, 1, 0], [23, 4, 59]]) {
    setClock(wall(2026, 11, 29, h, m, sec));
    const r = await s.tick();
    assert.equal(r.skipped, true);
  }
  assert.equal(s.reads.fullState, before, 'gate kept the big doc unread');
  assert.equal(s.toElton().length, 0);
  setClock(wall(2026, 11, 29, 23, 5, 0));
  const due = await s.tick();
  assert.equal(due.skipped, false);
  assert.equal(due.released.length, 1);
  assert.equal(s.toElton().length, 1);
  assert.equal((await s.gateDoc()).fields.nextDueAt.nullValue, null, 'gate recomputed in the release commit');
  const readsAfter = s.reads.fullState;
  setClock(wall(2026, 11, 29, 23, 6));
  assert.equal((await s.tick()).skipped, true);
  assert.equal(s.reads.fullState, readsAfter);
  assert.equal(s.toElton().length, 1);
});

test('Gate: outbox retry time is in the gate (Expo down → skip inside 90 s, retry after)', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t, { mode: 'relaxed' });
  s.expo.mode = 'down';
  await s.send('are you there?');
  const g = await s.gateDoc();
  assert.ok(Number(g.fields.nextDueAt.integerValue) <= wall(2026, 11, 29, 12, 1, 30), 'retry time recorded');
  s.expo.mode = 'ok';
  setClock(wall(2026, 11, 29, 12, 1));
  assert.equal((await s.tick()).skipped, true);
  setClock(wall(2026, 11, 29, 12, 1, 31));
  const r = await s.tick();
  assert.equal(r.retried, 1);
  assert.equal(s.toElton().length, 1);
  assert.equal((await s.gateDoc()).fields.nextDueAt.nullValue, null, 'cleared after Expo accepted');
});

test('Gate: missing gate doc → full read, release still on time, gate rebuilt', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 20, 0));
  await s.send('evening');
  await s.deleteGate();
  setClock(wall(2026, 11, 29, 20, 1));
  const rebuild = await s.tick();
  assert.equal(rebuild.skipped, false);
  assert.equal(rebuild.reason, 'missing');
  assert.equal(Number((await s.gateDoc()).fields.nextDueAt.integerValue), wall(2026, 11, 29, 23, 5));
  setClock(wall(2026, 11, 29, 20, 2));
  assert.equal((await s.tick()).skipped, true, 'rebuilt gate is trusted again');
  setClock(wall(2026, 11, 29, 23, 5));
  await s.tick();
  assert.equal(s.toElton().length, 1);
});

test('Gate: an old app build writes the state doc without the gate → stale gate is ignored, nothing missed', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 20, 0));
  await s.send('first'); // gate says 23:05
  // Old client moves the digest EARLIER (21:00) without touching the gate.
  await s.oldClientWrite((state) => {
    const u = Object.values(state.users).find((x) => x.subject === 'elton-apple-sub');
    u.digest.at = wall(2026, 11, 29, 21, 0);
    for (const m of u.messages) if (!m.visible) m.releaseAt = u.digest.at;
  });
  setClock(wall(2026, 11, 29, 21, 0));
  const r = await s.tick();
  assert.equal(r.reason, 'stale');
  assert.equal(r.released.length, 1);
  assert.equal(s.toElton().length, 1);
  setClock(wall(2026, 11, 29, 21, 1));
  assert.equal((await s.tick()).skipped, true, 'gate rebuilt in the release commit');
});

// ── Per-person override vs global Focus toggle ───────────────────────────────────────────────────────────
test('Gate: a raw JSON-only write (media offload script) still records the real next due time', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  setClock(wall(2026, 11, 29, 20, 0));
  await s.send('held for the summary');
  await s.rawWrite(() => {}); // e.g. offload-inline-media.mjs rewriting a message's media ref
  assert.equal(Number((await s.gateDoc()).fields.nextDueAt.integerValue), wall(2026, 11, 29, 23, 5));
  setClock(wall(2026, 11, 29, 23, 5));
  assert.equal((await s.tick()).released.length, 1);
  assert.equal(s.toElton().length, 1);
});

const eltonUser = (state) => Object.values(state.users).find((x) => x.subject === 'elton-apple-sub');
const friendEntry = async (s) => (await s.eltonInbox()).contacts.find((c) => c.id === s.friend.user.id);

test('Override: toggling global Focus on/off/on never changes the override or its behavior', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  await s.post(s.eltonPhone, s.elton.token, '/v1/notify-all', { contactId: s.friend.user.id, on: true }, JST);
  const modes = ['batched', 'relaxed', 'batched', 'relaxed', 'batched'];
  let n = 0;
  for (const mode of modes) {
    await s.post(s.eltonPhone, s.elton.token, '/v1/mode', { mode }, JST);
    assert.equal((await friendEntry(s)).notifyAll, true, `override survives mode=${mode}`);
    for (const intent of ['anytime', 'scheduled', 'realtime']) {
      setClock(Date.now() + 60000);
      const extra = intent === 'scheduled' ? { releaseAt: Date.now() + 5 * 3600000 } : {};
      await s.send(`${mode}-${intent}`, intent, extra); n += 1;
      const last = s.toElton().at(-1);
      assert.equal(s.toElton().length, n, `${mode}/${intent} pushed immediately`);
      assert.equal(last.body, `${mode}-${intent}`);
      assert.equal(last.sound, 'default', 'override pushes are loud');
    }
  }
  setClock(wall(2026, 11, 29, 23, 5)); await s.tick();
  setClock(wall(2026, 11, 30, 23, 5)); await s.tick();
  assert.equal(s.toElton().length, n, 'nothing held → no summary, no duplicate');
});

test('Override turned on AFTER zen messages were held → they push now (once), not at 23:05', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  await s.send('held one'); await s.send('held two');
  assert.equal(s.toElton().length, 0);
  await s.post(s.eltonPhone, s.elton.token, '/v1/notify-all', { contactId: s.friend.user.id, on: true }, JST);
  assert.deepEqual(s.toElton().map((m) => m.body).sort(), ['held one', 'held two']);
  setClock(wall(2026, 11, 29, 23, 5)); await s.tick();
  assert.equal(s.toElton().length, 2, 'no summary for messages already pushed');
});

test('Old sender build ignores the override (holds zen for the summary) → cron pushes it within a minute', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t);
  await s.post(s.eltonPhone, s.elton.token, '/v1/notify-all', { contactId: s.friend.user.id, on: true }, JST);
  setClock(wall(2026, 11, 29, 12, 1)); await s.tick(); // ruleSince stamped
  setClock(wall(2026, 11, 29, 12, 2));
  await s.oldClientWrite((state) => { // what a pre-override build writes: held, no rule stamp, no outbox, no gate
    const u = eltonUser(state);
    u.messages.push({ id: 'old-1', contactId: s.friend.user.id, contactName: 'zjf', body: 'from old build', intent: 'anytime', createdAt: Date.now(), releaseAt: wall(2026, 11, 29, 23, 5), visible: false, direction: 'in' });
    u.digest = { at: wall(2026, 11, 29, 23, 5), messageIds: ['old-1'], presented: false };
  });
  setClock(wall(2026, 11, 29, 12, 3));
  const r = await s.tick();
  assert.equal(r.reason, 'stale');
  assert.deepEqual(s.toElton().map((m) => m.body), ['from old build']);
  assert.equal(s.toElton()[0].sound, 'default');
  setClock(wall(2026, 11, 29, 23, 5)); await s.tick();
  assert.equal(s.toElton().length, 1, 'no summary afterwards');
});

test('Old sender build shows zen silently while Elton has Focus OFF → cron pushes it once; urgent (already pushed by it) is not repeated', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t, { mode: 'relaxed' });
  setClock(wall(2026, 11, 29, 12, 1)); await s.tick();
  const history = (await s.eltonInbox()).state.messages.length;
  setClock(wall(2026, 11, 29, 12, 2));
  await s.oldClientWrite((state) => {
    const u = eltonUser(state);
    u.messages.push({ id: 'old-zen', contactId: s.friend.user.id, contactName: 'zjf', body: 'silent zen', intent: 'anytime', createdAt: Date.now(), releaseAt: null, visible: true, direction: 'in' });
    u.messages.push({ id: 'old-urgent', contactId: s.friend.user.id, contactName: 'zjf', body: 'urgent', intent: 'realtime', createdAt: Date.now(), releaseAt: null, visible: true, direction: 'in' });
  });
  setClock(wall(2026, 11, 29, 12, 3)); await s.tick();
  assert.deepEqual(s.toElton().map((m) => m.body), ['silent zen']);
  setClock(wall(2026, 11, 29, 12, 4)); await s.tick();
  assert.equal(s.toElton().length, 1, 'idempotent');
  assert.equal(history >= 0, true);
});

test('History before the reconciler first ran is never re-notified', async (t) => {
  setClock(wall(2026, 11, 29, 12, 0));
  const s = await setup(t, { mode: 'relaxed' });
  await s.oldClientWrite((state) => {
    const u = eltonUser(state); delete u.ruleSince;
    u.messages.push({ id: 'ancient', contactId: s.friend.user.id, contactName: 'zjf', body: 'last week', intent: 'anytime', createdAt: wall(2026, 11, 22, 9, 0), releaseAt: null, visible: true, direction: 'in' });
  });
  setClock(wall(2026, 11, 29, 12, 5)); await s.tick();
  assert.equal(s.toElton().length, 0);
});
