import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { firestoreDb } from './firebase';

export const RECONNECT_THROTTLE_MS = 2000;

/**
 * Serialized Firestore reconnect: disableNetwork then enableNetwork drops a stale (e.g. iOS-backgrounded long-poll)
 * connection, and every listener re-syncs from the server right away.
 * - Concurrent calls share the in-flight run (coalesced).
 * - A call within throttleMs of the last finished run is skipped.
 * - enableNetwork always runs, even when disableNetwork throws, so the client is never left offline.
 * - Never rejects.
 */
export function createReconnector({ getDb, disable, enable, now = () => Date.now(), throttleMs = RECONNECT_THROTTLE_MS }) {
  let inFlight = null, lastDone = -Infinity;
  const cycle = async () => {
    const db = getDb();
    if (!db) return false;
    try {
      await disable(db);
    } catch (e) {
      console.warn('[firestore] disableNetwork', e?.code || e?.message);
    } finally {
      try { await enable(db); } catch (e) {
        console.warn('[firestore] enableNetwork', e?.code || e?.message);
        try { await enable(db); } catch { /* give up quietly; SDK reconnects on its own */ }
      }
    }
    return true;
  };
  return function reconnect() {
    if (inFlight) return inFlight;
    if (now() - lastDone < throttleMs) return Promise.resolve(false);
    inFlight = cycle().catch(() => false).then((ran) => {
      inFlight = null;
      if (ran) lastDone = now();
      return ran;
    });
    return inFlight;
  };
}

const reconnect = createReconnector({ getDb: () => firestoreDb(), disable: disableNetwork, enable: enableNetwork });

/** Drop any stale Firestore connection and resync all listeners. Safe on native and web; never throws. */
export const reconnectFirestore = () => reconnect();

/** True only for a real return to the foreground (background/inactive to active), never on cold start. */
export const isForegroundReturn = (prev, next) => next === 'active' && (prev === 'background' || prev === 'inactive');

/** AppState wiring: reconnects when the app comes back from background/inactive. Returns the unsubscribe. */
export function watchForegroundReconnect(appState, run = reconnectFirestore) {
  let prev = appState.currentState;
  const sub = appState.addEventListener('change', (next) => {
    if (isForegroundReturn(prev, next)) run();
    prev = next;
  });
  return () => sub?.remove?.();
}

/**
 * Push-notification tap wiring: reconnects when the user taps a notification. A tap that cold-launches the app
 * starts fresh listeners, so the stored last response is deliberately not replayed. Returns the unsubscribe.
 */
export function watchNotificationOpenReconnect(notifications, run = reconnectFirestore) {
  let sub = null;
  try {
    sub = notifications.addNotificationResponseReceivedListener(() => { run(); });
  } catch { /* web / unsupported */ }
  return () => sub?.remove?.();
}
