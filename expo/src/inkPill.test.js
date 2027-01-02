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
  LENS_MAX_STRETCH,
  LENS_SCALE,
  lensLabelScale,
  lensStretch,
  lensThumbScale,
} from './inkPill.js';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('S1 pill keeps theme quiet inactive labels and one active fill across intents', () => {
  const light = inkPillPalette({ mode: 'light', quiet: '#6a6a6a' });
  assert.equal(light.inactiveText, '#6a6a6a');
  assert.equal(light.thumbShadow, undefined, 'shadow-free thumb');
  assert.ok(!light.trackBg && !light.trackShadow, 'no recessed track container');

  const dark = inkPillPalette({ mode: 'dark', quiet: '#9AA3B5' });
  assert.equal(dark.inactiveText, '#9AA3B5');

  assert.deepEqual(INK_PILL_SPRING, { stiffness: 340, damping: 38, mass: 1, overshootClamping: true });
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
  assert.equal(snapSlot(0.35, 6), 1);
  assert.equal(snapSlot(1.65, -6), 1);
  assert.equal(snapSlot(-0.2, -10), 0);
  assert.equal(snapSlot(2.2, 10), 2);
});

test('inkSendTone returns a send tone for every intent', () => {
  for (const idx of [0, 1, 2]) {
    for (const mode of ['light', 'dark']) {
      const tone = inkSendTone(mode, idx);
      assert.equal(typeof tone.bg, 'string');
      assert.equal(typeof tone.fg, 'string');
    }
  }
});

test('ComposerFooter wires slidable InkPillSwitcher with spring thumb, drag PanResponder, and intact testIDs', () => {
  const composer = src('./ComposerFooter.js');
  assert.match(composer, /function InkPillSwitcher/);
  assert.match(composer, /PanResponder\.create/);
  assert.match(composer, /withSpring\(.*INK_PILL_SPRING\)/);
  assert.match(composer, /<GlassLens moving=\{moving\} mode=\{mode\} \/>/);
  assert.match(src('./GlassPill.js'), /backgroundColor: moving \? tk\.intentThumbGlass\.moving : tk\.intentThumb/);
  assert.match(composer, /send: \{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' \}/);
  assert.match(composer, /testID="intent-switcher"/);
  assert.match(composer, /testID="intent-thumb"/);
  assert.match(composer, /testID=\{`intent-\$\{item\.id\}`\}/);
});

test('InkPillSwitcher labels are plain Text without auto-shrink, and live has no dot (native iOS regression)', () => {
  const composer = src('./ComposerFooter.js');
  const switcher = composer.slice(composer.indexOf('function InkPillSwitcher'), composer.indexOf('function ScheduledChoices'));
  assert.doesNotMatch(switcher, /adjustsFontSizeToFit|minimumFontScale/);
  assert.doesNotMatch(switcher, /Animated\.Text/);
  assert.match(switcher, /<Text numberOfLines=\{1\} style=/);
  assert.match(composer, /minHeight: INK_PILL_HEIGHT/);
  assert.doesNotMatch(composer, /intentSlot: \{[^}]*[^-]height: INK_PILL_HEIGHT/);
  assert.doesNotMatch(composer, /intent-live-dot|liveDot|livePulse/);
  assert.doesNotMatch(src('./inkPill.js'), /liveDot/);
  assert.doesNotMatch(composer, /trackBg|trackShadow|thumbShadow/);
  assert.match(composer, /intentTextSelected: \{ fontWeight: '600' \}/);
  const intentText = composer.match(/intentText: \{([^}]*)\}/)[1];
  assert.doesNotMatch(intentText, /lineHeight/);
});

test('compactDeferLabel keeps today times intact and shortens tomorrow to fit the 1/3 pill slot', () => {
  assert.equal(compactDeferLabel('5pm'), '5pm');
  assert.equal(compactDeferLabel('8am tomorrow'), '8am+');
  assert.equal(compactDeferLabel(''), 'defer');
});


test('snapSlot picks the nearest of the three slots and clamps to the ends', () => {
  assert.equal(snapSlot(0.2), 0);
  assert.equal(snapSlot(0.6), 1);
  assert.equal(snapSlot(1.7), 2);
  assert.equal(snapSlot(-0.2), 0);
  assert.equal(snapSlot(2.3), 2);
  assert.equal(snapSlot(0.4, 6), 1); // a flick carries the thumb onward
  assert.equal(snapSlot(1.6, -6), 1);
});

test('lensStretch grows with drag speed, is symmetric, and clamps at LENS_MAX_STRETCH', () => {
  assert.equal(lensStretch(0), 0);
  assert.ok(lensStretch(2) > 0 && lensStretch(2) < lensStretch(4));
  assert.equal(lensStretch(-4), lensStretch(4));
  assert.equal(lensStretch(8), LENS_MAX_STRETCH);
  assert.equal(lensStretch(100), LENS_MAX_STRETCH);
  assert.equal(lensStretch(NaN), 0);
  assert.equal(lensStretch(undefined), 0);
});

test('lens scale: solid at rest, ~1.12 lifted, jelly stretch only while lifted', () => {
  assert.deepEqual(lensThumbScale(0, 0.1), { scaleX: 1, scaleY: 1 });
  const up = lensThumbScale(1, 0);
  assert.ok(Math.abs(up.scaleX - LENS_SCALE) < 1e-9 && Math.abs(up.scaleY - LENS_SCALE) < 1e-9);
  const jelly = lensThumbScale(1, 0.1);
  assert.ok(jelly.scaleX > up.scaleX && jelly.scaleY < up.scaleY);
  assert.equal(lensLabelScale(0, 1, 1), 1);
  assert.ok(lensLabelScale(1, 1, 1) > 1.1);
  assert.equal(lensLabelScale(1, 0, 2), 1);
});
