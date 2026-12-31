const MEDIA_REF_PREFIX = 'zen-media:';
const PATH_RE = /^media\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,120})\.(png|jpg|webp)$/;
const REF_RE = /^zen-media:(media\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,120}\.(?:png|jpg|webp))$/;
const AUDIO_PATH_RE = /^media\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,120})\.(m4a|aac|mp3|wav|caf|ogg|flac)$/;
const AUDIO_REF_RE = /^zen-media:(media\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,120}\.(?:m4a|aac|mp3|wav|caf|ogg|flac))$/;
const BLOB_PATH_RE = /^media\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,120})\.(mp4|mov|webm|m4v|3gp|bin)$/;
const BLOB_REF_RE = /^zen-media:(media\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,120}\.(?:mp4|mov|webm|m4v|3gp|bin))$/;

export const isMediaRef = (v) => typeof v === 'string' && REF_RE.test(v);
export const isAudioMediaRef = (v) => typeof v === 'string' && AUDIO_REF_RE.test(v);
/** Video (.mp4/.mov/...) or general file (.bin) attachment refs. */
export const isBlobMediaRef = (v) => typeof v === 'string' && BLOB_REF_RE.test(v);
export const isAttachmentRef = (v) => isAudioMediaRef(v) || isBlobMediaRef(v);
export const isAnyMediaRef = (v) => isMediaRef(v) || isAttachmentRef(v);
export const mediaPathOf = (ref) => (isMediaRef(ref) ? REF_RE.exec(ref)[1] : null);
export const anyMediaPathOf = (ref) => (isMediaRef(ref) ? REF_RE.exec(ref)[1] : isAudioMediaRef(ref) ? AUDIO_REF_RE.exec(ref)[1] : isBlobMediaRef(ref) ? BLOB_REF_RE.exec(ref)[1] : null);
export const blobMediaRef = (path) => (BLOB_PATH_RE.test(path) ? `${MEDIA_REF_PREFIX}${path}` : null);
/** Storage path for a video or general file attachment (`ext` from storedExtFor). */
export function blobMediaPath(uid, mediaId, ext) {
  const path = `media/${uid}/${mediaId}.${ext}`;
  return BLOB_PATH_RE.test(path) ? path : null;
}
export const mediaRef = (path) => (PATH_RE.test(path) ? `${MEDIA_REF_PREFIX}${path}` : null);
export const audioMediaRef = (path) => (AUDIO_PATH_RE.test(path) ? `${MEDIA_REF_PREFIX}${path}` : null);

const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const AUDIO_MIME_MAP = {
  'audio/mp4': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/x-m4a': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/m4a': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/aac': { mime: 'audio/aac', ext: 'aac' },
  'audio/x-aac': { mime: 'audio/aac', ext: 'aac' },
  'audio/mpeg': { mime: 'audio/mpeg', ext: 'mp3' },
  'audio/mp3': { mime: 'audio/mpeg', ext: 'mp3' },
  'audio/wav': { mime: 'audio/wav', ext: 'wav' },
  'audio/x-wav': { mime: 'audio/wav', ext: 'wav' },
  'audio/wave': { mime: 'audio/wav', ext: 'wav' },
  'audio/vnd.wave': { mime: 'audio/wav', ext: 'wav' },
  'audio/x-caf': { mime: 'audio/x-caf', ext: 'caf' },
  'audio/caf': { mime: 'audio/x-caf', ext: 'caf' },
  'audio/ogg': { mime: 'audio/ogg', ext: 'ogg' },
  'application/ogg': { mime: 'audio/ogg', ext: 'ogg' },
  'audio/flac': { mime: 'audio/flac', ext: 'flac' },
  'audio/x-flac': { mime: 'audio/flac', ext: 'flac' },
};
const AUDIO_EXT_MAP = {
  m4a: { mime: 'audio/mp4', ext: 'm4a' },
  aac: { mime: 'audio/aac', ext: 'aac' },
  mp3: { mime: 'audio/mpeg', ext: 'mp3' },
  wav: { mime: 'audio/wav', ext: 'wav' },
  caf: { mime: 'audio/x-caf', ext: 'caf' },
  ogg: { mime: 'audio/ogg', ext: 'ogg' },
  oga: { mime: 'audio/ogg', ext: 'ogg' },
  flac: { mime: 'audio/flac', ext: 'flac' },
};

/** Normalize a MIME type (and optional filename extension) to a canonical audio { mime, ext } or null. */
export function resolveAudioType(mime, fileName = '') {
  const cleanMime = String(mime || '').split(';')[0].trim().toLowerCase();
  if (AUDIO_MIME_MAP[cleanMime]) return AUDIO_MIME_MAP[cleanMime];
  const extMatch = /\.([A-Za-z0-9]{2,5})$/.exec(String(fileName || '').trim().toLowerCase());
  if (extMatch && AUDIO_EXT_MAP[extMatch[1]]) return AUDIO_EXT_MAP[extMatch[1]];
  return null;
}

/** Storage object path for one message's image media. Deterministic, so a retried send overwrites rather than duplicates. */
export function mediaPath(uid, mediaId, mime) {
  const ext = EXT[String(mime || '').replace(/^image\//, '')];
  const path = ext ? `media/${uid}/${mediaId}.${ext}` : null;
  return path && PATH_RE.test(path) ? path : null;
}

/** Storage object path for one message's audio file attachment. */
export function audioMediaPath(uid, mediaId, mime, fileName = '') {
  const resolved = resolveAudioType(mime, fileName);
  const path = resolved ? `media/${uid}/${mediaId}.${resolved.ext}` : null;
  return path && AUDIO_PATH_RE.test(path) ? path : null;
}

/** Stable per message+kind (`<clientId>-s` drawing, `<clientId>-p` photo, `<clientId>-f` file). */
export function mediaIdFor(clientId, kind, fallback) {
  const base = String(clientId || fallback || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);
  const suffix = kind === 'sticker' ? 's' : kind === 'file' ? 'f' : 'p';
  return base ? `${base}-${suffix}` : null;
}

/** `data:image/png;base64,...` → { mime, bytes } (no atob/Buffer needed, works on Hermes). */
export function decodeDataUri(dataUri) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUri || ''));
  if (!m) return null;
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', map = new Int16Array(128).fill(-1);
  for (let i = 0; i < abc.length; i += 1) map[abc.charCodeAt(i)] = i;
  const s = m[2].replace(/=+$/, ''), out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < s.length; i += 1) {
    const v = map[s.charCodeAt(i)]; if (v < 0) return null;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return { mime: m[1], bytes: out.subarray(0, o) };
}
