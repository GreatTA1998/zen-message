import assert from 'node:assert/strict';
import test from 'node:test';
import { finishSignIn } from './signIn.js';

const deps = ({ request, token = 'tok' } = {}) => {
  let saved = null;
  return {
    request,
    async saveSession(next) { saved = next; },
    async loadSession() { return saved; },
    async refresh() {},
    get saved() { return saved; },
  };
};

test('finishSignIn surfaces firestore_timeout instead of a silent generic notice', async () => {
  const error = Object.assign(new Error('firestore_timeout'), { code: 'firestore_timeout' });
  const outcome = await finishSignIn('apple', { user: '001234.apple.user' }, deps({
    request: async () => { throw error; },
  }));
  assert.equal(outcome.screen, 'login');
  assert.match(outcome.notice, /timed out/i);
  assert.equal(outcome.token, null);
});

test('finishSignIn retries once after firestore_timeout then succeeds, sending the identity token each time', async () => {
  let calls = 0;
  const idTokens = [];
  const d = deps({
    request: async (_path, { body }) => {
      calls += 1;
      idTokens.push(body.idToken);
      if (calls === 1) throw Object.assign(new Error('firestore_timeout'), { code: 'firestore_timeout' });
      return { token: 'session-token', user: { id: 'ABC', onboarded: true } };
    },
  });
  const outcome = await finishSignIn('apple', { user: '001234.apple.user', idToken: 'apple-jwt' }, d);
  assert.equal(calls, 2);
  assert.deepEqual(idTokens, ['apple-jwt', 'apple-jwt']);
  assert.equal(outcome.screen, 'main');
  assert.equal(outcome.token, 'session-token');
  assert.equal(d.saved, 'session-token');
});

test('finishSignIn clears a partially saved session when refresh fails', async () => {
  const d = deps({
    request: async () => ({ token: 'session-token', user: { id: 'ABC', onboarded: true } }),
  });
  d.refresh = async () => { throw Object.assign(new Error('boom'), { code: 'sign_in_required' }); };
  const outcome = await finishSignIn('apple', { user: '001234.apple.user' }, d);
  assert.equal(outcome.screen, 'login');
  assert.match(outcome.notice, /sign_in_required/);
  assert.equal(d.saved, null);
});
