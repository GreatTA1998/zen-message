import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeCode } from './people.js';
import { parseOutbox, serializeOutbox } from './outbox.js';

const P = 'zen-message.picked-contact';
const D = 'zen-message.draft';
const O = 'zen-message.opened-at';
const X = 'zen-message.outbox';
const M = 'zen-message.outbox-media.';
const H = 'zen-message.harness';
const F = 'zen-message.font';
const C = 'zen-message.cache.';

async function get(key, fallback = null) {
  try {
    return (await AsyncStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

async function put(key, value) {
  if (value == null || value === '') await AsyncStorage.removeItem(key);
  else await AsyncStorage.setItem(key, value);
}

/** Optional Simulator/harness stub: `{ id, firstName, friendId, friendName, customToken? }`. Production never writes this. */
export async function loadHarness() {
  try {
    const parsed = JSON.parse((await get(H, 'null')) || 'null');
    return parsed && typeof parsed === 'object' && typeof parsed.id === 'string' ? parsed : null;
  } catch {
    return null;
  }
}
/** Drop a one-shot sim customToken after Firebase has consumed it (never log the token). */
export async function clearHarnessToken() {
  const harness = await loadHarness();
  if (!harness?.customToken) return;
  const { customToken: _drop, ...rest } = harness;
  await put(H, JSON.stringify(rest));
}
export const loadPickedContact = async () => normalizeCode(await get(P, '')) || null;
export const savePickedContact = (id) => put(P, normalizeCode(id) || null);
const draftKey = (scope) => (typeof scope === 'string' && scope ? D + '.' + scope : D);
export async function loadDraft(scope) {
  const text = (await get(draftKey(scope), '')) || '';
  // One-time move of the old shared main draft to the first contact opened.
  if (text || typeof scope !== 'string' || !scope.startsWith('c.')) return text;
  const legacy = (await get(D, '')) || '';
  if (legacy) { await put(draftKey(scope), legacy); await put(D, null); }
  return legacy;
}
export const saveDraft = (text, scope) => put(draftKey(scope), text || null);
/** Auth teardown: drop the main draft, every reply draft (zen-message.draft.<messageId>) and the message cache. */
export async function clearDrafts() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key === D || key.startsWith(D + '.') || key.startsWith(C));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    /* storage unavailable */
  }
}
export const saveOutbox = (items, ownerId) => put(X, serializeOutbox(items, ownerId));
export async function loadOutbox(ownerId) {
  return parseOutbox(await get(X, null), ownerId);
}

export const outboxMedia = {
  put: async (id, media) => {
    if (!id) return;
    if (!media?.photo && !media?.sticker) return AsyncStorage.removeItem(M + id);
    return AsyncStorage.setItem(M + id, JSON.stringify({ photo: media.photo || null, sticker: media.sticker || null }));
  },
  get: async (id) => {
    try {
      const parsed = JSON.parse((await AsyncStorage.getItem(M + id)) || 'null');
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  },
  remove: async (id) => id && AsyncStorage.removeItem(M + id),
};

export async function clearOutbox() {
  await put(X, null);
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(M));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    /* queue already cleared */
  }
}

/** One-time move of the old per-device opened-at map into synced read state: read it, then drop it. */
export async function takeLegacyOpenedAt() {
  let parsed = null;
  try { parsed = JSON.parse((await get(O, 'null')) || 'null'); } catch { parsed = null; }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}
export const dropLegacyOpenedAt = () => AsyncStorage.removeItem(O);
export async function loadFontPref() {
  try { const parsed = JSON.parse((await get(F, 'null')) || 'null'); return parsed && typeof parsed === 'object' ? parsed : null; }
  catch { return null; }
}
export const saveFontPref = (pref) => put(F, JSON.stringify(pref));

/** Last server copy of the inbox and each chat's newest page, so a cold start renders before the network answers. */
export async function loadCache(key) {
  try { return JSON.parse((await get(C + key, 'null')) || 'null'); } catch { return null; }
}
const cacheTimers = {};
export function saveCache(key, value) {
  clearTimeout(cacheTimers[key]);
  cacheTimers[key] = setTimeout(() => put(C + key, JSON.stringify(value)).catch(() => {}), 400);
}
