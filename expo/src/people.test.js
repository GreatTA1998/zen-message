import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  CODE_FORMAT,
  CODE_LENGTH,
  LOOKUP_MAX,
  accountCode,
  avatarGlyph,
  avatarSeed,
  avatarTone,
  firstName,
  isCode,
  isLookupCode,
  normalizeCode,
} from './people.js';

const plus = readFileSync(new URL('./PlusView.js', import.meta.url), 'utf8');

test('blob mint stays two digits; lookup accepts wide numerics and legacy letters', () => {
  assert.equal(CODE_LENGTH, 2);
  assert.equal(LOOKUP_MAX, 8);
  assert.equal(CODE_FORMAT.source, String.raw`^\d{2}$`);
  assert.equal(normalizeCode('  07 '), '07');
  assert.equal(isCode('07'), true);
  assert.equal(isCode('7'), false);
  assert.equal(isCode('007'), false);
  assert.equal(isCode('SZB'), false);
  assert.equal(isLookupCode('SZB'), true);
  assert.equal(isLookupCode('ABI'), false);
  assert.equal(isLookupCode('K7L'), false);
  assert.equal(isLookupCode('07'), true);
  assert.equal(isLookupCode('042'), true);
  assert.equal(isCode('K7-'), false);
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

test('an account keeps the same 2-digit ID; exhaustion returns null', () => {
  const first = accountCode('google', 'google-user-laptop');
  const again = accountCode('google', 'google-user-laptop');
  const other = accountCode('apple', 'apple-user-phone');
  assert.equal(again, first);
  assert.notEqual(other, first);
  assert.equal(isCode(first), true);
  const taken = new Set();
  for (let i = 0; i < 100; i += 1) {
    const code = accountCode('fill', `subject-${i}`, (c) => taken.has(c));
    assert.equal(isCode(code), true);
    taken.add(code);
  }
  assert.equal(taken.size, 100);
  assert.equal(accountCode('fill', 'overflow', (c) => taken.has(c)), null);
  assert.equal(firstName('Ada Lovelace'), 'Ada');
  assert.equal(firstName('  '), '');
  assert.equal(avatarSeed('07'), avatarSeed('07'));
  assert.notEqual(avatarSeed('07'), avatarSeed('08'));
  assert.deepEqual(avatarTone('07'), avatarTone('07'));
  assert.equal(avatarGlyph('Ada', '07'), 'AD');
  assert.equal(avatarGlyph('', '07'), '07');
});
