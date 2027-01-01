import { useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useTheme, tap } from './chatTheme';
import { DrawModal } from './DrawModal';
import { pickLibraryPhoto } from './pickPhoto';
import { reportShot } from './bugReport';
import { Toggle } from './Toggle';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { releaseFacts } from './appUpdate';
import { diagnosticsText } from './telemetry';
import { nativeApplicationVersion } from './installedVersion.js';

const expo = Constants.expoConfig;

/** Give feedback page sheet (with a collapsed Diagnostics subsection at the bottom): one attachment card (portrait screenshot + its control rail), a compact note, and Send. */
export function BugReportSheet({ visible, report, onChange, onClose, onSend }) {
  const [note, setNote] = useState(''), [diag, setDiag] = useState(false), [busy, setBusy] = useState(false), [drawing, setDrawing] = useState(false), { ink, paper, faint, placeholder, quiet, mode, styles } = useTheme(makeStyles);
  const insets = useSafeAreaInsets();
  const { raw, masked, plain } = report || {}, base = plain ? raw : masked, shot = reportShot(report), ready = !busy && Boolean(note.trim() || shot);
  const f = releaseFacts(expo, Updates.createdAt, Updates.updateId, Constants.nativeBuildVersion);
  const native = nativeApplicationVersion(Platform.OS);
  const diagText = [`Build ${native.version || f.version} (${native.build || f.build})`, `Update ${f.hash}${Updates.isEmbeddedLaunch ? ' (built-in)' : ''}`, f.when && `Updated ${f.when}`, `Runtime ${Updates.runtimeVersion ? String(Updates.runtimeVersion).slice(0, 8) : '—'} · channel ${Platform.OS === 'web' ? 'web' : Updates.channel || 'none'}`, ...diagnosticsText().split('\n').slice(2)].filter(Boolean).join('\n');
  const send = async () => { setBusy(true); try { await onSend({ note, shot }); setNote(''); } finally { setBusy(false); } };
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View testID="bug-report" style={[styles.sheet, Platform.OS === 'android' && { paddingBottom: 16 + insets.bottom }]}>
        <View style={styles.head}>
          <Pressable testID="bug-cancel" accessibilityRole="button" onPress={onClose} hitSlop={8} style={tap(styles.side)}><Text style={styles.action}>Cancel</Text></Pressable>
          <Text style={styles.title}>Give feedback</Text>
          <View style={styles.side} />
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
        {shot ? (
          <View testID="bug-card" style={styles.card}>
            <Pressable testID="bug-shot" accessibilityRole="button" accessibilityLabel="Draw on screenshot" onPress={() => setDrawing(true)} style={tap(styles.thumbWrap)}>
              <Image source={{ uri: shot }} resizeMode="cover" style={styles.shot} />
            </Pressable>
            <View style={styles.rail}>
              {raw !== masked ? <Toggle testID="bug-unmask" label={plain ? 'Reveal messages' : 'Mask all messages'} icon="eye" value={!plain} onChange={(masking) => onChange({ plain: !masking, drawn: null })} text={plain ? 'Reveal messages' : 'Mask all messages'} style={styles.toggle} textStyle={styles.toggleText} /> : null}
              <Pressable testID="bug-draw" accessibilityRole="button" onPress={() => setDrawing(true)} style={tap(styles.pill)}><Feather name="edit-2" size={15} color={ink} /><Text style={styles.pillText}>Tap to draw</Text></Pressable>
              <Pressable testID="bug-shot-clear" accessibilityRole="button" accessibilityLabel="Remove screenshot" onPress={() => onChange({ attached: false, drawn: null })} style={tap(styles.pill)}><Feather name="trash-2" size={15} color={quiet} /><Text style={[styles.pillText, { color: quiet }]}>Remove</Text></Pressable>
            </View>
          </View>
        ) : base ? (
          <Pressable testID="bug-attach" accessibilityRole="button" onPress={() => onChange({ attached: true })} style={tap(styles.attach)}>
            <Image source={{ uri: base }} resizeMode="cover" style={styles.thumb} /><Text style={[styles.action, { flex: 1 }]}>Attach screenshot</Text><Feather name="plus" size={18} color={ink} />
          </Pressable>
        ) : (
          <Pressable testID="bug-pick" accessibilityRole="button" onPress={async () => { const p = await pickLibraryPhoto().catch(console.debug); if (p) onChange({ raw: p, masked: p, attached: true, drawn: null }); }} style={tap(styles.attach, styles.pick)}>
            <Feather name="image" size={20} color={ink} /><Text style={styles.action}>Add a screenshot</Text>
          </Pressable>
        )}
        <TextInput testID="bug-note" value={note} onChangeText={setNote} placeholder="What felt broken or confusing?" placeholderTextColor={placeholder} keyboardAppearance={mode} multiline style={styles.note} />
        <Pressable testID="bug-send" accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={send} style={tap(styles.send, ready && styles.sendReady)}>
          {busy ? <ActivityIndicator color={paper} /> : <Text style={[styles.sendText, ready && styles.sendTextReady]}>Send report</Text>}
        </Pressable>
        <View style={styles.diagSection}>
          <Pressable testID="show-diagnostics" accessibilityRole="button" accessibilityLabel="Diagnostics" accessibilityState={{ expanded: diag }} onPress={() => setDiag((v) => !v)} hitSlop={6} style={tap(styles.diagToggle)}>
            <Text style={styles.diagLabel}>Diagnostics</Text>
            <Feather name={diag ? 'chevron-up' : 'chevron-down'} size={16} color={quiet} />
          </Pressable>
          {diag ? (
            <View testID="diagnostics-panel" style={styles.diag}>
              <Text selectable testID="diagnostics-text" style={styles.diagText}>{diagText}</Text>
              <Pressable testID="copy-diagnostics" accessibilityRole="button" accessibilityLabel="Copy diagnostics" onPress={() => { Clipboard.setStringAsync(diagText).catch(console.debug); }} hitSlop={6} style={tap(styles.copy)}><Text style={styles.copyText}>Copy</Text></Pressable>
            </View>
          ) : null}
        </View>
        </ScrollView>
      </View>
      <DrawModal visible={drawing} backgroundUri={shot} onCancel={() => setDrawing(false)} onDone={(uri) => { setDrawing(false); onChange({ drawn: uri }); }} />
    </Modal>
  );
}

const makeStyles = ({ ink, paper, well, faint, quiet, band }) => StyleSheet.create({
  sheet: { flex: 1, backgroundColor: paper, padding: 16, gap: 14 }, body: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, side: { minWidth: 64 },
  title: { color: ink, fontSize: 17, fontWeight: '600' }, action: { color: ink, fontSize: 16 },
  card: { flexDirection: 'row', gap: 14, padding: 12, borderRadius: 20, borderCurve: 'continuous', backgroundColor: well },
  thumbWrap: { width: 140, aspectRatio: 9 / 19.5, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: paper }, shot: { flex: 1 },
  rail: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 14 },
  toggle: { flexShrink: 1, alignItems: 'center' }, toggleText: { flexShrink: 1, fontSize: 15, lineHeight: 19 },
  pill: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 22, backgroundColor: band }, pillText: { color: ink, fontSize: 15, fontWeight: '600' },
  attach: { height: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 18, borderCurve: 'continuous', backgroundColor: well },
  pick: { justifyContent: 'center', gap: 8 }, thumb: { width: 36, height: 52, borderRadius: 6 },
  note: { height: 112, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: well, color: ink, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
  send: { height: 52, borderRadius: 14, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: well },
  diagSection: { marginTop: 10, gap: 8 },
  diagToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 }, diagLabel: { color: quiet, fontSize: 14, lineHeight: 18 },
  diag: { padding: 12, gap: 10, borderRadius: 14, borderCurve: 'continuous', backgroundColor: well }, diagText: { color: quiet, fontSize: 13, lineHeight: 17 },
  copy: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, backgroundColor: ink }, copyText: { color: paper, fontSize: 14, fontWeight: '600' },
  sendReady: { backgroundColor: ink }, sendText: { color: faint, fontSize: 17, fontWeight: '600' }, sendTextReady: { color: paper },
});
