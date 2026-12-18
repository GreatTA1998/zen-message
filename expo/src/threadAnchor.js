import { createContext } from 'react';

/**
 * Where the parent bubble ends up when its reply thread opens or closes. The chat list is inverted, so the open root cell grows toward older
 * messages and pushes the parent (and older messages) up by the growth, delta.
 * Scrolled up (offset > 0): scroll by the full delta, which moves that content back, so the parent stays fixed and the thread opens below it.
 * At the bottom (offset 0, nothing below to scroll into): don't scroll; the parent moves up by delta, eased with the keyboard shift timing.
 */
export function plan(offset, delta) {
  return { scroll: offset > 0 ? delta : 0, animate: offset === 0 && delta !== 0 };
}

/** The list's anchor, provided by useThreadAnchor: { root, onCellLayout(id, height), shiftStyle }. */
export const ThreadAnchor = createContext(null);

/**
 * Native bottom-case hold. The inverted list flips the scroll content (scaleY -1) and flips each cell back (scaleY -1), so the two flips
 * cancel and a positive translateY on a cell's inner wrapper moves it down on screen, exactly as on web. Opening at the bottom grows the
 * root cell and moves the parent up by delta at once; hold = +delta draws it back down to where it was, and releasing to 0 eases it up.
 * Closing shrinks the cell (delta < 0), the parent drops, and hold = -delta draws it back up before easing down. Same sign as the web shift.
 */
export const nextHold = (held, delta) => held + delta;

/** Quadratic ease-in-out: the easing withTiming uses by default, shared with the keyboard shift. */
export const easeInOutQuad = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** The hold `elapsed` ms into its release: `from` eased back to 0 over `duration`, 0 once the duration has passed. */
export function holdAt(from, elapsed, duration) {
  const t = Math.min(1, Math.max(0, elapsed / duration));
  return t < 1 ? from * (1 - easeInOutQuad(t)) : 0;
}
