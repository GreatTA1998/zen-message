import { isGroupId, isUid, normalizeId } from './schema.js';

export const WILL_REPLY_SOON = 'zenWillReplySoon';
export const WILL_REPLY_SOON_LABEL = 'Will reply soon';
/** Long-press / group action that turns the private dot and the shared signal on. */
export const MARK_WILL_REPLY_SOON = 'Mark as "Will reply soon"';
export const REMOVE_WILL_REPLY_SOON = 'Remove "Will reply soon"';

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

/**
 * The contact menu / group toggle for my own marker: `Mark as "Will reply soon"` until I have marked the chat,
 * then `Remove "Will reply soon"` to clear it. `next` is the marker state a tap sets.
 */
export function replySoonAction(marked) {
  const on = marked === true;
  return on
    ? { label: REMOVE_WILL_REPLY_SOON, icon: 'x-circle', next: false }
    : { label: MARK_WILL_REPLY_SOON, icon: 'clock', next: true };
}

/**
 * Contacts with my own just-tapped marker applied on top of the inbox copy, so the dot and the menu follow the
 * tap at once even while the inbox is still showing an older copy. `overrides` maps chat id -> boolean.
 */
export function applyReplyLaterOverrides(contacts = [], overrides = {}) {
  if (!overrides || !Object.keys(overrides).length) return contacts;
  return contacts.map((c) => {
    if (!Object.prototype.hasOwnProperty.call(overrides, c.id)) return c;
    if (overrides[c.id] === true) return c.replyLater === true ? c : { ...c, replyLater: true };
    if (c.replyLater !== true) return c;
    const { replyLater, ...rest } = c;
    return rest;
  });
}

/** Drop overrides the inbox copy has caught up with, so later changes from other devices show through. */
export function settleReplyLaterOverrides(overrides, contacts = []) {
  const ids = Object.keys(overrides || {});
  if (!ids.length) return overrides;
  const next = { ...overrides };
  let changed = false;
  for (const id of ids) {
    const c = contacts.find((x) => x.id === id);
    if (c && (c.replyLater === true) === (overrides[id] === true)) { delete next[id]; changed = true; }
  }
  return changed ? next : overrides;
}
