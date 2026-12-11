import { isLegacyId, isZenId, normalizeId } from '../../expo/src/data/schema.js';

function fnv(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}

/** Numeric Zen ID candidates: width 2, then 3, … Leading zeros matter. */
export function* accountCodeCandidates(provider, subject, { minWidth = 2, maxWidth = 8 } = {}) {
  for (let width = minWidth; width <= maxWidth; width += 1) {
    const cap = 10 ** width;
    const start = fnv(`${provider}:${subject}`) % cap;
    for (let n = 0; n < cap; n += 1) yield String((start + n) % cap).padStart(width, '0');
  }
}

export function nextAccountCode(provider, subject, taken = () => false, opts) {
  for (const code of accountCodeCandidates(provider, subject, opts)) if (!taken(code)) return code;
  return null;
}

/** zenCodes aliases for letter Auth UIDs — never rewrites contacts/messages. */
export function planFriendCodes(profiles = {}, existingCodes = {}) {
  const taken = new Set([...Object.keys(profiles), ...Object.keys(existingCodes)].filter(isZenId));
  const byUid = new Map();
  for (const [code, row] of Object.entries(existingCodes)) {
    const uid = normalizeId(row?.uid);
    if (isZenId(code) && isLegacyId(uid)) byUid.set(uid, normalizeId(code));
  }
  const mapping = {}, writes = [];
  for (const uid of Object.keys(profiles).filter(isLegacyId).sort()) {
    let code = byUid.get(uid);
    if (!code) {
      const preferred = normalizeId(profiles[uid]?.friendCode);
      code = (isZenId(preferred) && !taken.has(preferred)) ? preferred : nextAccountCode('friend', uid, (c) => taken.has(c));
      if (!code) throw Object.assign(new Error(`code_exhausted while mapping ${uid}`), { code: 'code_exhausted' });
      writes.push({ kind: 'zenCodes', path: `zenCodes/${code}`, uid, code });
    }
    taken.add(code);
    mapping[uid] = code;
    if (normalizeId(profiles[uid]?.friendCode) !== code) {
      writes.push({ kind: 'profile.friendCode', path: `zenProfiles/${uid}`, uid, code });
    }
  }
  return { mapping, writes };
}

export const friendCodePlanOk = (plan) => (plan.writes || []).every((w) => w.kind === 'zenCodes' || w.kind === 'profile.friendCode');
