import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendPastedText,
  bytesToDataUrl,
  captionTextFromClipboard,
  ensureMessagePhoto,
  imageFilesFromClipboardData,
  isEditableField,
  photoFromClipboardData,
  photoFromPastePayload,
  plainTextFromClipboardData,
  shouldHandleComposerPaste,
} from './clipboardPhoto.js';
const PHOTO_PAYLOAD_LIMIT = 900000, dataUrlPayloadLength = (v) => (/base64,(.*)$/.exec(v) || ['', ''])[1].length;
import { messagePhoto } from './delivery.js';

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function imageFile(type = 'image/png', dataUrl = TINY_PNG) {
  const base64 = dataUrl.split(',')[1];
  const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  return {
    name: type === 'image/jpeg' ? 'shot.jpg' : 'shot.png',
    type,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

function clipboard({ files = [], items = null, text = '' } = {}) {
  return {
    files,
    items: items || [],
    getData: (type) => (type === 'text/plain' ? text : ''),
  };
}

function element(tag, { parent, contentEditable } = {}) {
  const el = { tagName: tag, isContentEditable: Boolean(contentEditable), contentEditable: contentEditable ? 'true' : 'false', children: [] };
  el.contains = (node) => {
    let cur = node;
    while (cur) {
      if (cur === el) return true;
      cur = cur.parent;
    }
    return false;
  };
  if (parent) {
    el.parent = parent;
    parent.children.push(el);
  }
  return el;
}

const SHRUNK = 'data:image/jpeg;base64,/9j/4AAQ';
const shrink = { compress: async () => SHRUNK };

test('image file paste becomes a messagePhoto data URL', async () => {
  const photo = await photoFromClipboardData(clipboard({ files: [imageFile('image/png')] }), shrink);
  assert.equal(photo, SHRUNK);
});

test('clipboard items image/* is accepted when files is empty', async () => {
  const file = imageFile('image/jpeg', 'data:image/jpeg;base64,aaaa');
  const photo = await photoFromClipboardData(clipboard({
    files: [],
    items: [{ kind: 'file', type: 'image/jpeg', getAsFile: () => file }],
  }), shrink);
  assert.equal(photo, SHRUNK);
});

test('text-only paste does not produce a photo and leaves text available', async () => {
  const data = clipboard({ text: 'hello there', items: [{ kind: 'string', type: 'text/plain' }] });
  assert.equal(await photoFromClipboardData(data), null);
  assert.equal(imageFilesFromClipboardData(data).length, 0);
  assert.equal(plainTextFromClipboardData(data), 'hello there');
});

test('non-image files and items are ignored', async () => {
  const data = clipboard({
    files: [{ name: 'notes.txt', type: 'text/plain', arrayBuffer: async () => new Uint8Array([1]).buffer }],
    items: [{ kind: 'file', type: 'application/pdf', getAsFile: () => ({ type: 'application/pdf', arrayBuffer: async () => new Uint8Array([1]).buffer }) }],
    text: 'ignored file',
  });
  assert.equal(await photoFromClipboardData(data), null);
  assert.equal(imageFilesFromClipboardData(data).length, 0);
});

test('image plus text attaches the image and keeps the caption text', async () => {
  const data = clipboard({ files: [imageFile()], text: 'look at this' });
  const photo = await photoFromClipboardData(data, shrink);
  assert.equal(photo, SHRUNK);
  assert.equal(captionTextFromClipboard(plainTextFromClipboardData(data)), 'look at this');
  assert.equal(appendPastedText('draft ', 'look at this'), 'draft look at this');
  assert.equal(appendPastedText('already look at this', 'look at this'), 'already look at this');
});

test('url-only or filename-only clipboard text is not treated as a caption', () => {
  assert.equal(captionTextFromClipboard('https://example.com/pic.png'), '');
  assert.equal(captionTextFromClipboard('shot.jpg'), '');
  assert.equal(captionTextFromClipboard('  '), '');
  assert.equal(captionTextFromClipboard('see https://example.com/pic.png please'), 'see https://example.com/pic.png please');
});

test('native photos resize with ImageManipulator.manipulate', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./clipboardPhoto.js', import.meta.url), 'utf8');
  const api = readFileSync(new URL('../node_modules/expo-image-manipulator/build/index.d.ts', import.meta.url), 'utf8');
  const native = readFileSync(new URL('../node_modules/expo-image-manipulator/build/ImageManipulator.types.d.ts', import.meta.url), 'utf8');
  assert.match(api, /ImageManipulator/);
  assert.match(native, /manipulate\(source/);
  assert.match(src, /ImageManipulator\.manipulate\(/);
  assert.doesNotMatch(src, /\{\s*manipulate\s*,/);
  assert.doesNotMatch(src, /PhotoShrinkHost/);
});

test('a fitting photo is compressed when a compressor is available', async () => {
  const photo = await ensureMessagePhoto(TINY_PNG, { compress: async () => 'data:image/webp;base64,UklGRg==' });
  assert.equal(photo, 'data:image/webp;base64,UklGRg==');
});

test('oversized image is compressed under the payload limit', async () => {
  const huge = `data:image/png;base64,${'A'.repeat(PHOTO_PAYLOAD_LIMIT + 12)}`;
  assert.equal(messagePhoto(huge), null);
  assert.ok(dataUrlPayloadLength(huge) > PHOTO_PAYLOAD_LIMIT);
  const photo = await ensureMessagePhoto(huge, { compress: async () => TINY_PNG });
  assert.equal(photo, messagePhoto(TINY_PNG));
  assert.ok(dataUrlPayloadLength(photo) <= PHOTO_PAYLOAD_LIMIT);
});

test('oversized image without a compressor is not silently accepted', async () => {
  const huge = `data:image/png;base64,${'A'.repeat(PHOTO_PAYLOAD_LIMIT + 12)}`;
  assert.equal(await ensureMessagePhoto(huge, { compress: async () => null }), null);
});

test('R41 an under-cap photo is recompressed, and a compressor that returns nothing drops it', async () => {
  const original = TINY_PNG;
  assert.ok(dataUrlPayloadLength(original) <= PHOTO_PAYLOAD_LIMIT);
  assert.equal(await ensureMessagePhoto(original, { compress: async () => original }), null);
  assert.equal(await ensureMessagePhoto(original, { compress: async () => null }), null);
  assert.equal(await ensureMessagePhoto(original, { compress: async () => SHRUNK }), SHRUNK);
});

test('R44 a compressor throw keeps the original when it still fits the payload cap', async () => {
  const original = TINY_PNG;
  assert.equal(await ensureMessagePhoto(original, { compress: async () => { throw new Error('manipulate'); } }), messagePhoto(original));
  const huge = `data:image/png;base64,${'A'.repeat(PHOTO_PAYLOAD_LIMIT + 12)}`;
  assert.equal(await ensureMessagePhoto(huge, { compress: async () => { throw new Error('manipulate'); } }), null);
});

test('multiple clipboard images attach the first', async () => {
  const first = imageFile('image/png');
  const second = imageFile('image/jpeg', 'data:image/jpeg;base64,bbbb');
  const photo = await photoFromClipboardData(clipboard({ files: [first, second] }), shrink);
  assert.equal(photo, SHRUNK);
});

test('native paste payload converts the first file URI through an injected reader', async () => {
  const photo = await photoFromPastePayload(
    { uris: ['file:///tmp/a.png', 'file:///tmp/b.png'] },
    { compress: async () => TINY_PNG },
  );
  assert.equal(photo, messagePhoto(TINY_PNG));
  const fromData = await photoFromPastePayload({ dataUrl: TINY_PNG }, shrink);
  assert.equal(fromData, SHRUNK);
});

test('HEIC bytes are labeled so messagePhoto can accept them, and unknown types can be transcoded', async () => {
  const heic = bytesToDataUrl(Uint8Array.from([1, 2, 3, 4]), 'image/heic');
  assert.equal(heic, 'data:image/heic;base64,AQIDBA==');
  assert.equal(messagePhoto(heic), 'data:image/jpeg;base64,AQIDBA==');
  const gif = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  assert.equal(messagePhoto(gif), null);
  assert.equal(await ensureMessagePhoto(gif, { compress: async () => TINY_PNG }), messagePhoto(TINY_PNG));
});

test('composer paste is ignored for other page fields and allowed when the composer is armed', () => {
  const composer = element('DIV');
  const input = element('TEXTAREA', { parent: composer });
  const other = element('TEXTAREA');
  const body = element('BODY');
  assert.equal(shouldHandleComposerPaste(composer, input, input, false), true);
  assert.equal(shouldHandleComposerPaste(composer, other, other, false), false);
  assert.equal(shouldHandleComposerPaste(composer, other, other, true), false);
  assert.equal(isEditableField(other), true);
  assert.equal(shouldHandleComposerPaste(composer, body, body, true), true);
  assert.equal(shouldHandleComposerPaste(composer, body, body, false), false);
  assert.equal(shouldHandleComposerPaste(null, input, input, true), false);
});
