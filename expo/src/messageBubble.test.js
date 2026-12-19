import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bubbleMode, isLiveIntent, linkParts } from './messageBubble.js';

test('linkParts splits http(s) URLs out of message text and leaves trailing punctuation plain', () => {
  const drive = 'https://drive.google.com/file/d/1umb6vCClqlcj42HoKg77e5sxzcJaPBW5/view?usp=sharing';
  assert.deepEqual(linkParts(drive), [{ text: drive, url: drive }]);
  assert.deepEqual(linkParts('see https://a.com/x. and http://b.org, ok'), [
    { text: 'see ' }, { text: 'https://a.com/x', url: 'https://a.com/x' }, { text: '. and ' }, { text: 'http://b.org', url: 'http://b.org' }, { text: ', ok' },
  ]);
  assert.deepEqual(linkParts('no links here'), [{ text: 'no links here' }]);
  assert.deepEqual(linkParts(''), []);
  assert.deepEqual(linkParts(null), []);
});

test('native bubble keeps the selectable TextInput and lets iOS detect links; web renders links in a new tab', () => {
  const src = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
  assert.match(src, /<TextInput key={message\.body} editable=\{false\} multiline scrollEnabled=\{false\} showSoftInputOnFocus=\{false\} dataDetectorTypes="link"/);
  assert.match(src, /href=\{p\.url\} hrefAttrs=\{\{ target: '_blank', rel: 'noopener noreferrer' \}\}/);
});

test('bubble mode comes from the delivery intent, including legacy aliases', () => {
  for (const i of ['anytime', 'timely', undefined, 'unknown']) assert.equal(bubbleMode(i), 'zen');
  for (const i of ['scheduled', 'receiveBy']) assert.equal(bubbleMode(i), 'defer');
  for (const i of ['realtime', 'urgent']) assert.equal(bubbleMode(i), 'live');
});

test('isLiveIntent identifies realtime and legacy urgent intents', () => {
  assert.equal(isLiveIntent('realtime'), true);
  assert.equal(isLiveIntent('urgent'), true);
  for (const i of ['anytime', 'timely', 'scheduled', 'receiveBy', undefined, null, '']) {
    assert.equal(isLiveIntent(i), false);
  }
});

test('ThreadMessage uses high-contrast 0.96 bubbles and unified inverted slate fill for live messages', () => {
  const tm = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
  assert.match(tm, /rgba\(255,255,255,0\.96\)/);
  assert.match(tm, /rgba\(30,36,48,0\.96\)/);
  assert.match(tm, /rgba\(235,237,252,0\.96\)/);
  assert.match(tm, /rgba\(46,38,68,0\.96\)/);
  assert.match(tm, /liveFill = mode === 'dark' \? '#E2E8F0' : '#1E293B'/);
  assert.match(tm, /liveText: \{ color: mode === 'dark' \? '#0F172A' : '#FFFFFF' \}/);
  assert.match(tm, /liveLink: \{ color: mode === 'dark' \? '#1D4ED8' : '#93C5FD', textDecorationLine: 'underline' \}/);
  assert.match(tm, /liveMasked: \{ color: mode === 'dark' \? 'rgba\(15,23,42,0\.55\)' : 'rgba\(255,255,255,0\.65\)' \}/);
  assert.match(tm, /tailFill, \{ borderBottomColor: fill \}/);
});
