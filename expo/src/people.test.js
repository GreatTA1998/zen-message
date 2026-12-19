import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CODE_LENGTH,
  LOOKUP_MAX,
  isLookupCode,
  normalizeCode,
} from './people.js';

test('blob mint stays two digits; lookup accepts wide numerics and legacy letters', () => {
  assert.equal(CODE_LENGTH, 2);
  assert.equal(LOOKUP_MAX, 8);
  assert.equal(normalizeCode('  07 '), '07');
  assert.equal(isLookupCode('SZB'), true);
  assert.equal(isLookupCode('ABI'), false);
  assert.equal(isLookupCode('K7L'), false);
  assert.equal(isLookupCode('07'), true);
  assert.equal(isLookupCode('042'), true);
  assert.equal(isLookupCode('PPX'), true);
});
