import { nextDueAt } from './notifications/reconcile.js';
import { pendingNotifyIds } from './notifications/schedule.js';

/**
 * Per-user mailboxes (docs/zen-message-data-split.md): `zenUsers/{id}` holds one user minus messages, and each message
 * is its own `zenMessages/{ownerId}_{messageId}` (one copy per mailbox). Pure; derived fields are only computed here.
 */
const keyOf = (i) => (i?.provider && i?.subject ? `${i.provider}:${i.subject}` : null);
const identityKeys = (u) => [...new Set([keyOf(u), ...(u.identities || []).map(keyOf)].filter(Boolean))];
/** What a contact list shows of a person; contacts read only this field of each other's doc. */
export const cardOf = (u) => ({ firstName: u.firstName || '', avatar: u.avatar || null, dayHour: u.dayHour ?? null, dayMinute: u.dayMinute ?? null, offsetMinutes: u.offsetMinutes ?? null });

/** Messages the rules can still change: held, waiting to notify, in the next digest, or incoming rows reconcile has not
 *  stamped yet. Writes load only these; everything else is history, read only by the inbox. */
export function isLive(user, m) {
  if (!m.visible || pendingNotifyIds(user).has(m.id) || (user.digest?.messageIds || []).includes(m.id)) return true;
  return m.direction === 'in' && !m.rule && Number.isFinite(user.ruleSince) && (Number(m.createdAt) || 0) >= user.ruleSince;
}

export function userFields(user, sessionKeys, now) {
  const { messages, ...rest } = user;
  return { json: JSON.stringify(rest), card: cardOf(user), sessionKeys, identityKeys: identityKeys(user), email: user.email || '', pushToken: user.pushToken || null, dueAt: nextDueAt({ users: { [user.id]: user } }, now) };
}

/** What the cron already copied from the old shared blob: hashed session tokens and, per user, contact edges and
 *  message ids (never the data itself), so the next pass picks up only what old app builds added since. */
export const blobIndex = (blob, hashToken) => ({
  sessions: Object.keys(blob.sessions || {}).map(hashToken),
  reports: (blob.reports || []).map((r) => r.id),
  users: Object.fromEntries(Object.entries(blob.users || {}).map(([id, u]) => [id, { contacts: (u.contacts || []).map((c) => `${c.id}:${c.status || 'active'}`), messages: (u.messages || []).map((m) => m.id) }])),
});
