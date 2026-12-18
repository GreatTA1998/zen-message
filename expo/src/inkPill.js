import { bubbleFill } from './messageBubble.js';

/** Option A ("Ink Pill") delivery-mode switcher tokens and pure drag/snap math. */
export const INK_PILL_PAD = 3;
export const INK_PILL_HEIGHT = 36;
export const INK_PILL_SPRING = Object.freeze({ stiffness: 340, damping: 38, mass: 1, overshootClamping: true });

export const INK_PILL_PALETTE = Object.freeze({
  light: Object.freeze({
    text: '#1c1c1c',
    inactiveText: '#6a6a6a',
    thumbShadow: '0 2px 6px rgba(0,0,0,0.16)',
  }),
  dark: Object.freeze({
    text: '#F2F4F8',
    inactiveText: '#9AA3B5',
    thumbShadow: '0 2px 8px rgba(0,0,0,0.45)',
  }),
});

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Pill fills are the active theme's outgoing chat bubble fills for zen | defer | live
 * (bubbleFill is the single source of truth), and the selected label uses the bubble text color (theme ink).
 */
export function inkPillPalette(theme) {
  const mode = (typeof theme === 'string' ? theme : theme?.mode) === 'dark' ? 'dark' : 'light';
  const base = INK_PILL_PALETTE[mode];
  const text = (typeof theme === 'object' && theme?.ink) || base.text;
  return {
    ...base,
    fill: ['anytime', 'scheduled', 'realtime'].map((intent) => bubbleFill(intent, mode)),
    text: [text, text, text],
    sendFg: text,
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

/** Semantic Send button tone for Option A: zen keeps default ink/paper, defer & live adopt the Ink Pill fill. */
export function inkSendTone(theme, index) {
  if (index <= 0) return null;
  const palette = inkPillPalette(theme);
  const idx = clamp(index, 0, palette.fill.length - 1);
  return { bg: palette.fill[idx], fg: palette.sendFg };
}

/** Compact label for the 1/3 Ink Pill defer slot: tomorrow becomes a trailing "+" (next day) so it never truncates with ellipsis on native iOS, even at large Dynamic Type. */
export function compactDeferLabel(label) {
  return String(label || 'defer').replace(/\s+tomorrow\b/i, '+');
}
