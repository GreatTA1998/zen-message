import assert from 'node:assert/strict';
import test from 'node:test';

/** Mirrors App refresh/deliverInbox guards: drop results when the session token changed mid-flight. */
async function refresh({ tokenRef, writeGen, setInbox, fetchInbox }) {
  const current = tokenRef.current;
  if (!current) return null;
  const gen = writeGen.current;
  const next = await fetchInbox(current);
  if (writeGen.current !== gen || tokenRef.current !== current) return null;
  if (tokenRef.current !== current) return null;
  setInbox(next);
  return next;
}

test('stale inbox GET after logout/account switch does not overwrite the next session', async () => {
  const tokenRef = { current: 'tok-A' };
  const writeGen = { current: 0 };
  let inbox = { user: { id: 'A' }, contacts: [] };
  const setInbox = (next) => { inbox = next; };

  let resolveA;
  const pendingA = new Promise((resolve) => { resolveA = resolve; });
  const flightA = refresh({
    tokenRef,
    writeGen,
    setInbox,
    fetchInbox: async () => pendingA,
  });

  // A logs out / B signs in while A's GET is in flight (bindSession + expireSession bump writeGen).
  writeGen.current += 1;
  tokenRef.current = 'tok-B';
  inbox = { user: { id: 'B' }, contacts: [] };

  const flightB = refresh({
    tokenRef,
    writeGen,
    setInbox,
    fetchInbox: async () => ({ user: { id: 'B' }, contacts: [{ id: 'GHV' }], state: { messages: ['b-only'] } }),
  });
  await flightB;
  resolveA({ user: { id: 'A' }, contacts: [{ id: 'SECRET' }], state: { messages: ['a-private'] } });
  await flightA;

  assert.equal(inbox.user.id, 'B');
  assert.deepEqual(inbox.contacts.map((c) => c.id), ['GHV']);
  assert.deepEqual(inbox.state.messages, ['b-only']);
});
