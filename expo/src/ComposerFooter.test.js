import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./ComposerFooter.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');

test('composer listens for web image paste on the composer bar, not every page field', () => {
  assert.match(source, /document\.addEventListener\('paste'/);
  assert.match(source, /shouldHandleComposerPaste/);
  assert.match(source, /preventDefault/);
  assert.match(source, /imageFilesFromClipboardData/);
  assert.match(source, /composer-bar/);
});

test('native composer wraps the TextInput with expo-paste-input for system Paste', () => {
  assert.match(source, /TextInputWrapper/);
  assert.match(source, /expo-paste-input/);
  assert.match(source, /payload\?\.type !== 'images'/);
  assert.match(source, /onPastePhoto\(\{ uris: payload\.uris \}\)/);
});

test('ChatScreen adopts a pasted photo on the existing setPhoto path with the attachBusy guard', () => {
  assert.match(chat, /const pastePhoto = async/);
  assert.match(chat, /if \(attachBusy\.current\) return/);
  assert.match(chat, /photoFromPastePayload/);
  assert.match(chat, /setSticker\(null\); setPhoto\(next\)/);
  assert.match(chat, /onPastePhoto: pastePhoto/);
  assert.match(chat, /appendPastedText/);
});
