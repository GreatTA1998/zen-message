import { effectiveDelivery, isReceiveByIntent } from './policy.js';
import { dailyClock, nextDaily, scheduledChoices } from './time.js';

/** One recipient's notification state machine: (state, input, now) → { state, effects }, no I/O.
 *  Effects: present | schedule-digest | cancel-digest. `notify` is the deferred-notify source of truth; `digest` is the next wave. */
const NONE = (state) => ({ state, effects: [] });
const isZen = (intent) => intent === 'anytime';
export const isReceiveBy = isReceiveByIntent;
const isWaitingIntent = (intent) => isZen(intent) || isReceiveBy(intent) || intent === 'timely';
export const heldMessages = (messages) => messages.filter((m) => isWaitingIntent(m.intent) && !m.visible);
export const revealIds = (messages, ids) => messages.map((m) => (ids.has(m.id) ? { ...m, visible: true, releaseAt: null } : m));
const pending = (queue) => (queue || []).filter((i) => i && i.status === 'pending' && typeof i.dueAt === 'number');
export const pendingNotifyIds = (state) => new Set(pending(state?.notify).map((i) => i.messageId));
const patchQueue = (queue, ids, status, reason) => (queue || []).map((i) => (ids.has(i.messageId) && i.status === 'pending' ? { ...i, status, reason } : i));

const noticeText = (m) => m.body || (m.sticker ? 'Drawing' : m.photo ? 'Photo' : '');
export function immediatePlan(message, loud = false) {
  const quiet = !loud && message.intent === 'timely';
  return { title: message.contactName, body: noticeText(message), quiet, data: { kind: quiet ? 'timely' : 'realtime', quiet, messageIds: [message.id] } };
}
export function digestPlan(messages) {
  const ordered = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const names = [...new Set(ordered.map((m) => m.contactName))];
  const who = names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
  const body = ordered.length === 1 ? `${ordered[0].contactName}: ${noticeText(ordered[0])}` : `${ordered.length} messages · ${who}`;
  return { title: 'Zen Message', body, quiet: false, data: { kind: 'digest', quiet: false, messageIds: ordered.map((m) => m.id) } };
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

/** Next notify wave from pending items (keeps local-arm flag when the moment is unchanged). */
export function holdDigest(state) {
  const base = ensureNotify(state);
  const items = pending(base.notify);
  if (!items.length) return { state: { ...base, digest: null }, effects: base.digest ? [{ type: 'cancel-digest' }] : [] };
  const at = Math.min(...items.map((i) => i.dueAt));
  const ids = items.filter((i) => i.dueAt === at).map((i) => i.messageId);
  const msgs = (base.messages || []).filter((m) => ids.includes(m.id));
  const plan = digestPlan(msgs.length ? msgs : ids.map((id) => ({ id, contactName: 'Zen', body: '', createdAt: 0 })));
  const digest = { at, messageIds: plan.data.messageIds, presented: false };
  if (base.digest?.at === at && base.digest.platformScheduled) digest.platformScheduled = true;
  return { state: { ...base, digest }, effects: [{ type: 'schedule-digest', at, plan }] };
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
  const summaryAt = nextDaily(new Date(now), clock.hour, clock.minute, offsetMinutes).getTime();
  const deadline = typeof releaseAt === 'number' && Number.isFinite(releaseAt) && releaseAt > now
    ? releaseAt
    : scheduledChoices(new Date(now), offsetMinutes)[0].getTime();
  const dueAt = isReceiveBy(message.intent) ? deadline : summaryAt;
  const visible = isReceiveBy(message.intent); // receive-by is readable now; only the notify waits
  const item = { messageId: stamped.id, contactId: stamped.contactId, intent: stamped.intent, dueAt, status: 'pending' };
  return holdDigest({
    ...state,
    messages: [...(state.messages || []), { ...stamped, visible, releaseAt: dueAt }],
    notify: [...(state.notify || []), item],
  });
}

/** Focus OFF: reveal held zen, cancel pending notifies (social). */
export function setMode(state, mode) {
  if ((mode !== 'relaxed' && mode !== 'batched') || mode === state.mode) return NONE(state);
  if (mode === 'batched') return NONE({ ...state, mode });
  const ids = new Set(heldMessages(state.messages).map((m) => m.id));
  const pendingIds = new Set(pending(state.notify).map((i) => i.messageId));
  return {
    state: {
      ...state,
      mode,
      messages: revealIds(state.messages, ids),
      notify: patchQueue(state.notify, pendingIds, 'satisfied', 'social'),
      digest: null,
    },
    effects: state.digest ? [{ type: 'cancel-digest' }] : [],
  };
}

export function setSchedule(state, hour, minute, now, offsetMinutes) {
  const clock = dailyClock(state), next = dailyClock({ dayHour: hour, dayMinute: minute });
  if (next.hour === clock.hour && next.minute === clock.minute) return NONE(state);
  const at = nextDaily(new Date(now), next.hour, next.minute, offsetMinutes).getTime();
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
  return holdDigest({ ...state, dayHour: next.hour, dayMinute: next.minute, messages, notify });
}

/** Zone change: re-anchor pending zen to the first summary after they arrived. */
export function rezone(state, offsetMinutes) {
  const clock = dailyClock(state);
  let changed = false;
  const byId = new Map();
  const messages = (state.messages || []).map((m) => {
    if (!isZen(m.intent) || m.visible || m.direction === 'out') return m;
    const at = nextDaily(new Date(m.createdAt), clock.hour, clock.minute, offsetMinutes).getTime();
    if (at === m.releaseAt) return m;
    changed = true;
    byId.set(m.id, at);
    return { ...m, releaseAt: at };
  });
  const notify = (state.notify || []).map((i) => {
    if (i.status !== 'pending' || !isZen(i.intent)) return i;
    const at = byId.get(i.messageId) ?? nextDaily(new Date((state.messages || []).find((m) => m.id === i.messageId)?.createdAt || i.dueAt), clock.hour, clock.minute, offsetMinutes).getTime();
    if (at === i.dueAt) return i;
    changed = true;
    return { ...i, dueAt: at };
  });
  return changed ? holdDigest({ ...state, messages, notify }) : NONE(state);
}

/** Open a thread: receive-by (and any pending for that contact) is already seen → no notify. */
export function seenContact(state, contactId) {
  const id = String(contactId || '');
  if (!id) return NONE(state);
  const ids = new Set(pending(state.notify).filter((i) => i.contactId === id).map((i) => i.messageId));
  if (!ids.size) return NONE(state);
  return holdDigest({ ...state, notify: patchQueue(state.notify, ids, 'satisfied', 'seen') });
}

/** Drop pending notifies for messages that are now pushed immediately (override / Focus OFF reconcile). */
export function clearNotify(state, messageIds, reason = 'override') {
  const ids = messageIds instanceof Set ? messageIds : new Set(messageIds || []);
  if (!ids.size) return holdDigest(state);
  return holdDigest({ ...state, notify: patchQueue(state.notify, ids, 'satisfied', reason) });
}

/** Release the next wave once due. Summary waves also clear later receive-by obligations (satisfied: summary). */
export function release(state, now) {
  if (!state.digest || state.digest.presented || now < state.digest.at) return NONE(state);
  return finishWave(state, { present: state.digest.platformScheduled !== true });
}

/** Local-armed digest opened at its moment: reveal without a second push. */
export function shown(state) {
  return !state.digest || state.digest.presented ? NONE(state) : finishWave(state, { present: false });
}

function finishWave(state, { present }) {
  // Wave identity is digest.messageIds (survives test/cron mutations of digest.at alone).
  const waveIds = new Set(state.digest.messageIds || []);
  const intentOf = (id) => pending(state.notify).find((i) => i.messageId === id)?.intent
    ?? (state.messages || []).find((m) => m.id === id)?.intent;
  const summaryWave = [...waveIds].some((id) => isZen(intentOf(id)));
  const waveDue = (() => {
    const dues = pending(state.notify).filter((i) => waveIds.has(i.messageId)).map((i) => i.dueAt);
    return dues.length ? Math.min(...dues) : null;
  })();
  // Daily summary before T: mention receive-by messages and clear their obligation (no second ping at T).
  const coverIds = new Set(
    summaryWave
      ? pending(state.notify)
        .filter((i) => isReceiveBy(i.intent) && !waveIds.has(i.messageId) && (waveDue == null || i.dueAt > waveDue))
        .map((i) => i.messageId)
      : [],
  );
  let notify = patchQueue(state.notify, waveIds, 'notified', 'notified');
  notify = patchQueue(notify, coverIds, 'satisfied', 'summary');
  const reveal = new Set((state.messages || []).filter((m) => waveIds.has(m.id) && !m.visible).map((m) => m.id));
  const messages = revealIds(state.messages, reveal).map((m) => (
    waveIds.has(m.id) || coverIds.has(m.id) ? { ...m, releaseAt: null } : m
  ));
  // Notification body: this wave + any receive-by the summary covers.
  const toPresent = (state.messages || []).filter((m) => waveIds.has(m.id) || coverIds.has(m.id));
  const rolled = holdDigest({ ...state, messages, notify, digest: null });
  const digest = rolled.state.digest ?? { at: state.digest.at, messageIds: toPresent.map((m) => m.id), presented: true };
  const effects = present && toPresent.length ? [{ type: 'present', plan: digestPlan(toPresent) }] : [];
  return { state: { ...rolled.state, digest }, effects };
}
