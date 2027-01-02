import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Keyboard, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { OutlineIcon, PlusIcon } from './OutlineIcons';
import { TextInputWrapper } from 'expo-paste-input';
import { composerInputMax } from './replies';
import { useComposerGrow } from './composerGrow';
import { INTENTS, choiceLabel, composerPlaceholder, dayPhrase, messageSticker, scheduledColumns } from './delivery';
import { Redact, useTheme, tap, web } from './chatTheme';
import { GlassPill, GlassLens, hasNativeGlass } from './GlassPill';
import { useTune } from './devTuner'; // TEMP-TUNER
import { appendPastedText, captionTextFromClipboard, imageFilesFromClipboardData, photoFromPastePayload, plainTextFromClipboardData, shouldHandleComposerPaste } from './clipboardPhoto';
import { pickCameraPhoto, pickLibraryPhoto } from './pickPhoto';
import { pickAudioFile } from './pickAudio';
import { pickAnyFile, pickLibraryMedia } from './pickAttachment';
import { ATTACH_VIDEO_FILE_ENABLED, storedAttachmentKind } from './attachments';
import { loadDraft, saveDraft } from './session';
import { DrawModal } from './DrawModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { composerCardGeometry } from './composerGeometry';
import { tick } from './feedback';
import { INK_PILL_HEIGHT, INK_PILL_PAD, INK_PILL_SPRING, clamp, inkPillPalette, compactDeferLabel, lensLabelScale, lensStretch, lensThumbScale, inkSendTone, intentIndex, rubberBand, slotWidth, snapSlot } from './inkPill';
const slop = { top: 8, bottom: 8, left: 4, right: 4 };

/** The one composer: root chat and every reply popover render this, so replies keep text, photos, camera, drawing, paste and intents. */
export function ComposerFooter({ testID, onSend, disabled = false, persistDraft = false, compact = false, room = 0, autoFocus = false, attachOpen = false, onAttachMenu, onOpenStickers, onIntentChange, drawRequest = 0, replyTo = null, onCancelReply, deferDismiss = 0, onDeferMenuChange }) {
  const [draft, setDraftState] = useState(''), [photo, setPhoto] = useState(null), [sticker, setSticker] = useState(null), [audioFile, setAudioFile] = useState(null), [attachError, setAttachError] = useState(''), [drawOpen, setDrawOpen] = useState(false);
  const [intent, setIntent] = useState('anytime'), [choiceAt, setChoiceAt] = useState(null), [timesOpen, setTimesOpen] = useState(false);
  const composerRef = useRef(null), inputRef = useRef(null), attachBusy = useRef(false);
  const drawEnabled = Platform.OS !== 'android';
  const [chrome, setChrome] = useState(0), boxH = useRef(0), inH = useRef(0);
  const growH = useComposerGrow(inputRef, draft);
  const syncChrome = () => setChrome(Math.max(0, boxH.current - inH.current));
  const composerArmed = useRef(false), theme = useTheme(makeStyles), { ink, paper, quiet, faint, placeholder, mode, styles } = theme, insets = useSafeAreaInsets(), redact = useContext(Redact);
  useEffect(() => { if (!persistDraft) return undefined; let live = true; setDraftState(''); loadDraft(persistDraft).then((t) => { if (live) setDraftState(t); }); return () => { live = false; }; }, [persistDraft]);
  useEffect(() => {
    if (!autoFocus && !replyTo?.id) return undefined;
    const id = setTimeout(() => { inputRef.current?.focus?.(); }, 40);
    return () => clearTimeout(id);
  }, [autoFocus, replyTo?.id]);
  // The defer time grid lives inside the composer card, so ChatScreen learns when it is open to show its shared menu backdrop behind the composer.
  const deferChange = useRef(onDeferMenuChange); deferChange.current = onDeferMenuChange;
  useEffect(() => { deferChange.current?.(timesOpen); }, [timesOpen]);
  useEffect(() => () => deferChange.current?.(false), []);
  useEffect(() => { if (deferDismiss) setTimesOpen(false); }, [deferDismiss]);
  useEffect(() => { if (drawRequest && drawEnabled) { Keyboard.dismiss(); setDrawOpen(true); } }, [drawRequest, drawEnabled]);
  const intentChangeRef = useRef(onIntentChange); intentChangeRef.current = onIntentChange;
  const scheduledAtMs = intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() ?? null : null;
  useEffect(() => { intentChangeRef.current?.({ intent, releaseAt: scheduledAtMs }); }, [intent, scheduledAtMs]);
  const setDraft = (next) => setDraftState((cur) => { const v = typeof next === 'function' ? next(cur) : next; if (persistDraft) saveDraft(v, persistDraft).catch(() => {}); return v; });
  const now = new Date(), columns = scheduledColumns(now), choices = columns.today.concat(columns.tomorrow), selectedAt = choices.find((at) => at.getTime() === choiceAt) ?? choices[0];
  const canSend = !disabled && (!!draft.trim() || photo || sticker || audioFile);
  const send = async () => {
    if (!canSend) return;
    onAttachMenu?.(testID, null);
    const sent = await onSend({ body: draft.trim(), photo: sticker ? null : photo, sticker, file: sticker || photo ? null : audioFile, intent, releaseAt: intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() : null });
    if (sent === false) return;
    tick(); setDraft(''); setPhoto(null); setSticker(null); setAudioFile(null); setAttachError('');
  };
  const attach = async (source) => { if (attachBusy.current) return; attachBusy.current = true; setAttachError(''); try {
    const releaseAt = intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() : null;
    if (!ATTACH_VIDEO_FILE_ENABLED && source === 'audio') { const res = await pickAudioFile(); if (res.error) setAttachError(res.error); else if (res.file) { setSticker(null); setPhoto(null); setAudioFile(res.file); } return; }
    if (source === 'audio') { const res = await pickAnyFile(); if (res.error) setAttachError(res.error); else if (res.file) { setSticker(null); setPhoto(null); setAudioFile(res.file); } return; }
    const items = source === 'camera' ? [{ photo: await pickCameraPhoto() }] : ATTACH_VIDEO_FILE_ENABLED ? await pickLibraryMedia() : (await pickLibraryPhoto(true)).map((photo) => ({ photo }));
    const picked = items.filter((it) => it && (it.photo || it.file));
    const problem = items.find((it) => it?.error)?.error;
    if (problem) setAttachError(problem);
    if (picked.length > 1) { for (const it of picked) await onSend({ body: '', photo: it.photo ?? null, sticker: null, file: it.file ?? null, intent, releaseAt }); }
    else if (picked.length === 1) { const it = picked[0]; setSticker(null); setAudioFile(it.file ?? null); setPhoto(it.photo ?? null); }
  } catch (error) { console.warn(error); } finally { attachBusy.current = false; } };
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
  const sendTone = canSend ? inkSendTone(theme, activeIndex) : null;
  const input = (
    <TextInput ref={inputRef} testID={testID} value={draft} onChangeText={setDraft} placeholder={composerPlaceholder(intent, selectedAt, now)} placeholderTextColor={placeholder} keyboardAppearance={mode} autoFocus={autoFocus} multiline onFocus={() => onAttachMenu?.(testID, null)} onLayout={(e) => { inH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} style={[styles.input, { height: growH, maxHeight: composerInputMax(room, chrome) }]} />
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
    ...(drawEnabled && !onOpenStickers ? [{ id: 'attach-draw', label: 'Draw', icon: 'edit-3', onPress: () => { onAttachMenu?.(testID, null); Keyboard.dismiss(); setDrawOpen(true); } }] : []),
    { id: 'attach-camera', label: 'Camera', icon: 'camera', onPress: () => { onAttachMenu?.(testID, null); attach('camera'); } },
    { id: 'attach-photo', label: ATTACH_VIDEO_FILE_ENABLED ? 'Photos' : 'Photo', icon: 'image', onPress: () => { onAttachMenu?.(testID, null); attach('library'); } },
    { id: 'attach-audio', label: ATTACH_VIDEO_FILE_ENABLED ? 'File' : 'Audio', icon: ATTACH_VIDEO_FILE_ENABLED ? 'file' : 'music', onPress: () => { onAttachMenu?.(testID, null); attach('audio'); } },
    ...(onOpenStickers ? [{ id: 'attach-stickers', label: 'Stickers', icon: 'smile', onPress: () => { onAttachMenu?.(testID, null); Keyboard.dismiss(); onOpenStickers(); } }] : []),
  ];
  const toggleAttach = () => {
    if (attachOpen) { onAttachMenu?.(testID, null); return; }
    composerRef.current?.measureInWindow?.((x, y, width, height) => { const inset = cardGeo?.marginHorizontal ?? 0; onAttachMenu?.(testID, { x: x + inset, y, width: width - inset, height }, attachItems); });
  };
  const cardGeo = compact ? null : composerCardGeometry({ os: Platform.OS, bottomInset: insets.bottom });
  const Shell = compact ? View : GlassPill;
  return (
    <View ref={composerRef} style={styles.wrap}>
      {replyTo ? (
        <View testID="replying-to-bar" style={[styles.replyBar, cardGeo?.marginHorizontal != null && { marginHorizontal: cardGeo.marginHorizontal }]}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.replyBarText}>
            Replying to {redact ? '•••' : replyTo.label}
          </Text>
          <Pressable testID="replying-to-cancel" accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={onCancelReply} hitSlop={8} style={tap(styles.replyBarClose)}>
            <Feather name="x" size={14} color={quiet} />
          </Pressable>
        </View>
      ) : null}
      <Shell onLayout={(e) => { boxH.current = Math.ceil(e.nativeEvent.layout.height); syncChrome(); }} testID={compact ? undefined : 'composer-bar'} style={compact ? styles.compact : [styles.composer, cardGeo]}>
        {timesOpen ? <ScheduledChoices columns={columns} choiceAt={choiceAt} selectedAt={selectedAt} onChoice={(at) => { setChoiceAt(at); setTimesOpen(false); }} /> : null}
        {attachError ? <Text testID="attach-error" style={styles.attachError}>{attachError}</Text> : null}
        {audioFile && !photo && !sticker ? (
          <View testID="audio-preview" style={styles.audioChip}>
            <Feather name={storedAttachmentKind(audioFile) === 'audio' ? 'music' : storedAttachmentKind(audioFile) === 'video' ? 'video' : 'file'} size={15} color={ink} />
            <Text numberOfLines={1} ellipsizeMode="middle" style={styles.audioChipText}>{audioFile.name}</Text>
            <Pressable testID="audio-clear" accessibilityRole="button" accessibilityLabel={ATTACH_VIDEO_FILE_ENABLED ? 'Remove attachment' : 'Remove audio file'} onPress={() => setAudioFile(null)} hitSlop={10} style={tap(styles.audioChipClear)}>
              <Feather name="x" size={14} color={ink} />
            </Pressable>
          </View>
        ) : null}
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
          <Pressable testID="attach-menu" accessibilityRole="button" accessibilityLabel="Attach" accessibilityState={{ expanded: attachOpen }} onPress={toggleAttach} hitSlop={6} style={tap(styles.attachButton)}>
            <PlusIcon size={19} color={ink} />
          </Pressable>
          <InkPillSwitcher intent={intent} activeIndex={activeIndex} theme={theme} timesOpen={timesOpen} deferLabel={compactDeferLabel(choiceLabel(selectedAt, now))} onSelect={chooseIntent} onPreview={previewIntent} styles={styles} />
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
function InkPillSwitcher({ intent, activeIndex, theme, timesOpen, deferLabel, onSelect, onPreview, styles }) {
  const palette = inkPillPalette(theme);
  // TEMP-TUNER start
  const tuneTrack = useTune('track', 'transparent');
  const tuneContrast = useTune('trackContrast', 0);
  const tuneThumb = useTune('thumb', palette.fill[0], intent);
  const tuneSolid = useTune('lensSolid', 0);
  const tuneScale = useTune('lensScale', 1.12);
  const tuneActiveLabel = useTune('activeLabel', null);
  const tuneInactiveLabel = useTune('inactiveLabel', null);
  // TEMP-TUNER end
  const mode = theme?.mode === 'dark' ? 'dark' : 'light';
  const count = INTENTS.length, maxIdx = count - 1;
  const pos = useSharedValue(activeIndex);
  const slotWShared = useSharedValue(0);
  const lift = useSharedValue(0);
  const stretch = useSharedValue(0);
  const [slotPx, setSlotPx] = useState(0);
  const [lensMounted, setLensMounted] = useState(false);
  const slotWRef = useRef(0), isDraggingRef = useRef(false), dragStartRef = useRef(activeIndex), dragNearRef = useRef(activeIndex);
  const pressedRef = useRef(false), tapLiftTimer = useRef(null), lastMove = useRef({ x: 0, t: 0 });
  const cbRef = useRef({ onSelect, onPreview });
  cbRef.current = { onSelect, onPreview };

  useEffect(() => {
    if (!isDraggingRef.current) pos.value = withSpring(activeIndex, INK_PILL_SPRING);
  }, [activeIndex, pos]);
  useEffect(() => () => clearTimeout(tapLiftTimer.current), []);

  const finishSettling = () => {
    if (!pressedRef.current && !isDraggingRef.current) setLensMounted(false);
  };
  const settleLens = () => {
    lift.value = withSpring(0, INK_PILL_SPRING, (finished) => {
      if (finished) runOnJS(finishSettling)();
    });
    stretch.value = withSpring(0, INK_PILL_SPRING);
  };

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dx) > 4 && Math.abs(gs.dx) > Math.abs(gs.dy) * 0.8,
    onMoveShouldSetPanResponderCapture: (_, gs) => Math.abs(gs.dx) > 4 && Math.abs(gs.dx) > Math.abs(gs.dy) * 0.8,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_, gs) => {
      isDraggingRef.current = true;
      clearTimeout(tapLiftTimer.current);
      dragStartRef.current = pos.value;
      dragNearRef.current = clamp(Math.round(pos.value), 0, maxIdx);
      setLensMounted(true);
      lastMove.current = { x: gs.moveX, t: Date.now() };
      lift.value = withSpring(1, INK_PILL_SPRING);
    },
    onPanResponderMove: (_, gs) => {
      const sw = slotWRef.current;
      if (sw <= 0) return;
      const nextPos = rubberBand(dragStartRef.current + gs.dx / sw, maxIdx);
      pos.value = nextPos;
      const now = Date.now(), dt = now - lastMove.current.t;
      const vx = Number.isFinite(gs.vx) && gs.vx !== 0 ? gs.vx : (dt > 0 ? (gs.moveX - lastMove.current.x) / dt : 0);
      lastMove.current = { x: gs.moveX, t: now };
      stretch.value = lensStretch((vx * 1000) / sw);
      const near = clamp(Math.round(nextPos), 0, maxIdx);
      if (near !== dragNearRef.current) {
        dragNearRef.current = near;
        tick();
        cbRef.current.onPreview(INTENTS[near].id);
      }
    },
    onPanResponderRelease: (_, gs) => {
      isDraggingRef.current = false;
      const sw = slotWRef.current;
      const velSlots = sw > 0 ? (gs.vx * 1000) / sw : 0;
      const target = snapSlot(pos.value, velSlots, maxIdx);
      pos.value = withSpring(target, INK_PILL_SPRING);
      settleLens();
      cbRef.current.onSelect(INTENTS[target].id, { fromDrag: true });
    },
    onPanResponderTerminate: () => {
      isDraggingRef.current = false;
      const target = clamp(Math.round(pos.value), 0, maxIdx);
      pos.value = withSpring(target, INK_PILL_SPRING);
      settleLens();
      cbRef.current.onSelect(INTENTS[target].id, { fromDrag: true });
    },
  }), [maxIdx, pos, lift, stretch]);

  // Tap: a brief lift into the lens, then settle back into the solid pill.
  const onTapIn = () => {
    pressedRef.current = true;
    clearTimeout(tapLiftTimer.current);
    setLensMounted(true);
    if (!isDraggingRef.current) lift.value = withSpring(1, INK_PILL_SPRING);
  };
  const onTapOut = () => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    if (isDraggingRef.current) return;
    clearTimeout(tapLiftTimer.current);
    tapLiftTimer.current = setTimeout(() => { if (!isDraggingRef.current && !pressedRef.current) settleLens(); }, 140);
  };

  const thumbFx = useAnimatedStyle(() => {
    const { scaleX, scaleY } = lensThumbScale(lift.value, stretch.value);
    // TEMP-TUNER start
    const tuneL = Math.max(0, Math.min(1, lift.value));
    const tuneFactor = (1 + (tuneScale - 1) * tuneL) / (1 + 0.12 * tuneL);
    // TEMP-TUNER end
    return {
      transform: [
        { translateX: pos.value * slotWShared.value },
        { scaleX: scaleX * tuneFactor }, // TEMP-TUNER original: { scaleX }
        { scaleY: scaleY * tuneFactor }, // TEMP-TUNER original: { scaleY }
      ],
    };
  }, [tuneScale]); // TEMP-TUNER original: [],

  // The solid fill disappears as soon as the thumb lifts and returns as it settles.
  const solidFx = useAnimatedStyle(() => ({
    backgroundColor: palette.fill[0] === tuneThumb ? palette.fill[0] : tuneThumb, // TEMP-TUNER original: palette.fill[0]
    opacity: tuneSolid + (1 - tuneSolid) * Math.max(0, Math.min(1, 1 - lift.value * 2)), // TEMP-TUNER original: Math.max(0, Math.min(1, 1 - lift.value * 2))
  }), [tuneThumb, tuneSolid]); // TEMP-TUNER original: [palette]
  const tuneContrastFx = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, lift.value)) * tuneContrast }), [tuneContrast]); // TEMP-TUNER

  const lensFx = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, lift.value)) }), []);
  const onTrackLayout = (e) => {
    const sw = slotWidth(e.nativeEvent.layout.width, count, INK_PILL_PAD);
    if (sw > 0 && Math.abs(sw - slotWRef.current) > 0.25) {
      slotWRef.current = sw;
      slotWShared.value = sw;
      setSlotPx(sw);
    }
  };

  const liftedLens = lensMounted ? (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="intent-lens" style={[styles.inkThumb, styles.inkLensLayer, { width: slotPx || '33.333%' }, thumbFx, !hasNativeGlass && lensFx]}>
      <GlassLens mode={mode} style={styles.inkThumbLensFill} />
    </Animated.View>
  ) : null;

  return (
    <View testID="intent-switcher" onLayout={onTrackLayout} {...panResponder.panHandlers} style={[styles.intentSlot, { backgroundColor: tuneTrack }]}> {/* TEMP-TUNER original style: styles.intentSlot */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', borderRadius: 999 }, tuneContrastFx]} /> {/* TEMP-TUNER */}
      <Animated.View pointerEvents="none" testID="intent-thumb" style={[styles.inkThumb, { width: slotPx || '33.333%' }, thumbFx]}>
        <Animated.View pointerEvents="none" style={[styles.inkThumbSolid, solidFx]} />
      </Animated.View>
      {/* Keep magnified labels sharp above native glass; its refraction blurs and duplicates small text. */}
      {hasNativeGlass ? liftedLens : null}
      {INTENTS.map((item, idx) => {
        const selected = item.id === intent;
        return (
          <Pressable key={item.id} testID={`intent-${item.id}`} accessibilityRole="button" accessibilityState={{ selected, expanded: item.id === 'scheduled' ? timesOpen : undefined }} onPress={() => onSelect(item.id)} onPressIn={onTapIn} onPressOut={onTapOut} hitSlop={slop} style={styles.intentWord}>
            <LensLabel idx={idx} lift={lift} pos={pos}>
              <Text numberOfLines={1} style={[styles.intentText, selected && styles.intentTextSelected, { color: selected ? (tuneActiveLabel || palette.text[idx]) : (tuneInactiveLabel || palette.inactiveText) /* TEMP-TUNER original: selected ? palette.text[idx] : palette.inactiveText */ }]}>
                {item.id === 'scheduled' && selected ? deferLabel : item.label}
              </Text>
            </LensLabel>
          </Pressable>
        );
      })}
      {hasNativeGlass ? null : liftedLens}
    </View>
  );
}

/** Magnifies and brightens the label sitting under the lifted lens; unchanged at rest. */
function LensLabel({ idx, lift, pos, children }) {
  const tuneMagnify = useTune('lensMagnify', 1.18); // TEMP-TUNER
  const fx = useAnimatedStyle(() => {
    return {
      transform: [{ scale: 1 + (lensLabelScale(lift.value, pos.value, idx) - 1) * (tuneMagnify - 1) / 0.18 }], // TEMP-TUNER original: lensLabelScale(lift.value, pos.value, idx)
    };
  }, [idx, tuneMagnify]); // TEMP-TUNER original: [idx]
  return <Animated.View pointerEvents="none" style={fx}>{children}</Animated.View>;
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

const makeStyles = ({ ink, quiet, paper, band, edge, mode, tokens: tk }) => StyleSheet.create({
  wrap: { position: 'relative' },
  intentSlot: { position: 'relative', flex: 1, minWidth: 0, minHeight: INK_PILL_HEIGHT, flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', padding: INK_PILL_PAD, borderRadius: 999, userSelect: 'none', touchAction: 'none', cursor: 'grab' },
  inkThumb: { position: 'absolute', top: INK_PILL_PAD, bottom: INK_PILL_PAD, left: INK_PILL_PAD, borderRadius: 999 },
  inkThumbSolid: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: 999 },
  inkLensLayer: { backgroundColor: 'transparent' },
  inkThumbLensFill: { flex: 1, borderRadius: 999 },
  intentWord: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, paddingVertical: 7, borderRadius: 999 },
  intentText: { fontSize: 14, fontWeight: '500', letterSpacing: 0.1, textAlign: 'center', includeFontPadding: false },
  intentTextSelected: { fontWeight: '600' },
  choices: { padding: 8, paddingBottom: 0 },
  choiceColumns: { flexDirection: 'row', gap: 8 }, choiceCol: { maxHeight: 220 },
  choiceRow: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous' }, choiceRowOn: { backgroundColor: band },
  choiceText: { color: ink, fontSize: 15, lineHeight: 20 }, choiceTextOn: { fontWeight: '700' },
  replyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 10, paddingVertical: 7, marginBottom: -4, borderRadius: 16, borderCurve: 'continuous', backgroundColor: tk.replyBar.bg, boxShadow: tk.replyBar.shadow, ...(web && { backdropFilter: 'blur(14px)' }) },
  replyBarText: { flex: 1, minWidth: 0, color: tk.replyBar.text, fontSize: 13, lineHeight: 18 },
  replyBarClose: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  composer: { marginTop: 10, marginBottom: 10, overflow: 'hidden', boxShadow: tk.composer.shadow },
  compact: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: tk.composer.compact, boxShadow: tk.composer.shadow },
  attachError: { color: '#DC2626', fontSize: 12, lineHeight: 16, paddingHorizontal: 14, paddingTop: 6 },
  audioChip: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' },
  audioChipText: { flex: 1, color: ink, fontSize: 14, lineHeight: 18 },
  audioChipClear: { padding: 2 },
  previewWrap: { paddingTop: 12, paddingHorizontal: 12 },
  preview: { width: 120, height: 88, borderRadius: 12, backgroundColor: '#f3f3f3' },
  previewClear: { position: 'absolute', top: 18, left: 104, width: 22, height: 22, borderRadius: 11, backgroundColor: paper, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, fontSize: 16, lineHeight: 21, color: ink, outlineStyle: 'none' },
  boxTools: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 2, paddingBottom: 10 },
  attachButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.64)' },
  sendReady: { backgroundColor: tk.toggleActive.bg },
});
