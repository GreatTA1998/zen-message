/**
 * Assign numeric lookup aliases (zenCodes) to legacy letter Auth UIDs.
 * Never rewrites Auth UIDs, contacts, or messages — only zenCodes + profile.friendCode.
 */
import { nextAccountCode } from './accountCodes.js';
import { isLegacyId, isZenId, normalizeId } from '../../expo/src/data/schema.js';

/**
 * @param {Record<string, { firstName?: string, friendCode?: string|null }>} profiles
 * @param {Record<string, { uid: string }>} existingCodes zenCodes id → { uid }
 * @returns {{ mapping: Record<string, string>, writes: Array<{ kind: string, path: string, uid: string, code: string }>, skipped: string[] }}
 */
export function planFriendCodes(profiles = {}, existingCodes = {}) {
  const taken = new Set([
    ...Object.keys(profiles).filter((id) => isZenId(id)),
    ...Object.keys(existingCodes).filter((id) => isZenId(id)),
  ]);
  const byUid = new Map();
  for (const [code, row] of Object.entries(existingCodes)) {
    const uid = normalizeId(row?.uid);
    if (isZenId(code) && isLegacyId(uid)) byUid.set(uid, normalizeId(code));
  }

  const mapping = {};
  const writes = [];
  const skipped = [];
  const letterUids = Object.keys(profiles).filter((id) => isLegacyId(id)).sort();

  for (const uid of letterUids) {
    const existing = byUid.get(uid);
    if (existing) {
      mapping[uid] = existing;
      taken.add(existing);
      const fc = profiles[uid]?.friendCode;
      if (normalizeId(fc) !== existing) {
        writes.push({ kind: 'profile.friendCode', path: `zenProfiles/${uid}`, uid, code: existing });
      } else {
        skipped.push(uid);
      }
      continue;
    }

    const preferred = normalizeId(profiles[uid]?.friendCode);
    let code = (isZenId(preferred) && !taken.has(preferred)) ? preferred : null;
    if (!code) code = nextAccountCode('friend', uid, (c) => taken.has(c));
    if (!code) throw Object.assign(new Error(`code_exhausted while mapping ${uid}`), { code: 'code_exhausted' });
    mapping[uid] = code;
    taken.add(code);
    writes.push({ kind: 'zenCodes', path: `zenCodes/${code}`, uid, code });
    writes.push({ kind: 'profile.friendCode', path: `zenProfiles/${uid}`, uid, code });
  }

  return { mapping, writes, skipped };
}

/** Integrity check: contacts + messages for letter UIDs must be unchanged by this plan. */
export function verifyEdgesUntouched(snapshot, plan) {
  const letter = new Set(Object.keys(plan.mapping));
  const edges = snapshot.edges || [];
  const messages = snapshot.messages || [];
  const edgeHits = edges.filter((e) => letter.has(e.owner) || letter.has(e.peer));
  const messageHits = messages.filter((m) => (m.members || []).some((id) => letter.has(normalizeId(id))));
  const rewritten = (plan.writes || []).filter((w) => w.kind !== 'zenCodes' && w.kind !== 'profile.friendCode');
  return {
    ok: rewritten.length === 0,
    letterUsers: letter.size,
    edgeCount: edgeHits.length,
    messageCount: messageHits.length,
    forbiddenWrites: rewritten.length,
  };
}

export function applyFriendCodes(db, plan, { dryRun = true } = {}) {
  const ops = [];
  for (const w of plan.writes) {
    if (w.kind === 'zenCodes') ops.push({ set: { path: w.path, data: { uid: w.uid } } });
    else if (w.kind === 'profile.friendCode') ops.push({ merge: { path: w.path, data: { friendCode: w.code } } });
  }
  if (dryRun) return { dryRun: true, opCount: ops.length, ops };
  return { dryRun: false, opCount: ops.length, ops, commit: async () => {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = db.batch();
      for (const op of ops.slice(i, i + 400)) {
        const ref = db.doc(op.set?.path || op.merge.path);
        if (op.set) batch.set(ref, op.set.data);
        else batch.set(ref, op.merge.data, { merge: true });
      }
      await batch.commit();
    }
  } };
}
