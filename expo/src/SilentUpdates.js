import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createForegroundUpdateChecker, FOREGROUND_UPDATE_CHECK_MS } from './updateNotice';
import { Snackbar } from './Snackbar';
import { SNACKBAR_TIMING } from './snackbarTiming.js';
import { isExternalFlowActive } from './externalFlow.js';
import {
  AUTO_RELOAD_KEY, autoReload, claimUpdatedNotice, createBackgroundTracker, currentPlace, currentUpdateBlockers,
  isUpdatePromptVisible, pendingUpdateId, setUpdatePromptVisible, shouldAutoReloadOnForeground, shouldShowUpdatePrompt, subscribeUpdatePrompt,
} from './silentUpdate';

/**
 * Updates download on launch and on foreground returns. A downloaded update offers an immediate restart
 * and applies automatically on the next foreground return when there is no draft or open picker or menu.
 */
export function SilentUpdates() {
  return Platform.OS === 'web' ? null : <NativeSilentUpdates />;
}

function NativeSilentUpdates() {
  const u = Updates.useUpdates();
  const pendingId = pendingUpdateId(u);
  const [dismissedId, setDismissedId] = useState(null);
  const [restarting, setRestarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const reloading = useRef(false);
  const latest = useRef(null);
  latest.current = {
    isChecking: u.isChecking, isDownloading: u.isDownloading, isRestarting: u.isRestarting,
    pendingId,
  };

  useEffect(() => {
    const check = createForegroundUpdateChecker(Updates);
    const tracker = createBackgroundTracker();
    let appState = AppState.currentState || 'active';
    const subscription = AppState.addEventListener('change', (next) => {
      appState = next;
      const { returned, externalFlowActive } = tracker.change(next);
      if (!returned) return;
      const checkNow = () => { void check(latest.current || {}, { immediate: true }); };
      if (!latest.current?.pendingId) { checkNow(); return; }
      void (async () => {
        try {
          const lastAutoReloadId = await AsyncStorage.getItem(AUTO_RELOAD_KEY).catch(() => null);
          const state = latest.current || {};
          const safe = () => appState === 'active' && !isExternalFlowActive();
          if (!reloading.current && safe() && shouldAutoReloadOnForeground({
            returned,
            externalFlowActive: externalFlowActive || isExternalFlowActive(),
            ...currentUpdateBlockers(),
            pendingId: state.pendingId,
            lastAutoReloadId,
            platform: Platform.OS,
          })) {
            reloading.current = true;
            const started = await autoReload(Updates, {
              pendingId: state.pendingId,
              storage: AsyncStorage,
              snapshot: currentPlace(),
              canReload: () => {
                const blockers = currentUpdateBlockers();
                return safe() && !blockers.hasDraft && !blockers.overlayOpen && latest.current?.pendingId === state.pendingId;
              },
            });
            if (started) return;
            reloading.current = false;
          }
        } catch { reloading.current = false; /* never block the app */ }
        checkNow();
      })();
    });
    // Keep the downloaded-update state current even while the app stays open for a long time.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !reloading.current) void check(latest.current || {});
    }, FOREGROUND_UPDATE_CHECK_MS);
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  const visible = shouldShowUpdatePrompt({ pendingId, dismissedId, platform: Platform.OS });
  const downloading = Platform.OS !== 'web' && Boolean(u.isDownloading) && !pendingId && !u.isRestarting;
  const [downloadDelayed, setDownloadDelayed] = useState(false);
  const [downloadDismissed, setDownloadDismissed] = useState(false);
  useEffect(() => {
    if (!downloading) return undefined;
    const timer = setTimeout(() => setDownloadDelayed(true), SNACKBAR_TIMING.downloadDelayMs);
    return () => {
      clearTimeout(timer);
      setDownloadDelayed(false);
      setDownloadDismissed(false);
    };
  }, [downloading]);
  const showDownload = downloading && downloadDelayed && !downloadDismissed;
  const anyVisible = visible || showDownload;
  useEffect(() => {
    setUpdatePromptVisible(anyVisible);
    return () => setUpdatePromptVisible(false);
  }, [anyVisible]);

  useEffect(() => { setFailed(false); }, [pendingId]);

  const restart = async () => {
    if (!pendingId || reloading.current) return;
    reloading.current = true;
    setRestarting(true);
    setFailed(false);
    const started = await autoReload(Updates, { pendingId, storage: AsyncStorage, snapshot: currentPlace(), manual: true }).catch(() => false);
    if (!started) {
      reloading.current = false;
      setRestarting(false);
      setFailed(true);
    }
  };

  return (
    <Snackbar
      testID="update-ready-notice"
      text={visible ? (failed ? "Couldn't restart, try again" : 'New version ready') : showDownload ? 'Checking for updates…' : ''}
      durationMs={null}
      showSpinner={showDownload}
      action={showDownload ? undefined : { label: 'Restart', busyLabel: 'Restarting…', busy: restarting, onPress: restart }}
      onDismiss={() => { if (showDownload) setDownloadDismissed(true); else setDismissedId(pendingId); }}
    />
  );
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
  const [promptVisible, setPromptVisible] = useState(isUpdatePromptVisible);
  useEffect(() => {
    setPromptVisible(isUpdatePromptVisible());
    return subscribeUpdatePrompt(() => setPromptVisible(isUpdatePromptVisible()));
  }, []);
  return <Snackbar testID="updated-notice" text={promptVisible ? '' : (notice?.text ?? '')} durationMs={notice?.durationMs ?? SNACKBAR_TIMING.updateVisibleMs} onDismiss={dismiss} />;
}
