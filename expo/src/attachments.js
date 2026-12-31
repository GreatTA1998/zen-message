import { resolveAudioType } from './mediaRef.js';
import { AUDIO_MAX_BYTES, sanitizeAudioFileName, audioFallbackBody, isAudioFallbackBody } from './audioFiles.js';

// Enable only after deploying the matching Firestore and Storage rules.
export const ATTACH_VIDEO_FILE_ENABLED = false;

/** Videos and general files: 100 MB. Audio keeps its existing 25 MB cap. */
export const FILE_MAX_BYTES = 100 * 1024 * 1024;
export { AUDIO_MAX_BYTES };

const VIDEO_EXT_MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp', '3g2': 'video/3gpp2',
  avi: 'video/x-msvideo', mkv: 'video/x-matroska', mpg: 'video/mpeg', mpeg: 'video/mpeg',
};
const VIDEO_MIME_EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp', 'video/x-m4v': 'mp4' };

const cleanMime = (m) => String(m || '').split(';')[0].trim().toLowerCase();
export const fileExtOf = (name) => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || '').trim()); return m ? m[1].toLowerCase() : ''; };

/** 'audio' | 'video' | 'file' for a picked or received attachment. */
export function attachmentKind({ mime, mimeType, name, fileName, uri } = {}) {
  const m = cleanMime(mime || mimeType);
  const label = name || fileName || uri || '';
  if (m.startsWith('audio/') || (!m.startsWith('video/') && resolveAudioType(m, label) && !m.startsWith('image/'))) return 'audio';
  if (m.startsWith('video/') || (!m && VIDEO_EXT_MIME[fileExtOf(label)]) || (m === 'application/octet-stream' && VIDEO_EXT_MIME[fileExtOf(label)])) return 'video';
  return 'file';
}

/** Kind of a message.file attachment (stored ref, or a local pending file). */
export function storedAttachmentKind(file) {
  if (!file || typeof file !== 'object') return null;
  const ref = typeof file.ref === 'string' ? file.ref : '';
  if (ref.startsWith('zen-media:')) {
    if (/\.(m4a|aac|mp3|wav|caf|ogg|flac)$/i.test(ref)) return 'audio';
    if (/\.(mp4|mov|webm|m4v|3gp)$/i.test(ref)) return 'video';
    if (/\.bin$/i.test(ref)) return attachmentKind({ mime: file.mime, name: file.name }) === 'video' ? 'video' : 'file';
  }
  if (file.kind === 'audio' || file.kind === 'video' || file.kind === 'file') return file.kind;
  return attachmentKind(file);
}

export function maxBytesFor(kind) { return kind === 'audio' ? AUDIO_MAX_BYTES : FILE_MAX_BYTES; }

export function formatBytes(n) {
  const size = Number(n);
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return Math.round(size / 1024) + ' KB';
  const mb = size / (1024 * 1024);
  return (mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10) + ' MB';
}

export function tooLargeMessage(kind) {
  const mb = Math.round(maxBytesFor(kind) / (1024 * 1024));
  return kind === 'audio' ? `Audio files must be under ${mb} MB.` : kind === 'video' ? `Videos must be under ${mb} MB.` : `Files must be under ${mb} MB.`;
}

/** Storage extension for a video/general file upload. */
export function storedExtFor(kind, mime, name) {
  if (kind !== 'video') return 'bin';
  const m = cleanMime(mime);
  if (VIDEO_MIME_EXT[m]) return VIDEO_MIME_EXT[m];
  const e = fileExtOf(name);
  if (['mp4', 'mov', 'webm', 'm4v', '3gp'].includes(e)) return e;
  return 'mp4';
}

/** Content type sent to Storage (rules allow video/* for videos and application/octet-stream for .bin). */
export function storedMimeFor(kind, mime, name) {
  if (kind !== 'video') return 'application/octet-stream';
  const m = cleanMime(mime);
  if (/^video\/[a-z0-9.+-]{1,60}$/.test(m)) return m;
  return VIDEO_EXT_MIME[fileExtOf(name)] || 'video/mp4';
}

/** Validate a picked document or library video. Returns { ok, file } or { ok: false, error }. */
export function validateAttachment(input) {
  if (!input || typeof input !== 'object') return { ok: false, error: 'That file is unavailable.' };
  const uri = typeof input.uri === 'string' && input.uri.trim() ? input.uri.trim() : '';
  const hasWebFile = Boolean(input.file && typeof input.file === 'object');
  if (!uri && !hasWebFile) return { ok: false, error: 'That file is unavailable.' };
  const name = sanitizeAudioFileName(input.name || input.fileName || uri.split('/').pop() || '', 'bin');
  const mime = cleanMime(input.mime || input.mimeType) || (hasWebFile ? cleanMime(input.file.type) : '');
  const kind = input.kind === 'video' ? 'video' : attachmentKind({ mime, name });
  const size = Number(input.size ?? input.fileSize ?? (hasWebFile ? input.file.size : NaN));
  if (Number.isFinite(size) && size > maxBytesFor(kind)) return { ok: false, error: tooLargeMessage(kind) };
  if (Number.isFinite(size) && size === 0) return { ok: false, error: 'That file is empty.' };
  let duration = Number(input.duration);
  if (kind === 'video' && Number.isFinite(duration) && duration > 0) duration = duration / 1000; // picker reports ms
  return {
    ok: true,
    file: {
      ...(uri ? { uri } : {}),
      ...(hasWebFile ? { file: input.file } : {}),
      name: (input.name || input.fileName) ? name : (kind === 'video' ? 'video.mp4' : 'file'),
      mime: kind === 'audio' ? (resolveAudioType(mime, name)?.mime || mime) : (mime || (kind === 'video' ? storedMimeFor('video', mime, name) : 'application/octet-stream')),
      kind,
      ...(Number.isFinite(size) && size > 0 ? { size: Math.round(size) } : {}),
      ...(Number.isFinite(duration) && duration > 0 && duration <= 86400 ? { duration: Math.round(duration * 100) / 100 } : {}),
    },
  };
}

/** Old-client fallback text in `body`: 1.0.2 ignores `file` and shows this; 1.0.3 shows it under its audio-style bubble. */
export function attachmentFallbackBody(file) {
  const kind = storedAttachmentKind(file);
  if (kind === 'audio') return audioFallbackBody(file);
  const name = typeof file?.name === 'string' && file.name.trim() ? file.name.trim() : (kind === 'video' ? 'Video' : 'File');
  return `${kind === 'video' ? 'Video' : 'File'}: ${name}`;
}

export function isAttachmentFallbackBody(body, file) {
  if (!file || typeof body !== 'string') return false;
  return isAudioFallbackBody(body, file) || body.trim() === attachmentFallbackBody(file);
}
