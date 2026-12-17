import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Keyboard, Modal, FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import {
  acceptRequest, addContact, blockPerson, connectFounder, declineRequest, leaveGroup, openThread, recentContext, resolveUid,
  deleteMessage, editMessage, markRead, saveAvatar, saveGroup, sendMessage, setMode, setNotifyAll, setSchedule, syncOffset,
} from './data/actions';
import { isGroupId } from './data/schema';
import { GroupCreate, GroupProfile } from './GroupSheet';
import { PersonAvatar } from './contacts';
import { clockLabel, dailyClock, nextDaily, threadMessages } from './delivery';
import { composerRoom, isRoot, repliesByParent } from './replies';
import { ReplyBackdrop, ReplyPopover } from './RecursiveMessage';
import { ActionMenu, MessageMenu, MessageSheet, ReportSheet } from './MessageActions';
import { FriendRequestView } from './FriendRequestView';
import { Redact, web, useTheme, tap } from './chatTheme';
import { ComposerFooter } from './ComposerFooter';
import { ThreadMessage } from './ThreadMessage';
import { ContactStrip } from './ContactStrip';
import { GlassPill } from './GlassPill';
import { StarIcon } from './StarIcon';
import { useFont } from './fontPrefs';
import { BugReportSheet } from './BugReportSheet';
import { contactReportBody, deliverReport, reportBody } from './bugReport';
import { ensureMessagePhoto } from './clipboardPhoto';
import { pickAvatarPhoto } from './pickPhoto';
import { diagnosticsText } from './telemetry';
import * as Clipboard from 'expo-clipboard';
import { AccountMenu, DeleteAccountSheet, ScheduleSettings } from './ChatSettings';
import { useThread } from './data/thread';
import { normalizeCode } from './people';
import { PlusView } from './PlusView';
import { setBadge } from './notify';
import { newestByChat, unreadCounts } from './unread';
import { dropLegacyOpenedAt, takeLegacyOpenedAt, loadOutbox, loadPickedContact, outboxMedia, saveOutbox, savePickedContact } from './session';
import { createOutbox } from './outbox';
import { useKeyboardInset } from './useKeyboardInset';
import { Snackbar, composerLift } from './Snackbar';
import { tick } from './feedback';

export function ChatScreen({ inbox, onAdd, onLookup, onLogout, onDeleteAccount }) {
  const [panel, setPanel] = useState('chat'), [layerAt, setLayerAt] = useState({ x: 0, y: 0 }), [replyStack, setReplyStack] = useState([]);
  const [requestBusy, setRequestBusy] = useState(false), [pendingMode, setPendingMode] = useState(null), [pendingClock, setPendingClock] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false), [accountOpen, setAccountOpen] = useState(false), [notice, setNotice] = useState({ text: '' }), [report, setReport] = useState(null), [redacted, setRedacted] = useState(false), [deleting, setDeleting] = useState(false), [msgMenu, setMsgMenu] = useState(null), [msgSheet, setMsgSheet] = useState(null);
  const [photoViewerUri, setPhotoViewerUri] = useState(null), [pendingOutbound, setPendingOutbound] = useState([]), [pickedId, setPickedId] = useState(null), [headerH, setHeaderH] = useState(176), [composerH, setComposerH] = useState(128);
  const [groupSheet, setGroupSheet] = useState(null), [contactMenu, setContactMenu] = useState(null), [reporting, setReporting] = useState(null), [stageH, setStageH] = useState(0), [summaryOpen, setSummaryOpen] = useState(false);
  const focusRequest = useRef(0), outboxRef = useRef(null), ownerRef = useRef(''), layerRef = useRef(null), kbHeld = useRef(false);
  const [keyboardInset, keyboardEased] = useKeyboardInset(), insets = useSafeAreaInsets(), frozen = replyStack.length > 0 || (kbHeld.current && keyboardInset > 0), lifted = keyboardInset > 0 && !frozen, footBottom = lifted || !insets.bottom ? insets.bottom : Math.max(insets.bottom - 23, 8), hideChrome = Platform.OS !== 'web' && lifted && panel === 'chat', { styles, well, quiet, ink, paper } = useTheme(makeStyles), { scale: fontScale } = useFont(), stripPad = hideChrome ? 0 : headerH;
  useEffect(() => { loadPickedContact().then((id) => { if (id) setPickedId(id); }); }, []);
  const chrome = useSharedValue(0), freeze = useSharedValue(0), padKb = useAnimatedStyle(() => ({ paddingBottom: freeze.value ? 0 : keyboardEased.value })), topFx = useAnimatedStyle(() => ({ transform: [{ translateY: -headerH * chrome.value }] }));
  kbHeld.current = frozen;
  useEffect(() => { freeze.value = frozen ? 1 : 0; }, [frozen, freeze]);
  useEffect(() => { chrome.value = withTiming(hideChrome ? 1 : 0, { duration: 250 }); if (hideChrome) closeMenus(); }, [hideChrome, chrome]);
  const state = inbox?.state, contacts = inbox?.contacts ?? [], selectedContactId = normalizeCode(contacts.find((c) => normalizeCode(c.id) === normalizeCode(pickedId))?.id || contacts[0]?.id) || null, lastRead = inbox?.lastRead, readLoaded = lastRead !== undefined;
  const thread = useThread(inbox?.user?.id, selectedContactId);
  const people = inbox?.people ?? {}, blocked = inbox?.blocked, blockedIds = useMemo(() => (blocked ?? []).map((b) => b.id), [blocked]), directs = contacts.filter((c) => !isGroupId(c.id) && (c.status === 'active' || !c.status)), group = contacts.find((c) => c.id === groupSheet && isGroupId(c.id));
  // One-time move of this device's old opened-at map into synced read state; a first doc is seeded with each chat's newest message so old history is not all unread.
  useEffect(() => {
    if (!readLoaded || !inbox?.user?.id) return undefined;
    let alive = true;
    takeLegacyOpenedAt().then((legacy) => {
      if (!alive || (lastRead && !legacy)) return;
      const at = { ...(lastRead ? {} : newestByChat(state?.messages)), ...legacy };
      for (const k of Object.keys(at)) if (!(Number(at[k]) > (Number(lastRead?.[k]) || 0))) delete at[k];
      markRead(at).then(() => legacy && dropLegacyOpenedAt()).catch((e) => console.warn('[read] migrate', e));
    });
    return () => { alive = false; };
  }, [readLoaded, inbox?.user?.id]);
  // Viewing a chat reads it on every device.
  useEffect(() => {
    if (!lastRead || panel !== 'chat' || !selectedContactId) return;
    const newest = newestByChat(state?.messages)[selectedContactId] || 0;
    if (newest > (Number(lastRead[selectedContactId]) || 0)) markRead({ [selectedContactId]: Math.max(Date.now(), newest) }).catch((e) => console.warn('[read] view', e));
  }, [lastRead, panel, selectedContactId, state?.messages]);
  const unread = useMemo(() => (readLoaded ? unreadCounts(contacts, panel === 'chat' ? selectedContactId : null, state?.messages, lastRead || {}) : {}), [readLoaded, contacts, panel, selectedContactId, state?.messages, lastRead]);
  useEffect(() => { if (readLoaded) setBadge(Object.values(unread).reduce((a, b) => a + b, 0)); }, [readLoaded, unread]);
  useEffect(() => () => { setBadge(0); }, []);
  const contact = contacts.find((i) => normalizeCode(i.id) === selectedContactId) ?? null, contactActive = Boolean(contact) && (contact.status === 'active' || !contact.status), contactPendingIn = contact?.status === 'pending-in', contactPendingOut = contact?.status === 'pending-out';
  const { messages, replies, byId } = useMemo(() => {
    if (!contactActive) return { messages: [], replies: new Map(), byId: new Map() };
    const queued = new Set(pendingOutbound.map((i) => i.id)), base = threadMessages(thread.messages.filter((m) => !blockedIds.includes(m.from) && !(m.local && queued.has(m.id))).map((m) => ({ ...m, contactId: selectedContactId, direction: m.from === inbox?.user?.id ? 'out' : 'in', ...(isGroupId(selectedContactId) && m.from !== inbox?.user?.id ? { speaker: m.from } : {}), contactName: contact?.firstName || selectedContactId, releaseAt: m.receiveBy ?? null, visible: true })), selectedContactId), seen = new Set(base.map((i) => i.id));
    const pending = pendingOutbound.filter((i) => normalizeCode(i.contactId) === selectedContactId && !seen.has(i.id)).map((i) => ({ ...i, _out: true }));
    const all = [...base, ...pending];
    return { messages: all.filter(isRoot).reverse(), replies: repliesByParent(all), byId: new Map(all.map((m) => [m.id, m])) };
  }, [selectedContactId, contact, thread.messages, contactActive, pendingOutbound, inbox?.user?.id, blockedIds]);
  const mode = pendingMode ?? state?.mode ?? 'batched', focused = mode !== 'relaxed', serverClock = dailyClock(state);
  const clock = pendingClock && (pendingClock.hour !== serverClock.hour || pendingClock.minute !== serverClock.minute) ? pendingClock : serverClock;
  const time = clockLabel(clock.hour, clock.minute), since = nextDaily(new Date(), clock.hour, clock.minute) - 864e5, held = (state?.messages || []).filter((m) => m.direction === 'in' && m.intent === 'anytime' && m.createdAt > since && !contacts.some((c) => c.id === m.contactId && c.notifyAll)), accountId = inbox?.user?.id ?? '', myCode = inbox?.user?.friendCode || accountId;
  ownerRef.current = accountId;
  useEffect(() => { if (accountId) syncOffset().catch(() => {}); }, [accountId]);
  useEffect(() => {
    if (pendingMode != null && state?.mode === pendingMode) setPendingMode(null);
  }, [state?.mode, pendingMode]);
  useEffect(() => {
    if (!pendingClock) return;
    if (serverClock.hour === pendingClock.hour && serverClock.minute === pendingClock.minute) setPendingClock(null);
  }, [serverClock.hour, serverClock.minute, pendingClock]);
  const onToggleFocus = () => {
    const next = focused ? 'relaxed' : 'batched', req = focusRequest.current + 1;
    focusRequest.current = req; tick();
    setPendingMode(next);
    setMode(next).catch(() => {}).finally(() => { if (focusRequest.current === req) setPendingMode(null); });
  };
  const pickContact = (item) => {
    const id = normalizeCode(item.id);
    if (!id) return;
    if (panel === 'chat' && id === selectedContactId && contactActive && contact) { tick('Medium'); onNotifyAll(!notifyOn); if (!notifyOn) flashNotice(`Every message from ${contact.firstName || contact.id} will notify you`, true); return; }
    setPickedId(id);
    savePickedContact(id).catch(() => {});
    setPanel(item.status === 'pending-in' ? 'request' : 'chat');
    openThread(id).catch(() => {});
  };
  const clearNotice = useCallback(() => setNotice({ text: '' }), []), flashNotice = (text, top) => setNotice({ text, top });
  const closeMenus = () => { setScheduleOpen(false); setAccountOpen(false); setMsgMenu(null); setContactMenu(null); };
  const closeReplies = (depth = 0) => { Keyboard.dismiss(); setReplyStack((s) => s.slice(0, depth)); }, openReplies = (depth, id) => { closeMenus(); setReplyStack((s) => (s[depth] === id ? s.slice(0, depth) : [...s.slice(0, depth), id])); };
  useEffect(() => setReplyStack([]), [selectedContactId, panel]);
  const syncPickedAfterRemoval = (targetId) => {
    if (normalizeCode(pickedId) !== normalizeCode(targetId)) return;
    const nextId = normalizeCode(contacts.find((c) => normalizeCode(c.id) !== normalizeCode(targetId))?.id) || null;
    setPickedId(nextId);
    savePickedContact(nextId).catch(() => {});
  };
  const withRequestBusy = async (fn) => { setRequestBusy(true); try { await fn(); } finally { setRequestBusy(false); } };
  if (!outboxRef.current) outboxRef.current = createOutbox({ load: () => loadOutbox(ownerRef.current), save: (items) => saveOutbox(items, ownerRef.current), media: outboxMedia, onChange: setPendingOutbound, send: (item) => sendMessage(item) });
  const outbox = outboxRef.current;
  useEffect(() => { if (!accountId) return undefined; let alive = true; outbox.hydrate().catch(() => {}); const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && alive) outbox.drain(); }); return () => { alive = false; sub.remove(); }; }, [outbox, accountId]);
  /** Root and reply composers both land here; a reply only adds its parentId. */
  const send = async ({ body, photo, sticker, intent, releaseAt }, parentId = null) => {
    if (!contact) return false;
    const item = { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, contactId: contact.id, contactName: contact.firstName || contact.id, body, photo, sticker, intent, createdAt: Date.now(), visible: true, releaseAt, direction: 'out', ...(parentId ? { parentId } : {}) };
    try { await outbox.enqueue(item); return true; } catch { flashNotice('Could not save message. Try again.'); return false; }
  };
  const toggleSchedule = () => { setAccountOpen(false); setScheduleOpen((v) => !v); }, toggleAccount = () => { setScheduleOpen(false); setAccountOpen((v) => !v); };
  const deliver = (body, shot) => deliverReport({ body, shot, me: accountId, contacts, resolve: resolveUid, connect: connectFounder, add: addContact, copy: Clipboard.setStringAsync, photo: async (s) => (await ensureMessagePhoto(s)) || s, enqueue: outbox.enqueue }).catch(() => 'Could not send the report. Try again.');
  const sendReport = async ({ note, shot }) => {
    flashNotice(await deliver(reportBody(note, { diagnostics: diagnosticsText(), os: Platform.OS + ' ' + Platform.Version, panel, mode }), shot), true);
    setReport(null);
  };
  /** Block someone: they can no longer message or request you, and their chat leaves the strip. Unblock lives in the profile menu. */
  const block = async (c) => {
    try { await blockPerson(c.id); syncPickedAfterRemoval(c.id); setPanel('chat'); return `Blocked ${c.firstName || c.id}. You can unblock in your profile menu.`; } catch { return 'Could not block. Try again.'; }
  };
  const sendContactReport = async (note, alsoBlock) => {
    const c = reporting, text = await deliver(contactReportBody(note, { id: c.id, name: c.name, group: c.group, block: alsoBlock, recent: await recentContext(c.id).catch(() => []) }), null);
    setReporting(null);
    flashNotice(text.startsWith('Thanks') ? (alsoBlock ? await block({ id: c.id, firstName: c.name }) : 'Thanks, your report was sent.') : text, true);
  };
  const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const settle = async () => { await frame(); await new Promise((done) => setTimeout(done, 250)); await frame(); };
  const snap = async () => (web ? null : import('react-native-view-shot').then((m) => m.captureScreen({ format: 'jpg', quality: 0.85, result: 'data-uri' })).catch(console.debug));
  /** Unmasked frame, then one masked frame (Redact): both versions ready before the sheet opens; masked is the default. */
  const openReport = async () => { closeMenus(); setReplyStack([]); await frame(); const raw = await snap(); setRedacted(Boolean(raw)); await settle(); const masked = raw && (await snap()); setRedacted(false); setReport({ raw: masked && raw, masked }); };
  const openPhoto = (uri) => { Keyboard.dismiss(); closeMenus(); setPhotoViewerUri(uri); };
  const notifyFor = (c) => c?.notifyAll === true, notifyOn = notifyFor(contact);
  const onNotifyAll = (on, target = contact) => {
    if (!target) return;
    setNotifyAll(target.id, on).catch((e) => console.warn('[notify] override', e));
  };
  const openGroup = async ({ name, add }) => { const { groupId } = await saveGroup({ name, add }); setPickedId(groupId); savePickedContact(groupId).catch((e) => console.warn('[groups] pick', e)); setPanel('chat'); };
  const who = (m) => (m.speaker ? { id: m.speaker, name: people[m.speaker]?.firstName, uri: people[m.speaker]?.avatar || null } : m.direction === 'in' ? { id: contact?.id, name: contact?.firstName, uri: contact?.avatar } : { id: accountId, name: inbox?.user?.firstName, uri: inbox?.user?.avatar });
  const threadFor = (item, depth) => replyStack[depth] === item.id ? <ReplyPopover depth={depth} replies={(replies.get(item.id) || []).filter((m) => !replyStack.slice(0, depth + 1).includes(m.id))} renderMessage={(m) => renderMessage(m, depth + 1)} composer={depth === replyStack.length - 1 ? <ComposerFooter testID={'reply-composer-' + depth} compact disabled={!contactActive} persistDraft={item.id} onSend={(p) => send(p, item.id)} /> : null} /> : null;
  const renderMessage = (item, depth) => <ThreadMessage key={item.id} message={item} replies={replies.get(item.id)} who={who} onReplies={() => openReplies(depth, item.id)} onMore={item.direction === 'out' && !item._out && !item.failed ? (anchor) => setMsgMenu({ id: item.id, anchor }) : undefined} onRetry={item.failed ? () => outbox.retry(item.id) : undefined} onOpenPhoto={openPhoto} flat={depth > 0} thread={threadFor(item, depth)} dim={depth === 0 && replyStack.length > 0 && replyStack[0] !== item.id} />;
  const menuOpen = scheduleOpen || accountOpen, layerOpen = menuOpen || replyStack.length > 0 || Boolean(msgMenu || contactMenu), menuTarget = msgMenu && byId.get(msgMenu.id), composerOn = panel === 'chat' && !contactPendingOut && contactActive, showComposer = composerOn && !replyStack.length;
  useEffect(() => { composerLift.value = showComposer ? composerH + footBottom : Math.max(16, insets.bottom); }, [showComposer, composerH, footBottom, insets.bottom]);
  useEffect(() => {
    if (!layerOpen) return undefined;
    const close = () => (menuOpen || msgMenu || contactMenu ? closeMenus() : closeReplies(replyStack.length - 1));
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    }
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, [layerOpen, menuOpen, msgMenu, contactMenu, replyStack.length]);
  return (
    <Redact.Provider value={redacted}><View style={[styles.root, { marginTop: -insets.top }]}>
      <Animated.View style={[styles.phone, web && styles.webScreen, padKb]}>
        <Animated.View testID="schedule-panel" onLayout={(e) => setHeaderH(Math.ceil(e.nativeEvent.layout.height))} style={[styles.top, topFx, { paddingTop: insets.top }]}>
          <GlassPill pointerEvents="none" style={StyleSheet.absoluteFill} />
          <View testID="top-bar" style={styles.header}>
            <View style={styles.headerMain}>
              <View testID="mode-switch" style={styles.seg}>{['Summary', 'Realtime'].map((label, i) => { const on = focused !== Boolean(i); return <Pressable key={label} testID={'mode-' + label} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={on ? undefined : onToggleFocus} style={tap(styles.segItem, on && { backgroundColor: ink })}>{i ? <StarIcon size={14} /> : null}<Text style={[styles.label, on ? styles.bold : null, { color: on ? paper : quiet }]}>{label}</Text></Pressable>; })}</View>
              <Pressable testID="schedule-time" accessibilityRole="button" disabled={!focused} hitSlop={12} onPress={toggleSchedule} style={tap(styles.schedulePhrase)}>
                <Text testID="schedule-label" numberOfLines={1} style={[styles.scheduleLine, !focused && { color: quiet }]}>{focused ? <Text style={styles.scheduleTime}>{time}</Text> : 'Live'}</Text>
              </Pressable>
            </View>
            <Pressable testID="bug-report-button" accessibilityRole="button" accessibilityLabel="Report a bug" hitSlop={6} onPress={openReport} style={tap({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: well })}><Feather name="message-circle" size={16} color={quiet} /></Pressable>
            <Pressable testID="account-settings-button" accessibilityRole="button" accessibilityLabel="Account settings" accessibilityState={{ expanded: accountOpen }} hitSlop={6} onPress={toggleAccount} style={tap()}>
              <PersonAvatar id={accountId} name={inbox?.user?.firstName} uri={inbox?.user?.avatar} size={32} />
            </Pressable>
          </View>
          <Pressable testID="held-card" accessibilityRole="button" disabled={!focused} onPress={() => setSummaryOpen(!summaryOpen)} style={tap(styles.held)}>
            {focused ? <StarIcon size={16} /> : <Feather name="bell" size={15} color={quiet} />}
            <Text style={styles.label}>{focused ? <><Text style={styles.bold}>{held.length} zen message{held.length === 1 ? '' : 's'}</Text> held for your {time} summary{'\n'}<Text style={{ color: quiet }}>Realtime messages still notify you now</Text>{summaryOpen ? held.map((m) => '\n\n' + m.contactName + ': ' + (m.body || 'Photo').slice(0, 80)) : null}</> : 'Realtime · all chats notify you right away'}</Text>
          </Pressable>
          <ContactStrip contacts={contacts} selectedContactId={selectedContactId} panel={panel} mode={mode} unread={unread} onPick={pickContact} onHold={(item, anchor) => { tick('Medium'); if (isGroupId(item.id)) setGroupSheet(item.id); else if (anchor) { closeMenus(); setContactMenu({ id: item.id, anchor }); } }} onToggleAdd={() => setPanel((cur) => (cur === 'add' ? 'chat' : 'add'))} />
        </Animated.View>
        {replyStack.length ? <ReplyBackdrop onClose={() => closeReplies(replyStack.length - 1)} /> : null}
        <View pointerEvents={replyStack.length ? 'box-none' : undefined} style={[styles.stage, replyStack.length > 0 && styles.above]} onLayout={(e) => setStageH(Math.ceil(e.nativeEvent.layout.height))}>
          {panel === 'add' ? <View style={[styles.stage, { paddingTop: stripPad }]}><PlusView code={myCode} onLookup={onLookup} onNewGroup={() => setPanel('group')} onAdd={async (code) => { const result = await onAdd(code); if (!result) setPanel('chat'); return result; }} /></View> : null}
          {panel === 'group' ? <View style={[styles.stage, { paddingTop: stripPad }]}><GroupCreate contacts={directs} onCreate={openGroup} /></View> : null}
          {panel === 'request' && contactPendingIn && contact ? <View style={[styles.stage, { paddingTop: stripPad }]}><FriendRequestView contact={contact} busy={requestBusy} onAccept={() => withRequestBusy(async () => { await acceptRequest(contact.id); setPanel('chat'); })} onDecline={() => withRequestBusy(async () => { const declinedId = contact.id; await declineRequest(declinedId); syncPickedAfterRemoval(declinedId); setPanel('chat'); })} onBlock={() => withRequestBusy(async () => flashNotice(await block(contact), true))} onReport={() => setReporting({ id: contact.id, name: contact.firstName || contact.id, canBlock: true })} /></View> : null}
          {panel === 'chat' && (contactPendingOut || !contact) ? <View testID="thread-empty" style={[styles.pendingMain, { paddingTop: stripPad }]}><Text style={styles.pendingText}>{contact ? `Waiting for ${redacted ? '••' : contact.firstName || contact.id} to accept.` : 'Tap + new contact to add someone.'}</Text></View> : null}
          {panel === 'chat' && contact && !contactPendingOut ? (
            <FlatList ref={(l) => { const c = l?.getScrollResponder?.()?.getInnerViewRef?.(); if (c) { const pe = replyStack.length ? 'none' : ''; if (c.style) c.style.pointerEvents = pe; else c.setNativeProps?.({ pointerEvents: replyStack.length ? 'box-none' : 'auto' }); } }} pointerEvents={replyStack.length ? 'box-none' : undefined} key={selectedContactId + ':' + fontScale} testID="thread" inverted data={messages} keyExtractor={(m) => m.id} renderItem={({ item }) => renderMessage(item, 0)} CellRendererComponent={({ children, item, ...rest }) => <View {...rest} pointerEvents={replyStack.length ? (replyStack[0] === item.id ? 'auto' : 'none') : undefined}>{children}</View>} style={styles.stage} contentContainerStyle={[styles.threadContent, { paddingBottom: stripPad + 22, paddingTop: (composerOn ? composerH : 0) + footBottom + 16 }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={false} contentInsetAdjustmentBehavior="never" scrollEventThrottle={16} onScroll={(e) => { const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent; if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 32) thread.loadOlder(); }} />
          ) : null}
          {showComposer ? <View style={[styles.footer, { bottom: footBottom }]} onLayout={(e) => setComposerH(Math.ceil(e.nativeEvent.layout.height))}><ComposerFooter testID="composer" persistDraft={"c." + selectedContactId} room={composerRoom(stageH, hideChrome ? insets.top : headerH, footBottom + 20)} disabled={!contactActive} onSend={send} /></View> : null}
        </View>
        {layerOpen ? <View ref={layerRef} onLayout={() => layerRef.current?.measureInWindow((x, y) => setLayerAt({ x, y }))} testID="menu-layer" pointerEvents="box-none" style={styles.layer}>{menuOpen || msgMenu || contactMenu ? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress={closeMenus} style={StyleSheet.absoluteFill} /> : null}
          {scheduleOpen ? <GlassPill testID="schedule-popover" style={[styles.popover, styles.schedulePopover, { top: headerH }]}><ScheduleSettings hour={clock.hour} minute={clock.minute} onChoose={(h, m) => { setPendingClock({ hour: h, minute: m }); setSchedule(h, m).catch(() => setPendingClock(null)); }} /></GlassPill> : null}
          {accountOpen ? <GlassPill testID="account-popover" style={[styles.popover, { top: headerH }]}><AccountMenu userId={myCode} blocked={blocked} onUnblock={(p) => blockPerson(p.id, false).then(() => flashNotice(`Unblocked ${p.firstName || p.id}`, true), () => flashNotice('Could not unblock. Try again.', true))} onLogout={() => { setAccountOpen(false); onLogout(); }} onDeleteAccount={() => { setAccountOpen(false); setDeleting(true); }} hasPhoto={!!inbox?.user?.avatar} onPhoto={(remove) => { setAccountOpen(false); (remove ? saveAvatar(null) : pickAvatarPhoto().then((p) => p && saveAvatar(p))).catch(() => flashNotice('Could not update your photo. Try again.', true)); }} /></GlassPill> : null}
          {contactMenu && contacts.some((c) => c.id === contactMenu.id) ? <ActionMenu testID="contact-menu" anchor={contactMenu.anchor} origin={layerAt} rows={(() => { const c = contacts.find((x) => x.id === contactMenu.id); return [{ id: 'contact-report', label: 'Report', onPress: () => { setContactMenu(null); setReporting({ id: c.id, name: c.firstName || c.id, canBlock: true }); } }, { id: 'contact-block', label: 'Block', alert: true, onPress: async () => { setContactMenu(null); flashNotice(await block(c), true); } }]; })()} /> : null}
          {menuTarget ? <MessageMenu anchor={msgMenu.anchor} origin={layerAt} canEdit={Boolean(menuTarget.body)} onEdit={() => { setMsgMenu(null); setMsgSheet({ mode: 'edit', message: menuTarget }); }} onDelete={() => { setMsgMenu(null); setMsgSheet({ mode: 'delete', message: menuTarget }); }} /> : null}</View> : null}
        <Modal visible={Boolean(photoViewerUri)} transparent animationType="fade" onRequestClose={() => setPhotoViewerUri(null)}>
          <Pressable testID="photo-viewer" accessibilityRole="button" accessibilityLabel="Close photo" onPress={() => setPhotoViewerUri(null)} style={styles.photoViewer}>
            {photoViewerUri ? <Image testID="photo-viewer-image" source={{ uri: photoViewerUri }} resizeMode="contain" style={styles.photoViewerImage} pointerEvents="none" /> : null}
            <Pressable testID="photo-viewer-close" accessibilityRole="button" accessibilityLabel="Close" onPress={() => setPhotoViewerUri(null)} style={tap(styles.photoViewerClose, { top: insets.top + 8 })} hitSlop={8}><GlassPill colorScheme="dark" style={styles.photoViewerGlass}><Feather name="x" size={22} color="#fff" /></GlassPill></Pressable>
          </Pressable>
        </Modal>
        {group ? <GroupProfile key={group.id} group={{ ...group, members: group.members || [] }} people={{ ...people, [accountId]: { firstName: 'You', avatar: inbox?.user?.avatar } }} me={accountId} contacts={directs} notifyOn={notifyFor(group)} onNotify={(on) => onNotifyAll(on, group)} onAdd={(add) => saveGroup({ groupId: group.id, add })} onReport={() => { setGroupSheet(null); setReporting({ id: group.id, name: group.firstName || group.id, group: true }); }} onLeave={() => { setGroupSheet(null); leaveGroup(group.id).then(() => { syncPickedAfterRemoval(group.id); flashNotice(`Left ${group.firstName || group.id}`, true); }, () => flashNotice('Could not leave. Try again.', true)); }} onClose={() => setGroupSheet(null)} /> : null}
        {msgSheet ? <MessageSheet key={msgSheet.mode + msgSheet.message.id} {...msgSheet} onCancel={() => setMsgSheet(null)} onConfirm={(text) => { const { mode: how, message } = msgSheet; setMsgSheet(null); if (how === 'edit') { thread.patch(message.id, { body: text.trim().slice(0, 8000) }); editMessage(message.id, text).catch(() => { thread.patch(message.id, { body: message.body }); flashNotice('Could not save the edit. Try again.'); }); } else { setReplyStack((s) => { const i = s.findIndex((l) => l.id === message.id); return i < 0 ? s : s.slice(0, i); }); thread.patch(message.id, null); deleteMessage(message.id).catch(() => { thread.patch(message.id, message); flashNotice('Could not delete the message. Try again.'); }); } }} /> : null}
        <DeleteAccountSheet visible={deleting} name={String(inbox?.user?.firstName || myCode || '').trim()} onCancel={() => setDeleting(false)} onConfirm={async () => { setDeleting(false); const message = await onDeleteAccount(); if (message) flashNotice(message, true); }} />
        {reporting ? <ReportSheet key={reporting.id} name={reporting.name} canBlock={Boolean(reporting.canBlock)} onCancel={() => setReporting(null)} onSend={sendContactReport} /> : null}
        <BugReportSheet visible={Boolean(report)} report={report} onChange={(patch) => setReport((cur) => ({ ...cur, ...patch }))} onClose={() => setReport(null)} onSend={sendReport} />
        <Snackbar testID="chat-notice" text={notice.text} top={notice.top ? headerH + 8 : undefined} onDismiss={clearNotice} />
      </Animated.View>
    </View></Redact.Provider>
  );
}
const makeStyles = ({ ink, paper, edge, well }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: paper, alignItems: 'center' }, phone: { flex: 1, width: '100%', maxWidth: 480, backgroundColor: paper, overflow: 'hidden' },
  webScreen: { alignSelf: 'stretch', maxWidth: '100%', minHeight: 0 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: edge },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 16, paddingVertical: 8, gap: 8 },
  headerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  schedulePhrase: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', minWidth: 0 }, seg: { flexDirection: 'row', padding: 3, borderRadius: 18, backgroundColor: well },
  segItem: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 15 }, label: { color: ink, fontSize: 14, lineHeight: 18, flexShrink: 1 }, bold: { fontWeight: '600' },
  held: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 14, marginTop: 0, padding: 10, borderRadius: 14, backgroundColor: well },
  popover: { position: 'absolute', right: 16, marginTop: 8, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden' },
  schedulePopover: { width: 268, left: 14, right: undefined }, layer: { ...StyleSheet.absoluteFill, zIndex: 10 },
  scheduleLine: { color: ink, fontSize: 16, lineHeight: 20, flexShrink: 1 }, scheduleTime: { textDecorationLine: 'underline' },
  photoViewer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }, photoViewerImage: { width: '100%', height: '100%' }, photoViewerClose: { position: 'absolute', left: 16 },
  photoViewerGlass: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: Platform.OS === 'ios' ? undefined : 'rgba(28,28,30,0.6)' },
  pendingMain: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }, pendingText: { color: ink, fontSize: 17, lineHeight: 22, textAlign: 'center' },
  stage: { flex: 1, minHeight: 0 }, above: { zIndex: 6 }, threadContent: { gap: 14 }, footer: { position: 'absolute', left: 0, right: 0, zIndex: 2 },
});
