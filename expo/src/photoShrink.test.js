import assert from 'node:assert/strict';
import test from 'node:test';
import { PHOTO_MAX_EDGE, encodedPhoto, fitPhotoSize } from './photoShrink.js';
import { ensureMessagePhoto } from './clipboardPhoto.js';

test('fitPhotoSize caps the long edge and leaves smaller photos alone', () => {
  assert.deepEqual(fitPhotoSize(4032, 3024), { width: 2048, height: 1536 });
  assert.deepEqual(fitPhotoSize(800, 600), { width: 800, height: 600 });
  assert.equal(PHOTO_MAX_EDGE, 2048);
});

test('encodedPhoto keeps WebP only when the encoder emitted WebP', () => {
  const webp = 'data:image/webp;base64,UklGRg==';
  const jpeg = 'data:image/jpeg;base64,/9j/';
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(encodedPhoto(webp, jpeg), webp);
  assert.equal(encodedPhoto(png, jpeg), jpeg);
});

test('a photo that already fits is still replaced by the compressor', async () => {
  const original = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const shrunk = 'data:image/jpeg;base64,/9j/4AAQ';
  assert.equal(await ensureMessagePhoto(original, { compress: async () => shrunk }), shrunk);
});
