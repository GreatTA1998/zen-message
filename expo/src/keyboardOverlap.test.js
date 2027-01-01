import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyboardOverlap, keyboardTop, webKeyboardOverlap } from './keyboardOverlap.js';
import { composerFootBottom, COMPOSER_INNER_BOTTOM } from './composerGeometry.js';

// Window coordinates, y down. Each case: window height, keyboard top, and what the platform puts in the keyboard event.
const cases = [
  // iPhone with a 34pt home indicator: screenY is the keyboard top, height is the full keyboard height.
  { name: 'iOS with home indicator', window: 874, resting: 874, keyboardTop: 874 - 336, screenY: 874 - 336, height: 336, safe: 34 },
  { name: 'iOS with home indicator and QuickType bar', window: 874, resting: 874, keyboardTop: 874 - 384, screenY: 874 - 384, height: 384, safe: 34 },
  { name: 'iOS home-button phone', window: 667, resting: 667, keyboardTop: 667 - 260, screenY: 667 - 260, height: 260, safe: 0 },
  // Android edge-to-edge, window not resized: screenY = window bottom - nav bar, height = keyboard - nav bar.
  { name: 'Android 3-button nav', window: 915, resting: 915, keyboardTop: 915 - 330, screenY: 915 - 48, height: 330 - 48, safe: 48 },
  { name: 'Android gesture nav', window: 915, resting: 915, keyboardTop: 915 - 330, screenY: 915 - 24, height: 330 - 24, safe: 24 },
  { name: 'Android no nav inset', window: 915, resting: 915, keyboardTop: 915 - 330, screenY: 915, height: 330, safe: 0 },
  // Android adjustResize that really shrank the window: container bottom is already the keyboard top, screenY = visible bottom = keyboard top.
  { name: 'Android adjustResize, window already shrunk', window: 915 - 330, resting: 915, keyboardTop: 915 - 330, screenY: 915 - 330, height: 330 - 48, safe: 48 },
];

for (const c of cases) {
  test(`${c.name}: overlap is the distance from the container bottom to the keyboard top`, () => {
    const overlap = keyboardOverlap({ containerBottom: c.window, restingBottom: c.resting, screenY: c.screenY, height: c.height, visible: true });
    assert.equal(overlap, c.window - c.keyboardTop);
  });

  test(`${c.name}: composer card bottom ends ${COMPOSER_INNER_BOTTOM}pt above the keyboard`, () => {
    const overlap = keyboardOverlap({ containerBottom: c.window, restingBottom: c.resting, screenY: c.screenY, height: c.height, visible: true });
    const foot = composerFootBottom({ bottomInset: c.safe, keyboardOpen: true });
    const cardBottom = c.window - overlap - foot - COMPOSER_INNER_BOTTOM;
    assert.equal(cardBottom, c.keyboardTop - COMPOSER_INNER_BOTTOM);
  });
}

test('keyboard hidden: no overlap, whatever the last event said', () => {
  assert.equal(keyboardOverlap({ containerBottom: 874, restingBottom: 874, screenY: 538, height: 336, visible: false }), 0);
  assert.equal(keyboardOverlap({ containerBottom: 915, restingBottom: 915, visible: false }), 0);
});

test('web: visual viewport overlap, and 0 when the layout viewport already resized', () => {
  assert.equal(webKeyboardOverlap(800, { height: 500, offsetTop: 0 }), 300);
  assert.equal(webKeyboardOverlap(800, { height: 480, offsetTop: 20 }), 300);
  assert.equal(webKeyboardOverlap(500, { height: 500, offsetTop: 0 }), 0);
  assert.equal(webKeyboardOverlap(800, null), 0);
});

test('keyboard top: screenY when it is a keyboard height above the bottom, otherwise screenY minus the reported height', () => {
  assert.equal(keyboardTop({ containerBottom: 874, screenY: 538, height: 336 }), 538);
  assert.equal(keyboardTop({ containerBottom: 915, screenY: 867, height: 282 }), 585);
});

test('safe-area inset only applies while the keyboard is hidden', () => {
  assert.equal(composerFootBottom({ os: 'android', bottomInset: 48, keyboardOpen: false }), 48);
  assert.equal(composerFootBottom({ os: 'android', bottomInset: 48, keyboardOpen: true }), 0);
  assert.equal(composerFootBottom({ os: 'ios', bottomInset: 34, keyboardOpen: true }), 0);
});

test('keyboard overlap has no platform branch', () => {
  const src = readFileSync(new URL('./keyboardOverlap.js', import.meta.url), 'utf8');
  const pure = src;
  assert.doesNotMatch(pure, /Platform|safeBottom|insets/);
  assert.doesNotMatch(src, /safeBottom/);
});
