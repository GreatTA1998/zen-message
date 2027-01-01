import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { installedVersionLabel, nativeApplicationVersion } from './installedVersion.js';
import { autoReload, checkNow, currentPlace, pendingUpdateId, settingsUpdateRow, RESTORE_KEY } from './silentUpdate';

async function savePlace() {
  const place = currentPlace();
  if (place) await AsyncStorage.setItem(RESTORE_KEY, JSON.stringify({ ...place, at: Date.now() }));
}

const nativeVersion = nativeApplicationVersion(Platform.OS);

/** Quiet account-menu row: "Up to date · 1.0.5 (2b8f7a19)" with Check now, or "Update ready" with Restart now. */
export function UpdateStatusRow({ styles, quiet, tap }) {
  const u = Updates.useUpdates();
  const [status, setStatus] = useState(null), [busy, setBusy] = useState(false);
  const alive = useRef(true), clearTimer = useRef(null), working = useRef(false);
  useEffect(() => () => { alive.current = false; clearTimeout(clearTimer.current); }, []);
  const row = settingsUpdateRow({
    updates: u, version: Constants.expoConfig?.version,
    updateId: Updates.updateId ?? u.currentlyRunning?.updateId,
    embedded: Boolean(Updates.isEmbeddedLaunch),
    status, platform: Platform.OS,
  });
  const finish = () => {
    working.current = false;
    setBusy(false);
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => { if (alive.current) setStatus(null); }, 4000);
  };
  const onPress = () => {
    if (busy || working.current) return;
    working.current = true;
    setBusy(true);
    clearTimeout(clearTimer.current);
    if (row.ready) {
      void autoReload(Updates, { pendingId: pendingUpdateId(u), storage: AsyncStorage, snapshot: currentPlace(), manual: true })
        .catch(() => false)
        .then((started) => {
          if (started || !alive.current) return;
          setStatus({ phase: 'restart-failed', text: "Couldn't restart, try again" });
          finish();
        });
      return;
    }
    setStatus(null);
    void checkNow(Updates, {
      platform: Platform.OS,
      pendingId: pendingUpdateId(u),
      beforeReload: savePlace,
      report: (s) => {
        if (!alive.current) return;
        setStatus(s);
        if (s.phase === 'done') finish();
      },
    });
  };
  const versionLine = installedVersionLabel({
    constants: Constants, native: nativeVersion, platform: Platform.OS,
    updates: { updateId: Updates.updateId, isEmbeddedLaunch: Updates.isEmbeddedLaunch, createdAt: Updates.createdAt },
  });
  return (
    <View>
    <View testID="update-status-row" style={[styles.idRow, styles.menuRowQuiet]}>
      <Text testID="update-status-text" style={[styles.menuTextQuiet, { flex: 1 }]}>{row.text}</Text>
      <Pressable testID={row.ready ? "update-restart-now" : "update-check-now"} accessibilityRole="button" accessibilityLabel={row.action} accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onPress} hitSlop={8} style={tap({ paddingLeft: 10 })}>
        <Text style={[styles.menuTextQuiet, { color: quiet, fontWeight: '600' }]}>{row.action}</Text>
      </Pressable>
    </View>
      <Text testID="installed-version" style={[styles.menuTextQuiet, { paddingHorizontal: 18, paddingBottom: 10, fontSize: 11, lineHeight: 15 }]}>{versionLine}</Text>
    </View>
  );
}
