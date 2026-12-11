import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { DAY_HOURS, dayPhrase } from './delivery';
import { ink } from './chatTheme';
import { UPDATE_EXPLAIN, runningLabel } from './appUpdate';
import { crashTest } from './crashlytics';

const DELETE_ACCOUNT_CONSEQUENCE = 'Your account, contacts, and messages are permanently removed from Zen Message and sign-in is cleared. This cannot be undone.';
const expo = Constants.expoConfig;
const crashTestEnabled = __DEV__ || process.env.EXPO_PUBLIC_CRASH_TEST === '1';
const MINUTES = Array.from({ length: 60 }, (_, m) => m);
export const WHEEL_ROW = 40;
export const WHEEL_ROWS = 7;
const wheelIndex = (y, n) => Math.max(0, Math.min(n - 1, Math.round(y / WHEEL_ROW)));
const wheelY = (i) => i * WHEEL_ROW;
const menuPress = (testID, label, onPress, style) => (
  <Pressable key={testID} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={style}>
    <Text style={styles.menuText}>{label}</Text>
  </Pressable>
);

export function AccountMenu({ userId, onLogout, onDeleteAccount }) {
  const [armingDelete, setArmingDelete] = useState(false);
  return (
    <View testID="account-menu" style={armingDelete ? styles.accountMenuWide : null}>
      <Pressable testID="account-id" accessibilityRole="text" accessibilityLabel={`ID ${userId}`} onLongPress={crashTestEnabled ? () => { try { crashTest(); } catch { /* no native SDK */ } } : undefined} delayLongPress={1200} style={styles.menuRow}>
        <Text style={styles.menuText}>ID {userId}</Text>
      </Pressable>
      <View testID="app-build-row" style={styles.menuRowQuiet}>
        <Text testID="app-build-line" style={styles.menuTextQuiet}>{runningLabel(expo, Updates.createdAt, Updates.updateId, Constants.nativeBuildVersion)}</Text>
        <Text testID="app-build-explain" style={[styles.menuTextQuiet, { marginTop: 4, fontSize: 12 }]}>{UPDATE_EXPLAIN}</Text>
      </View>
      {menuPress('logout-button', 'Log out', onLogout, styles.menuRow)}
      {armingDelete ? (
        <View testID="delete-account-confirm-step" style={styles.menuFooter}>
          <Text style={styles.menuConsequence}>{DELETE_ACCOUNT_CONSEQUENCE}</Text>
          <Pressable testID="delete-account-confirm" accessibilityRole="button" accessibilityLabel="Delete account permanently" onPress={() => { setArmingDelete(false); onDeleteAccount(); }} style={styles.menuRow}>
            <Text style={[styles.menuTextQuiet, styles.menuTextAlert]}>Delete account permanently</Text>
          </Pressable>
          <Pressable testID="delete-account-cancel" accessibilityRole="button" accessibilityLabel="Cancel delete account" onPress={() => setArmingDelete(false)} style={styles.menuRow}>
            <Text style={styles.menuTextQuiet}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.menuFooter}>
          <Pressable testID="delete-account-button" accessibilityRole="button" accessibilityLabel="Delete account" onPress={() => setArmingDelete(true)} style={styles.menuRowQuiet} hitSlop={4}>
            <Text style={styles.menuTextQuiet}>Delete account</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Wheel({ testID, values, value, labelOf, onChange }) {
  const ref = useRef(null), pad = Math.floor(WHEEL_ROWS / 2) * WHEEL_ROW;
  useEffect(() => {
    const raw = values.indexOf(value), fallback = values.indexOf(8);
    requestAnimationFrame(() => ref.current?.scrollTo({ y: wheelY(raw >= 0 ? raw : fallback >= 0 ? fallback : 0), animated: false }));
  }, []);
  const settle = (e) => {
    const i = wheelIndex(e.nativeEvent.contentOffset.y, values.length), next = values[i], y = wheelY(i);
    if (next !== value) onChange(next);
    if (Math.abs(e.nativeEvent.contentOffset.y - y) > 1) ref.current?.scrollTo({ y, animated: true });
  };
  return (
    <View style={[styles.wheelCol, { height: WHEEL_ROWS * WHEEL_ROW }]}>
      <View pointerEvents="none" style={[styles.wheelBand, { top: pad, height: WHEEL_ROW }]} />
      <ScrollView ref={ref} testID={testID} showsVerticalScrollIndicator={false} snapToInterval={WHEEL_ROW} decelerationRate="fast" disableIntervalMomentum keyboardShouldPersistTaps="handled" onMomentumScrollEnd={settle} onScrollEndDrag={settle} contentContainerStyle={{ paddingVertical: pad }}>
        {values.map((v) => <View key={v} testID={`${testID}-${v}`} style={styles.wheelRow}><Text style={[styles.wheelText, v === value && styles.menuTextSelected]}>{labelOf(v)}</Text></View>)}
      </ScrollView>
    </View>
  );
}

export function ScheduleSettings({ hour: selectedHour, minute: selectedMinute, onChoose }) {
  const [hour, setHour] = useState(selectedHour), [minute, setMinute] = useState(selectedMinute);
  const commit = (h, m) => { setHour(h); setMinute(m); onChoose(h, m); };
  return (
    <View testID="schedule-menu" style={styles.choiceColumns}>
      <Wheel testID="schedule-hour" values={DAY_HOURS} value={hour} labelOf={dayPhrase} onChange={(h) => commit(h, minute)} />
      <Wheel testID="schedule-minute" values={MINUTES} value={minute} labelOf={(m) => String(m).padStart(2, '0')} onChange={(m) => commit(hour, m)} />
    </View>
  );
}

const styles = StyleSheet.create({
  accountMenuWide: { width: 248 },
  menuFooter: { borderTopWidth: 1, borderTopColor: '#e6e3dc' },
  menuRowQuiet: { paddingVertical: 10, paddingHorizontal: 18 },
  menuTextQuiet: { color: '#6a6a6a', fontSize: 13, lineHeight: 17 },
  menuConsequence: { color: ink, fontSize: 13, lineHeight: 18, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 6 },
  menuTextAlert: { color: '#b3261e' },
  menuRow: { paddingVertical: 13, paddingHorizontal: 18, borderTopWidth: 1, borderTopColor: ink },
  menuText: { color: ink, fontSize: 16, lineHeight: 21 },
  menuTextSelected: { fontWeight: '700' },
  choiceColumns: { flexDirection: 'row' },
  wheelCol: { flex: 1, overflow: 'hidden' },
  wheelBand: { position: 'absolute', left: 0, right: 0, backgroundColor: '#f6f3ee', zIndex: 1 },
  wheelRow: { height: WHEEL_ROW, justifyContent: 'center', paddingHorizontal: 10 },
  wheelText: { color: ink, fontSize: 16, lineHeight: 21, textAlign: 'center' },
});
