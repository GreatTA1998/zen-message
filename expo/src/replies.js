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
/** Window-space frame anchored to the trigger: below if it fits, else above, else clamped (the list scrolls). The root composer (floor) is kept clear while the keyboard is down. The keyboard only nudges it up by what it covers, never re-places it. */
export function popoverFrame({ anchor, width, height, screen, keyboard = 0, top = 0, bottom = 0, floor = 0, gap = 6, margin = 8 }) {
  const minY = top + margin, restY = screen.height - Math.max(bottom, floor) - margin, keyY = keyboard > 0 ? screen.height - keyboard - bottom - margin : restY;
  const maxHeight = Math.max(0, keyY - minY), h = Math.min(height, maxHeight);
  const below = anchor.y + anchor.height + gap, above = anchor.y - gap - Math.min(height, Math.max(0, restY - minY));
  const placement = below + Math.min(height, restY - minY) <= restY ? 'below' : above >= minY ? 'above' : 'clamped';
  const base = placement === 'below' ? below : placement === 'above' ? above : minY;
  const y = Math.max(minY, Math.min(base, keyY - h));
  const x = Math.min(Math.max(margin, anchor.x + anchor.width / 2 - width / 2), Math.max(margin, screen.width - margin - width));
  return { left: x, top: y, maxHeight, placement, nudged: y < base };
}

/** Composer input cap: the room left for the whole composer box minus its chrome (margins, tool row, previews, intents), never below one line. */
export const composerInputMax = (room, chrome, min = 44) => (room > 0 && chrome > 0 ? Math.max(min, Math.floor(room - chrome)) : undefined);
/** Room for the root composer: the stage between the visible top (header, or status bar when it slid away) and the foot, less a sliver of the last message. */
export const composerRoom = (stageH, top, bottom, sliver = 32) => Math.max(0, stageH - top - bottom - sliver);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** just now / 5m ago / 2h ago / 3d ago / 2w ago under 30 days; from 30 days on the date: "Nov 12", plus the year when it is not this year. */
export function messageTime(at, now = Date.now()) {
  const t = Number(at);
  if (!Number.isFinite(t) || t <= 0) return '';
  const sec = Math.max(0, Math.floor((now - t) / 1000)), min = Math.floor(sec / 60), hour = Math.floor(min / 60), day = Math.floor(hour / 24);
  if (day >= 30) { const d = new Date(t); return MONTHS[d.getMonth()] + ' ' + d.getDate() + (d.getFullYear() === new Date(now).getFullYear() ? '' : ', ' + d.getFullYear()); }
  if (day >= 7) return Math.floor(day / 7) + 'w ago';
  if (day >= 1) return day + 'd ago';
  if (hour >= 1) return hour + 'h ago';
  if (min >= 1) return min + 'm ago';
  return 'just now';
}
