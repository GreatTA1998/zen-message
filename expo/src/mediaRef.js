/**
 * Drawings and photos live in their own Firestore documents, not inline in the shared state doc.
 * The state doc (one doc for every user, 1 MiB hard limit) stores only a short ref: `zen-media:<id>`.
 */
export const MEDIA_REF_PREFIX = 'zen-media:';
const REF_RE = /^zen-media:([A-Za-z0-9_-]{1,120})$/;
export const isMediaRef = (v) => typeof v === 'string' && REF_RE.test(v);
export const mediaIdOf = (ref) => (isMediaRef(ref) ? REF_RE.exec(ref)[1] : null);
export const mediaRef = (id) => `${MEDIA_REF_PREFIX}${id}`;
/** Stable per message+kind, so a retried send overwrites the same media doc instead of orphaning a new one. */
export function mediaIdFor(clientId, kind, fallback) {
  const base = String(clientId || fallback || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100);
  return base ? `${base}-${kind === 'sticker' ? 's' : 'p'}` : null;
}
