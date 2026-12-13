import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';

// One owner per shared surface, so new UI reuses it instead of re-implementing it.
const OWNERS = [
  [/expo-glass-effect|\bGlass(View|Container)\b/, 'GlassPill.js', 'Liquid Glass surfaces: render <GlassPill>'],
  [/zIndex:\s*30\b/, 'Snackbar.js', 'toasts: render <Snackbar>'],
  [/\bcomposerLift\b/, ['Snackbar.js', 'ChatScreen.js'], 'toast lift: Snackbar reads it, only ChatScreen writes it'],
  [/menu-layer|menu-backdrop/, 'ChatScreen.js', 'popovers: render inside the ChatScreen menu layer'],
];

export function reuseHits(file, source) {
  return source.split('\n').flatMap((text, i) => OWNERS
    .filter(([re, owner]) => ![owner].flat().includes(file) && re.test(text) && !/^\s*\/\//.test(text))
    .map(([, owner, why]) => ({ file, line: i + 1, owner: [owner].flat().join(' / '), why })));
}

test('shared surfaces have one owner: glass, snackbar, and the menu layer are reused, not re-made', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).flatMap((f) => reuseHits(f, readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], hits.map((h) => h.file + ':' + h.line + ' belongs to ' + h.owner + ' (' + h.why + ')').join('\n'));
});

test('reuse guard flags a second owner', () => {
  assert.equal(reuseHits('X.js', "import { GlassView } from 'expo-glass-effect';").length, 1);
  assert.equal(reuseHits('X.js', 'wrap: { zIndex: 30 }').length, 1);
  assert.equal(reuseHits('X.js', '<Pressable testID="menu-backdrop" />').length, 1);
  assert.equal(reuseHits('GlassPill.js', "import { GlassView } from 'expo-glass-effect';").length, 0);
});

test('no StyleSheet.absoluteFillObject: RN 0.88 removed it, so a spread is {} on iOS and the menu layer collapsed to 0px', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).filter((f) => /absoluteFillObject/.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], 'use StyleSheet.absoluteFill instead');
});
