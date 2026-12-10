import { nextDueAt } from './notifications/gate.js';

/**
 * Blob (zenExpoState/live) ↔ flat docs: zenUsers/{id} and zenMessages/{ownerId}_{messageId}, one message copy per
 * mailbox (docs/zen-message-data-split.md). Pure; token hashing is injected. Derived fields (dueAt, lookup keys,
 * peer cards, message ownerId/peerId/visible/updatedAt) are only ever computed here.
 */
const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;
const OWNER_ID = /^[A-Za-z0-9-]{1,64}$/; // no '_': it separates owner and message in zenMessages ids
const keyOf = (i) => (i?.provider && i?.subject ? `${i.provider}:${i.subject}` : null);
const identityKeys = (u) => [...new Set([keyOf(u), ...(u.identities || []).map(keyOf)].filter(Boolean))];
const card = (p) => ({ firstName: p.firstName || '', avatar: p.avatar || null, dayHour: p.dayHour ?? null, dayMinute: p.dayMinute ?? null, offsetMinutes: p.offsetMinutes ?? null });

/** → { user: { id, fields }, messages: [{ id, fields }] } for one user of the blob. */
export function projectUser(user, { users = {}, sessionKeys = [], now }) {
  const { messages = [], ...rest } = user;
  const cards = Object.fromEntries((user.contacts || []).filter((c) => users[c.id]).map((c) => [c.id, card(users[c.id])]));
  return {
    user: { id: user.id, fields: { json: JSON.stringify(rest), dueAt: nextDueAt({ users: { [user.id]: user } }, now), pushToken: user.pushToken || null, email: user.email || '', identityKeys: identityKeys(user), sessionKeys, cards } },
    messages: messages.map((m) => ({ id: `${user.id}_${m.id}`, fields: { ownerId: user.id, peerId: m.contactId ?? null, json: JSON.stringify(m), visible: m.visible === true, updatedAt: m.createdAt ?? now } })),
  };
}

/** → { users: [{ id, fields }], messages: [{ id, fields }], reports, issues } */
export function projectBlob(state, { hashToken, now = Date.now() }) {
  const users = state?.users || {}, keys = {}, issues = { orphanSessions: 0, invalidIds: [], duplicateMessageIds: [] };
  for (const [token, uid] of Object.entries(state?.sessions || {})) {
    if (users[uid]) (keys[uid] ??= []).push(hashToken(token)); else issues.orphanSessions += 1;
  }
  const projected = Object.values(users).map((u) => projectUser(u, { users, sessionKeys: keys[u.id] || [], now }));
  const seen = new Set();
  for (const { user, messages } of projected) {
    if (!OWNER_ID.test(String(user.id))) issues.invalidIds.push(user.id);
    for (const m of messages) {
      if (!DOC_ID.test(m.id)) issues.invalidIds.push(m.id);
      if (seen.has(m.id)) issues.duplicateMessageIds.push(m.id);
      seen.add(m.id);
    }
  }
  return { users: projected.map((p) => p.user), messages: projected.flatMap((p) => p.messages), reports: state?.reports || [], issues };
}

/** Inverse for rollback. Sessions are stored only as hashes, so they cannot come back (those users sign in again). */
export function assembleBlob({ users, messages = [], reports = [] }) {
  const out = { users: Object.fromEntries(users.map((u) => [u.id, { ...JSON.parse(u.fields.json), messages: [] }])), sessions: {} };
  for (const m of messages) out.users[m.fields.ownerId]?.messages.push(JSON.parse(m.fields.json));
  return reports.length ? { ...out, reports } : out;
}
