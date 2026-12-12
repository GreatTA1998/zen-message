import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { memoryStorage } from './testing/memoryStorage.js';
import { FONT_KEY, loadFont, scaledStyle, setFont } from './fontPrefs.js';

test('font scale and bold persist locally and apply to text style', async () => {
  const mem = memoryStorage();
  await loadFont(mem);
  setFont({ scale: 1.25, bold: true });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(await mem.getItem(FONT_KEY)), { scale: 1.25, bold: true });
  assert.deepEqual(await loadFont(mem), { scale: 1.25, bold: true });
  assert.deepEqual(scaledStyle({ fontSize: 16, lineHeight: 20 }), {
    fontSize: 20, lineHeight: 25, fontWeight: '700',
  });
  const menu = readFileSync(new URL('./ChatSettings.js', import.meta.url), 'utf8');
  assert.match(menu, /font-scale/);
  assert.match(menu, /Bold font/);
  assert.doesNotMatch(menu, /UPDATE_EXPLAIN|app-build-explain|force-quit/);
  assert.match(readFileSync(new URL('./fontText.web.js', import.meta.url), 'utf8'), /wrapFont/);
  assert.match(readFileSync(new URL('../metro.config.js', import.meta.url), 'utf8'), /fontText/);
});
