import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createForegroundUpdateChecker } from './updateNotice';
import { isExternalFlowActive } from './externalFlow.js';
import { AUTO_RELOAD_KEY, autoReload, createBackgroundTracker, currentPlace, pendingUpdateId, shouldAutoReloadOnForeground } from './silentUpdate';

/**
 * Invisible update flow. Updates download silently (native check on launch, throttled check on foreground).
 * A downloaded update applies on the next cold start, or on every return to the foreground except from a
 * system flow the app launched itself, at most once per update id. Nothing is shown and nothing ever waits.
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
      const { returned, externalFlowActive } = tracker.change(next);
      if (!returned) return;
      void (async () => {
        try {
          const state = latest.current || {};
          const lastAutoReloadId = await AsyncStorage.getItem(AUTO_RELOAD_KEY).catch(() => null);
          if (!reloading && shouldAutoReloadOnForeground({ returned, externalFlowActive: externalFlowActive || isExternalFlowActive(), pendingId: state.pendingId, lastAutoReloadId, platform: Platform.OS })) {
            reloading = true;
            const started = await autoReload(Updates, { pendingId: state.pendingId, storage: AsyncStorage, snapshot: currentPlace(), canReload: () => !isExternalFlowActive() });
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
