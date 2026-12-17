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
