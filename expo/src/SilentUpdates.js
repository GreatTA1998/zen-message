import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createForegroundUpdateChecker } from './updateNotice';
import { autoReload, createBackgroundTracker, currentPlace, pendingUpdateId, shouldAutoReloadOnForeground } from './silentUpdate';

/**
 * Invisible update flow. Updates download silently (native check on launch, throttled check on foreground).
 * A downloaded update applies on the next cold start, or when the app returns after 30+ seconds away,
 * at most once per update id. Nothing is shown and nothing ever waits.
 */
export function SilentUpdates() {
  const u = Updates.useUpdates();
  const latest = useRef(null);
  latest.current = {
    isChecking: u.isChecking, isDownloading: u.isDownloading, isRestarting: u.isRestarting,
    pendingId: pendingUpdateId(u),
  };

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const check = createForegroundUpdateChecker(Updates);
    const tracker = createBackgroundTracker();
    let reloading = false;
    const subscription = AppState.addEventListener('change', (next) => {
      const { returned, backgroundMs } = tracker.change(next);
      if (!returned) return;
      void (async () => {
        try {
          const state = latest.current || {};
          const lastAutoReloadId = await AsyncStorage.getItem('zen-message.auto-reloaded-update').catch(() => null);
          if (!reloading && shouldAutoReloadOnForeground({ returned, backgroundMs, pendingId: state.pendingId, lastAutoReloadId, platform: Platform.OS })) {
            reloading = true;
            const started = await autoReload(Updates, { pendingId: state.pendingId, storage: AsyncStorage, snapshot: currentPlace() });
            if (started) return;
            reloading = false;
          }
        } catch { /* never block the app */ }
        void check(latest.current || {});
      })();
    });
    return () => subscription.remove();
  }, []);

  return null;
}
