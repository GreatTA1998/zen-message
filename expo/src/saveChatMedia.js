import { withExternalFlow } from './externalFlow.js';
import { Alert, Platform, Share } from 'react-native';
import { storedAttachmentKind } from './attachments.js';
import { messageBubbleParts } from './messageBubble.js';
import { anyMediaPathOf } from './mediaRef.js';

const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  '3gp': 'video/3gpp', '3g2': 'video/3gpp2', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
  mpg: 'video/mpeg', mpeg: 'video/mpeg',
};
const EXT = Object.fromEntries(Object.entries(MIME).reverse().map(([ext, mime]) => [mime, ext]));
Object.assign(EXT, { 'image/jpeg': 'jpg', 'video/mp4': 'mp4' });

const extension = (value) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(value || ''));
  return m ? m[1].toLowerCase() : '';
};
const clean = (value) => Array.from(String(value || '').split(/[\\/]/).pop()
  .replace(/[\u0000-\u001f\u007f:*?"<>|#%]/g, '').trim());

function urlPath(uri) {
  if (typeof uri !== 'string' || uri.startsWith('data:')) return '';
  const path = uri.split(/[?#]/)[0];
  try { return decodeURIComponent(path); } catch { return path; }
}

function makeFilename(name, fallback, ext) {
  let chars = clean(name);
  const existing = extension(chars.join(''));
  if (existing && MIME[existing]) chars = chars.slice(0, -(existing.length + 1));
  else if (existing === 'bin') chars = chars.slice(0, -4);
  let stem = chars.slice(0, 60).join('').replace(/^\.+/, '').trim();
  if (!stem) stem = fallback;
  return stem + '.' + ext;
}

/** Metadata for a displayed photo or video, from either side of the conversation. */
export function chatMedia(message) {
  if (!message) return null;
  const parts = messageBubbleParts(message);
  if (parts.includes('photo') && typeof message.photo === 'string') {
    return photoMedia(message.photo, message.photo, message.id);
  }
  if (parts.includes('file') && storedAttachmentKind(message.file) === 'video') {
    const file = message.file;
    const source = file.ref || file.uri;
    if (typeof source !== 'string' || !source) return null;
    const mime = String(file.mime || '').split(';')[0].trim().toLowerCase();
    const stored = extension(anyMediaPathOf(source) || urlPath(source));
    const named = extension(file.name);
    const ext = (MIME[named]?.startsWith('video/') && named) ||
      (MIME[stored]?.startsWith('video/') && stored) || EXT[mime] || 'mp4';
    return {
      kind: 'video', source, fallback: file.uri || null, ext,
      mime: mime.startsWith('video/') ? mime : MIME[ext] || 'video/mp4',
      name: makeFilename(file.name, 'Zen-Message-video', ext),
    };
  }
  return null;
}

export function photoMedia(source, fallback = null, id = '') {
  if (typeof source !== 'string' || !source) return null;
  const path = anyMediaPathOf(source) || urlPath(source);
  const dataMime = /^data:(image\/[a-z0-9.+-]+)[;,]/i.exec(source)?.[1]?.toLowerCase()
    || /^data:(image\/[a-z0-9.+-]+)[;,]/i.exec(fallback || '')?.[1]?.toLowerCase();
  const candidate = extension(path);
  const ext = EXT[dataMime] || (MIME[candidate]?.startsWith('image/') ? candidate : '') ||
    (MIME[extension(urlPath(fallback))]?.startsWith('image/') ? extension(urlPath(fallback)) : '') || 'jpg';
  const storedName = anyMediaPathOf(source)?.split('/').pop();
  const safeId = String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
  const suffix = storedName ? storedName.replace(/\.[^.]+$/, '') : safeId || String(Date.now());
  return {
    kind: 'photo', source, fallback: fallback !== source ? fallback : null, ext, mime: MIME[ext],
    name: 'Zen-Message-' + suffix + '.' + ext,
  };
}

export const saveMediaLabel = () => Platform.OS === 'web' ? 'Download' : 'Save…';

async function webBlob(uri) {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Could not download media (' + response.status + ')');
  return response.blob();
}

async function downloadWeb(uri, media) {
  const blob = await webBlob(uri);
  let { name } = media;
  const type = String(blob.type || '').split(';')[0].toLowerCase();
  if (media.kind === 'photo' && type.startsWith('image/') && EXT[type] && type !== media.mime) {
    name = name.replace(/\.[^.]+$/, '.' + EXT[type]);
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = name;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try { link.click(); }
  finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  }
}

function decodeData(uri) {
  const comma = uri.indexOf(',');
  if (comma < 0) throw new Error('Invalid media data');
  const header = uri.slice(0, comma), body = uri.slice(comma + 1);
  if (/;base64$/i.test(header)) return { content: body, options: { encoding: 'base64' } };
  const text = decodeURIComponent(body);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return { content: bytes, options: undefined };
}

const isCancelled = (error) => /cancel/i.test(String(error?.code || '') + ' ' + String(error?.message || ''));

async function nativeCache(uri, media) {
  // eslint-disable-next-line global-require
  const fs = require('expo-file-system');
  const { Directory, File, Paths } = fs;
  const dir = new Directory(Paths.cache, 'zen-saved-media');
  // Remove the previous share only when starting another one.
  try { if (dir.exists) dir.delete(); } catch { /* cache cleanup is best-effort */ }
  dir.create({ intermediates: true, idempotent: true });
  const target = new File(dir, media.name);
  let local;
  if (/^https?:\/\//i.test(uri)) {
    local = await File.downloadFileAsync(uri, target, { idempotent: true });
  } else if (uri.startsWith('data:')) {
    const data = decodeData(uri);
    await target.write(data.content, data.options);
    local = target;
  } else if (/^(file|content):\/\//i.test(uri)) {
    await new File(uri).copy(target);
    local = target;
  } else {
    throw new Error('Unsupported media source');
  }
  if (!local.exists || local.size === 0) throw new Error('Downloaded media is empty');
  return local;
}

let busy = false;

/** Save without adding native modules to existing app binaries. */
export async function saveChatMedia(media, notify) {
  if (!media || busy) return;
  busy = true;
  let preparing = null;
  const clearPreparing = () => {
    if (preparing?.shown) notify('');
    if (preparing) clearTimeout(preparing.timer);
    preparing = null;
  };
  let local = null;
  try {
    if (Platform.OS !== 'web') {
      preparing = { shown: false, timer: null };
      preparing.timer = setTimeout(() => {
        if (preparing) { preparing.shown = true; notify('Preparing…'); }
      }, 500);
    }
    const { resolveMediaUriForSave } = await import('./useMediaUri.js');
    let uri;
    try { uri = await resolveMediaUriForSave(media.source); }
    catch (error) { if (!media.fallback) throw error; }
    uri = uri || media.fallback;
    if (!uri) throw new Error('Media is unavailable');

    if (Platform.OS === 'web') {
      try { await downloadWeb(uri, media); }
      catch (error) {
        if (!media.fallback || media.fallback === uri || !/^(data:|blob:)/.test(media.fallback)) throw error;
        await downloadWeb(media.fallback, media);
      }
      return;
    }

    try { local = await nativeCache(uri, media); }
    catch (error) {
      if (!media.fallback || media.fallback === uri || !/^(data:|file:\/\/)/.test(media.fallback)) throw error;
      local = await nativeCache(media.fallback, media);
    }

    if (Platform.OS === 'ios') {
      // Photos on iOS reliably accepts PNG; chat photos and drawings may be stored as WebP.
      if (media.kind === 'photo' && media.ext === 'webp') {
        const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
        const { File } = await import('expo-file-system');
        const image = await ImageManipulator.manipulate(local.uri).renderAsync();
        const converted = await image.saveAsync({ format: SaveFormat.PNG });
        const target = new File(local.parentDirectory, media.name.replace(/\.webp$/i, '.png'));
        await new File(converted.uri).copy(target);
        try { new File(converted.uri).delete(); } catch { /* best-effort */ }
        local = target;
      }
      clearPreparing();
      const result = await withExternalFlow(() => Share.share({ url: local.uri }));
      if (result.action === Share.sharedAction && result.activityType === 'com.apple.UIKit.activity.SaveToCameraRoll') notify('Saved');
    } else if (Platform.OS === 'android') {
      clearPreparing();
      // React Native's Android Share only supports text. The existing file system lets the user choose a folder.
      const { Directory } = await import('expo-file-system');
      const folder = media.kind === 'video' ? 'Movies' : 'Pictures';
      let destination;
      try {
        destination = await withExternalFlow(() => Directory.pickDirectoryAsync('content://com.android.externalstorage.documents/document/primary%3A' + folder));
      } catch (error) {
        if (isCancelled(error)) return;
        throw error;
      }
      const target = destination.createFile(media.name, media.mime);
      try { await local.copy(target, { overwrite: true }); }
      catch (error) {
        try { target.delete(); } catch { /* best-effort */ }
        throw error;
      }
      notify('Saved');
    }
  } catch (error) {
    console.warn('[save-media]', error);
    clearPreparing();
    const text = media.kind === 'video' ? 'Could not save this video. Try again.' : 'Could not save this photo. Try again.';
    if (Platform.OS === 'web') notify(text);
    else Alert.alert('Could not save', text);
  } finally {
    if (preparing) clearTimeout(preparing.timer);
    busy = false;
  }
}
