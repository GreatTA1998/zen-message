/** S1 ("Single Deep Slate Pill") delivery-mode switcher tokens and pure drag/snap math. */
export const INK_PILL_PAD = 3;
export const INK_PILL_HEIGHT = 36;
export const INK_PILL_SPRING = Object.freeze({ stiffness: 340, damping: 38, mass: 1, overshootClamping: true });

export const INK_PILL_PALETTE = Object.freeze({
  light: Object.freeze({
    fill: '#1E293B',
    text: '#FFFFFF',
    inactiveText: '#6a6a6a',
  }),
  dark: Object.freeze({
    fill: '#E2E8F0',
    text: '#0F172A',
    inactiveText: '#9AA3B5',
  }),
});

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Single inverted slate active pill for all 3 intents (zen | defer | live):
 * Light: #1E293B pill / #FFFFFF active text; Dark: #E2E8F0 pill / #0F172A active text.
 * Inactive labels stay transparent with theme quiet color.
 */
export function inkPillPalette(theme) {
  const mode = (typeof theme === 'string' ? theme : theme?.mode) === 'dark' ? 'dark' : 'light';
  const base = INK_PILL_PALETTE[mode];
  const inactiveText = (typeof theme === 'object' && theme?.quiet) || base.inactiveText;
  return {
    fill: [base.fill, base.fill, base.fill],
    text: [base.text, base.text, base.text],
    inactiveText,
    sendBg: base.fill,
    sendFg: base.text,
  };
}

export function intentIndex(intents, id) {
  const idx = intents.findIndex((item) => item.id === id);
  return idx >= 0 ? idx : 0;
}

export function slotWidth(trackWidth, count = 3, pad = INK_PILL_PAD) {
  if (!trackWidth || count <= 0) return 0;
  return Math.max(0, (trackWidth - pad * 2) / count);
}

/** Rubber-band resistance past the first and last slots during drag. */
export function rubberBand(pos, maxIndex = 2) {
  let p = pos;
  if (p < 0) p = p * 0.35;
  if (p > maxIndex) p = maxIndex + (p - maxIndex) * 0.35;
  return clamp(p, -0.25, maxIndex + 0.25);
}

/** Velocity-aware snap to the nearest slot index on release. */
export function snapSlot(pos, velocitySlotsPerSec = 0, maxIndex = 2) {
  return clamp(Math.round(pos + velocitySlotsPerSec * 0.04), 0, maxIndex);
}

/** Send button tone synced to the inverted slate pill pair across all intents. */
export function inkSendTone(theme) {
  const palette = inkPillPalette(theme);
  return { bg: palette.sendBg, fg: palette.sendFg };
}

/** Compact label for the 1/3 Ink Pill defer slot: tomorrow becomes a trailing "+" (next day) so it never truncates with ellipsis on native iOS, even at large Dynamic Type. */
export function compactDeferLabel(label) {
  return String(label || 'defer').replace(/\s+tomorrow\b/i, '+');
}
