import assert from 'node:assert/strict';
import test from 'node:test';
import { createStorageMedia, mediaUri, offloadMedia } from './mediaStorage.js';
import { decodeDataUri, mediaPath } from './mediaRef.js';

test('decodeDataUri matches Buffer for png/jpeg and rejects junk', () => {
  for (const n of [1, 2, 3, 100, 4097]) {
    const bytes = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37) & 0xff));
    const d = decodeDataUri(`data:image/png;base64,${bytes.toString('base64')}`);
    assert.deepEqual(Buffer.from(d.bytes), bytes);
  }
  assert.equal(decodeDataUri('data:image/jpeg;base64,/9j/').mime, 'image/jpeg');
  assert.equal(decodeDataUri('data:text/html;base64,AAAA'), null);
  assert.equal(decodeDataUri('data:image/png;base64,AA*A'), null);
});

test('mediaPath is deterministic and refuses odd ids/types', () => {
  assert.equal(mediaPath('uid1', 'local-1-ab-s', 'image/png'), 'media/uid1/local-1-ab-s.png');
  assert.equal(mediaPath('uid1', 'x-p', 'image/jpeg'), 'media/uid1/x-p.jpg');
  assert.equal(mediaPath('uid1', 'x', 'image/gif'), null);
  assert.equal(mediaPath('u/../v', 'x', 'image/png'), null);
});

test('put uploads bytes with the user token to media/<uid>/<id>.<ext>; url resolves via metadata and caches', async () => {
  const calls = [];
  const bodySize = (body) => body?.size ?? body?.byteLength ?? body?.length;
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', auth: init.headers?.Authorization, type: init.headers?.['Content-Type'], size: bodySize(init.body), bodyType: init.body?.constructor?.name });
    return { ok: true, status: 200, json: async () => ({ name: 'x', downloadTokens: 'tok1,tok2' }) };
  };
  const m = createStorageMedia({ bucket: 'b', host: 'https://h', auth: async () => ({ uid: 'U1', token: 'T' }), fetchImpl });
  const ref = await m.put('c1-s', `data:image/png;base64,${Buffer.from('hello').toString('base64')}`);
  assert.equal(ref, 'zen-media:media/U1/c1-s.png');
  assert.equal(calls[0].url, 'https://h/v0/b/b/o?name=media%2FU1%2Fc1-s.png');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].auth, 'Firebase T');
  assert.equal(calls[0].type, 'image/png');
  assert.equal(calls[0].size, 5);
  assert.ok(calls[0].bodyType === 'Blob' || calls[0].bodyType === 'ArrayBuffer');
  assert.equal(await m.url(ref), 'https://h/v0/b/b/o/media%2FU1%2Fc1-s.png?alt=media&token=tok1');
  assert.equal(calls.length, 1); // cached from the upload response
  const reader = createStorageMedia({ bucket: 'b', host: 'https://h', auth: async () => ({ uid: 'U2', token: 'R' }), fetchImpl });
  assert.equal(await reader.url(ref), 'https://h/v0/b/b/o/media%2FU1%2Fc1-s.png?alt=media&token=tok1');
  assert.equal(calls[1].auth, 'Firebase R');
  assert.equal(await reader.url('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
});

test('put fails loudly without an identity or on a Storage error (caller falls back to inline)', async () => {
  const none = createStorageMedia({ auth: async () => null, fetchImpl: async () => { throw new Error('should not fetch'); } });
  await assert.rejects(none.put('a-s', 'data:image/png;base64,AAAA'), (e) => e.status === 401);
  const broken = createStorageMedia({ auth: async () => ({ uid: 'U', token: 'T' }), fetchImpl: async () => ({ ok: false, status: 412, json: async () => ({ error: { code: 412, message: 'A required service account is missing necessary permissions.' } }) }) });
  await assert.rejects(broken.put('a-s', 'data:image/png;base64,AAAA'), (e) => e.status === 412);
});

test('put times out when auth or the upload never completes', async () => {
  const hung = createStorageMedia({ auth: () => new Promise(() => {}), fetchImpl: async () => { throw new Error('should not fetch'); }, timeoutMs: 20 });
  const t0 = Date.now();
  await assert.rejects(hung.put('a-s', 'data:image/png;base64,AAAA'), (e) => e.status === 408 && e.code === 'storage_408');
  assert.ok(Date.now() - t0 < 500);
  const hungPut = createStorageMedia({ auth: async () => ({ uid: 'U', token: 'T' }), fetchImpl: () => new Promise(() => {}), timeoutMs: 20 });
  await assert.rejects(hungPut.put('a-s', 'data:image/png;base64,AAAA'), (e) => e.status === 408);
});

test('offloadMedia is refs-only: uploads inline bytes and throws when put fails', async () => {
  const puts = [];
  const png = `data:image/png;base64,${Buffer.from('hi').toString('base64')}`;
  const out = await offloadMedia({ clientId: 'c1', sticker: png, body: '' }, {
    put: async (id, data) => { puts.push({ id, data }); return 'zen-media:media/U/c1-s.png'; },
  });
  assert.equal(out.sticker, 'zen-media:media/U/c1-s.png');
  assert.deepEqual(puts.map((p) => p.id), ['c1-s']);
  await assert.rejects(offloadMedia({ clientId: 'c2', photo: png }, { put: async () => { throw Object.assign(new Error('x'), { status: 412 }); } }), (e) => e.status === 412);
  assert.equal(await mediaUri('zen-media:media/U/x.png', { url: async () => 'https://u' }), 'https://u');
  assert.equal(await mediaUri('data:image/png;base64,AA'), 'data:image/png;base64,AA');
});
