import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Image, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  acceptRequest, blockContact, declineRequest, openThread, reportContact,
  sendMessage, setMode, setNotifyAll, setSchedule, syncOffset,
} from './data/actions';
import { PersonAvatar } from './contacts';
import { dailyClock, messageSticker, scheduledColumns, summaryAt, syncOpenedAt, threadMessages } from './delivery';
import { FriendRequestView } from './FriendRequestView';
import { ink, paper, moon, web, side } from './chatTheme';
import { ComposerFooter } from './ComposerFooter';
import { ThreadMessage } from './ThreadMessage';
import { ContactStrip } from './ContactStrip';
import { AccountMenu, ScheduleSettings } from './ChatSettings';
import { normalizeCode } from './people';
import { PlusView } from './PlusView';
import { loadDraft, loadOpenedAt, loadOutbox, loadPickedContact, outboxMedia, saveDraft, saveOpenedAt, saveOutbox, savePickedContact } from './session';
import { createOutbox } from './outbox';
import { ContactActionsMenu } from './contactActions';
import { pickCameraPhoto, pickLibraryPhoto } from './pickPhoto';
import { appendPastedText, captionTextFromClipboard, photoFromPastePayload } from './clipboardPhoto';
import { DrawModal } from './DrawModal';
import { useKeyboardInset } from './useKeyboardInset';
import { Snackbar } from './Snackbar';

export function ChatScreen({ inbox, onAdd, onLookup, onLogout, onDeleteAccount }) {
  const [draft, setDraft] = useState(''), [photo, setPhoto] = useState(null), [sticker, setSticker] = useState(null), [drawOpen, setDrawOpen] = useState(false);
  const [inputHeight, setInputHeight] = useState(44), [intent, setIntent] = useState('anytime'), [choiceAt, setChoiceAt] = useState(null), [panel, setPanel] = useState('chat');
  const [requestBusy, setRequestBusy] = useState(false), [pendingMode, setPendingMode] = useState(null), [pendingNotify, setPendingNotify] = useState(null), [pendingClock, setPendingClock] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false), [accountOpen, setAccountOpen] = useState(false), [timesOpen, setTimesOpen] = useState(false), [notice, setNotice] = useState(''), [contactMenuId, setContactMenuId] = useState(null);
  const [photoViewerUri, setPhotoViewerUri] = useState(null), [pendingOutbound, setPendingOutbound] = useState([]), [pickedId, setPickedId] = useState(null), [openedAt, setOpenedAt] = useState(null);
  const focusRequest = useRef(0), attachBusy = useRef(false), outboxRef = useRef(null), threadRef = useRef(null), ownerRef = useRef('');
  const keyboardInset = useKeyboardInset(), hideChrome = Platform.OS !== 'web' && keyboardInset > 0 && panel === 'chat', insets = useSafeAreaInsets();
  useEffect(() => { loadPickedContact().then((id) => { if (id) setPickedId(id); }); loadDraft().then(setDraft); loadOpenedAt().then(setOpenedAt); }, []);
  useEffect(() => {
    if (hideChrome) closeMenus();
    if (Platform.OS === 'web' || !keyboardInset) return undefined;
    const t = setTimeout(() => threadRef.current?.scrollToEnd({ animated: false }), 16);
    return () => clearTimeout(t);
  }, [keyboardInset, hideChrome]);
  const state = inbox?.state, contacts = inbox?.contacts ?? [], selectedContactId = normalizeCode(pickedId) || normalizeCode(contacts[0]?.id) || null, openedLoaded = openedAt != null;
  useEffect(() => { threadRef.current?.scrollToEnd({ animated: false }); }, [selectedContactId]);
  useEffect(() => {
    if (!openedLoaded) return;
    setOpenedAt((cur) => { const next = syncOpenedAt(cur || {}, contacts, state?.messages, panel === 'chat' ? selectedContactId : null); if (next !== cur) saveOpenedAt(next).catch(() => {}); return next; });
  }, [openedLoaded, contacts, state?.messages, selectedContactId, panel]);
  const contact = contacts.find((i) => normalizeCode(i.id) === selectedContactId) ?? null, contactActive = contact?.status === 'active' || !contact?.status, contactPendingIn = contact?.status === 'pending-in', contactPendingOut = contact?.status === 'pending-out';
  const messages = useMemo(() => {
    if (!selectedContactId || !contact || !contactActive) return [];
    const base = threadMessages(state?.messages, selectedContactId), seen = new Set(base.map((i) => i.id));
  const pending = pendingOutbound.filter((i) => normalizeCode(i.contactId) === selectedContactId && !seen.has(i.id)).map((i) => ({ ...i, _out: true }));
    return pending.length ? [...base, ...pending] : base;
  }, [selectedContactId, contact, state?.messages, contactActive, pendingOutbound]);
  const mode = pendingMode ?? state?.mode ?? 'batched', focused = mode !== 'relaxed', serverClock = dailyClock(state);
  const clock = pendingClock && (pendingClock.hour !== serverClock.hour || pendingClock.minute !== serverClock.minute) ? pendingClock : serverClock;
  const summaryLabel = focused ? summaryAt(clock.hour, clock.minute) : '', accountId = inbox?.user?.id ?? '', now = new Date();
  ownerRef.current = accountId;
  useEffect(() => {
    if (!accountId) return undefined;
    syncOffset().catch(() => {});
  }, [accountId]);
  // Clear optimistic Focus / notify / clock once the listener catches up.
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
  const canSend = contactActive && Boolean(contact) && (draft.trim().length > 0 || Boolean(photo) || Boolean(sticker));
  const onToggleFocus = () => {
    const next = focused ? 'relaxed' : 'batched', req = focusRequest.current + 1;
    focusRequest.current = req;
    setPendingMode(next);
    setMode(next).catch(() => {}).finally(() => { if (focusRequest.current === req) setPendingMode(null); });
  };
  const pickContact = (item) => {
    const id = normalizeCode(item.id);
    if (!id) return;
    setPickedId(id);
    savePickedContact(id).catch(() => {});
    setPanel(item.status === 'pending-in' ? 'request' : 'chat');
    openThread(id).catch(() => {});
  };
  const clearNotice = useCallback(() => setNotice(''), []);
  const flashNotice = (text) => setNotice(text);
  const closeMenus = () => { setScheduleOpen(false); setAccountOpen(false); setContactMenuId(null); setTimesOpen(false); };
  const syncPickedAfterRemoval = (targetId) => {
    if (normalizeCode(pickedId) !== normalizeCode(targetId)) return;
    const nextId = normalizeCode(contacts.find((c) => normalizeCode(c.id) !== normalizeCode(targetId))?.id) || null;
    setPickedId(nextId);
    savePickedContact(nextId).catch(() => {});
  };
  const withRequestBusy = async (fn) => { setRequestBusy(true); try { await fn(); } finally { setRequestBusy(false); } };
  const report = async (targetId, messageId) => { try { await reportContact(targetId, messageId); flashNotice('Report received.'); } catch { flashNotice('Could not send report.'); } };
  const confirmBlock = (targetId) => {
    const run = async () => {
      try {
        await blockContact(targetId);
        syncPickedAfterRemoval(targetId);
        setPanel('chat');
        flashNotice('Contact blocked.');
      } catch { flashNotice('Could not block contact.'); }
    };
    if (Platform.OS === 'web') { if (window.confirm('Block this contact? You will not receive messages from them.')) run(); return; }
    Alert.alert('Block contact', 'You will not receive messages from them.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: run }]);
  };
  const adoptSticker = (dataUri) => { const next = messageSticker(dataUri); if (!next) return; setPhoto(null); setSticker(next); };
  if (!outboxRef.current) outboxRef.current = createOutbox({
    load: () => loadOutbox(ownerRef.current),
    save: (items) => saveOutbox(items, ownerRef.current),
    media: outboxMedia, onChange: setPendingOutbound,
    send: (item) => sendMessage(item),
  });
  const outbox = outboxRef.current;
  useEffect(() => { if (!accountId) return undefined; let alive = true; outbox.hydrate().catch(() => {}); const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && alive) outbox.drain(); }); return () => { alive = false; sub.remove(); }; }, [outbox, accountId]);
  const send = async (text = draft) => {
    const body = text.trim(); if ((!body && !photo && !sticker) || !contact) return;
    const item = { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, contactId: contact.id, contactName: contact.firstName || contact.id, body, photo: sticker ? null : photo, sticker, intent, createdAt: Date.now(), visible: true, releaseAt: intent === 'scheduled' || intent === 'receiveBy' ? selectedAt?.getTime() : null, direction: 'out' };
    try { await outbox.enqueue(item); } catch { flashNotice('Could not save message. Try again.'); return; }
    setDraft(''); saveDraft('').catch(() => {}); setPhoto(null); setSticker(null); setInputHeight(44);
  };
  const attach = async (source) => { if (attachBusy.current) return; attachBusy.current = true; try { const next = source === 'camera' ? await pickCameraPhoto() : await pickLibraryPhoto(); if (next) { setSticker(null); setPhoto(next); } } finally { attachBusy.current = false; } };
  const pastePhoto = async (payload) => {
    if (attachBusy.current) return;
    attachBusy.current = true;
    try {
      const next = await photoFromPastePayload(payload);
      if (next) { setSticker(null); setPhoto(next); }
      let text = captionTextFromClipboard(payload?.text || '');
      if (!text && payload?.uris?.length) {
        try {
          const { getStringAsync } = await import('expo-clipboard');
          text = captionTextFromClipboard(await getStringAsync());
        } catch {}
      }
      if (text) {
        setDraft((current) => {
          const combined = appendPastedText(current, text);
          saveDraft(combined).catch(() => {});
          return combined;
        });
      }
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
  const composerProps = { intent, onIntent: setIntent, choiceAt, onChoice: setChoiceAt, columns, now, photo, onClearPhoto: () => setPhoto(null), sticker, onClearSticker: () => setSticker(null), onDraw: () => { Keyboard.dismiss(); setDrawOpen(true); }, draft, onChangeDraft: (v) => { setDraft(v); saveDraft(v).catch(() => {}); }, onInputSize, inputHeight, contactName: contact?.firstName || contact?.id || selectedContactId, selectedAt, canSend, onSend: () => send(), onAttach: () => attach('library'), onAttachCamera: () => attach('camera'), onPastePhoto: pastePhoto, timesOpen, onTimesOpenChange: (open) => { if (open) { setScheduleOpen(false); setAccountOpen(false); setContactMenuId(null); } setTimesOpen(open); } };
  const menuOpen = scheduleOpen || accountOpen || contactMenuId || timesOpen;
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
    <View style={styles.root}>
      <View style={[styles.phone, web && styles.webScreen, { paddingBottom: keyboardInset }]}>
        {menuOpen ? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress={closeMenus} style={styles.backdrop} /> : null}
        <View testID="schedule-panel" style={[styles.top, hideChrome && styles.chromeGone]}>
          <View testID="top-bar" style={[styles.header, web && styles.webPad]}>
            <View style={styles.headerMain}>
              <Pressable testID="mode-toggle" accessibilityRole="button" accessibilityLabel="Focus" accessibilityState={{ selected: focused }} hitSlop={8} onPress={onToggleFocus} style={styles.focus}>
                <Ionicons name={focused ? 'moon' : 'moon-outline'} size={26} color={focused ? moon : ink} />
                {focused ? <Text style={styles.focusText}>Focus</Text> : null}
              </Pressable>
              <View style={styles.scheduleWrap}>
                {mode === 'relaxed' ? <Text testID="schedule-label" numberOfLines={1} ellipsizeMode="tail" style={styles.scheduleLine}>notified by any message</Text> : (
                  <Pressable testID="schedule-time" accessibilityRole="button" accessibilityLabel={`Change summary time, ${summaryLabel}`} accessibilityState={{ expanded: scheduleOpen }} hitSlop={4} onPress={toggleSchedule} style={styles.schedulePhrase}>
                    <Text testID="schedule-label" numberOfLines={1} ellipsizeMode="tail" style={[styles.scheduleLine, styles.scheduleTime]}>{summaryLabel}</Text>
                  </Pressable>
                )}
                {scheduleOpen ? <View testID="schedule-popover" style={[styles.popover, styles.schedulePopover]}><ScheduleSettings hour={clock.hour} minute={clock.minute} onChoose={(h, m) => { setPendingClock({ hour: h, minute: m }); setSchedule(h, m).catch(() => setPendingClock(null)); }} /></View> : null}
              </View>
            </View>
            <Pressable testID="account-settings-button" accessibilityRole="button" accessibilityLabel="Account settings" accessibilityState={{ expanded: accountOpen }} hitSlop={6} onPress={toggleAccount}>
              <PersonAvatar id={accountId} name={inbox?.user?.firstName} uri={inbox?.user?.avatar} size={32} />
            </Pressable>
            {accountOpen ? <View testID="account-popover" style={styles.popover}><AccountMenu userId={accountId} onLogout={() => { setAccountOpen(false); onLogout(); }} onDeleteAccount={async () => { setAccountOpen(false); const message = await onDeleteAccount(); if (message) flashNotice(message); }} /></View> : null}
          </View>
        </View>
        <ContactStrip contacts={contacts} selectedContactId={selectedContactId} panel={panel} mode={mode} pendingNotify={pendingNotify} openedAt={openedAt} messages={state?.messages} hideChrome={hideChrome} onPick={pickContact} onLongPress={(id) => { closeMenus(); setContactMenuId(id); }} onToggleAdd={() => setPanel((c) => (c === 'add' ? 'chat' : 'add'))} />
        {contactMenuId && !hideChrome ? <View testID="contact-actions-popover" style={styles.contactMenuPopover}><ContactActionsMenu contactId={contactMenuId} onReport={() => report(contactMenuId)} onBlock={() => confirmBlock(contactMenuId)} onClose={() => setContactMenuId(null)} /></View> : null}
        {panel === 'add' ? <PlusView code={inbox?.user?.friendCode || inbox?.user?.id} onLookup={onLookup} onAdd={async (code) => { const result = await onAdd(code); if (!result) setPanel('chat'); return result; }} /> : null}
        {panel === 'request' && contactPendingIn && contact ? <FriendRequestView contact={contact} busy={requestBusy} onAccept={() => withRequestBusy(async () => { await acceptRequest(contact.id); setPanel('chat'); })} onDecline={() => withRequestBusy(async () => { const declinedId = contact.id; await declineRequest(declinedId); syncPickedAfterRemoval(declinedId); setPanel('chat'); })} /> : null}
        {panel === 'chat' ? (
          <View style={[styles.main, web && styles.webFill]}>
            {contactPendingOut ? <View style={styles.pendingMain}><Text style={styles.pendingText}>Waiting for {contact.firstName || contact.id} to accept.</Text></View> : (
              <>
                <View style={[styles.thread, web && styles.webFill]}>
                  <ScrollView ref={threadRef} style={styles.thread} contentContainerStyle={[styles.threadContent, web && styles.webThread]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={false} contentInsetAdjustmentBehavior="never" onContentSizeChange={() => threadRef.current?.scrollToEnd({ animated: false })}>
                    {messages.map((message) => <ThreadMessage key={message.id} message={message} onRetry={message.failed ? () => outbox.retry(message.id) : undefined} onOpenPhoto={openPhoto} onReportIncoming={(mid) => { if (contact?.id) report(contact.id, mid); }} onBlockIncoming={() => { if (contact?.id) confirmBlock(contact.id); }} />)}
                  </ScrollView>
                </View>
                {contactActive ? <View style={[styles.footer, timesOpen && { zIndex: 5 }]}>{contact ? <View style={styles.notifyRow}><Text style={styles.menuText}>Get all notifications</Text><Switch testID={`notify-all-${contact.id}`} accessibilityLabel="Get all notifications" value={notifyOn} onValueChange={onNotifyAll} trackColor={{ false: '#d1d1d6', true: '#34c759' }} /></View> : null}<ComposerFooter testID="composer" {...composerProps} /></View> : null}
              </>
            )}
          </View>
        ) : null}
        <DrawModal visible={drawOpen} onCancel={() => setDrawOpen(false)} onDone={(dataUri) => { setDrawOpen(false); adoptSticker(dataUri); }} />
        <Modal visible={Boolean(photoViewerUri)} transparent animationType="fade" onRequestClose={() => setPhotoViewerUri(null)}>
          <Pressable testID="photo-viewer" accessibilityRole="button" accessibilityLabel="Close photo" onPress={() => setPhotoViewerUri(null)} style={styles.photoViewer}>
            {photoViewerUri ? <Image testID="photo-viewer-image" source={{ uri: photoViewerUri }} resizeMode="contain" style={styles.photoViewerImage} pointerEvents="none" /> : null}
            <Pressable testID="photo-viewer-close" accessibilityRole="button" accessibilityLabel="Close" onPress={() => setPhotoViewerUri(null)} style={[styles.photoViewerClose, { top: insets.top + 8 }]} hitSlop={8}><Feather name="x" size={28} color={paper} /></Pressable>
          </Pressable>
        </Modal>
        <Snackbar testID="chat-notice" text={notice} onDismiss={clearNotice} />
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: paper, alignItems: 'center' }, phone: { flex: 1, width: '100%', maxWidth: 480, backgroundColor: paper },
  webScreen: { alignSelf: 'stretch', maxWidth: '100%', minHeight: 0 }, webPad: { paddingLeft: side, paddingRight: side }, webThread: { paddingHorizontal: side }, webFill: { minHeight: 0 },
  top: { zIndex: 4, backgroundColor: paper }, chromeGone: { display: 'none' },
  header: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: ink, paddingLeft: 14, paddingRight: 16, paddingVertical: 8, gap: 8, position: 'relative' },
  headerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }, focus: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 6, borderRadius: 16, flexShrink: 0 },
  focusText: { color: ink, fontSize: 16, lineHeight: 20, fontWeight: '600' }, scheduleWrap: { flex: 1, position: 'relative', zIndex: 2, minWidth: 0 }, schedulePhrase: { flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  popover: { position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 200, backgroundColor: paper, borderWidth: 1, borderColor: ink, zIndex: 6 },
  schedulePopover: { width: 268, left: 0, right: undefined },
  scheduleLine: { color: ink, fontSize: 16, lineHeight: 20, flexShrink: 1 }, scheduleTime: { textDecorationLine: 'underline' },
  contactMenuPopover: { position: 'absolute', top: 124, left: side, zIndex: 6 },
  photoViewer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }, photoViewerImage: { width: '100%', height: '100%' }, photoViewerClose: { position: 'absolute', left: 12, padding: 10 },
  menuText: { color: ink, fontSize: 16, lineHeight: 21 }, backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 3 },
  pendingMain: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }, pendingText: { color: ink, fontSize: 17, lineHeight: 22, textAlign: 'center' },
  main: { flex: 1, backgroundColor: paper }, thread: { flex: 1 }, threadContent: { paddingHorizontal: 16, paddingTop: 22, paddingBottom: 16, gap: 14 },
  footer: { backgroundColor: paper }, notifyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 8 },
});
