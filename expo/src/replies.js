/** Fractal thread: no chat/thread/message split, only a message and its sub-messages (parentId). */
export const isRoot = (m) => !m?.parentId;
export const replyLabel = (n) => (n > 0 ? n + (n === 1 ? ' reply' : ' replies') : 'reply');
/** parentId → replies, in list order. Roots stay in the chat list; replies render inline under their parent. */
export function repliesByParent(messages) {
  const map = new Map();
  for (const m of messages || []) if (m?.parentId && m.parentId !== m.id) (map.get(m.parentId) || map.set(m.parentId, []).get(m.parentId)).push(m);
  return map;
}
/** Total descendant reply count under a message id, guarded against cycles. */
export function countReplies(id, map, seen = new Set()) {
  if (!id || !map || seen.has(id)) return 0;
  seen.add(id);
  const kids = map.get(id);
  if (!kids?.length) return 0;
  let total = 0;
  for (const m of kids) {
    if (seen.has(m.id)) continue;
    total += 1 + countReplies(m.id, map, seen);
  }
  return total;
}
/** Concise single-line label for the "Replying to …" bar above the composer. */
export function replyPreviewText(message) {
  const text = String(message?.body || '').trim().replace(/\s+/g, ' ');
  if (text) return text;
  if (message?.photo) return 'a photo';
  if (message?.sticker) return 'a drawing';
  return 'message';
}
/** Window-space frame that never covers its anchor: below it if the menu fits, else above it, else the roomier side; clamped on screen. */
export function popoverFrame({ anchor, width, height, screen, top = 0, bottom = 0, gap = 6, margin = 8, placement = 'auto', align = 'center' }) {
  const minY = top + margin, limitY = screen.height - bottom - margin;
  const cx = align === 'start' ? anchor.x + width / 2 : anchor.x + anchor.width / 2, left = Math.min(Math.max(margin, cx - width / 2), Math.max(margin, screen.width - margin - width));
  const belowTop = Math.min(limitY, anchor.y + anchor.height) + gap, aboveEnd = Math.min(limitY, Math.max(minY, anchor.y)) - gap, below = Math.max(0, limitY - belowTop), above = Math.max(0, aboveEnd - minY), down = placement === 'above' ? height > above && below > above : height <= below || (height > above && below >= above), h = Math.min(height, down ? below : above);
  const off = anchor.y + anchor.height <= minY || anchor.y >= limitY;
  return { left, top: off ? minY : Math.max(minY, Math.min(limitY - h, down ? belowTop : aboveEnd - h)) };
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
