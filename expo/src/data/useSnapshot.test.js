import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./useSnapshot.js', import.meta.url), 'utf8');

test('useSnapshot clears value/ready on ref change and on listener error', () => {
  assert.match(source, /export function useSnapshot/);
  assert.match(source, /const EMPTY = \{ value: undefined, ready: false, error: null \}/);
  assert.match(source, /useEffect\(\(\) => \{\s*set\(EMPTY\);/s);
  assert.match(source, /set\(\{ value: undefined, ready: false, error \}\)/);
  assert.doesNotMatch(source, /set\(\(p\) => \(\{ \.\.\.p, error \}\)\)/);
});
