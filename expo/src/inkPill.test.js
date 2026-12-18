import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { INTENTS } from './delivery.js';
import { bubbleFill } from './messageBubble.js';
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
    assert.ok(p.sendFg);
    assert.equal(p.thumbShadow, undefined, 'shadow-free thumb');
    assert.equal(p.inactiveText, mode === 'light' ? 'rgba(28, 28, 28, 0.76)' : 'rgba(242, 244, 248, 0.80)');
    assert.ok(!p.trackBg && !p.trackShadow, 'no recessed track container');
    // Pill fills come straight from the chat bubble fills (existing theme colors take precedence)
    assert.deepEqual(p.fill, ['anytime', 'scheduled', 'realtime'].map((i) => bubbleFill(i, mode)));
  }
  assert.equal(new Set(inkPillPalette({ mode: 'light', ink: '#1c1c1c' }).text).size, 1);
  assert.equal(inkPillPalette({ mode: 'light', ink: '#1c1c1c' }).text[0], '#1c1c1c');
  assert.equal(inkPillPalette({ mode: 'dark', ink: '#ABCDEF' }).text[0], '#ABCDEF', 'selected label follows the active theme ink');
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
  assert.deepEqual(inkSendTone('light', 1), { bg: bubbleFill('scheduled', 'light'), fg: '#1c1c1c' });
  assert.deepEqual(inkSendTone('light', 2), { bg: bubbleFill('realtime', 'light'), fg: '#1c1c1c' });
  assert.deepEqual(inkSendTone('dark', 1), { bg: bubbleFill('scheduled', 'dark'), fg: '#F2F4F8' });
  assert.deepEqual(inkSendTone('dark', 2), { bg: bubbleFill('realtime', 'dark'), fg: '#F2F4F8' });
});

test('ComposerFooter wires slidable InkPillSwitcher with spring thumb, drag PanResponder, and intact testIDs', () => {
  const composer = src('./ComposerFooter.js');
  assert.match(composer, /function InkPillSwitcher/);
  assert.match(composer, /PanResponder\.create/);
  assert.match(composer, /withSpring\(.*INK_PILL_SPRING\)/);
  assert.match(composer, /interpolateColor\(pos\.value, \[0, 1, 2\], palette\.fill\)/);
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
  assert.match(composer, /intentTextSelected: \{ fontWeight: '700' \}/);
  const intentText = composer.match(/intentText: \{([^}]*)\}/)[1];
  assert.doesNotMatch(intentText, /lineHeight/);
});

test('compactDeferLabel keeps today times intact and shortens tomorrow to fit the 1/3 pill slot', () => {
  assert.equal(compactDeferLabel('5pm'), '5pm');
  assert.equal(compactDeferLabel('8am tomorrow'), '8am+');
  assert.equal(compactDeferLabel(''), 'defer');
});
