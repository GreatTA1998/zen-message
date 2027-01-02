import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeCode } from './people.js';
import { parseOutbox, serializeOutbox } from './outbox.js';
import { normalizeArchivedMap, normalizeIdList } from './contactOrder.js';

const P = 'zen-message.picked-contact';
const D = 'zen-message.draft';
const O = 'zen-message.opened-at';
const X = 'zen-message.outbox';
const M = 'zen-message.outbox-media.';
const H = 'zen-message.harness';
const F = 'zen-message.font';
const C = 'zen-message.cache.';
const LP = 'zen-message.last-provider';
const R = 'zen-message.contact-order.';
const A = 'zen-message.archived-contacts.';
const T = 'zen-message.contact-prefs-at.';

async function get(key, fallback = null) {
  try {
    return (await AsyncStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

async function getJson(key) {
  try { return JSON.parse((await get(key)) || 'null'); } catch { return null; }
}
async function dropKeys(match) {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(match);
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    /* storage unavailable */
  }
}

async function put(key, value) {
  if (value == null || value === '') await AsyncStorage.removeItem(key);
  else await AsyncStorage.setItem(key, value);
}

/** Optional Simulator/harness stub: `{ id, firstName, friendId, friendName, customToken? }`. Production never writes this. */
export async function loadHarness() {
  const parsed = await getJson(H);
  return parsed && typeof parsed === 'object' && typeof parsed.id === 'string' ? parsed : null;
}
/** Drop a one-shot sim test password after Firebase has consumed it (never log it). */
export async function clearHarnessPassword() {
  const harness = await loadHarness();
  if (!harness?.password) return;
  const { password: _drop, ...rest } = harness;
  await put(H, JSON.stringify(rest));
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
export async function loadLastProvider() {
  const v = await get(LP, null);
  return v === 'apple' || v === 'google' ? v : null;
}
export const saveLastProvider = (p) => put(LP, p === 'apple' || p === 'google' ? p : null);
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
export const clearDrafts = () => dropKeys((key) => key === D || key.startsWith(D + '.') || key.startsWith(C));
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
    const parsed = await getJson(M + id);
    return parsed && typeof parsed === 'object' ? parsed : null;
  },
  remove: async (id) => id && AsyncStorage.removeItem(M + id),
};

export async function clearOutbox() {
  await put(X, null);
  await dropKeys((key) => key.startsWith(M));
}

/** One-time move of the old per-device opened-at map into synced read state: read it, then drop it. */
export async function takeLegacyOpenedAt() {
  const parsed = await getJson(O);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}
export const dropLegacyOpenedAt = () => AsyncStorage.removeItem(O);
export async function loadFontPref() {
  const parsed = await getJson(F);
  return parsed && typeof parsed === 'object' ? parsed : null;
}
export const saveFontPref = (pref) => put(F, JSON.stringify(pref));

/** Last server copy of the inbox and each chat's newest page, so a cold start renders before the network answers. */
export const loadCache = (key) => getJson(C + key);
const cacheTimers = {};
let cacheUid = null;
/** Auth change: drop pending writes; later ones land only under the signed-in account's keys (inbox.<uid>, thread.<uid>/…). */
export function setCacheUid(uid) {
  cacheUid = uid;
  Object.values(cacheTimers).forEach(clearTimeout);
}
export function saveCache(key, value) {
  clearTimeout(cacheTimers[key]);
  cacheTimers[key] = setTimeout(() => key.split(/[./]/)[1] === cacheUid && put(C + key, JSON.stringify(value)).catch(() => {}), 400);
}

/** Per-account custom contact strip order (array of normalized contact IDs). */
export async function loadContactOrder(uid) {
  const id = normalizeCode(uid);
  if (!id) return [];
  return normalizeIdList(await getJson(R + id));
}
export async function saveContactOrder(uid, ids) {
  const id = normalizeCode(uid);
  if (!id) return;
  const clean = normalizeIdList(ids);
  await put(R + id, clean.length ? JSON.stringify(clean) : null);
}

/** Per-account archived contacts map ({ [contactId]: archivedAtMs }). */
export async function loadArchivedContacts(uid) {
  const id = normalizeCode(uid);
  if (!id) return {};
  return normalizeArchivedMap(await getJson(A + id));
}
export async function saveArchivedContacts(uid, map) {
  const id = normalizeCode(uid);
  if (!id) return;
  const clean = normalizeArchivedMap(map);
  await put(A + id, Object.keys(clean).length ? JSON.stringify(clean) : null);
}

/** When this device last saved a synced contact pref ('order' | 'archived'), ms; 0 if saved before syncing existed. */
export async function loadContactPrefStamp(uid, field) {
  const id = normalizeCode(uid);
  if (!id) return 0;
  const at = Number(await get(T + field + '.' + id));
  return Number.isFinite(at) && at > 0 ? at : 0;
}
export async function saveContactPrefStamp(uid, field, at) {
  const id = normalizeCode(uid);
  if (!id) return;
  await put(T + field + '.' + id, Number(at) > 0 ? String(Number(at)) : null);
}
