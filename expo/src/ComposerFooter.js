import { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { OutlineIcon, PlusIcon } from './OutlineIcons';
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
const slop = { top: 8, bottom: 8, left: 4, right: 4 };

/** The one composer: root chat and every reply popover render this, so replies keep text, photos, camera, drawing, paste and intents. */
export function ComposerFooter({ testID, onSend, disabled = false, persistDraft = false, compact = false, room = 0, autoFocus = false }) {
  const [draft, setDraftState] = useState(''), [photo, setPhoto] = useState(null), [sticker, setSticker] = useState(null), [drawOpen, setDrawOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [intent, setIntent] = useState('anytime'), [choiceAt, setChoiceAt] = useState(null), [timesOpen, setTimesOpen] = useState(false);
  const composerRef = useRef(null), inputRef = useRef(null), attachBusy = useRef(false);
  const [chrome, setChrome] = useState(0), boxH = useRef(0), inH = useRef(0);
  const growH = useComposerGrow(inputRef, draft);
  const syncChrome = () => setChrome(Math.max(0, boxH.current - inH.current));
  const composerArmed = useRef(false), { ink, paper, faint, mode, styles } = useTheme(makeStyles), insets = useSafeAreaInsets();
  useEffect(() => { if (!persistDraft) return undefined; let live = true; setDraftState(''); loadDraft(persistDraft).then((t) => { if (live) setDraftState(t); }); return () => { live = false; }; }, [persistDraft]);
  useEffect(() => {
    if (!autoFocus) return undefined;
    const id = setTimeout(() => { inputRef.current?.focus?.(); }, 40);
    return () => clearTimeout(id);
  }, [autoFocus]);
  useEffect(() => {
    if (!attachOpen || Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setAttachOpen(false); };
    const onDown = (e) => {
      const node = composerRef.current;
      if (node && typeof node.contains === 'function' && !node.contains(e.target)) setAttachOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown, true); };
  }, [attachOpen]);
  const setDraft = (next) => setDraftState((cur) => { const v = typeof next === 'function' ? next(cur) : next; if (persistDraft) saveDraft(v, persistDraft).catch(() => {}); return v; });
  const now = new Date(), columns = scheduledColumns(now), choices = columns.today.concat(columns.tomorrow), selectedAt = choices.find((at) => at.getTime() === choiceAt) ?? choices[0];
  const canSend = !disabled && (!!draft.trim() || photo || sticker);
  const send = async () => {
    if (!canSend) return;
    setAttachOpen(false);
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
  const chooseIntent = (id) => { setAttachOpen(false); setIntent(id); setTimesOpen(id === 'scheduled' && !(timesOpen && intent === id)); };
  const input = (
    <TextInput ref={inputRef} testID={testID} value={draft} onChangeText={setDraft} placeholder={composerPlaceholder(intent, selectedAt, now)} placeholderTextColor={faint} keyboardAppearance={mode} autoFocus={autoFocus} multiline onFocus={() => setAttachOpen(false)} onLayout={(e) => { inH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} style={[styles.input, { height: growH, maxHeight: composerInputMax(room, chrome) }]} />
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
    <View style={styles.intentSlot}>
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
  const attachItems = [
    ...(drawEnabled ? [{ id: 'attach-draw', label: 'Draw', icon: 'edit-3', onPress: () => { setAttachOpen(false); Keyboard.dismiss(); setDrawOpen(true); } }] : []),
    { id: 'attach-camera', label: 'Camera', icon: 'camera', onPress: () => { setAttachOpen(false); attach('camera'); } },
    { id: 'attach-photo', label: 'Photo', icon: 'image', onPress: () => { setAttachOpen(false); attach('library'); } },
  ];
  const cardGeo = compact ? null : composerCardGeometry({ os: Platform.OS, bottomInset: insets.bottom });
  const Shell = compact ? View : GlassPill;
  return (
    <View ref={composerRef} style={styles.wrap}>
      {attachOpen ? (
        <View testID="attach-popover" style={[styles.attachPopover, !compact && { left: cardGeo.marginHorizontal }]}>
          <GlassPill style={styles.attachPopoverCard}>
            {attachItems.map((item) => (
              <Pressable key={item.id} testID={item.id} accessibilityRole="button" accessibilityLabel={item.label} onPress={item.onPress} hitSlop={4} style={tap(styles.attachRow)}>
                <OutlineIcon name={item.icon} size={18} color={ink} />
                <Text numberOfLines={1} style={styles.attachRowLabel}>{item.label}</Text>
              </Pressable>
            ))}
          </GlassPill>
        </View>
      ) : null}
      <Shell onLayout={(e) => { boxH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} testID={compact ? undefined : 'composer-bar'} style={compact ? styles.compact : [styles.composer, cardGeo]}>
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
        <View style={styles.boxTools}>
          <Pressable testID="attach-menu" accessibilityRole="button" accessibilityLabel="Attach" accessibilityState={{ expanded: attachOpen }} onPress={() => setAttachOpen((v) => !v)} hitSlop={6} style={tap(styles.attachButton, attachOpen && styles.attachButtonOn)}>
            <PlusIcon size={19} color={ink} />
          </Pressable>
          {intents}
          <Pressable testID={`send${compact ? '-' + testID : ''}`} accessibilityRole="button" accessibilityLabel="Send" disabled={!canSend} onPress={send} hitSlop={6} style={tap(styles.send, canSend && styles.sendReady)}>
            <OutlineIcon name="send" size={16} color={canSend ? paper : faint} />
          </Pressable>
        </View>
        <DrawModal visible={drawOpen} onCancel={() => setDrawOpen(false)} onDone={(dataUri) => { setDrawOpen(false); const next = messageSticker(dataUri); if (next) { setPhoto(null); setSticker(next); } }} />
      </Shell>
    </View>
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
        {[['Today', columns.today, 0], ['Tomorrow', columns.tomorrow, columns.today.length]].map(([title, slots, offset]) => (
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
  wrap: { position: 'relative' },
  attachPopover: { position: 'absolute', bottom: '100%', left: 0, marginBottom: 6, zIndex: 20, minWidth: 148 },
  attachPopoverCard: { borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', paddingVertical: 4 },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 16 },
  attachRowLabel: { color: ink, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  intentSlot: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'center', gap: 4 },
  intentWord: { flexShrink: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 16, borderCurve: 'continuous' },
  intentOn: { backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.88)', boxShadow: mode === 'dark' ? undefined : '0 1px 4px rgba(0,0,0,0.06)' },
  intentText: { color: quiet, fontSize: 13, lineHeight: 17 },
  intentTextSelected: { color: ink, fontWeight: '600' },
  choices: { padding: 8, paddingBottom: 0 },
  choiceColumns: { flexDirection: 'row', gap: 8 }, choiceCol: { maxHeight: 220 },
  choiceRow: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous' }, choiceRowOn: { backgroundColor: band },
  choiceText: { color: ink, fontSize: 15, lineHeight: 20 }, choiceTextOn: { fontWeight: '700' },
  composer: { marginTop: 10, marginBottom: 10, overflow: 'hidden', boxShadow: mode === 'dark' ? '0 0 0 0.5px rgba(255,255,255,0.18), 0 10px 28px rgba(0,0,0,0.45)' : '0 0 0 0.5px rgba(255,255,255,0.78), 0 10px 28px rgba(0,0,0,0.10)' },
  compact: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: mode === 'dark' ? 'rgba(26,31,43,0.92)' : 'rgba(255,255,255,0.92)', boxShadow: mode === 'dark' ? `0 0 0 0.5px ${edge}, 0 8px 20px rgba(0,0,0,0.4)` : '0 0 0 0.5px rgba(255,255,255,0.85), 0 8px 20px rgba(0,0,0,0.08)' },
  previewWrap: { paddingTop: 12, paddingHorizontal: 12 },
  preview: { width: 120, height: 88, borderRadius: 12, backgroundColor: '#f3f3f3' },
  previewClear: { position: 'absolute', top: 18, left: 104, width: 22, height: 22, borderRadius: 11, backgroundColor: paper, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, fontSize: 16, lineHeight: 21, color: ink, outlineStyle: 'none' },
  boxTools: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 10 },
  attachButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.64)' },
  attachButtonOn: { backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.92)' },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.64)' },
  sendReady: { backgroundColor: ink },
});
