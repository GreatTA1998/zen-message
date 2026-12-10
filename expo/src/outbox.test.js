import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutbox, isPermanentSendError, mergeOutbox, sendBackoffMs, slimOutboxItem } from './outbox.js';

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
  assert.equal(five.nextAt, clock + sendBackoffMs(0));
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

test('auth/session abort must not leave a sticky Sending… row (regression)', async () => {
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    send: async () => { throw rejectWith('sign_in_required', 401); },
  });
  await box.enqueue(item('stuck'));
  await tick();
  const row = box.snapshot().find((r) => r.id === 'stuck');
  assert.ok(row, 'row kept for same-account retry');
  assert.notEqual(row.status, 'sending', 'must not stick on Sending…');
  assert.equal(row.status, 'queued');
  assert.equal(row.failed, false);
  let sent = 0;
  const ok = createOutbox({
    load: async () => box.snapshot().map(slimOutboxItem),
    save: async () => {},
    media: memoryMedia(),
    send: async () => { sent += 1; },
  });
  await ok.hydrate();
  await tick();
  assert.equal(sent, 1);
  assert.equal(ok.snapshot().find((r) => r.id === 'stuck'), undefined);
});

test('failed send stays Not sent (failed) during backoff; disk matches memory (regression)', async () => {
  let clock = 5_000;
  let disk = [];
  const armed = [];
  const box = createOutbox({
    load: async () => disk,
    save: async (rows) => { disk = rows.map((r) => ({ ...r })); },
    media: memoryMedia(),
    now: () => clock,
    setTimer: (fn, ms) => { armed.push(ms); return 1; },
    clearTimer: () => {},
    send: async () => { throw Object.assign(new Error('server'), { status: 503, code: 'request_failed' }); },
  });
  await box.enqueue(item('truth'));
  await tick();
  const mem = box.snapshot()[0];
  assert.equal(mem.status, 'failed');
  assert.equal(mem.failed, true);
  assert.equal(disk[0].status, 'failed');
  assert.equal(mem.nextAt, clock + sendBackoffMs(0));
  assert.deepEqual(armed, [sendBackoffMs(0)]);
  // Auto-drain while still in backoff must not flip UI back to Sending…
  box.drain();
  await tick();
  assert.equal(box.snapshot()[0].status, 'failed');
  assert.equal(disk[0].status, 'failed');
});

test('failed head must not starve a newer queued message (regression)', async () => {
  let clock = 10_000;
  const sent = [];
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    now: () => clock,
    setTimer: () => 1,
    clearTimer: () => {},
    send: async (row) => {
      if (row.id === 'old') throw Object.assign(new Error('server'), { status: 503, code: 'request_failed' });
      sent.push(row.id);
    },
  });
  await box.enqueue(item('old'));
  await tick();
  assert.equal(box.snapshot()[0].status, 'failed');
  // NextAt elapsed — without prefer-fresh, drain would retry `old` forever and block `new`.
  clock = box.snapshot()[0].nextAt;
  await box.enqueue(item('new'));
  await tick();
  assert.deepEqual(sent, ['new']);
  assert.equal(box.snapshot().find((r) => r.id === 'old')?.status, 'failed');
});

test('hydrate keeps failed rows on Not sent instead of instantly Sending… (regression)', async () => {
  let clock = 50_000;
  const sent = [];
  const disk = [{ ...slimOutboxItem(item('stale')), status: 'failed', failed: true, attempts: 1, nextAt: 1 }];
  const box = createOutbox({
    load: async () => disk,
    save: async () => {},
    media: memoryMedia(),
    now: () => clock,
    setTimer: () => 1,
    clearTimer: () => {},
    send: async (row) => { sent.push(row.id); },
  });
  await box.hydrate();
  await tick();
  assert.deepEqual(sent, []);
  const row = box.snapshot()[0];
  assert.equal(row.status, 'failed');
  assert.ok(row.nextAt > clock);
});

test('drain recovers orphaned status:sending left by an aborted prior drain', async () => {
  let clock = 1_000;
  let sent = 0;
  const box = createOutbox({
    load: async () => [],
    save: async () => {},
    media: memoryMedia(),
    now: () => clock,
    setTimer: () => 1,
    clearTimer: () => {},
    send: async () => { sent += 1; },
  });
  await box.persist([{ ...item('orphan'), status: 'sending', failed: false, rejected: false, nextAt: 0, attempts: 0 }]);
  box.drain();
  await tick();
  // Orphan `sending` becomes failed (Not sent); tap-retry delivers.
  assert.equal(box.snapshot()[0]?.status, 'failed');
  assert.equal(sent, 0);
  box.retry('orphan');
  await tick();
  assert.equal(sent, 1);
  assert.equal(box.snapshot().length, 0);
});
