import { useRef, useState } from 'react';
import { FlatList, Image, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useTheme, tap } from './chatTheme';
import { nameMatches } from './people';
import { FONT_SCALES, INSET, setFont, snapStep, useFont } from './fontPrefs';
import { crashTest } from './telemetry';
import { useMediaUri } from './useMediaUri';
import { UpdateStatusRow } from './UpdateStatusRow';
import {
  HOURS24, MINUTES5, WHEEL_IDLE_MS, WHEEL_ROW, WHEEL_ROWS,
  clampHour24, initialIndex, snapMinute, valueAtOffset, wheelPad, wheelY,
} from './schedulePicker';

const DELETE_ACCOUNT_CONSEQUENCE = 'Your account, contacts, and messages are permanently removed from Zen Message and sign-in is cleared. This cannot be undone.';
const crashTestEnabled = __DEV__ || process.env.EXPO_PUBLIC_CRASH_TEST === '1';
const pad = wheelPad();
const menuPress = (styles, testID, label, onPress, style) => (
  <Pressable key={testID} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={tap(style)}>
    <Text style={styles.menuText}>{label}</Text>
  </Pressable>
);

export function AccountMenu({ userId, blocked = [], onUnblock, onLogout, onDeleteAccount, onReportBug, onUpdateHistory, hasPhoto, photoUri, onPhoto, onPhotoOptions }) {
  const [more, setMore] = useState(false), [blockedOpen, setBlockedOpen] = useState(false);
  const { scale } = useFont(), { styles, quiet } = useTheme(makeStyles);
  const photo = useMediaUri(hasPhoto ? photoUri : null);
  return (
    <View testID="account-menu" style={{ width: 300 }}>
      <View style={[styles.idRow, styles.identityRow]}>
        <Pressable testID="profile-photo" accessibilityRole="button" accessibilityLabel="Profile photo" onPress={hasPhoto ? onPhotoOptions : () => onPhoto(false)} hitSlop={2} style={tap(styles.photoAvatar)}>
          {hasPhoto && photo ? <Image testID="profile-photo-preview" source={{ uri: photo }} resizeMode="cover" style={styles.photoPreview} /> : <Feather name="camera" size={19} color={quiet} />}
        </Pressable>
        <Pressable testID="account-id" accessibilityRole="text" accessibilityLabel={`ID ${userId}`} onLongPress={crashTestEnabled ? () => { try { crashTest(); } catch { /* no native SDK */ } } : undefined} delayLongPress={1200} style={[styles.menuRow, styles.identityId]}>
          <Text style={styles.menuText}>ID {userId}</Text>
        </Pressable>
      </View>
      {blocked.length ? menuPress(styles, 'blocked-people', `Blocked (${blocked.length})`, () => setBlockedOpen((v) => !v), styles.menuRow) : null}
      {blocked.length && blockedOpen ? blocked.map((p) => (
        <View key={p.id} testID={'blocked-' + p.id} style={styles.idRow}>
          <Text numberOfLines={1} style={[styles.menuTextQuiet, { flex: 1, paddingHorizontal: 18 }]}>{p.firstName || p.id}</Text>
          <Pressable testID={'unblock-' + p.id} accessibilityRole="button" accessibilityLabel={`Unblock ${p.firstName || p.id}`} onPress={() => onUnblock(p)} hitSlop={6} style={tap(styles.more)}><Text style={styles.menuText}>Unblock</Text></Pressable>
        </View>
      )) : null}
      <View style={styles.menuRowQuiet}><FontSlider value={scale} onChange={(step) => setFont({ scale: step })} /></View>
      {menuPress(styles, 'bug-report-button', 'Give feedback', onReportBug, styles.menuRow)}
      <View testID="logout-row" style={styles.logoutRow}>
        {menuPress(styles, 'logout-button', 'Log out', onLogout, [styles.menuRow, styles.logoutButton])}
        <Pressable testID="account-more" accessibilityRole="button" accessibilityLabel="More" accessibilityState={{ expanded: more }} onPress={() => setMore((v) => !v)} style={tap(styles.accountMore)}><Feather name="more-horizontal" size={18} color={quiet} /></Pressable>
      </View>
      {more ? <Pressable testID="delete-account-button" accessibilityRole="button" accessibilityLabel="Delete account" onPress={onDeleteAccount} style={tap(styles.menuRow)}><Text style={[styles.menuText, styles.menuTextAlert]}>Delete account</Text></Pressable> : null}
      {onUpdateHistory ? menuPress(styles, 'update-history-button', 'Update history', onUpdateHistory, styles.menuRow) : null}
      <UpdateStatusRow styles={styles} quiet={quiet} tap={tap} />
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

/** Profile photo already set: Change / Remove (destructive) / Cancel, same Zen card on iOS and web. Rendered by ChatScreen. */
export function PhotoOptionsSheet({ visible, onCancel, onChange, onRemove }) {
  const { styles } = useTheme(makeStyles), insets = useSafeAreaInsets(), pick = (fn) => () => { onCancel(); fn(); };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable testID="photo-options-backdrop" accessibilityLabel="Cancel" onPress={onCancel} style={styles.scrim} />
      <View style={[styles.sheetWrap, Platform.OS === 'android' && insets.bottom > 0 ? { bottom: Math.max(28, insets.bottom + 12) } : null]} pointerEvents="box-none">
        <View testID="photo-options" style={styles.photoSheet}>
          <Pressable testID="photo-change" accessibilityRole="button" accessibilityLabel="Change photo" onPress={pick(onChange)} style={tap(styles.sheetRow)}><Text style={styles.sheetText}>Change photo</Text></Pressable>
          <View style={styles.sheetRule} />
          <Pressable testID="photo-remove" accessibilityRole="button" accessibilityLabel="Remove photo" onPress={pick(onRemove)} style={tap(styles.sheetRow)}><Text style={[styles.sheetText, styles.menuTextAlert]}>Remove photo</Text></Pressable>
        </View>
        <Pressable testID="photo-options-cancel" accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} style={tap([styles.photoSheet, styles.sheetRow])}><Text style={[styles.sheetText, { fontWeight: '600' }]}>Cancel</Text></Pressable>
      </View>
    </Modal>
  );
}

/** Typed-name confirmation (rendered by ChatScreen so the keyboard closing menus can't unmount it). */
export function DeleteAccountSheet({ visible, name, onCancel, onConfirm }) {
  const [typed, setTyped] = useState(''), { styles, faint, placeholder, mode } = useTheme(makeStyles), ok = Boolean(name) && nameMatches(typed, name);
  const close = (fn) => () => { setTyped(''); fn(); };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close(onCancel)}>
      <Pressable testID="delete-account-backdrop" accessibilityLabel="Cancel delete account" onPress={close(onCancel)} style={styles.scrim} />
      <View testID="delete-account-confirm-step" style={styles.confirm}>
        <Text style={styles.confirmTitle}>Delete account?</Text>
        <Text style={styles.menuConsequence}>{DELETE_ACCOUNT_CONSEQUENCE}</Text>
        <Text style={styles.menuConsequence}>Type <Text style={{ fontWeight: '700' }}>{name}</Text> to confirm.</Text>
        <TextInput testID="delete-account-name" value={typed} onChangeText={setTyped} placeholder={name} placeholderTextColor={placeholder} keyboardAppearance={mode} autoCapitalize="none" autoCorrect={false} autoFocus style={styles.confirmInput} />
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


export function ScheduleSettings({ hour: selectedHour, minute: selectedMinute, intervalDays = 1, anchorDate = null, weekdayName = 'Wednesday', onChoose, onInterval }) {
  const [hour, setHour] = useState(clampHour24(selectedHour)), [minute, setMinute] = useState(snapMinute(selectedMinute));
  const [interval, setIntervalDays] = useState([1, 2, 3, 7].includes(intervalDays) ? intervalDays : 1);
  const [menuOpen, setMenuOpen] = useState(false);
  const { styles, quiet, link, ink, mode } = useTheme(makeStyles);
  const commit = (h, m) => { setHour(h); setMinute(m); onChoose(h, m); };
  const label = (n) => String(n).padStart(2, '0');
  const choices = [
    { days: 1, label: 'Every day' },
    { days: 2, label: 'Every 2 days' },
    { days: 3, label: 'Every 3 days' },
    { days: 7, label: 'Every week', detail: 'on ' + weekdayName },
  ];
  const current = choices.find((c) => c.days === interval) || choices[0];
  const pick = (days) => {
    setMenuOpen(false);
    if (days === interval) return;
    setIntervalDays(days);
    onInterval?.(days);
  };
  return (
    <View testID="schedule-menu">
      <Pressable testID="summary-repeats" accessibilityRole="button" accessibilityLabel={'Repeats ' + current.label} onPress={() => setMenuOpen((v) => !v)} style={tap(styles.repeatRow)}>
        <Text style={styles.repeatName}>Repeats</Text>
        <View style={styles.repeatValue}>
          <Text style={styles.repeatText}>{current.label}</Text>
          <View style={styles.chevrons}>
            <Feather name="chevron-up" size={13} color={link} />
            <Feather name="chevron-down" size={13} color={link} style={{ marginTop: -5 }} />
          </View>
        </View>
      </Pressable>
      <View style={styles.repeatSep} />
      <View style={{ flexDirection: 'row' }}>
        <Wheel testID="schedule-hour" values={HOURS24} value={hour} fallback={19} labelOf={label} onChange={(h) => commit(h, minute)} />
        <Wheel testID="schedule-minute" values={MINUTES5} value={minute} fallback={0} labelOf={label} onChange={(m) => commit(hour, m)} />
      </View>
      {menuOpen ? (
        <View testID="summary-repeat-menu" style={[styles.repeatMenu, { backgroundColor: mode === 'dark' ? 'rgba(43,46,57,0.98)' : 'rgba(255,255,255,0.98)' }]}>
          {choices.map((c, i) => (
            <Pressable key={c.days} testID={'summary-repeat-' + c.days} accessibilityRole="menuitem" accessibilityState={{ selected: c.days === interval }} onPress={() => pick(c.days)} style={tap([styles.repeatItem, i < choices.length - 1 && styles.repeatItemRule])}>
              <View style={styles.repeatCheck}>{c.days === interval ? <Feather name="check" size={18} color={ink} /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text style={styles.repeatItemText}>{c.label}</Text>
                {c.detail ? <Text style={styles.repeatDetail}>{c.detail}</Text> : null}
              </View>
            </Pressable>
          )).flatMap((row, i, all) => i < all.length - 1 ? [row, <View key={'sep' + i} style={styles.repeatSep} />] : [row])}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ ink, paper, well, quiet, alert, band, faint, link }) => StyleSheet.create({
  menuRowQuiet: { paddingVertical: 10, paddingHorizontal: 18 },
  menuTextQuiet: { color: quiet, fontSize: 13, lineHeight: 17 },
  menuConsequence: { color: ink, fontSize: 14, lineHeight: 19 },
  menuTextAlert: { color: alert },
  menuRow: { paddingVertical: 13, paddingHorizontal: 18 },
  identityRow: { paddingHorizontal: 18, paddingVertical: 8, gap: 12 },
  logoutRow: { flexDirection: 'row', alignItems: 'stretch' },
  logoutButton: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  accountMore: { width: 46, minHeight: 44, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  identityId: { flex: 1, paddingHorizontal: 0, paddingVertical: 0, alignSelf: 'stretch', justifyContent: 'center' },
  photoAvatar: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: band },
  photoPreview: { width: 40, height: 40, borderRadius: 20 },
  sheetWrap: { position: 'absolute', left: 12, right: 12, bottom: 28, gap: 8 },
  photoSheet: { borderRadius: 16, borderCurve: 'continuous', backgroundColor: paper, overflow: 'hidden' },
  sheetRow: { minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 14 },
  sheetText: { color: ink, fontSize: 17, lineHeight: 22, textAlign: 'center' },
  sheetRule: { height: StyleSheet.hairlineWidth, backgroundColor: faint, opacity: 0.4 },
  menuText: { color: ink, fontSize: 16, lineHeight: 21 },

  repeatSep: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(128,128,128,0.28)', marginLeft: 36 },
  repeatRow: { minHeight: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  repeatName: { color: quiet, fontSize: 16, lineHeight: 21 },
  repeatValue: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  repeatText: { color: link, fontSize: 16, lineHeight: 21, fontWeight: '500' },
  chevrons: { alignItems: 'center', justifyContent: 'center' },
  repeatMenu: { position: 'absolute', left: 0, right: 0, top: 46, zIndex: 4, borderRadius: 16, borderCurve: 'continuous', overflow: 'hidden', boxShadow: '0 12px 32px rgba(0,0,0,0.38)' },
  repeatItem: { minHeight: 48, paddingVertical: 10, paddingRight: 14, paddingLeft: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  repeatItemRule: {},
  repeatCheck: { width: 24, alignItems: 'center' },
  repeatItemText: { color: ink, fontSize: 16, lineHeight: 21 },
  repeatDetail: { color: quiet, fontSize: 13, lineHeight: 17, marginTop: 1 },
  wheelCol: { flex: 1, overflow: 'hidden' },
  wheelBand: { position: 'absolute', left: 4, right: 4, borderRadius: 8, backgroundColor: band },
  wheelRow: { height: WHEEL_ROW, justifyContent: 'center', paddingHorizontal: 6 },
  wheelText: { color: faint, fontSize: 20, lineHeight: 24, textAlign: 'center', fontVariant: ['tabular-nums'] },
  wheelTextOn: { color: ink, fontWeight: '600' },
  idRow: { flexDirection: 'row', alignItems: 'center' }, more: { paddingHorizontal: 14, paddingVertical: 12 },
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
