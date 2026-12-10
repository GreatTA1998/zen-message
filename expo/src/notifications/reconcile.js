import { normalizeCode } from '../people.js';
import { effectiveDelivery, isUrgent, OVERRIDE_ALL, OVERRIDE_DEFAULT, overridesOf } from './policy.js';
import { isReceiveByIntent } from './policy.js';
import { clearNotify, heldMessages, immediatePlan, pendingNotifyIds, release } from './schedule.js';
import { nextRetryAt } from './outbox.js';

/** Re-apply THE rule with the recipient's CURRENT settings (beats old sender builds and late overrides):
 *  held but now "push now" → reveal + push once; shown silently by an old build in Focus OFF → push once
 *  (urgent/override ones were already pushed by it → stamp only). Idempotent; skips history before `ruleSince`.
 *  Receive-by rows are already visible; override / Focus OFF still clears their pending notify and pushes once. */
export function reconcile(state, overrides, now) {
  const since = Number.isFinite(state.ruleSince) ? state.ruleSince : now;
  const isOverride = (m) => overrides.has(normalizeCode(m.contactId));
  const rule = (m) => effectiveDelivery({ override: isOverride(m) ? OVERRIDE_ALL : OVERRIDE_DEFAULT, mode: state.mode, intent: m.intent });
  const msgs = state.messages || [];
  const dueHeld = heldMessages(msgs).filter((m) => rule(m).path === 'immediate');
  // Visible receive-by still waiting to ping → treat like held when the rule now says immediate.
  const dueNotify = msgs.filter((m) => m.direction === 'in' && isReceiveByIntent(m.intent) && rule(m).path === 'immediate' && pendingNotifyIds(state).has(m.id));
  const due = [...dueHeld, ...dueNotify.filter((m) => !dueHeld.some((h) => h.id === m.id))];
  const legacy = msgs.filter((m) => m.direction === 'in' && m.visible && !m.rule && (Number(m.createdAt) || 0) >= since);
  if (!due.length && !legacy.length && state.ruleSince === since) return { state, effects: [] };

  const legacyPush = legacy.filter((m) => rule(m).rule === 'focus-off' && !isUrgent(m.intent));
  const dueIds = new Set(due.map((m) => m.id)), legacyIds = new Set(legacy.map((m) => m.id));
  const messages = msgs.map((m) => {
    if (dueIds.has(m.id)) return { ...m, visible: true, releaseAt: null, rule: 'reconciled' };
    return legacyIds.has(m.id) ? { ...m, rule: 'legacy' } : m;
  });
  const base = { ...state, ruleSince: since, messages };
  const rolled = dueIds.size ? clearNotify(base, dueIds, 'override') : { state: base, effects: [] };
  const presents = [...due, ...legacyPush].map((m) => ({ type: 'present', plan: immediatePlan({ ...m, visible: true }, isOverride(m)) }));
  return { state: rolled.state, effects: [...presents, ...rolled.effects] };
}

/** Everything time- or settings-driven for one user: reconcile, then release a due digest. */
export function settle(user, now) {
  const reconciled = reconcile(user, overridesOf(user), now);
  const released = release(reconciled.state, now);
  return { state: released.state, effects: [...reconciled.effects, ...released.effects] };
}

/** True when settle would change anything other than a future digest (the cron must run now). */
export const needsReconcile = (user, now) => reconcile(user, overridesOf(user), now).state !== user;

/** Earliest moment the cron has work (unpresented digest, outbox retry, anything to reconcile = now); null = idle.
 *  Invariant: never LATER than the real first due moment, so the cron never runs late. */
export function nextDueAt(state, now) {
  const times = [];
  for (const user of Object.values(state?.users || {})) {
    if (user?.digest && !user.digest.presented) times.push(Number(user.digest.at));
    if (Array.isArray(user?.messages) && needsReconcile(user, now)) times.push(0);
    times.push(nextRetryAt(user));
  }
  const finite = times.filter(Number.isFinite);
  return finite.length ? Math.min(...finite) : null;
}
