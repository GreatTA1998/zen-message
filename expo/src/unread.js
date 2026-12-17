import { isGroupId, normalizeId } from './data/schema.js';

/** Read state: one doc per user, { at: { [chatId]: lastRead ms } }. Opening a chat or sending in it moves lastRead. */
export const READ = 'zenReads';

/** The one unread rule, shared by the app and the push server: a message is unread when someone else sent it after my lastRead for its chat. */
export const isUnread = (mine, createdAt, lastRead) => !mine && (Number(createdAt) || 0) > (Number(lastRead) || 0);

/** The same rule as Firestore count terms, each [sign, filters], on top of members array-contains uid and createdAt > lastRead. */
export const unreadTerms = (uid, chat) => (isGroupId(chat)
  ? [[1, [['to', '==', chat]]], [-1, [['from', '==', uid], ['to', '==', chat]]]]
  : [[1, [['from', '==', chat], ['to', '==', uid]]]]);

/** Unread messages per chat from inbox items ({ contactId, direction, createdAt }). Pending requests and the chat on screen count 0. */
export function unreadCounts(contacts, selectedId, messages, lastRead = {}) {
  const out = {}, open = new Set((contacts || []).filter((c) => !(c.status || '').startsWith('pending')).map((c) => normalizeId(c.id)));
  for (const m of messages || []) {
    const chat = normalizeId(m.contactId);
    if (open.has(chat) && chat !== selectedId && isUnread(m.direction !== 'in', m.createdAt, lastRead?.[chat])) out[chat] = (out[chat] || 0) + 1;
  }
  return out;
}

/** Newest message time per chat. */
export function newestByChat(messages) {
  const out = {};
  for (const m of messages || []) { const c = normalizeId(m.contactId); out[c] = Math.max(out[c] || 0, Number(m.createdAt) || 0); }
  return out;
}
