import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeviceApi } from './deviceApi.js';
import { memoryStorage } from './testing/memoryStorage.js';
import { buildMessage, messageMedia } from './delivery.js';
import { isMediaRef, mediaIdFor } from './mediaRef.js';
import { FIRESTORE_STRING_LIMIT, utf8Bytes } from './timeout.js';
import { createOutbox } from './outbox.js';

const drawing = (n, ch = 'Q') => `data:image/png;base64,${ch.repeat(n - (n % 4))}`;

async function friends(storage, options) {
  const a = createDeviceApi(storage, (n) => new Uint8Array(n).fill(4), options);
  const b = createDeviceApi(storage, (n) => new Uint8Array(n).fill(5), options);
  const ada = await a('/v1/session', { method: 'POST', body: { provider: 'apple', subject: 'apple-ada-1' } });
  const gus = await b('/v1/session', { method: 'POST', body: { provider: 'google', subject: 'google-gus-1' } });
  await a('/v1/profile', { token: ada.token, method: 'POST', body: { nickname: 'Ada' } });
  await b('/v1/profile', { token: gus.token, method: 'POST', body: { nickname: 'Gus' } });
  await a('/v1/contacts', { token: ada.token, method: 'POST', body: { code: gus.user.id } });
  await b('/v1/friend-request/accept', { token: gus.token, method: 'POST', body: { contactId: ada.user.id } });
  return { a, b, ada, gus };
}

test('a drawing goes to media storage; the shared state keeps only a short ref', async () => {
  const storage = memoryStorage();
  const { a, b, ada, gus } = await friends(storage);
  const before = (await storage.getItem('zen-message.device')).length;
  const big = drawing(170458);
  await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'local-1-abc', contactId: gus.user.id, body: '', sticker: big, intent: 'realtime' } });
  const after = (await storage.getItem('zen-message.device')).length;
  assert.ok(after - before < 2000, `state grew by ${after - before} bytes`);
  assert.equal((await storage.getItem('zen-message.device')).includes('data:image'), false);
  const inbox = await b('/v1/inbox?offset=0', { token: gus.token });
  const got = inbox.state.messages.find((m) => m.id === 'local-1-abc');
  assert.ok(isMediaRef(got.sticker));
  assert.equal(await b.media(got.sticker), big);
  const mine = (await a('/v1/inbox?offset=0', { token: ada.token })).state.messages.find((m) => m.id === 'local-1-abc');
  assert.equal(mine.sticker, got.sticker);
});

test('retrying the same message overwrites one media object and delivers once', async () => {
  const puts = [];
  const base = memoryStorage();
  const storage = { ...base, async putMedia(id, data) { puts.push(id); return base.putMedia(id, data); } };
  const { a, b, ada, gus } = await friends(storage);
  const body = { clientId: 'local-2-xyz', contactId: gus.user.id, body: '', sticker: drawing(5000), intent: 'realtime' };
  await a('/v1/messages', { token: ada.token, method: 'POST', body });
  await a('/v1/messages', { token: ada.token, method: 'POST', body });
  assert.deepEqual(puts, [mediaIdFor('local-2-xyz', 'sticker'), mediaIdFor('local-2-xyz', 'sticker')]);
  const inbox = await b('/v1/inbox?offset=0', { token: gus.token });
  assert.equal(inbox.state.messages.filter((m) => m.id === 'local-2-xyz').length, 1);
});

test('photos are offloaded too, and legacy inline media still reads back', async () => {
  const storage = memoryStorage();
  const { a, b, ada, gus } = await friends(storage);
  const photo = `data:image/jpeg;base64,${'P'.repeat(3000)}`;
  await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'p1', contactId: gus.user.id, body: 'look', photo, intent: 'realtime' } });
  const got = (await b('/v1/inbox?offset=0', { token: gus.token })).state.messages.find((m) => m.id === 'p1');
  assert.ok(isMediaRef(got.photo));
  assert.equal(await b.media(got.photo), photo);
  assert.equal(await b.media(photo), photo);
});

test('if the upload fails (Storage not set up / no auth) the message falls back to inline', async () => {
  const base = memoryStorage();
  const storage = { ...base, async putMedia() { const e = new Error('storage_412'); e.status = 412; throw e; } };
  const { a, b, ada, gus } = await friends(storage);
  const small = drawing(400);
  await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'fb1', contactId: gus.user.id, body: '', sticker: small, intent: 'realtime' } });
  const got = (await b('/v1/inbox?offset=0', { token: gus.token })).state.messages.find((m) => m.id === 'fb1');
  assert.equal(got.sticker, small);
});

test('without media storage the old inline path still works', async () => {
  const base = memoryStorage();
  const storage = { getItem: base.getItem, setItem: base.setItem };
  const { a, b, ada, gus } = await friends(storage);
  const small = drawing(100);
  await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'i1', contactId: gus.user.id, body: '', sticker: small, intent: 'realtime' } });
  const got = (await b('/v1/inbox?offset=0', { token: gus.token })).state.messages.find((m) => m.id === 'i1');
  assert.equal(got.sticker, small);
});

test('an oversized drawing is rejected as message_invalid (permanent) and never uploaded', async () => {
  const puts = [];
  const base = memoryStorage();
  const storage = { ...base, async putMedia(id) { puts.push(id); } };
  const { a, ada, gus } = await friends(storage);
  await assert.rejects(a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'huge', contactId: gus.user.id, body: '', sticker: drawing(900004), intent: 'realtime' } }), (e) => e.code === 'message_invalid');
  assert.deepEqual(puts, []);
});

test('media refs validate strictly', () => {
  assert.equal(messageMedia('zen-media:media/uid123/abc-s.png'), 'zen-media:media/uid123/abc-s.png');
  assert.equal(messageMedia('zen-media:abc-s'), null);
  assert.equal(messageMedia('zen-media:media/../x/abc.png'), null);
  assert.equal(messageMedia('zen-media:media/u/abc.svg'), null);
  assert.equal(messageMedia('https://evil.example/x.png'), null);
  // sanitize() was dead code (removed on fix/notifications); buildMessage is the live validation path.
  const msg = buildMessage({ id: 'm', contactId: 'ABC', contactName: 'A', body: '', sticker: 'zen-media:media/u1/m-s.png', intent: 'realtime' }, 1, { visible: true });
  assert.equal(msg.sticker, 'zen-media:media/u1/m-s.png');
  assert.equal(buildMessage({ id: 'm', contactId: 'ABC', contactName: 'A', body: '', sticker: 'zen-media:media/../x/m.png', intent: 'realtime' }, 1, {}), null);
});

test('a drawing sent as a Storage ref still notifies as "Drawing" (the push never carries media)', async () => {
  const storage = memoryStorage();
  const { a, b, ada, gus } = await friends(storage);
  await b('/v1/mode', { token: gus.token, method: 'POST', body: { mode: 'relaxed' } });
  await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'n1', contactId: gus.user.id, body: '', sticker: drawing(5000), intent: 'anytime' } });
  const raw = await storage.getItem('zen-message.device');
  const gusState = Object.values(JSON.parse(raw).users).find((u) => u.id === gus.user.id);
  const presents = (gusState.pendingEffects || []).filter((e) => e.type === 'present');
  assert.equal(presents.length, 1);
  assert.equal(presents[0].plan.body, 'Drawing');
  assert.equal(raw.includes('data:image'), false);
  assert.ok(isMediaRef(gusState.messages.find((m) => m.id === 'n1').sticker));
});

async function fillState(storage, headroom) {
  const raw = JSON.parse(await storage.getItem('zen-message.device'));
  raw.filler = '';
  const base = utf8Bytes(JSON.stringify(raw));
  raw.filler = 'x'.repeat(Math.max(0, FIRESTORE_STRING_LIMIT - headroom - base));
  const json = JSON.stringify(raw);
  if (utf8Bytes(json) > FIRESTORE_STRING_LIMIT - headroom) raw.filler = raw.filler.slice(0, raw.filler.length - (utf8Bytes(json) - (FIRESTORE_STRING_LIMIT - headroom)));
  await storage.setItem('zen-message.device', JSON.stringify(raw));
  return utf8Bytes(JSON.stringify(raw));
}

function failingPut(base, putMedia) {
  return { ...base, getItem: base.getItem, setItem: base.setItem, putMedia, getMedia: base.getMedia };
}

const item = (id, extra = {}) => ({ id, contactId: 'x', contactName: 'x', body: extra.body ?? '', photo: null, sticker: extra.sticker ?? null, intent: 'realtime', createdAt: 1, visible: true, releaseAt: null, direction: 'out', ...extra });
const memoryMedia = () => { const map = new Map(); return { put: async (id, media) => map.set(id, media), get: async (id) => map.get(id) || null, remove: async (id) => map.delete(id) }; };
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test('if Storage returns 412, an inline drawing that would blow the 1 MiB doc is rejected and later text still sends', async () => {
  const base = memoryStorage();
  const storage = failingPut(base, async () => { const e = new Error('storage_412'); e.status = 412; e.code = 'storage_412'; throw e; });
  const { a, ada, gus } = await friends(storage);
  await fillState(storage, 3000);
  const big = drawing(20000);
  await assert.rejects(a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'too-big', contactId: gus.user.id, body: '', sticker: big, intent: 'realtime' } }), (e) => e.code === 'message_invalid');
  const sent = [];
  const box = createOutbox({
    load: async () => [], save: async () => {}, media: memoryMedia(),
    send: async (row) => { await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: row.id, contactId: gus.user.id, body: row.body, photo: row.photo, sticker: row.sticker, intent: 'realtime' } }); sent.push(row.id); },
  });
  await box.enqueue(item('too-big', { sticker: big, body: '' }));
  await box.enqueue(item('text', { body: 'hello after drawing' }));
  await tick();
  assert.deepEqual(sent, ['text']);
  assert.deepEqual(box.snapshot().map((r) => [r.id, r.failed, r.rejected]), [['too-big', true, true]]);
  const raw = await storage.getItem('zen-message.device');
  assert.equal(raw.includes(big), false);
  assert.ok(utf8Bytes(raw) <= FIRESTORE_STRING_LIMIT);
});

test('a hung Storage put times out; a small drawing still sends inline', async () => {
  const base = memoryStorage();
  const storage = failingPut(base, () => new Promise(() => {}));
  const { a, b, ada, gus } = await friends(storage, { mediaTimeoutMs: 20 });
  const small = drawing(400);
  const t0 = Date.now();
  await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: 'hang-small', contactId: gus.user.id, body: '', sticker: small, intent: 'realtime' } });
  assert.ok(Date.now() - t0 < 500);
  const got = (await b('/v1/inbox?offset=0', { token: gus.token })).state.messages.find((m) => m.id === 'hang-small');
  assert.equal(got.sticker, small);
});

test('a hung Storage put times out; an oversized inline is rejected and later text still sends', async () => {
  const base = memoryStorage();
  const storage = failingPut(base, () => new Promise(() => {}));
  const { a, ada, gus } = await friends(storage, { mediaTimeoutMs: 20 });
  await fillState(storage, 3000);
  const big = drawing(20000);
  const sent = [];
  const box = createOutbox({
    load: async () => [], save: async () => {}, media: memoryMedia(), timeoutMs: 400,
    send: async (row) => { await a('/v1/messages', { token: ada.token, method: 'POST', body: { clientId: row.id, contactId: gus.user.id, body: row.body, photo: row.photo, sticker: row.sticker, intent: 'realtime' } }); sent.push(row.id); },
  });
  const t0 = Date.now();
  await box.enqueue(item('hang-big', { sticker: big, body: '' }));
  await box.enqueue(item('text', { body: 'later' }));
  await tick(80);
  assert.ok(Date.now() - t0 < 800);
  assert.deepEqual(sent, ['text']);
  assert.deepEqual(box.snapshot().map((r) => [r.id, r.failed, r.rejected]), [['hang-big', true, true]]);
});
