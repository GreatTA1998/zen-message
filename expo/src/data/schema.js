/**
 * Firestore-direct paths and field shapes (realtime-delivery-architecture.md §3).
 *
 * Zen ID allocation (implemented by P2 `accounts.js` in the account-creation transaction):
 * mint the next free code at the smallest width that still has a free slot, starting at 2 digits
 * (`00`…`99`). When every code of width W is taken, widen to W+1 (`000`…`999`, then 4, …) and
 * continue. Leading zeros are significant. Legacy letter codes (3-char Crockford-ish) remain valid
 * document ids until migration rewrites them; new accounts are always numeric.
 */
import { isMediaRef } from '../mediaRef.js';

export const PROFILE = 'zenProfiles';
export const USER = 'zenUsers';
export const MESSAGE = 'zenMessages';
export const PUSH = 'zenPushTokens';
export const REPORT = 'zenReports';
/** Numeric lookup aliases for legacy letter Auth UIDs (doc id = code → { uid }). */
export const CODES = 'zenCodes';
export const STATUSES = Object.freeze(['pending-out', 'pending-in', 'active', 'blocked']);
export const MODES = Object.freeze(['batched', 'relaxed']);
export const INTENTS = Object.freeze(['anytime', 'realtime', 'scheduled']);

/** Numeric Zen IDs: any length ≥ 2 digits (width grows when a width is exhausted). */
export const ZEN_ID = /^\d{2,}$/;
/** Pre-migration letter IDs (Crockford-ish, no 1/I/L). Accepted on lookup until rewritten. */
export const LEGACY_ID = /^[023456789ABCDEFGHJKMNOPQRSTUVWXYZ]{3}$/;

export const normalizeId = (value) => String(value ?? '').replace(/\s+/g, '').toUpperCase();
export const isZenId = (value) => ZEN_ID.test(normalizeId(value));
export const isLegacyId = (value) => LEGACY_ID.test(normalizeId(value));
/** True for a numeric Zen ID (any width ≥ 2) or a legacy letter code. */
export const isUid = (value) => {
  const id = normalizeId(value);
  return ZEN_ID.test(id) || LEGACY_ID.test(id);
};

export const profilePath = (uid) => `${PROFILE}/${uid}`;
export const userPath = (uid) => `${USER}/${uid}`;
export const contactsPath = (uid) => `${USER}/${uid}/contacts`;
export const edgePath = (uid, peer) => `${USER}/${uid}/contacts/${peer}`;
export const messagePath = (id) => `${MESSAGE}/${id}`;
export const pushPath = (token) => `${PUSH}/${token}`;
export const codePath = (code) => `${CODES}/${normalizeId(code)}`;

const str = (v, max) => typeof v === 'string' && v.length <= max;
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** Optional friendCode is a numeric alias for legacy letter Auth UIDs (host/migration writes it). */
export function profileDoc({ firstName = '', avatar = null, friendCode } = {}) {
  const out = {
    firstName: String(firstName || '').slice(0, 18),
    avatar: typeof avatar === 'string' && avatar ? avatar.slice(0, 2048) : null,
  };
  if (friendCode != null && isZenId(friendCode)) out.friendCode = normalizeId(friendCode);
  return out;
}

export function settingsDoc({ mode = 'batched', dayHour = 19, dayMinute = 0, offsetMinutes = 0, onboarded = false } = {}) {
  return {
    mode: MODES.includes(mode) ? mode : 'batched',
    dayHour: intIn(dayHour, 0, 23) ? dayHour : 19,
    dayMinute: intIn(dayMinute, 0, 59) ? dayMinute : 0,
    offsetMinutes: intIn(offsetMinutes, -840, 840) ? offsetMinutes : 0,
    onboarded: onboarded === true,
  };
}

export function edgeDoc({ status, notifyAll, readAt } = {}) {
  const out = { status: STATUSES.includes(status) ? status : null };
  if (out.status == null) return null;
  if (notifyAll !== undefined) out.notifyAll = notifyAll === true;
  if (readAt !== undefined) out.readAt = readAt == null || typeof readAt === 'number' ? readAt : null;
  return out;
}

/** Normalize wire intent aliases used by the composer. */
export function wireIntent(intent) {
  if (intent === 'urgent') return 'realtime';
  if (intent === 'receiveBy' || intent === 'timely') return 'scheduled';
  return INTENTS.includes(intent) ? intent : null;
}

export function messageDoc({ from, to, body = '', photo = null, sticker = null, intent, receiveBy = null, createdAt }) {
  const idFrom = normalizeId(from), idTo = normalizeId(to);
  const wire = wireIntent(intent);
  if (!isUid(idFrom) || !isUid(idTo) || idFrom === idTo || !wire) return null;
  const text = typeof body === 'string' ? body.trim() : '';
  const p = photo && !sticker && isMediaRef(photo) ? photo : null;
  const s = sticker && isMediaRef(sticker) ? sticker : null;
  if (!text && !p && !s) return null;
  return {
    from: idFrom,
    to: idTo,
    members: [idFrom, idTo],
    body: text.slice(0, 8000),
    ...(p ? { photo: p } : {}),
    ...(s ? { sticker: s } : {}),
    intent: wire,
    receiveBy: receiveBy == null || typeof receiveBy === 'number' ? receiveBy : null,
    createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
    routedAt: null,
  };
}

export function pushDoc(uid) { return { uid: normalizeId(uid) }; }
export function reportDoc({ reporterId, reportedId, messageId }) {
  return {
    reporterId: normalizeId(reporterId),
    reportedId: normalizeId(reportedId),
    messageId: String(messageId || ''),
  };
}

export function validProfile(d) {
  return d && str(d.firstName, 18) && (d.avatar == null || str(d.avatar, 2048))
    && (d.friendCode === undefined || (typeof d.friendCode === 'string' && isZenId(d.friendCode)))
    && Object.keys(d).every((k) => k === 'firstName' || k === 'avatar' || k === 'friendCode');
}

/** Public share/lookup code: numeric alias when set, else Auth uid. */
export function displayCode(uid, profile) {
  const id = normalizeId(uid);
  const code = profile?.friendCode;
  if (typeof code === 'string' && isZenId(code)) return normalizeId(code);
  return id;
}

export function validSettings(d) {
  return d && MODES.includes(d.mode) && intIn(d.dayHour, 0, 23) && intIn(d.dayMinute, 0, 59)
    && intIn(d.offsetMinutes, -840, 840) && typeof d.onboarded === 'boolean'
    && Object.keys(d).every((k) => ['mode', 'dayHour', 'dayMinute', 'offsetMinutes', 'onboarded'].includes(k));
}

export function validEdge(d) {
  return d && STATUSES.includes(d.status)
    && (d.notifyAll === undefined || typeof d.notifyAll === 'boolean')
    && (d.readAt === undefined || d.readAt == null || typeof d.readAt === 'number')
    && Object.keys(d).every((k) => ['status', 'notifyAll', 'readAt'].includes(k));
}

export function validMessage(d) {
  return !!messageDoc(d) && d.routedAt == null && Array.isArray(d.members) && d.members[0] === d.from && d.members[1] === d.to;
}
