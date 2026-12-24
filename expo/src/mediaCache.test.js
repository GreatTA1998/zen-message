import assert from 'node:assert/strict';
import test from 'node:test';
import { bytesToBase64, createMediaCache, isDrawingRef, MEDIA_CACHE_KEY, DATA_MAX_BYTES } from './mediaCache.js';
import { decodeDataUri } from './mediaRef.js';

const memStorage = (initial = {}) => {
  const mem = new Map(Object.entries(initial));
  return { mem, getItem: async (k) => (mem.has(k) ? mem.get(k) : null), setItem: async (k, v) => { mem.set(k, v); } };
};
const ref = (name) => 'zen-media:media/U1/' + name;
const png = (bytes) => 'data:image/png;base64,' + bytesToBase64(bytes);
const tick = () => new Promise((r) => setTimeout(r, 0));

test('bytesToBase64 matches Buffer for every length and byte value', () => {
  for (let n = 1; n < 300; n += 1) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n * 11) & 0xff);
    assert.equal(bytesToBase64(bytes), Buffer.from(bytes).toString('base64'));
    assert.deepEqual([...decodeDataUri(png(bytes)).bytes], [...bytes]);
  }
  assert.equal(bytesToBase64(Uint8Array.from({ length: 256 }, (_, i) => i)), Buffer.from(Array.from({ length: 256 }, (_, i) => i)).toString('base64'));
});

test('drawing refs are told apart from photos', () => {
  assert.equal(isDrawingRef(ref('c1-s.png')), true);
  assert.equal(isDrawingRef(ref('c1-p.jpg')), false);
  assert.equal(isDrawingRef('data:image/png;base64,AAAA'), false);
});

test('peekMediaUri is synchronous on frame 1 and unknown refs are null', async () => {
  const c = createMediaCache({ storage: memStorage() });
  await c.ready();
  assert.equal(c.peek(ref('a-s.png')), null);
  c.rememberData(ref('a-s.png'), png([1, 2, 3]));
  assert.equal(c.peek(ref('a-s.png')), png([1, 2, 3]));
  c.rememberUrl(ref('b-p.jpg'), 'https://x/b');
  assert.equal(c.peek(ref('b-p.jpg')), 'https://x/b');
});

test('own upload keeps a small drawing as a data: URI right away; a big upload keeps only its URL', async () => {
  const c = createMediaCache({ storage: memStorage() });
  const small = png(new Uint8Array(20_000));
  c.rememberUpload(ref('mine-s.png'), small, 'https://x/mine');
  assert.equal(c.peek(ref('mine-s.png')), small);
  c.rememberUpload(ref('big-p.jpg'), png(new Uint8Array(DATA_MAX_BYTES + 1)), 'https://x/big');
  assert.equal(c.peek(ref('big-p.jpg')), 'https://x/big');
});

test('first load of a drawing caches its bytes as a data: URI once; large photos stay URL-only', async () => {
  const drawing = Uint8Array.from({ length: 5000 }, (_, i) => i & 0xff);
  const photo = new Uint8Array(DATA_MAX_BYTES + 10);
  let fetches = 0;
  const fetchImpl = async (url) => { fetches += 1; const body = url.endsWith('photo') ? photo : drawing; return { ok: true, headers: { get: () => 'image/png' }, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) }; };
  const c = createMediaCache({ storage: memStorage(), fetchImpl });
  const [a, b] = await Promise.all([c.cacheBytes(ref('d-s.png'), 'https://x/draw'), c.cacheBytes(ref('d-s.png'), 'https://x/draw')]);
  assert.equal(a, png(drawing));
  assert.equal(b, a);
  assert.equal(fetches, 1, 'concurrent loads share one fetch');
  assert.equal(c.peek(ref('d-s.png')), png(drawing));
  await c.cacheBytes(ref('d-s.png'), 'https://x/draw');
  assert.equal(fetches, 1, 'already local: no refetch');
  assert.equal(await c.cacheBytes(ref('p-p.jpg'), 'https://x/photo'), 'https://x/photo');
  assert.equal(c.peek(ref('p-p.jpg')), 'https://x/photo');
  assert.deepEqual(c.sizes(), { data: 1, urls: 1 });
});

test('a failed byte fetch leaves the download URL usable', async () => {
  const c = createMediaCache({ storage: memStorage(), fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(await c.cacheBytes(ref('d-s.png'), 'https://x/draw'), 'https://x/draw');
});

test('LRU caps: 100 data URIs and 300 URLs, oldest-used evicted first', async () => {
  const c = createMediaCache({ storage: memStorage() });
  for (let i = 0; i < 100; i += 1) c.rememberData(ref('d' + i + '-s.png'), png([i]));
  c.peek(ref('d0-s.png')); // recently used, survives
  c.rememberData(ref('d100-s.png'), png([100]));
  assert.equal(c.sizes().data, 100);
  assert.equal(c.peek(ref('d1-s.png')), null);
  assert.equal(c.peek(ref('d0-s.png')), png([0]));
  for (let i = 0; i < 301; i += 1) c.rememberUrl(ref('u' + i + '-p.jpg'), 'https://x/' + i);
  assert.equal(c.sizes().urls, 300);
  assert.equal(c.peek(ref('u0-p.jpg')), null);
  assert.equal(c.peek(ref('u300-p.jpg')), 'https://x/300');
});

test('hydrates from AsyncStorage across a cold restart, keeping writes made before hydration finished', async () => {
  const storage = memStorage();
  const first = createMediaCache({ storage });
  first.rememberData(ref('a-s.png'), png([9, 9]));
  first.rememberUrl(ref('b-p.jpg'), 'https://x/b');
  await first.flush();
  assert.ok(storage.mem.has(MEDIA_CACHE_KEY));
  const second = createMediaCache({ storage });
  second.rememberData(ref('new-s.png'), png([1]));
  assert.equal(second.peek(ref('a-s.png')), null, 'not hydrated yet');
  await second.ready();
  await tick();
  assert.equal(second.peek(ref('a-s.png')), png([9, 9]));
  assert.equal(second.peek(ref('b-p.jpg')), 'https://x/b');
  assert.equal(second.peek(ref('new-s.png')), png([1]));
  await second.flush();
  const third = createMediaCache({ storage });
  await third.ready();
  assert.equal(third.peek(ref('new-s.png')), png([1]));
  assert.equal(third.peek(ref('a-s.png')), png([9, 9]));
});

test('storage failures never break reads', async () => {
  const broken = { getItem: async () => { throw new Error('nope'); }, setItem: async () => { throw new Error('full'); } };
  const c = createMediaCache({ storage: broken });
  await c.ready();
  c.rememberData(ref('a-s.png'), png([1]));
  await c.flush();
  assert.equal(c.peek(ref('a-s.png')), png([1]));
});
