/**
 * Single source of truth: Focus (mode≠relaxed) × notifyAll × intent → visibility / push / digest / star.
 *
 *  Focus OFF ("notified by any message")  → every message pushes immediately.
 *  Focus ON  ("receiving summary at …")   → urgent pushes now; zen waits for the daily summary;
 *                                           scheduled waits for the sender-chosen time.
 *  notifyAll on the sender's contact       → always immediate, loud (overrides Focus).
 */
export function notificationPolicy({ intent, mode, notifyAll = false, pending = false }) {
  const focused = mode !== 'relaxed';
  const override = notifyAll === true;
  const urgent = intent === 'realtime' || intent === 'urgent';
  const starKind = pending ? null : override ? 'override' : focused ? null : 'open';
  if (urgent || override || !focused) return { visible: true, push: true, loud: override, digest: false, path: 'immediate', starKind };
  return { visible: false, push: false, loud: false, digest: true, path: 'digest', starKind };
}

export function starColor(starKind) {
  return starKind === 'override' ? '#b3261e' : starKind === 'open' ? '#c9a227' : null;
}
