import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutbox, isPermanentSendError, mergeOutbox, slimOutboxItem } from './outbox.js';

const BIG = `data:image/jpeg;base64,${'A'.repeat(120000)}`;
const item = (id, extra = {}) => ({
  id,
  contactId: 'ADA',
  contactName: 'Ada',
  body: `m-${id}`,
  photo: null,
  sticker: null,
  intent: 'anytime',
  createdAt: 1000,
  visible: true,
  releaseAt: null,
  direction: 'out',
  ...extra,
});

function memoryMedia() {
  const map = new Map();
  return {
    put: async (id, media) => map.set(id, { photo: media?.photo || null, sticker: media?.sticker || null }),
    get: async (id) => map.get(id) || null,
    remove: async (id) => map.delete(id),
    has: (id) => map.has(id),
  };
}

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const rejectWith = (code, status) => { const e = new Error(code); e.code = code; if (status) e.status = status; return e; };

test('mergeOutbox: memory wins same id', () => {
  assert.deepEqual(
    mergeOutbox([item('a'), item('b', { body: 'disk' })], [item('b', { body: 'mem' }), item('c')]).map((r) => [r.id, r.body]),
    [['a', 'm-a'], ['b', 'mem'], ['c', 'm-c']]
  );
});

test('enqueue awaits save; disk has no data-URLs; media side-stored', async () => {
  let releaseSave;
  let releaseSend;
  const saveGate = new Promise((r) => { releaseSave = r; });
  const sendGate = new Promise((r) => { releaseSend = r; });
  let disk = [];
  const media = memoryMedia();
  const box = createOutbox({
    load: async () => disk,
    save: async (items) => { await saveGate; disk = items.map((row) => ({ ...row })); },
    media,
    send: async () => sendGate,
  });
  let done = false;
  const p = box.enqueue(item('x', { photo: BIG, body: '' })).then(() => { done = true; });
  await Promise.resolve();
  assert.equal(done, false);
  releaseSave();
  await p;
  assert.equal(JSON.stringify(disk).includes('data:image'), false);
  assert.ok(media.has('x'));
  assert.equal(box.snapshot()[0].photo, BIG);
  assert.equal(slimOutboxItem(box.snapshot()[0]).photo, null);
  releaseSend();
  await tick();
  assert.equal(media.has('x'), false);
});

test('serialized persist; fail keeps media; retry acks remove', async () => {
  let active = 0;
  let max = 0;
  let fail = true;
  const sent = [];
  const media = memoryMedia();
  const box = createOutbox({
    load: async () => [],
    save: async () => { active += 1; max = Math.max(max, active); await tick(4); active -= 1; },
    media,
    send: async (row) => {
      if (fail && row.id === 'a') { fail = false; throw new Error('net'); }
      sent.push(row.id);
    },
  });
  await Promise.all([box.persist([item('1')]), box.persist([item('1'), item('2')])]);
  assert.equal(max, 1);
  await box.persist([item('a', { sticker: BIG }), item('b')]);
  await box.drain();
  await tick();
  assert.equal(box.snapshot().find((r) => r.id === 'a')?.failed, true);
  assert.ok(sent.includes('b'));
  assert.ok(media.has('a'));
  box.retry('a');
  await tick(40);
  assert.deepEqual(sent.filter((id) => id === 'a' || id === 'b').sort(), ['a', 'b']);
  assert.equal(media.has('a'), false);
});

test('hydrate restores media refs then drains', async () => {
  const media = memoryMedia();
  await media.put('disk', { photo: BIG, sticker: null });
  const sent = [];
  const box = createOutbox({
    load: async () => [slimOutboxItem(item('disk', { photo: BIG, body: '' }))],
    save: async () => {},
    media,
    send: async (row) => { sent.push(row.photo?.startsWith('data:image/') ? row.id : 'missing'); },
  });
  await box.hydrate();
  await tick();
  assert.deepEqual(sent, ['disk']);
});

test('a rejected drawing no longer leaves every later message stuck on Sending…', async () => {
  const sent = [];
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    send: async (row) => {
      if (row.id === 'big') throw rejectWith('INVALID_ARGUMENT');
      sent.push(row.id);
    },
  });
  await box.enqueue(item('big', { sticker: BIG, body: '' }));
  await box.enqueue(item('next', { sticker: BIG, body: '' }));
  await box.enqueue(item('text'));
  await tick();
  assert.deepEqual(sent, ['next', 'text']);
  assert.deepEqual(box.snapshot().map((r) => [r.id, r.failed, r.rejected, r.status]), [['big', true, true, 'failed']]);
});

test('a transient failure does not trap later messages; drain does not wipe failed to Sending', async () => {
  let online = false;
  const sent = [];
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    send: async (row) => {
      if (row.id === 'a' && !online) throw new Error('Network request failed');
      sent.push(row.id);
    },
  });
  await box.enqueue(item('a', { sticker: BIG, body: '' }));
  await box.enqueue(item('b'));
  await tick();
  assert.deepEqual(sent, ['b']);
  const failed = box.snapshot().find((r) => r.id === 'a');
  assert.equal(failed.status, 'failed');
  assert.equal(failed.failed, true);
  box.drain();
  await tick();
  assert.equal(box.snapshot().find((r) => r.id === 'a')?.status, 'failed');
  online = true;
  box.retry('a');
  await tick();
  assert.deepEqual(sent, ['b', 'a']);
  assert.equal(box.snapshot().length, 0);
});

test('retry re-sends the original drawing bytes (also after an app restart)', async () => {
  const media = memoryMedia();
  let disk = [];
  let fail = true;
  const payloads = [];
  const make = () => createOutbox({
    load: async () => disk,
    save: async (rows) => { disk = rows.map((r) => ({ ...r })); },
    media,
    send: async (row) => {
      payloads.push(row.sticker);
      if (fail) throw new Error('Network request failed');
    },
  });
  const first = make();
  await first.enqueue(item('d', { sticker: BIG, body: '' }));
  await tick();
  assert.equal(first.snapshot()[0].failed, true);
  assert.equal(disk[0].status, 'failed');
  const second = make();
  fail = false;
  await second.hydrate();
  await tick();
  second.retry('d');
  await tick();
  assert.equal(payloads.at(-1), BIG);
  assert.equal(second.snapshot().length, 0);
});

test('hydrate drops a queued drawing whose media is gone instead of retrying it forever', async () => {
  const sent = [];
  const box = createOutbox({
    load: async () => [slimOutboxItem(item('ghost', { sticker: BIG, body: '' })), slimOutboxItem(item('ok'))],
    save: async () => {},
    media: memoryMedia(),
    send: async (row) => { sent.push(row.id); },
  });
  await box.hydrate();
  await tick();
  assert.deepEqual(sent, ['ok']);
  assert.equal(box.snapshot().length, 0);
});

test('hung network times out; later messages still send', async () => {
  const sent = [];
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    timeoutMs: 25,
    send: async (row) => {
      if (row.id === 'hang') return new Promise(() => {});
      sent.push(row.id);
    },
  });
  const t0 = Date.now();
  await box.enqueue(item('hang', { sticker: BIG, body: '' }));
  await box.enqueue(item('later'));
  await tick(60);
  assert.ok(Date.now() - t0 < 500);
  assert.deepEqual(sent, ['later']);
  assert.deepEqual(box.snapshot().map((r) => [r.id, r.status, Boolean(r.failed)]), [['hang', 'failed', true]]);
});

test('auth failures are not permanent; 5xx is transient with backoff; message_invalid rejects', async () => {
  assert.equal(isPermanentSendError(rejectWith('sign_in_required')), false);
  assert.equal(isPermanentSendError(Object.assign(new Error('unauthorized'), { status: 401 })), false);
  assert.equal(isPermanentSendError(rejectWith('message_invalid')), true);
  assert.equal(isPermanentSendError(Object.assign(new Error('server'), { status: 503, code: 'request_failed' })), false);

  const sent = [];
  let clock = 1_000;
  let fiveFails = true;
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    now: () => clock,
    send: async (row) => {
      if (row.id === 'bad') throw rejectWith('message_invalid');
      if (row.id === 'five' && fiveFails) throw Object.assign(new Error('server'), { status: 503, code: 'request_failed' });
      sent.push(row.id);
    },
  });
  await box.enqueue(item('bad'));
  await box.enqueue(item('five'));
  await box.enqueue(item('ok'));
  await tick();
  assert.deepEqual(sent, ['ok']);
  const five = box.snapshot().find((r) => r.id === 'five');
  assert.equal(five.status, 'failed');
  assert.equal(five.rejected, false);
  assert.ok(five.nextAt > clock);
  assert.equal(box.snapshot().find((r) => r.id === 'bad')?.rejected, true);
  fiveFails = false;
  clock = five.nextAt;
  box.drain();
  await tick();
  assert.deepEqual(sent, ['ok', 'five']);
  assert.equal(box.snapshot().find((r) => r.id === 'five'), undefined);
});

test('app restart mid-send keeps the row queued on disk; hydrate retries (clientId idempotent)', async () => {
  const media = memoryMedia();
  let disk = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const first = createOutbox({
    load: async () => disk,
    save: async (rows) => { disk = rows.map((r) => ({ ...r })); },
    media,
    timeoutMs: 5_000,
    send: async () => gate,
  });
  const p = first.enqueue(item('mid'));
  await tick();
  assert.equal(first.snapshot()[0].status, 'sending');
  assert.equal(disk[0].status, 'queued'); // sending is memory-only; crash leaves durable queued
  const sent = [];
  const second = createOutbox({
    load: async () => disk,
    save: async (rows) => { disk = rows.map((r) => ({ ...r })); },
    media,
    send: async (row) => { sent.push(row.id); },
  });
  await second.hydrate();
  await tick();
  assert.deepEqual(sent, ['mid']);
  assert.equal(second.snapshot().length, 0);
  release();
  await p.catch(() => {});
});

test('Firestore size-limit errors are permanent even when only the message text is set', () => {
  const arg = rejectWith('INVALID_ARGUMENT');
  arg.message = 'The value of property json is longer than 1048487 bytes';
  assert.equal(isPermanentSendError(arg), true);
  const sized = new Error('A document cannot be written because it exceeds the maximum size allowed.');
  sized.code = 'request_failed';
  sized.status = 400;
  assert.equal(isPermanentSendError(sized), true);
  const net = new Error('Network request failed');
  assert.equal(isPermanentSendError(net), false);
});
