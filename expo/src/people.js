import { isUid, isZenId, normalizeId } from './data/schema.js';

/** Firestore accounts auto-widen via accounts.js. */
export const CODE_LENGTH = 2;
export const LOOKUP_MAX = 8;
export { isUid as isLookupCode, isZenId };
export const normalizeCode = normalizeId;

export function fnv(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function firstName(value) {
  const word = String(value ?? '').trim().split(/\s+/)[0] || '';
  return word.slice(0, 18);
}

/** Delete-account confirmation: trimmed, inner spaces collapsed, case-sensitive. */
export const nameMatches = (typed, name) => { const t = (v) => String(v || '').trim().replace(/\s+/g, ' '); return Boolean(t(name)) && t(typed) === t(name); };

export function avatarGlyph(name, id) {
  const nick = firstName(name);
  return nick ? nick.slice(0, 2).toUpperCase() : (normalizeCode(id) || String(id || '?')).slice(0, 2);
}

/** Deterministic free slot in `00`…`99`; null when all 100 are taken. */
export function accountCode(provider, subject, taken = () => false) {
  const start = fnv(`${provider}:${subject}`) % 100;
  for (let n = 0; n < 100; n += 1) {
    const code = String((start + n) % 100).padStart(CODE_LENGTH, '0');
    if (!taken(code)) return code;
  }
  return null;
}
