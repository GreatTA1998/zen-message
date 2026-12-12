import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import {
  acceptRequest, declineRequest, openThread,
  sendMessage, setMode, setNotifyAll, setSchedule, syncOffset,
} from './data/actions';
import { PersonAvatar } from './contacts';
import { clockLabel, dailyClock, messageSticker, scheduledColumns, summaryAt, syncOpenedAt, threadMessages } from './delivery';
import { FriendRequestView } from './FriendRequestView';
import { moon, web, side, useTheme, tap } from './chatTheme';
import { ComposerFooter } from './ComposerFooter';
import { ThreadMessage } from './ThreadMessage';
import { ContactStrip } from './ContactStrip';
import { GlassPill } from './GlassPill';
import { AccountMenu, ScheduleSettings } from './ChatSettings';
import { useThread } from './data/thread';
import { normalizeCode } from './people';
import { PlusView } from './PlusView';
import { loadDraft, loadOpenedAt, loadOutbox, loadPickedContact, outboxMedia, saveDraft, saveOpenedAt, saveOutbox, savePickedContact } from './session';
import { createOutbox } from './outbox';
import { pickCameraPhoto, pickLibraryPhoto } from './pickPhoto';
import { appendPastedText, captionTextFromClipboard, photoFromPastePayload } from './clipboardPhoto';
import { DrawModal } from './DrawModal';
import { useKeyboardInset } from './useKeyboardInset';
import { Snackbar, composerLift } from './Snackbar';
import { tick } from './feedback';

export function ChatScreen({ inbox, onAdd, onLookup, onLogout, onDeleteAccount }) {
  const [draft, setDraft] = useState(''), [photo, setPhoto] = useState(null), [sticker, setSticker] = useState(null), [drawOpen, setDrawOpen] = useState(false);
  const [inputHeight, setInputHeight] = useState(44), [intent, setIntent] = useState('anytime'), [choiceAt, setChoiceAt] = useState(null), [panel, setPanel] = useState('chat');
  const [requestBusy, setRequestBusy] = useState(false), [pendingMode, setPendingMode] = useState(null), [pendingNotify, setPendingNotify] = useState(null), [pendingClock, setPendingClock] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false), [accountOpen, setAccountOpen] = useState(false), [timesOpen, setTimesOpen] = useState(false), [notice, setNotice] = useState('');
  const [photoViewerUri, setPhotoViewerUri] = useState(null), [pendingOutbound, setPendingOutbound] = useState([]), [pickedId, setPickedId] = useState(null), [openedAt, setOpenedAt] = useState(null), [headerH, setHeaderH] = useState(176), [composerH, setComposerH] = useState(128);
  const focusRequest = useRef(0), attachBusy = useRef(false), outboxRef = useRef(null), threadRef = useRef(null), ownerRef = useRef('');
  const stickBottom = useRef(true), threadHeight = useRef(0), threadOffset = useRef(0);
  const [keyboardInset, keyboardEased] = useKeyboardInset(), insets = useSafeAreaInsets(), footBottom = keyboardInset > 0 || !insets.bottom ? insets.bottom : Math.max(insets.bottom - 23, 8), hideChrome = Platform.OS !== 'web' && keyboardInset > 0 && panel === 'chat', { styles, mode: scheme } = useTheme(makeStyles), stripPad = hideChrome ? 0 : headerH;
  useEffect(() => { loadPickedContact().then((id) => { if (id) setPickedId(id); }); loadDraft().then(setDraft); loadOpenedAt().then(setOpenedAt); }, []);
  const chrome = useSharedValue(0), padKb = useAnimatedStyle(() => ({ paddingBottom: keyboardEased.value })), topFx = useAnimatedStyle(() => ({ transform: [{ translateY: -headerH * chrome.value }] }));
  useEffect(() => { chrome.value = withTiming(hideChrome ? 1 : 0, { duration: 250 }); if (hideChrome) { closeMenus(); stickBottom.current = true; } }, [hideChrome, chrome]);
  const state = inbox?.state, contacts = inbox?.contacts ?? [], selectedContactId = normalizeCode(contacts.find((c) => normalizeCode(c.id) === normalizeCode(pickedId))?.id || contacts[0]?.id) || null, openedLoaded = openedAt != null;
  const thread = useThread(inbox?.user?.id, selectedContactId);
  useEffect(() => { stickBottom.current = true; threadRef.current?.scrollToEnd({ animated: false }); }, [selectedContactId]);
  useEffect(() => {
    if (!openedLoaded) return;
    setOpenedAt((cur) => { const next = syncOpenedAt(cur || {}, contacts, state?.messages, panel === 'chat' ? selectedContactId : null); if (next !== cur) saveOpenedAt(next).catch(() => {}); return next; });
  }, [openedLoaded, contacts, state?.messages, selectedContactId, panel]);
  const contact = contacts.find((i) => normalizeCode(i.id) === selectedContactId) ?? null, contactActive = Boolean(contact) && (contact.status === 'active' || !contact.status), contactPendingIn = contact?.status === 'pending-in', contactPendingOut = contact?.status === 'pending-out';
  const messages = useMemo(() => {
    if (!contactActive) return [];
    const base = threadMessages(thread.messages.map((m) => ({ ...m, contactId: selectedContactId, direction: m.from === inbox?.user?.id ? 'out' : 'in', contactName: contact?.firstName || selectedContactId, releaseAt: m.receiveBy ?? null, visible: true })), selectedContactId), seen = new Set(base.map((i) => i.id));
    const pending = pendingOutbound.filter((i) => normalizeCode(i.contactId) === selectedContactId && !seen.has(i.id)).map((i) => ({ ...i, _out: true }));
    return pending.length ? [...base, ...pending] : base;
  }, [selectedContactId, contact, thread.messages, contactActive, pendingOutbound, inbox?.user?.id]);
  const mode = pendingMode ?? state?.mode ?? 'batched', focused = mode !== 'relaxed', serverClock = dailyClock(state), trackOff = scheme === 'dark' ? 'rgba(255,255,255,0.16)' : 'rgba(120,120,128,0.22)';
  const focusOn = useSharedValue(focused ? 1 : 0), knobFx = useAnimatedStyle(() => ({ transform: [{ translateX: 26 * focusOn.value }] })), trackFx = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(focusOn.value, [0, 1], [trackOff, moon]) }));
  useEffect(() => { focusOn.value = withTiming(focused ? 1 : 0, { duration: 200 }); }, [focused, focusOn]);
  const clock = pendingClock && (pendingClock.hour !== serverClock.hour || pendingClock.minute !== serverClock.minute) ? pendingClock : serverClock;
  const summaryLabel = focused ? summaryAt(clock.hour, clock.minute) : '', accountId = inbox?.user?.id ?? '', now = new Date();
  ownerRef.current = accountId;
  useEffect(() => { if (accountId) syncOffset().catch(() => {}); }, [accountId]);
  useEffect(() => {
    if (pendingMode != null && state?.mode === pendingMode) setPendingMode(null);
  }, [state?.mode, pendingMode]);
  useEffect(() => {
    if (!pendingClock) return;
    if (serverClock.hour === pendingClock.hour && serverClock.minute === pendingClock.minute) setPendingClock(null);
  }, [serverClock.hour, serverClock.minute, pendingClock]);
  useEffect(() => {
    if (!pendingNotify) return;
    const edge = contacts.find((c) => normalizeCode(c.id) === normalizeCode(pendingNotify.id));
    if (edge && (edge.notifyAll === true) === pendingNotify.on) setPendingNotify(null);
  }, [contacts, pendingNotify]);
  const columns = scheduledColumns(now), choices = columns.today.concat(columns.tomorrow), selectedAt = choices.find((at) => at.getTime() === choiceAt) ?? choices[0];
  const canSend = contactActive && (draft.trim().length > 0 || Boolean(photo) || Boolean(sticker));
  const onToggleFocus = () => {
    const next = focused ? 'relaxed' : 'batched', req = focusRequest.current + 1;
    focusRequest.current = req; tick();
    setPendingMode(next);
    setMode(next).catch(() => {}).finally(() => { if (focusRequest.current === req) setPendingMode(null); });
  };
  const pickContact = (item) => {
    const id = normalizeCode(item.id);
    if (!id) return;
    if (panel === 'chat' && id === selectedContactId && contactActive && contact) { tick('Medium'); onNotifyAll(!notifyOn); flashNotice(`All notifications ${notifyOn ? 'off' : 'on'} for ${contact.firstName || contact.id}`); return; }
    setPickedId(id);
    savePickedContact(id).catch(() => {});
    setPanel(item.status === 'pending-in' ? 'request' : 'chat');
    openThread(id).catch(() => {});
  };
  const clearNotice = useCallback(() => setNotice(''), []);
  const flashNotice = (text) => setNotice(text);
  const closeMenus = () => { setScheduleOpen(false); setAccountOpen(false); setTimesOpen(false); };
  const syncPickedAfterRemoval = (targetId) => {
    if (normalizeCode(pickedId) !== normalizeCode(targetId)) return;
    const nextId = normalizeCode(contacts.find((c) => normalizeCode(c.id) !== normalizeCode(targetId))?.id) || null;
    setPickedId(nextId);
    savePickedContact(nextId).catch(() => {});
  };
  const withRequestBusy = async (fn) => { setRequestBusy(true); try { await fn(); } finally { setRequestBusy(false); } };
  const adoptSticker = (dataUri) => { const next = messageSticker(dataUri); if (!next) return; setPhoto(null); setSticker(next); };
  if (!outboxRef.current) outboxRef.current = createOutbox({ load: () => loadOutbox(ownerRef.current), save: (items) => saveOutbox(items, ownerRef.current), media: outboxMedia, onChange: setPendingOutbound, send: (item) => sendMessage(item) });
  const outbox = outboxRef.current;
  useEffect(() => { if (!accountId) return undefined; let alive = true; outbox.hydrate().catch(() => {}); const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && alive) outbox.drain(); }); return () => { alive = false; sub.remove(); }; }, [outbox, accountId]);
  const send = async (text = draft) => {
    const body = text.trim(); if ((!body && !photo && !sticker) || !contact) return;
    const item = { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, contactId: contact.id, contactName: contact.firstName || contact.id, body, photo: sticker ? null : photo, sticker, intent, createdAt: Date.now(), visible: true, releaseAt: intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() : null, direction: 'out' };
    try { await outbox.enqueue(item); } catch { flashNotice('Could not save message. Try again.'); return; }
    tick(); setDraft(''); saveDraft('').catch(() => {}); setPhoto(null); setSticker(null); setInputHeight(44);
  };
  const attach = async (source) => { if (attachBusy.current) return; attachBusy.current = true; try { const next = source === 'camera' ? await pickCameraPhoto() : await pickLibraryPhoto(); if (next) { setSticker(null); setPhoto(next); } } catch (error) { console.warn(error); } finally { attachBusy.current = false; } };
  const pastePhoto = async (payload) => {
    if (attachBusy.current) return;
    attachBusy.current = true;
    try {
      const next = await photoFromPastePayload(payload);
      if (next) { setSticker(null); setPhoto(next); }
      let text = captionTextFromClipboard(payload?.text || '');
      if (!text && payload?.uris?.length) text = captionTextFromClipboard(await import('expo-clipboard').then((m) => m.getStringAsync()).catch(console.debug));
      if (text) setDraft((current) => { const combined = appendPastedText(current, text); saveDraft(combined).catch(() => {}); return combined; });
    } finally { attachBusy.current = false; }
  };
  const onInputSize = (e) => setInputHeight(Math.max(44, Math.min(Math.ceil(e.nativeEvent.contentSize.height), 176)));
  const toggleSchedule = () => { setAccountOpen(false); setTimesOpen(false); setScheduleOpen((v) => !v); }, toggleAccount = () => { setScheduleOpen(false); setTimesOpen(false); setAccountOpen((v) => !v); };
  const openPhoto = (uri) => { Keyboard.dismiss(); closeMenus(); setPhotoViewerUri(uri); };
  const notifyOn = pendingNotify && pendingNotify.id === contact?.id ? pendingNotify.on : contact?.notifyAll === true;
  const onNotifyAll = (on) => {
    if (!contact) return;
    setPendingNotify({ id: contact.id, on });
    setNotifyAll(contact.id, on).catch(() => {}).finally(() => setPendingNotify(null));
  };
  const composerProps = { intent, onIntent: setIntent, choiceAt, onChoice: setChoiceAt, columns, now, photo, onClearPhoto: () => setPhoto(null), sticker, onClearSticker: () => setSticker(null), onDraw: () => { Keyboard.dismiss(); setDrawOpen(true); }, draft, onChangeDraft: (v) => { setDraft(v); saveDraft(v).catch(() => {}); }, onInputSize, inputHeight, contactName: contact?.firstName || contact?.id || selectedContactId, selectedAt, canSend, onSend: () => send(), onAttach: () => attach('library'), onAttachCamera: () => attach('camera'), onPastePhoto: pastePhoto, timesOpen, onTimesOpenChange: (open) => { if (open) { setScheduleOpen(false); setAccountOpen(false); } setTimesOpen(open); } };
  const menuOpen = scheduleOpen || accountOpen || timesOpen, showComposer = panel === 'chat' && !contactPendingOut && contactActive;
  useEffect(() => { composerLift.value = showComposer ? composerH + footBottom : Math.max(16, insets.bottom); }, [showComposer, composerH, footBottom, insets.bottom]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onKey = (e) => { if (e.key === 'Escape') closeMenus(); };
      window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    }
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeMenus(); return true; });
    return () => sub.remove();
  }, [menuOpen]);
  return (
    <View style={[styles.root, { marginTop: -insets.top }]}>
      <Animated.View style={[styles.phone, web && styles.webScreen, padKb]}>
        {menuOpen ? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress={closeMenus} style={styles.backdrop} /> : null}
        <Animated.View testID="schedule-panel" onLayout={(e) => setHeaderH(Math.ceil(e.nativeEvent.layout.height))} style={[styles.top, topFx, { paddingTop: insets.top }]}>
          <GlassPill pointerEvents="none" style={StyleSheet.absoluteFill} />
          <View testID="top-bar" style={[styles.header, web && styles.webPad]}>
            <View style={styles.headerMain}>
              <Pressable testID="mode-toggle" accessibilityRole="switch" accessibilityLabel="Focus" accessibilityState={{ checked: focused }} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} onPress={onToggleFocus} style={tap(styles.focus)}>
                <Animated.View style={[styles.track, scheme === 'dark' && styles.trackDark, trackFx]}><Animated.View style={[styles.knob, !focused && scheme === 'dark' && styles.knobDark, knobFx]}><Ionicons name="moon" size={17} color={focused ? moon : scheme === 'dark' ? '#636366' : '#8E8E93'} /></Animated.View></Animated.View>
                {focused ? <Text style={styles.focusText}>Focus</Text> : null}
              </Pressable>
              <View style={styles.scheduleWrap}>
                {mode === 'relaxed' ? <Text testID="schedule-label" numberOfLines={1} ellipsizeMode="tail" style={styles.scheduleLine}>notified by any message</Text> : (
                  <Pressable testID="schedule-time" accessibilityRole="button" accessibilityLabel={`Change summary time, ${summaryLabel}`} accessibilityState={{ expanded: scheduleOpen }} hitSlop={12} onPress={toggleSchedule} style={tap(styles.schedulePhrase)}>
                    <Text testID="schedule-label" numberOfLines={1} ellipsizeMode="tail" style={styles.scheduleLine}>Summary at <Text style={styles.scheduleTime}>{clockLabel(clock.hour, clock.minute)}</Text></Text>
                  </Pressable>
                )}
                {scheduleOpen ? <View testID="schedule-popover" style={[styles.popover, styles.schedulePopover]}><ScheduleSettings hour={clock.hour} minute={clock.minute} onChoose={(h, m) => { setPendingClock({ hour: h, minute: m }); setSchedule(h, m).catch(() => setPendingClock(null)); }} /></View> : null}
              </View>
            </View>
            <Pressable testID="account-settings-button" accessibilityRole="button" accessibilityLabel="Account settings" accessibilityState={{ expanded: accountOpen }} hitSlop={6} onPress={toggleAccount} style={tap()}>
              <PersonAvatar id={accountId} name={inbox?.user?.firstName} uri={inbox?.user?.avatar} size={32} style={styles.bareAvatar} />
            </Pressable>
            {accountOpen ? <View testID="account-popover" style={styles.popover}><AccountMenu userId={accountId} onLogout={() => { setAccountOpen(false); onLogout(); }} onDeleteAccount={async () => { setAccountOpen(false); const message = await onDeleteAccount(); if (message) flashNotice(message); }} /></View> : null}
          </View>
          <ContactStrip contacts={contacts} selectedContactId={selectedContactId} panel={panel} mode={mode} pendingNotify={pendingNotify} openedAt={openedAt} messages={state?.messages} onPick={pickContact} onToggleAdd={() => setPanel((cur) => (cur === 'add' ? 'chat' : 'add'))} />
        </Animated.View>
        <View style={[styles.stage, timesOpen && { zIndex: 5 }]}>
          {panel === 'add' ? <View style={[styles.stage, { paddingTop: stripPad }]}><PlusView code={inbox?.user?.friendCode || inbox?.user?.id} onLookup={onLookup} onAdd={async (code) => { const result = await onAdd(code); if (!result) setPanel('chat'); return result; }} /></View> : null}
          {panel === 'request' && contactPendingIn && contact ? <View style={[styles.stage, { paddingTop: stripPad }]}><FriendRequestView contact={contact} busy={requestBusy} onAccept={() => withRequestBusy(async () => { await acceptRequest(contact.id); setPanel('chat'); })} onDecline={() => withRequestBusy(async () => { const declinedId = contact.id; await declineRequest(declinedId); syncPickedAfterRemoval(declinedId); setPanel('chat'); })} /></View> : null}
          {panel === 'chat' && (contactPendingOut || !contact) ? <View testID="thread-empty" style={[styles.pendingMain, { paddingTop: stripPad }]}><Text style={styles.pendingText}>{contact ? `Waiting for ${contact.firstName || contact.id} to accept.` : 'Tap + new contact to add someone.'}</Text></View> : null}
          {panel === 'chat' && contact && !contactPendingOut ? (
            <ScrollView ref={threadRef} testID="thread" style={styles.stage} contentContainerStyle={[styles.threadContent, web && styles.webThread, { paddingTop: stripPad + 22, paddingBottom: (showComposer ? composerH : 0) + footBottom + 16 }]} onLayout={() => { if (stickBottom.current) threadRef.current?.scrollToEnd({ animated: false }); }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={false} contentInsetAdjustmentBehavior="never" scrollEventThrottle={16} onScroll={(e) => { const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent; threadOffset.current = contentOffset.y; stickBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 48; if (contentOffset.y < 32) thread.loadOlder(); }} onContentSizeChange={(_w, h) => { if (stickBottom.current) threadRef.current?.scrollToEnd({ animated: false }); else if (h > threadHeight.current) threadRef.current?.scrollTo({ y: threadOffset.current + (h - threadHeight.current), animated: false }); threadHeight.current = h; }}>
              {messages.map((message) => <ThreadMessage key={message.id} message={message} onRetry={message.failed ? () => outbox.retry(message.id) : undefined} onOpenPhoto={openPhoto} />)}
            </ScrollView>
          ) : null}
          {showComposer ? <View style={[styles.footer, { bottom: footBottom }]} onLayout={(e) => setComposerH(Math.ceil(e.nativeEvent.layout.height))}><ComposerFooter testID="composer" {...composerProps} /></View> : null}
        </View>
        <DrawModal visible={drawOpen} onCancel={() => setDrawOpen(false)} onDone={(dataUri) => { setDrawOpen(false); adoptSticker(dataUri); }} />
        <Modal visible={Boolean(photoViewerUri)} transparent animationType="fade" onRequestClose={() => setPhotoViewerUri(null)}>
          <Pressable testID="photo-viewer" accessibilityRole="button" accessibilityLabel="Close photo" onPress={() => setPhotoViewerUri(null)} style={styles.photoViewer}>
            {photoViewerUri ? <Image testID="photo-viewer-image" source={{ uri: photoViewerUri }} resizeMode="contain" style={styles.photoViewerImage} pointerEvents="none" /> : null}
            <Pressable testID="photo-viewer-close" accessibilityRole="button" accessibilityLabel="Close" onPress={() => setPhotoViewerUri(null)} style={tap(styles.photoViewerClose, { top: insets.top + 8 })} hitSlop={8}><Feather name="x" size={28} color="#fff" /></Pressable>
          </Pressable>
        </Modal>
        <Snackbar testID="chat-notice" text={notice} onDismiss={clearNotice} />
      </Animated.View>
    </View>
  );
}
const makeStyles = ({ ink, paper, edge }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: paper, alignItems: 'center' }, phone: { flex: 1, width: '100%', maxWidth: 480, backgroundColor: paper, overflow: 'hidden' },
  webScreen: { alignSelf: 'stretch', maxWidth: '100%', minHeight: 0 }, webPad: { paddingLeft: side, paddingRight: side }, webThread: { paddingHorizontal: side },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: edge },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 16, paddingVertical: 8, gap: 8, position: 'relative', zIndex: 2 },
  headerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }, focus: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }, track: { width: 60, height: 34, borderRadius: 17, padding: 2 }, trackDark: { boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)' }, knob: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', boxShadow: '0 3px 8px rgba(0,0,0,0.18), 0 1px 1px rgba(0,0,0,0.12)' }, knobDark: { backgroundColor: '#D1D1D6' },
  focusText: { color: ink, fontSize: 16, lineHeight: 20, fontWeight: '600' }, scheduleWrap: { flex: 1, position: 'relative', zIndex: 2, minWidth: 0 }, schedulePhrase: { flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  popover: { position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 200, backgroundColor: paper, borderWidth: 1, borderColor: ink, zIndex: 6 },
  schedulePopover: { width: 268, left: 0, right: undefined },
  scheduleLine: { color: ink, fontSize: 16, lineHeight: 20, flexShrink: 1 }, scheduleTime: { textDecorationLine: 'underline' },
  photoViewer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }, photoViewerImage: { width: '100%', height: '100%' }, photoViewerClose: { position: 'absolute', left: 12, padding: 10 },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 3 },
  pendingMain: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }, pendingText: { color: ink, fontSize: 17, lineHeight: 22, textAlign: 'center' },
  bareAvatar: { borderWidth: 0 }, stage: { flex: 1, minHeight: 0 }, threadContent: { paddingHorizontal: 16, gap: 14 }, footer: { position: 'absolute', left: 0, right: 0, zIndex: 2 },
});
