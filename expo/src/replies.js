/** Fractal thread: no chat/thread/message split, only a message and its sub-messages (parentId). */
export const REPLY_MIN_WIDTH = 200;
/** Popover width: the root message row (capped for desktop) less 15 per depth level; the floor keeps deep composers legible and tappable. */
export const replyWidth = (depth, row = 342) => Math.max(REPLY_MIN_WIDTH, Math.min(row, 480) - (Math.max(0, depth) + 1) * 15);
export const isRoot = (m) => !m?.parentId;
export const replyLabel = (n) => (n > 0 ? n + (n === 1 ? ' reply' : ' replies') : 'reply');
/** parentId → replies, in list order. Roots stay in the chat list; replies only show in their parent's popover. */
export function repliesByParent(messages) {
  const map = new Map();
  for (const m of messages || []) if (m?.parentId && m.parentId !== m.id) (map.get(m.parentId) || map.set(m.parentId, []).get(m.parentId)).push(m);
  return map;
}
/** Window-space frame that never covers its anchor (the whole source message): below it if the popover fits, else above it, else the roomier side shrunk to fit (its list scrolls). Only if the visible source leaves under minRoom on both sides (it fills the screen) is it placed by its trigger instead. Clamped on screen, clear of the root composer (floor); the keyboard only shrinks the room below. Centred on the trigger (anchor.tx/tw) across. */
export function popoverFrame({ anchor, width, height, screen, keyboard = 0, top = 0, bottom = 0, floor = 0, gap = 6, margin = 8, minRoom = 96 }) {
  const minY = top + margin, restY = screen.height - Math.max(bottom, floor) - margin, limitY = keyboard > 0 ? screen.height - keyboard - bottom - margin : restY;
  const cx = anchor.tw ? anchor.tx + anchor.tw / 2 : anchor.x + anchor.width / 2, x = Math.min(Math.max(margin, cx - width / 2), Math.max(margin, screen.width - margin - width));
  const place = (a) => { const belowTop = Math.min(restY, a.y + a.height) + gap, aboveEnd = Math.min(limitY, Math.max(minY, a.y)) - gap, below = Math.max(0, limitY - belowTop), above = Math.max(0, aboveEnd - minY), down = height <= below || (height > above && below >= above), maxHeight = down ? below : above, h = Math.min(height, maxHeight); return { left: x, top: Math.max(minY, Math.min(limitY - h, down ? belowTop : aboveEnd - h)), maxHeight, placement: down ? 'below' : 'above', room: Math.max(below, above) }; };
  const f = place(anchor), off = anchor.y + anchor.height <= minY || anchor.y >= restY;
  return off ? { ...f, top: minY, maxHeight: limitY - minY } : anchor.ty != null && f.room < Math.min(minRoom, limitY - minY) ? place({ y: anchor.ty, height: anchor.th }) : f;
}

/** How far to lift the thread (px, + = up) so a source message (window y/height) sits fully visible between minY and limitY with room for a popover of height h strictly below it. The popover gives way first (it scrolls inside); only a source taller than `share` of the band is cut, keeping its bottom part. */
export function liftShift({ y, height, h, minY, limitY, gap = 6, share = 0.4 }) {
  const shown = Math.min(height, Math.max(64, Math.round((limitY - minY) * share))), want = Math.max(0, Math.min(h, limitY - minY - shown - gap));
  return Math.round(Math.max(y + height + gap + want - limitY, Math.min(0, y - minY)));
}
/** Reply popover frame: strictly below its source (never above, never over it), on the source's side, clamped across the screen; it scrolls inside when taller than the room. */
export function replyFrame({ anchor, width, incoming, screenWidth, limitY, gap = 6, margin = 8 }) {
  const top = anchor.y + anchor.height + gap, left = incoming ? anchor.x : anchor.x + anchor.width - width;
  return { top, left: Math.max(margin, Math.min(left, screenWidth - margin - width)), maxHeight: Math.max(0, limitY - top) };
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
