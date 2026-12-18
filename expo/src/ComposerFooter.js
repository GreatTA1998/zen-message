import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Keyboard, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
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
import { INK_PILL_HEIGHT, INK_PILL_PAD, INK_PILL_SPRING, clamp, inkPillPalette, compactDeferLabel, inkSendTone, intentIndex, rubberBand, slotWidth, snapSlot } from './inkPill';
const slop = { top: 8, bottom: 8, left: 4, right: 4 };

/** The one composer: root chat and every reply popover render this, so replies keep text, photos, camera, drawing, paste and intents. */
export function ComposerFooter({ testID, onSend, disabled = false, persistDraft = false, compact = false, room = 0, autoFocus = false, attachOpen = false, onAttachMenu }) {
  const [draft, setDraftState] = useState(''), [photo, setPhoto] = useState(null), [sticker, setSticker] = useState(null), [drawOpen, setDrawOpen] = useState(false);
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
  const setDraft = (next) => setDraftState((cur) => { const v = typeof next === 'function' ? next(cur) : next; if (persistDraft) saveDraft(v, persistDraft).catch(() => {}); return v; });
  const now = new Date(), columns = scheduledColumns(now), choices = columns.today.concat(columns.tomorrow), selectedAt = choices.find((at) => at.getTime() === choiceAt) ?? choices[0];
  const canSend = !disabled && (!!draft.trim() || photo || sticker);
  const send = async () => {
    if (!canSend) return;
    onAttachMenu?.(testID, null);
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
  const chooseIntent = (id, { fromDrag = false } = {}) => {
    onAttachMenu?.(testID, null);
    if (id !== intent) tick();
    setIntent(id);
    if (fromDrag) setTimesOpen(id === 'scheduled');
    else setTimesOpen(id === 'scheduled' && !(timesOpen && intent === id));
  };
  const previewIntent = (id) => {
    onAttachMenu?.(testID, null);
    setIntent(id);
    setTimesOpen(false);
  };
  const activeIndex = intentIndex(INTENTS, intent);
  const sendTone = canSend ? inkSendTone(mode, activeIndex) : null;
  const input = (
    <TextInput ref={inputRef} testID={testID} value={draft} onChangeText={setDraft} placeholder={composerPlaceholder(intent, selectedAt, now)} placeholderTextColor={faint} keyboardAppearance={mode} autoFocus={autoFocus} multiline onFocus={() => onAttachMenu?.(testID, null)} onLayout={(e) => { inH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} style={[styles.input, { height: growH, maxHeight: composerInputMax(room, chrome) }]} />
  );
  const pasteableInput = Platform.OS === 'web' ? input : (
    <TextInputWrapper onPaste={(payload) => {
      if (payload?.type !== 'images' || !payload.uris?.length) return;
      onPastePhoto({ uris: payload.uris });
    }}>
      {input}
    </TextInputWrapper>
  );

  const attachItems = [
    ...(drawEnabled ? [{ id: 'attach-draw', label: 'Draw', icon: 'edit-3', onPress: () => { onAttachMenu?.(testID, null); Keyboard.dismiss(); setDrawOpen(true); } }] : []),
    { id: 'attach-camera', label: 'Camera', icon: 'camera', onPress: () => { onAttachMenu?.(testID, null); attach('camera'); } },
    { id: 'attach-photo', label: 'Photo', icon: 'image', onPress: () => { onAttachMenu?.(testID, null); attach('library'); } },
  ];
  const toggleAttach = () => {
    if (attachOpen) { onAttachMenu?.(testID, null); return; }
    composerRef.current?.measureInWindow?.((x, y, width, height) => { const inset = cardGeo?.marginHorizontal ?? 0; onAttachMenu?.(testID, { x: x + inset, y, width: width - inset, height }, attachItems); });
  };
  const cardGeo = compact ? null : composerCardGeometry({ os: Platform.OS, bottomInset: insets.bottom });
  const Shell = compact ? View : GlassPill;
  return (
    <View ref={composerRef} style={styles.wrap}>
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
          <Pressable testID="attach-menu" accessibilityRole="button" accessibilityLabel="Attach" accessibilityState={{ expanded: attachOpen }} onPress={toggleAttach} hitSlop={6} style={tap(styles.attachButton, attachOpen && styles.attachButtonOn)}>
            <PlusIcon size={19} color={ink} />
          </Pressable>
          <InkPillSwitcher intent={intent} activeIndex={activeIndex} mode={mode} timesOpen={timesOpen} deferLabel={compactDeferLabel(choiceLabel(selectedAt, now))} onSelect={chooseIntent} onPreview={previewIntent} styles={styles} />
          <Pressable testID={`send${compact ? '-' + testID : ''}`} accessibilityRole="button" accessibilityLabel="Send" disabled={!canSend} onPress={send} hitSlop={6} style={tap(styles.send, canSend && styles.sendReady, sendTone && { backgroundColor: sendTone.bg })}>
            <OutlineIcon name="send" size={16} color={sendTone ? sendTone.fg : canSend ? paper : faint} />
          </Pressable>
        </View>
        <DrawModal visible={drawOpen} onCancel={() => setDrawOpen(false)} onDone={(dataUri) => { setDrawOpen(false); const next = messageSticker(dataUri); if (next) { setPhoto(null); setSticker(next); } }} />
      </Shell>
    </View>
  );
}

/** Option A ("Ink Pill") slidable delivery-mode switcher: drag or tap across zen | defer | live with spring physics. */
function InkPillSwitcher({ intent, activeIndex, mode, timesOpen, deferLabel, onSelect, onPreview, styles }) {
  const palette = inkPillPalette(mode);
  const count = INTENTS.length, maxIdx = count - 1;
  const pos = useSharedValue(activeIndex);
  const dragging = useSharedValue(0);
  const slotWShared = useSharedValue(0);
  const livePulse = useSharedValue(1);
  const [slotPx, setSlotPx] = useState(0);
  const slotWRef = useRef(0), isDraggingRef = useRef(false), dragStartRef = useRef(activeIndex), dragNearRef = useRef(activeIndex);
  const cbRef = useRef({ onSelect, onPreview });
  cbRef.current = { onSelect, onPreview };

  useEffect(() => {
    if (!isDraggingRef.current) pos.value = withSpring(activeIndex, INK_PILL_SPRING);
  }, [activeIndex, pos]);

  useEffect(() => {
    if (activeIndex === 2) {
      livePulse.value = 1;
      livePulse.value = withRepeat(
        withSequence(
          withTiming(0.45, { duration: 800, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
        ),
        -1,
        false,
      );
    } else {
      livePulse.value = 1;
    }
  }, [activeIndex, livePulse]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dx) > 4 && Math.abs(gs.dx) > Math.abs(gs.dy) * 0.8,
    onMoveShouldSetPanResponderCapture: (_, gs) => Math.abs(gs.dx) > 4 && Math.abs(gs.dx) > Math.abs(gs.dy) * 0.8,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      isDraggingRef.current = true;
      dragStartRef.current = pos.value;
      dragNearRef.current = clamp(Math.round(pos.value), 0, maxIdx);
      dragging.value = withTiming(1, { duration: 90 });
    },
    onPanResponderMove: (_, gs) => {
      const sw = slotWRef.current;
      if (sw <= 0) return;
      const nextPos = rubberBand(dragStartRef.current + gs.dx / sw, maxIdx);
      pos.value = nextPos;
      const near = clamp(Math.round(nextPos), 0, maxIdx);
      if (near !== dragNearRef.current) {
        dragNearRef.current = near;
        tick();
        cbRef.current.onPreview(INTENTS[near].id);
      }
    },
    onPanResponderRelease: (_, gs) => {
      isDraggingRef.current = false;
      dragging.value = withTiming(0, { duration: 120 });
      const sw = slotWRef.current;
      const velSlots = sw > 0 ? (gs.vx * 1000) / sw : 0;
      const target = snapSlot(pos.value, velSlots, maxIdx);
      pos.value = withSpring(target, INK_PILL_SPRING);
      cbRef.current.onSelect(INTENTS[target].id, { fromDrag: true });
    },
    onPanResponderTerminate: () => {
      isDraggingRef.current = false;
      dragging.value = withTiming(0, { duration: 120 });
      const target = clamp(Math.round(pos.value), 0, maxIdx);
      pos.value = withSpring(target, INK_PILL_SPRING);
      cbRef.current.onSelect(INTENTS[target].id, { fromDrag: true });
    },
  }), [dragging, maxIdx, pos]);

  const thumbFx = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(pos.value, [0, 1, 2], palette.fill),
    transform: [
      { translateX: pos.value * slotWShared.value },
      { scaleX: 1 + dragging.value * 0.04 },
    ],
  }), [palette]);

  const liveDotFx = useAnimatedStyle(() => ({
    opacity: livePulse.value,
    transform: [{ scale: 0.64 + 0.36 * livePulse.value }],
  }));

  const labelFx0 = useAnimatedStyle(() => ({ color: interpolateColor(pos.value, [0, 0.55, 1], [palette.text[0], palette.inactiveText, palette.inactiveText]) }), [palette]);
  const labelFx1 = useAnimatedStyle(() => ({ color: interpolateColor(pos.value, [0, 0.45, 1, 1.55, 2], [palette.inactiveText, palette.inactiveText, palette.text[1], palette.inactiveText, palette.inactiveText]) }), [palette]);
  const labelFx2 = useAnimatedStyle(() => ({ color: interpolateColor(pos.value, [1, 1.45, 2], [palette.inactiveText, palette.inactiveText, palette.text[2]]) }), [palette]);
  const labelFx = [labelFx0, labelFx1, labelFx2];

  const onTrackLayout = (e) => {
    const sw = slotWidth(e.nativeEvent.layout.width, count, INK_PILL_PAD);
    if (sw > 0 && Math.abs(sw - slotWRef.current) > 0.25) {
      slotWRef.current = sw;
      slotWShared.value = sw;
      setSlotPx(sw);
    }
  };

  return (
    <View testID="intent-switcher" onLayout={onTrackLayout} {...panResponder.panHandlers} style={[styles.intentSlot, { backgroundColor: palette.trackBg, boxShadow: palette.trackShadow }]}>
      <Animated.View pointerEvents="none" testID="intent-thumb" style={[styles.inkThumb, { width: slotPx || '33.333%', boxShadow: palette.thumbShadow }, thumbFx]}>
        {activeIndex === 2 ? <Animated.View testID="intent-live-dot" style={[styles.liveDot, { backgroundColor: palette.liveDot }, liveDotFx]} /> : null}
      </Animated.View>
      {INTENTS.map((item, idx) => {
        const selected = item.id === intent;
        return (
          <Pressable key={item.id} testID={`intent-${item.id}`} accessibilityRole="button" accessibilityState={{ selected, expanded: item.id === 'scheduled' ? timesOpen : undefined }} onPress={() => onSelect(item.id)} hitSlop={slop} style={styles.intentWord}>
            <Animated.Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.intentText, selected && styles.intentTextSelected, labelFx[idx]]}>
              {item.id === 'scheduled' && selected ? deferLabel : item.label}
            </Animated.Text>
          </Pressable>
        );
      })}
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

const makeStyles = ({ ink, quiet, paper, band, edge, mode }) => StyleSheet.create({
  wrap: { position: 'relative' },
  intentSlot: { position: 'relative', flex: 1, minWidth: 0, height: INK_PILL_HEIGHT, flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', padding: INK_PILL_PAD, borderRadius: 999, userSelect: 'none', touchAction: 'none', cursor: 'grab' },
  inkThumb: { position: 'absolute', top: INK_PILL_PAD, bottom: INK_PILL_PAD, left: INK_PILL_PAD, borderRadius: 999 },
  liveDot: { position: 'absolute', right: 9, top: '50%', width: 6, height: 6, marginTop: -3, borderRadius: 3 },
  intentWord: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 999 },
  intentText: { color: quiet, fontSize: 13.5, lineHeight: 17, fontWeight: '500', letterSpacing: 0.1 },
  intentTextSelected: { fontWeight: '600' },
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
