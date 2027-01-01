import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMPOSER_MARGIN, SCREEN_CORNER_RADIUS, composerCardGeometry, composerFootBottom, composerGaps } from './composerGeometry.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('rounded iPhone at rest: left, right and bottom gaps are equal and radius + margin = screen corner radius', () => {
  const g = composerGaps({ os: 'ios', bottomInset: 34 });
  assert.equal(g.left, COMPOSER_MARGIN);
  assert.equal(g.left, g.right);
  assert.equal(g.right, g.bottom);
  assert.equal(g.bottom, 20);
  assert.equal(g.borderRadius + g.left, SCREEN_CORNER_RADIUS);
  assert.equal(g.borderCurve, 'continuous');
});

test('keyboard open keeps the side margin (no width jump) and a 10pt gap above the keyboard top the container was lifted to', () => {
  for (const [os, inset] of [['ios', 34], ['ios', 0], ['web', 0], ['android', 0], ['android', 48]]) {
    const g = composerGaps({ os, bottomInset: inset, keyboardOpen: true });
    assert.equal(g.left, COMPOSER_MARGIN);
    assert.equal(g.bottom, 10);
  }
});

test('web and flat screens: equal left, right and bottom margins', () => {
  for (const os of ['web', 'ios', 'android']) {
    const g = composerGaps({ os, bottomInset: 0 });
    assert.equal(g.left, g.right);
    assert.equal(g.right, g.bottom);
    assert.equal(g.borderCurve, 'continuous');
  }
});

test('footer offset never double-counts the safe area: resting rounded uses m - inner bottom, independent of the 34pt inset', () => {
  assert.equal(composerFootBottom({ bottomInset: 34 }), 10);
  assert.equal(composerFootBottom({ bottomInset: 21 }), 10);
  assert.equal(composerCardGeometry({ os: 'ios', bottomInset: 34 }).marginHorizontal, 20);
});

test('main composer and footer use the shared geometry', () => {
  const chat = src('./ChatScreen.js'), card = src('./ComposerFooter.js');
  assert.match(chat, /footBottom = composerFootBottom\(\{ os: Platform\.OS, bottomInset: insets\.bottom, keyboardOpen: lifted \}\)/);
  assert.match(card, /composerCardGeometry\(\{ os: Platform\.OS, bottomInset: insets\.bottom \}\)/);
  assert.match(card, /marginBottom: 10/);
});

test('Android composer clears 3-button and gesture navigation without changing the keyboard gap', () => {
  for (const bottomInset of [16, 24, 48]) {
    const resting = composerGaps({ os: 'android', bottomInset });
    assert.ok(resting.bottom >= bottomInset + 10);
    const typing = composerGaps({ os: 'android', bottomInset, keyboardOpen: true });
    assert.equal(typing.bottom, 10);
    for (const os of ['ios', 'web']) assert.equal(composerGaps({ os, bottomInset }).bottom, 20);
  }
});
