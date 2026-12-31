import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShareOutboxItems, normalizeSharedPayload, parseConversationIdFromShareUrl, pickInitialShareTarget,
} from './shareIntent.js';

test('parseConversationIdFromShareUrl extracts valid Zen UIDs and group IDs', () => {
  assert.equal(
    parseConversationIdFromShareUrl('com.greatta1998.zenmessage://dataUrl=key?nonce=abc&conversationId=42#media'),
    '42',
  );
  assert.equal(
    parseConversationIdFromShareUrl('com.greatta1998.zenmessage://dataUrl=key?nonce=abc&conversationId=g1002#text'),
    'G1002',
  );
  assert.equal(
    parseConversationIdFromShareUrl('com.greatta1998.zenmessage://dataUrl=key?nonce=abc&conversationId=ABC#file'),
    'ABC',
  );
  assert.equal(
    parseConversationIdFromShareUrl('com.greatta1998.zenmessage://dataUrl=key?nonce=abc&conversationId=not-an-id#text'),
    null,
  );
  assert.equal(
    parseConversationIdFromShareUrl('com.greatta1998.zenmessage://dataUrl=key?nonce=abc#text'),
    null,
  );
});

test('normalizeSharedPayload classifies photos, audio files, text/URLs, and unsupported videos', () => {
  const payload = normalizeSharedPayload(
    {
      type: 'media',
      text: 'Listen to this',
      webUrl: 'https://example.com/song',
      files: [
        { path: '/var/mobile/photo.jpg', fileName: 'photo.jpg', mimeType: 'image/jpeg', size: 1024 },
        { path: '/var/mobile/voice.m4a', fileName: 'voice.m4a', mimeType: 'audio/x-m4a', size: 8192, duration: 15.2 },
        { path: '/var/mobile/clip.mov', fileName: 'clip.mov', mimeType: 'video/quicktime', size: 50000 },
      ],
    },
    'com.greatta1998.zenmessage://dataUrl=key?nonce=1&conversationId=07#media',
  );

  assert.equal(payload.preselectedChatId, '07');
  assert.equal(payload.text, 'Listen to this\nhttps://example.com/song');
  assert.equal(payload.photos.length, 1);
  assert.equal(payload.photos[0].uri, 'file:///var/mobile/photo.jpg');
  assert.equal(payload.audioFiles.length, 1);
  assert.equal(payload.audioFiles[0].mime, 'audio/mp4');
  assert.equal(payload.audioFiles[0].duration, 15.2);
  assert.equal(payload.unsupportedFiles.length, 1);
  assert.equal(payload.unsupportedFiles[0].fileName, 'clip.mov');

  // Does not duplicate webUrl when text already contains it
  const linkOnly = normalizeSharedPayload({ type: 'weburl', text: 'See https://zen.app', webUrl: 'https://zen.app', files: null });
  assert.equal(linkOnly.text, 'See https://zen.app');

  // Empty payload returns null
  assert.equal(normalizeSharedPayload({ type: null, text: '   ', webUrl: null, files: [] }), null);
});

test('pickInitialShareTarget matches preselected chat ID against active contacts', () => {
  const contacts = [{ id: '07', firstName: 'Mom' }, { id: 'G1000', firstName: 'Family' }];
  assert.deepEqual(pickInitialShareTarget('07', contacts), contacts[0]);
  assert.deepEqual(pickInitialShareTarget('g1000', contacts), contacts[1]);
  assert.equal(pickInitialShareTarget('99', contacts), null);
  assert.equal(pickInitialShareTarget(null, contacts), null);
});

test('buildShareOutboxItems attaches caption once and preserves multi-item order', () => {
  const target = { id: '07', firstName: 'Mom' };
  const items = buildShareOutboxItems({
    target,
    text: 'Two items',
    shrunkPhotos: ['data:image/jpeg;base64,AA=='],
    audioFiles: [{ uri: 'file:///a.mp3', name: 'a.mp3', mime: 'audio/mpeg' }],
    now: () => 1000,
    randomId: () => 'rnd',
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].photo, 'data:image/jpeg;base64,AA==');
  assert.equal(items[0].body, 'Two items');
  assert.equal(items[1].file.name, 'a.mp3');
  assert.equal(items[1].body, '');

  const textOnly = buildShareOutboxItems({ target, text: 'Just a link', now: () => 2000, randomId: () => 't' });
  assert.equal(textOnly.length, 1);
  assert.equal(textOnly[0].body, 'Just a link');
  assert.equal(textOnly[0].photo, null);
  assert.equal(textOnly[0].file, null);
});
