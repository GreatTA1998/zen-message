/**
 * Firestore-direct paths and field shapes (realtime-delivery-architecture.md §3).
 *
 * Zen ID allocation (implemented by P2 `accounts.js` in the account-creation transaction):
 * mint the next free code at the smallest width that still has a free slot, starting at 2 digits
 * (`00`…`99`). When every code of width W is taken, widen to W+1 (`000`…`999`, then 4, …) and
 * continue. Leading zeros are significant. Legacy letter Auth UIDs keep working; numeric
 * `zenCodes` aliases + optional `friendCode` cover number-pad lookup/display.
 */
import { isAttachmentRef, isAudioMediaRef, isMediaRef, resolveAudioType } from '../mediaRef.js';
import { FILE_MAX_BYTES, attachmentFallbackBody, storedAttachmentKind } from '../attachments.js';
import { AUDIO_MAX_BYTES, audioFallbackBody, sanitizeAudioFileName } from '../audioFiles.js';
export { STICKERS, isReactionValue, stickerDoc, stickerDocId } from '../stickers.js';

export const PROFILE = 'zenProfiles';
export const USER = 'zenUsers';
export const MESSAGE = 'zenMessages';
export const PUSH = 'zenPushTokens';
export const REPORT = 'zenReports';
export const CODES = 'zenCodes';
export const GROUP = 'zenGroups';
const STATUSES = Object.freeze(['pending-out', 'pending-in', 'active', 'blocked']);
const MODES = Object.freeze(['batched', 'relaxed']);
export const INTENTS = Object.freeze(['anytime', 'realtime', 'scheduled']);

/** Numeric Zen IDs: any length ≥ 2 digits (width grows when a width is exhausted). */
const ZEN_ID = /^\d{2,}$/;
/** Pre-migration letter IDs (Crockford-ish, no 1/I/L). */
const LEGACY_ID = /^[023456789ABCDEFGHJKMNOPQRSTUVWXYZ]{3}$/;

export const normalizeId = (value) => String(value ?? '').replace(/\s+/g, '').toUpperCase();
export const isZenId = (value) => ZEN_ID.test(normalizeId(value));
/** Group chat id: G + 3 or more digits, host-allocated from G1000 (4+ chars, so never a legacy code). */
export const isGroupId = (value) => /^G\d{3,}$/.test(normalizeId(value));
export const isLegacyId = (value) => LEGACY_ID.test(normalizeId(value));
/** True for a numeric Zen ID (any width ≥ 2) or a legacy letter code. */
export const isUid = (value) => {
  const id = normalizeId(value);
  return ZEN_ID.test(id) || LEGACY_ID.test(id);
};

export const edgePath = (uid, peer) => `${USER}/${uid}/contacts/${peer}`;

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export function profileDoc({ firstName = '', avatar = null, friendCode } = {}) {
  const out = {
    firstName: String(firstName || '').slice(0, 18),
    avatar: typeof avatar === 'string' && avatar ? avatar.slice(0, 2048) : null,
  };
  if (friendCode != null && isZenId(friendCode)) out.friendCode = normalizeId(friendCode);
  return out;
}

export function settingsDoc({ mode = 'batched', dayHour = 19, dayMinute = 0, offsetMinutes = 0, onboarded = false, intervalDays, anchorDate } = {}) {
  const out = {
    mode: MODES.includes(mode) ? mode : 'batched',
    dayHour: intIn(dayHour, 0, 23) ? dayHour : 19,
    dayMinute: intIn(dayMinute, 0, 59) ? dayMinute : 0,
    offsetMinutes: intIn(offsetMinutes, -840, 840) ? offsetMinutes : 0,
    onboarded: onboarded === true,
  };
  // Optional summary cadence. Omitted keys stay omitted so a merge write of other settings cannot reset it, and missing means daily.
  if (intervalDays !== undefined) out.intervalDays = [1, 2, 3, 7].includes(intervalDays) ? intervalDays : 1;
  if (anchorDate !== undefined) out.anchorDate = typeof anchorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ? anchorDate : null;
  return out;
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

/** Validate a persisted audio file attachment object for Firestore. */
export function fileAttachment(file) {
  if (!file || typeof file !== 'object' || !isAttachmentRef(file.ref)) return null;
  const kind = storedAttachmentKind(file);
  if (kind !== 'audio') {
    if (isAudioMediaRef(file.ref)) return null;
    const name = sanitizeAudioFileName(file.name, 'bin');
    const mime = typeof file.mime === 'string' && file.mime.trim() ? file.mime.trim().slice(0, 120) : (kind === 'video' ? 'video/mp4' : 'application/octet-stream');
    const size = Number(file.size);
    const duration = Number(file.duration);
    return {
      ref: file.ref,
      name,
      mime,
      ...(Number.isInteger(size) && size > 0 && size <= FILE_MAX_BYTES ? { size } : {}),
      ...(Number.isFinite(duration) && duration > 0 && duration <= 86400 ? { duration } : {}),
    };
  }
  if (!isAudioMediaRef(file.ref)) return null;
  const resolved = resolveAudioType(file.mime, file.name);
  if (!resolved) return null;
  const name = sanitizeAudioFileName(file.name, resolved.ext);
  const size = Number(file.size);
  const duration = Number(file.duration);
  return {
    ref: file.ref,
    name,
    mime: resolved.mime,
    ...(Number.isInteger(size) && size > 0 && size < AUDIO_MAX_BYTES ? { size } : {}),
    ...(Number.isFinite(duration) && duration > 0 && duration <= 86400 ? { duration } : {}),
  };
}

/** A group `to` carries its member snapshot (sender included, 2..12); a DM's members are the pair. */
export function messageDoc({ from, to, members, body = '', photo = null, sticker = null, file = null, intent, receiveBy = null, createdAt, parentId = null }) {
  const idFrom = normalizeId(from), idTo = normalizeId(to), group = isGroupId(idTo);
  const wire = wireIntent(intent);
  const roster = group ? [...new Set((Array.isArray(members) ? members : []).map(normalizeId))] : [idFrom, idTo];
  if (!isUid(idFrom) || !(group || isUid(idTo)) || idFrom === idTo || !wire) return null;
  if (group && (!roster.includes(idFrom) || roster.length < 2 || roster.length > 12 || !roster.every(isUid))) return null;
  const text = typeof body === 'string' ? body.trim() : '';
  const s = sticker && isMediaRef(sticker) ? sticker : null;
  const p = photo && !s && isMediaRef(photo) ? photo : null;
  const f = !s && !p ? fileAttachment(file) : null;
  if (!text && !p && !s && !f) return null;
  const finalBody = text || (f ? attachmentFallbackBody(f) : '');
  return {
    from: idFrom,
    to: idTo,
    members: roster,
    body: finalBody.slice(0, 8000),
    ...(p ? { photo: p } : {}),
    ...(s ? { sticker: s } : {}),
    ...(f ? { file: f } : {}),
    intent: wire,
    receiveBy: receiveBy == null || typeof receiveBy === 'number' ? receiveBy : null,
    createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
    routedAt: null,
    ...(typeof parentId === 'string' && parentId && parentId.length <= 200 ? { parentId } : {}),
  };
}

export function pushDoc(uid) { return { uid: normalizeId(uid) }; }
