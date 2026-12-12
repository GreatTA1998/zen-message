import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { useTheme, tap } from './chatTheme';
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
const menuPress = (styles, testID, label, onPress, style) => (
  <Pressable key={testID} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={tap(style)}>
    <Text style={styles.menuText}>{label}</Text>
  </Pressable>
);

export function AccountMenu({ userId, onLogout, onDeleteAccount }) {
  const [armingDelete, setArmingDelete] = useState(false);
  const { scale, bold } = useFont(), { styles } = useTheme(makeStyles);
  const title = String(expo?.extra?.updateTitle || '').trim();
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
          <View testID="font-scale" accessibilityRole="adjustable" accessibilityLabel="Font size" style={styles.fontSteps}>
            {FONT_SCALES.map((step) => (
              <Pressable key={step} accessibilityRole="button" accessibilityLabel={`Font size ${step}`} onPress={() => setFont({ scale: step })} style={tap(styles.fontTick, scale === step && styles.fontTickOn)} />
            ))}
          </View>
          <Text style={styles.fontBig}>A</Text>
        </View>
        <Pressable testID="bold-font" accessibilityRole="checkbox" accessibilityLabel="Bold font" accessibilityState={{ checked: bold }} onPress={() => setFont({ bold: !bold })} style={tap(styles.boldRow)}>
          <View style={[styles.boldBox, bold && styles.boldBoxOn]} />
          <Text style={styles.menuText}>Bold font</Text>
        </Pressable>
      </View>
      {menuPress(styles, 'copy-diagnostics', 'Copy diagnostics', () => { Clipboard.setStringAsync(diagnosticsText()).catch(() => {}); }, styles.menuRow)}
      {menuPress(styles, 'logout-button', 'Log out', onLogout, styles.menuRow)}
      {armingDelete ? (
        <View testID="delete-account-confirm-step" style={styles.menuFooter}>
          <Text style={styles.menuConsequence}>{DELETE_ACCOUNT_CONSEQUENCE}</Text>
          <Pressable testID="delete-account-confirm" accessibilityRole="button" accessibilityLabel="Delete account permanently" onPress={() => { setArmingDelete(false); onDeleteAccount(); }} style={tap(styles.menuRow)}>
            <Text style={[styles.menuTextQuiet, styles.menuTextAlert]}>Delete account permanently</Text>
          </Pressable>
          <Pressable testID="delete-account-cancel" accessibilityRole="button" accessibilityLabel="Cancel delete account" onPress={() => setArmingDelete(false)} style={tap(styles.menuRow)}>
            <Text style={styles.menuTextQuiet}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.menuFooter}>
          <Pressable testID="delete-account-button" accessibilityRole="button" accessibilityLabel="Delete account" onPress={() => setArmingDelete(true)} style={tap(styles.menuRowQuiet)} hitSlop={4}>
            <Text style={styles.menuTextQuiet}>Delete account</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Wheel({ testID, values, value, fallback, labelOf, onChange }) {
  const list = useRef(null), primed = useRef(false), live = useRef({ value, onChange }), y = useRef(0), idle = useRef(null), { styles } = useTheme(makeStyles);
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
    <View testID="schedule-menu" style={{ flexDirection: 'row' }}>
      <Wheel testID="schedule-hour" values={HOURS24} value={hour} fallback={19} labelOf={label} onChange={(h) => commit(h, minute)} />
      <Wheel testID="schedule-minute" values={MINUTES5} value={minute} fallback={0} labelOf={label} onChange={(m) => commit(hour, m)} />
    </View>
  );
}

const makeStyles = ({ ink, rule, quiet, alert, band, faint }) => StyleSheet.create({
  accountMenuWide: { width: 248 },
  menuFooter: { borderTopWidth: 1, borderTopColor: rule },
  menuRowQuiet: { paddingVertical: 10, paddingHorizontal: 18 },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17 },
  menuConsequence: { color: ink, fontSize: 13, lineHeight: 18, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 6 },
  menuTextAlert: { color: alert },
  menuRow: { paddingVertical: 13, paddingHorizontal: 18, borderTopWidth: 1, borderTopColor: ink },
  menuText: { color: ink, fontSize: 16, lineHeight: 21 },
  wheelCol: { flex: 1, overflow: 'hidden' },
  wheelBand: { position: 'absolute', left: 4, right: 4, borderRadius: 8, backgroundColor: band },
  wheelRow: { height: WHEEL_ROW, justifyContent: 'center', paddingHorizontal: 6 },
  wheelText: { color: faint, fontSize: 20, lineHeight: 24, textAlign: 'center', fontVariant: ['tabular-nums'] },
  wheelTextOn: { color: ink, fontWeight: '600' },
  fontRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fontSmall: { color: ink, fontSize: 12, lineHeight: 16 },
  fontBig: { color: ink, fontSize: 20, lineHeight: 24 },
  fontSteps: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fontTick: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: ink },
  fontTickOn: { backgroundColor: ink },
  boldRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  boldBox: { width: 16, height: 16, borderWidth: 1, borderColor: ink },
  boldBoxOn: { backgroundColor: ink },
});
