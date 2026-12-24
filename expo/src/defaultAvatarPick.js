/** Pure, deterministic pick of a default avatar picture (no asset imports, so it is unit-testable in Node). */
export const DEFAULT_AVATAR_COUNT = 9;

/** FNV-1a over UTF-16 code units, finished with an avalanche mix, as an unsigned 32-bit integer. */
export function avatarHash(seed) {
  const s = String(seed ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}

/** Index of the default picture for a seed (any string, empty, CJK, or nullish). */
export const defaultAvatarIndex = (seed) => avatarHash(seed) % DEFAULT_AVATAR_COUNT;

/** Stable key for a person/group: its id when present, else its name. */
export const avatarSeed = (id, name) => String(id ?? '').trim() || String(name ?? '').trim();

/**
 * Assign deterministic default avatar indices for an ordered contact strip while avoiding
 * duplicate illustrations within a sliding window of up to 6 visible contacts (never adjacent).
 * Contacts that already have a custom avatar photo do not consume a default slot.
 */
export function assignContactAvatars(contacts, windowSize = 6) {
  const assigned = Object.create(null);
  const recent = [];
  const cap = Math.max(1, Math.min(DEFAULT_AVATAR_COUNT - 1, windowSize));
  for (const item of contacts || []) {
    if (!item) continue;
    const key = String(item.id ?? '').trim().toUpperCase();
    if (!key || item.avatar) continue;
    const preferred = defaultAvatarIndex(avatarSeed(key, item.firstName));
    let pick = preferred;
    for (let step = 0; step < DEFAULT_AVATAR_COUNT; step += 1) {
      const candidate = (preferred + step) % DEFAULT_AVATAR_COUNT;
      if (!recent.includes(candidate)) { pick = candidate; break; }
    }
    assigned[key] = pick;
    recent.push(pick);
    if (recent.length > cap) recent.shift();
  }
  return assigned;
}
