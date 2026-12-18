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

/**
 * Initials typography for a PersonAvatar disc. The app text-size setting scales every Text by `scale`,
 * but the disc does not grow, and wide (CJK, kana, hangul, full-width) glyphs are ~1em each, so two of
 * them overflow the disc at larger settings. Latin initials keep the original size.
 * Returned fontSize/lineHeight are pre-scale values, so the rendered size is independent of `scale`.
 */
const WIDE_GLYPH = /[\u1100-\u11FF\u2E80-\u303F\u3040-\u30FF\u3100-\u312F\u3130-\u318F\u31A0-\u31BF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;
export const isWideGlyph = (glyph) => WIDE_GLYPH.test(String(glyph ?? ''));
const LATIN_RATIO = 0.34, WIDE_PAIR_RATIO = 0.35, WIDE_SINGLE_RATIO = 0.46;
export function avatarInitialsStyle(glyph, disk, scale = 1) {
  const text = String(glyph ?? ''), chars = [...text];
  const s = scale > 0 ? scale : 1;
  if (!chars.some((c) => WIDE_GLYPH.test(c))) return { fontSize: Math.round(disk * LATIN_RATIO) };
  const wide = chars.filter((c) => WIDE_GLYPH.test(c)).length;
  const ratio = chars.length >= 2 && wide >= 1 ? WIDE_PAIR_RATIO : WIDE_SINGLE_RATIO;
  const rendered = disk * ratio;
  // A square line box the size of the disc, with the glyphs centred in it, so font metrics
  // (Latin vs CJK fallback ascenders) cannot shift the initials off the disc's centre.
  return { fontSize: rendered / s, lineHeight: disk / s, textAlign: 'center', includeFontPadding: false, flexShrink: 0 };
}
