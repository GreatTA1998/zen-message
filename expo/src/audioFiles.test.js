import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUDIO_MAX_BYTES, audioFallbackBody, isAudioFallbackBody, sanitizeAudioFileName, validateAudioFile,
} from './audioFiles.js';
import {
  audioMediaPath, audioMediaRef, isAnyMediaRef, isAudioMediaRef, isMediaRef, mediaIdFor, resolveAudioType,
} from './mediaRef.js';
import { createStorageMedia, offloadMedia } from './mediaStorage.js';
import { messageDoc } from './data/schema.js';
import { messageBubbleParts } from './messageBubble.js';
import { activeAudioPlaybackId, claimAudioPlayback, formatAudioDuration, releaseAudioPlayback } from './audioPlayback.js';

test('audio content-type normalization accepts all supported formats and rejects others', () => {
  assert.deepEqual(resolveAudioType('audio/x-m4a'), { mime: 'audio/mp4', ext: 'm4a' });
  assert.deepEqual(resolveAudioType('audio/mp4'), { mime: 'audio/mp4', ext: 'm4a' });
  assert.deepEqual(resolveAudioType('audio/aac'), { mime: 'audio/aac', ext: 'aac' });
  assert.deepEqual(resolveAudioType('audio/mp3'), { mime: 'audio/mpeg', ext: 'mp3' });
  assert.deepEqual(resolveAudioType('audio/mpeg'), { mime: 'audio/mpeg', ext: 'mp3' });
  assert.deepEqual(resolveAudioType('audio/x-wav'), { mime: 'audio/wav', ext: 'wav' });
  assert.deepEqual(resolveAudioType('audio/caf'), { mime: 'audio/x-caf', ext: 'caf' });
  assert.deepEqual(resolveAudioType('application/ogg'), { mime: 'audio/ogg', ext: 'ogg' });
  assert.deepEqual(resolveAudioType('audio/x-flac'), { mime: 'audio/flac', ext: 'flac' });
  // Extension fallback when MIME is missing/generic
  assert.deepEqual(resolveAudioType('application/octet-stream', 'memo.m4a'), { mime: 'audio/mp4', ext: 'm4a' });
  assert.equal(resolveAudioType('video/mp4', 'clip.mp4'), null);
  assert.equal(resolveAudioType('application/pdf', 'doc.pdf'), null);
  assert.equal(resolveAudioType('image/png', 'pic.png'), null);
});

test('validateAudioFile enforces format and 25 MB cap and sanitizes filenames', () => {
  const ok = validateAudioFile({ uri: 'file:///tmp/demo.m4a', name: '../path/My Track.m4a', mimeType: 'audio/x-m4a', size: 4200, duration: 12.345 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.file, { uri: 'file:///tmp/demo.m4a', name: 'My Track.m4a', mime: 'audio/mp4', size: 4200, duration: 12.35 });

  const tooBig = validateAudioFile({ uri: 'file:///tmp/huge.wav', name: 'huge.wav', mimeType: 'audio/wav', size: AUDIO_MAX_BYTES });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.error, /25 MB/);

  const badType = validateAudioFile({ uri: 'file:///tmp/vid.mp4', name: 'vid.mp4', mimeType: 'video/mp4', size: 100 });
  assert.equal(badType.ok, false);

  assert.equal(sanitizeAudioFileName('', 'mp3'), 'audio.mp3');
});

test('audio media refs stay distinct from image media refs', () => {
  const path = audioMediaPath('42', mediaIdFor('local-1', 'file'), 'audio/x-m4a');
  assert.equal(path, 'media/42/local-1-f.m4a');
  const ref = audioMediaRef(path);
  assert.equal(ref, 'zen-media:media/42/local-1-f.m4a');
  assert.equal(isAudioMediaRef(ref), true);
  assert.equal(isAnyMediaRef(ref), true);
  assert.equal(isMediaRef(ref), false);
});

test('messageDoc populates old-client fallback body and messageBubbleParts suppresses duplicate text bubble', () => {
  const file = { ref: 'zen-media:media/07/local-1-f.m4a', name: 'piano.m4a', mime: 'audio/mp4', size: 1234, duration: 9.5 };
  const docNoCaption = messageDoc({ from: '07', to: '42', body: '', file, intent: 'anytime', createdAt: 100 });
  assert.equal(docNoCaption.body, 'Audio: piano.m4a');
  assert.deepEqual(docNoCaption.file, file);
  assert.equal(isAudioFallbackBody(docNoCaption.body, docNoCaption.file), true);
  assert.deepEqual(messageBubbleParts(docNoCaption), ['file']);

  // Older clients that ignore `file` still render `body` as a text bubble.
  assert.deepEqual(messageBubbleParts({ body: docNoCaption.body }), ['text']);

  // With a real caption, new clients render both the audio bubble and the caption text bubble.
  const docWithCaption = messageDoc({ from: '07', to: '42', body: 'Check this riff', file, intent: 'anytime', createdAt: 101 });
  assert.equal(docWithCaption.body, 'Check this riff');
  assert.deepEqual(messageBubbleParts(docWithCaption), ['file', 'text']);
  assert.equal(audioFallbackBody({ name: '' }), 'Audio: Audio file');
});

test('offloadMedia uploads audio files via resumable Storage REST API (putFile)', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init?.method || 'GET', headers: init?.headers });
    if (url === 'file:///tmp/clip.mp3') {
      return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer };
    }
    if (url.includes('?name=')) {
      return { ok: true, status: 200, headers: { get: (k) => (k === 'x-goog-upload-url' ? 'https://upload.example/session-1' : null) } };
    }
    if (url === 'https://upload.example/session-1') {
      return { ok: true, status: 200, json: async () => ({ downloadTokens: 'tok-audio' }) };
    }
    throw new Error('unexpected url: ' + url);
  };
  const storage = createStorageMedia({ host: 'https://storage.example', bucket: 'bkt', auth: async () => ({ uid: '07', token: 'jwt' }), fetchImpl });
  const out = await offloadMedia(
    { clientId: 'local-9', body: '', file: { uri: 'file:///tmp/clip.mp3', name: 'clip.mp3', mime: 'audio/mp3', duration: 4.2 } },
    { putFile: (id, f) => storage.putFile(id, f) },
  );
  assert.equal(out.file.ref, 'zen-media:media/07/local-9-f.mp3');
  assert.equal(out.file.mime, 'audio/mpeg');
  assert.equal(out.file.size, 4);
  assert.equal(out.file.duration, 4.2);
  assert.equal(calls.some((c) => c.url.includes('media%2F07%2Flocal-9-f.mp3')), true);
});

test('audioPlayback pauses previous player when another audio file starts playing', () => {
  let pausedA = 0, pausedB = 0;
  claimAudioPlayback('msg-a', () => { pausedA += 1; });
  assert.equal(activeAudioPlaybackId(), 'msg-a');
  claimAudioPlayback('msg-b', () => { pausedB += 1; });
  assert.equal(pausedA, 1);
  assert.equal(pausedB, 0);
  assert.equal(activeAudioPlaybackId(), 'msg-b');
  releaseAudioPlayback('msg-b');
  assert.equal(activeAudioPlaybackId(), null);

  assert.equal(formatAudioDuration(0), '');
  assert.equal(formatAudioDuration(5), '0:05');
  assert.equal(formatAudioDuration(83.4), '1:23');
  assert.equal(formatAudioDuration(3724), '1:02:04');
});
