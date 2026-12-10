import { useEffect, useState } from 'react';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Snackbar } from './Snackbar';
import { APPLIED_UPDATE_KEY, bannerFromNative } from './appUpdate';

/** Read-only useUpdates observer for native ON_LOAD. Persists applied id only on dismiss. */
export function UpdateBanner() {
  const u = Updates.useUpdates();
  const updateId = u.currentlyRunning?.updateId ?? Updates.updateId;
  const [lastSeenId, setLastSeenId] = useState(undefined);
  const [hide, setHide] = useState(false);
  const banner = lastSeenId === undefined ? null : bannerFromNative({
    updateId,
    isEmbeddedLaunch: u.currentlyRunning?.isEmbeddedLaunch ?? Updates.isEmbeddedLaunch,
    lastSeenId,
    isChecking: u.isChecking,
    isDownloading: u.isDownloading,
    isUpdatePending: u.isUpdatePending,
  });

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(APPLIED_UPDATE_KEY).then((id) => alive && setLastSeenId(id)).catch(() => alive && setLastSeenId(null));
    return () => { alive = false; };
  }, []);
  useEffect(() => { setHide(false); }, [banner?.kind]);

  if (!banner || hide) return null;
  return (
    <Snackbar
      testID="app-update-notice"
      text={banner.text}
      durationMs={banner.ms}
      showSpinner={banner.spin}
      onDismiss={() => {
        if (banner.kind === 'applied' && updateId) {
          AsyncStorage.setItem(APPLIED_UPDATE_KEY, updateId).then(() => setLastSeenId(updateId)).catch(() => {});
        }
        setHide(true);
      }}
    />
  );
}
