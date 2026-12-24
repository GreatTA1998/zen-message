import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const chat = src('ChatScreen.js'), composer = src('ComposerFooter.js');

test('defer time menu: composer reports its open state and closes on the shared dismiss signal', () => {
  assert.match(composer, /useEffect\(\(\) => \{ deferChange\.current\?\.\(timesOpen\); \}, \[timesOpen\]\)/);
  assert.match(composer, /useEffect\(\(\) => \(\) => deferChange\.current\?\.\(false\), \[\]\)/);
  assert.match(composer, /useEffect\(\(\) => \{ if \(deferDismiss\) setTimesOpen\(false\); \}, \[deferDismiss\]\)/);
  assert.match(chat, /deferDismiss=\{deferDismiss\} onDeferMenuChange=\{setDeferOpen\}/);
});

test('defer time menu: outside tap reuses the menu-backdrop, placed behind the composer so the card stays tappable', () => {
  // Same backdrop element as the other menus, rendered inside stage right before the footer.
  assert.match(chat, /\{deferMenuOpen \? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress=\{closeAllMenus\} style=\{StyleSheet\.absoluteFill\} \/> : null\}\n\s*\{showComposer \? <View style=\{\[styles\.footer/);
  assert.match(chat, /testID="menu-layer"[\s\S]*?<Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress=\{closeAllMenus\}/);
  // While only the defer menu is open the stage rises above the header (zIndex 4) and menu layer (zIndex 10), so header/strip taps hit the backdrop.
  assert.match(chat, /deferMenuOpen = deferOpen && !layerOpen/);
  assert.match(chat, /<View style=\{\[styles\.stage, deferMenuOpen && styles\.deferStage\]\}/);
  assert.match(chat, /deferStage: \{ zIndex: 11 \}/);
  assert.match(chat, /footer: \{ position: 'absolute', left: 0, right: 0, zIndex: 2 \}/);
  // Backdrop and Escape / Android back close every menu including the defer grid.
  assert.match(chat, /closeAllMenus = \(\) => \{ closeMenus\(\); closeDeferMenu\(\); \}/);
  assert.match(chat, /layerOpen \|\| deferMenuOpen \? closeAllMenus\(\) : setReplyingTo\(null\)/);
});

test('defer time menu: opening another menu closes it, but composer-internal attach closes do not', () => {
  assert.match(chat, /toggleSchedule = \(\) => \{ closeDeferMenu\(\);/);
  assert.match(chat, /toggleAccount = \(\) => \{ closeDeferMenu\(\);/);
  assert.match(chat, /if \(!same && anchor\) \{ closeDeferMenu\(\); setAttachMenu/);
  // Choosing defer calls onAttachMenu(key, null) -> toggleAttach -> closeMenus; closeMenus must not dismiss the defer grid it just opened.
  assert.doesNotMatch(chat, /const closeMenus = \(\) => \{[^}]*Defer/);
  assert.match(composer, /const chooseIntent = [\s\S]*?onAttachMenu\?\.\(testID, null\)/);
});

test('hold message menu: outside taps beside the narrower action card pass through to the menu-backdrop', () => {
  const actions = src('MessageActions.js');
  // The hold menu wrapper is as wide as the reaction bar (332pt) but the action card is only 196pt; without box-none the empty space beside the card swallowed taps.
  assert.match(actions, /<View\s+testID="message-menu"\s+pointerEvents="box-none"/);
  assert.match(actions, /holdWrap: \{ position: 'absolute', gap: 8 \}/);
  // The layer lets passthrough touches reach the backdrop, and the backdrop closes every menu.
  assert.match(chat, /testID="menu-layer" pointerEvents="box-none"/);
  assert.match(chat, /\{menuOpen \|\| msgMenu \|\| contactMenu \|\| attachMenu \? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress=\{closeAllMenus\}/);
  assert.match(chat, /const closeMenus = \(\) => \{[^}]*setMsgMenu\(null\)/);
  // menu-layer (zIndex 10) sits above the header (4) and composer footer (2), so taps over them dismiss too.
  assert.match(chat, /layer: \{ \.\.\.StyleSheet\.absoluteFill, zIndex: 10 \}/);
});
