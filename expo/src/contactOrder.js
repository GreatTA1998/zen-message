import { normalizeCode } from './people.js';

export const DEFAULT_SLOT_STEP = 62;

/** Deduplicated list of normalized contact IDs. */
export function normalizeIdList(ids) {
  if (!Array.isArray(ids)) return [];
  const seen = new Set(), out = [];
  for (const raw of ids) {
    const id = normalizeCode(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Sanitize a persisted { [contactId]: archivedAtMs } map. */
export function normalizeArchivedMap(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
  const out = {};
  for (const [rawId, rawAt] of Object.entries(map)) {
    const id = normalizeCode(rawId);
    const at = Number(rawAt);
    if (id && Number.isFinite(at) && at > 0) out[id] = at;
  }
  return out;
}

/**
 * Apply a saved contact order to live contacts:
 * - Known IDs appear first in the saved order.
 * - New/unknown contacts are appended at the end in their incoming order.
 * - IDs in order that are not in contacts are dropped.
 */
export function applyContactOrder(contacts = [], order = []) {
  if (!Array.isArray(contacts) || contacts.length <= 1) return Array.isArray(contacts) ? contacts.slice() : [];
  const saved = normalizeIdList(order);
  if (!saved.length) return contacts.slice();
  const rank = new Map(saved.map((id, i) => [id, i]));
  return contacts
    .map((c, index) => ({ c, index, r: rank.has(normalizeCode(c.id)) ? rank.get(normalizeCode(c.id)) : Infinity }))
    .sort((a, b) => (a.r !== b.r ? a.r - b.r : a.index - b.index))
    .map((x) => x.c);
}

/** Move a contact from fromIndex to toIndex without mutating the input array. */
export function moveContact(contacts = [], fromIndex, toIndex) {
  if (!Array.isArray(contacts)) return [];
  const n = contacts.length;
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return contacts.slice();
  if (fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n || fromIndex === toIndex) return contacts.slice();
  const next = contacts.slice();
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

/** Return the normalized contact ID order after moving fromIndex to toIndex. */
export function reorderIds(contacts = [], fromIndex, toIndex) {
  return moveContact(contacts, fromIndex, toIndex).map((c) => normalizeCode(c.id)).filter(Boolean);
}

/** Map of normalized contactId -> latest inbound message createdAt (ms). */
export function latestInboundByContact(messages = []) {
  const latest = {};
  if (!Array.isArray(messages)) return latest;
  for (const m of messages) {
    if (!m || m.direction !== 'in') continue;
    const id = normalizeCode(m.contactId);
    const at = Number(m.createdAt);
    if (!id || !Number.isFinite(at)) continue;
    if (!(at <= latest[id])) latest[id] = at;
  }
  return latest;
}

/** Timestamp to store when archiving so the already-seen latest inbound message does not immediately unarchive it. */
export function archiveTimestamp(contactId, latestInboundMap = {}, now = Date.now()) {
  const id = normalizeCode(contactId);
  const inbound = Number(latestInboundMap?.[id]) || 0;
  return Math.max(Number(now) || Date.now(), inbound);
}

/**
 * A contact is hidden from the strip when archivedAt is set AND no newer inbound message
 * has arrived since archivedAt. Any inbound message with createdAt > archivedAt auto-unarchives it.
 */
export function isContactArchived(contactId, archivedMap = {}, latestInboundMap = {}) {
  const id = normalizeCode(contactId);
  if (!id) return false;
  const archivedAt = Number(archivedMap?.[id]);
  if (!Number.isFinite(archivedAt) || archivedAt <= 0) return false;
  const latestInbound = Number(latestInboundMap?.[id]) || 0;
  return !(latestInbound > archivedAt);
}

/** Archived IDs that have received a newer inbound message and can be cleared from persisted archive state. */
export function staleArchivedIds(archivedMap = {}, latestInboundMap = {}) {
  if (!archivedMap || typeof archivedMap !== 'object') return [];
  const out = [];
  for (const [rawId, rawAt] of Object.entries(archivedMap)) {
    const id = normalizeCode(rawId);
    const at = Number(rawAt);
    const inbound = Number(latestInboundMap?.[id]) || 0;
    if (id && Number.isFinite(at) && at > 0 && inbound > at) out.push(id);
  }
  return out;
}

/** Filter out archived contacts (respecting auto-unarchive) and apply custom strip order. */
export function filterAndOrderContacts(contacts = [], { order = [], archived = {}, latestInbound = {} } = {}) {
  const visible = (Array.isArray(contacts) ? contacts : []).filter((c) => !isContactArchived(c.id, archived, latestInbound));
  return applyContactOrder(visible, order);
}

/**
 * Compute target slot index while dragging item fromIndex by dx.
 * Uses measured { x, width } layouts when available, falling back to DEFAULT_SLOT_STEP.
 */
export function targetIndexFromLayouts(fromIndex, dx, layouts = [], count = layouts.length, fallbackStep = DEFAULT_SLOT_STEP) {
  if (count <= 1 || fromIndex < 0 || fromIndex >= count) return Math.max(0, Math.min(count - 1, fromIndex));
  const origin = layouts[fromIndex];
  if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.width)) {
    const dragCenter = origin.x + origin.width / 2 + dx;
    let before = 0;
    for (let i = 0; i < count; i++) {
      if (i === fromIndex) continue;
      const l = layouts[i];
      const mid = l && Number.isFinite(l.x) && Number.isFinite(l.width)
        ? l.x + l.width / 2
        : origin.x + origin.width / 2 + (i - fromIndex) * fallbackStep;
      if (mid < dragCenter) before++;
    }
    return before;
  }
  return Math.max(0, Math.min(count - 1, fromIndex + Math.round(dx / fallbackStep)));
}

/** Horizontal preview shift (px) for a non-dragged sibling slot during an active drag. */
export function siblingShiftForIndex(index, fromIndex, toIndex, step = DEFAULT_SLOT_STEP) {
  if (fromIndex < 0 || toIndex < 0 || index === fromIndex) return 0;
  if (fromIndex < toIndex && index > fromIndex && index <= toIndex) return -step;
  if (fromIndex > toIndex && index >= toIndex && index < fromIndex) return step;
  return 0;
}

export const EDGE_SCROLL_ZONE = 56;
export const EDGE_SCROLL_MAX_STEP = 12;

/**
 * Horizontal scroll delta (px) to apply per animation frame while dragging a contact near a strip edge.
 * Returns < 0 near the left edge (only while scrollX > 0), > 0 near the right edge (only while
 * scrollX < maxScroll), proportional to how deep into the edge zone the finger is, and 0 in the
 * middle, at the scroll bounds, or when the content fits inside the viewport.
 * localX is the finger position relative to the strip's left edge.
 */
export function edgeScrollStep({
  localX, viewportWidth, scrollX, contentWidth, edgeZone = EDGE_SCROLL_ZONE, maxStep = EDGE_SCROLL_MAX_STEP,
} = {}) {
  const vals = [localX, viewportWidth, scrollX, contentWidth, edgeZone, maxStep].map(Number);
  if (!vals.every(Number.isFinite)) return 0;
  const [lx, vw, sx, cw, zone, max] = vals;
  if (vw <= 0 || zone <= 0 || max <= 0) return 0;
  const maxScroll = cw - vw;
  if (maxScroll <= 0) return 0;
  if (lx < zone && sx > 0) {
    const depth = Math.min(1, (zone - lx) / zone);
    return -Math.min(max * depth, sx);
  }
  if (lx > vw - zone && sx < maxScroll) {
    const depth = Math.min(1, (lx - (vw - zone)) / zone);
    return Math.min(max * depth, maxScroll - sx);
  }
  return 0;
}

/** Clamp a scroll offset into [0, max(0, contentWidth - viewportWidth)]. */
export function clampScrollX(x, viewportWidth, contentWidth) {
  const maxScroll = Math.max(0, (Number(contentWidth) || 0) - (Number(viewportWidth) || 0));
  const v = Number(x);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(maxScroll, v));
}
