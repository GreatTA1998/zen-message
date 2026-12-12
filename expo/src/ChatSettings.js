import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { ink } from './chatTheme';
import { runningLabel } from './appUpdate';
import { FONT_SCALES, setFont, useFont } from './fontPrefs';
import { crashTest, diagnosticsText } from './telemetry';
import {
  HOURS24, MINUTES5, WHEEL_IDLE_MS, WHEEL_ROW, WHEEL_ROWS,
  clampHour24, initialIndex, snapMinute, valueAtOffset, wheelPad, wheelY,
} from './schedulePicker';

const DELETE_ACCOUNT_CONSEQUENCE = 'Your account, contacts, and messages are permanently removed from Zen Message and sign-in is cleared. This cannot be undone.';
const expo = Constants.expoConfig;
const crashTestEnabled = __DEV__ || process.env.EXPO_PUBLIC_CRASH_TEST === '1';
const pad = wheelPad();
const menuPress = (testID, label, onPress, style) => (
  <Pressable key={testID} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={style}>
    <Text style={styles.menuText}>{label}</Text>
  </Pressable>
);

export function AccountMenu({ userId, onLogout, onDeleteAccount }) {
  const [armingDelete, setArmingDelete] = useState(false);
  const { scale, bold } = useFont();
  const width = useRef(1);
  const title = String(expo?.extra?.updateTitle || '').trim();
  const pick = (x) => setFont({ scale: FONT_SCALES[Math.round(Math.max(0, Math.min(1, x / width.current)) * (FONT_SCALES.length - 1))] });
  const at = Math.max(0, FONT_SCALES.indexOf(scale)) / (FONT_SCALES.length - 1);
  return (
    <View testID="account-menu" style={armingDelete ? styles.accountMenuWide : null}>
      <Pressable testID="account-id" accessibilityRole="text" accessibilityLabel={`ID ${userId}`} onLongPress={crashTestEnabled ? () => { try { crashTest(); } catch { /* no native SDK */ } } : undefined} delayLongPress={1200} style={styles.menuRow}>
        <Text style={styles.menuText}>ID {userId}</Text>
      </Pressable>
      <View testID="app-build-row" style={styles.menuRowQuiet}>
        <Text testID="app-build-line" style={styles.menuTextQuiet}>{runningLabel(expo, Updates.createdAt, Updates.updateId, Constants.nativeBuildVersion)}</Text>
        {title ? <Text testID="app-build-title" style={[styles.menuTextQuiet, { marginTop: 4 }]}>{title}</Text> : null}
      </View>
      <View style={styles.menuRowQuiet}>
        <View style={styles.fontRow}>
          <Text style={styles.fontSmall}>A</Text>
          <View testID="font-scale" accessibilityRole="adjustable" accessibilityLabel="Font size" accessibilityValue={{ min: 0, max: FONT_SCALES.length - 1, now: Math.round(at * (FONT_SCALES.length - 1)) }} onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }} onStartShouldSetResponder={() => true} onResponderGrant={(e) => pick(e.nativeEvent.locationX)} onResponderMove={(e) => pick(e.nativeEvent.locationX)} style={styles.fontTrack}>
            <View style={[styles.fontFill, { width: `${at * 100}%` }]} />
            <View style={[styles.fontThumb, { left: `${at * 100}%` }]} />
          </View>
          <Text style={styles.fontBig}>A</Text>
        </View>
        <Pressable testID="bold-font" accessibilityRole="checkbox" accessibilityLabel="Bold font" accessibilityState={{ checked: bold }} onPress={() => setFont({ bold: !bold })} style={styles.boldRow}>
          <View style={[styles.boldBox, bold && styles.boldBoxOn]} />
          <Text style={styles.menuText}>Bold font</Text>
        </Pressable>
      </View>
      {menuPress('copy-diagnostics', 'Copy diagnostics', () => { Clipboard.setStringAsync(diagnosticsText()).catch(() => {}); }, styles.menuRow)}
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
  const list = useRef(null), primed = useRef(false), live = useRef({ value, onChange }), y = useRef(0), idle = useRef(null);
  live.current = { value, onChange };
  const startY = wheelY(initialIndex(values, value, fallback));
  const prime = () => { if (primed.current) return; primed.current = true; list.current?.scrollToOffset({ offset: startY, animated: false }); };
  const onScroll = (e) => {
    y.current = e.nativeEvent.contentOffset.y;
    clearTimeout(idle.current);
    idle.current = setTimeout(() => { const next = valueAtOffset(y.current, values); if (next !== live.current.value) live.current.onChange(next); }, WHEEL_IDLE_MS);
  };
  return (
    <View style={[styles.wheelCol, { height: WHEEL_ROWS * WHEEL_ROW }]}>
      <View pointerEvents="none" style={[styles.wheelBand, { top: pad, height: WHEEL_ROW }]} />
      <FlatList ref={list} testID={testID} data={values} keyExtractor={(v) => String(v)} renderItem={({ item: v }) => <View testID={`${testID}-${v}`} style={styles.wheelRow}><Text style={[styles.wheelText, v === value && styles.wheelTextOn]}>{labelOf ? labelOf(v) : v}</Text></View>} getItemLayout={(_, i) => ({ length: WHEEL_ROW, offset: WHEEL_ROW * i, index: i })} showsVerticalScrollIndicator={false} bounces={false} alwaysBounceVertical={false} overScrollMode="never" snapToInterval={WHEEL_ROW} decelerationRate="fast" disableIntervalMomentum contentOffset={{ x: 0, y: startY }} contentContainerStyle={{ paddingVertical: pad }} onContentSizeChange={prime} onScroll={onScroll} scrollEventThrottle={16} />
    </View>
  );
}

export function ScheduleSettings({ hour: selectedHour, minute: selectedMinute, onChoose }) {
  const [hour, setHour] = useState(clampHour24(selectedHour)), [minute, setMinute] = useState(snapMinute(selectedMinute));
  const commit = (h, m) => { setHour(h); setMinute(m); onChoose(h, m); };
  const label = (n) => String(n).padStart(2, '0');
  return (
    <View testID="schedule-menu" style={styles.choiceColumns}>
      <Wheel testID="schedule-hour" values={HOURS24} value={hour} fallback={19} labelOf={label} onChange={(h) => commit(h, minute)} />
      <Wheel testID="schedule-minute" values={MINUTES5} value={minute} fallback={0} labelOf={label} onChange={(m) => commit(hour, m)} />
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
  fontRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fontSmall: { color: ink, fontSize: 12, lineHeight: 16 },
  fontBig: { color: ink, fontSize: 20, lineHeight: 24 },
  fontTrack: { flex: 1, height: 28, justifyContent: 'center' },
  fontFill: { position: 'absolute', left: 0, height: 3, backgroundColor: ink },
  fontThumb: { position: 'absolute', width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: ink },
  boldRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  boldBox: { width: 16, height: 16, borderWidth: 1, borderColor: ink },
  boldBoxOn: { backgroundColor: ink },
});
