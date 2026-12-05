import assert from 'node:assert/strict';
import test from 'node:test';
import { createFirestoreStorage } from './cloudApi.js';

test('a hung Firestore fetch is aborted so a timed-out write cannot hang forever', async () => {
  let aborted = false;
  const fetchImpl = (url, init = {}) => new Promise((_, reject) => {
    const err = new Error('aborted'); err.name = 'AbortError';
    init.signal?.addEventListener('abort', () => { aborted = true; reject(err); });
  });
  const storage = createFirestoreStorage('timeout-doc', { project: 'demo', apiKey: '', fetch: fetchImpl, timeoutMs: 25 });
  const t0 = Date.now();
  await assert.rejects(storage.transact(async (store) => { await store.getItem('zen-message.device'); }), (e) => e.code === 'firestore_timeout');
  assert.ok(Date.now() - t0 < 500);
  assert.equal(aborted, true);
});
