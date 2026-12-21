import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { PlusIcon } from './OutlineIcons';
import { PersonAvatar } from './contacts';
import { assignContactAvatars } from './defaultAvatarPick';
import { DEFAULT_SLOT_STEP, reorderIds, siblingShiftForIndex, targetIndexFromLayouts } from './contactOrder';
import { tick } from './feedback';
import { starKind } from './notifications/policy';
import { normalizeCode } from './people';
import { Redact, useTheme, tap, web } from './chatTheme';

const LONG_PRESS_MS = 350;
const DRAG_THRESHOLD = 10;
const STRIP_GAP = 10;

function ContactSlot({
  item, id, index, selected, on, pending, override, star, toggles, name, unreadCount, avatarIndex,
  isDragged, shift, dragDx, dragScale, styles, ink, paper,
  onLayout, cellRef, onPress, onLongPress, onPointerDown,
}) {
  const shiftAnim = useRef(new Animated.Value(0)).current;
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
        accessibilityHint={toggles ? `Turns all notifications ${override ? 'off' : 'on'}` : undefined}
        accessibilityState={{ selected }}
        delayLongPress={LONG_PRESS_MS}
        onPress={onPress}
        onLongPress={onLongPress}
        style={tap([styles.contact, web && styles.noSelect])}
      >
        <View style={on ? styles.selectedRing : null}>
          {unreadCount ? <View testID={'unread-' + item.id} style={[styles.unreadBadge, { backgroundColor: ink }]} importantForAccessibility="no"><Text style={[styles.unreadText, { color: paper }]}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View> : null}
          <PersonAvatar id={id} name={item.firstName} uri={item.avatar} avatarIndex={avatarIndex} size={50} dashed={pending} style={unreadCount ? styles.avatarHalo : null} />
          {star ? <View testID={'notify-star-' + item.id} style={styles.contactStar} importantForAccessibility="no"><MaterialCommunityIcons name="bell-ring" size={20} color={star === 'override' ? '#b3261e' : '#E5A00D'} /></View> : null}
        </View>
        <Text numberOfLines={1} style={[styles.contactLabel, !on && styles.contactLabelOff]}>{name}</Text>
        {on ? <View testID={'contact-indicator-' + item.id} pointerEvents="none" style={[styles.contactMark, { backgroundColor: ink }]} /> : null}
      </Pressable>
    </Animated.View>
  );
}

/**
 * Contact strip with conflict-free hold-and-drag reordering:
 * - Short tap selects contact.
 * - Horizontal swipe scrolls the strip.
 * - Long-press arms drag (haptic + lift + locks scroll): dragging horizontally reorders contacts;
 *   lifting without moving opens the contact long-press menu (onHold).
 */
export function ContactStrip({ contacts, selectedContactId, panel, mode, unread = {}, onPick, onHold, onReorder, onToggleAdd }) {
  const { styles, ink, paper } = useTheme(makeStyles), redact = useContext(Redact);
  const cells = useRef({}), layouts = useRef([]), scrollRef = useRef(null);
  const assignedAvatars = useMemo(() => assignContactAvatars(contacts), [contacts]);

  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [drag, setDrag] = useState(null); // { id, fromIndex, toIndex, step } | null
  const dragDx = useRef(new Animated.Value(0)).current;
  const dragScale = useRef(new Animated.Value(1)).current;

  const dragRef = useRef({ armed: false, moved: false, id: null, item: null, fromIndex: -1, toIndex: -1, startX: 0, step: DEFAULT_SLOT_STEP });
  const lastX = useRef(0);
  const suppressPressUntil = useRef(0);
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const onHoldRef = useRef(onHold);
  onHoldRef.current = onHold;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const setStripScroll = useCallback((enabled) => {
    setScrollEnabled(enabled);
    scrollRef.current?.setNativeProps?.({ scrollEnabled: enabled });
  }, []);

  const openHoldMenu = useCallback((item, id) => {
    const node = cells.current[id];
    if (node?.measureInWindow) node.measureInWindow((x, y, width, height) => onHoldRef.current?.(item, { x, y, width, height }));
    else onHoldRef.current?.(item, null);
  }, []);

  const updateDragX = useCallback((pageX) => {
    const d = dragRef.current;
    if (!d.armed) return;
    const dx = pageX - d.startX;
    if (!d.moved && Math.abs(dx) > DRAG_THRESHOLD) d.moved = true;
    if (!d.moved) return;
    dragDx.setValue(dx);
    const list = contactsRef.current;
    const nextTo = targetIndexFromLayouts(d.fromIndex, dx, layouts.current, list.length, d.step);
    if (nextTo !== d.toIndex) {
      d.toIndex = nextTo;
      tick('Light');
      setDrag((cur) => (cur ? { ...cur, toIndex: nextTo } : cur));
    }
  }, [dragDx]);

  const finishDrag = useCallback((cancelled = false) => {
    const d = dragRef.current;
    if (!d.armed) return;
    const { moved, fromIndex, toIndex, item, id } = d;
    dragRef.current = { armed: false, moved: false, id: null, item: null, fromIndex: -1, toIndex: -1, startX: 0, step: DEFAULT_SLOT_STEP };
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
    if (item) openHoldMenu(item, id);
  }, [dragDx, dragScale, openHoldMenu, setStripScroll]);

  // Web pointer listeners while a long-press drag is armed (works for both mouse and touch).
  useEffect(() => {
    if (!web || !drag || typeof window === 'undefined') return undefined;
    const swallowNextTouchClick = () => {
      const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); window.removeEventListener('click', swallow, true); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 500);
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
    dragRef.current = { armed: true, moved: false, id, item, fromIndex: index, toIndex: index, startX: lastX.current, step };
    dragDx.setValue(0);
    Animated.timing(dragScale, { toValue: 1.08, duration: 120, useNativeDriver: !web }).start();
    tick('Medium');
    setStripScroll(false);
    setDrag({ id, fromIndex: index, toIndex: index, step });
  }, [dragDx, dragScale, setStripScroll]);

  return (
    <View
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
        contentContainerStyle={styles.contacts}
        testID="contact-strip"
      >
        {contacts.map((item, index) => {
          const id = normalizeCode(item.id);
          const selected = id === selectedContactId, on = panel !== 'add' && panel !== 'group' && selected;
          const pending = item.status === 'pending-in' || item.status === 'pending-out';
          const override = !!item.notifyAll;
          const star = starKind({ mode, override, pending });
          const toggles = panel === 'chat' && selected && !pending, name = redact ? '••' : item.firstName || item.id;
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
              toggles={toggles}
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
          <Text numberOfLines={1} style={[styles.contactLabel, panel !== 'add' && panel !== 'group' && styles.contactLabelOff]}>new</Text>
          {panel === 'add' || panel === 'group' ? <View pointerEvents="none" style={[styles.contactMark, { backgroundColor: ink }]} /> : null}
        </Pressable>
      </ScrollView>
    </View>
  );
}
const makeStyles = ({ ink, quiet, band, mode }) => StyleSheet.create({
  contacts: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, gap: STRIP_GAP },
  slot: { overflow: 'visible' },
  contact: { alignItems: 'center', minWidth: 52, paddingHorizontal: 2, paddingBottom: 9 },
  noSelect: Platform.OS === 'web' ? { userSelect: 'none' } : {},
  selectedRing: { padding: 2, margin: -2, borderRadius: 27, boxShadow: mode === 'dark' ? '0 0 0 1.5px rgba(255,255,255,0.48)' : '0 0 0 1.5px rgba(63,154,110,0.55)' },
  contactMark: { position: 'absolute', bottom: 3, width: 22, height: 3, borderRadius: 1.5 },
  contactStar: { position: 'absolute', top: 0, right: -5 },
  unreadBadge: { position: 'absolute', zIndex: 1, top: -3, left: -3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' }, unreadText: { fontSize: 10, lineHeight: 12, fontWeight: '700' },
  avatarHalo: { shadowColor: '#3f9a6e', shadowOpacity: 0.5, shadowRadius: 9, shadowOffset: { width: 0, height: 0 } },
  contactLabel: { marginTop: 5, color: ink, fontSize: 11, lineHeight: 14, fontWeight: '600', textAlign: 'center' }, contactLabelOff: { color: quiet, fontWeight: '400' },
  plus: { width: 50, height: 50, borderRadius: 25, backgroundColor: mode === 'dark' ? band : 'rgba(255,255,255,0.58)', boxShadow: mode === 'dark' ? '0 0 0 1px rgba(255,255,255,0.14)' : '0 0 0 1px rgba(60,60,67,0.16)', alignItems: 'center', justifyContent: 'center' },
});
