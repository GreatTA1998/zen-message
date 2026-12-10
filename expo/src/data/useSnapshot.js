import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';

/** Subscribe to a memoized DocumentReference | Query | null. Cleanup unsubscribes. */
export function useSnapshot(ref, map) {
  const [s, set] = useState({ value: undefined, ready: false, error: null });
  useEffect(() => {
    if (!ref) return undefined;
    return onSnapshot(
      ref,
      (snap) => set({ value: map(snap), ready: true, error: null }),
      (error) => set((p) => ({ ...p, error })),
    );
  }, [ref]);
  return s;
}
