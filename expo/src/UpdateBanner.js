import { useCallback, useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Snackbar } from './Snackbar';
import { APPLIED_UPDATE_KEY, UPDATE_NOTICE_MS, bannerFromNative } from './appUpdate';

const idle = { kind: 'idle', text: null, persistent: false, showSpinner: false };

/** Read-only useUpdates observer for native ON_LOAD progress. */
export function UpdateBanner() {
  const { isChecking, isDownloading, isUpdatePending, currentlyRunning } = Updates.useUpdates();
  const [lastSeenId, setLastSeenId] = useState(undefined);
  const [stickyApplied, setStickyApplied] = useState(null);
  const [hiddenKind, setHiddenKind] = useState(null);
  const updateId = currentlyRunning?.updateId ?? Updates.updateId;
  const isEmbeddedLaunch = currentlyRunning?.isEmbeddedLaunch ?? Updates.isEmbeddedLaunch;
  const live = lastSeenId === undefined
    ? idle
    : bannerFromNative({ updateId, isEmbeddedLaunch, lastSeenId, isChecking, isDownloading, isUpdatePending });

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(APPLIED_UPDATE_KEY)
      .then((id) => { if (alive) setLastSeenId(id); })
      .catch(() => { if (alive) setLastSeenId(null); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (live.kind !== 'applied' || stickyApplied || !updateId) return;
    setStickyApplied({ kind: 'applied', text: live.text, persistent: false, showSpinner: false });
    AsyncStorage.setItem(APPLIED_UPDATE_KEY, updateId).then(() => setLastSeenId(updateId)).catch(() => {});
  }, [live.kind, live.text, stickyApplied, updateId]);

  useEffect(() => { setHiddenKind(null); }, [live.kind]);

  const banner = stickyApplied ?? live;
  const text = banner.text && hiddenKind !== banner.kind ? banner.text : null;
  const onDismiss = useCallback(() => setHiddenKind(banner.kind), [banner.kind]);

  return (
    <Snackbar
      testID="app-update-notice"
      text={text}
      onDismiss={onDismiss}
      durationMs={banner.persistent ? null : UPDATE_NOTICE_MS}
      showSpinner={Boolean(text && banner.showSpinner)}
    />
  );
}
