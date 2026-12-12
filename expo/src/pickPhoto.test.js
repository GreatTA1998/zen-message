import assert from 'node:assert/strict';
import test from 'node:test';
import { messagePhoto, photoFromPickerAsset } from './delivery.js';
import { PHOTO_PAYLOAD_LIMIT, dataUrlPayloadLength, ensureMessagePhoto } from './clipboardPhoto.js';
import { PHOTO_QUALITY } from './photoShrink.js';
import { readFileSync } from 'node:fs';

test('HEIC picker assets normalize to JPEG data URLs', () => {
  const asset = {
    type: 'image',
    mimeType: 'image/heic',
    base64: 'aGVsbG8=',
  };
  assert.equal(photoFromPickerAsset(asset), 'data:image/jpeg;base64,aGVsbG8=');
});

test('messagePhoto accepts HEIC labels and stores JPEG', () => {
  assert.equal(messagePhoto('data:image/heic;base64,abcd'), 'data:image/jpeg;base64,abcd');
});

test('picker assets without base64 are ignored', () => {
  assert.equal(photoFromPickerAsset({ type: 'image', mimeType: 'image/jpeg', uri: 'file:///x' }), null);
});

test('R39 a camera-size photo over the payload cap is kept, then compressed under the cap', async () => {
  const base64 = 'A'.repeat(PHOTO_PAYLOAD_LIMIT + 1);
  const asset = { type: 'image', mimeType: 'image/jpeg', base64, width: 4032, height: 3024 };
  const picked = photoFromPickerAsset(asset);
  assert.equal(messagePhoto(picked), null);
  assert.ok(dataUrlPayloadLength(picked) > PHOTO_PAYLOAD_LIMIT);
  const photo = await ensureMessagePhoto(picked, { compress: async (url) => {
    assert.equal(url, picked);
    return 'data:image/jpeg;base64,abcd';
  } });
  assert.equal(photo, 'data:image/jpeg;base64,abcd');
  assert.ok(dataUrlPayloadLength(photo) <= PHOTO_PAYLOAD_LIMIT);
  assert.equal(await ensureMessagePhoto(picked, { compress: async () => picked }), null);
});

test('R43 a picked photo that cannot be prepared is not dropped silently', () => {
  const pick = readFileSync(new URL('./pickPhoto.js', import.meta.url), 'utf8');
  const chat = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
  const host = readFileSync(new URL('./PhotoShrinkHost.native.js', import.meta.url), 'utf8');
  assert.match(pick, /photo_prepare_failed/);
  assert.match(chat, /Could not prepare photo/);
  assert.match(host, /useRenderInContext: true/);
  assert.doesNotMatch(host, /left: -8000/);
});

test('R39 picker asks for the same lower quality the compressor uses', () => {
  const src = readFileSync(new URL('./pickPhoto.js', import.meta.url), 'utf8');
  assert.match(src, /quality: PHOTO_QUALITY/);
  assert.equal(PHOTO_QUALITY < 0.92, true);
});
