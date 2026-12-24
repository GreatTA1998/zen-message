import { collectOwnDrawings, isStickerRef } from '../stickers.js';

/**
 * Own drawings across all chats, without the old per-chat 300-message scan on every mount.
 * - Every own drawing lives in zenUsers/{uid}/stickers (rules allow exactly { ref, createdAt }), written on send
 *   and by ONE historical backfill per account, so the existing live stickers listener keeps every device current.
 * - A local per-account record remembers which shelf refs are own drawings and which the user explicitly saved or
 *   removed, so auto-saved own drawings show under "Your drawings" (not "Saved") and an explicit removal sticks.
 * Pure record helpers live here; storage and Firestore are injected by useOwnDrawings / actions.
 */
export const OWN_LIMIT = 60;
export const backfillKey = (uid) => 'zm.ownDrawingsBackfilled.v1.' + uid;
export const recordKey = (uid) => 'zm.ownDrawings.v1.' + uid;

export const emptyRecord = () => ({ own: [], saved: [], removed: [] });
const strings = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : []);
export function parseRecord(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v && typeof v === 'object' ? { own: strings(v.own), saved: strings(v.saved), removed: strings(v.removed) } : emptyRecord();
  } catch { return emptyRecord(); }
}
const without = (list, ref) => list.filter((r) => r !== ref);
const withRef = (list, ref) => (list.includes(ref) ? list : [ref, ...list]);

/** Add own drawing refs (newest first); refs the user removed from the shelf stay removed. Returns the same record when nothing changed. */
export function addOwn(rec, refs) {
  const fresh = [...new Set(strings(refs))].filter((r) => isStickerRef(r) && !rec.own.includes(r) && !rec.removed.includes(r));
  return fresh.length ? { ...rec, own: [...fresh, ...rec.own] } : rec;
}
/** The user explicitly saved (true) or removed (false) a shelf sticker. */
export function markShelf(rec, ref, saved) {
  if (!ref) return rec;
  return saved
    ? { ...rec, saved: withRef(rec.saved, ref), removed: without(rec.removed, ref) }
    : { ...rec, saved: without(rec.saved, ref), removed: withRef(rec.removed, ref), own: without(rec.own, ref) };
}

const refsOf = (list) => (list || []).map((i) => (typeof i === 'string' ? i : i?.ref)).filter(Boolean);

/**
 * Split the live shelf (zenUsers/{uid}/stickers, newest first) into the "Saved" and "Your drawings" sections.
 * Saved = shelf refs that are not known own drawings, plus own drawings the user explicitly saved.
 * Own = known own drawings on the shelf that were not explicitly saved, then in-flight outbox drawings.
 */
export function splitShelf(shelf, rec, pending = [], limit = OWN_LIMIT) {
  const ownSet = new Set(rec.own), savedSet = new Set(rec.saved), removedSet = new Set(rec.removed);
  const rows = (shelf || []).filter((i) => isStickerRef(i?.ref) && !removedSet.has(i.ref));
  const isOwnOnly = (ref) => ownSet.has(ref) && !savedSet.has(ref);
  const saved = rows.filter((i) => !isOwnOnly(i.ref));
  const own = rows.filter((i) => isOwnOnly(i.ref));
  const seen = new Set([...refsOf(saved), ...refsOf(own)]);
  const live = (pending || []).filter((i) => i?.ref && !seen.has(i.ref) && !removedSet.has(i.ref) && (seen.add(i.ref), true));
  return { saved, own: [...live, ...own].slice(0, limit) };
}

/** In-flight outbox drawings (inline data:image before upload, or an uploaded ref not yet on the shelf). */
export const pendingOwnDrawings = (messages, uid) => collectOwnDrawings((messages || []).filter((m) => m?._out || m?.direction === 'out' || String(m?.id || '').startsWith('local-')), uid);

/**
 * One-time historical backfill: scans each chat's newest messages once per account, saves discovered own drawings
 * to the shelf, and records them locally. Marks the account done only when every chat was read.
 */
export async function backfillOwnDrawings({ uid, chatIds, storage, scanChat, saveShelf }) {
  if (!uid || !chatIds?.length) return { ran: false, reason: 'no-chats' };
  if (await storage.getItem(backfillKey(uid))) return { ran: false, reason: 'done' };
  const pages = await Promise.all(chatIds.map((peer) => Promise.resolve().then(() => scanChat(peer)).catch(() => null)));
  const found = collectOwnDrawings(pages.filter(Boolean).flat(), uid).filter((i) => isStickerRef(i.ref));
  const rec = parseRecord(await storage.getItem(recordKey(uid)));
  const removed = new Set(rec.removed);
  const keep = found.filter((i) => !removed.has(i.ref));
  const results = await Promise.all(keep.map((i) => Promise.resolve().then(() => saveShelf(i.ref, i.createdAt)).then(() => true, () => false)));
  const savedRefs = keep.filter((_, n) => results[n]).map((i) => i.ref);
  const next = addOwn(rec, savedRefs);
  if (next !== rec) await storage.setItem(recordKey(uid), JSON.stringify(next));
  const complete = pages.every(Boolean) && results.every(Boolean);
  if (complete) await storage.setItem(backfillKey(uid), '1');
  return { ran: true, complete, found: savedRefs.length };
}
