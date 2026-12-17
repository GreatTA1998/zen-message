import { nextRetryAt } from './outbox.js';
import { needsReconcile } from './reconcile.js';

/** Earliest moment the scheduler has work (unpresented digest, outbox retry, anything to reconcile = now);
 *  null = idle. Invariant: never LATER than the real first due moment, so a skip never delays work. */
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
