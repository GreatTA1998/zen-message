import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { installedVersionLabel, nativeApplicationVersion } from './installedVersion.js';
import { autoReload, currentPlace, pendingUpdateId, settingsUpdateRow } from './silentUpdate';

const nativeVersion = nativeApplicationVersion(Platform.OS);

/** Quiet account-menu row: "Up to date · 1.0.5", or "Update ready" with Restart now. */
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
    const pendingId = pendingUpdateId(u);
    if (!row.ready || !pendingId || busy || working.current) return;
    working.current = true;
    setBusy(true);
    clearTimeout(clearTimer.current);
    void autoReload(Updates, { pendingId, storage: AsyncStorage, snapshot: currentPlace(), manual: true })
      .catch(() => false)
      .then((started) => {
        if (started || !alive.current) return;
        setStatus({ phase: 'restart-failed', text: "Couldn't restart, try again" });
        finish();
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
      {row.ready ? (
        <Pressable testID="update-restart-now" accessibilityRole="button" accessibilityLabel={row.action} accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onPress} hitSlop={8} style={tap({ paddingLeft: 10 })}>
          <Text style={[styles.menuTextQuiet, { color: quiet, fontWeight: '600' }]}>{row.action}</Text>
        </Pressable>
      ) : null}
    </View>
      <Text testID="installed-version" style={[styles.menuTextQuiet, { paddingHorizontal: 18, paddingBottom: 10, fontSize: 11, lineHeight: 15 }]}>{versionLine}</Text>
    </View>
  );
}
