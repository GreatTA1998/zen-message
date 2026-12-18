import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bubbleFill, bubbleMode, linkParts } from './messageBubble.js';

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

test('bubble fill depends only on delivery mode and light/dark theme, never on sender direction', () => {
  const fills = ['anytime', 'scheduled', 'realtime'].map((i) => [bubbleFill(i, 'light'), bubbleFill(i, 'dark')]);
  // zen, defer and live are three distinct fills in each theme
  assert.equal(new Set(fills.map((f) => f[0])).size, 3);
  assert.equal(new Set(fills.map((f) => f[1])).size, 3);
  // legacy aliases resolve to the same fill as their mode
  assert.equal(bubbleFill('timely', 'light'), bubbleFill('anytime', 'light'));
  assert.equal(bubbleFill('receiveBy', 'dark'), bubbleFill('scheduled', 'dark'));
  assert.equal(bubbleFill('urgent', 'light'), bubbleFill('realtime', 'light'));
  // pre-#362 soft palette: zen crisp frosted white, live pastel lavender; no inverted slate live fill
  assert.equal(bubbleFill('anytime', 'light'), 'rgba(255,255,255,0.92)');
  assert.equal(bubbleFill('realtime', 'light'), 'rgba(227,230,245,0.94)');
  const tm = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
  const bubble = readFileSync(new URL('./messageBubble.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tm + bubble, /#1E293B|#E2E8F0/i);
  // the fill is chosen without looking at incoming/outgoing, and the tail uses the very same fill
  assert.match(tm, /const fill = bubbleFill\(message\.intent, mode\);/);
  assert.doesNotMatch(tm, /fill = [^;]*incoming/);
  assert.match(tm, /tailFill, \{ borderBottomColor: fill \}/);
  assert.doesNotMatch(bubble, /incoming|outgoing|isMe|direction/);
});
