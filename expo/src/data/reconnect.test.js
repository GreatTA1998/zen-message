import assert from 'node:assert/strict';
import test from 'node:test';
import { createReconnector, isForegroundReturn, watchForegroundReconnect, watchNotificationOpenReconnect } from './reconnect.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('reconnect cycles disable then enable, and coalesces concurrent calls into one run', async () => {
  const calls = [];
  const gate = deferred();
  const reconnect = createReconnector({
    getDb: () => 'db',
    disable: async (db) => { calls.push('disable ' + db); await gate.promise; },
    enable: async (db) => { calls.push('enable ' + db); },
  });
  const a = reconnect(), b = reconnect(), c = reconnect();
  assert.equal(a, b); assert.equal(b, c);
  gate.resolve();
  assert.equal(await a, true);
  assert.deepEqual(calls, ['disable db', 'enable db']);
});

test('reconnect is throttled for 2s after a finished run, then allowed again', async () => {
  let t = 10_000, runs = 0;
  const reconnect = createReconnector({ getDb: () => ({}), disable: async () => { runs += 1; }, enable: async () => {}, now: () => t });
  assert.equal(await reconnect(), true);
  t += 1999;
  assert.equal(await reconnect(), false);
  assert.equal(runs, 1);
  t += 1;
  assert.equal(await reconnect(), true);
  assert.equal(runs, 2);
});

test('enableNetwork always runs, even when disableNetwork throws; never rejects', async () => {
  const calls = [];
  const reconnect = createReconnector({ getDb: () => ({}), disable: async () => { throw new Error('boom'); }, enable: async () => { calls.push('enable'); } });
  assert.equal(await reconnect(), true);
  assert.deepEqual(calls, ['enable']);
  let enables = 0;
  const flaky = createReconnector({ getDb: () => ({}), disable: async () => {}, enable: async () => { enables += 1; if (enables === 1) throw new Error('x'); } });
  assert.equal(await flaky(), true);
  assert.equal(enables, 2);
});

test('no db: nothing runs', async () => {
  let runs = 0;
  const reconnect = createReconnector({ getDb: () => null, disable: async () => { runs += 1; }, enable: async () => { runs += 1; } });
  assert.equal(await reconnect(), false);
  assert.equal(runs, 0);
});

test('foreground return is only background/inactive to active', () => {
  assert.equal(isForegroundReturn('background', 'active'), true);
  assert.equal(isForegroundReturn('inactive', 'active'), true);
  assert.equal(isForegroundReturn('active', 'active'), false);
  assert.equal(isForegroundReturn('active', 'background'), false);
  assert.equal(isForegroundReturn(undefined, 'active'), false);
});

test('AppState wiring reconnects on return, not on cold start; notification tap reconnects', () => {
  let handler, runs = 0;
  const appState = { currentState: 'active', addEventListener: (_, h) => { handler = h; return { remove() {} }; } };
  watchForegroundReconnect(appState, () => { runs += 1; });
  handler('inactive'); handler('active');
  assert.equal(runs, 1);
  handler('background'); handler('active');
  assert.equal(runs, 2);
  let tap;
  watchNotificationOpenReconnect({ addNotificationResponseReceivedListener: (h) => { tap = h; return { remove() {} }; } }, () => { runs += 1; });
  tap({});
  assert.equal(runs, 3);
  assert.doesNotThrow(() => watchNotificationOpenReconnect({}, () => {}));
});
