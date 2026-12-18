import { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OutlineIcon } from './OutlineIcons';
import { TextInputWrapper } from 'expo-paste-input';
import { composerInputMax } from './replies';
import { useComposerGrow } from './composerGrow';
import { INTENTS, choiceLabel, composerPlaceholder, dayPhrase, messageSticker, scheduledColumns } from './delivery';
import { useTheme, tap } from './chatTheme';
import { GlassPill } from './GlassPill';
import { appendPastedText, captionTextFromClipboard, imageFilesFromClipboardData, photoFromPastePayload, plainTextFromClipboardData, shouldHandleComposerPaste } from './clipboardPhoto';
import { pickCameraPhoto, pickLibraryPhoto } from './pickPhoto';
import { loadDraft, saveDraft } from './session';
import { DrawModal } from './DrawModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { composerCardGeometry } from './composerGeometry';
import { tick } from './feedback';
const slop = { top: 8, bottom: 8, left: 3, right: 3 };

/** The one composer: root chat and every reply popover render this, so replies keep text, photos, camera, drawing, paste and intents. */
export function ComposerFooter({ testID, onSend, disabled = false, persistDraft = false, compact = false, room = 0 }) {
  const [draft, setDraftState] = useState(''), [photo, setPhoto] = useState(null), [sticker, setSticker] = useState(null), [drawOpen, setDrawOpen] = useState(false);
  const [intent, setIntent] = useState('anytime'), [choiceAt, setChoiceAt] = useState(null), [timesOpen, setTimesOpen] = useState(false);
  const composerRef = useRef(null), inputRef = useRef(null), attachBusy = useRef(false);
  const [chrome, setChrome] = useState(0), boxH = useRef(0), inH = useRef(0);
  const growH = useComposerGrow(inputRef, draft);
  const syncChrome = () => setChrome(Math.max(0, boxH.current - inH.current));
  const composerArmed = useRef(false), { ink, paper, faint, mode, styles } = useTheme(makeStyles), insets = useSafeAreaInsets();
  useEffect(() => { if (!persistDraft) return undefined; let live = true; setDraftState(''); loadDraft(persistDraft).then((t) => { if (live) setDraftState(t); }); return () => { live = false; }; }, [persistDraft]);
  const setDraft = (next) => setDraftState((cur) => { const v = typeof next === 'function' ? next(cur) : next; if (persistDraft) saveDraft(v, persistDraft).catch(() => {}); return v; });
  const now = new Date(), columns = scheduledColumns(now), choices = columns.today.concat(columns.tomorrow), selectedAt = choices.find((at) => at.getTime() === choiceAt) ?? choices[0];
  const canSend = !disabled && (!!draft.trim() || photo || sticker);
  const send = async () => {
    if (!canSend) return;
    const sent = await onSend({ body: draft.trim(), photo: sticker ? null : photo, sticker, intent, releaseAt: intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() : null });
    if (sent === false) return;
    tick(); setDraft(''); setPhoto(null); setSticker(null);
  };
  const attach = async (source) => { if (attachBusy.current) return; attachBusy.current = true; try { const [next, ...rest] = source === 'camera' ? [await pickCameraPhoto()] : await pickLibraryPhoto(true); if (rest.length) { for (const extra of [next, ...rest]) if (extra) await onSend({ body: '', photo: extra, sticker: null, intent, releaseAt: intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() : null }); } else if (next) { setSticker(null); setPhoto(next); } } catch (error) { console.warn(error); } finally { attachBusy.current = false; } };
  const onPastePhoto = async (payload) => {
    if (attachBusy.current) return;
    attachBusy.current = true;
    try {
      const next = await photoFromPastePayload(payload);
      if (next) { setSticker(null); setPhoto(next); }
      let text = captionTextFromClipboard(payload?.text || '');
      if (!text && payload?.uris?.length) text = captionTextFromClipboard(await import('expo-clipboard').then((m) => m.getStringAsync()).catch(console.debug));
      if (text) setDraft((current) => appendPastedText(current, text));
    } finally { attachBusy.current = false; }
  };
  const pasteRef = useRef(onPastePhoto); pasteRef.current = onPastePhoto;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
    const onFocusIn = (e) => { composerArmed.current = shouldHandleComposerPaste(composerRef.current, e.target, e.target, false); };
    const onPointerDown = (e) => { if (shouldHandleComposerPaste(composerRef.current, e.target, e.target, false)) composerArmed.current = true; };
    const onPaste = (e) => {
      if (!shouldHandleComposerPaste(composerRef.current, e.target, document.activeElement, composerArmed.current)) return;
      if (!imageFilesFromClipboardData(e.clipboardData).length) return;
      e.preventDefault();
      pasteRef.current({ clipboardData: e.clipboardData, text: captionTextFromClipboard(plainTextFromClipboardData(e.clipboardData)) });
    };
    const subs = [['paste', onPaste], ['focusin', onFocusIn], ['pointerdown', onPointerDown, true]];
    subs.forEach(([name, fn, capture]) => document.addEventListener(name, fn, capture));
    return () => subs.forEach(([name, fn, capture]) => document.removeEventListener(name, fn, capture));
  }, []);
  const drawEnabled = Platform.OS !== 'android';
  const chooseIntent = (id) => { setIntent(id); setTimesOpen(id === 'scheduled' && !(timesOpen && intent === id)); };
  const input = (
    <TextInput ref={inputRef} testID={testID} value={draft} onChangeText={setDraft} placeholder={composerPlaceholder(intent, selectedAt, now)} placeholderTextColor={faint} keyboardAppearance={mode} multiline onLayout={(e) => { inH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} style={[styles.input, { height: growH, maxHeight: composerInputMax(room, chrome) }]} />
  );
  const pasteableInput = Platform.OS === 'web' ? input : (
    <TextInputWrapper onPaste={(payload) => {
      if (payload?.type !== 'images' || !payload.uris?.length) return;
      onPastePhoto({ uris: payload.uris });
    }}>
      {input}
    </TextInputWrapper>
  );

  const intents = (
    <View style={[styles.intentSlot, compact && styles.intentRow]}>
      {INTENTS.map((item) => {
        const selected = item.id === intent;
        return (
          <Pressable key={item.id} testID={`intent-${item.id}`} accessibilityRole="button" accessibilityState={{ selected, expanded: item.id === 'scheduled' ? timesOpen : undefined }} onPress={() => chooseIntent(item.id)} hitSlop={slop} style={tap(styles.intentWord, selected && styles.intentOn)}>
            <Text numberOfLines={1} style={[styles.intentText, selected && styles.intentTextSelected]}>
              {item.id === 'scheduled' && selected ? choiceLabel(selectedAt, now) : item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
  const Shell = compact ? View : GlassPill;
  return (
    <Shell ref={composerRef} onLayout={(e) => { boxH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} testID={compact ? undefined : 'composer-bar'} style={compact ? styles.compact : [styles.composer, composerCardGeometry({ os: Platform.OS, bottomInset: insets.bottom })]}>
      {timesOpen ? <ScheduledChoices columns={columns} choiceAt={choiceAt} selectedAt={selectedAt} onChoice={(at) => { setChoiceAt(at); setTimesOpen(false); }} /> : null}
      {photo || sticker ? (
        <View style={styles.previewWrap}>
          <Image testID={photo ? 'photo-preview' : 'draw-preview'} source={{ uri: photo || sticker }} resizeMode={photo ? 'cover' : 'contain'} style={styles.preview} />
          <Pressable testID={photo ? 'photo-clear' : 'draw-clear'} accessibilityRole="button" accessibilityLabel={photo ? 'Remove photo' : 'Remove drawing'} onPress={() => (photo ? setPhoto : setSticker)(null)} hitSlop={11} style={tap(styles.previewClear)}>
            <Feather name="x" size={14} color={ink} />
          </Pressable>
        </View>
      ) : null}
      {pasteableInput}
      {compact ? intents : null}
      <View style={styles.boxTools}>
        {drawEnabled ? (
          <Pressable testID="attach-draw" accessibilityRole="button" accessibilityLabel="Draw" onPress={() => { Keyboard.dismiss(); setDrawOpen(true); }} hitSlop={6} style={tap(styles.photoButton)}>
            <OutlineIcon name="brush" size={22} color={ink} />
          </Pressable>
        ) : null}
        {[['attach-camera', 'Camera', () => attach('camera'), 'camera'], ['attach-photo', 'Photo', () => attach('library'), 'image']].map(([id, label, press, icon]) => (
          <Pressable key={id} testID={id} accessibilityRole="button" accessibilityLabel={label} onPress={press} hitSlop={6} style={tap(styles.photoButton)}>
            <OutlineIcon name={icon} size={22} color={ink} />
          </Pressable>
        ))}
        {compact ? null : intents}
        <Pressable testID={`send${compact ? '-' + testID : ''}`} accessibilityRole="button" accessibilityLabel="Send" disabled={!canSend} onPress={send} hitSlop={4} style={tap(styles.send, canSend && styles.sendReady, compact && styles.sendEnd)}>
          <OutlineIcon name="send" size={18} color={canSend ? paper : faint} />
        </Pressable>
      </View>
      <DrawModal visible={drawOpen} onCancel={() => setDrawOpen(false)} onDone={(dataUri) => { setDrawOpen(false); const next = messageSticker(dataUri); if (next) { setPhoto(null); setSticker(next); } }} />
    </Shell>
  );
}

/** Flexible time grid, inline at the top of whichever composer chose it (root or reply). */
function ScheduledChoices({ columns, choiceAt, selectedAt, onChoice }) {
  const { styles } = useTheme(makeStyles);
  const choiceCell = (at, index) => {
    const on = (choiceAt ?? selectedAt?.getTime()) === at.getTime();
    return (
      <Pressable key={at.getTime()} testID={`choice-${index}`} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChoice(at.getTime())} style={tap(styles.choiceRow, on && styles.choiceRowOn)}>
        <Text numberOfLines={1} style={[styles.choiceText, on && styles.choiceTextOn]}>{dayPhrase(at.getHours()).replace(' ', '')}</Text>
      </Pressable>
    );
  };

  return (
    <View testID="scheduled-choices" style={styles.choices}>
      <View style={styles.choiceColumns}>
        {[['Today', columns.today, 0], ['Tomorrow', columns.tomorrow, columns.today.length]].map(([title, slots, offset], col) => (
          <View key={title} style={{ flex: 1 }}>
            <Text style={[styles.choiceText, styles.choiceTextOn, styles.choiceRow]}>{title}</Text>
            <ScrollView style={styles.choiceCol} keyboardShouldPersistTaps="handled">{slots.map((at, i) => choiceCell(at, offset + i))}</ScrollView>
          </View>
        ))}
      </View>
    </View>
  );
}

const makeStyles = ({ ink, quiet, paper, well, band, edge, mode }) => StyleSheet.create({
  intentSlot: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 6, rowGap: 4 },
  intentWord: { minWidth: 38, maxWidth: '100%', alignItems: 'center', justifyContent: 'center', paddingVertical: 5, paddingHorizontal: 11, borderRadius: 16, borderCurve: 'continuous' }, intentOn: { backgroundColor: mode === 'dark' ? band : 'rgba(60,60,67,0.08)' },
  intentText: { color: quiet, fontSize: 14, lineHeight: 18 }, intentTextSelected: { color: ink, fontWeight: '600' },
  choices: { padding: 8, paddingBottom: 0 }, intentRow: { flexBasis: 'auto', justifyContent: 'flex-start', paddingHorizontal: 12 }, sendEnd: { marginLeft: 'auto' },
  choiceColumns: { flexDirection: 'row', gap: 8 }, choiceCol: { maxHeight: 220 },
  choiceRow: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous' }, choiceRowOn: { backgroundColor: band },
  choiceText: { color: ink, fontSize: 15, lineHeight: 20 }, choiceTextOn: { fontWeight: '700' },
  composer: { marginTop: 10, marginBottom: 10, overflow: 'hidden', boxShadow: mode === 'dark' ? '0 0 0 0.5px rgba(255,255,255,0.12), 0 10px 28px rgba(0,0,0,0.45)' : '0 0 0 0.5px rgba(60,60,67,0.12), 0 1px 2px rgba(0,0,0,0.04), 0 10px 28px rgba(0,0,0,0.08)' },
  compact: { borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: well, boxShadow: `0 0 0 1px ${edge}` },
  previewWrap: { paddingTop: 12, paddingHorizontal: 12 },
  preview: { width: 120, height: 88, borderRadius: 12, backgroundColor: '#f3f3f3' },
  previewClear: { position: 'absolute', top: 18, left: 104, width: 22, height: 22, borderRadius: 11, backgroundColor: paper, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, fontSize: 17, lineHeight: 22, color: ink, outlineStyle: 'none' },
  boxTools: { flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 10, paddingTop: 2, paddingBottom: 10 },
  photoButton: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center' },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: well },
  sendReady: { backgroundColor: ink },
});