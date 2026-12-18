import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('one outline icon family: +, draw, camera, photo, send, reply, edit, delete use Feather outlines', () => {
  const composer = src('./ComposerFooter.js'), menu = src('./MessageActions.js'), icons = src('./OutlineIcons.js');
  assert.doesNotMatch(composer + menu, /MaterialIcons/);
  assert.match(composer, /<PlusIcon /);
  assert.match(composer, /testID="attach-menu"/);
  assert.match(src('./ChatScreen.js'), /testID="attach-popover"/);
  assert.match(composer, /icon: 'edit-3'/);
  assert.match(composer, /icon: 'camera'/);
  assert.match(composer, /icon: 'image'/);
  assert.match(composer, /<OutlineIcon name="send"/);
  assert.match(menu, /icon: 'corner-up-left'/);
  assert.match(menu, /icon: 'edit-2'/);
  assert.match(menu, /icon: 'trash-2'/);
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
  assert.match(composer, /inkThumb: \{ position: 'absolute'/);
});

test('composer footer is strictly single-line with one + attach button, zen/defer/live intents, and centred send', () => {
  const composer = src('./ComposerFooter.js');
  assert.match(composer, /intentSlot: \{[^}]*flexWrap: 'nowrap'/);
  assert.match(composer, /boxTools: \{[^}]*alignItems: 'center'/);
  assert.match(composer, /attachButton: \{ width: 34, height: 34/);
  assert.match(composer, /send: \{ width: 34, height: 34/);
  assert.match(composer, /composerCardGeometry/);
});

test('full-width non-island frosted top sheet over per-chat scenery and floating composer edge', () => {
  const screen = src('./ChatScreen.js');
  assert.match(screen, /testID="chat-scene"/);
  assert.match(screen, /<GlassPill pointerEvents="none" testID="top-sheet" style=\{StyleSheet\.absoluteFill\} \/>/);
  assert.match(screen, /style=\{\[styles\.top, topFx, \{ paddingTop: insets\.top \}\]\}/);
  assert.match(screen, /top: \{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4, borderBottomWidth: StyleSheet\.hairlineWidth/);
  assert.doesNotMatch(screen, /top-island|topIsland|islandDivider|paddingHorizontal: 14 \}/);
  assert.match(src('./ComposerFooter.js'), /0 0 0 0\.5px rgba\(255,255,255,0\.78\)/);
  assert.match(src('./GlassPill.js'), /glassEffectStyle="regular" tintColor=\{composer \? composerTint : undefined\}/);
});

test('clutter-free feed: centered time-jump dividers, no per-message timestamp/more rows, long-press menu with Reply auto-focus split', () => {
  const trigger = src('./RecursiveMessage.js'), msg = src('./ThreadMessage.js'), screen = src('./ChatScreen.js');
  assert.doesNotMatch(trigger, /more-vertical|corner-up-left|messageTime/);
  assert.match(msg, /testID=\{'time-divider-' \+ message\.id\}/);
  assert.match(msg, /onLongPress/);
  assert.match(msg, /onContextMenu/);
  assert.match(screen, /onReplies=\{\(\) => openReplies\(depth, item\.id, \{ focus: false \}\)\}/);
  assert.match(screen, /openReplies\(depth \?\? 0, id, \{ focus: true \}\)/);
  assert.match(screen, /autoFocus=\{focusTarget === item\.id\}/);
});
