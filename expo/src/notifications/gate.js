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

/** Trust the gate only if written in the same commit as the state doc (same `rev`); otherwise tick
 *  and force-rewrite it. → { skip, force, reason } */
export function gateVerdict({ hasState, gate, stateRev }, now) {
  if (!hasState) return { skip: !gate, force: false, reason: 'no-state' };
  if (!gate) return { skip: false, force: true, reason: 'missing' };
  if (!stateRev || stateRev !== gate.rev) return { skip: false, force: true, reason: 'stale' };
  return { skip: gate.nextDueAt === null || now < gate.nextDueAt, force: false, reason: 'fresh' };
}
