import { isMediaRef, mediaPathOf } from './mediaRef.js';

/** Default Messenger-style quick reactions shown in the hold menu. */
export const DEFAULT_REACTIONS = Object.freeze(['❤️', '😂', '👍', '😮', '🙏']);

/** Subcollection under zenUsers/{uid} storing a user's saved drawing stickers. */
export const STICKERS = 'stickers';

/** Max UTF-8 bytes allowed for a non-sticker emoji reaction (accommodates ZWJ/skin-tone sequences). */
export const MAX_REACTION_BYTES = 32;

/** Max reaction entries per message map (matches firestore.rules). */
export const MAX_REACTIONS_PER_MESSAGE = 20;

const utf8ByteLength = (str) => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i += 1; }
    else bytes += 3;
  }
  return bytes;
};

/** True when a value is a reusable drawing media reference. */
export const isStickerRef = (v) => isMediaRef(v);

/** Deterministic Firestore doc ID for a zen-media: ref so saving the same sticker twice is idempotent. */
export function stickerDocId(ref) {
  const path = mediaPathOf(ref);
  return path ? path.replace(/\//g, '_') : null;
}

/** True when a value is a valid message reaction: either a drawing mediaRef or a short emoji string. */
export function isReactionValue(v) {
  if (typeof v !== 'string') return false;
  if (isMediaRef(v)) return true;
  if (v.startsWith('zen-media:')) return false;
  const bytes = utf8ByteLength(v);
  return bytes >= 1 && bytes <= MAX_REACTION_BYTES && v.trim().length > 0;
}

/** Valid saved-sticker Firestore document payload, or null. */
export function stickerDoc({ ref, createdAt } = {}) {
  if (!isMediaRef(ref)) return null;
  return { ref, createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : Date.now() };
}

/** Auto-collect unique past sticker drawings from a chat's messages, newest first. */
export function collectChatStickers(messages) {
  const best = new Map();
  for (const m of messages || []) {
    const ref = m?.sticker;
    if (typeof ref !== 'string' || !ref) continue;
    const at = Number(m?.createdAt) || 0;
    const prev = best.get(ref);
    if (prev == null || at > prev) best.set(ref, at);
  }
  return [...best.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([ref, createdAt]) => ({ ref, createdAt }));
}

/** True when a message was sent by the signed-in user (server rows carry `from`, local outbox rows carry direction 'out'). */
export const isOwnMessage = (m, uid) => Boolean(m) && (m.direction === 'out' || m._out === true || Boolean(uid && m.from === uid));

/** A drawing that can be shown again: a stored zen-media ref, or a just-sent inline image still in the outbox. */
const isShownDrawing = (v) => isMediaRef(v) || (typeof v === 'string' && v.startsWith('data:image/'));

/** Drawings the user sent in these messages (any chat), newest first, deduplicated by ref. */
export function collectOwnDrawings(messages, uid) {
  return collectChatStickers((messages || []).filter((m) => isOwnMessage(m, uid) && isShownDrawing(m?.sticker)));
}

/** Drawings the other person sent in the open chat, newest first, deduplicated by ref. */
export function collectPeerChatStickers(messages, uid) {
  return collectChatStickers((messages || []).filter((m) => !isOwnMessage(m, uid) && isMediaRef(m?.sticker)));
}

/** Merge sticker lists in priority order, deduplicated by ref (a drawing never appears twice). */
export function mergeStickerLists(lists, limit = 24) {
  const [first = [], ...rest] = lists || [];
  return mergeSavedAndChatStickers(first, rest.flatMap((l) => l || []), limit);
}

/** Combine saved stickers (first) with chat stickers, deduplicated by ref. */
export function mergeSavedAndChatStickers(saved, chat, limit = 24) {
  const seen = new Set();
  const out = [];
  for (const list of [saved, chat]) {
    for (const item of list || []) {
      const ref = typeof item === 'string' ? item : item?.ref;
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      out.push(typeof item === 'string' ? { ref, createdAt: 0 } : item);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** True if ref is in the user's saved stickers list. */
export function isStickerSaved(saved, ref) {
  if (!ref) return false;
  return (saved || []).some((item) => (typeof item === 'string' ? item : item?.ref) === ref);
}

/** Toggle a single user's reaction value in a reactions map; returns a shallow copy without mutating input. */
export function nextReactionMap(reactions, uid, value) {
  if (!uid || !isReactionValue(value)) return reactions || {};
  const next = { ...(reactions && typeof reactions === 'object' ? reactions : {}) };
  if (next[uid] === value) delete next[uid];
  else next[uid] = value;
  return next;
}

/** Optimistically add or remove a sticker from a saved list. */
export function patchSavedStickers(list, ref, saved, now = Date.now()) {
  const cur = Array.isArray(list) ? list : [];
  if (!ref) return cur;
  if (!saved) return cur.filter((item) => item?.ref !== ref);
  if (cur.some((item) => item?.ref === ref)) return cur;
  return [{ ref, createdAt: now }, ...cur];
}

/** Group raw reactions ({ [uid]: value }) into ordered pills for rendering under a bubble. */
export function reactionEntries(reactions, myUid) {
  if (!reactions || typeof reactions !== 'object') return [];
  const groups = new Map();
  for (const [uid, value] of Object.entries(reactions)) {
    if (!isReactionValue(value)) continue;
    let entry = groups.get(value);
    if (!entry) {
      entry = { value, isSticker: isMediaRef(value), count: 0, mine: false, uids: [] };
      groups.set(value, entry);
    }
    entry.count += 1;
    entry.uids.push(uid);
    if (myUid && uid === myUid) entry.mine = true;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || (a.mine === b.mine ? 0 : a.mine ? -1 : 1));
}
