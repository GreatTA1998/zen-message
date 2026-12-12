import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ThreadMessage.js', import.meta.url), 'utf8');
const screen = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');

test('bubble text is selectable and long-press does not open Report or Block', () => {
  assert.match(source, /<Text selectable style=\{styles\.bubbleText\}>/);
  assert.doesNotMatch(source, /onLongPress/);
  assert.doesNotMatch(source, /delayLongPress/);
  assert.match(source, /accessibilityLabel="Message actions"/);
  assert.match(source, /onReportIncoming\?\.\(message\.id\)/);
  assert.match(source, /onBlockIncoming\?\.\(\)/);
  assert.match(source, /accessibilityLabel="Retry send"/);
  assert.match(screen, /onReportIncoming=/);
  assert.match(screen, /onBlockIncoming=/);
});
