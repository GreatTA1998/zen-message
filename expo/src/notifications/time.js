/** Wall-clock math in the RECIPIENT's zone: offsetMinutes = getTimezoneOffset (JST = -540), null = device zone. */
export const DAY_HOURS = Array.from({ length: 24 }, (_, h) => h);
const clampHour = (v, fallback = 19) => (Number.isInteger(v) && v >= 0 && v <= 23 ? v : fallback);
const clampMinute = (v) => (Number.isInteger(v) && v >= 0 && v <= 59 ? v : 0);
const toDate = (t) => (t instanceof Date ? t : new Date(t));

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

/** Summary cadence. Missing intervalDays means every day, so old clients and old docs stay daily. */
export const SUMMARY_INTERVALS = [1, 2, 3, 7];
export const summaryInterval = (state) => (SUMMARY_INTERVALS.includes(state?.intervalDays) ? state.intervalDays : 1);
const ANCHOR = /^\d{4}-\d{2}-\d{2}$/;
export const validAnchorDate = (v) => typeof v === 'string' && ANCHOR.test(v);

const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => y + '-' + pad2(m + 1) + '-' + pad2(d);
const dayNum = (y, m, d) => Math.round(Date.UTC(y, m, d) / 86400000);
const fromDayNum = (n) => { const d = new Date(n * 86400000); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), weekday: d.getUTCDay() }; };

function zoneParts(date, offsetMinutes) {
  if (offsetMinutes == null) return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() };
  const l = new Date(date.getTime() - offsetMinutes * 60000);
  return { y: l.getUTCFullYear(), m: l.getUTCMonth(), d: l.getUTCDate() };
}

function wallOn(y, m, d, hour, minute, offsetMinutes) {
  if (offsetMinutes == null) {
    const at = new Date(y, m, d, 0, 0, 0, 0);
    at.setHours(hour, minute, 0, 0);
    return at;
  }
  return new Date(Date.UTC(y, m, d, hour, minute) + offsetMinutes * 60000);
}

/** Local calendar date (YYYY-MM-DD) of the next hour:minute strictly after now: today if still ahead, otherwise tomorrow. */
export function anchorDateFor(now, hour = 19, minute = 0, offsetMinutes) {
  const at = nextDaily(now, hour, minute, offsetMinutes);
  const p = zoneParts(at, offsetMinutes);
  return ymd(p.y, p.m, p.d);
}

/** Next summary strictly after now. Daily, or no anchor, is nextDaily. Otherwise the first
 *  anchor + k*intervalDays calendar day (k >= 0) whose hour:minute is still ahead, in the recipient zone. */
export function nextSummary(now, hour = 19, minute = 0, offsetMinutes, intervalDays = 1, anchorDate = null) {
  const interval = SUMMARY_INTERVALS.includes(intervalDays) ? intervalDays : 1;
  if (interval === 1 || !validAnchorDate(anchorDate)) return nextDaily(now, hour, minute, offsetMinutes);
  const date = toDate(now), h = clampHour(hour, 19), m = clampMinute(minute);
  const bits = anchorDate.split('-').map(Number);
  const anchor = dayNum(bits[0], bits[1] - 1, bits[2]);
  const here = zoneParts(date, offsetMinutes);
  const today = dayNum(here.y, here.m, here.d);
  const k = today > anchor ? Math.ceil((today - anchor) / interval) : 0;
  const atDay = (kk) => { const p = fromDayNum(anchor + kk * interval); return wallOn(p.y, p.m, p.d, h, m, offsetMinutes); };
  let at = atDay(k);
  if (at.getTime() <= date.getTime()) at = atDay(k + 1);
  return at;
}

export const nextSummaryFor = (state, now, offsetMinutes = state?.offsetMinutes) => {
  const clock = dailyClock(state);
  return nextSummary(now, clock.hour, clock.minute, offsetMinutes, summaryInterval(state), state?.anchorDate);
};

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function anchorWeekday(anchorDate) {
  if (!validAnchorDate(anchorDate)) return null;
  const bits = anchorDate.split('-').map(Number);
  return fromDayNum(dayNum(bits[0], bits[1] - 1, bits[2])).weekday;
}

/** Top-bar time: "19:00" when daily, otherwise "Sat 19:00" for the next summary day. */
export function summaryWhenLabel(state, now, offsetMinutes, clockText) {
  const clock = dailyClock(state);
  const time = clockText(clock.hour, clock.minute);
  if (summaryInterval(state) === 1) return time;
  const at = nextSummaryFor(state, now, offsetMinutes);
  const p = zoneParts(at, offsetMinutes);
  return SHORT_DAYS[fromDayNum(dayNum(p.y, p.m, p.d)).weekday] + ' ' + time;
}
