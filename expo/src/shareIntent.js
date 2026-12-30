import { isGroupId, isUid, normalizeId } from './data/schema.js';
import { validateAudioFile } from './audioFiles.js';

const IMAGE_MIME_RE = /^image\//i;
const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|heic|heif|gif)$/i;

function normalizeFileUri(path) {
  const s = String(path || '').trim();
  if (!s) return '';
  if (/^(?:file|content|https?|data|blob):/i.test(s)) return s;
  return s.startsWith('/') ? `file://${s}` : s;
}

/** Extract a validated Zen chat ID (UID or group ID) from the Share Extension redirect URL query string. */
export function parseConversationIdFromShareUrl(url) {
  if (typeof url !== 'string' || !url.includes('conversationId=')) return null;
  const queryStart = url.indexOf('?');
  if (queryStart < 0) return null;
  const hashStart = url.indexOf('#', queryStart);
  const query = hashStart >= 0 ? url.slice(queryStart + 1, hashStart) : url.slice(queryStart + 1);
  for (const part of query.split('&')) {
    const eq = part.indexOf('=');
    const key = eq >= 0 ? part.slice(0, eq) : part;
    if (key !== 'conversationId') continue;
    const raw = eq >= 0 ? part.slice(eq + 1) : '';
    try {
      const decoded = normalizeId(decodeURIComponent(raw));
      if (isUid(decoded) || isGroupId(decoded)) return decoded;
    } catch { /* ignore malformed encoding */ }
  }
  return null;
}

/** Normalize an expo-share-intent payload + optional linking URL into Zen Message's share picker state. */
export function normalizeSharedPayload(shareIntent, url = null) {
  if (!shareIntent || typeof shareIntent !== 'object') return null;
  const textParts = [];
  const rawText = typeof shareIntent.text === 'string' ? shareIntent.text.trim() : '';
  const rawUrl = typeof shareIntent.webUrl === 'string' ? shareIntent.webUrl.trim() : '';
  if (rawText) textParts.push(rawText);
  if (rawUrl && !rawText.includes(rawUrl)) textParts.push(rawUrl);
  const text = textParts.join('\n').trim();

  const photos = [];
  const audioFiles = [];
  const unsupportedFiles = [];

  for (const file of Array.isArray(shareIntent.files) ? shareIntent.files : []) {
    if (!file || typeof file !== 'object') continue;
    const uri = normalizeFileUri(file.path || file.contentUri);
    const mime = String(file.mimeType || '').split(';')[0].trim().toLowerCase();
    const fileName = String(file.fileName || '').trim() || uri.split('/').pop() || 'file';

    if (uri && (IMAGE_MIME_RE.test(mime) || (!mime && IMAGE_EXT_RE.test(fileName)))) {
      photos.push({ uri, fileName, mimeType: mime || 'image/jpeg' });
      continue;
    }

    const audioCheck = validateAudioFile({
      uri,
      name: fileName,
      mimeType: mime,
      size: file.size ?? file.fileSize,
      duration: file.duration,
    });
    if (audioCheck.ok) {
      audioFiles.push(audioCheck.file);
      continue;
    }

    unsupportedFiles.push({
      fileName,
      mimeType: mime || 'application/octet-stream',
      reason: audioCheck.error && mime.startsWith('audio/') ? audioCheck.error : 'Only photos, audio files, text, and links can be sent right now.',
    });
  }

  if (!text && !photos.length && !audioFiles.length && !unsupportedFiles.length) return null;
  return {
    preselectedChatId: parseConversationIdFromShareUrl(url),
    text,
    photos,
    audioFiles,
    unsupportedFiles,
  };
}

/** Pick the matching active contact if the share came from an iOS suggested chat row. */
export function pickInitialShareTarget(preselectedChatId, contacts) {
  const id = normalizeId(preselectedChatId);
  if (!id || !Array.isArray(contacts)) return null;
  return contacts.find((c) => normalizeId(c?.id) === id) || null;
}

/** Build outbox item(s) for sending a normalized shared payload to a chosen target chat. */
export function buildShareOutboxItems({
  target,
  text = '',
  shrunkPhotos = [],
  audioFiles = [],
  intent = 'anytime',
  releaseAt = null,
  now = () => Date.now(),
  randomId = () => Math.random().toString(36).slice(2, 8),
}) {
  if (!target?.id) return [];
  const caption = String(text || '').trim();
  const baseTs = now();
  const items = [];
  const makeItem = (offset, extra) => ({
    id: `local-${baseTs + offset}-${randomId()}`,
    contactId: target.id,
    contactName: target.firstName || target.id,
    body: '',
    photo: null,
    sticker: null,
    file: null,
    intent,
    createdAt: baseTs + offset,
    visible: true,
    releaseAt,
    direction: 'out',
    ...extra,
  });

  let captionAttached = false;
  for (const photo of shrunkPhotos || []) {
    if (!photo) continue;
    items.push(makeItem(items.length, { photo, body: captionAttached ? '' : caption }));
    captionAttached = true;
  }
  for (const file of audioFiles || []) {
    if (!file) continue;
    items.push(makeItem(items.length, { file, body: captionAttached ? '' : caption }));
    captionAttached = true;
  }
  if (caption && !captionAttached) {
    items.push(makeItem(items.length, { body: caption }));
  }
  return items;
}
