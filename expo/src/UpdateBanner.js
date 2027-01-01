import { useEffect, useRef, useState } from 'react';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Snackbar } from './Snackbar';
import { APPLIED_UPDATE_KEY, RESTART_HINT, bannerFromNative, updateTitle } from './appUpdate';

/** Read-only useUpdates observer for native ON_LOAD. Persists applied id only on dismiss. Reloads into a pending update only on the user's tap. */
export function UpdateBanner() {
  const u = Updates.useUpdates(), cr = u.currentlyRunning, id = cr?.updateId ?? Updates.updateId;
  const [seen, setSeen] = useState(undefined), [hide, setHide] = useState(false), [restarting, setRestarting] = useState(false);
  const restartLock = useRef(false);
  const banner = seen === undefined ? null : bannerFromNative({
    updateId: id, isEmbeddedLaunch: cr?.isEmbeddedLaunch ?? Updates.isEmbeddedLaunch,
    lastSeenId: seen, isChecking: u.isChecking, isDownloading: u.isDownloading, isUpdatePending: u.isUpdatePending,
    title: (u.isDownloading || u.isUpdatePending) ? updateTitle((u.downloadedUpdate || u.availableUpdate)?.manifest) : (updateTitle(cr?.manifest) || String(Constants.expoConfig?.extra?.updateTitle || '').trim()),
  });
  useEffect(() => {
    let ok = true;
    AsyncStorage.getItem(APPLIED_UPDATE_KEY).then((v) => ok && setSeen(v)).catch(() => ok && setSeen(null));
    return () => { ok = false; };
  }, []);
  useEffect(() => { setHide(false); }, [banner?.kind]);
  const restart = async () => {
    if (restartLock.current) return;
    restartLock.current = true;
    setRestarting(true);
    try {
      await Updates.reloadAsync();
    } catch {
      restartLock.current = false;
      setRestarting(false);
    }
  };
  if (!banner || hide) return null;
  const tappable = banner.action === 'restart';
  return (
    <Snackbar testID="app-update-notice" reserveSpace text={banner.text} durationMs={banner.ms} showSpinner={banner.spin} action={tappable ? { label: 'Restart', busyLabel: 'Restarting…', busy: restarting, onPress: restart, accessibilityHint: RESTART_HINT } : undefined} onDismiss={() => {
      if (banner.kind === 'applied' && id) AsyncStorage.setItem(APPLIED_UPDATE_KEY, id).then(() => setSeen(id)).catch(() => {});
      setHide(true);
    }} />
  );
}
