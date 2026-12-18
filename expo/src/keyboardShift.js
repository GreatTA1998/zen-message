/**
 * How far the chat lifts when the keyboard opens.
 * Main chat (no reply thread): the full keyboard inset, so the composer clears the keyboard.
 * Open reply thread: only the overlap. spaceBelow is the room between the bottom of the open root cell (which holds every
 * nested reply and the reply composer) and the bottom of the list. If that room already fits the keyboard, nothing moves;
 * otherwise the list lifts by just the overlap, clamped to [0, keyboardInset]. Unknown room falls back to the full inset.
 */
export function keyboardShift(keyboardInset, threadOpen, spaceBelow) {
  const k = Math.max(0, keyboardInset || 0);
  if (!threadOpen || spaceBelow == null) return k;
  return Math.min(k, Math.max(0, k - spaceBelow));
}

/**
 * Room below the open root cell. In the inverted list, content y grows upward on screen, so the cell's layout y (cellTop)
 * is the distance from the content's bottom edge to the cell's bottom edge, and the scroll offset is 0 at the bottom and
 * grows as the user scrolls up (content moves down). Both are layout values unaffected by the list's own lift, so the
 * result does not feed back into the lift.
 */
export function spaceBelow(cellTop, offset) {
  return cellTop == null ? null : cellTop - (offset || 0);
}
