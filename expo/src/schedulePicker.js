/** Pure schedule-wheel math (OTA-safe JS). Stored dayHour/dayMinute stay 0–23 / 0–59. */
export const WHEEL_ROW = 36;
export const WHEEL_ROWS = 7;
export const MINUTE_STEP = 5;
export const WHEEL_IDLE_MS = 80;
export const HOURS24 = Array.from({ length: 24 }, (_, h) => h);
export const MINUTES5 = Array.from({ length: 12 }, (_, i) => i * MINUTE_STEP);

export const wheelPad = () => Math.floor(WHEEL_ROWS / 2) * WHEEL_ROW;
export const wheelY = (i) => i * WHEEL_ROW;
export const wheelIndex = (y, n) => Math.max(0, Math.min(n - 1, Math.round(y / WHEEL_ROW)));
export const valueAtOffset = (y, values) => values[wheelIndex(y, values.length)];

export function snapMinute(m) {
  if (!Number.isInteger(m) || m < 0 || m > 59) return 0;
  return (Math.round(m / MINUTE_STEP) * MINUTE_STEP) % 60;
}

export function clampHour24(hour24, fallback = 19) {
  return Number.isInteger(hour24) && hour24 >= 0 && hour24 <= 23 ? hour24 : fallback;
}

/** Index to scroll so `value` is centered; falls back to `fallback` — never silently 0 unless that is the value. */
export function initialIndex(values, value, fallback) {
  const i = values.indexOf(value);
  if (i >= 0) return i;
  const f = values.indexOf(fallback);
  return f >= 0 ? f : 0;
}

export function initialOffsets(hour24, minute) {
  const hour = clampHour24(hour24), m = snapMinute(minute);
  return {
    hour: wheelY(initialIndex(HOURS24, hour, 19)),
    minute: wheelY(initialIndex(MINUTES5, m, 0)),
    parts: { hour, minute: m },
  };
}
