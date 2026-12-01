/** Wall-clock math in the RECIPIENT's zone: offsetMinutes = getTimezoneOffset (JST = -540), null = device zone. */
export const DAY_HOURS = Array.from({ length: 24 }, (_, h) => h);
export const clampHour = (v, fallback = 19) => (Number.isInteger(v) && v >= 0 && v <= 23 ? v : fallback);
export const clampMinute = (v) => (Number.isInteger(v) && v >= 0 && v <= 59 ? v : 0);
const toDate = (t) => (t instanceof Date ? t : new Date(t));

/** Only an explicit, sane integer counts: a missing query param must never reset the zone to UTC. */
export function parseOffset(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(n) && n >= -840 && n <= 840 ? n : null;
}

/** The instant of day `dayOffset` (0 = today in that zone) at hour:minute. */
function wallTime(now, dayOffset, hour, minute, offsetMinutes) {
  if (offsetMinutes == null) {
    const at = new Date(now);
    at.setHours(0, 0, 0, 0);
    at.setDate(at.getDate() + dayOffset);
    at.setHours(hour, minute, 0, 0);
    return at;
  }
  const local = new Date(now.getTime() - offsetMinutes * 60000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayOffset, hour, minute) + offsetMinutes * 60000);
}

/** First hour:minute strictly after `now`. Invariant: result > now and < now + 24h (+DST). */
export function nextDaily(now, hour = 19, minute = 0, offsetMinutes) {
  const date = toDate(now), h = clampHour(hour, 19), m = clampMinute(minute);
  const today = wallTime(date, 0, h, m, offsetMinutes);
  return today.getTime() > date.getTime() ? today : wallTime(date, 1, h, m, offsetMinutes);
}

export const dailyClock = (state) => ({ hour: clampHour(state?.dayHour, 19), minute: clampMinute(state?.dayMinute) });

/** Scheduled-send choices: remaining whole hours today, 8:00–23:00 tomorrow. */
export function scheduledColumns(now, offsetMinutes) {
  const date = toDate(now);
  const keep = (day, hours) => hours.map((h) => wallTime(date, day, h, 0, offsetMinutes)).filter((at) => at.getTime() > date.getTime());
  return { today: keep(0, DAY_HOURS), tomorrow: keep(1, DAY_HOURS.slice(8)) };
}
export const scheduledChoices = (now, offsetMinutes) => {
  const { today, tomorrow } = scheduledColumns(now, offsetMinutes);
  return today.concat(tomorrow);
};
