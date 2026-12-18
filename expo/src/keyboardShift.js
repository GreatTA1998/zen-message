/**
 * How far the chat lifts when the keyboard opens.
 * Main chat (no reply thread): the full keyboard inset, so the composer clears the keyboard.
 * Open reply thread: only the overlap. spaceBelow is the layout room between the bottom of the open root cell (which holds every
 * nested reply and the reply composer) and the bottom of the list content, measured with the list at rest at the bottom. If that room
 * already fits the keyboard plus a gap, nothing moves; otherwise the list lifts by just the overlap, so the reply composer ends
 * REPLY_KEYBOARD_GAP above the keyboard. The room is independent of the scroll offset, so scrolling never changes the lift and the
 * list never fights the user's drag.
 */
export const REPLY_KEYBOARD_GAP = 14;

export function keyboardShift(keyboardInset, threadOpen, spaceBelow, gap = REPLY_KEYBOARD_GAP) {
  const k = Math.max(0, keyboardInset || 0);
  if (!threadOpen) return k;
  const need = k ? k + gap : 0;
  if (spaceBelow == null) return need;
  return Math.max(0, need - spaceBelow);
}

/**
 * Keyboard overlap for an open reply thread. The main-chat inset subtracts the home-indicator safe area, because the main composer
 * adds it back through its own bottom offset; the reply composer sits inside the list and has no such offset, so it needs the full
 * keyboard height (which already includes the iOS QuickType / paste bar).
 */
export function replyKeyboardInset(keyboardInset, safeBottom, isWeb = false) {
  const k = Math.max(0, keyboardInset || 0);
  return k && !isWeb ? k + Math.max(0, safeBottom || 0) : k;
}

/** Previous room measure (layout y minus scroll offset). Kept for reference; the lift no longer depends on the offset. */
export function spaceBelow(cellTop, offset) {
  return cellTop == null ? null : cellTop - (offset || 0);
}
