import { normalizeId } from './schema.js';

/** The current account's reply-later contacts, remembered from the inbox so sending needs no extra read. */
let current = null;

export function rememberReplyLater(uid, contacts) {
  if (!uid || !contacts) { current = null; return; }
  current = {
    uid,
    marked: new Set(contacts.filter((c) => c.replyLater === true).map((c) => normalizeId(c.id))),
  };
}

export function noteReplyLater(uid, id, on) {
  if (!current || current.uid !== uid) current = { uid, marked: new Set() };
  const key = normalizeId(id);
  if (on) current.marked.add(key);
  else current.marked.delete(key);
}

export function takeReplyLater(uid, id) {
  const key = normalizeId(id);
  if (!current || current.uid !== uid || !current.marked.has(key)) return false;
  current.marked.delete(key);
  return true;
}
