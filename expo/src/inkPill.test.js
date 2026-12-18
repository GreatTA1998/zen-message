import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { INTENTS } from './delivery.js';
import {
  INK_PILL_HEIGHT,
  INK_PILL_PAD,
  INK_PILL_PALETTE,
  INK_PILL_SPRING,
  inkPillPalette,
  compactDeferLabel,
  inkSendTone,
  intentIndex,
  rubberBand,
  slotWidth,
  snapSlot,
} from './inkPill.js';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('Option A Ink Pill palette defines distinct semantic fills for zen, defer, and live in light and dark mode', () => {
  for (const mode of ['light', 'dark']) {
    const p = inkPillPalette(mode);
    assert.equal(p.fill.length, 3);
    assert.equal(p.text.length, 3);
    assert.equal(new Set(p.fill).size, 3, `${mode} fills must all be distinct`);
    assert.ok(p.trackBg && p.thumbShadow && p.liveDot && p.sendFg);
  }
  assert.deepEqual(INK_PILL_PALETTE.light.fill, ['#2F4F4F', '#C08A3E', '#E4604F']);
  assert.deepEqual(INK_PILL_PALETTE.dark.fill, ['#86ABA1', '#E2B568', '#FF7A68']);
  assert.deepEqual(INK_PILL_SPRING, { stiffness: 260, damping: 20, mass: 1 });
  assert.equal(INK_PILL_HEIGHT, 36);
});

test('intentIndex maps stored delivery ids to slots 0, 1, 2 and defaults safely to 0', () => {
  assert.equal(intentIndex(INTENTS, 'anytime'), 0);
  assert.equal(intentIndex(INTENTS, 'scheduled'), 1);
  assert.equal(intentIndex(INTENTS, 'realtime'), 2);
  assert.equal(intentIndex(INTENTS, 'unknown'), 0);
});

test('slotWidth divides track width cleanly across 3 slots inside padding', () => {
  assert.equal(slotWidth(246, 3, INK_PILL_PAD), 80);
  assert.equal(slotWidth(0, 3, INK_PILL_PAD), 0);
});

test('rubberBand passes interior positions through and applies 0.35x resistance clamped at edges', () => {
  assert.equal(rubberBand(0), 0);
  assert.equal(rubberBand(1), 1);
  assert.equal(rubberBand(2), 2);
  assert.ok(rubberBand(-0.5) < 0 && rubberBand(-0.5) > -0.25);
  assert.equal(rubberBand(-2), -0.25);
  assert.ok(rubberBand(2.5) > 2 && rubberBand(2.5) < 2.25);
  assert.equal(rubberBand(5), 2.25);
});

test('snapSlot snaps with flick velocity and clamps to [0, 2]', () => {
  assert.equal(snapSlot(0.2, 0), 0);
  assert.equal(snapSlot(0.6, 0), 1);
  assert.equal(snapSlot(1.6, 0), 2);
  // Fast flick right from near 0.35 crosses into 1
  assert.equal(snapSlot(0.35, 6), 1);
  // Fast flick left from near 1.65 crosses into 1
  assert.equal(snapSlot(1.65, -6), 1);
  assert.equal(snapSlot(-0.2, -10), 0);
  assert.equal(snapSlot(2.2, 10), 2);
});

test('inkSendTone keeps zen default and tints defer/live to match the Ink Pill', () => {
  assert.equal(inkSendTone('light', 0), null);
  assert.equal(inkSendTone('dark', 0), null);
  assert.deepEqual(inkSendTone('light', 1), { bg: '#C08A3E', fg: '#FFFFFF' });
  assert.deepEqual(inkSendTone('light', 2), { bg: '#E4604F', fg: '#FFFFFF' });
  assert.deepEqual(inkSendTone('dark', 1), { bg: '#E2B568', fg: '#0E1117' });
  assert.deepEqual(inkSendTone('dark', 2), { bg: '#FF7A68', fg: '#0E1117' });
});

test('ComposerFooter wires slidable InkPillSwitcher with spring thumb, live dot, drag PanResponder, and intact testIDs', () => {
  const composer = src('./ComposerFooter.js');
  assert.match(composer, /function InkPillSwitcher/);
  assert.match(composer, /PanResponder\.create/);
  assert.match(composer, /withSpring\(.*INK_PILL_SPRING\)/);
  assert.match(composer, /interpolateColor\(pos\.value, \[0, 1, 2\], palette\.fill\)/);
  assert.match(composer, /testID="intent-switcher"/);
  assert.match(composer, /testID="intent-thumb"/);
  assert.match(composer, /testID="intent-live-dot"/);
  assert.match(composer, /testID=\{`intent-\$\{item\.id\}`\}/);
  assert.match(composer, /adjustsFontSizeToFit minimumFontScale=\{0\.8\}/);
});

test('compactDeferLabel keeps today times intact and shortens tomorrow to fit the 1/3 pill slot', () => {
  assert.equal(compactDeferLabel('5pm'), '5pm');
  assert.equal(compactDeferLabel('8am tomorrow'), '8am tom');
  assert.equal(compactDeferLabel(''), 'defer');
});
