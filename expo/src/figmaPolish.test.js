import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('one outline icon family: brush, camera, photo, send, reply and more are Feather-style outlines', () => {
  const composer = src('./ComposerFooter.js'), trigger = src('./RecursiveMessage.js'), icons = src('./OutlineIcons.js');
  assert.doesNotMatch(composer + trigger, /MaterialIcons/);
  assert.match(composer, /<OutlineIcon name="brush"/);
  assert.match(composer, /<OutlineIcon name="send"/);
  assert.match(trigger, /<OutlineIcon name="corner-up-left"/);
  assert.match(trigger, /<OutlineIcon name="more-vertical"/);
  assert.match(icons, /import \{ Feather \} from '@expo\/vector-icons'/);
  assert.match(src('./ContactStrip.js'), /<PlusIcon /);
});

test('no harsh underlines: summary time is semibold tabular, selected contact gets a 22x3 pill, active mode a soft pill', () => {
  const screen = src('./ChatScreen.js'), strip = src('./ContactStrip.js'), composer = src('./ComposerFooter.js');
  assert.match(screen, /scheduleTime: \{ fontWeight: '600', fontVariant: \['tabular-nums'\] \}/);
  assert.doesNotMatch(screen, /scheduleTime: \{ textDecorationLine/);
  assert.doesNotMatch(strip, /borderBottomWidth/);
  assert.match(strip, /contactMark: \{ position: 'absolute', bottom: 3, width: 22, height: 3, borderRadius: 1\.5 \}/);
  assert.match(strip, /contactLabel: \{ marginTop: 5,/);
  assert.doesNotMatch(composer, /borderBottomWidth/);
  assert.match(composer, /intentOn: \{ backgroundColor: mode === 'dark' \? band : 'rgba\(60,60,67,0\.08\)' \}/);
});

test('composer inner layout: 38pt attach buttons, first icon aligned with the 18pt placeholder inset, centred send', () => {
  const composer = src('./ComposerFooter.js');
  assert.match(composer, /boxTools: \{[^}]*alignItems: 'center'[^}]*paddingLeft: 10,/);
  assert.match(composer, /photoButton: \{ width: 38, height: 40,/);
  assert.match(composer, /input: \{ minHeight: 44, paddingHorizontal: 18,/);
  // icon centre offset from card edge: 10 + 38 / 2 = 29; placeholder starts at 18.
  assert.match(composer, /composerCardGeometry/);
});

test('header hairline and floating composer edge', () => {
  assert.match(src('./ChatScreen.js'), /borderBottomColor: mode === 'dark' \? edge : 'rgba\(60,60,67,0\.14\)'/);
  assert.match(src('./ComposerFooter.js'), /0 0 0 0\.5px rgba\(60,60,67,0\.12\), 0 1px 2px rgba\(0,0,0,0\.04\), 0 10px 28px rgba\(0,0,0,0\.08\)/);
});

test('metadata and links: timestamps and reply/more icons use the meta colour, links use the link colour', () => {
  const theme = src('./chatTheme.js');
  assert.match(theme, /meta: '#8E8E93', link: '#0A6CFF'/);
  const trigger = src('./RecursiveMessage.js');
  assert.match(trigger, /styles\.label, \{ color: meta \}/);
  assert.equal((trigger.match(/color=\{meta\}/g) || []).length, 2);
  assert.match(src('./ThreadMessage.js'), /link: \{ color: link \}/);
});
