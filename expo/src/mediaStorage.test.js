import assert from 'node:assert/strict';
import test from 'node:test';
import { createStorageMedia } from './mediaStorage.js';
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
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', auth: init.headers?.Authorization, type: init.headers?.['Content-Type'], size: init.body?.length });
    return { ok: true, status: 200, json: async () => ({ name: 'x', downloadTokens: 'tok1,tok2' }) };
  };
  const m = createStorageMedia({ bucket: 'b', host: 'https://h', auth: async () => ({ uid: 'U1', token: 'T' }), fetchImpl });
  const ref = await m.put('c1-s', `data:image/png;base64,${Buffer.from('hello').toString('base64')}`);
  assert.equal(ref, 'zen-media:media/U1/c1-s.png');
  assert.deepEqual(calls[0], { url: 'https://h/v0/b/b/o?name=media%2FU1%2Fc1-s.png', method: 'POST', auth: 'Firebase T', type: 'image/png', size: 5 });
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
