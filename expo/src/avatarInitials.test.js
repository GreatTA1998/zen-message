import assert from 'node:assert/strict';
import test from 'node:test';
import { avatarGlyph, avatarInitialsStyle, isWideGlyph } from './people.js';

test('wide glyph detection covers CJK, kana, hangul and full-width, not Latin', () => {
  for (const g of ['台中', '台', 'あい', '김민', 'ＡＢ']) assert.equal(isWideGlyph(g), true, g);
  for (const g of ['DE', 'HO', 'zj', '•', '']) assert.equal(isWideGlyph(g), false, g);
});

test('Latin initials keep the original size and are untouched by the text-size setting here', () => {
  for (const disk of [18, 36, 40, 54, 88]) {
    for (const scale of [1, 1.25, 1.5]) assert.deepEqual(avatarInitialsStyle('DE', disk, scale), { fontSize: Math.round(disk * 0.34) });
  }
});

test('two wide initials render at ~0.35x the disc at every text size, with a disc-sized centred line box', () => {
  const glyph = avatarGlyph('台中家', 'x');
  assert.equal(glyph, '台中');
  for (const disk of [18, 36, 40, 54, 88]) {
    for (const scale of [1, 1.125, 1.25, 1.375, 1.5]) {
      const st = avatarInitialsStyle(glyph, disk, scale);
      const rendered = st.fontSize * scale, renderedLine = st.lineHeight * scale;
      assert.ok(Math.abs(rendered - disk * 0.35) < 1e-9, `${disk} ${scale}`);
      assert.ok(Math.abs(renderedLine - disk) < 1e-9);
      // Two PingFang glyphs advance 2em; keep that within ~72% of the disc so the circle's curve leaves padding.
      assert.ok(2 * rendered <= disk * 0.72);
      assert.equal(st.includeFontPadding, false);
      assert.equal(st.textAlign, 'center');
    }
  }
});

test('a single wide initial may be larger but still fits', () => {
  const st = avatarInitialsStyle('台', 54, 1.5);
  assert.ok(Math.abs(st.fontSize * 1.5 - 54 * 0.46) < 1e-9);
});

test('mixed wide + Latin pair is treated as wide; invalid scale falls back to 1', () => {
  assert.ok(Math.abs(avatarInitialsStyle('台A', 54, 1).fontSize - 54 * 0.35) < 1e-9);
  assert.ok(Math.abs(avatarInitialsStyle('台中', 54, 0).fontSize - 54 * 0.35) < 1e-9);
});
