import { effectiveDelivery, isReceiveByIntent } from './policy.js';
import { anchorDateFor, dailyClock, nextDaily, nextSummaryFor, scheduledChoices, summaryInterval, SUMMARY_INTERVALS, validAnchorDate } from './time.js';

/** One recipient's notification state machine: (state, input, now) → { state, effects }, no I/O.
 *  Effects: present | schedule-digest | cancel-digest. `notify` is the deferred-notify source of truth; `digest` is the next wave. */
const NONE = (state) => ({ state, effects: [] });
const isZen = (intent) => intent === 'anytime';
const isReceiveBy = isReceiveByIntent;
const isWaitingIntent = (intent) => isZen(intent) || isReceiveBy(intent) || intent === 'timely';
export const heldMessages = (messages) => messages.filter((m) => isWaitingIntent(m.intent) && !m.visible);
const revealIds = (messages, ids) => messages.map((m) => (ids.has(m.id) ? { ...m, visible: true, releaseAt: null } : m));
const pending = (queue) => (queue || []).filter((i) => i && i.status === 'pending' && typeof i.dueAt === 'number');
export const pendingNotifyIds = (state) => new Set(pending(state?.notify).map((i) => i.messageId));
const patchQueue = (queue, ids, status, reason) => (queue || []).map((i) => (ids.has(i.messageId) && i.status === 'pending' ? { ...i, status, reason } : i));

const noticeText = (m) => m.body || (m.sticker ? 'Drawing' : m.photo ? 'Photo' : '');
export function immediatePlan(message, loud = false) {
  const quiet = !loud && message.intent === 'timely';
  return { title: message.contactName, body: noticeText(message), quiet, data: { kind: quiet ? 'timely' : 'realtime', quiet, messageIds: [message.id] } };
}
/** Nothing to summarize: still sent so a quiet day is distinguishable from a broken pipeline. */
const EMPTY_SUMMARY_BODY = 'No new messages today';
const emptySummaryPlan = (at) => ({ title: 'Daily summary', body: EMPTY_SUMMARY_BODY, quiet: false, data: { kind: 'digest', quiet: false, messageIds: [], at } });
export function digestPlan(messages, summary = false) {
  const ordered = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const names = [...new Set(ordered.map((m) => m.contactName))];
  const who = names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
  const preview = (m) => (/^G\d/.test(m.contactId || '') ? noticeText(m) : `${m.contactName}: ${noticeText(m)}`);
  const chats = new Set(ordered.map((m) => m.contactId || m.contactName)).size, n = ordered.length;
  const body = !summary ? (n === 1 ? `${ordered[0].contactName}: ${noticeText(ordered[0])}` : `${n} messages · ${who}`)
    : `${n} new message${n === 1 ? '' : 's'} in ${chats} chat${chats === 1 ? '' : 's'}\n${preview(ordered[n - 1])}`.slice(0, 240);
  return { title: summary ? 'Daily summary' : 'Zen Message', body, quiet: false, data: { kind: 'digest', quiet: false, messageIds: ordered.map((m) => m.id) } };
}

/** Legacy docs had held messages + digest only; fold any still-held rows into `notify` once. */
function ensureNotify(state) {
  const held = heldMessages(state.messages || []).filter((m) => typeof m.releaseAt === 'number');
  if (!held.length) return state;
  const pendingIds = new Set(pending(state.notify).map((i) => i.messageId));
  const added = held.filter((m) => !pendingIds.has(m.id)).map((m) => ({
    messageId: m.id, contactId: m.contactId, intent: m.intent, dueAt: m.releaseAt, status: 'pending',
  }));
  return added.length ? { ...state, notify: [...(state.notify || []), ...added] } : state;
}

/** Next wave: the earliest pending notify, or the daily summary when that comes first. With `dailySummary` set (the
 *  Firestore-backed server), Focus ON always has a summary due, empty if nothing is pending, so a silent day never
 *  looks like a broken pipeline. */
export function holdDigest(state, now = Date.now(), offsetMinutes = state.offsetMinutes) {
  const base = ensureNotify(state);
  const items = pending(base.notify), clock = dailyClock(base);
  const kept = base.digest?.summary && !base.digest.presented ? base.digest : null;
  const summaryAt = !base.dailySummary || base.mode === 'relaxed' ? Infinity : (kept && kept.at <= now ? kept.at : nextSummaryFor({ ...base, offsetMinutes }, new Date(now), offsetMinutes).getTime());
  const itemAt = items.length ? Math.min(...items.map((i) => i.dueAt)) : Infinity;
  if (itemAt === Infinity && summaryAt === Infinity) return { state: { ...base, digest: null }, effects: base.digest ? [{ type: 'cancel-digest' }] : [] };
  let digest, plan;
  if (summaryAt < itemAt || (kept && kept.at <= now)) {
    plan = emptySummaryPlan(summaryAt);
    digest = { at: summaryAt, messageIds: [], presented: false, summary: true };
  } else {
    const ids = items.filter((i) => i.dueAt === itemAt).map((i) => i.messageId);
    const msgs = (base.messages || []).filter((m) => ids.includes(m.id));
    plan = digestPlan(msgs.length ? msgs : ids.map((id) => ({ id, contactName: 'Zen', body: '', createdAt: 0 })));
    digest = { at: itemAt, messageIds: plan.data.messageIds, presented: false };
  }
  if (base.digest?.at === digest.at && base.digest.platformScheduled) digest.platformScheduled = true;
  return { state: { ...base, digest }, effects: [{ type: 'schedule-digest', at: digest.at, plan }] };
}

/** Incoming message: override / Focus OFF / timely → push now; zen → hold until summary; receive-by → visible now, notify by T. */
export function receive(state, message, { override, now, offsetMinutes, releaseAt }) {
  const policy = effectiveDelivery({ override, mode: state.mode, intent: message.intent });
  const stamped = { ...message, rule: policy.rule };
  if (policy.path === 'immediate') {
    const shown = { ...stamped, visible: true };
    return { state: { ...state, messages: [...(state.messages || []), shown] }, effects: [{ type: 'present', plan: immediatePlan(shown, policy.loud) }] };
  }
  const clock = dailyClock(state);
  const summaryAt = nextSummaryFor({ ...state, offsetMinutes }, new Date(now), offsetMinutes).getTime();
  const deadline = typeof releaseAt === 'number' && Number.isFinite(releaseAt) && releaseAt > now ? releaseAt : scheduledChoices(new Date(now), offsetMinutes)[0].getTime();
  const dueAt = isReceiveBy(message.intent) ? deadline : summaryAt;
  const visible = isReceiveBy(message.intent); // receive-by is readable now; only the notify waits
  const item = { messageId: stamped.id, contactId: stamped.contactId, intent: stamped.intent, dueAt, status: 'pending' };
  return holdDigest({
    ...state,
    messages: [...(state.messages || []), { ...stamped, visible, releaseAt: dueAt }],
    notify: [...(state.notify || []), item],
  }, now, offsetMinutes);
}

/** Focus OFF: reveal held zen, cancel pending notifies (social). */
export function setMode(state, mode, now = Date.now()) {
  if ((mode !== 'relaxed' && mode !== 'batched') || mode === state.mode) return NONE(state);
  if (mode === 'batched') return holdDigest({ ...state, mode }, now);
  const ids = new Set(heldMessages(state.messages).map((m) => m.id));
  const pendingIds = new Set(pending(state.notify).map((i) => i.messageId));
  return {
    state: { ...state, mode, messages: revealIds(state.messages, ids), notify: patchQueue(state.notify, pendingIds, 'satisfied', 'social'), digest: null },
    effects: state.digest ? [{ type: 'cancel-digest' }] : [],
  };
}

export function setSchedule(state, hour, minute, now, offsetMinutes) {
  const clock = dailyClock(state), next = dailyClock({ dayHour: hour, dayMinute: minute });
  if (next.hour === clock.hour && next.minute === clock.minute) return NONE(state);
  const at = nextSummaryFor({ ...state, dayHour: next.hour, dayMinute: next.minute, offsetMinutes }, new Date(now), offsetMinutes).getTime();
  let changed = false;
  const messages = (state.messages || []).map((m) => {
    if (!isZen(m.intent) || m.visible) return m;
    changed = true;
    return { ...m, releaseAt: at };
  });
  const notify = (state.notify || []).map((i) => {
    if (i.status !== 'pending' || !isZen(i.intent)) return i;
    changed = true;
    return { ...i, dueAt: at };
  });
  return holdDigest({ ...state, dayHour: next.hour, dayMinute: next.minute, messages, notify }, now, offsetMinutes);
}


/** Change how often the summary repeats. The next summary stays the next upcoming clock time (today if still ahead, else tomorrow); later ones step intervalDays from that anchor date. */
export function setSummaryInterval(state, intervalDays, now, offsetMinutes, anchorDate) {
  const interval = SUMMARY_INTERVALS.includes(intervalDays) ? intervalDays : 1;
  const clock = dailyClock(state);
  const anchor = interval === 1 ? null : (validAnchorDate(anchorDate) ? anchorDate : anchorDateFor(new Date(now), clock.hour, clock.minute, offsetMinutes));
  if (interval === summaryInterval(state) && (anchor ?? null) === (state.anchorDate ?? null)) return NONE(state);
  const next = { ...state, intervalDays: interval, anchorDate: anchor };
  const at = nextSummaryFor({ ...next, offsetMinutes }, new Date(now), offsetMinutes).getTime();
  const messages = (state.messages || []).map((m) => (!isZen(m.intent) || m.visible ? m : { ...m, releaseAt: at }));
  const notify = (state.notify || []).map((i) => (i.status !== 'pending' || !isZen(i.intent) ? i : { ...i, dueAt: at }));
  const digest = next.digest?.summary && !next.digest.presented && next.digest.at > now ? null : next.digest;
  return holdDigest({ ...next, messages, notify, digest }, now, offsetMinutes);
}

/** Zone change: re-anchor pending zen to the first summary after they arrived. */
export function rezone(state, offsetMinutes, now = Date.now()) {
  const clock = dailyClock(state);
  let changed = false;
  const byId = new Map();
  const messages = (state.messages || []).map((m) => {
    if (!isZen(m.intent) || m.visible || m.direction === 'out') return m;
    const at = nextSummaryFor({ ...state, offsetMinutes }, new Date(m.createdAt), offsetMinutes).getTime();
    if (at === m.releaseAt) return m;
    changed = true;
    byId.set(m.id, at);
    return { ...m, releaseAt: at };
  });
  const notify = (state.notify || []).map((i) => {
    if (i.status !== 'pending' || !isZen(i.intent)) return i;
    const at = byId.get(i.messageId) ?? nextSummaryFor({ ...state, offsetMinutes }, new Date((state.messages || []).find((m) => m.id === i.messageId)?.createdAt || i.dueAt), offsetMinutes).getTime();
    if (at === i.dueAt) return i;
    changed = true;
    return { ...i, dueAt: at };
  });
  return changed ? holdDigest({ ...state, messages, notify, offsetMinutes }, now, offsetMinutes) : NONE(state);
}

/** Open a thread: receive-by is already seen → no notify. Zen stays: opening a chat does not drop it from the daily summary. */
export function seenContact(state, contactId, now = Date.now()) {
  const id = String(contactId || '');
  if (!id) return NONE(state);
  const ids = new Set(pending(state.notify).filter((i) => i.contactId === id && !isZen(i.intent)).map((i) => i.messageId));
  if (!ids.size) return NONE(state);
  return holdDigest({ ...state, notify: patchQueue(state.notify, ids, 'satisfied', 'seen') }, now);
}

/** Drop pending notifies for messages that are now pushed immediately (override / Focus OFF reconcile). */
export function clearNotify(state, messageIds, reason = 'override', now = Date.now()) {
  const ids = messageIds instanceof Set ? messageIds : new Set(messageIds || []);
  if (!ids.size) return holdDigest(state, now);
  return holdDigest({ ...state, notify: patchQueue(state.notify, ids, 'satisfied', reason) }, now);
}

/** Release the next wave once due. Summary waves also clear later receive-by obligations (satisfied: summary). */
export function release(state, now) {
  if (!state.digest || state.digest.presented || now < state.digest.at) return NONE(state);
  return finishWave(state, { present: state.digest.platformScheduled !== true }, now);
}

/** Local-armed digest opened at its moment: reveal without a second push. */
export function shown(state) {
  return !state.digest || state.digest.presented ? NONE(state) : finishWave(state, { present: false }, Date.now());
}

function finishWave(state, { present }, now) {
  // Wave identity is digest.messageIds (survives test/cron mutations of digest.at alone).
  const waveIds = new Set(state.digest.messageIds || []);
  const intentOf = (id) => pending(state.notify).find((i) => i.messageId === id)?.intent
    ?? (state.messages || []).find((m) => m.id === id)?.intent;
  const summaryWave = Boolean(state.digest.summary) || [...waveIds].some((id) => isZen(intentOf(id)));
  const waveDue = (() => {
    const dues = pending(state.notify).filter((i) => waveIds.has(i.messageId)).map((i) => i.dueAt);
    return dues.length ? Math.min(...dues) : state.digest.summary ? state.digest.at : null;
  })();
  // Daily summary before T: mention receive-by messages and clear their obligation (no second ping at T).
  const coverIds = new Set(!summaryWave ? [] : pending(state.notify)
    .filter((i) => isReceiveBy(i.intent) && !waveIds.has(i.messageId) && (waveDue == null || i.dueAt > waveDue)).map((i) => i.messageId));
  let notify = patchQueue(state.notify, waveIds, 'notified', 'notified');
  notify = patchQueue(notify, coverIds, 'satisfied', 'summary');
  const reveal = new Set((state.messages || []).filter((m) => waveIds.has(m.id) && !m.visible).map((m) => m.id));
  const messages = revealIds(state.messages, reveal).map((m) => (waveIds.has(m.id) || coverIds.has(m.id) ? { ...m, releaseAt: null } : m));
  // Notification body: this wave + any receive-by the summary covers.
  const toPresent = (state.messages || []).filter((m) => waveIds.has(m.id) || coverIds.has(m.id));
  const rolled = holdDigest({ ...state, messages, notify, digest: null }, now);
  const digest = rolled.state.digest ?? { at: state.digest.at, messageIds: toPresent.map((m) => m.id), presented: true };
  const plan = toPresent.length ? digestPlan(toPresent, summaryWave) : summaryWave ? emptySummaryPlan(state.digest.at) : null;
  const effects = present && plan ? [{ type: 'present', plan }] : [];
  return { state: { ...rolled.state, digest }, effects };
}
