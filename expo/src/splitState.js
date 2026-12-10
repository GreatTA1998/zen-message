/**
 * Pure projection helpers: zenExpoState/live blob ↔ granular zenUsers / zenSessions.
 * No I/O. Used by Stage 1 dry-run / backup tooling and later dual-write.
 */

/** User fields that stay on zenUsers/{id} (not contacts/messages). */
const USER_DOC_KEYS = [
  'id', 'provider', 'subject', 'firstName', 'contactId', 'mode', 'digest',
  'schedule', 'offset', 'pushToken', 'pushTokens', 'identities', 'blocked',
  'ruleSince', 'createdAt', 'updatedAt', 'photoUrl', 'email',
];

export function projectUserDoc(user) {
  if (!user || typeof user !== 'object') return null;
  const doc = {};
  for (const key of USER_DOC_KEYS) {
    if (user[key] !== undefined) doc[key] = user[key];
  }
  if (doc.id == null && user.id != null) doc.id = user.id;
  return doc;
}

/** @returns {{ peerId: string, status?: string, notifyAll?: boolean }[]} */
export function projectContacts(user) {
  const list = Array.isArray(user?.contacts) ? user.contacts : [];
  return list.map((c) => ({
    peerId: String(c.id),
    ...(c.status != null ? { status: c.status } : {}),
    ...(c.notifyAll != null ? { notifyAll: c.notifyAll } : {}),
  }));
}

/** @returns {{ messageId: string, doc: object }[]} */
export function projectMessages(user) {
  const list = Array.isArray(user?.messages) ? user.messages : [];
  return list.map((m, i) => {
    const messageId = String(m.id ?? m.clientId ?? `idx-${i}`);
    const { id: _id, ...rest } = m;
    return { messageId, doc: { ...rest, id: messageId } };
  });
}

/** @returns {{ token: string, userId: string }[]} */
export function projectSessions(sessions) {
  return Object.entries(sessions || {}).map(([token, userId]) => ({
    token: String(token),
    userId: String(userId),
  }));
}

/**
 * Full dry-run plan from parsed live blob. Idempotent upsert keys only — no writes.
 * @returns {{ users: number, contacts: number, messages: number, sessions: number, reports: number, paths: string[] }}
 */
export function planSplitBackfill(state) {
  const paths = [];
  let contacts = 0;
  let messages = 0;
  const users = Object.values(state?.users || {});
  for (const user of users) {
    const id = String(user.id);
    paths.push(`zenUsers/${id}`);
    for (const c of projectContacts(user)) {
      contacts += 1;
      paths.push(`zenUsers/${id}/contacts/${c.peerId}`);
    }
    for (const m of projectMessages(user)) {
      messages += 1;
      paths.push(`zenUsers/${id}/messages/${m.messageId}`);
    }
  }
  const sessions = projectSessions(state?.sessions);
  for (const s of sessions) paths.push(`zenSessions/${s.token}`);
  const reports = Array.isArray(state?.reports) ? state.reports.length : 0;
  for (let i = 0; i < reports; i += 1) paths.push(`zenReports/${i}`);
  return {
    users: users.length,
    contacts,
    messages,
    sessions: sessions.length,
    reports,
    paths,
  };
}

/** Rebuild a blob user from projected pieces (rollback / dual-read assembly). */
export function assembleUserFromParts(userDoc, contacts, messages) {
  return {
    ...userDoc,
    contacts: (contacts || []).map(({ peerId, ...rest }) => ({ id: peerId, ...rest })),
    messages: (messages || []).map(({ messageId, doc }) => doc ?? { id: messageId }),
  };
}

/** Feature flags — all off until a later stage flips host dual-write. */
export const SPLIT_FLAGS = Object.freeze({
  dualWrite: false,
  dualRead: false,
  cutover: false,
  writeGranular: false,
});
