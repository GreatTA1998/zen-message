import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ContactStrip.js', import.meta.url), 'utf8');

test('notify stars are twice the prior size with room in the strip', () => {
  assert.match(source, /name="star" size=\{22\}/);
  assert.doesNotMatch(source, /name="star" size=\{11\}/);
  assert.match(source, /contactStar: \{ position: 'absolute', top: -6, right: -6 \}/);
  assert.match(source, /paddingTop: 20/);
  assert.match(source, /gap: 12/);
  assert.match(source, /minWidth: 64/);
});
