import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
const screen = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const nativeFont = readFileSync(new URL('./fontInstall.js', import.meta.url), 'utf8');
const webFont = readFileSync(new URL('./fontInstall.web.js', import.meta.url), 'utf8');

test('bubble body is a read-only TextInput so iOS can range-select', () => {
  assert.match(source, /<TextInput editable=\{false\} multiline scrollEnabled=\{false\} showSoftInputOnFocus=\{false\} value=\{message\.body\} style=\{styles\.bubbleText\} \/>/);
  assert.doesNotMatch(source, /<Text selectable/);
  assert.doesNotMatch(source, /onLongPress/);
  assert.doesNotMatch(source, /delayLongPress/);
  assert.match(source, /accessibilityLabel="Message actions"/);
  assert.match(source, /onReportIncoming\?\.\(message\.id\)/);
  assert.match(source, /onBlockIncoming\?\.\(\)/);
  assert.match(source, /accessibilityLabel="Retry send"/);
  assert.match(screen, /onReportIncoming=/);
  assert.match(screen, /onBlockIncoming=/);
  assert.match(nativeFont, /TextInput/);
  assert.match(webFont, /TextInput/);
});
