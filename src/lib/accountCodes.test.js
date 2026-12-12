import assert from 'node:assert/strict';
import test from 'node:test';
import { nextAccountCode } from './accountCodes.js';

test('nextAccountCode stays two digits until that width is full', () => {
  assert.equal(nextAccountCode('x', 'y', () => false).length, 2);
});
