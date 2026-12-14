import { pushMessage } from '../expoPush.js';

/** Where effects go: `pendingEffects` (run by the phone on open, removed only when acked) and
 *  `pushOutbox` (pushes owed, removed only when Expo accepts or the token is dead). Pure; see docs. */
export const OUTBOX_RETRY_AFTER_MS = 90 * 1000;
const OUTBOX_CAP = 100, OUTBOX_MAX_ATTEMPTS = 8, PENDING_CAP = 50;

const isDigestEffect = (e) => e?.type === 'schedule-digest' || e?.type === 'cancel-digest';
const effectKey = (e) => (e?.type === 'present' ? `present:${e.plan?.data?.messageIds?.[0] ?? ''}:${e.plan?.data?.kind ?? ''}` : JSON.stringify(e));
const outboxId = (plan) => `${plan.data?.kind === 'digest' ? 'digest' : 'msg'}-${plan.data?.messageIds?.[0] ?? plan.data?.at ?? ''}`;
const retryAt = (entry) => Math.max(entry.createdAt || 0, entry.lastTriedAt || 0) + OUTBOX_RETRY_AFTER_MS;

/** The newest digest instruction supersedes older ones; presents accumulate (deduped). */
export function mergeEffects(pending, incoming) {
  let out = Array.isArray(pending) ? [...pending] : [];
  for (const e of incoming || []) {
    if (isDigestEffect(e)) out = out.filter((x) => !isDigestEffect(x));
    out = out.filter((x) => effectKey(x) !== effectKey(e));
    out.push(e);
  }
  return out.slice(-PENDING_CAP);
}

/** Owed pushes for the effects' presents. → { user, added } */
export function enqueuePushes(user, effects, now) {
  if (!user.pushToken) return { user, added: [] };
  const box = Array.isArray(user.pushOutbox) ? [...user.pushOutbox] : [];
  const added = [];
  for (const e of effects || []) {
    if (e?.type !== 'present' || !e.plan) continue;
    const id = outboxId(e.plan);
    if (box.some((x) => x.id === id)) continue;
    const entry = { id, plan: e.plan, createdAt: now, attempts: 0 };
    box.push(entry);
    added.push(entry);
  }
  return added.length ? { user: { ...user, pushOutbox: box.slice(-OUTBOX_CAP) }, added } : { user, added };
}

/** Route effects: device instructions to pendingEffects (presents too if there is no token), presents to the outbox. */
export function queueEffects(user, effects, now) {
  const forDevice = user.pushToken ? effects.filter((e) => e.type !== 'present') : effects;
  return enqueuePushes({ ...user, pendingEffects: mergeEffects(user.pendingEffects, forDevice) }, effects, now);
}

/** The phone ran `body.effects` (old builds send none → it ran all of them) and maybe armed the local
 *  notice. "Armed" is trusted only for the exact digest moment it names (old builds send no armedAt). */
export function ackEffects(user, body) {
  const armedAt = Number(body?.armedAt);
  const armed = body?.armedDigest && Number.isFinite(armedAt) && user.digest && !user.digest.presented && user.digest.at === armedAt;
  const done = Array.isArray(body?.effects) ? new Set(body.effects.map(effectKey)) : null;
  return {
    ...user,
    ...(armed ? { digest: { ...user.digest, platformScheduled: true } } : {}),
    pendingEffects: done ? (user.pendingEffects || []).filter((e) => !done.has(effectKey(e))) : [],
  };
}

/** Wire messages for outbox entries, always addressed to the user's CURRENT token. */
export const outboxMessages = (user, entries) =>
  user?.pushToken ? entries.map((x) => ({ outboxId: x.id, userId: user.id, message: pushMessage(user.pushToken, x.plan) })) : [];

/** Entries the scheduler should (re)send: past the retry window, so the committing client sends first. */
export const staleOutbox = (state, now) =>
  Object.values(state.users || {}).flatMap((user) => outboxMessages(user, (user.pushOutbox || []).filter((x) => now >= retryAt(x))));

/** Earliest outbox retry for a user, or null. */
export const nextRetryAt = (user) => (user?.pushToken && user.pushOutbox?.length ? Math.min(...user.pushOutbox.map(retryAt)) : null);

/** Apply Expo results to one user: ok → drop; DeviceNotRegistered → drop token + show in-app;
 *  transient → attempts+1 (give up after the cap → show in-app). → new user, or the same object if untouched. */
export function applyPushOutcome(user, results, now) {
  let next = user;
  for (const r of results) {
    const entry = (next.pushOutbox || []).find((x) => x.id === r.outboxId);
    if (!entry) continue;
    const rest = next.pushOutbox.filter((x) => x.id !== r.outboxId);
    const attempts = (entry.attempts || 0) + 1;
    if (r.status === 'ok') next = { ...next, pushOutbox: rest };
    else if (r.status === 'unregistered' || attempts >= OUTBOX_MAX_ATTEMPTS) {
      const token = r.status === 'unregistered' && next.pushToken === r.to ? null : next.pushToken;
      next = { ...next, pushToken: token, pushOutbox: rest, pendingEffects: mergeEffects(next.pendingEffects, [{ type: 'present', plan: entry.plan }]) };
    } else next = { ...next, pushOutbox: next.pushOutbox.map((x) => (x.id === r.outboxId ? { ...x, attempts, lastTriedAt: now } : x)) };
  }
  return next;
}
