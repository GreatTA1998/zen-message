import { normalizeArchivedMap, normalizeIdList } from './contactOrder.js';

/**
 * Account-wide contact strip prefs: one doc per user, zenContactPrefs/{uid}:
 *   { order: [contactId], orderAt: ms, archived: { contactId: archivedAtMs }, archivedAt: ms }
 * Each field carries its own client timestamp so an order change never overwrites an archive change.
 * AsyncStorage keeps a cached copy (value + timestamp) for a fast first paint and offline edits.
 */
export const CONTACT_PREFS = 'zenContactPrefs';

export const PREF_FIELDS = {
  order: { value: 'order', at: 'orderAt', normalize: normalizeIdList, empty: (v) => v.length === 0 },
  archived: { value: 'archived', at: 'archivedAt', normalize: normalizeArchivedMap, empty: (v) => Object.keys(v).length === 0 },
};

const stamp = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Merge one pref field between this device's cached copy and the account doc.
 * local:  { value, at } cached on this device (at 0 = saved before syncing existed).
 * remote: null while the doc has not loaded, else { exists, value, at } (exists = the doc has this field).
 * pending: a local edit is still being written.
 * Returns { value, at, write }: write=true means upload the local copy.
 *
 * Rules:
 * - Not loaded yet, or a local edit is in flight: keep local.
 * - Remote field absent: keep local; upload it once if this device has anything saved.
 * - Both present: the newer timestamp wins; ties go to remote. A pre-sync local copy (at 0) loses to any synced copy,
 *   so the first device to sync sets the account order and the others adopt it.
 * - Local newer (an edit made offline): keep local and upload it.
 */
export function reconcilePref(field, local, remote, pending = false) {
  const spec = PREF_FIELDS[field];
  const localValue = spec.normalize(local?.value), localAt = stamp(local?.at);
  const keepLocal = { value: localValue, at: localAt, write: false };
  if (!remote || pending) return keepLocal;
  if (!remote.exists) {
    const hasLocal = localAt > 0 || !spec.empty(localValue);
    return { ...keepLocal, write: hasLocal };
  }
  const remoteValue = spec.normalize(remote.value), remoteAt = stamp(remote.at);
  if (localAt > remoteAt) return { ...keepLocal, write: !same(localValue, remoteValue) || localAt !== remoteAt };
  return { value: remoteValue, at: remoteAt, write: false };
}

/** Read one field out of a snapshot's data (undefined data = doc missing). */
export function remotePref(field, data) {
  const spec = PREF_FIELDS[field];
  if (!data || typeof data !== 'object' || !(spec.value in data)) return { exists: false };
  return { exists: true, value: spec.normalize(data[spec.value]), at: stamp(data[spec.at]) };
}

/** The Firestore patch for one field. */
export function prefPatch(field, value, at) {
  const spec = PREF_FIELDS[field];
  return { [spec.value]: spec.normalize(value), [spec.at]: stamp(at) };
}
