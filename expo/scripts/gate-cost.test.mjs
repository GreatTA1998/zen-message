import assert from 'node:assert/strict';
import test from 'node:test';
import { preflight } from './gate-cost.mjs';

test('preflight names load and disk failures', () => {
  assert.equal(preflight({ load1: 2, cpus: 8, freeBytes: 30 * 1024 ** 3 }), null);
  assert.match(preflight({ load1: 9, cpus: 8, freeBytes: 30 * 1024 ** 3 }), /load average 9 is above 8/);
  assert.match(preflight({ load1: 1, cpus: 8, freeBytes: 19 * 1024 ** 3 }), /free disk 19G is under 20G/);
});
