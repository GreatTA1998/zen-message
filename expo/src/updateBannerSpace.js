import { useSyncExternalStore } from 'react';

let height = 0;
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => height;

export function setUpdateBannerHeight(next) {
  if (height === next) return;
  height = next;
  listeners.forEach((fn) => fn());
}

/** Measured height of the global update notice; zero when it is hidden. */
export function useUpdateBannerHeight() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
