/**
 * Drawings and photos live in Firebase Storage, not inline in the shared Firestore state doc
 * (one doc for every user, 1 MiB hard limit). Messages keep only a short ref:
 *   zen-media:media/<firebaseUid>/<mediaId>.<png|jpg|webp>
 */
export const MEDIA_REF_PREFIX = 'zen-media:';
const PATH_RE = /^media\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,120})\.(png|jpg|webp)$/;
const REF_RE = /^zen-media:(media\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,120}\.(?:png|jpg|webp))$/;
export const isMediaRef = (v) => typeof v === 'string' && REF_RE.test(v);
export const mediaPathOf = (ref) => (isMediaRef(ref) ? REF_RE.exec(ref)[1] : null);
export const mediaRef = (path) => (PATH_RE.test(path) ? `${MEDIA_REF_PREFIX}${path}` : null);
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
/** Storage object path for one message's media. Deterministic, so a retried send overwrites rather than duplicates. */
export function mediaPath(uid, mediaId, mime) {
  const ext = EXT[String(mime || '').replace(/^image\//, '')];
  const path = ext ? `media/${uid}/${mediaId}.${ext}` : null;
  return path && PATH_RE.test(path) ? path : null;
}
/** Stable per message+kind (`<clientId>-s` drawing, `<clientId>-p` photo). */
export function mediaIdFor(clientId, kind, fallback) {
  const base = String(clientId || fallback || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);
  return base ? `${base}-${kind === 'sticker' ? 's' : 'p'}` : null;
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
