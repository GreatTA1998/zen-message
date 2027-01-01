import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Image, Keyboard, Modal, FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';
import {
  acceptRequest, addContact, blockPerson, connectFounder, declineRequest, leaveGroup, removeChat, openThread, recentContext, resolveUid,
  deleteMessage, editMessage, markRead, syncWillReplySoon, removeSticker, ensureShelfSticker, saveAvatar, saveGroup, saveSticker, sendMessage, setMode, setNotifyAll, setReplyLater, clearReplyLaterOnSend, setSchedule, setSummaryInterval, syncOffset, toggleReaction,
} from './data/actions';
import { isGroupId } from './data/schema';
import { GroupCreate, GroupProfile } from './GroupSheet';
import { PersonAvatar } from './contacts';
import { clockLabel, dailyClock, messageTypeLabel, threadMessages } from './delivery';
import { anchorDateFor, anchorWeekday, summaryWhenLabel, WEEKDAY_NAMES } from './notifications/time.js';
import { composerRoom, countReplies, isRoot, repliesByParent, replyPreviewText } from './replies';
import { InlineReplies, useCollapsedThreads } from './RecursiveMessage';
import { ActionMenu, ATTACH_MENU_WIDTH, MessageMenu, MessageSheet, ReportSheet } from './MessageActions';
import { FriendRequestView } from './FriendRequestView';
import { Redact, web, useTheme, tap } from './chatTheme';
import { chatSceneAsset } from './chatScenes';
import { formatTimeDivider, timeDividerMap } from './timeDividers';
import { ComposerFooter } from './ComposerFooter';
import { composerFootBottom } from './composerGeometry';
import { registerPlaceReader, takeRestoreSnapshot } from './silentUpdate';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThreadMessage } from './ThreadMessage';
import { doc, firestoreDb } from './data/firebase';
import { useSnapshot } from './data/useSnapshot';
import { WILL_REPLY_SOON, applyReplyLaterOverrides, lastOwnMessageId, replySoonAction, settleReplyLaterOverrides, willReplySoonDocId, willReplySoonFrom, willReplySoonText } from './data/willReplySoon';
import { beginAnchor, cancelAnchor, createAnchorState, noteCellLayout, noteContentSize, resolveAnchor } from './threadScrollAnchor';
import { ContactStrip } from './ContactStrip';
import { archiveTimestamp, filterAndOrderContacts, latestInboundByContact, staleArchivedIds } from './contactOrder';
import { GlassPill } from './GlassPill';
import { ModeSwitch } from './ModeSwitch';
import { useFont } from './fontPrefs';
import { BugReportSheet } from './BugReportSheet';
import { UpdateHistorySheet } from './UpdateHistorySheet';
import { contactReportBody, deliverReport, reportBody } from './bugReport';
import { ensureMessagePhoto, uriToDataUrl } from './clipboardPhoto';
import { donateSentMessageIntent } from './messageIntents';
import { buildShareOutboxItems } from './shareIntent';
import { useIncomingShare } from './useIncomingShare';
import { ShareTargetSheet } from './ShareTargetSheet';
import { pickAvatarPhoto } from './pickPhoto';
import { diagnosticsText } from './telemetry';
import * as Clipboard from 'expo-clipboard';
import { PhotoOptionsSheet, AccountMenu, DeleteAccountSheet, ScheduleSettings } from './ChatSettings';
import { useThread } from './data/thread';
import { useStickers } from './data/useStickers';
import { useOwnDrawings } from './data/useOwnDrawings';
import { noteShelfChange } from './data/ownDrawingsStore';
import { StickerTray } from './StickerTray';
import { collectPeerChatStickers, isStickerRef, isStickerSaved, mergeStickerLists, nextReactionMap } from './stickers';
import { normalizeCode } from './people';
import { PlusView } from './PlusView';
import { setBadge } from './notify';
import { newestByChat, unreadCounts } from './unread';
import { dropLegacyOpenedAt, takeLegacyOpenedAt, loadArchivedContacts, loadContactOrder, loadOutbox, loadPickedContact, outboxMedia, saveArchivedContacts, saveContactOrder, saveOutbox, savePickedContact } from './session';
import { createOutbox } from './outbox';
import { keyboardShiftConfig, useKeyboardInset } from './useKeyboardInset';
import { useThreadZoom } from './useThreadZoom';
import { reportClientError, setTelemetryScreen } from './deviceTelemetry';
import { keyboardShift } from './keyboardShift';
import { Snackbar, composerLift } from './Snackbar';
import { chatMedia, photoMedia, saveChatMedia, saveMediaLabel } from './saveChatMedia';
import { tick } from './feedback';

export function ChatScreen({ inbox, onAdd, addFailed, onLookup, onLogout, onDeleteAccount }) {
  const [panel, setPanel] = useState('chat'), [layerAt, setLayerAt] = useState({ x: 0, y: 0 });
  const { isCollapsed, toggle: toggleCollapse, expand: expandThread, reset: resetCollapsed } = useCollapsedThreads();
  const [replyingTo, setReplyingTo] = useState(null);
  const [requestBusy, setRequestBusy] = useState(false), [pendingMode, setPendingMode] = useState(null), [pendingClock, setPendingClock] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false), [accountOpen, setAccountOpen] = useState(false), [notice, setNotice] = useState({ text: '' }), [report, setReport] = useState(null), [redacted, setRedacted] = useState(false), [deleting, setDeleting] = useState(false), [photoOptions, setPhotoOptions] = useState(false), [updateHistory, setUpdateHistory] = useState(false), [msgMenu, setMsgMenu] = useState(null), [msgSheet, setMsgSheet] = useState(null);
  const [photoViewerUri, setPhotoViewerUri] = useState(null), [photoViewerMedia, setPhotoViewerMedia] = useState(null), [photoViewerNotice, setPhotoViewerNotice] = useState(''), [photoViewerSaving, setPhotoViewerSaving] = useState(false), [photoViewerRef, setPhotoViewerRef] = useState(null), [pendingOutbound, setPendingOutbound] = useState([]), [pickedId, setPickedId] = useState(null), [headerH, setHeaderH] = useState(176), [composerH, setComposerH] = useState(128);
  const [stickerTray, setStickerTray] = useState(null), [drawRequest, setDrawRequest] = useState(0);
  const composerIntentRef = useRef({ intent: 'anytime', releaseAt: null });
  const [groupSheet, setGroupSheet] = useState(null), [contactMenu, setContactMenu] = useState(null), [attachMenu, setAttachMenu] = useState(null), [deferOpen, setDeferOpen] = useState(false), [deferDismiss, setDeferDismiss] = useState(0), [reporting, setReporting] = useState(null), [stageH, setStageH] = useState(0);
  const [contactOrder, setContactOrder] = useState([]), [archivedContacts, setArchivedContacts] = useState({});
  // Scroll anchoring for inline reply threads: in the inverted list a root cell grows upward, so after a tap
  // toggles its replies we scroll by the cell's height delta and the tapped message stays at the same screen Y.
  const listRef = useRef(null), scrollOffsetRef = useRef(0), anchorRef = useRef(createAnchorState()), cellHeightsRef = useRef(new Map()), anchorTimer = useRef(null);
  const applyAnchor = (force = false) => {
    const next = resolveAnchor(anchorRef.current, scrollOffsetRef.current, force);
    if (next == null) return;
    scrollOffsetRef.current = next;
    listRef.current?.scrollToOffset({ offset: next, animated: false });
  };
  const armAnchorTimer = (ms, fn) => { clearTimeout(anchorTimer.current); anchorTimer.current = setTimeout(fn, ms); };
  const onToggleThread = (messageId, rootId) => {
    beginAnchor(anchorRef.current, rootId);
    // Fallback: apply even if no content-size change is reported; drop the request if the cell never re-laid out.
    armAnchorTimer(400, () => { applyAnchor(true); cancelAnchor(anchorRef.current); });
    toggleCollapse(messageId);
  };
  const onRootLayout = (rootId, height) => {
    noteCellLayout(anchorRef.current, rootId, height, cellHeightsRef.current);
    applyAnchor();
  };
  const onThreadContentSize = (_w, height) => {
    noteContentSize(anchorRef.current, height);
    applyAnchor();
    const restore = restoreScrollRef.current;
    if (restore && normalizeCode(restore.contactId) === normalizeCode(selectedContactId)) listRef.current?.scrollToOffset({ offset: restore.offset, animated: false });
  };
  const focusRequest = useRef(0), outboxRef = useRef(null), ownerRef = useRef(''), layerRef = useRef(null);
  const [keyboardInset, , kbDuration] = useKeyboardInset(), insets = useSafeAreaInsets(), lifted = keyboardInset > 0, footBottom = composerFootBottom({ os: Platform.OS, bottomInset: insets.bottom, keyboardOpen: lifted }), hideChrome = Platform.OS !== 'web' && lifted && panel === 'chat', stripPad = hideChrome ? 0 : headerH, { styles, quiet, ink, paper, modeIcon } = useTheme(makeStyles), { scale: fontScale } = useFont();
  useEffect(() => { loadPickedContact().then((id) => { if (id) setPickedId(id); }); }, []);
  // Silent update reloads save where the user was; put it back once so the reload feels seamless.
  const restoreScrollRef = useRef(null);
  useEffect(() => {
    let live = true;
    takeRestoreSnapshot(AsyncStorage).then((snap) => {
      if (!live || !snap) return;
      if (snap.contactId) setPickedId(snap.contactId);
      if (['chat', 'add', 'group', 'request'].includes(snap.panel)) setPanel(snap.panel);
      if (snap.contactId && Number.isFinite(snap.scrollOffset) && snap.scrollOffset > 0) restoreScrollRef.current = { contactId: snap.contactId, offset: snap.scrollOffset };
    });
    return () => { live = false; };
  }, []);
  // Header collapse is derived from the keyboard: the slide eases with the iOS keyboard curve & duration, and nothing here touches focus or menus.
  const kbTiming = web ? { duration: 0 } : keyboardShiftConfig(kbDuration);
  const chrome = useDerivedValue(() => withTiming(hideChrome ? 1 : 0, kbTiming), [hideChrome, kbDuration]), topFx = useAnimatedStyle(() => ({ transform: [{ translateY: -headerH * chrome.value }] }));
  const state = inbox?.state, rawContacts = inbox?.contacts ?? [], latestInbound = useMemo(() => latestInboundByContact(state?.messages), [state?.messages]);
  const inboxContacts = useMemo(() => filterAndOrderContacts(rawContacts, { order: contactOrder, archived: archivedContacts, latestInbound }), [rawContacts, contactOrder, archivedContacts, latestInbound]);
  // My "Will reply soon" taps, shown at once on top of the inbox copy until that copy catches up.
  const [replyLaterTaps, setReplyLaterTaps] = useState({});
  const contacts = useMemo(() => applyReplyLaterOverrides(inboxContacts, replyLaterTaps), [inboxContacts, replyLaterTaps]);
  useEffect(() => { setReplyLaterTaps((cur) => settleReplyLaterOverrides(cur, inboxContacts)); }, [inboxContacts]);
  const noteReplyLaterTap = (id, on) => setReplyLaterTaps((cur) => ({ ...cur, [id]: on === true }));
  const placeRef = useRef(null);
  useEffect(() => registerPlaceReader(() => placeRef.current), []);
  useEffect(() => { setTelemetryScreen(pickedId ? 'chat' : 'inbox'); }, [pickedId]);
  const selectedContactId = normalizeCode(contacts.find((c) => normalizeCode(c.id) === normalizeCode(pickedId))?.id || contacts[0]?.id) || null, lastRead = inbox?.lastRead, readLoaded = lastRead !== undefined;
  placeRef.current = { contactId: selectedContactId, panel, scrollOffset: scrollOffsetRef.current };
  const thread = useThread(inbox?.user?.id, selectedContactId);
  const { savedStickers, patchSticker } = useStickers(inbox?.user?.id);
  const people = inbox?.people ?? {}, blocked = inbox?.blocked, blockedIds = useMemo(() => (blocked ?? []).map((b) => b.id), [blocked]), directs = rawContacts.filter((c) => !isGroupId(c.id) && (c.status === 'active' || !c.status)), group = contacts.find((c) => c.id === groupSheet && isGroupId(c.id));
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
  const contact = contacts.find((i) => normalizeCode(i.id) === selectedContactId) ?? null, contactActive = Boolean(contact) && (contact.status === 'active' || !contact.status), contactPendingIn = contact?.status === 'pending-in', contactPendingOut = contact?.status === 'pending-out', contactDeleted = contact?.status === 'deleted';
  const { messages, replies, byId, chatStickers = [], ownMessages = [] } = useMemo(() => {
    if (!contactActive) return { messages: [], replies: new Map(), byId: new Map(), chatStickers: [], ownMessages: [] };
    const queued = new Set(pendingOutbound.map((i) => i.id)), base = threadMessages(thread.messages.filter((m) => !blockedIds.includes(m.from) && !(m.local && queued.has(m.id))).map((m) => ({ ...m, contactId: selectedContactId, direction: m.from === inbox?.user?.id ? 'out' : 'in', ...(isGroupId(selectedContactId) && m.from !== inbox?.user?.id ? { speaker: m.from } : {}), contactName: contact?.firstName || selectedContactId, releaseAt: m.receiveBy ?? null, visible: true })), selectedContactId), seen = new Set(base.map((i) => i.id));
    const pending = pendingOutbound.filter((i) => normalizeCode(i.contactId) === selectedContactId && !seen.has(i.id)).map((i) => ({ ...i, _out: true }));
    const all = [...base, ...pending];
    return { messages: all.filter(isRoot).reverse(), replies: repliesByParent(all), byId: new Map(all.map((m) => [m.id, m])), chatStickers: collectPeerChatStickers(all, inbox?.user?.id), ownMessages: all.filter((m) => m.direction === 'out') };
  }, [selectedContactId, contact, thread.messages, contactActive, pendingOutbound, inbox?.user?.id, blockedIds]);
  const scene = useMemo(() => chatSceneAsset(selectedContactId), [selectedContactId]);
  const timeDividers = useMemo(() => timeDividerMap([...messages].reverse()), [messages]);
  const mode = pendingMode ?? state?.mode ?? 'batched', focused = mode !== 'relaxed', serverClock = dailyClock(state);
  const clock = pendingClock && (pendingClock.hour !== serverClock.hour || pendingClock.minute !== serverClock.minute) ? pendingClock : serverClock;
  const intervalDays = [1, 2, 3, 7].includes(state?.intervalDays) ? state.intervalDays : 1, anchorDate = typeof state?.anchorDate === 'string' ? state.anchorDate : null;
  const time = summaryWhenLabel({ ...clock, intervalDays, anchorDate }, new Date(), new Date().getTimezoneOffset(), clockLabel), accountId = inbox?.user?.id ?? '', myCode = inbox?.user?.friendCode || accountId;
  ownerRef.current = accountId;
  useEffect(() => { if (accountId) syncOffset().catch(() => {}); }, [accountId]);
  useEffect(() => {
    if (!accountId) { setContactOrder([]); setArchivedContacts({}); return undefined; }
    let alive = true;
    Promise.all([loadContactOrder(accountId), loadArchivedContacts(accountId)]).then(([ord, arch]) => {
      if (!alive) return;
      setContactOrder(ord);
      setArchivedContacts(arch);
    });
    return () => { alive = false; };
  }, [accountId]);
  useEffect(() => {
    const stale = staleArchivedIds(archivedContacts, latestInbound);
    if (!stale.length) return;
    setArchivedContacts((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const id of stale) { if (id in next) { delete next[id]; changed = true; } }
      if (changed && accountId) saveArchivedContacts(accountId, next).catch(() => {});
      return changed ? next : prev;
    });
  }, [archivedContacts, latestInbound, accountId]);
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
  const closeMenus = () => { setScheduleOpen(false); setAccountOpen(false); setMsgMenu(null); setContactMenu(null); setAttachMenu(null); };
  const closeDeferMenu = () => setDeferDismiss((n) => n + 1), closeAllMenus = () => { closeMenus(); closeDeferMenu(); };
  // Touch long-press opens the menu while the finger is still down; lifting it then sends a compatibility click that lands on the
  // freshly mounted menu backdrop and closed the menu at once. Swallow exactly that one click (the first click after the lift).
  const swallowLiftClick = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
    let lifted = false, timer = null;
    // Only a touch lift is followed by a compatibility click; a mouse release must not arm the guard.
    const onLift = (e) => { if (!swallowLiftClick.current || (e.type === 'pointerup' && e.pointerType !== 'touch')) return; lifted = true; clearTimeout(timer); timer = setTimeout(() => { swallowLiftClick.current = false; lifted = false; }, 700); };
    const onClick = (e) => { if (!lifted) return; lifted = false; swallowLiftClick.current = false; clearTimeout(timer); e.preventDefault(); e.stopPropagation(); };
    // Compatibility clicks happen before any new pointer down. A new interaction after the lift must reach its target.
    const onNewInteraction = () => { if (!lifted) return; lifted = false; swallowLiftClick.current = false; clearTimeout(timer); };
    const nextInteractions = ['pointerdown', 'touchstart', 'keydown'];
    document.addEventListener('touchend', onLift, true); document.addEventListener('pointerup', onLift, true); document.addEventListener('click', onClick, true);
    for (const name of nextInteractions) document.addEventListener(name, onNewInteraction, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('touchend', onLift, true); document.removeEventListener('pointerup', onLift, true); document.removeEventListener('click', onClick, true);
      for (const name of nextInteractions) document.removeEventListener(name, onNewInteraction, true);
    };
  }, []);
  useEffect(() => { setReplyingTo(null); resetCollapsed(); }, [selectedContactId, panel, resetCollapsed]);
  const syncPickedAfterRemoval = (targetId) => {
    if (normalizeCode(pickedId) !== normalizeCode(targetId) && normalizeCode(selectedContactId) !== normalizeCode(targetId)) return;
    const nextId = normalizeCode(contacts.find((c) => normalizeCode(c.id) !== normalizeCode(targetId))?.id) || null;
    setPickedId(nextId);
    savePickedContact(nextId).catch(() => {});
  };
  const archiveContact = (c) => {
    const id = normalizeCode(c?.id);
    if (!id) return;
    const at = archiveTimestamp(id, latestInbound);
    setArchivedContacts((prev) => {
      const next = { ...prev, [id]: at };
      if (accountId) saveArchivedContacts(accountId, next).catch(() => {});
      return next;
    });
    syncPickedAfterRemoval(id);
    setPanel('chat');
    flashNotice(`Archived ${c.firstName || c.id}. They’ll reappear if they message you.`, true);
  };
  const unarchiveContact = (rawId, select = false) => {
    const id = normalizeCode(rawId);
    if (!id) return;
    setArchivedContacts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      if (accountId) saveArchivedContacts(accountId, next).catch(() => {});
      return next;
    });
    if (select) {
      setPickedId(id);
      savePickedContact(id).catch(() => {});
    }
  };
  const reorderContacts = (nextOrder) => {
    setContactOrder(nextOrder);
    if (accountId) saveContactOrder(accountId, nextOrder).catch(() => {});
  };
  const withRequestBusy = async (fn) => { setRequestBusy(true); try { await fn(); } finally { setRequestBusy(false); } };
  if (!outboxRef.current) outboxRef.current = createOutbox({ load: () => loadOutbox(ownerRef.current), save: (items) => saveOutbox(items, ownerRef.current), media: outboxMedia, onChange: setPendingOutbound, onQueued: (item) => { Promise.resolve().then(() => { setReplyLaterTaps((cur) => ({ ...cur, [item.contactId]: false })); return clearReplyLaterOnSend(item.contactId); }).catch((e) => console.warn('[reply-later] clear', e)); }, send: (item) => sendMessage(item) });
  const outbox = outboxRef.current;
  useEffect(() => { if (!accountId) return undefined; let alive = true; outbox.hydrate().catch(() => {}); const sub = AppState.addEventListener('change', (s) => { if (s === 'active' && alive) outbox.drain(); }); return () => { alive = false; sub.remove(); }; }, [outbox, accountId]);
  const { sharedPayload, clearShare } = useIncomingShare();
  /** Root messages and inline replies both land here; a reply only adds its parentId. */
  const send = async ({ body, photo, sticker, file = null, intent, releaseAt }) => {
    if (!contact) return false;
    const parentId = replyingTo && byId.has(replyingTo) ? replyingTo : null;
    const item = { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, contactId: contact.id, contactName: contact.firstName || contact.id, body, photo, sticker, file, intent, createdAt: Date.now(), visible: true, releaseAt, direction: 'out', ...(parentId ? { parentId } : {}) };
    try {
      await outbox.enqueue(item);
      donateSentMessageIntent({ conversationId: contact.id, displayName: contact.firstName || contact.id, isGroup: isGroupId(contact.id) });
      if (parentId) { expandThread(parentId); setReplyingTo(null); }
      return true;
    } catch { flashNotice('Could not save message. Try again.'); return false; }
  };
  const sendSharedToTarget = async (target, payload) => {
    const shrunkPhotos = [];
    for (const p of payload.photos || []) {
      const raw = await uriToDataUrl(p.uri, p.mimeType);
      const photo = raw ? await ensureMessagePhoto(raw, { sourceUri: p.uri }) : null;
      if (photo) shrunkPhotos.push(photo);
    }
    const items = buildShareOutboxItems({ target, text: payload.text, shrunkPhotos, audioFiles: payload.audioFiles });
    if (!items.length) return false;
    for (const item of items) await outbox.enqueue(item);
    donateSentMessageIntent({ conversationId: target.id, displayName: target.firstName || target.id, isGroup: isGroupId(target.id) });
    pickContact(target);
    clearShare();
    return true;
  };
  const toggleSchedule = () => { closeDeferMenu(); setAccountOpen(false); setScheduleOpen((v) => !v); }, toggleAccount = () => { closeDeferMenu(); setScheduleOpen(false); setAccountOpen((v) => !v); };
  const toggleAttach = (key, anchor, rows) => { const same = attachMenu?.key === key; closeMenus(); if (!same && anchor) { closeDeferMenu(); setAttachMenu({ key, anchor, rows }); } };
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
  const openReport = async () => { closeMenus(); await frame(); const raw = await snap(); setRedacted(Boolean(raw)); await settle(); const masked = raw && (await snap()); setRedacted(false); setReport({ raw: masked && raw, masked }); };
  const openPhoto = (uri, ref = null, stored = null) => { Keyboard.dismiss(); closeMenus(); setPhotoViewerUri(uri); setPhotoViewerRef(isStickerRef(ref) ? ref : null); setPhotoViewerMedia(photoMedia(stored || ref || uri, uri)); setPhotoViewerNotice(''); };
  const saveViewerMedia = async (e) => {
    e?.stopPropagation?.();
    if (!photoViewerMedia || photoViewerSaving) return;
    setPhotoViewerSaving(true);
    try { await saveChatMedia(photoViewerMedia, (text) => setPhotoViewerNotice(text)); }
    finally { setPhotoViewerSaving(false); }
  };
  // Own drawings from every chat (scanned per chat + seen live here and in the outbox), so a drawing made in one chat is reusable in all of them.
  const chatIds = useMemo(() => [...new Set(rawContacts.filter((c) => isGroupId(c.id) || c.status === 'active' || !c.status).map((c) => normalizeCode(c.id)).filter(Boolean))], [rawContacts]);
  const drawingsLazy = Boolean(msgMenu || stickerTray);
  const { saved: shelfSaved, own: ownDrawings } = useOwnDrawings(inbox?.user?.id, chatIds, savedStickers, { pending: pendingOutbound, visible: ownMessages, lazy: drawingsLazy, saveShelf: ensureShelfSticker });
  const quickStickers = useMemo(() => mergeStickerLists([shelfSaved, ownDrawings, chatStickers]), [shelfSaved, ownDrawings, chatStickers]);
  const trayOwnDrawings = useMemo(() => ownDrawings.filter((d) => !isStickerSaved(shelfSaved, d.ref)), [ownDrawings, shelfSaved]);
  const trayChatStickers = useMemo(() => chatStickers.filter((d) => !isStickerSaved(shelfSaved, d.ref) && !ownDrawings.some((o) => o.ref === d.ref)), [chatStickers, shelfSaved, ownDrawings]);
  const handleSaveSticker = (ref, shouldSave) => {
    if (!isStickerRef(ref)) return;
    patchSticker(ref, shouldSave);
    noteShelfChange(accountId, ref, shouldSave);
    (shouldSave ? saveSticker(ref) : ownDrawings.some((d) => d.ref === ref) ? Promise.resolve() : removeSticker(ref)).then(
      () => flashNotice(shouldSave ? 'Saved to stickers' : 'Removed from stickers'),
      () => { patchSticker(ref, !shouldSave); flashNotice(shouldSave ? 'Could not save sticker. Try again.' : 'Could not remove sticker. Try again.'); },
    );
  };
  const handleToggleReaction = (messageId, value) => {
    const target = byId.get(messageId);
    if (!target || target._out || !accountId) return;
    const prevMap = target.reactions || {};
    const nextMap = nextReactionMap(prevMap, accountId, value);
    thread.patch(messageId, { reactions: nextMap });
    toggleReaction(messageId, value, prevMap[accountId] ?? null).catch(() => {
      thread.patch(messageId, { reactions: prevMap });
      flashNotice('Could not save reaction. Try again.');
    });
  };
  const sendStickerRef = (ref) => {
    setStickerTray(null);
    if (!ref || !contactActive) return;
    send({ body: '', photo: null, sticker: ref, intent: composerIntentRef.current.intent || 'anytime', releaseAt: composerIntentRef.current.releaseAt ?? null });
  };
  const notifyFor = (c) => c?.notifyAll === true, notifyOn = notifyFor(contact);
  const onNotifyAll = (on, target = contact) => {
    if (!target) return;
    setNotifyAll(target.id, on).catch((e) => console.warn('[notify] override', e));
  };
  const onReplyLater = (on, target) => {
    if (!target) return;
    noteReplyLaterTap(target.id, on);
    setReplyLater(target.id, on).catch((e) => {
      // Undo the optimistic marker only when the private marker itself was not saved.
      if (!e?.markerSaved) setReplyLaterTaps((cur) => ({ ...cur, [target.id]: on !== true }));
      console.warn('[reply-later] toggle', e);
      void reportClientError(e instanceof Error ? e : new Error(String(e)), { kind: 'error' });
      flashNotice('Could not update read status. Try again.');
    });
  };
  const openGroup = async ({ name, add }) => { const { groupId } = await saveGroup({ name, add }); setPickedId(groupId); savePickedContact(groupId).catch((e) => console.warn('[groups] pick', e)); setPanel('chat'); };
  const who = (m) => (m.speaker ? { id: m.speaker, name: people[m.speaker]?.firstName, uri: people[m.speaker]?.avatar || null } : m.direction === 'in' ? { id: contact?.id, name: contact?.firstName, uri: contact?.avatar } : { id: accountId, name: inbox?.user?.firstName, uri: inbox?.user?.avatar });
  // "Will reply soon": the shared signal other people in this chat set, shown under my latest message to them.
  const soonDb = firestoreDb(), soonKey = accountId && selectedContactId && contactActive ? willReplySoonDocId(accountId, selectedContactId) : null;
  const soonRef = useMemo(() => (soonDb && soonKey ? doc(soonDb, WILL_REPLY_SOON, soonKey) : null), [soonDb, soonKey]);
  const soonSnap = useSnapshot(soonRef, (snap) => (snap.exists() ? snap.data()?.soon || {} : {}));
  const soonFrom = useMemo(() => willReplySoonFrom(soonSnap.value, { me: accountId, chat: selectedContactId, messages: [...byId.values()] }), [soonSnap.value, accountId, selectedContactId, byId]);
  const soonText = willReplySoonText(soonFrom, { group: isGroupId(selectedContactId), nameOf: (id) => people[id]?.firstName });
  const soonAnchor = soonText ? lastOwnMessageId([...byId.values()]) : null;
  const mySoon = Boolean(soonSnap.value && accountId in soonSnap.value), myMarked = contact?.replyLater === true;
  useEffect(() => {
    if (!soonSnap.ready || soonSnap.error || !selectedContactId || !contactActive) return;
    syncWillReplySoon(selectedContactId, myMarked, mySoon).catch((e) => { console.warn('[will-reply-soon] sync', e); void reportClientError(e instanceof Error ? e : new Error(String(e)), { kind: 'error' }); });
  }, [soonSnap.ready, soonSnap.error, soonSnap.value, selectedContactId, contactActive, myMarked, mySoon]);
  const renderMessage = (item, depth = 0, ancestors = []) => {
    const kids = (replies.get(item.id) || []).filter((m) => !ancestors.includes(m.id));
    const hasKids = kids.length > 0, collapsed = hasKids && isCollapsed(item.id);
    const childCount = collapsed ? countReplies(item.id, replies) : 0;
    const threadNode = hasKids && !collapsed ? <InlineReplies depth={depth} replies={kids} renderMessage={(m) => renderMessage(m, depth + 1, [...ancestors, item.id])} /> : null;
    return <ThreadMessage key={item.id} message={item} myUid={accountId} timeDivider={depth === 0 ? timeDividers.get(item.id) : null} who={who} onToggleCollapse={hasKids ? () => onToggleThread(item.id, depth === 0 ? item.id : ancestors[0]) : undefined} collapsed={collapsed} replyCount={childCount} onLongPress={!item._out && !item.failed ? (anchor) => { closeMenus(); swallowLiftClick.current = web; setMsgMenu({ id: item.id, depth, anchor }); } : undefined} onToggleReaction={handleToggleReaction} onRetry={item.failed ? () => outbox.retry(item.id) : undefined} onOpenPhoto={openPhoto} flat={depth > 0} thread={threadNode} willReplySoon={item.id === soonAnchor ? soonText : ''} />;
  };
  const kbLift = keyboardShift(keyboardInset, false);
  const kbShift = useDerivedValue(() => withTiming(kbLift, kbTiming), [kbLift, kbDuration]);
  const padKb = useAnimatedStyle(() => ({ paddingBottom: kbShift.value }));
  const replyTarget = replyingTo ? byId.get(replyingTo) : null;
  const replyBar = replyTarget ? { id: replyTarget.id, label: replyPreviewText(replyTarget) } : null;
  const menuOpen = scheduleOpen || accountOpen, layerOpen = menuOpen || Boolean(msgMenu || contactMenu || attachMenu), deferMenuOpen = deferOpen && !layerOpen, menuTarget = msgMenu && byId.get(msgMenu.id), composerOn = panel === 'chat' && !contactPendingOut && contactActive, showComposer = composerOn;
  useEffect(() => { composerLift.value = showComposer ? composerH + footBottom : Math.max(16, insets.bottom); }, [showComposer, composerH, footBottom, insets.bottom]);
  useEffect(() => {
    if (!layerOpen && !deferMenuOpen && !replyingTo) return undefined;
    const close = () => (layerOpen || deferMenuOpen ? closeAllMenus() : setReplyingTo(null));
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    }
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, [layerOpen, deferMenuOpen, replyingTo]);
  const androidBottom = Platform.OS === 'android' && !lifted ? insets.bottom : 0;
  const otherPanelBottom = Math.max(androidBottom, 0);
  const panelBottomStyle = otherPanelBottom ? { paddingBottom: otherPanelBottom } : null;
  const { zoomProps, recordZoom } = useThreadZoom(listRef, selectedContactId + ':' + fontScale);
  return (
    <Redact.Provider value={redacted}><View style={[styles.root, { marginTop: -insets.top }]}>
      <Animated.View style={[styles.phone, web && styles.webScreen, padKb]}>
        {!redacted ? <Image testID="chat-scene" source={scene.source} resizeMode="cover" style={StyleSheet.absoluteFill} pointerEvents="none" /> : null}
        {!redacted ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.sceneVeil]} /> : null}
        <Animated.View testID="schedule-panel" onLayout={(e) => setHeaderH(Math.ceil(e.nativeEvent.layout.height))} style={[styles.top, topFx, { paddingTop: insets.top }]}>
          <GlassPill pointerEvents="none" testID="top-sheet" style={StyleSheet.absoluteFill} />
            <View testID="top-bar" style={styles.header}>
              <View style={styles.headerMain}>
                <ModeSwitch focused={focused} onChange={onToggleFocus} />
                {focused ? <Pressable testID="schedule-time" accessibilityRole="button" accessibilityLabel={'Summary ' + time} hitSlop={8} onPress={toggleSchedule} style={tap(styles.modeLabel)}><Text testID="schedule-label" style={styles.scheduleLine}>Summary <Text style={styles.scheduleTime}>{time}</Text></Text></Pressable>
                  : <Text testID="schedule-label" style={[styles.scheduleLine, styles.modeLabel, { color: modeIcon }]}>Notified by all</Text>}
              </View>
              <Pressable testID="account-settings-button" accessibilityRole="button" accessibilityLabel="Account settings" accessibilityState={{ expanded: accountOpen }} hitSlop={6} onPress={toggleAccount} style={tap()}>
                <PersonAvatar id={accountId} name={inbox?.user?.firstName} uri={inbox?.user?.avatar} size={38} />
              </Pressable>
            </View>
          <ContactStrip contacts={contacts} selectedContactId={selectedContactId} panel={panel} mode={mode} unread={unread} onPick={pickContact} onHold={(item, anchor) => { if (isGroupId(item.id)) setGroupSheet(item.id); else if (anchor) { closeMenus(); swallowLiftClick.current = web; setContactMenu({ id: item.id, anchor }); } }} onHoldDrag={(item) => { if (isGroupId(item.id)) setGroupSheet((cur) => cur === item.id ? null : cur); else setContactMenu((cur) => cur?.id === item.id ? null : cur); }} onReorder={reorderContacts} onToggleAdd={() => setPanel((cur) => (cur === 'add' ? 'chat' : 'add'))} />
        </Animated.View>
        <View style={[styles.stage, deferMenuOpen && styles.deferStage]} onLayout={(e) => setStageH(Math.ceil(e.nativeEvent.layout.height))}>
          {panel === 'add' ? <View style={[styles.stage, { paddingTop: stripPad }, panelBottomStyle]}><PlusView code={myCode} onLookup={onLookup} onNewGroup={() => setPanel('group')} onAdd={async (code) => { if (addFailed) addFailed.current = () => { setPickedId(null); setPanel('add'); flashNotice('Could not add that ID. Try again.', true); }; const result = await onAdd(code); if (!result?.error) { const resolved = normalizeCode(result?.id) || normalizeCode(code); unarchiveContact(resolved, true); setPanel('chat'); } return result?.error || ''; }} /></View> : null}
          {panel === 'group' ? <View style={[styles.stage, { paddingTop: stripPad }, panelBottomStyle]}><GroupCreate contacts={directs} onCreate={openGroup} /></View> : null}
          {panel === 'request' && contactPendingIn && contact ? <View style={[styles.stage, { paddingTop: stripPad }, panelBottomStyle]}><FriendRequestView contact={contact} busy={requestBusy} onAccept={() => withRequestBusy(async () => { await acceptRequest(contact.id); setPanel('chat'); })} onDecline={() => withRequestBusy(async () => { const declinedId = contact.id; await declineRequest(declinedId); syncPickedAfterRemoval(declinedId); setPanel('chat'); })} onBlock={() => withRequestBusy(async () => flashNotice(await block(contact), true))} onReport={() => setReporting({ id: contact.id, name: contact.firstName || contact.id, canBlock: true })} /></View> : null}
          {panel === 'chat' && contactDeleted ? <View testID="thread-deleted" style={[styles.pendingMain, { paddingTop: stripPad }, panelBottomStyle]}><Text style={styles.pendingText}>{contact.firstName ? (redacted ? '••' : contact.firstName) + ' deleted their account.' : 'This account was deleted.'}</Text><Pressable testID="remove-chat" accessibilityRole="button" accessibilityLabel="Remove chat" onPress={() => { const id = contact.id; removeChat(id).then(() => syncPickedAfterRemoval(id)).catch(() => flashNotice('Could not remove chat. Try again.', true)); }} style={tap(styles.removeChat)}><Text style={styles.removeChatText}>Remove chat</Text></Pressable></View> : null}
          {panel === 'chat' && !contactDeleted && (contactPendingOut || !contact) ? <View testID="thread-empty" style={[styles.pendingMain, { paddingTop: stripPad }, panelBottomStyle]}><Text style={styles.pendingText}>{contact ? `Waiting for ${redacted ? '••' : contact.firstName || contact.id} to accept.` : 'Tap + new contact to add someone.'}</Text></View> : null}
          {panel === 'chat' && contact && !contactPendingOut && !contactDeleted ? (
            <View style={styles.stage}>
            <FlatList ref={listRef} key={selectedContactId + ':' + fontScale} testID="thread" inverted data={messages} keyExtractor={(m) => m.id} renderItem={({ item }) => <View onLayout={(e) => onRootLayout(item.id, e.nativeEvent.layout.height)}>{renderMessage(item, 0)}</View>} style={styles.stage} contentContainerStyle={[styles.threadContent, { flexGrow: 1, paddingBottom: stripPad + 22, paddingTop: (composerOn ? composerH : 0) + footBottom + 16 }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={false} contentInsetAdjustmentBehavior="never" scrollEventThrottle={16} onContentSizeChange={onThreadContentSize} onScrollBeginDrag={() => { cancelAnchor(anchorRef.current); restoreScrollRef.current = null; }} {...zoomProps} onScroll={(e) => { const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent; recordZoom?.(e.nativeEvent); scrollOffsetRef.current = contentOffset.y; if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 32) thread.loadOlder(); }} />
            </View>
          ) : null}
          {deferMenuOpen ? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress={closeAllMenus} style={StyleSheet.absoluteFill} /> : null}
          {showComposer ? <View style={[styles.footer, { bottom: footBottom }]} onLayout={(e) => setComposerH(Math.ceil(e.nativeEvent.layout.height))}><ComposerFooter testID="composer" persistDraft={"c." + selectedContactId} room={composerRoom(stageH, hideChrome ? insets.top : headerH, footBottom + 20)} disabled={!contactActive} attachOpen={attachMenu?.key === 'composer'} onAttachMenu={toggleAttach} onOpenStickers={() => { closeAllMenus(); setStickerTray({ mode: 'send' }); }} onIntentChange={(next) => { composerIntentRef.current = next; }} drawRequest={drawRequest} deferDismiss={deferDismiss} onDeferMenuChange={setDeferOpen} onSend={send} replyTo={replyBar} onCancelReply={() => setReplyingTo(null)} /></View> : null}
        </View>
        {layerOpen ? <View ref={layerRef} onLayout={() => layerRef.current?.measureInWindow((x, y) => setLayerAt({ x, y }))} testID="menu-layer" pointerEvents="box-none" style={styles.layer}>{menuOpen || msgMenu || contactMenu || attachMenu ? <Pressable testID="menu-backdrop" accessibilityLabel="Close menu" onPress={closeAllMenus} style={[StyleSheet.absoluteFill, msgMenu && styles.holdBackdrop]} /> : null}
          {scheduleOpen ? <GlassPill testID="schedule-popover" style={[styles.popover, styles.schedulePopover, { top: headerH }]}><ScheduleSettings hour={clock.hour} minute={clock.minute} intervalDays={intervalDays} anchorDate={anchorDate} weekdayName={WEEKDAY_NAMES[anchorWeekday(intervalDays === 7 && anchorDate ? anchorDate : anchorDateFor(new Date(), clock.hour, clock.minute, new Date().getTimezoneOffset()))] || 'Wednesday'} onChoose={(h, m) => { setPendingClock({ hour: h, minute: m }); setSchedule(h, m).catch(() => setPendingClock(null)); }} onInterval={(days) => { const offset = new Date().getTimezoneOffset(); setSummaryInterval(days, days === 1 ? null : anchorDateFor(new Date(), clock.hour, clock.minute, offset)).catch(() => {}); }} /></GlassPill> : null}
          {accountOpen ? <GlassPill testID="account-popover" style={[styles.popover, { top: headerH }]}><AccountMenu userId={myCode} blocked={blocked} onUnblock={(p) => blockPerson(p.id, false).then(() => flashNotice(`Unblocked ${p.firstName || p.id}`, true), () => flashNotice('Could not unblock. Try again.', true))} onLogout={() => { setAccountOpen(false); onLogout(); }} onDeleteAccount={() => { setAccountOpen(false); setDeleting(true); }} onReportBug={openReport} onUpdateHistory={() => { setAccountOpen(false); setUpdateHistory(true); }} hasPhoto={!!inbox?.user?.avatar} photoUri={inbox?.user?.avatar} onPhotoOptions={() => { setAccountOpen(false); setPhotoOptions(true); }} onPhoto={(remove) => { setAccountOpen(false); (remove ? saveAvatar(null) : pickAvatarPhoto().then((p) => p && saveAvatar(p))).catch(() => flashNotice('Could not update your photo. Try again.', true)); }} /></GlassPill> : null}
          {attachMenu ? <ActionMenu testID="attach-popover" anchor={attachMenu.anchor} origin={layerAt} rows={attachMenu.rows} placement="above" align="start" width={ATTACH_MENU_WIDTH} minTop={stripPad} /> : null}
          {contactMenu && contacts.some((c) => c.id === contactMenu.id) ? <ActionMenu testID="contact-menu" width={300} anchor={contactMenu.anchor} origin={layerAt} rows={(() => { const c = contacts.find((x) => x.id === contactMenu.id); return [...(c.status === 'active' || !c.status ? [{ id: 'contact-notify', label: 'Always notify', toggle: { value: Boolean(notifyFor(c)) }, onPress: () => { setContactMenu(null); const next = !notifyFor(c); tick('Medium'); onNotifyAll(next, c); if (next) flashNotice(`Every message from ${c.firstName || c.id} will notify you`, true); } }, { id: 'contact-reply-later', label: replySoonAction(c.replyLater).label, icon: replySoonAction(c.replyLater).icon, onPress: () => { setContactMenu(null); tick('Medium'); onReplyLater(replySoonAction(c.replyLater).next, c); } }] : []), { id: 'contact-archive', label: 'Archive', onPress: () => { setContactMenu(null); archiveContact(c); } }, { id: 'contact-report', label: 'Report', onPress: () => { setContactMenu(null); setReporting({ id: c.id, name: c.firstName || c.id, canBlock: true }); } }, { id: 'contact-block', label: 'Block', alert: true, onPress: async () => { setContactMenu(null); flashNotice(await block(c), true); } }]; })()} /> : null}
          {menuTarget ? <MessageMenu anchor={msgMenu.anchor} origin={layerAt} incoming={menuTarget.direction === 'in'} minTop={stripPad} timestamp={formatTimeDivider(menuTarget.createdAt)?.label || ''} messageType={messageTypeLabel(menuTarget.intent)} myReaction={menuTarget.reactions?.[accountId] ?? null} quickStickers={quickStickers} onReact={(value) => { const { id } = msgMenu; setMsgMenu(null); handleToggleReaction(id, value); }} onMoreStickers={() => { const { id } = msgMenu; setMsgMenu(null); setStickerTray({ mode: 'react', messageId: id }); }} onReply={() => { const { id } = msgMenu; setMsgMenu(null); setReplyingTo(id); }} onCopy={menuTarget.body ? () => { const text = menuTarget.body; setMsgMenu(null); Clipboard.setStringAsync(text).then(() => flashNotice('Copied'), () => flashNotice('Could not copy. Try again.')); } : undefined} onSaveMedia={chatMedia(menuTarget) ? () => { const media = chatMedia(menuTarget); setMsgMenu(null); saveChatMedia(media, flashNotice); } : undefined} saveMediaLabel={saveMediaLabel()} stickerSaved={Boolean(menuTarget.sticker && isStickerSaved(shelfSaved, menuTarget.sticker))} onSaveSticker={isStickerRef(menuTarget.sticker) ? () => { const ref = menuTarget.sticker; setMsgMenu(null); handleSaveSticker(ref, true); } : undefined} onRemoveSticker={isStickerRef(menuTarget.sticker) ? () => { const ref = menuTarget.sticker; setMsgMenu(null); handleSaveSticker(ref, false); } : undefined} canEdit={menuTarget.direction === 'out' && Boolean(menuTarget.body)} onEdit={() => { setMsgMenu(null); setMsgSheet({ mode: 'edit', message: menuTarget }); }} canDelete={menuTarget.direction === 'out'} onDelete={() => { setMsgMenu(null); setMsgSheet({ mode: 'delete', message: menuTarget }); }} /> : null}</View> : null}
        <Modal visible={Boolean(photoViewerUri)} transparent animationType="fade" onRequestClose={() => { setPhotoViewerUri(null); setPhotoViewerRef(null); }}>
          <Pressable testID="photo-viewer" accessibilityRole="button" accessibilityLabel="Close photo" onPress={() => { setPhotoViewerUri(null); setPhotoViewerRef(null); }} style={styles.photoViewer}>
            {photoViewerUri ? <Image testID="photo-viewer-image" source={{ uri: photoViewerUri }} resizeMode="contain" style={styles.photoViewerImage} pointerEvents="none" /> : null}
            <Pressable testID="photo-viewer-close" accessibilityRole="button" accessibilityLabel="Close" onPress={() => { setPhotoViewerUri(null); setPhotoViewerRef(null); }} style={tap(styles.photoViewerClose, { top: insets.top + 8 })} hitSlop={8}><GlassPill colorScheme="dark" style={styles.photoViewerGlass}><Feather name="x" size={22} color="#fff" /></GlassPill></Pressable>
            {photoViewerRef ? <Pressable testID="photo-viewer-save-sticker" accessibilityRole="button" accessibilityLabel={isStickerSaved(shelfSaved, photoViewerRef) ? 'Remove from saved stickers' : 'Save sticker'} onPress={() => handleSaveSticker(photoViewerRef, !isStickerSaved(shelfSaved, photoViewerRef))} style={tap(styles.photoViewerSave, { top: insets.top + 8 })} hitSlop={8}><GlassPill colorScheme="dark" style={styles.photoViewerSaveGlass}><Feather name={isStickerSaved(shelfSaved, photoViewerRef) ? 'check' : 'bookmark'} size={16} color="#fff" /><Text style={styles.photoViewerSaveText}>{isStickerSaved(shelfSaved, photoViewerRef) ? 'Saved' : 'Save sticker'}</Text></GlassPill></Pressable> : null}
            {photoViewerMedia ? <Pressable testID="photo-viewer-save-media" accessibilityRole="button" accessibilityLabel={saveMediaLabel()} accessibilityState={{ busy: photoViewerSaving, disabled: photoViewerSaving }} disabled={photoViewerSaving} onPress={saveViewerMedia} style={tap(photoViewerRef ? styles.photoViewerMediaBottom : styles.photoViewerSave, photoViewerRef ? { bottom: insets.bottom + 16 } : { top: insets.top + 8 })} hitSlop={8}><GlassPill colorScheme="dark" style={styles.photoViewerGlass}>{photoViewerSaving ? <ActivityIndicator color="#fff" /> : <Feather name={Platform.OS === 'ios' ? 'share' : 'download'} size={22} color="#fff" />}</GlassPill></Pressable> : null}
            <Snackbar testID="photo-viewer-notice" text={photoViewerNotice} top={insets.top + 64} onDismiss={() => setPhotoViewerNotice('')} />
          </Pressable>
        </Modal>
        {group ? <GroupProfile key={group.id} group={{ ...group, members: group.members || [] }} people={{ ...people, [accountId]: { firstName: 'You', avatar: inbox?.user?.avatar } }} me={accountId} contacts={directs} notifyOn={notifyFor(group)} onNotify={(on) => onNotifyAll(on, group)} replyLater={group.replyLater === true} onReplyLater={(on) => onReplyLater(on, group)} onAdd={(add) => saveGroup({ groupId: group.id, add })} onArchive={() => { setGroupSheet(null); archiveContact(group); }} onReport={() => { setGroupSheet(null); setReporting({ id: group.id, name: group.firstName || group.id, group: true }); }} onLeave={() => { setGroupSheet(null); leaveGroup(group.id).then(() => { syncPickedAfterRemoval(group.id); flashNotice(`Left ${group.firstName || group.id}`, true); }, () => flashNotice('Could not leave. Try again.', true)); }} onClose={() => setGroupSheet(null)} /> : null}
        {msgSheet ? <MessageSheet key={msgSheet.mode + msgSheet.message.id} {...msgSheet} onCancel={() => setMsgSheet(null)} onConfirm={(text) => { const { mode: how, message } = msgSheet; setMsgSheet(null); if (how === 'edit') { thread.patch(message.id, { body: text.trim().slice(0, 8000) }); editMessage(message.id, text).catch(() => { thread.patch(message.id, { body: message.body }); flashNotice('Could not save the edit. Try again.'); }); } else { if (replyingTo === message.id) setReplyingTo(null); thread.patch(message.id, null); deleteMessage(message.id).catch(() => { thread.patch(message.id, message); flashNotice('Could not delete the message. Try again.'); }); } }} /> : null}
        <DeleteAccountSheet visible={deleting} name={String(inbox?.user?.firstName || myCode || '').trim()} onCancel={() => setDeleting(false)} onConfirm={async () => { setDeleting(false); const message = await onDeleteAccount(); if (message) flashNotice(message, true); }} />
        {reporting ? <ReportSheet key={reporting.id} name={reporting.name} canBlock={Boolean(reporting.canBlock)} onCancel={() => setReporting(null)} onSend={sendContactReport} /> : null}
        <PhotoOptionsSheet visible={photoOptions} onCancel={() => setPhotoOptions(false)} onChange={() => pickAvatarPhoto().then((p) => p && saveAvatar(p)).catch(() => flashNotice('Could not update your photo. Try again.', true))} onRemove={() => saveAvatar(null).catch(() => flashNotice('Could not update your photo. Try again.', true))} />
        <UpdateHistorySheet visible={updateHistory} onClose={() => setUpdateHistory(false)} />
        <BugReportSheet visible={Boolean(report)} report={report} onChange={(patch) => setReport((cur) => ({ ...cur, ...patch }))} onClose={() => setReport(null)} onSend={sendReport} />
        <StickerTray visible={Boolean(stickerTray)} mode={stickerTray?.mode || 'send'} saved={shelfSaved} own={trayOwnDrawings} chat={trayChatStickers} drawEnabled={Platform.OS !== 'android'} onSelect={(ref) => { if (stickerTray?.mode === 'react' && stickerTray.messageId) { const id = stickerTray.messageId; setStickerTray(null); handleToggleReaction(id, ref); } else sendStickerRef(ref); }} onToggleSave={handleSaveSticker} onDraw={() => { setStickerTray(null); setDrawRequest((n) => n + 1); }} onClose={() => setStickerTray(null)} />
        <ShareTargetSheet payload={sharedPayload} contacts={contacts} onSendToTarget={sendSharedToTarget} onCancel={clearShare} />
        <Snackbar testID="chat-notice" text={notice.text} top={notice.top ? headerH + 8 : undefined} onDismiss={clearNotice} />
      </Animated.View>
    </View></Redact.Provider>
  );
}
const makeStyles = ({ ink, paper, edge, well, mode }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: paper }, phone: { flex: 1, width: '100%', backgroundColor: paper, overflow: 'hidden' },
  webScreen: { minHeight: 0 },
  sceneVeil: { backgroundColor: mode === 'dark' ? 'rgba(10,14,22,0.52)' : 'rgba(255,255,255,0.14)' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: mode === 'dark' ? edge : 'rgba(60,60,67,0.14)' },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 12, paddingVertical: 9, gap: 8 },
  headerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  modeLabel: { flexShrink: 1, marginLeft: 2 },
  popover: { position: 'absolute', right: 16, marginTop: 8, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden' },
  schedulePopover: { width: 292, left: 14, right: undefined, overflow: 'visible' }, layer: { ...StyleSheet.absoluteFill, zIndex: 10 },
  scheduleLine: { color: ink, fontSize: 16, lineHeight: 20 }, scheduleTime: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  photoViewer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }, photoViewerImage: { width: '100%', height: '100%' }, photoViewerClose: { position: 'absolute', left: 16 },
  holdBackdrop: { backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.20)' },
  photoViewerGlass: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: Platform.OS === 'ios' ? undefined : 'rgba(28,28,30,0.6)' },
  photoViewerSave: { position: 'absolute', right: 16 }, photoViewerMediaBottom: { position: 'absolute', left: 16 },
  photoViewerSaveGlass: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 16, borderRadius: 22, overflow: 'hidden', backgroundColor: Platform.OS === 'ios' ? undefined : 'rgba(28,28,30,0.6)' },
  photoViewerSaveText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  pendingMain: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }, pendingText: { color: ink, fontSize: 17, lineHeight: 22, textAlign: 'center' },
  removeChat: { marginTop: 20, minHeight: 48, minWidth: 180, paddingHorizontal: 24, backgroundColor: ink, alignItems: 'center', justifyContent: 'center' }, removeChatText: { color: paper, fontSize: 17 },
  stage: { flex: 1, minHeight: 0 }, deferStage: { zIndex: 11 }, threadContent: { gap: 14 }, footer: { position: 'absolute', left: 0, right: 0, zIndex: 2 },
});
