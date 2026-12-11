/** Pure schedule-wheel math (OTA-safe JS). Stored dayHour/dayMinute stay 0–23 / 0–59. */
export const WHEEL_ROW = 36;
export const WHEEL_ROWS = 7;
export const MINUTE_STEP = 5;
export const HOURS12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const MINUTES5 = Array.from({ length: 12 }, (_, i) => i * MINUTE_STEP);
export const MERIDIEMS = ['AM', 'PM'];

export const wheelPad = () => Math.floor(WHEEL_ROWS / 2) * WHEEL_ROW;
export const wheelY = (i) => i * WHEEL_ROW;
export const wheelIndex = (y, n) => Math.max(0, Math.min(n - 1, Math.round(y / WHEEL_ROW)));
/** R30: settle on drag-end only when there is no fling — otherwise wait for momentum end. */
export const shouldSettleOnDragEnd = (velocityY) => Math.abs(velocityY ?? 0) < 0.05;

export function snapMinute(m) {
  if (!Number.isInteger(m) || m < 0 || m > 59) return 0;
  return (Math.round(m / MINUTE_STEP) * MINUTE_STEP) % 60;
}

export function toParts(hour24, minute = 0) {
  const h = Number.isInteger(hour24) && hour24 >= 0 && hour24 <= 23 ? hour24 : 8;
  return { hour12: h % 12 || 12, minute: snapMinute(minute), meridiem: h >= 12 ? 'PM' : 'AM' };
}

export function fromParts(hour12, minute, meridiem) {
  const base = (Number.isInteger(hour12) && hour12 >= 1 && hour12 <= 12 ? hour12 : 8) % 12;
  return { hour: meridiem === 'PM' ? base + 12 : base, minute: snapMinute(minute) };
}

/** Index to scroll so `value` is centered; falls back to `fallback` (e.g. 8) — never silently 0 unless that is the value. */
export function initialIndex(values, value, fallback) {
  const i = values.indexOf(value);
  if (i >= 0) return i;
  const f = values.indexOf(fallback);
  return f >= 0 ? f : 0;
}

export function initialOffsets(hour24, minute) {
  const p = toParts(hour24, minute);
  return {
    hour: wheelY(initialIndex(HOURS12, p.hour12, 8)),
    minute: wheelY(initialIndex(MINUTES5, p.minute, 0)),
    meridiem: wheelY(initialIndex(MERIDIEMS, p.meridiem, 'AM')),
    parts: p,
  };
}

/** Native module present only after a binary that links it — TF build 17 does not. */
export function hasNativeDateTimePicker(nativeModules = null) {
  try {
    const mods = nativeModules || require('react-native').NativeModules;
    return Boolean(mods?.RNDateTimePicker || mods?.RNCDateTimePicker);
  } catch {
    return false;
  }
}
