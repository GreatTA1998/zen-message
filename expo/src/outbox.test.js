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

test('mergeOutbox: memory wins same id', () => {
  assert.deepEqual(
    mergeOutbox([item('a'), item('b', { body: 'disk' })], [item('b', { body: 'mem' }), item('c')]).map((r) => [r.id, r.body]),
    [
      ['a', 'm-a'],
      ['b', 'mem'],
      ['c', 'm-c'],
    ]
  );
});

test('enqueue awaits save; disk has no data-URLs; media side-stored', async () => {
  let releaseSave;
  let releaseSend;
  const saveGate = new Promise((r) => {
    releaseSave = r;
  });
  const sendGate = new Promise((r) => {
    releaseSend = r;
  });
  let disk = [];
  const media = memoryMedia();
  const box = createOutbox({
    load: async () => disk,
    save: async (items) => {
      await saveGate;
      disk = items.map((row) => ({ ...row }));
    },
    media,
    send: async () => sendGate,
  });
  let done = false;
  const p = box.enqueue(item('x', { photo: BIG, body: '' })).then(() => {
    done = true;
  });
  await Promise.resolve();
  assert.equal(done, false);
  releaseSave();
  await p;
  assert.equal(JSON.stringify(disk).includes('data:image'), false);
  assert.ok(media.has('x'));
  assert.equal(box.snapshot()[0].photo, BIG);
  assert.equal(slimOutboxItem(box.snapshot()[0]).photo, null);
  releaseSend();
  await new Promise((r) => setTimeout(r, 20));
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
    save: async () => {
      active += 1;
      max = Math.max(max, active);
      await new Promise((r) => setTimeout(r, 4));
      active -= 1;
    },
    media,
    send: async (row) => {
      if (fail && row.id === 'a') {
        fail = false;
        throw new Error('net');
      }
      sent.push(row.id);
    },
  });
  await Promise.all([box.persist([item('1')]), box.persist([item('1'), item('2')])]);
  assert.equal(max, 1);
  await box.persist([item('a', { sticker: BIG }), item('b')]);
  await box.drain();
  assert.equal(box.snapshot()[0].failed, true);
  assert.deepEqual(sent, ['b']);
  assert.ok(media.has('a'));
  box.retry('a');
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(sent, ['b', 'a']);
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
    send: async (row) => {
      sent.push(row.photo?.startsWith('data:image/') ? row.id : 'missing');
    },
  });
  await box.hydrate();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent, ['disk']);
});

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const rejectWith = (code) => { const e = new Error(code); e.code = code; return e; };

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
  assert.deepEqual(box.snapshot().map((r) => [r.id, r.failed, r.rejected]), [['big', true, true]]);
});

test('a transient failure does not trap later messages on Sending…; retry still sends the failed one', async () => {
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
  assert.deepEqual(box.snapshot().map((r) => [r.id, Boolean(r.failed), Boolean(r.rejected)]), [['a', true, false]]);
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
  const second = make(); // relaunch: queue JSON has no data URL; media comes back from side storage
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

test('a hung send times out so drain is not blocked forever', async () => {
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
  assert.deepEqual(box.snapshot().map((r) => [r.id, Boolean(r.failed), Boolean(r.rejected)]), [['hang', true, false]]);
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
