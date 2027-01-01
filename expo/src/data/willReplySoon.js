import { isGroupId, isUid, normalizeId } from './schema.js';

export const WILL_REPLY_SOON = 'zenWillReplySoon';
export const WILL_REPLY_SOON_LABEL = 'Will reply soon';
/** Long-press / group action that turns the private dot and the shared signal on. */
export const MARK_WILL_REPLY_SOON = 'Mark as "Will reply soon"';
export const MARK_AS_READ = 'Mark as read';

/**
 * One shared doc per chat, readable by everyone in it: { soon: { [uid]: serverTimestamp } }.
 * A DM is keyed by its two Zen IDs sorted and joined with "_" (Zen IDs never contain "_"); a group by its G id.
 */
export function willReplySoonDocId(me, chat) {
  const a = normalizeId(me), b = normalizeId(chat);
  if (isGroupId(b)) return b;
  if (!isUid(a) || !isUid(b) || a === b) return null;
  return a < b ? a + '_' + b : b + '_' + a;
}

const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : null);

/**
 * Who in this chat has signalled "Will reply soon" to me, as [{ id, at }]. My own signal is never included.
 * A signal stops showing once that person has written in the chat after marking it, so a reply sent from an
 * older client (which cannot clear the shared doc) still hides the line.
 */
export function willReplySoonFrom(soon, { me, chat, messages = [] }) {
  if (!soon || typeof soon !== 'object') return [];
  const group = isGroupId(normalizeId(chat));
  return Object.keys(soon)
    .filter((id) => id !== me && (group || id === normalizeId(chat)))
    .map((id) => ({ id, at: ms(soon[id]) }))
    .filter(({ id, at }) => at != null && !messages.some((m) => m.from === id && !m._out && Number(m.createdAt) > at))
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

/** My latest message in the chat (sent or still queued), which is where the other person's line goes. */
export function lastOwnMessageId(messages = []) {
  let best = null;
  for (const m of messages) {
    if (m.direction !== 'out') continue;
    if (!best || Number(m.createdAt) >= Number(best.createdAt)) best = m;
  }
  return best?.id ?? null;
}

/** "Will reply soon" in a DM; in a group each person's name comes first: "Ann · Will reply soon". */
export function willReplySoonText(from, { group = false, nameOf = () => '' } = {}) {
  if (!from.length) return '';
  if (!group) return WILL_REPLY_SOON_LABEL;
  return from.map(({ id }) => nameOf(id) || id).join(', ') + ' · ' + WILL_REPLY_SOON_LABEL;
}
