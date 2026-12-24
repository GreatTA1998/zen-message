import AsyncStorage from '@react-native-async-storage/async-storage';
import { isStickerRef } from '../stickers.js';
import { addOwn, markShelf, parseRecord, recordKey } from './ownDrawings.js';

/** Local per-account own-drawings record (AsyncStorage), shared by the send path and the hook. */
export const ownDrawingsStorage = AsyncStorage?.default ?? AsyncStorage;

const listeners = new Set();
export const subscribeOwnDrawings = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const announce = (uid, rec) => { for (const fn of listeners) fn(uid, rec); };
const queues = new Map();
/** Serialized read-modify-write of one account's local record. */
export function updateRecord(uid, fn) {
  const next = (queues.get(uid) || Promise.resolve()).then(async () => {
    const rec = parseRecord(await ownDrawingsStorage.getItem(recordKey(uid)));
    const out = fn(rec);
    if (out !== rec) { await ownDrawingsStorage.setItem(recordKey(uid), JSON.stringify(out)); announce(uid, out); }
    return out;
  }).catch(() => null);
  queues.set(uid, next);
  return next;
}

/** A drawing the user sent (uploaded zen-media ref) joins their own drawings on every device via the sticker shelf. */
export async function rememberOwnDrawing(uid, ref, saveShelf) {
  if (!uid || !isStickerRef(ref)) return;
  const rec = parseRecord(await ownDrawingsStorage.getItem(recordKey(uid)).catch(() => null));
  if (rec.removed.includes(ref)) return;
  await saveShelf(ref).catch((e) => console.warn('[stickers] own drawing', e?.code || e?.message));
  await updateRecord(uid, (cur) => addOwn(cur, [ref]));
}

/** Record an explicit save (true) or removal (false) from the shelf. */
export const noteShelfChange = (uid, ref, saved) => (uid ? updateRecord(uid, (rec) => markShelf(rec, ref, saved)) : Promise.resolve(null));

