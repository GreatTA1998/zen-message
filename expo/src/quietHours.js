/** Quiet hours: local minutes-of-day window, possibly crossing midnight. */
export function inQuietHours(date, startMinute, endMinute) {
  if (startMinute === endMinute) return false;
  const minute = date.getHours() * 60 + date.getMinutes();
  return startMinute < endMinute
    ? minute >= startMinute && minute < endMinute
    : minute >= startMinute || minute < endMinute;
}

export const parseClock = (text) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
};
