import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Snackbar } from './Snackbar';
import { APPLIED_UPDATE_KEY, bannerFromNative, runningLabel, updateTitle } from './appUpdate';

/** Read-only useUpdates observer for native ON_LOAD. Persists applied id only on dismiss. */
export function UpdateBanner() {
  const u = Updates.useUpdates(), cr = u.currentlyRunning, id = cr?.updateId ?? Updates.updateId;
  const label = runningLabel(Constants.expoConfig, cr?.createdAt ?? Updates.createdAt, id, Constants.nativeBuildVersion);
  const [seen, setSeen] = useState(undefined), [hide, setHide] = useState(false);
  const banner = seen === undefined ? null : bannerFromNative({
    updateId: id, isEmbeddedLaunch: cr?.isEmbeddedLaunch ?? Updates.isEmbeddedLaunch,
    lastSeenId: seen, label, isChecking: u.isChecking, isDownloading: u.isDownloading, isUpdatePending: u.isUpdatePending,
    title: (u.isDownloading || u.isUpdatePending) ? updateTitle((u.downloadedUpdate || u.availableUpdate)?.manifest) : (updateTitle(cr?.manifest) || String(Constants.expoConfig?.extra?.updateTitle || '').trim()),
  });
  useEffect(() => {
    let ok = true;
    AsyncStorage.getItem(APPLIED_UPDATE_KEY).then((v) => ok && setSeen(v)).catch(() => ok && setSeen(null));
    return () => { ok = false; };
  }, []);
  useEffect(() => { setHide(false); }, [banner?.kind]);
  if (!banner || hide) return null;
  return (
    <Snackbar testID="app-update-notice" text={banner.text} durationMs={banner.ms} showSpinner={banner.spin} onDismiss={() => {
      if (banner.kind === 'applied' && id) AsyncStorage.setItem(APPLIED_UPDATE_KEY, id).then(() => setSeen(id)).catch(() => {});
      setHide(true);
    }} />
  );
}
