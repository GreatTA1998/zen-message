import { normalizeCode } from '../people.js';

/** THE notification rule. First match wins: 1) the recipient's override for this sender → push now, loud;
 *  2) Focus OFF → push now; Focus ON → urgent now, zen at the summary, scheduled at T; 3) default Focus ON.
 *  Invariant: with override 'all' the answer never depends on `mode`. */
export const OVERRIDE_ALL = 'all';
export const OVERRIDE_DEFAULT = 'default';
export const isUrgent = (intent) => intent === 'realtime' || intent === 'urgent';
export const isReceiveByIntent = (intent) => intent === 'receiveBy' || intent === 'scheduled';
const isFocused = (mode) => mode !== 'relaxed';

/** Migration-safe read of one contact entry's override, whatever shape older builds wrote. */
export function readOverride(contact) {
  if (!contact || typeof contact !== 'object') return OVERRIDE_DEFAULT;
  const v = contact.notify ?? contact.override ?? contact.notifyAll;
  return v === true || v === 'true' || v === 1 || v === OVERRIDE_ALL ? OVERRIDE_ALL : OVERRIDE_DEFAULT;
}

/** Normalized ids of the senders this user wants every message from. */
export const overridesOf = (user) =>
  new Set((user?.contacts || []).filter((c) => readOverride(c) === OVERRIDE_ALL).map((c) => normalizeCode(c.id)));

export const overrideFor = (user, senderId) =>
  overridesOf(user).has(normalizeCode(senderId)) ? OVERRIDE_ALL : OVERRIDE_DEFAULT;

/** → { path: 'immediate' | 'digest', loud, rule } */
export function effectiveDelivery({ override = OVERRIDE_DEFAULT, mode, intent }) {
  if (override === OVERRIDE_ALL) return { path: 'immediate', loud: true, rule: 'override' };
  if (!isFocused(mode)) return { path: 'immediate', loud: false, rule: 'focus-off' };
  if (isUrgent(intent)) return { path: 'immediate', loud: false, rule: 'urgent' };
  return { path: 'digest', loud: false, rule: isReceiveByIntent(intent) ? 'receiveBy' : 'summary' };
}

/** Avatar star: red = override, gold = Focus OFF ("open"), none otherwise or while a request is pending. */
export function starKind({ mode, override = false, pending = false }) {
  if (pending) return null;
  if (override) return 'override';
  return isFocused(mode) ? null : 'open';
}
export const starColor = (kind) => (kind === 'override' ? '#b3261e' : kind === 'open' ? '#c9a227' : null);
