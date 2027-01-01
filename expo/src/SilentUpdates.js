import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createForegroundUpdateChecker, FOREGROUND_UPDATE_CHECK_MS } from './updateNotice';
import { Snackbar } from './Snackbar';
import { SNACKBAR_TIMING } from './snackbarTiming.js';
import { isExternalFlowActive } from './externalFlow.js';
import { AUTO_RELOAD_KEY, autoReload, claimUpdatedNotice, createBackgroundTracker, currentPlace, pendingUpdateId, shouldAutoReloadOnForeground } from './silentUpdate';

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
          const lastAutoReloadId = await AsyncStorage.getItem(AUTO_RELOAD_KEY).catch(() => null);
          const state = latest.current || {};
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
    // Keep the downloaded-update state current even while the app stays open for a long time.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !reloading) void check(latest.current || {});
    }, FOREGROUND_UPDATE_CHECK_MS);
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  return null;
}

let noticeClaim = null;
let noticeText = '';
// null until first shown; 0 after dismissal or expiry.
let noticeUntil = null;

/** A dismissible notice shown once after a different update starts running. */
export function UpdatedNotice({ ready }) {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!ready || Platform.OS === 'web') return undefined;
    let live = true;
    // Let the first screen render before the notice starts.
    const delay = setTimeout(() => {
      noticeClaim ??= claimUpdatedNotice(Updates, AsyncStorage, Platform.OS, String(Constants.expoConfig?.extra?.updateTitle || '')).then((claimed) => {
        noticeText = claimed || '';
        return claimed;
      });
      void noticeClaim.then(() => {
        if (!live || !noticeText) return;
        if (noticeUntil === null) noticeUntil = Date.now() + SNACKBAR_TIMING.updateVisibleMs;
        const remaining = noticeUntil - Date.now();
        if (remaining <= 0) {
          setNotice(null);
          return;
        }
        setNotice((current) => current ?? { text: noticeText, durationMs: remaining });
      });
    }, 500);
    return () => { live = false; clearTimeout(delay); };
  }, [ready]);
  const dismiss = useCallback(() => { noticeUntil = 0; setNotice(null); }, []);
  return <Snackbar testID="updated-notice" text={notice?.text ?? ''} durationMs={notice?.durationMs ?? SNACKBAR_TIMING.updateVisibleMs} onDismiss={dismiss} respectSafeArea />;
}
