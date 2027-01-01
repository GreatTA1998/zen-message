import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { checkNow, currentPlace, downloadLabel, pendingUpdateId, settingsUpdateLabel, RESTORE_KEY } from './silentUpdate';

async function savePlace() {
  const place = currentPlace();
  if (place) await AsyncStorage.setItem(RESTORE_KEY, JSON.stringify({ ...place, at: Date.now() }));
}

/** Quiet account-menu row: "Up to date · 1.0.5 (2b8f7a19)" with a "Check now" action. */
export function UpdateStatusRow({ styles, quiet, tap }) {
  const u = Updates.useUpdates();
  const [status, setStatus] = useState(null), [busy, setBusy] = useState(false);
  const alive = useRef(true), clearTimer = useRef(null);
  useEffect(() => () => { alive.current = false; clearTimeout(clearTimer.current); }, []);
  const idle = settingsUpdateLabel(Constants.expoConfig?.version, u.currentlyRunning?.updateId ?? Updates.updateId);
  const text = status?.phase === 'downloading' ? downloadLabel(u.downloadProgress) : status?.text || idle;
  const onCheck = () => {
    if (busy) return;
    setBusy(true);
    clearTimeout(clearTimer.current);
    void checkNow(Updates, {
      platform: Platform.OS,
      pendingId: pendingUpdateId(u),
      beforeReload: savePlace,
      report: (s) => {
        if (!alive.current) return;
        setStatus(s);
        if (s.phase === 'done') {
          setBusy(false);
          clearTimer.current = setTimeout(() => { if (alive.current) setStatus(null); }, 4000);
        }
      },
    });
  };
  return (
    <View testID="update-status-row" style={[styles.idRow, styles.menuRowQuiet]}>
      <Text testID="update-status-text" numberOfLines={1} style={[styles.menuTextQuiet, { flex: 1 }]}>{text}</Text>
      <Pressable testID="update-check-now" accessibilityRole="button" accessibilityLabel="Check now" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={onCheck} hitSlop={8} style={tap({ paddingLeft: 10 })}>
        <Text style={[styles.menuTextQuiet, { color: quiet, fontWeight: '600' }]}>Check now</Text>
      </Pressable>
    </View>
  );
}
