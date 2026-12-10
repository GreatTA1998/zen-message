/** New user IDs: exactly two digits, leading zeros kept (`00`…`99`). */
export const CODE_FORMAT = /^\d{2}$/;
export const CODE_LENGTH = 2;
/** Pre-migration letter IDs (Crockford-ish, no 1/I/L). Accepted on lookup until rewritten. */
const LEGACY_CODE = /^[023456789ABCDEFGHJKMNOPQRSTUVWXYZ]{3}$/;
const TONES = [
  ['#3d6b5a', '#e7f1ec'],
  ['#5a4f3d', '#f3eee6'],
  ['#3d556b', '#e6eef4'],
  ['#6b4a3d', '#f4ebe6'],
  ['#4a5a3d', '#eef2e6'],
  ['#55405a', '#f0e8f2'],
  ['#3d5a5a', '#e6f0f0'],
  ['#6b5a3d', '#f4f0e6'],
];

function fnv(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function normalizeCode(value) {
  return String(value ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function isCode(value) {
  return CODE_FORMAT.test(normalizeCode(value));
}

export function isLookupCode(value) {
  const code = normalizeCode(value);
  return CODE_FORMAT.test(code) || LEGACY_CODE.test(code);
}

export function firstName(value) {
  const word = String(value ?? '').trim().split(/\s+/)[0] || '';
  return word.slice(0, 18);
}

export const avatarSeed = (id) => fnv(String(id ?? ''));

export function avatarTone(id) {
  const [fg, bg] = TONES[avatarSeed(id) % TONES.length];
  return { bg, fg };
}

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
