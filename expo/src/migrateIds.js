import { accountCode, isCode, normalizeCode } from './people.js';

/** Prefer provider:subject hash; already-numeric IDs keep their slot. */
export function planIdMigration(state) {
  const users = state?.users || {}, mapping = {}, taken = new Set();
  for (const id of Object.keys(users)) if (isCode(id)) { mapping[id] = id; taken.add(id); }
  for (const oldId of Object.keys(users).filter((id) => !isCode(id)).sort()) {
    const user = users[oldId];
    const next = accountCode(user?.provider || 'unknown', user?.subject || oldId, (c) => taken.has(c));
    if (!next) throw new Error(`code_exhausted while mapping ${oldId}`);
    mapping[oldId] = next; taken.add(next);
  }
  return mapping;
}

const mapId = (id, mapping) => { const key = normalizeCode(id); return key && mapping[key] ? mapping[key] : id; };
export const invertMapping = (mapping) => Object.fromEntries(Object.entries(mapping).map(([from, to]) => [to, from]));

function rewriteUser(user, mapping, oldId) {
  const next = {
    ...user,
    id: mapping[oldId] || oldId,
    contacts: (user.contacts || []).map((c) => ({ ...c, id: mapId(c.id, mapping) })),
    messages: (user.messages || []).map((m) => {
      const contactId = mapId(m.contactId, mapping), out = { ...m, contactId };
      if (m.contactName != null && mapping[normalizeCode(m.contactName)]) out.contactName = mapId(m.contactName, mapping);
      return out;
    }),
  };
  if (user.contactId) next.contactId = mapId(user.contactId, mapping);
  if (Array.isArray(user.blocked)) next.blocked = user.blocked.map((id) => mapId(id, mapping));
  return next;
}

/** Pure rewrite of the shared live doc. Inverse mapping restores. */
export function rewriteStateIds(state, mapping) {
  const users = {}, sessions = {};
  for (const [oldId, user] of Object.entries(state.users || {})) { const next = rewriteUser(user, mapping, oldId); users[next.id] = next; }
  for (const [token, userId] of Object.entries(state.sessions || {})) sessions[token] = mapId(userId, mapping);
  const out = { ...state, users, sessions };
  if ('reports' in state) out.reports = (state.reports || []).map((r) => ({ ...r, reporterId: mapId(r.reporterId, mapping), reportedId: mapId(r.reportedId, mapping) }));
  return out;
}

/** Every record path that would change (dry-run report). */
export function listRewrites(state, mapping) {
  const rows = [];
  for (const [oldId, user] of Object.entries(state.users || {})) {
    const nextId = mapping[oldId] || oldId;
    if (nextId !== oldId) rows.push({ kind: 'user', path: `users.${oldId}`, from: oldId, to: nextId, name: user.firstName || '' });
    if (user.contactId && mapId(user.contactId, mapping) !== user.contactId) rows.push({ kind: 'settings', path: `users.${oldId}.contactId`, from: user.contactId, to: mapId(user.contactId, mapping) });
    for (const c of user.contacts || []) { const to = mapId(c.id, mapping); if (to !== c.id) rows.push({ kind: 'contact', path: `users.${oldId}.contacts`, from: c.id, to, status: c.status || 'active' }); }
    for (const m of user.messages || []) { const to = mapId(m.contactId, mapping); if (to !== m.contactId) rows.push({ kind: 'message', path: `users.${oldId}.messages.${m.id}`, from: m.contactId, to }); }
    for (const id of user.blocked || []) { const to = mapId(id, mapping); if (to !== id) rows.push({ kind: 'blocked', path: `users.${oldId}.blocked`, from: id, to }); }
  }
  for (const [token, userId] of Object.entries(state.sessions || {})) {
    const to = mapId(userId, mapping); if (to !== userId) rows.push({ kind: 'session', path: `sessions.${token.slice(0, 8)}…`, from: userId, to });
  }
  for (const [index, r] of (state.reports || []).entries()) {
    for (const field of ['reporterId', 'reportedId']) {
      const to = mapId(r[field], mapping); if (to !== r[field]) rows.push({ kind: 'report', path: `reports[${index}].${field}`, from: r[field], to });
    }
  }
  return rows;
}
