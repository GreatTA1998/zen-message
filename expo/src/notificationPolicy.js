import { normalizeCode } from './people.js';

/**
 * THE notification rule. Every path (sender phone, server cron, reconcile of held messages, avatar
 * stars, settings UI) calls this and nothing else. Precedence, top wins:
 *
 *   1. Per-person override set by the RECIPIENT ("Get all notifications" for that sender) → push now, loud.
 *   2. Recipient's global setting:
 *        Focus OFF ("notified by any message")  → push now.
 *        Focus ON  ("receiving summary at …")   → timely (stored as 'realtime'): push now; zen: daily summary; scheduled: sender's time.
 *   3. Default (no data): Focus ON, no override.
 *
 * The global toggle is an INPUT here, never a writer of overrides: nothing that changes `mode` touches
 * contacts, and an override of 'all' makes `mode` irrelevant (rule 1 returns before rule 2 is read).
 */
export const OVERRIDE_ALL = 'all';
export const OVERRIDE_DEFAULT = 'default';

/** Migration-safe read of one contact entry's override, whatever shape older builds wrote. */
export function readOverride(contact) {
  if (!contact || typeof contact !== 'object') return OVERRIDE_DEFAULT;
  const v = contact.notify ?? contact.override ?? contact.notifyAll;
  if (v === true || v === 'true' || v === 1 || v === OVERRIDE_ALL) return OVERRIDE_ALL;
  return OVERRIDE_DEFAULT; // false / missing / unknown future values → fall through to the global setting
}

/** The recipient's override for one sender (ids compared normalized: stored ids may differ in case/space). */
export function overrideFor(recipient, senderId) {
  const want = normalizeCode(senderId);
  if (!want) return OVERRIDE_DEFAULT;
  const hit = (recipient?.contacts || []).find((c) => normalizeCode(c?.id) === want);
  return readOverride(hit);
}

export const isFocused = (mode) => mode !== 'relaxed';

export function effectiveDelivery({ override = OVERRIDE_DEFAULT, mode, intent }) {
  if (override === OVERRIDE_ALL) return { path: 'immediate', push: true, loud: true, digest: false, visible: true, rule: 'override' };
  if (!isFocused(mode)) return { path: 'immediate', push: true, loud: false, digest: false, visible: true, rule: 'focus-off' };
  if (intent === 'realtime' || intent === 'urgent') return { path: 'immediate', push: true, loud: false, digest: false, visible: true, rule: 'urgent' };
  return { path: 'digest', push: false, loud: false, digest: true, visible: false, rule: intent === 'scheduled' ? 'scheduled' : 'summary' };
}

/** Back-compat wrapper (old call sites pass notifyAll boolean) + avatar star. */
export function notificationPolicy({ intent, mode, notifyAll = false, override, pending = false }) {
  const o = override ?? (readOverride({ notifyAll }));
  const d = effectiveDelivery({ override: o, mode, intent });
  const starKind = pending ? null : o === OVERRIDE_ALL ? 'override' : isFocused(mode) ? null : 'open';
  return { ...d, starKind };
}

export function starColor(starKind) {
  return starKind === 'override' ? '#b3261e' : starKind === 'open' ? '#c9a227' : null;
}
