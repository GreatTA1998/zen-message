/** Pure time-jump divider helpers for main chat feed and exact long-press timestamps. */
export const TIME_GAP_MS = 30 * 60 * 1000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function sameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatClock12(date) {
  const h24 = date.getHours();
  const h12 = h24 % 12 || 12;
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${h12}:${min} ${h24 >= 12 ? 'PM' : 'AM'}`;
}

/** True when curAt starts a new visual time block (first message, day change, or gap >= 30 min). */
export function shouldShowTimeDivider(prevAt, curAt) {
  const cur = Number(curAt);
  if (!Number.isFinite(cur) || cur <= 0) return false;
  const prev = Number(prevAt);
  if (!Number.isFinite(prev) || prev <= 0) return true;
  if (cur - prev >= TIME_GAP_MS) return true;
  return !sameLocalDay(new Date(prev), new Date(cur));
}

/** Format an exact timestamp as { day, time, label }, e.g. "Today 8:42 AM", "Yesterday 5:14 PM", "Dec 15, 3:20 PM". */
export function formatTimeDivider(at, now = Date.now()) {
  const t = Number(at);
  if (!Number.isFinite(t) || t <= 0) return null;
  const date = new Date(t);
  const ref = new Date(now);
  const yesterday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 1);
  const time = formatClock12(date);
  let day;
  if (sameLocalDay(date, ref)) day = 'Today';
  else if (sameLocalDay(date, yesterday)) day = 'Yesterday';
  else if (date.getFullYear() === ref.getFullYear()) day = `${MONTHS[date.getMonth()]} ${date.getDate()},`;
  else day = `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()},`;
  return { day, time, label: `${day} ${time}` };
}

/**
 * Given root messages in chronological order (oldest -> newest), returns a Map from message id
 * to its formatted time-jump divider { day, time, label } for messages that begin a new block.
 */
export function timeDividerMap(chronologicalMessages, now = Date.now()) {
  const map = new Map();
  let prevAt = null;
  for (const msg of chronologicalMessages || []) {
    if (!msg || !msg.id) continue;
    const at = Number(msg.createdAt);
    if (shouldShowTimeDivider(prevAt, at)) {
      const formatted = formatTimeDivider(at, now);
      if (formatted) map.set(msg.id, formatted);
    }
    if (Number.isFinite(at) && at > 0) prevAt = at;
  }
  return map;
}
