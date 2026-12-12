import assert from 'node:assert/strict';
import test from 'node:test';
import { createStorageMedia, mediaUri, offloadMedia } from './mediaStorage.js';

test('put uploads bytes with the user token to media/<uid>/<id>.<ext>; url resolves via metadata and caches', async () => {
  const calls = [];
  const bodySize = (body) => body?.size ?? body?.byteLength ?? body?.length;
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', auth: init.headers?.Authorization, type: init.headers?.['Content-Type'], command: init.headers?.['X-Goog-Upload-Command'], size: bodySize(init.body), bodyType: init.body?.constructor?.name, body: init.body });
    if (init.headers?.['X-Goog-Upload-Command'] === 'start') return { ok: true, status: 200, headers: { get: (name) => (name === 'x-goog-upload-url' ? 'https://h/upload/1' : null) }, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ name: 'x', downloadTokens: 'tok1,tok2' }) };
  };
  const m = createStorageMedia({ bucket: 'b', host: 'https://h', auth: async () => ({ uid: 'U1', token: 'T' }), fetchImpl });
  const ref = await m.put('c1-s', `data:image/png;base64,${Buffer.from('hello').toString('base64')}`);
  assert.equal(ref, 'zen-media:media/U1/c1-s.png');
  assert.equal(calls[0].url, 'https://h/v0/b/b/o?name=media%2FU1%2Fc1-s.png');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].auth, 'Firebase T');
  assert.equal(calls[0].command, 'start');
  assert.equal(calls[0].type, 'application/json');
  assert.equal(JSON.parse(calls[0].body).contentType, 'image/png');
  assert.equal(calls[1].url, 'https://h/upload/1');
  assert.equal(calls[1].command, 'upload, finalize');
  assert.equal(calls[1].size, 5);
  assert.ok(calls[1].bodyType === 'Blob' || calls[1].bodyType === 'ArrayBuffer');
  assert.equal(await m.url(ref), 'https://h/v0/b/b/o/media%2FU1%2Fc1-s.png?alt=media&token=tok1');
  assert.equal(calls.length, 2); // cached from the upload response
  const reader = createStorageMedia({ bucket: 'b', host: 'https://h', auth: async () => ({ uid: 'U2', token: 'R' }), fetchImpl });
  assert.equal(await reader.url(ref), 'https://h/v0/b/b/o/media%2FU1%2Fc1-s.png?alt=media&token=tok1');
  assert.equal(calls[2].auth, 'Firebase R');
  assert.equal(await reader.url('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
});

test('R42 emulator flag sends Storage to 9199 and never to production', async () => {
  const { storageHost } = await import('./mediaStorage.js');
  assert.equal(storageHost({}), 'https://firebasestorage.googleapis.com');
  assert.equal(storageHost({ EXPO_PUBLIC_FIREBASE_EMULATOR: '1' }), 'http://127.0.0.1:9199');
  const calls = [];
  const prev = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR;
  process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = '1';
  try {
    const media = createStorageMedia({
      auth: async () => ({ uid: 'U', token: 'T' }),
      fetchImpl: async (url) => { calls.push(url); return { ok: true, status: 200, headers: { get: () => 'http://127.0.0.1:9199/upload/1' }, json: async () => ({ downloadTokens: 't' }) }; },
    });
    await media.put('c1-p', 'data:image/jpeg;base64,qqqq');
  } finally {
    if (prev === undefined) delete process.env.EXPO_PUBLIC_FIREBASE_EMULATOR;
    else process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = prev;
  }
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^http:\/\/127\.0\.0\.1:9199\/v0\/b\/project-z-e00fd\.appspot\.com\/o\?/);
  assert.equal(calls.some((url) => url.includes('firebasestorage.googleapis.com')), false);
});

test('R40 a Storage 403 on photo upload throws and does not produce a media ref', async () => {
  const denied = createStorageMedia({
    auth: async () => ({ uid: 'U', token: 'emulator-token' }),
    fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ error: { code: 403, message: 'Permission denied.' } }) }),
  });
  const photo = `data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`;
  await assert.rejects(denied.put('c1-p', photo), (e) => e.status === 403 && e.code === 'storage_403');
  await assert.rejects(
    offloadMedia({ clientId: 'c1', photo }, { put: (id, data) => denied.put(id, data) }),
    (e) => e.status === 403,
  );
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
