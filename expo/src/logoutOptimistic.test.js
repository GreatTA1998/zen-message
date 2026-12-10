import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBootPhase } from './bootPhase.js';

/** Mirrors pre-fix logout that awaited a hanging push-token revoke before expireSession. */
async function blockingLogout({ api, expireSession, tokenRef }) {
  if (tokenRef.current) await api('/v1/push-token', { token: tokenRef.current, method: 'POST', body: { token: null } }).catch(() => {});
  expireSession();
}

/** Current App.js shape: expire first, revoke in background. */
function optimisticLogout({ api, expireSession, tokenRef }) {
  const previous = tokenRef.current;
  expireSession();
  if (previous) api('/v1/push-token', { token: previous, method: 'POST', body: { token: null } }).catch(() => {});
}

test('logout reaches signedOut synchronously even when push-token revoke hangs', async () => {
  const hang = () => new Promise(() => {});
  let token = 'live-token';
  const tokenRef = { current: token };
  const expireSession = () => { tokenRef.current = null; token = null; };
  const t0 = Date.now();
  optimisticLogout({ api: hang, expireSession, tokenRef });
  const afterMs = Date.now() - t0;
  assert.equal(token, null);
  assert.equal(resolveBootPhase({ booted: true, token, inboxSettled: false }), 'signedOut');
  assert.ok(afterMs < 50, `optimistic logout took ${afterMs}ms`);

  token = 'live-token';
  tokenRef.current = token;
  let blockingDone = false;
  const blocked = blockingLogout({ api: hang, expireSession: () => { tokenRef.current = null; token = null; }, tokenRef })
    .then(() => { blockingDone = true; });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(blockingDone, false, 'old logout still waiting on network');
  assert.equal(token, 'live-token', 'old logout has not cleared session yet');
  // Do not await blocked — it hangs by design.
  void blocked;
});
