import { normalizeCode } from './people.js';
import { overrideFor } from './notifications/policy.js';
import { receive } from './notifications/schedule.js';
import { isMediaRef } from './mediaRef.js';
export { DAY_HOURS, dailyClock, nextDaily, scheduledChoices, scheduledColumns } from './notifications/time.js';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Labels are display-only. Ids stay anytime/scheduled/realtime so old builds keep parsing; urgent→realtime and receiveBy→scheduled are input aliases. Stored `timely` is a legacy quiet push, not this label.
export const INTENTS = ['anytime', 'scheduled', 'realtime'].map((id) => ({ id, label: id === 'anytime' ? 'zen' : id === 'realtime' ? 'realtime' : 'flexible' }));
const INTENT_IDS = new Set([...INTENTS.map((i) => i.id), 'timely', 'urgent', 'receiveBy']);
const toDate = (t) => (t instanceof Date ? t : new Date(t));
const partsInZone = (date, off) => {
  if (off == null) return { year: date.getFullYear(), month: date.getMonth(), day: date.getDate(), hour: date.getHours(), minute: date.getMinutes(), weekday: date.getDay() };
  const l = new Date(date.getTime() - off * 60000);
  return { year: l.getUTCFullYear(), month: l.getUTCMonth(), day: l.getUTCDate(), hour: l.getUTCHours(), minute: l.getUTCMinutes(), weekday: l.getUTCDay() };
};
const dayNumber = (p) => Math.floor(Date.UTC(p.year, p.month, p.day) / 86400000);
export function createState() { return { mode: 'batched', dayHour: 19, dayMinute: 0, contactId: null, messages: [], digest: null }; }
export function dayPhrase(hour, minute = 0, pad) {
  const suffix = hour >= 12 ? 'pm' : 'am'; const shown = hour % 12 || 12;
  return !minute && !pad ? `${shown} ${suffix}` : `${shown}:${String(minute).padStart(2, '0')} ${suffix}`;
}
/** 24h label for Focus summary chrome (stored dayHour/dayMinute unchanged). */
export function clockLabel(hour, minute = 0) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
export const summaryAt = (hour, minute = 0) => `Summary at ${clockLabel(hour, minute)}`;
export function receiptPhrase(at, now = new Date(), offsetMinutes) {
  const a = partsInZone(toDate(at), offsetMinutes), n = partsInZone(toDate(now), offsetMinutes);
  const dayDiff = dayNumber(a) - dayNumber(n);
  const when = dayDiff <= 0 ? 'today' : dayDiff === 1 ? 'tomorrow' : WEEKDAYS[a.weekday];
  return `Received at ${dayPhrase(a.hour, a.minute, true)} ${when}`;
}
export function choiceLabel(at, now) { const day = receiptPhrase(at, now).split(' ').pop(); const clock = dayPhrase(at.getHours(), at.getMinutes()).replace(' ', ''); return day === 'today' ? clock : `${clock} ${day}`; }
export function composerPlaceholder(intent, at, now) {
  if (intent === 'realtime' || intent === 'urgent' || intent === 'timely') return 'Notify immediately';
  if (intent !== 'scheduled' && intent !== 'receiveBy') return 'Send a zen message';
  return at ? `Notify before ${choiceLabel(at, now)}` : 'Notify at the best time';
}
export function threadMessages(messages, contactId) { const id = normalizeCode(contactId); return id ? (messages || []).filter((i) => normalizeCode(i.contactId) === id) : []; }
function latestInboundAt(messages, contactId) {
  let latest = 0;
  for (const item of threadMessages(messages, contactId)) if (item?.direction === 'in' && (Number(item.createdAt) || 0) > latest) latest = Number(item.createdAt);
  return latest;
}
export function contactUnread(messages, contactId, openedAt) { const latest = latestInboundAt(messages, contactId); return latest > 0 && latest > (Number(openedAt) || 0); }
/** Chats whose halo shows: pending requests and the chat on screen don't count, as in ContactStrip. */
/** Unread messages per chat, the one source for the app badge and avatar badges. A chat counts inbound messages newer than when it was last opened; in a group, my own later message also counts as having seen it (as the halo does). The chat on screen (selectedId) and pending requests are 0. */
export function unreadCounts(contacts, selectedId, messages, openedAt) {
  const out = {};
  for (const c of contacts || []) {
    const id = normalizeCode(c?.id);
    if (!id || (c.status || '').startsWith('pending') || id === selectedId) continue;
    const thread = threadMessages(messages, id);
    let since = Number(openedAt?.[id]) || 0;
    for (const m of thread) if (m.direction === 'out') since = Math.max(since, Number(m.createdAt) || 0);
    const n = thread.filter((m) => m.direction === 'in' && (Number(m.createdAt) || 0) > since).length;
    if (n) out[id] = n;
  }
  return out;
}
export function syncOpenedAt(openedAt, contacts, messages, selectedId) {
  let next = null;
  const touch = (id, at) => { if (!id || (id in (next || openedAt) && (Number((next || openedAt)[id]) || 0) >= at)) return; (next ??= { ...openedAt })[id] = at; };
  for (const item of contacts || []) { const id = normalizeCode(item?.id); if (id && !(id in (next || openedAt))) touch(id, latestInboundAt(messages, id)); }
  if (selectedId) touch(selectedId, latestInboundAt(messages, selectedId) || Date.now());
  return next || openedAt;
}
const PHOTO_SUBTYPES = new Set(['jpeg', 'png', 'webp']);
export function photoFromPickerAsset(asset) {
  if (!asset || asset.type === 'video' || String(asset.mimeType || '').startsWith('video/')) return null;
  const rawBase64 = typeof asset.base64 === 'string' ? asset.base64.replace(/\s+/g, '') : '';
  if (!rawBase64) return null;
  let subtype = String(asset.mimeType || 'image/jpeg').slice(6).split(';')[0].trim().toLowerCase() || 'jpeg';
  if (subtype === 'heic' || subtype === 'heif' || subtype === 'jpg' || !PHOTO_SUBTYPES.has(subtype)) subtype = 'jpeg';
  // Keep an over-cap camera photo. The 900000 cap is applied after compression.
  return messagePhoto(`data:image/${subtype};base64,${rawBase64}`, Infinity);
}
export function messagePhoto(value, limit = 900000) {
  if (typeof value !== 'string') return null;
  const match = /^data:image\/(jpeg|jpg|png|webp|heic|heif);base64,([a-z0-9+/=\s]+)$/i.exec(value.trim());
  if (!match) return null;
  const payload = match[2].replace(/\s+/g, '');
  if (!payload || payload.length > limit) return null;
  const raw = match[1].toLowerCase();
  return `data:image/${raw === 'jpg' || raw === 'heic' || raw === 'heif' ? 'jpeg' : raw};base64,${payload}`;
}
const trimBody = (v) => (typeof v === 'string' ? v.trim() : '');
export const messageSticker = (v) => messagePhoto(v);
/** A stored message's media: an inline data URI (legacy) or a `zen-media:` ref to a Firebase Storage object. */
export const messageMedia = (v) => (isMediaRef(v) ? v : messagePhoto(v));
/** Validate + normalize a message for one side of a thread (null if it has no content / unknown intent). */
export function buildMessage(action, now, patch) {
  const body = trimBody(action.body), photo = action.sticker ? null : messageMedia(action.photo), sticker = messageMedia(action.sticker);
  if ((!body && !photo && !sticker) || !INTENT_IDS.has(action.intent)) return null;
  const intent = action.intent === 'urgent' ? 'realtime' : action.intent === 'receiveBy' ? 'scheduled' : action.intent;
  return { id: action.id, contactId: action.contactId, contactName: action.contactName, body, photo, sticker, intent, createdAt: now, releaseAt: null, ...patch };
}

const nameOf = (p) => p.firstName || p.id;
/** A message from `sender` to `recipient`: the sender's copy, and the recipient's (rule applied with
 *  the recipient's override for this sender). */
export function deliverMessage(sender, recipient, action) {
  const now = action.now ?? Date.now();
  const out = buildMessage({ ...action, contactId: recipient.id, contactName: nameOf(recipient) }, now, { visible: true, direction: 'out' });
  const incoming = buildMessage({ ...action, contactId: sender.id, contactName: nameOf(sender) }, now, { visible: false, direction: 'in' });
  if (!out || !incoming) return { sender, recipient, senderEffects: [], recipientEffects: [] };
  const received = receive(recipient, incoming, { override: overrideFor(recipient, sender.id), now, offsetMinutes: recipient.offsetMinutes, releaseAt: action.releaseAt });
  return { sender: { ...sender, messages: [...sender.messages, out] }, recipient: received.state, senderEffects: [], recipientEffects: received.effects };
}
