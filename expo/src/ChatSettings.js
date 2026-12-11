import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { ink } from './chatTheme';
import { UPDATE_EXPLAIN, runningLabel } from './appUpdate';
import { crashTest, diagnosticsText } from './telemetry';
import {
  HOURS12, MERIDIEMS, MINUTES5, WHEEL_ROW, WHEEL_ROWS,
  fromParts, hasNativeDateTimePicker, initialIndex, toParts, wheelIndex, wheelPad, wheelY,
} from './schedulePicker';

const DELETE_ACCOUNT_CONSEQUENCE = 'Your account, contacts, and messages are permanently removed from Zen Message and sign-in is cleared. This cannot be undone.';
const expo = Constants.expoConfig;
const crashTestEnabled = __DEV__ || process.env.EXPO_PUBLIC_CRASH_TEST === '1';
const pad = wheelPad();
// TF17 has no RNDateTimePicker; keep JS wheel for OTA. A future native binary can flip this.
const nativePicker = hasNativeDateTimePicker();
const menuPress = (testID, label, onPress, style) => (
  <Pressable key={testID} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={style}>
    <Text style={styles.menuText}>{label}</Text>
  </Pressable>
);

export function AccountMenu({ userId, onLogout, onDeleteAccount }) {
  const [armingDelete, setArmingDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyDiagnostics = async () => {
    try {
      await Clipboard.setStringAsync(diagnosticsText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };
  return (
    <View testID="account-menu" style={armingDelete ? styles.accountMenuWide : null}>
      <Pressable testID="account-id" accessibilityRole="text" accessibilityLabel={`ID ${userId}`} onLongPress={crashTestEnabled ? () => { try { crashTest(); } catch { /* no native SDK */ } } : undefined} delayLongPress={1200} style={styles.menuRow}>
        <Text style={styles.menuText}>ID {userId}</Text>
      </Pressable>
      <View testID="app-build-row" style={styles.menuRowQuiet}>
        <Text testID="app-build-line" style={styles.menuTextQuiet}>{runningLabel(expo, Updates.createdAt, Updates.updateId, Constants.nativeBuildVersion)}</Text>
        <Text testID="app-build-explain" style={[styles.menuTextQuiet, { marginTop: 4, fontSize: 12 }]}>{UPDATE_EXPLAIN}</Text>
      </View>
      {menuPress('copy-diagnostics', copied ? 'Copied diagnostics' : 'Copy diagnostics', copyDiagnostics, styles.menuRow)}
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

function Wheel({ testID, values, value, fallback, labelOf, onChange }) {
  const ref = useRef(null), primed = useRef(false);
  const startY = wheelY(initialIndex(values, value, fallback));
  const prime = () => { if (primed.current) return; primed.current = true; ref.current?.scrollTo({ y: startY, animated: false }); };
  const settle = (e) => {
    const i = wheelIndex(e.nativeEvent.contentOffset.y, values.length), next = values[i], y = wheelY(i);
    if (next !== value) onChange(next);
    if (Math.abs(e.nativeEvent.contentOffset.y - y) > 1) ref.current?.scrollTo({ y, animated: true });
  };
  return (
    <View style={[styles.wheelCol, { height: WHEEL_ROWS * WHEEL_ROW }]}>
      <View pointerEvents="none" style={[styles.wheelBand, { top: pad, height: WHEEL_ROW }]} />
      <ScrollView ref={ref} testID={testID} showsVerticalScrollIndicator={false} snapToInterval={WHEEL_ROW} decelerationRate="fast" disableIntervalMomentum nestedScrollEnabled keyboardShouldPersistTaps="handled" contentOffset={{ x: 0, y: startY }} contentContainerStyle={{ paddingVertical: pad }} onContentSizeChange={prime} onMomentumScrollEnd={settle} onScrollEndDrag={settle}>
        {values.map((v) => <View key={String(v)} testID={`${testID}-${v}`} style={styles.wheelRow}><Text style={[styles.wheelText, v === value && styles.wheelTextOn]}>{labelOf ? labelOf(v) : v}</Text></View>)}
      </ScrollView>
    </View>
  );
}

export function ScheduleSettings({ hour: selectedHour, minute: selectedMinute, onChoose }) {
  const start = toParts(selectedHour, selectedMinute);
  const [hour12, setHour12] = useState(start.hour12), [minute, setMinute] = useState(start.minute), [meridiem, setMeridiem] = useState(start.meridiem);
  const commit = (h12, m, mer) => { setHour12(h12); setMinute(m); setMeridiem(mer); const n = fromParts(h12, m, mer); onChoose(n.hour, n.minute); };
  // nativePicker reserved for a linked DateTimePicker binary; JS wheel ships OTA today.
  return (
    <View testID="schedule-menu" style={styles.choiceColumns} accessibilityHint={nativePicker ? 'native' : 'js-wheel'}>
      <Wheel testID="schedule-hour" values={HOURS12} value={hour12} fallback={8} onChange={(h) => commit(h, minute, meridiem)} />
      <Wheel testID="schedule-minute" values={MINUTES5} value={minute} fallback={0} labelOf={(m) => String(m).padStart(2, '0')} onChange={(m) => commit(hour12, m, meridiem)} />
      <Wheel testID="schedule-meridiem" values={MERIDIEMS} value={meridiem} fallback="AM" onChange={(mer) => commit(hour12, minute, mer)} />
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
  choiceColumns: { flexDirection: 'row' },
  wheelCol: { flex: 1, overflow: 'hidden' },
  wheelBand: { position: 'absolute', left: 4, right: 4, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.06)' },
  wheelRow: { height: WHEEL_ROW, justifyContent: 'center', paddingHorizontal: 6 },
  wheelText: { color: '#8a8a8a', fontSize: 20, lineHeight: 24, textAlign: 'center', fontVariant: ['tabular-nums'] },
  wheelTextOn: { color: ink, fontWeight: '600' },
});
