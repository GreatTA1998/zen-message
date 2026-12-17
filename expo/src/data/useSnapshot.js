import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';

const EMPTY = { value: undefined, ready: false, error: null };

/** Subscribe to a memoized DocumentReference | Query | null. Cleanup unsubscribes; ref change clears prior value.
 * Listener errors must set ready:true (R19) — ready:false forever leaves BootPhase loading as a blank page. */
export function useSnapshot(ref, map) {
  const [s, set] = useState(EMPTY);
  useEffect(() => {
    set(EMPTY);
    if (!ref) return undefined;
    return onSnapshot(
      ref,
      (snap) => set({ value: map(snap), ready: true, error: null, cached: snap.metadata?.fromCache === true }),
      (error) => set({ value: undefined, ready: true, error }),
    );
  }, [ref]);
  return s;
}
