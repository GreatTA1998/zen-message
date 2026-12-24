import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  CODE_LENGTH,
  LOOKUP_MAX,
  isLookupCode,
  normalizeCode,
} from './people.js';

const plus = readFileSync(new URL('./PlusView.js', import.meta.url), 'utf8');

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


test('Add shows Adding… and ignores repeat taps while the request is in flight; the found name stays visible', () => {
  assert.match(plus, /\{adding \? 'Adding…' : 'Add'\}/);
  assert.match(plus, /disabled=\{!ready \|\| adding\}/);
  assert.match(plus, /if \(!ready \|\| addingRef\.current\) return;/);
  assert.doesNotMatch(plus, /setStatus\('…'\);\s*const err/);
});
