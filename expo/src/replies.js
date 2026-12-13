/** Fractal thread: no chat/thread/message split, only a message and its sub-messages (parentId). */
export const REPLY_MIN_WIDTH = 200;
/** Popover width shrinks with depth (300 − depth × 60); the floor keeps deep composers legible and tappable. */
export const replyWidth = (depth) => Math.max(REPLY_MIN_WIDTH, 300 - Math.max(0, depth) * 60);
export const isRoot = (m) => !m?.parentId;
export const replyLabel = (n) => (n > 0 ? n + (n === 1 ? ' reply' : ' replies') : 'reply');
/** parentId → replies, in list order. Roots stay in the chat list; replies only show in their parent's popover. */
export function repliesByParent(messages) {
  const map = new Map();
  for (const m of messages || []) if (m?.parentId && m.parentId !== m.id) (map.get(m.parentId) || map.set(m.parentId, []).get(m.parentId)).push(m);
  return map;
}
/** Window-space frame anchored to the trigger: below if it fits, else above, else clamped (the list scrolls). The keyboard only nudges it up by what it covers, never re-places it. */
export function popoverFrame({ anchor, width, height, screen, keyboard = 0, top = 0, bottom = 0, gap = 6, margin = 8 }) {
  const minY = top + margin, restY = screen.height - bottom - margin, keyY = keyboard > 0 ? screen.height - keyboard - bottom - margin : restY;
  const maxHeight = Math.max(0, keyY - minY), h = Math.min(height, maxHeight);
  const below = anchor.y + anchor.height + gap, above = anchor.y - gap - Math.min(height, Math.max(0, restY - minY));
  const placement = below + Math.min(height, restY - minY) <= restY ? 'below' : above >= minY ? 'above' : 'clamped';
  const base = placement === 'below' ? below : placement === 'above' ? above : minY;
  const y = Math.max(minY, Math.min(base, keyY - h));
  const x = Math.min(Math.max(margin, anchor.x + anchor.width / 2 - width / 2), Math.max(margin, screen.width - margin - width));
  return { left: x, top: y, maxHeight, placement, nudged: y < base };
}
