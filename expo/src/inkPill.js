/** Option A ("Ink Pill") delivery-mode switcher tokens and pure drag/snap math. */
export const INK_PILL_PAD = 3;
export const INK_PILL_HEIGHT = 36;
export const INK_PILL_SPRING = Object.freeze({ stiffness: 260, damping: 20, mass: 1 });

export const INK_PILL_PALETTE = Object.freeze({
  light: Object.freeze({
    fill: Object.freeze(['#2F4F4F', '#C08A3E', '#E4604F']),
    text: Object.freeze(['#FFFFFF', '#FFFFFF', '#FFFFFF']),
    inactiveText: '#6a6a6a',
    trackBg: 'rgba(0,0,0,0.055)',
    trackShadow: 'inset 0 1px 3px rgba(0,0,0,0.08)',
    thumbShadow: '0 2px 6px rgba(0,0,0,0.16)',
    liveDot: '#FFFFFF',
    sendFg: '#FFFFFF',
  }),
  dark: Object.freeze({
    fill: Object.freeze(['#86ABA1', '#E2B568', '#FF7A68']),
    text: Object.freeze(['#0E1A18', '#2A1D08', '#2A0E0A']),
    inactiveText: '#9AA3B5',
    trackBg: 'rgba(0,0,0,0.32)',
    trackShadow: 'inset 0 1px 3px rgba(0,0,0,0.45)',
    thumbShadow: '0 2px 8px rgba(0,0,0,0.45)',
    liveDot: '#2A0E0A',
    sendFg: '#0E1117',
  }),
});

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function inkPillPalette(mode) {
  return mode === 'dark' ? INK_PILL_PALETTE.dark : INK_PILL_PALETTE.light;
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

/** Semantic Send button tone for Option A: zen keeps default ink/paper, defer & live adopt the Ink Pill fill. */
export function inkSendTone(mode, index) {
  if (index <= 0) return null;
  const palette = inkPillPalette(mode);
  const idx = clamp(index, 0, palette.fill.length - 1);
  return { bg: palette.fill[idx], fg: palette.sendFg };
}

/** Compact label for the 1/3 Ink Pill defer slot so tomorrow times never truncate with ellipsis at 1.25x scale. */
export function compactDeferLabel(label) {
  return String(label || 'defer').replace(/\s+tomorrow\b/i, ' tom');
}
