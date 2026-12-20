import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bubbleColors, linkParts } from './messageBubble.js';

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

test('bubble colors depend only on sender direction and light/dark theme', () => {
  const tm = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
  assert.match(tm, /const \{ fill, text, link \} = bubbleColors\(incoming, mode\);/);
  assert.match(tm, /tailFill, \{ borderBottomColor: fill \}/);
  assert.notEqual(bubbleColors(true, 'light').fill, bubbleColors(false, 'light').fill);
});
