import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as attachments from './attachments.js';
import * as bubbles from './messageBubble.js';
import * as refs from './mediaRef.js';
import * as externalFlow from './externalFlow.js';

function setup(platform) {
  const calls = [], notices = [], files = new Map();
  const state = { cancel: false, fail: false };
  class Directory {
    constructor(...parts) { this.uri = parts.map((p) => p.uri || p).join('/'); }
    get exists() { return true; }
    create() {}
    delete() {}
    static async pickDirectoryAsync(initial) {
      calls.push(['pick', initial]);
      if (state.cancel) throw new Error('The file picker was cancelled by the user');
      return new Directory('content://selected');
    }
    createFile(name, mime) { calls.push(['create', name, mime]); return new File(this, name); }
  }
  const Paths = { cache: 'file:///cache' };
  class File {
    constructor(...parts) {
      this.uri = parts.map((p) => p.uri || p).join('/');
      this.name = parts.at(-1);
    }
    get exists() { return files.has(this.uri) || this.uri.startsWith('content://selected'); }
    get size() { return files.get(this.uri)?.length ?? 0; }
    get parentDirectory() { return new Directory(Paths.cache, 'zen-saved-media'); }
    static async downloadFileAsync(url, target) {
      if (state.fail) throw new Error('offline');
      calls.push(['download', url, target.name]);
      files.set(target.uri, Buffer.from('original bytes'));
      return target;
    }
    async write(content, options) { calls.push(['write', this.name, content, options?.encoding]); files.set(this.uri, Buffer.from(content)); }
    async copy(target) { calls.push(['copy', this.uri, target.uri, target.name]); files.set(target.uri, files.get(this.uri)); }
    delete() { files.delete(this.uri); }
  }
  const link = { style: {}, click() { calls.push(['web-click', this.download]); }, remove() {} };
  const modules = {
    'react-native': {
      Platform: { OS: platform },
      Alert: { alert: (...args) => calls.push(['alert', ...args]) },
      Share: {
        sharedAction: 'sharedAction',
        async share(content) { calls.push(['share', content.url]); return { action: 'sharedAction', activityType: 'com.apple.UIKit.activity.SaveToCameraRoll' }; },
      },
    },
    './externalFlow.js': externalFlow,
    './attachments.js': attachments,
    './messageBubble.js': bubbles,
    './mediaRef.js': refs,
    './useMediaUri.js': { resolveMediaUriForSave: async (ref) => refs.isAnyMediaRef(ref) ? 'https://storage.example/' + ref : ref },
    'expo-file-system': { Directory, File, Paths },
    'expo-image-manipulator': {
      SaveFormat: { PNG: 'png' },
      ImageManipulator: { manipulate: () => ({ renderAsync: async () => ({ saveAsync: async () => {
        files.set('file:///converted.png', Buffer.from('png'));
        return { uri: 'file:///converted.png' };
      } }) }) },
    },
  };
  const load = (name) => { assert.ok(modules[name], 'unexpected import ' + name); return modules[name]; };
  const original = readFileSync(new URL('./saveChatMedia.js', import.meta.url), 'utf8');
  const code = original
    .replace(/^import (.+) from '([^']+)';$/gm, (_, clause, name) => 'const ' + clause + ' = require(' + JSON.stringify(name) + ');')
    .replace(/await import\(([^)]+)\)/g, 'await Promise.resolve(require($1))')
    .replace(/^export (async )?function /gm, '$1function ')
    .replace(/^export const /gm, 'const ');
  const exports = runInNewContext(code + '\n({ chatMedia, photoMedia, saveChatMedia, saveMediaLabel });', {
    require: load, console: { warn() {} }, setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (ms >= 60000) t.unref(); return t; }, clearTimeout,
    URL: { createObjectURL: (blob) => { calls.push(['blob', blob]); return 'blob:download'; }, revokeObjectURL() {} },
    fetch: async (url) => {
      calls.push(['fetch', url]);
      if (state.fail) return { ok: false, status: 500 };
      return { ok: true, blob: async () => new Blob(['original bytes'], { type: url.includes('.png') ? 'image/png' : '' }) };
    },
    document: { createElement: () => link, body: { appendChild() {} } },
    Uint8Array,
  });
  return { ...exports, calls, notices, state, notify: (text) => notices.push(text) };
}

const photo = (direction = 'in', ext = 'jpg') => ({ id: 'm1', direction, photo: 'zen-media:media/user/photo-p.' + ext });
const video = { id: 'v1', file: { ref: 'zen-media:media/user/video-f.mp4', name: 'Summer trip.mov', mime: 'video/quicktime', kind: 'video' } };

test('sent and received photos and videos are saveable; text and other files are not', () => {
  const t = setup('ios');
  assert.equal(t.chatMedia(photo('in')).name, 'Zen-Message-photo-p.jpg');
  assert.equal(t.chatMedia(photo('out')).name, 'Zen-Message-photo-p.jpg');
  assert.equal(t.chatMedia(video).name, 'Summer trip.mov');
  assert.equal(t.chatMedia({ body: 'hello' }), null);
  assert.equal(t.chatMedia({ file: { uri: 'https://example.com/a.pdf', name: 'a.pdf', kind: 'file' } }), null);
  assert.equal(t.chatMedia({ sticker: 'zen-media:media/user/d-s.png' }), null);
  assert.equal(t.photoMedia('data:image/png;base64,AAAA', null, 'm2').name, 'Zen-Message-m2.png');
});

test('iOS downloads original media and opens the share sheet with a local file', async () => {
  const t = setup('ios');
  await t.saveChatMedia(t.chatMedia(photo()), t.notify);
  await t.saveChatMedia(t.chatMedia(video), t.notify);
  await t.saveChatMedia(t.photoMedia('data:image/png;base64,AAAA', null, 'inline'), t.notify);
  await t.saveChatMedia(t.chatMedia(photo('in', 'webp')), t.notify);
  assert.deepEqual(t.calls.filter((c) => c[0] === 'share').map((c) => c[1]), [
    'file:///cache/zen-saved-media/Zen-Message-photo-p.jpg',
    'file:///cache/zen-saved-media/Summer trip.mov',
    'file:///cache/zen-saved-media/Zen-Message-inline.png',
    'file:///cache/zen-saved-media/Zen-Message-photo-p.png',
  ]);
  assert.ok(t.calls.some((c) => c[0] === 'write' && c[2] === 'AAAA' && c[3] === 'base64'));
  assert.equal(t.saveMediaLabel(), 'Save…');
});

test('web downloads original bytes with the media filename', async () => {
  const t = setup('web');
  await t.saveChatMedia(t.chatMedia(video), t.notify);
  await t.saveChatMedia(t.chatMedia(photo('out', 'webp')), t.notify);
  assert.deepEqual(t.calls.filter((c) => c[0] === 'web-click').map((c) => c[1]), ['Summer trip.mov', 'Zen-Message-photo-p.webp']);
  assert.equal(await t.calls.find((c) => c[0] === 'blob')[1].text(), 'original bytes');
  assert.equal(t.saveMediaLabel(), 'Download');
});

test('Android saves to a chosen folder and cancellation creates nothing', async () => {
  const t = setup('android');
  await t.saveChatMedia(t.chatMedia(video), t.notify);
  assert.ok(t.calls.some((c) => c[0] === 'copy' && c[2].startsWith('content://selected/')));
  assert.deepEqual(t.notices, ['Saved']);
  t.state.cancel = true;
  t.calls.length = 0;
  await t.saveChatMedia(t.chatMedia(photo()), t.notify);
  assert.equal(t.calls.some((c) => c[0] === 'create' || c[0] === 'alert'), false);
});

test('failed downloads report an error and do not open the share sheet', async () => {
  const t = setup('ios');
  t.state.fail = true;
  await t.saveChatMedia(t.chatMedia(photo()), t.notify);
  assert.equal(t.calls.some((c) => c[0] === 'share'), false);
  assert.equal(t.calls.some((c) => c[0] === 'alert'), true);
});
