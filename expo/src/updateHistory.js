/** Update history: which published updates a device can get, and which one it runs. Pure, no React. */

const ms = (v) => {
  const d = v && typeof v.toDate === 'function' ? v.toDate() : v instanceof Date ? v : v ? new Date(v) : null;
  return d && !Number.isNaN(+d) ? +d : null;
};
const lower = (v) => (v == null ? '' : String(v).toLowerCase());

/** Firestore doc -> plain entry, or null if unusable. */
export function toEntry(id, data = {}) {
  const createdAt = ms(data.createdAt);
  if (createdAt == null) return null;
  const updateIds = data.updateIds && typeof data.updateIds === 'object' ? data.updateIds : {};
  const platforms = Array.isArray(data.platforms) ? data.platforms : Object.keys(updateIds);
  return {
    groupId: data.groupId || id,
    message: String(data.message || '').trim() || 'Update',
    runtimeVersion: String(data.runtimeVersion || ''),
    platforms,
    updateIds,
    createdAt,
  };
}

/**
 * Entries for this device, newest first, each with marker: 'current' | 'available' | null.
 * Only updates for this platform and runtime are kept, so people see only what their app can get.
 * The running update is 'current'. A newer update that is not running yet is 'available'.
 * On the built-in bundle, updates published after the binary was built are 'available'.
 */
export function historyForDevice(entries, { platform, runtimeVersion, updateId, embedded = false, runningCreatedAt } = {}) {
  if (platform !== 'ios' && platform !== 'android') return [];
  const mine = entries
    .filter((e) => e && e.platforms.includes(platform) && (!runtimeVersion || e.runtimeVersion === runtimeVersion))
    .sort((a, b) => b.createdAt - a.createdAt);
  const running = lower(updateId);
  const currentIndex = embedded || !running ? -1 : mine.findIndex((e) => lower(e.updateIds[platform]) === running);
  const builtAt = ms(runningCreatedAt);
  return mine.map((e, i) => {
    let marker = null;
    if (i === currentIndex) marker = 'current';
    else if (currentIndex >= 0) marker = i < currentIndex ? 'available' : null;
    else if (builtAt != null && e.createdAt > builtAt) marker = 'available';
    return { ...e, marker };
  });
}

/** "Jan 1, 10:36 PM" in the device's own time zone. */
export function historyDateLabel(createdAt, locale = undefined, timeZone = undefined) {
  const t = ms(createdAt);
  if (t == null) return '';
  return new Intl.DateTimeFormat(locale || 'en-US', {
    ...(timeZone ? { timeZone } : {}), month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(new Date(t));
}
