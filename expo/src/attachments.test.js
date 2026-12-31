import test from 'node:test';
import assert from 'node:assert/strict';
import { FILE_MAX_BYTES, attachmentFallbackBody, attachmentKind, formatBytes, isAttachmentFallbackBody, storedAttachmentKind, storedExtFor, storedMimeFor, validateAttachment } from './attachments.js';
import { fileAttachment, messageDoc } from './data/schema.js';
import { isAnyMediaRef, isBlobMediaRef } from './mediaRef.js';
import { messageBubbleParts } from './messageBubble.js';

test('type routing: image, video, audio, other file', () => {
  assert.equal(attachmentKind({ mimeType: 'audio/mpeg', name: 'song.mp3' }), 'audio');
  assert.equal(attachmentKind({ mimeType: '', name: 'voice.m4a' }), 'audio');
  assert.equal(attachmentKind({ mimeType: 'video/quicktime', name: 'clip.mov' }), 'video');
  assert.equal(attachmentKind({ mimeType: '', name: 'clip.mp4' }), 'video');
  assert.equal(attachmentKind({ mimeType: 'application/pdf', name: 'report.pdf' }), 'file');
  assert.equal(attachmentKind({ mimeType: 'image/png', name: 'pic.png' }), 'file');
  assert.equal(attachmentKind({ mimeType: 'application/zip', name: 'a.zip' }), 'file');
});

test('stored attachments route by ref extension', () => {
  assert.equal(storedAttachmentKind({ ref: 'zen-media:media/u1/c-f.mp3', name: 'a.mp3', mime: 'audio/mpeg' }), 'audio');
  assert.equal(storedAttachmentKind({ ref: 'zen-media:media/u1/c-f.mov', name: 'a.mov', mime: 'video/quicktime' }), 'video');
  assert.equal(storedAttachmentKind({ ref: 'zen-media:media/u1/c-f.bin', name: 'report.pdf', mime: 'application/pdf' }), 'file');
  assert.equal(storedAttachmentKind({ uri: 'file:///x/v.mp4', kind: 'video' }), 'video');
  assert.equal(storedExtFor('video', 'video/quicktime', 'x.mov'), 'mov');
  assert.equal(storedExtFor('file', 'application/pdf', 'x.pdf'), 'bin');
  assert.equal(storedMimeFor('file', 'application/pdf', 'x.pdf'), 'application/octet-stream');
  assert.equal(storedMimeFor('video', 'video/quicktime', 'x.mov'), 'video/quicktime');
  assert.ok(isBlobMediaRef('zen-media:media/u1/c-f.bin') && isAnyMediaRef('zen-media:media/u1/c-f.mp4'));
});

test('size limits: 100 MB for videos and files, friendly errors beyond', () => {
  assert.equal(FILE_MAX_BYTES, 100 * 1024 * 1024);
  assert.equal(validateAttachment({ uri: 'file:///a.mp4', name: 'a.mp4', mimeType: 'video/mp4', size: FILE_MAX_BYTES }).ok, true);
  const big = validateAttachment({ uri: 'file:///a.mp4', name: 'a.mp4', mimeType: 'video/mp4', size: FILE_MAX_BYTES + 1 });
  assert.deepEqual([big.ok, big.error], [false, 'Videos must be under 100 MB.']);
  const bigFile = validateAttachment({ uri: 'file:///a.zip', name: 'a.zip', mimeType: 'application/zip', size: 150 * 1024 * 1024 });
  assert.deepEqual([bigFile.ok, bigFile.error], [false, 'Files must be under 100 MB.']);
  const bigAudio = validateAttachment({ uri: 'file:///a.mp3', name: 'a.mp3', mimeType: 'audio/mpeg', size: 26 * 1024 * 1024 });
  assert.equal(bigAudio.ok, false);
  const ok = validateAttachment({ uri: 'file:///r.pdf', name: 'r.pdf', mimeType: 'application/pdf', size: 2048 });
  assert.equal(ok.file.kind, 'file');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(3.5 * 1024 * 1024), '3.5 MB');
});

test('video/file messages persist and carry an old-client text fallback', () => {
  const video = fileAttachment({ ref: 'zen-media:media/u1/c-f.mp4', name: 'clip.mp4', mime: 'video/mp4', size: 5000, duration: 12 });
  assert.equal(video.ref, 'zen-media:media/u1/c-f.mp4');
  const doc = messageDoc({ from: '07', to: '42', body: '', file: video, intent: 'anytime', createdAt: 1 });
  assert.equal(doc.body, 'Video: clip.mp4');
  const pdf = fileAttachment({ ref: 'zen-media:media/u1/d-f.bin', name: 'report.pdf', mime: 'application/pdf', size: 99 });
  assert.equal(messageDoc({ from: '07', to: '42', body: '', file: pdf, intent: 'anytime', createdAt: 1 }).body, 'File: report.pdf');
  assert.equal(attachmentFallbackBody({ ref: 'zen-media:media/u1/a-f.mp3', name: 'a.mp3', mime: 'audio/mpeg' }), 'Audio: a.mp3');
  // New clients hide the fallback text; a real caption still shows.
  assert.deepEqual(messageBubbleParts({ file: doc.file, body: doc.body }), ['file']);
  assert.deepEqual(messageBubbleParts({ file: doc.file, body: 'look' }), ['file', 'text']);
  assert.equal(isAttachmentFallbackBody('Video: clip.mp4', doc.file), true);
  // Audio rules unchanged.
  assert.equal(fileAttachment({ ref: 'zen-media:media/u1/a-f.mp3', name: 'a.mp3', mime: 'audio/mpeg' }).mime, 'audio/mpeg');
  assert.equal(fileAttachment({ ref: 'zen-media:media/u1/a-f.exe', name: 'a.mp3', mime: 'audio/mpeg' }), null);
});
