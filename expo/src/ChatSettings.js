import { useRef, useState } from 'react';
import { FlatList, Modal, PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { useTheme, tap } from './chatTheme';
import { releaseFacts } from './appUpdate';
import { nameMatches } from './people';
import { FONT_SCALES, INSET, setFont, snapStep, useFont } from './fontPrefs';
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

export function AccountMenu({ userId, blocked = [], onUnblock, onLogout, onDeleteAccount, onReportBug, hasPhoto, onPhoto }) {
  const [more, setMore] = useState(false), [diag, setDiag] = useState(false), [blockedOpen, setBlockedOpen] = useState(false);
  const { scale } = useFont(), { styles, quiet } = useTheme(makeStyles);
  const f = releaseFacts(expo, Updates.createdAt, Updates.updateId, Constants.nativeBuildVersion);
  const diagText = diag ? [`Build ${f.version} (${f.build})`, `Update ${f.hash}`, f.when && `Updated ${f.when}`, ...diagnosticsText().split('\n').slice(2)].filter(Boolean).join('\n') : '';
  return (
    <View testID="account-menu" style={{ width: 248 }}>
      <View style={styles.idRow}>
        <Pressable testID="account-id" accessibilityRole="text" accessibilityLabel={`ID ${userId}`} onLongPress={crashTestEnabled ? () => { try { crashTest(); } catch { /* no native SDK */ } } : undefined} delayLongPress={1200} style={[styles.menuRow, { flex: 1 }]}>
          <Text style={styles.menuText}>ID {userId}</Text>
        </Pressable>
        <Pressable testID="account-more" accessibilityRole="button" accessibilityLabel="More" accessibilityState={{ expanded: more }} onPress={() => setMore((v) => !v)} hitSlop={8} style={tap(styles.more)}><Feather name="more-vertical" size={18} color={quiet} /></Pressable>
      </View>
      {more ? <Pressable testID="delete-account-button" accessibilityRole="button" accessibilityLabel="Delete account" onPress={onDeleteAccount} style={tap(styles.menuRow)}><Text style={[styles.menuText, styles.menuTextAlert]}>Delete account</Text></Pressable> : null}
      {blocked.length ? menuPress(styles, 'blocked-people', `Blocked (${blocked.length})`, () => setBlockedOpen((v) => !v), styles.menuRow) : null}
      {blocked.length && blockedOpen ? blocked.map((p) => (
        <View key={p.id} testID={'blocked-' + p.id} style={styles.idRow}>
          <Text numberOfLines={1} style={[styles.menuTextQuiet, { flex: 1, paddingHorizontal: 18 }]}>{p.firstName || p.id}</Text>
          <Pressable testID={'unblock-' + p.id} accessibilityRole="button" accessibilityLabel={`Unblock ${p.firstName || p.id}`} onPress={() => onUnblock(p)} hitSlop={6} style={tap(styles.more)}><Text style={styles.menuText}>Unblock</Text></Pressable>
        </View>
      )) : null}
      {menuPress(styles, 'profile-photo', 'Profile photo', () => onPhoto(false), styles.menuRow)}
      {hasPhoto ? menuPress(styles, 'remove-photo', 'Remove photo', () => onPhoto(true), styles.menuRow) : null}
      <View style={styles.menuRowQuiet}><FontSlider value={scale} onChange={(step) => setFont({ scale: step })} /></View>
      {menuPress(styles, 'show-diagnostics', diag ? 'Hide diagnostics' : 'Show diagnostics', () => setDiag((v) => !v), styles.menuRow)}
      {diag ? (
        <View testID="diagnostics-panel" style={styles.diag}>
          <Text selectable testID="diagnostics-text" style={styles.menuTextQuiet}>{diagText}</Text>
          <Pressable testID="copy-diagnostics" accessibilityRole="button" accessibilityLabel="Copy diagnostics" onPress={() => { Clipboard.setStringAsync(diagText).catch(console.debug); }} hitSlop={6} style={tap(styles.copy)}><Text style={styles.copyText}>Copy</Text></Pressable>
        </View>
      ) : null}
      {menuPress(styles, 'bug-report-button', 'Report a bug', onReportBug, styles.menuRow)}
      {menuPress(styles, 'logout-button', 'Log out', onLogout, styles.menuRow)}
    </View>
  );
}

/** Stepped A—A font-size slider: track, a tick per stop, a shadowed thumb; drag or tap snaps to the nearest stop. */
function FontSlider({ value, onChange }) {
  const [w, setW] = useState(0), live = useRef({}), { styles } = useTheme(makeStyles);
  const n = FONT_SCALES.length - 1, idx = Math.max(0, FONT_SCALES.indexOf(value)), at = (i) => INSET + (i * Math.max(0, w - 2 * INSET)) / n;
  live.current = { ...live.current, w, value, onChange };
  const pick = (x) => { const step = FONT_SCALES[snapStep(x, live.current.w, n)]; if (step !== live.current.value) live.current.onChange(step); };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { live.current.x0 = e.nativeEvent.locationX; pick(live.current.x0); },
    onPanResponderMove: (_, g) => pick(live.current.x0 + g.dx),
  })).current;
  const nudge = (d) => onChange(FONT_SCALES[Math.max(0, Math.min(n, idx + d))]);
  return (
    <View style={styles.fontRow}>
      <Text style={styles.fontSmall}>A</Text>
      <View testID="font-scale" accessibilityRole="adjustable" accessibilityLabel="Font size" accessibilityValue={{ min: 0, max: n, now: idx }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={styles.slider} {...pan.panHandlers}>
        <View pointerEvents="none" style={styles.track} />
        {w ? FONT_SCALES.map((step, i) => <View key={step} pointerEvents="none" style={[styles.tick, { left: at(i) - 1 }]} />) : null}
        {w ? <View testID="font-thumb" pointerEvents="none" style={[styles.thumb, { left: at(idx) - 11 }]} /> : null}
      </View>
      <Text style={styles.fontBig}>A</Text>
    </View>
  );
}

/** Typed-name confirmation (rendered by ChatScreen so the keyboard closing menus can't unmount it). */
export function DeleteAccountSheet({ visible, name, onCancel, onConfirm }) {
  const [typed, setTyped] = useState(''), { styles, faint, mode } = useTheme(makeStyles), ok = Boolean(name) && nameMatches(typed, name);
  const close = (fn) => () => { setTyped(''); fn(); };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close(onCancel)}>
      <Pressable testID="delete-account-backdrop" accessibilityLabel="Cancel delete account" onPress={close(onCancel)} style={styles.scrim} />
      <View testID="delete-account-confirm-step" style={styles.confirm}>
        <Text style={styles.confirmTitle}>Delete account?</Text>
        <Text style={styles.menuConsequence}>{DELETE_ACCOUNT_CONSEQUENCE}</Text>
        <Text style={styles.menuConsequence}>Type <Text style={{ fontWeight: '700' }}>{name}</Text> to confirm.</Text>
        <TextInput testID="delete-account-name" value={typed} onChangeText={setTyped} placeholder={name} placeholderTextColor={faint} keyboardAppearance={mode} autoCapitalize="none" autoCorrect={false} autoFocus style={styles.confirmInput} />
        <View style={styles.confirmRow}>
          <Pressable testID="delete-account-cancel" accessibilityRole="button" onPress={close(onCancel)} style={tap(styles.confirmBtn)}><Text style={styles.menuText}>Cancel</Text></Pressable>
          <Pressable testID="delete-account-confirm" accessibilityRole="button" accessibilityLabel="Delete account permanently" accessibilityState={{ disabled: !ok }} disabled={!ok} onPress={close(onConfirm)} style={tap(styles.confirmBtn, ok && styles.confirmBtnOn)}><Text style={[styles.menuText, ok ? { color: '#fff' } : { color: faint }]}>Delete</Text></Pressable>
        </View>
      </View>
    </Modal>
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

const makeStyles = ({ ink, paper, well, quiet, alert, band, faint }) => StyleSheet.create({
  menuRowQuiet: { paddingVertical: 10, paddingHorizontal: 18 },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17 },
  menuConsequence: { color: ink, fontSize: 14, lineHeight: 19 },
  menuTextAlert: { color: alert },
  menuRow: { paddingVertical: 13, paddingHorizontal: 18 },
  menuText: { color: ink, fontSize: 16, lineHeight: 21 },
  wheelCol: { flex: 1, overflow: 'hidden' },
  wheelBand: { position: 'absolute', left: 4, right: 4, borderRadius: 8, backgroundColor: band },
  wheelRow: { height: WHEEL_ROW, justifyContent: 'center', paddingHorizontal: 6 },
  wheelText: { color: faint, fontSize: 20, lineHeight: 24, textAlign: 'center', fontVariant: ['tabular-nums'] },
  wheelTextOn: { color: ink, fontWeight: '600' },
  idRow: { flexDirection: 'row', alignItems: 'center' }, more: { paddingHorizontal: 14, paddingVertical: 12 },
  diag: { marginHorizontal: 12, marginBottom: 4, padding: 12, gap: 10, borderRadius: 14, borderCurve: 'continuous', backgroundColor: band },
  copy: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, backgroundColor: ink }, copyText: { color: paper, fontSize: 14, fontWeight: '600' },
  fontRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fontSmall: { color: ink, fontSize: 14, lineHeight: 18 }, fontBig: { color: ink, fontSize: 22, lineHeight: 26 }, slider: { flex: 1, height: 32 },
  track: { position: 'absolute', left: 4, right: 4, top: 14.5, height: 3, borderRadius: 1.5, backgroundColor: faint, opacity: 0.4 },
  tick: { position: 'absolute', top: 11, width: 2, height: 10, borderRadius: 1, backgroundColor: faint, opacity: 0.55 },
  thumb: { position: 'absolute', top: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', boxShadow: '0 2px 6px rgba(0,0,0,0.25), 0 0 1px rgba(0,0,0,0.25)' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)' },
  confirm: { position: 'absolute', top: 110, left: 24, right: 24, padding: 20, gap: 12, borderRadius: 24, borderCurve: 'continuous', backgroundColor: paper },
  confirmTitle: { color: ink, fontSize: 18, fontWeight: '700' },
  confirmInput: { height: 46, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', backgroundColor: well, color: ink, fontSize: 16 },
  confirmRow: { flexDirection: 'row', gap: 10 }, confirmBtnOn: { backgroundColor: alert },
  confirmBtn: { flex: 1, height: 46, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: well },
});
