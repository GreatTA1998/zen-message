import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Snackbar } from './Snackbar';
import { APPLIED_UPDATE_KEY, RESTART_HINT, bannerFromNative, updateTitle } from './appUpdate';
import {
  UPDATE_CHECK_TIMEOUT_MS, UPDATE_DOWNLOAD_STALL_MS, UPDATE_DISMISS_MS,
  createForegroundUpdateChecker, dismissNotice, isNoticeDismissed, noticeOnForeground,
} from './updateNotice';

/** Observes native updates. A downloaded update applies on the next cold launch or when the user taps Restart. */
export function UpdateBanner() {
  const u = Updates.useUpdates(), cr = u.currentlyRunning, id = cr?.updateId ?? Updates.updateId;
  const [seen, setSeen] = useState(undefined), [dismissed, setDismissed] = useState(null), [restarting, setRestarting] = useState(false);
  const [restartTimedOut, setRestartTimedOut] = useState(false);
  const [expired, setExpired] = useState(null), [fetched, setFetched] = useState(null);
  const [downloadSlow, setDownloadSlow] = useState(false);
  const restartLock = useRef(false), restartTimer = useRef(null);
  const nativePending = Boolean(u.isUpdatePending);
  const pending = nativePending || Boolean(fetched);
  const pendingManifest = (u.downloadedUpdate || u.availableUpdate)?.manifest || fetched?.manifest;
  const pendingKey = String(u.downloadedUpdate?.updateId || fetched?.manifest?.id || 'rollback');
  const phase = pending ? 'pending' : u.isDownloading ? 'downloading' : u.isChecking ? 'checking' : null;

  const banner = bannerFromNative({
    // A slow or failed storage read must not hide a downloaded update.
    updateId: id, isEmbeddedLaunch: cr?.isEmbeddedLaunch ?? Updates.isEmbeddedLaunch,
    lastSeenId: seen === undefined ? id : seen,
    isChecking: u.isChecking && expired !== 'checking',
    isDownloading: u.isDownloading && expired !== 'downloading',
    isUpdatePending: pending,
    downloadProgress: u.downloadProgress,
    title: (u.isDownloading || pending) ? updateTitle(pendingManifest) : (updateTitle(cr?.manifest) || String(Constants.expoConfig?.extra?.updateTitle || '').trim()),
  });
  const hide = isNoticeDismissed(dismissed, banner, pendingKey);

  const latest = useRef(null);
  latest.current = {
    isChecking: u.isChecking, isDownloading: u.isDownloading,
    isRestarting: restarting || u.isRestarting,
    timedOut: expired === 'checking' || expired === 'downloading',
    pendingId: pending ? pendingKey : null,
  };

  useEffect(() => {
    let ok = true;
    const timer = setTimeout(() => { if (ok) setSeen((v) => v === undefined ? null : v); }, UPDATE_CHECK_TIMEOUT_MS);
    try {
      AsyncStorage.getItem(APPLIED_UPDATE_KEY)
        .then((v) => { if (ok) setSeen(v); })
        .catch(() => { if (ok) setSeen(null); })
        .finally(() => clearTimeout(timer));
    } catch {
      clearTimeout(timer);
      setSeen(null);
    }
    return () => { ok = false; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    setExpired(null);
    setDownloadSlow(false);
    if (phase !== 'checking' && phase !== 'downloading') return undefined;
    const timer = setTimeout(() => {
      if (phase === 'checking') setExpired('checking');
      else setDownloadSlow(true);
    }, UPDATE_CHECK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'downloading') return undefined;
    const timer = setTimeout(() => setExpired('downloading'), UPDATE_DOWNLOAD_STALL_MS);
    return () => clearTimeout(timer);
  }, [phase, u.downloadProgress]);

  useEffect(() => {
    setDismissed((d) => d && d.kind !== phase ? null : d);
  }, [phase]);

  useEffect(() => {
    if (dismissed?.kind !== 'pending') return undefined;
    const timer = setTimeout(() => setDismissed(null), UPDATE_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [dismissed]);

  useEffect(() => {
    const check = createForegroundUpdateChecker(Updates, { onPending: setFetched });
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      const returned = next === 'active' && previous !== 'active';
      previous = next;
      if (!returned) return;
      setDismissed(noticeOnForeground);
      if (Platform.OS !== 'web') void check(latest.current);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => () => clearTimeout(restartTimer.current), []);

  const restart = async () => {
    if (restartLock.current) return;
    restartLock.current = true;
    setRestarting(true);
    setRestartTimedOut(false);
    const recover = () => {
      clearTimeout(restartTimer.current);
      restartLock.current = false;
      setRestarting(false);
    };
    restartTimer.current = setTimeout(() => {
      recover();
      setRestartTimedOut(true);
    }, UPDATE_CHECK_TIMEOUT_MS);
    try {
      await Updates.reloadAsync();
    } catch {
      recover();
    }
  };
  if (!banner || hide) return null;
  const tappable = banner.action === 'restart';
  const dismiss = () => {
    if (banner.kind === 'applied' && id) {
      setSeen(id);
      try { Promise.resolve(AsyncStorage.setItem(APPLIED_UPDATE_KEY, id)).catch(() => {}); } catch { /* keep using the app */ }
      return;
    }
    setDismissed(dismissNotice(banner, pendingKey));
  };
  return (
    <Snackbar testID="app-update-notice" reserveSpace
      text={tappable && restartTimedOut ? 'Reopen the app to update' : banner.text}
      durationMs={banner.ms} showSpinner={banner.spin}
      action={tappable ? { label: 'Restart', busyLabel: 'Restarting…', busy: restarting, onPress: restart, accessibilityHint: RESTART_HINT }
        : banner.kind === 'downloading' && downloadSlow ? { label: 'Continue', onPress: dismiss } : undefined}
      onDismiss={dismiss} />
  );
}
