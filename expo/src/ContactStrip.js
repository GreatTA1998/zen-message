import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import Svg, { Circle, Defs, Mask, Rect } from 'react-native-svg';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PlusIcon } from './OutlineIcons';
import { PersonAvatar } from './contacts';
import { assignContactAvatars } from './defaultAvatarPick';
import { DEFAULT_SLOT_STEP, clampScrollX, edgeScrollStep, reorderIds, siblingShiftForIndex, targetIndexFromLayouts } from './contactOrder';
import { tick } from './feedback';
import { starKind } from './notifications/policy';
import { INDICATOR_HEIGHT, ReplyLaterMarker } from './ReplyLaterMarker';
import { useFont } from './fontPrefs';
import { normalizeCode } from './people';
import { Redact, useTheme, tap, web } from './chatTheme';

const LONG_PRESS_MS = 350;
const DRAG_THRESHOLD = 10;
const STRIP_GAP = 10;

const RING_EXTENT = 6;
const SELECTED_UNREAD = { top: -5, right: -5 };
const SELECTED_STAR = { bottom: -3, right: -4 };

/** A 4px ring with a 2px gap, interrupted around badges so every indicator stays visible. */
function ActiveContactRing({ mode, hasUnread, hasStar, unreadSize }) {
  const id = 'active-contact-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const size = 50 + RING_EXTENT * 2;
  const clearance = 2;
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden
      style={{ position: 'absolute', top: -RING_EXTENT, left: -RING_EXTENT, width: size, height: size, zIndex: 0 }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs>
          <Mask id={id} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x={0} y={0} width={size} height={size}>
            <Rect x={0} y={0} width={size} height={size} fill="white" />
            {hasUnread ? <Rect
              x={50 - SELECTED_UNREAD.right - unreadSize.width - clearance + RING_EXTENT}
              y={SELECTED_UNREAD.top - clearance + RING_EXTENT}
              width={unreadSize.width + clearance * 2}
              height={unreadSize.height + clearance * 2}
              rx={unreadSize.height / 2 + clearance}
              fill="black" /> : null}
            {hasStar ? <Circle
              cx={50 - SELECTED_STAR.right - 9 + RING_EXTENT}
              cy={50 - SELECTED_STAR.bottom - 9 + RING_EXTENT}
              r={9 + clearance}
              fill="black" /> : null}
          </Mask>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={29} fill="none" stroke={mode === 'dark' ? '#FFFFFF' : '#1C1C1C'} strokeWidth={4} mask={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Shared caption so every contact, including the add button, has the same label and indicator geometry. */
function ContactCaption({ id, name, active, marked, styles, ink, mode, scale }) {
  return (
    <>
      <View style={[styles.contactLabelBox, { marginTop: 9 - 4 * scale, height: 18 * scale }]}>
        {/* An invisible, identical reference fixes the baseline for bold, Latin and CJK labels. */}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
          style={[styles.contactBaseline, { paddingTop: 4 * scale }]}>
          <Text accessible={false} numberOfLines={1} style={styles.contactBaselineText}>Hg</Text>
        </View>
        <Text numberOfLines={1} style={[styles.contactLabel, !active && styles.contactLabelOff]}>{name}</Text>
      </View>
      <View testID={id ? 'contact-indicator-slot-' + id : undefined} pointerEvents="none" style={styles.contactIndicator}>
        {active ? <View testID={id ? 'contact-indicator-' + id : undefined} pointerEvents="none" style={[styles.contactMark, { backgroundColor: ink }]} /> : null}
        {marked ? <ReplyLaterMarker id={id} mode={mode} /> : null}
      </View>
    </>
  );
}

function ContactSlot({
  item, id, index, selected, on, pending, override, star, hint, name, unreadCount, avatarIndex,
  isDragged, shift, dragDx, dragScale, styles, ink, paper, mode, fontScale,
  onLayout, cellRef, onPress, onLongPress, onPointerDown,
}) {
  const shiftAnim = useRef(new Animated.Value(0)).current;
  const [unreadSize, setUnreadSize] = useState({ width: 16, height: 16 });
  useEffect(() => {
    if (isDragged) {
      shiftAnim.setValue(0);
      return;
    }
    if (shift === 0) {
      shiftAnim.setValue(0);
      return;
    }
    Animated.timing(shiftAnim, { toValue: shift, duration: 140, useNativeDriver: !web }).start();
  }, [shift, isDragged, shiftAnim]);

  const animStyle = isDragged
    ? { zIndex: 10, opacity: 0.94, transform: [{ translateX: dragDx }, { scale: dragScale }] }
    : { zIndex: 0, transform: [{ translateX: shiftAnim }] };

  return (
    <Animated.View
      onLayout={onLayout}
      style={[styles.slot, animStyle]}
      {...(web ? { onPointerDown } : null)}
    >
      <Pressable
        ref={cellRef}
        testID={`contact-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={override ? `${name}, getting all notifications` : name}
        accessibilityHint={hint}
        accessibilityState={{ selected }}
        delayLongPress={LONG_PRESS_MS}
        onPress={onPress}
        onLongPress={onLongPress}
        style={tap([styles.contact, web && styles.noSelect])}
      >
        <View>
          {unreadCount ? <View testID={'unread-' + item.id} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; setUnreadSize((prev) => prev.width === width && prev.height === height ? prev : { width, height }); }} style={[styles.unreadBadge, { backgroundColor: ink }, on && styles.selectedUnreadBadge]} importantForAccessibility="no"><Text style={[styles.unreadText, { color: paper }]}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View> : null}
          <PersonAvatar id={id} name={item.firstName} uri={item.avatar} avatarIndex={avatarIndex} size={50} dashed={pending} style={unreadCount ? styles.avatarHalo : null} />
          {on ? <ActiveContactRing mode={mode} hasUnread={!!unreadCount} hasStar={!!star} unreadSize={unreadSize} /> : null}
          {star ? <View testID={'notify-star-' + item.id} pointerEvents="none" style={[styles.contactStar, on && styles.selectedStar]} importantForAccessibility="no"><MaterialCommunityIcons name="star" size={12} color={mode === 'dark' ? '#F59E0B' : '#D97706'} /></View> : null}
        </View>
        <ContactCaption id={item.id} name={name} active={on} marked={item.replyLater === true} styles={styles} ink={ink} mode={mode} scale={fontScale} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * Contact strip with conflict-free hold-and-drag reordering:
 * - Short tap selects contact.
 * - Horizontal swipe scrolls the strip.
 * - Long-press opens the contact menu immediately (onHold), with a haptic + lift, and locks scroll;
 *   dragging horizontally dismisses that menu and reorders contacts.
 */
export function ContactStrip({ contacts, selectedContactId, panel, mode, unread = {}, onPick, onHold, onHoldDrag, onReorder, onToggleAdd }) {
  const { styles, ink, paper, mode: colorMode } = useTheme(makeStyles), redact = useContext(Redact);
  const { scale: fontScale } = useFont();
  const cells = useRef({}), layouts = useRef([]), scrollRef = useRef(null), stripRef = useRef(null);
  // Edge auto-scroll bookkeeping while dragging: scroll offset, viewport/content sizes, strip window left.
  const scrollX = useRef(0), viewportWidth = useRef(0), contentWidth = useRef(0), stripLeft = useRef(0);
  const rafId = useRef(null);
  const assignedAvatars = useMemo(() => assignContactAvatars(contacts), [contacts]);

  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [drag, setDrag] = useState(null); // { id, fromIndex, toIndex, step } | null
  const dragDx = useRef(new Animated.Value(0)).current;
  const dragScale = useRef(new Animated.Value(1)).current;

  const dragRef = useRef({ armed: false, moved: false, id: null, item: null, fromIndex: -1, toIndex: -1, startX: 0, lastPageX: 0, startScrollX: 0, step: DEFAULT_SLOT_STEP });
  const lastX = useRef(0);
  const suppressPressUntil = useRef(0);
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const onHoldRef = useRef(onHold);
  onHoldRef.current = onHold;
  const onHoldDragRef = useRef(onHoldDrag);
  onHoldDragRef.current = onHoldDrag;
  const latestHold = useRef(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const setStripScroll = useCallback((enabled) => {
    setScrollEnabled(enabled);
    scrollRef.current?.setNativeProps?.({ scrollEnabled: enabled });
  }, []);

  const openHoldMenu = useCallback((item, id) => {
    const node = cells.current[id];
    const gesture = dragRef.current;
    latestHold.current = gesture;
    const show = (anchor) => {
      if (latestHold.current === gesture && !gesture.moved) onHoldRef.current?.(item, anchor);
    };
    if (node?.measureInWindow) node.measureInWindow((x, y, width, height) => show({ x, y, width, height }));
    else show(null);
  }, []);

  // Content-space displacement = finger movement + how far the strip has auto-scrolled since the drag began.
  // Using it for both the dragged avatar's translateX and the target slot keeps the avatar under the finger
  // while the strip scrolls, and lets it cross newly revealed slots.
  const updateDragX = useCallback((pageX) => {
    const d = dragRef.current;
    if (!d.armed) return;
    if (Number.isFinite(pageX)) d.lastPageX = pageX;
    const fingerDx = d.lastPageX - d.startX;
    if (!d.moved && Math.abs(fingerDx) > DRAG_THRESHOLD) {
      d.moved = true;
      onHoldDragRef.current?.(d.item);
    }
    if (!d.moved) return;
    const dx = fingerDx + (scrollX.current - d.startScrollX);
    dragDx.setValue(dx);
    const list = contactsRef.current;
    const nextTo = targetIndexFromLayouts(d.fromIndex, dx, layouts.current, list.length, d.step);
    if (nextTo !== d.toIndex) {
      d.toIndex = nextTo;
      tick('Light');
      setDrag((cur) => (cur ? { ...cur, toIndex: nextTo } : cur));
    }
  }, [dragDx]);

  const stopEdgeScroll = useCallback(() => {
    if (rafId.current != null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
  }, []);

  const edgeScrollFrame = useCallback(() => {
    rafId.current = null;
    const d = dragRef.current;
    if (!d.armed) return;
    if (d.moved) {
      const step = edgeScrollStep({
        localX: d.lastPageX - stripLeft.current,
        viewportWidth: viewportWidth.current,
        scrollX: scrollX.current,
        contentWidth: contentWidth.current,
      });
      if (step !== 0) {
        const next = clampScrollX(scrollX.current + step, viewportWidth.current, contentWidth.current);
        if (next !== scrollX.current) {
          scrollX.current = next;
          scrollRef.current?.scrollTo?.({ x: next, animated: false });
          updateDragX(d.lastPageX);
        }
      }
    }
    rafId.current = requestAnimationFrame(edgeScrollFrame);
  }, [updateDragX]);

  const startEdgeScroll = useCallback(() => {
    stopEdgeScroll();
    stripRef.current?.measureInWindow?.((x) => { if (Number.isFinite(x)) stripLeft.current = x; });
    rafId.current = requestAnimationFrame(edgeScrollFrame);
  }, [edgeScrollFrame, stopEdgeScroll]);

  useEffect(() => stopEdgeScroll, [stopEdgeScroll]);

  const finishDrag = useCallback((cancelled = false) => {
    const d = dragRef.current;
    if (!d.armed) return;
    stopEdgeScroll();
    const { moved, fromIndex, toIndex } = d;
    dragRef.current = { armed: false, moved: false, id: null, item: null, fromIndex: -1, toIndex: -1, startX: 0, lastPageX: 0, startScrollX: 0, step: DEFAULT_SLOT_STEP };
    suppressPressUntil.current = Date.now() + 250;
    dragDx.setValue(0);
    Animated.timing(dragScale, { toValue: 1, duration: 100, useNativeDriver: !web }).start();
    setDrag(null);
    setStripScroll(true);
    if (cancelled) return;
    if (moved) {
      if (toIndex !== fromIndex && toIndex >= 0 && fromIndex >= 0) {
        onReorderRef.current?.(reorderIds(contactsRef.current, fromIndex, toIndex));
      }
      return;
    }
  }, [dragDx, dragScale, setStripScroll, stopEdgeScroll]);

  // Web pointer listeners while a long-press drag is armed (works for both mouse and touch).
  useEffect(() => {
    if (!web || !drag || typeof window === 'undefined') return undefined;
    const swallowNextTouchClick = () => {
      // The menu is already open while holding. If no compatibility click follows the lift,
      // the next independent tap belongs to the menu and must not be swallowed.
      const nextInteractions = ['pointerdown', 'touchstart', 'keydown'];
      const clear = () => {
        clearTimeout(timer);
        window.removeEventListener('click', swallow, true);
        for (const name of nextInteractions) window.removeEventListener(name, clear, true);
      };
      const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); clear(); };
      window.addEventListener('click', swallow, true);
      for (const name of nextInteractions) window.addEventListener(name, clear, true);
      const timer = setTimeout(clear, 500);
    };
    const onMove = (e) => {
      if (!dragRef.current.armed) return;
      if (e.cancelable) e.preventDefault();
      updateDragX(e.clientX);
    };
    const onUp = (e) => {
      if (e.pointerType === 'touch') swallowNextTouchClick();
      finishDrag(false);
    };
    const onCancel = () => finishDrag(true);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [drag, updateDragX, finishDrag]);

  const armDrag = useCallback((item, id, index) => {
    const layout = layouts.current[index];
    const step = layout?.width ? layout.width + STRIP_GAP : DEFAULT_SLOT_STEP;
    dragRef.current = { armed: true, moved: false, id, item, fromIndex: index, toIndex: index, startX: lastX.current, lastPageX: lastX.current, startScrollX: scrollX.current, step };
    dragDx.setValue(0);
    Animated.timing(dragScale, { toValue: 1.08, duration: 120, useNativeDriver: !web }).start();
    tick('Medium');
    setStripScroll(false);
    setDrag({ id, fromIndex: index, toIndex: index, step });
    openHoldMenu(item, id);
    startEdgeScroll();
  }, [dragDx, dragScale, openHoldMenu, setStripScroll, startEdgeScroll]);

  return (
    <View
      ref={stripRef}
      onTouchStart={(e) => {
        const x = e.nativeEvent?.pageX;
        if (Number.isFinite(x)) lastX.current = x;
      }}
      onTouchMove={(e) => {
        const x = e.nativeEvent?.pageX;
        if (Number.isFinite(x)) {
          lastX.current = x;
          if (!web && dragRef.current.armed) updateDragX(x);
        }
      }}
      onTouchEnd={() => { if (!web && dragRef.current.armed) finishDrag(false); }}
      onTouchCancel={() => { if (!web && dragRef.current.armed) finishDrag(true); }}
      onMoveShouldSetResponderCapture={() => !web && dragRef.current.armed}
      onResponderMove={(e) => {
        const x = e.nativeEvent?.pageX;
        if (!web && Number.isFinite(x) && dragRef.current.armed) updateDragX(x);
      }}
      onResponderRelease={() => { if (!web && dragRef.current.armed) finishDrag(false); }}
      onResponderTerminate={() => { if (!web && dragRef.current.armed) finishDrag(true); }}
    >
      <ScrollView
        ref={scrollRef}
        horizontal
        scrollEnabled={scrollEnabled}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(e) => {
          // While dragging, the edge-scroll loop owns scrollX (programmatic scrollTo events can lag a frame).
          const x = e.nativeEvent?.contentOffset?.x;
          if (!dragRef.current.armed && Number.isFinite(x)) scrollX.current = x;
        }}
        onLayout={(e) => {
          const w = e.nativeEvent?.layout?.width;
          if (Number.isFinite(w)) viewportWidth.current = w;
          stripRef.current?.measureInWindow?.((x) => { if (Number.isFinite(x)) stripLeft.current = x; });
        }}
        onContentSizeChange={(w) => { if (Number.isFinite(w)) contentWidth.current = w; }}
        contentContainerStyle={styles.contacts}
        testID="contact-strip"
      >
        {contacts.map((item, index) => {
          const id = normalizeCode(item.id);
          const selected = id === selectedContactId, on = panel !== 'add' && panel !== 'group' && selected;
          const pending = item.status === 'pending-in' || item.status === 'pending-out';
          const override = !!item.notifyAll;
          const star = starKind({ mode, override, pending });
          const name = redact ? '••' : item.firstName || item.id;
          const optionsHint = pending || (item.status && item.status !== 'active') ? 'Hold for contact options' : 'Hold for options, including notification settings';
          const toggles = panel === 'chat' && selected && !pending;
          const hint = toggles ? `Turns all notifications ${override ? 'off' : 'on'}. ${optionsHint}` : optionsHint;
          const isDragged = drag?.fromIndex === index && drag?.id === id;
          const shift = drag ? siblingShiftForIndex(index, drag.fromIndex, drag.toIndex, drag.step) : 0;
          return (
            <ContactSlot
              key={item.id}
              item={item}
              id={id}
              index={index}
              selected={(panel === 'chat' || panel === 'request') && selected}
              on={on}
              pending={pending}
              override={override}
              star={star}
              hint={hint}
              name={name}
              unreadCount={unread[id] || 0}
              avatarIndex={assignedAvatars[id]}
              isDragged={isDragged}
              shift={shift}
              dragDx={dragDx}
              dragScale={dragScale}
              styles={styles}
              ink={ink}
              paper={paper}
              mode={colorMode}
              fontScale={fontScale}
              onLayout={(e) => { layouts.current[index] = e.nativeEvent.layout; }}
              cellRef={(r) => { cells.current[id] = r; }}
              onPointerDown={(e) => {
                const x = e?.clientX ?? e?.nativeEvent?.pageX;
                if (Number.isFinite(x)) lastX.current = x;
              }}
              onPress={() => {
                if (dragRef.current.armed || Date.now() < suppressPressUntil.current) return;
                onPick(item);
              }}
              onLongPress={() => armDrag(item, id, index)}
            />
          );
        })}
        <Pressable testID="add-person" accessibilityRole="button" accessibilityLabel="new contact" accessibilityState={{ selected: panel === 'add' || panel === 'group' }} onPress={onToggleAdd} style={tap([styles.contact])}>
          <View style={styles.plus}>
            <PlusIcon size={22} color={ink} />
          </View>
          <ContactCaption name="new" active={panel === 'add' || panel === 'group'} styles={styles} ink={ink} mode={colorMode} scale={fontScale} />
        </Pressable>
      </ScrollView>
    </View>
  );
}
const makeStyles = ({ ink, paper, band, mode }) => StyleSheet.create({
  contacts: { alignItems: 'flex-start', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, gap: STRIP_GAP },
  slot: { overflow: 'visible' },
  contact: { alignItems: 'center', justifyContent: 'flex-start', minWidth: 52, paddingHorizontal: 2 },
  noSelect: Platform.OS === 'web' ? { userSelect: 'none' } : {},
  selectedUnreadBadge: { ...SELECTED_UNREAD, zIndex: 2 },
  selectedStar: { ...SELECTED_STAR, zIndex: 2 },
  contactIndicator: { position: 'relative', alignSelf: 'stretch', height: INDICATOR_HEIGHT, flexShrink: 0, overflow: 'visible' },
  contactMark: { position: 'absolute', top: (INDICATOR_HEIGHT - 3) / 2, left: '50%', marginLeft: -12, width: 24, height: 3, borderRadius: 1.5 },
  contactStar: { position: 'absolute', zIndex: 1, bottom: -1, right: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: paper, boxShadow: mode === 'dark' ? '0 0 0 1px rgba(255,255,255,0.16), 0 1px 2px rgba(0,0,0,0.35)' : '0 0 0 1px rgba(60,60,67,0.14), 0 1px 2px rgba(0,0,0,0.10)', alignItems: 'center', justifyContent: 'center' },
  unreadBadge: { position: 'absolute', zIndex: 1, top: -3, right: -3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' }, unreadText: { fontSize: 10, lineHeight: 12, fontWeight: '700' },
  avatarHalo: { shadowColor: '#3f9a6e', shadowOpacity: 0.5, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  contactLabelBox: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', alignSelf: 'stretch', flexShrink: 0, overflow: 'visible' },
  contactBaseline: { width: 0, flexShrink: 0, overflow: 'hidden', opacity: 0 },
  contactBaselineText: { width: 30, fontSize: 11, lineHeight: 14, fontWeight: '500', includeFontPadding: false },
  contactLabel: { color: ink, fontSize: 11, lineHeight: 14, fontWeight: '700', textAlign: 'center', includeFontPadding: false, maxWidth: '100%' }, contactLabelOff: { color: ink, fontWeight: '500' },
  plus: { width: 50, height: 50, borderRadius: 25, backgroundColor: mode === 'dark' ? band : 'rgba(255,255,255,0.58)', boxShadow: mode === 'dark' ? '0 0 0 1px rgba(255,255,255,0.14)' : '0 0 0 1px rgba(60,60,67,0.16)', alignItems: 'center', justifyContent: 'center' },
});
