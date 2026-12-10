import { nextDueAt } from './notifications/gate.js';

/**
 * Blob (zenExpoState/live) ↔ per-user mailbox docs (docs/zen-message-data-split.md). Pure; token hashing is
 * injected. Derived fields (dueAt, lookup keys, peer cards, message index fields) are only ever computed here.
 */
const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;
const keyOf = (i) => (i?.provider && i?.subject ? `${i.provider}:${i.subject}` : null);
const identityKeys = (u) => [...new Set([keyOf(u), ...(u.identities || []).map(keyOf)].filter(Boolean))];
const card = (p) => ({ firstName: p.firstName || '', avatar: p.avatar || null, dayHour: p.dayHour ?? null, dayMinute: p.dayMinute ?? null, offsetMinutes: p.offsetMinutes ?? null });

export function projectUser(user, { users = {}, sessionKeys = [], now }) {
  const { messages = [], ...rest } = user;
  const cards = Object.fromEntries((user.contacts || []).filter((c) => users[c.id]).map((c) => [c.id, card(users[c.id])]));
  return {
    id: user.id,
    fields: { json: JSON.stringify(rest), dueAt: nextDueAt({ users: { [user.id]: user } }, now), pushToken: user.pushToken || null, email: user.email || '', identityKeys: identityKeys(user), sessionKeys, cards },
    messages: messages.map((m) => ({ id: m.id, fields: { json: JSON.stringify(m), contactId: m.contactId ?? null, visible: m.visible === true, updatedAt: m.createdAt ?? now } })),
  };
}

/** → { users: [{ id, fields, messages: [{ id, fields }] }], reports, issues } */
export function projectBlob(state, { hashToken, now = Date.now() }) {
  const users = state?.users || {}, keys = {}, issues = { orphanSessions: 0, invalidIds: [], duplicateMessageIds: [] };
  for (const [token, uid] of Object.entries(state?.sessions || {})) {
    if (users[uid]) (keys[uid] ??= []).push(hashToken(token)); else issues.orphanSessions += 1;
  }
  const projected = Object.values(users).map((u) => projectUser(u, { users, sessionKeys: keys[u.id] || [], now }));
  for (const u of projected) {
    if (!DOC_ID.test(String(u.id))) issues.invalidIds.push(u.id);
    const seen = new Set();
    for (const m of u.messages) {
      if (!DOC_ID.test(String(m.id))) issues.invalidIds.push(`${u.id}/${m.id}`);
      if (seen.has(m.id)) issues.duplicateMessageIds.push(`${u.id}/${m.id}`);
      seen.add(m.id);
    }
  }
  return { users: projected, reports: state?.reports || [], issues };
}

/** Inverse for rollback. Sessions are stored only as hashes, so they cannot come back (those users sign in again). */
export function assembleBlob({ users, reports = [] }) {
  const out = { users: Object.fromEntries(users.map((u) => [u.id, { ...JSON.parse(u.fields.json), messages: u.messages.map((m) => JSON.parse(m.fields.json)) }])), sessions: {} };
  return reports.length ? { ...out, reports } : out;
}
