import { themeTokens } from './themeTokens.js';

/** S1 delivery-mode switcher tokens and pure drag/snap math. */
export const INK_PILL_PAD = 3;
export const INK_PILL_HEIGHT = 36;
export const INK_PILL_SPRING = Object.freeze({ stiffness: 340, damping: 38, mass: 1, overshootClamping: true });

/** Active segment uses the myBubble role (light fill, dark text) in both modes; inactive labels keep the theme quiet color. */
export const INK_PILL_PALETTE = Object.freeze(Object.fromEntries(['light', 'dark'].map((mode) => {
  const t = themeTokens(mode);
  return [mode, Object.freeze({ fill: t.toggleActive.bg, text: t.toggleActive.text, inactiveText: t.toggle.inactiveText })];
})));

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

/**
 * Liquid Glass lens lift for the zen/defer/live thumb (iOS 26 switch feel, adapted to 3 slots).
 * lift 0 = resting solid pill, 1 = lifted translucent lens.
 */
export const LENS_SCALE = 1.12; // lifted lens grows ~12%, overlapping the track edge a little
export const LENS_MAGNIFY = 1.18; // label under the lens is magnified by this factor at full lift
export const LENS_MAX_STRETCH = 0.1; // jelly: at most 10% extra width along the drag direction

/** Extra width fraction from drag velocity (slots per second), clamped; 0 at rest. */
export function lensStretch(velocitySlotsPerSec, maxStretch = LENS_MAX_STRETCH) {
  const v = Math.abs(Number(velocitySlotsPerSec));
  if (!Number.isFinite(v)) return 0;
  return Math.min(maxStretch, (v / 8) * maxStretch);
}

/** Thumb scale while lifted: grows with lift, stretches horizontally with velocity and thins slightly vertically. */
export function lensThumbScale(lift, stretch = 0) {
  'worklet';
  const l = Math.max(0, Math.min(1, lift));
  const base = 1 + (LENS_SCALE - 1) * l;
  const st = Math.max(0, stretch) * l;
  return { scaleX: base * (1 + st), scaleY: base * (1 - st * 0.5) };
}

/** How strongly slot index sits under the thumb at position pos (1 = centered, 0 = a slot or more away). */
export function lensCoverage(pos, index) {
  'worklet';
  return Math.max(0, 1 - Math.abs(pos - index));
}

/** Label scale under the lifted lens: magnified in proportion to lift and coverage. */
export function lensLabelScale(lift, pos, index) {
  'worklet';
  const l = Math.max(0, Math.min(1, lift));
  return 1 + (LENS_MAGNIFY - 1) * l * lensCoverage(pos, index);
}
