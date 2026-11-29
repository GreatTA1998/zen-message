import { effectiveDelivery } from './policy.js';
import { dailyClock, nextDaily, scheduledChoices } from './time.js';

/** One recipient's notification state machine: (state, input, now) → { state, effects }, no I/O.
 *  Effects: present (push now) | schedule-digest (arm local notice) | cancel-digest.
 *  Invariant: `digest` is the EARLIEST held moment (null when nothing is held), released once. */
const NONE = (state) => ({ state, effects: [] });
const isWaitingIntent = (intent) => intent === 'anytime' || intent === 'scheduled' || intent === 'timely';
export const heldMessages = (messages) => messages.filter((m) => isWaitingIntent(m.intent) && !m.visible);
export const revealIds = (messages, ids) => messages.map((m) => (ids.has(m.id) ? { ...m, visible: true, releaseAt: null } : m));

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

/** Recompute `digest` from the held messages (keeps the phone's "armed" flag if the moment is unchanged). */
export function holdDigest(state) {
  const held = heldMessages(state.messages).filter((m) => typeof m.releaseAt === 'number');
  if (!held.length) return { state: { ...state, digest: null }, effects: state.digest ? [{ type: 'cancel-digest' }] : [] };
  const at = Math.min(...held.map((m) => m.releaseAt)), plan = digestPlan(held.filter((m) => m.releaseAt === at));
  const digest = { at, messageIds: plan.data.messageIds, presented: false };
  if (state.digest?.at === at && state.digest.platformScheduled) digest.platformScheduled = true;
  return { state: { ...state, digest }, effects: [{ type: 'schedule-digest', at, plan }] };
}

/** A new incoming message: apply THE rule, then show+push now or hold for its moment. */
export function receive(state, message, { override, now, offsetMinutes, releaseAt }) {
  const policy = effectiveDelivery({ override, mode: state.mode, intent: message.intent });
  const stamped = { ...message, rule: policy.rule }; // lets reconcile tell old-build messages apart
  if (policy.path === 'immediate') {
    const shown = { ...stamped, visible: true };
    return { state: { ...state, messages: [...state.messages, shown] }, effects: [{ type: 'present', plan: immediatePlan(shown, policy.loud) }] };
  }
  const clock = dailyClock(state);
  const at = message.intent === 'anytime'
    ? nextDaily(new Date(now), clock.hour, clock.minute, offsetMinutes).getTime()
    : typeof releaseAt === 'number' && Number.isFinite(releaseAt) && releaseAt > now ? releaseAt : scheduledChoices(new Date(now), offsetMinutes)[0].getTime();
  return holdDigest({ ...state, messages: [...state.messages, { ...stamped, releaseAt: at }] });
}

/** Focus OFF reveals everything held (no push: they are visible in the app right away). */
export function setMode(state, mode) {
  if ((mode !== 'relaxed' && mode !== 'batched') || mode === state.mode) return NONE(state);
  if (mode === 'batched') return NONE({ ...state, mode });
  const ids = new Set(heldMessages(state.messages).map((m) => m.id));
  return { state: { ...state, mode, messages: revealIds(state.messages, ids), digest: null }, effects: state.digest ? [{ type: 'cancel-digest' }] : [] };
}

export function setSchedule(state, hour, minute, now, offsetMinutes) {
  const clock = dailyClock(state), next = dailyClock({ dayHour: hour, dayMinute: minute });
  if (next.hour === clock.hour && next.minute === clock.minute) return NONE(state);
  const at = nextDaily(new Date(now), next.hour, next.minute, offsetMinutes).getTime();
  const messages = state.messages.map((m) => (m.intent === 'anytime' && !m.visible ? { ...m, releaseAt: at } : m));
  return holdDigest({ ...state, dayHour: next.hour, dayMinute: next.minute, messages });
}

/** Zone changed: re-anchor held zen messages to the first summary time after they arrived. Idempotent. */
export function rezone(state, offsetMinutes) {
  const clock = dailyClock(state);
  let changed = false;
  const messages = state.messages.map((m) => {
    if (m.intent !== 'anytime' || m.visible || m.direction === 'out') return m;
    const at = nextDaily(new Date(m.createdAt), clock.hour, clock.minute, offsetMinutes).getTime();
    if (at === m.releaseAt) return m;
    changed = true;
    return { ...m, releaseAt: at };
  });
  return changed ? holdDigest({ ...state, messages }) : NONE(state);
}

/** Release the digest once its moment has come. If the phone armed the local notice for exactly this
 *  moment, reveal only (that notice is the notification); otherwise push the summary. */
export function release(state, now) {
  if (!state.digest || state.digest.presented || now < state.digest.at) return NONE(state);
  return finishDigest(state, state.digest.platformScheduled === true ? [] : null);
}

/** The app was opened on the summary: reveal without any further notification. */
export function shown(state) {
  return !state.digest || state.digest.presented ? NONE(state) : finishDigest(state, []);
}

function finishDigest(state, effects) {
  const ids = new Set(state.digest.messageIds), held = state.messages.filter((m) => ids.has(m.id));
  const rolled = holdDigest({ ...state, messages: revealIds(state.messages, ids), digest: null });
  const digest = rolled.state.digest ?? { at: state.digest.at, messageIds: [...ids], presented: true };
  const push = held.length ? [{ type: 'present', plan: digestPlan(held) }] : [{ type: 'cancel-digest' }];
  return { state: { ...rolled.state, digest }, effects: effects ?? push };
}
