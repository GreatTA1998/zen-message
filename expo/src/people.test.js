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
});

test('ADD enables for numeric or legacy letter IDs; number-pad with letter paste fallback', () => {
  assert.match(plus, /isLookupCode\(normalized\) && normalized !== normalizeCode\(code\)/);
  assert.match(plus, /keyboardType="number-pad"/);
  assert.match(plus, /LOOKUP_MAX/);
  assert.doesNotMatch(plus, /match\?\.found/);
  assert.match(plus, /No one has that ID\./);
  assert.match(plus, /result\?\.error/);
  assert.match(plus, /Could not look up that ID\./);
  assert.match(plus, /if \(err\) setStatus\(err\)/);
  assert.equal(isLookupCode('07'), true);
  assert.equal(isLookupCode('SZB'), true);
  assert.equal(isLookupCode('PPX'), true);
});


test('Add shows Adding… and ignores repeat taps while the request is in flight; the found name stays visible', () => {
  assert.match(plus, /\{adding \? 'Adding…' : 'Add'\}/);
  assert.match(plus, /disabled=\{!ready \|\| adding\}/);
  assert.match(plus, /if \(!ready \|\| addingRef\.current\) return;/);
  assert.doesNotMatch(plus, /setStatus\('…'\);\s*const err/);
});
