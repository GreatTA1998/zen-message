import assert from 'node:assert/strict';
import test from 'node:test';
import { applyReadyUpdate, noticeForLaunch, UPDATE_NOTICE } from './appUpdate.js';

test('the update snackbar is shown once for a new OTA, never for the embedded binary', () => {
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: false, lastShownId: null }), UPDATE_NOTICE);
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: false, lastShownId: 'bbb' }), UPDATE_NOTICE);
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: false, lastShownId: 'aaa' }), null);
  assert.equal(noticeForLaunch({ updateId: 'aaa', isEmbeddedLaunch: true, lastShownId: null }), null);
  assert.equal(noticeForLaunch({ updateId: null, isEmbeddedLaunch: false, lastShownId: null }), null);
});

function mock(partial) {
  const calls = [];
  return {
    calls,
    client: {
      isEnabled: true,
      async checkForUpdateAsync() { calls.push('check'); return partial.check ?? { isAvailable: false }; },
      async fetchUpdateAsync() { calls.push('fetch'); return partial.fetch ?? { isNew: false }; },
      async reloadAsync() { calls.push('reload'); },
      ...partial.client,
    },
  };
}

test('a ready OTA is fetched and applied immediately, not deferred to the next cold start', async () => {
  const { client, calls } = mock({ check: { isAvailable: true }, fetch: { isNew: true } });
  assert.equal(await applyReadyUpdate(client), true);
  assert.deepEqual(calls, ['check', 'fetch', 'reload']);
});

test('no update, a failed fetch, or a disabled client does not reload', async () => {
  assert.equal(await applyReadyUpdate({ isEnabled: false, checkForUpdateAsync: async () => { throw new Error('no'); } }), false);
  const none = mock({ check: { isAvailable: false } });
  assert.equal(await applyReadyUpdate(none.client), false);
  assert.deepEqual(none.calls, ['check']);
  const stale = mock({ check: { isAvailable: true }, fetch: { isNew: false } });
  assert.equal(await applyReadyUpdate(stale.client), false);
  assert.deepEqual(stale.calls, ['check', 'fetch']);
});
