import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { addOwn, backfillKey, backfillOwnDrawings, emptyRecord, markShelf, parseRecord, recordKey, splitShelf } from './ownDrawings.js';

const memStorage = () => {
  const mem = new Map();
  return { mem, getItem: async (k) => (mem.has(k) ? mem.get(k) : null), setItem: async (k, v) => { mem.set(k, v); } };
};
const ref = (n) => 'zen-media:media/me/' + n + '-s.png';
const msg = (id, from, sticker, createdAt) => ({ id, from, sticker, createdAt });

test('one-time backfill runs once per account and never rescans afterwards', async () => {
  const storage = memStorage();
  let scans = 0;
  const shelf = [];
  const opts = {
    uid: 'me', chatIds: ['a', 'b'], storage,
    scanChat: async (peer) => { scans += 1; return peer === 'a' ? [msg('1', 'me', ref(1), 10), msg('2', 'a', ref(9), 20)] : [msg('3', 'me', ref(2), 30), msg('4', 'me', ref(1), 5)]; },
    saveShelf: async (r) => { shelf.push(r); },
  };
  const first = await backfillOwnDrawings(opts);
  assert.equal(first.ran, true); assert.equal(first.complete, true);
  assert.equal(scans, 2);
  assert.deepEqual(shelf.sort(), [ref(1), ref(2)], 'only own drawings, deduplicated');
  assert.equal(storage.mem.get(backfillKey('me')), '1');
  assert.deepEqual(parseRecord(storage.mem.get(recordKey('me'))).own, [ref(2), ref(1)]);
  // Later mounts / tray opens: flag set, no scan.
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await backfillOwnDrawings(opts), { ran: false, reason: 'done' });
  assert.equal(scans, 2);
  // Another account on the same device still gets its own one-time backfill.
  assert.equal((await backfillOwnDrawings({ ...opts, uid: 'other' })).ran, true);
});

test('backfill that could not read every chat or save every drawing is retried next time', async () => {
  const storage = memStorage();
  let fail = true;
  const opts = { uid: 'me', chatIds: ['a', 'b'], storage, scanChat: async (p) => { if (p === 'b' && fail) throw new Error('offline'); return [msg('1', 'me', ref(1), 1)]; }, saveShelf: async () => {} };
  assert.equal((await backfillOwnDrawings(opts)).complete, false);
  assert.equal(storage.mem.has(backfillKey('me')), false);
  fail = false;
  assert.equal((await backfillOwnDrawings(opts)).complete, true);
  assert.deepEqual(await backfillOwnDrawings({ ...opts, chatIds: [] }), { ran: false, reason: 'no-chats' });
});

test('auto-saved own drawings show under Your drawings, explicit saves under Saved, removals stick; outbox drawings show at once', () => {
  let rec = addOwn(emptyRecord(), [ref(1), ref(2), ref(1)]);
  assert.deepEqual(rec.own, [ref(1), ref(2)]);
  assert.equal(addOwn(rec, [ref(1)]), rec, 'dedupe: unchanged record');
  rec = markShelf(rec, ref(3), true); // a peer drawing the user saved
  const shelf = [{ ref: ref(3), createdAt: 9 }, { ref: ref(2), createdAt: 8 }, { ref: ref(1), createdAt: 7 }];
  let split = splitShelf(shelf, rec, [{ ref: 'data:image/png;base64,AAAA', createdAt: 10 }, { ref: ref(2), createdAt: 1 }]);
  assert.deepEqual(split.saved.map((i) => i.ref), [ref(3)]);
  assert.deepEqual(split.own.map((i) => i.ref), ['data:image/png;base64,AAAA', ref(2), ref(1)]);
  rec = markShelf(rec, ref(1), true);
  split = splitShelf(shelf, rec);
  assert.deepEqual(split.saved.map((i) => i.ref), [ref(3), ref(1)]);
  assert.deepEqual(split.own.map((i) => i.ref), [ref(2)]);
  rec = markShelf(rec, ref(2), false);
  split = splitShelf(shelf, rec, [{ ref: ref(2) }]);
  assert.deepEqual(split.own, []);
  assert.equal(addOwn(rec, [ref(2)]), rec, 'a removed own drawing is not re-added');
});

test('wiring: send auto-saves own drawings, backfill is lazy, rules allow the shelf payload', () => {
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const actions = src('./actions.js');
  assert.match(actions, /rememberOwnDrawing\(me, data\.sticker, ensureShelfSticker\)/);
  const screen = src('../ChatScreen.js');
  assert.match(screen, /lazy: drawingsLazy/);
  assert.match(screen, /const drawingsLazy = Boolean\(msgMenu \|\| stickerTray\)/);
  const rules = src('../../../firestore.rules');
  assert.match(rules, /d\.keys\(\)\.hasOnly\(\['ref', 'createdAt'\]\)/);
});
